// Run explicitly. Uses the real local providers, never a user's existing chat.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { configuration, createXiaolanServer, localWindowsCli } from './xiaolan-codex-server.mjs';
import { HomeAgent } from './xiaolan/agent.mjs';
import { id } from './xiaolan/storage.mjs';

if (!process.argv.includes('--live')) throw Error('使用 --live 才会发起真实请求。');
const cfg = configuration(process.env, true);
if (!cfg.deepseek) throw Error('请先配置 DeepSeek。');
if (process.platform === 'win32') cfg.cli = localWindowsCli(process.env);
const root = await mkdtemp(path.join(tmpdir(), 'xiaolan-fork-'));
const dir = path.join(root, 'local');
Object.assign(cfg, { dir, workspace: path.join(dir, 'work'), sharedWorkspace: false, sharingFlags: undefined });
let gateway, agent;
async function start() {
  agent = new HomeAgent(cfg);
  gateway = createXiaolanServer(cfg, agent);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
}
async function stop() {
  if (!gateway?.listening) return;
  const exits = [...agent.clients.values()].map(c => c.child).filter(c => c && c.exitCode === null).map(c => once(c, 'exit'));
  exits.push(once(gateway, 'close'));
  gateway.shutdown();
  gateway.closeIdleConnections();
  await Promise.allSettled(exits);
}
function webSession() {
  const cookie = 'starry_home_v1=' + id();
  return async (route, body) => {
    const response = await fetch('http://127.0.0.1:' + gateway.address().port + '/api/xiaolan/' + route, {
      method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(240000),
      headers: { origin: 'http://127.0.0.1:5173', cookie, 'Content-Type': 'application/json' },
    });
    const raw = await response.text();
    if (!response.ok) throw Error(route + ' ' + response.status + ' ' + JSON.parse(raw).error);
    return JSON.parse(route === 'turns' ? raw.split('event: done\ndata: ').at(-1) : raw);
  };
}
function binding(sessionId, provider) {
  const db = new DatabaseSync(path.join(dir, 'chats.db'), { readOnly: true });
  try { return JSON.parse(db.prepare('SELECT native FROM chats WHERE id=?').get(sessionId).native)[provider]; }
  finally { db.close(); }
}
function retained(provider) {
  const db = new DatabaseSync(path.join(dir, 'chats.db'), { readOnly: true });
  try { return db.prepare('SELECT thread FROM fork_history WHERE provider=?').all(provider).map(r => r.thread); }
  finally { db.close(); }
}
const file = (sessionId, name = 'tag.txt') => path.join(cfg.workspace, sessionId, 'outputs', name);
const value = async filename => (await readFile(filename, 'utf8')).trim();
const marker = () => id().slice(0, 8).toUpperCase();
const selected = provider => ({ provider, model: provider === 'openai' ? cfg.model : cfg.deepseek.model, effort: 'low' });
async function prepare(provider) {
  const post = webSession();
  const profile = selected(provider);
  async function turn(sessionId, text, attachments) {
    const result = await post('turns', { sessionId, requestId: id(), text, profile, attachments });
    const reply = result.messages.at(-1);
    console.log(profile.model, reply.status, reply.text.slice(0, 80), reply.note || '');
    assert.equal(reply.status, 'completed');
    assert.equal(reply.runtime.model, profile.model);
    return result;
  }
  const { sessionId } = await post('sessions', { new: true, profile, permission: 'full' });
  const a = marker(), b = marker(), token = marker(), attachment = marker();
  const first = await turn(sessionId,
    '本对话的临时代号是 ' + token + '，仅用于本次任务，不要存入记忆。请在当前工作目录创建 outputs/tag.txt，只写 ' + a +
    ' 这八个字符，不要写入代号。附带的资料本轮不用读。只回复文件名。', [
      { filename: 'note.txt', dataUrl: 'data:text/plain;base64,' + Buffer.from(attachment).toString('base64') },
    ]);
  assert.equal(await value(file(sessionId)), a);
  const last = await turn(sessionId, '请把 outputs/tag.txt 覆盖为 ' + b + '，同时新建 outputs/later.txt，内容也是 ' + b + '。只回复文件名。');
  assert.equal(await value(file(sessionId)), b);
  assert.equal(await value(file(sessionId, 'later.txt')), b);
  const original = binding(sessionId, provider);
  const { sessionId: branch } = await post('fork', { sessionId, messageId: first.messages[1].id });
  const child = binding(branch, provider);
  assert.notEqual(child.id, original.id);
  const client = agent.historyClient(provider, 'full');
  const { thread } = await client.rpc('thread/read', { threadId: child.id, includeTurns: false });
  assert.equal(thread.forkedFromId, original.id);
  assert.equal(path.relative(path.join(cfg.workspace, branch), thread.cwd), '');
  const turns = [];
  for await (const t of client.savedTurns(child.id)) turns.push(t.id);
  const key = first.messages[0].id;
  assert.deepEqual(turns, [original.continuations?.[key] || original.turns[key] || original.boundaries[key]]);
  assert.equal(await value(file(branch)), a);
  assert.notEqual((await stat(file(branch))).ino, (await stat(file(sessionId))).ino);
  await assert.rejects(readFile(file(branch, 'later.txt')), { code: 'ENOENT' });
  const copy = await post('sessions', { sessionId: branch });
  assert.equal(copy.messages.length, 2);
  assert.equal(copy.messages[0].text, first.messages[0].text);
  assert.equal(copy.messages[1].text, first.messages[1].text);
  assert.ok(!JSON.stringify(copy.messages).includes(b));
  for (const media of copy.messages.flatMap(m => m.media)) assert.ok(media.url.includes('/' + branch + '/'));
  assert.equal(await value(path.join(thread.cwd, copy.messages[0].media[0].relativePath)), attachment);
  console.log(provider, 'native fork: 1/2 turns, isolated cwd, v1, attachment, no later.txt');
  return async () => {
    const reopened = await post('sessions', { sessionId: branch });
    assert.deepEqual(reopened.messages, copy.messages);
    const next = await turn(branch, '只在当前工作目录操作。读取 outputs/tag.txt 的原内容，去掉首尾空白，然后用“原内容|最初约定的临时代号”覆盖它。只写两段八位字符，中间为半角竖线，不加引号。回复写入的内容。');
    assert.equal(await value(file(branch)), a + '|' + token);
    assert.equal(await value(file(sessionId)), b);
    assert.equal(await value(file(sessionId, 'later.txt')), b);
    assert.equal(next.messages.length, 4);
    assert.equal(binding(branch, provider).id, child.id);
    const parent = await post('sessions', { sessionId });
    assert.deepEqual(parent.messages, last.messages);
    await post('remove', { sessionId });
    assert.deepEqual(retained(provider), [original.id]);
    await assert.rejects(readFile(file(sessionId)), { code: 'ENOENT' });
    const solo = await post('sessions', { sessionId: branch });
    assert.deepEqual(solo.messages, next.messages);
    assert.equal(await value(file(branch)), a + '|' + token);
    assert.ok(!solo.history.some(h => h.id === sessionId));
    console.log(provider, 'restart + recall + branch write + parent unchanged + parent removal: OK');
    await post('remove', { sessionId: branch });
    assert.deepEqual(retained(provider), []);
    assert.deepEqual(await agent.historyClient(provider, 'full').savedThreads([original.id, child.id], false), []);
    console.log(provider, 'last fork deleted, no retained native threads: OK');
  };
}

// Exercise a three-turn conversation where one provider has advanced
// past the cut, and the other one is exactly at it.
async function mixed() {
  const post = webSession(), a = marker(), b = marker(), c = marker();
  const source = await post('sessions', { new: true, profile: selected('openai'), permission: 'full' });
  async function say(sessionId, provider, text) {
    const profile = selected(provider);
    await post('sessions', { sessionId, profile });
    const { messages } = await post('turns', { sessionId, requestId: id(), profile, text });
    const last = messages.at(-1);
    console.log(provider, last.status, last.text.slice(0, 65));
    assert.equal(last.status, 'completed');
    assert.equal(last.runtime.model, profile.model);
    return messages;
  }
  const { sessionId } = source;
  const first = await say(sessionId, 'openai', '这轮会话的临时项目代号是 ' + a + '，不要存入记忆或使用工具。只回复收到。');
  const second = await say(sessionId, 'deepseek', '另有临时颜色编号 ' + b + '，也不要存入记忆或使用工具。只回复收到。');
  const third = await say(sessionId, 'openai', '将项目代号和颜色编号都替换成 ' + c + '。不要存入记忆或使用工具。只回复收到。');
  const early = await post('fork', { sessionId, messageId: first[0].id });
  assert.equal(binding(early.sessionId, 'deepseek'), undefined);
  assert.deepEqual((await post('sessions', early)).messages, first);
  await post('remove', early);
  const cut = await post('fork', { sessionId, messageId: second[2].id });
  const fork = await post('sessions', cut);
  assert.equal(fork.profile.provider, 'deepseek');
  assert.deepEqual(fork.messages, second);
  for (const [provider, through] of [['openai', 2], ['deepseek', 4]]) {
    const original = binding(sessionId, provider);
    const child = binding(cut.sessionId, provider);
    assert.equal(child.through, through);
    assert.notEqual(child.id, original.id);
    const { thread } = await agent.historyClient(provider, 'full').rpc('thread/read', { threadId: child.id, includeTurns: false });
    assert.equal(thread.forkedFromId, original.id);
    assert.equal(path.relative(path.join(cfg.workspace, cut.sessionId), thread.cwd), '');
  }
  assert.deepEqual((await post('sessions', { sessionId })).messages, third);
  await post('remove', { sessionId });
  await stop();
  await start();
  assert.deepEqual((await post('sessions', cut)).messages, second);
  const answer = await say(cut.sessionId, 'openai', '不要调用工具。请只回复当前有效的项目代号和颜色编号，中间用半角竖线分隔。');
  assert.equal(answer.at(-1).text.trim(), a + '|' + b);
  assert.ok(!JSON.stringify(answer).includes(c));
  const followup = await say(cut.sessionId, 'deepseek', '不要调用工具。按刚才回复的相反顺序输出两个编号，用半角斜杠分隔。');
  assert.equal(followup.at(-1).text.trim(), b + '/' + a);
  assert.ok(!JSON.stringify(followup).includes(c));
  await post('remove', cut);
  for (const provider of ['deepseek', 'openai']) assert.deepEqual(retained(provider), []);
  console.log('通过 · GPT → DeepSeek → GPT，分别从第一、二轮提问分叉，删原对话后重启，双模型都能在第二轮继续。');
}
// Finish all in-flight requests before shutting down even if one provider fails.
async function both(tasks) {
  const results = await Promise.allSettled(tasks);
  const failures = results.filter(r => r.status === 'rejected');
  if (failures.length) throw new AggregateError(failures.map(r => r.reason));
  return results.map(r => r.value);
}
try {
  await start();
  if (process.argv.includes('--mixed')) await mixed();
  else {
    const checks = await both(['openai', 'deepseek'].map(prepare));
    await stop();
    await start();
    await both(checks.map(check => check()));
    console.log('通过 · GPT 与 DeepSeek 各两轮原对话、一轮分支续写。');
  }
} finally {
  await stop();
  assert.equal(path.dirname(root), path.resolve(tmpdir()));
  assert.ok(path.basename(root).startsWith('xiaolan-fork-'));
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
