import { mkdir, writeFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { homedir } from 'node:os';
import path from 'node:path';
import { CodexClient } from './xiaolan/codex.mjs';
import { turnText } from './xiaolan/agent.mjs';

const root = process.env.XIAOLAN_DATA_DIR || path.join(homedir(), '.starry', 'xiaolan');
const chatDir = path.resolve(root, 'chatgpt');
const sourceCodexHome = path.resolve(process.env.XIAOLAN_SOURCE_CODEX_HOME || path.join(homedir(), '.codex'));
const apply = process.argv.includes('--apply');
const deleteLegacy = !process.argv.includes('--keep-legacy');
const databasePath = path.join(chatDir, 'chats.db');

function decode(row) {
  return { ...row, messages: JSON.parse(row.messages), native: JSON.parse(row.native || '{}') };
}

function boundOpenAiPairs(chat) {
  const ref = chat.native?.openai;
  if (!ref?.id) return [];
  return chat.messages.flatMap((message, index) => {
    if (message.role !== 'user' || !ref.turns?.[message.id]) return [];
    return [{ index, question: message, answer: chat.messages[index + 1], turnId: ref.turns[message.id] }];
  });
}

async function main() {
  const db = new DatabaseSync(databasePath);
  const busy = db.prepare("SELECT id,title FROM chats WHERE running=1 OR queue<>'[]'").all();
  if (busy.length) throw Error('请先结束小蓝正在运行或排队的消息，再迁移 CODEX_HOME。');
  const rows = db.prepare("SELECT * FROM chats WHERE native<>'{}' ORDER BY updated ASC").all().map(decode);
  const candidates = rows.filter(chat => chat.native?.openai?.id);
  if (!candidates.length) {
    console.log(JSON.stringify({ apply, migrated: 0, message: '没有需要迁移的 OpenAI 原生会话。' }));
    db.close();
    return;
  }

  const runtime = path.join(chatDir, 'migration-runtime');
  await mkdir(runtime, { recursive: true });
  const client = new CodexClient({
    cli: process.env.XIAOLAN_CODEX_PATH || 'codex', mode: 'chatgpt',
    dir: runtime, workspace: path.join(runtime, 'work'),
    sourceCodexHome, codexHome: sourceCodexHome, syncAuth: false,
    model: 'gpt-6.3-astra', reasoning: 'max', permission: 'full',
  });
  const report = { apply, candidates: candidates.length, migrated: [], unresolved: [], deleted: [], archived: [], errors: [] };
  const snapshots = [];
  const resolvedThreads = new Set();
  try {
    for (const chat of candidates) {
      const pairs = boundOpenAiPairs(chat);
      const missing = pairs.filter(pair => pair.question.text == null || pair.answer?.text == null);
      if (missing.length) {
        const turns = new Map();
        try {
          for await (const turn of client.savedTurns(chat.native.openai.id)) turns.set(turn.id, turn);
        } catch (error) {
          report.unresolved.push({ id: chat.id, title: chat.title, reason: error.message });
          continue;
        }
        for (const pair of missing) {
          const turn = turns.get(pair.turnId);
          const text = turn ? turnText(turn, pair.question.id) : undefined;
          if (text && typeof text[0] === 'string' && typeof text[1] === 'string') {
            pair.question.text = text[0];
            if (pair.answer) pair.answer.text = text[1];
          }
        }
      }
      const stillMissing = pairs.filter(pair => pair.question.text == null || pair.answer?.text == null);
      if (stillMissing.length) {
        report.unresolved.push({ id: chat.id, title: chat.title, reason: '无法从原 Codex 线程恢复全部可见消息。' });
        continue;
      }
      const native = { ...chat.native };
      const threadId = native.openai.id;
      delete native.openai;
      snapshots.push({ id: chat.id, title: chat.title, threadId, messages: chat.messages });
      resolvedThreads.add(threadId);
      if (apply) db.prepare('UPDATE chats SET messages=?,native=?,updated=? WHERE id=?')
        .run(JSON.stringify(chat.messages), JSON.stringify(native), Date.now(), chat.id);
      report.migrated.push({ id: chat.id, title: chat.title, threadId });
    }

    if (apply && snapshots.length) {
      const backupDir = path.join(root, 'backups');
      await mkdir(backupDir, { recursive: true });
      const snapshotPath = path.join(backupDir, 'openai-thread-migration-' + Date.now() + '.json');
      await writeFile(snapshotPath, JSON.stringify({ sourceCodexHome, createdAt: new Date().toISOString(), chats: snapshots }, null, 2), 'utf8');
      report.snapshot = snapshotPath;
    }

    if (apply && deleteLegacy && resolvedThreads.size) {
      await client.ready();
      for (const threadId of resolvedThreads) {
        try {
          await client.organize(threadId, 'delete', true);
          report.deleted.push(threadId);
        } catch (error) {
          try {
            await client.organize(threadId, 'archived', true);
            report.archived.push(threadId);
          } catch (archiveError) {
            report.errors.push({ threadId, delete: error.message, archive: archiveError.message });
          }
        }
      }
    }
  } finally {
    client.close();
    db.close();
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.unresolved.length) process.exitCode = 2;
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
