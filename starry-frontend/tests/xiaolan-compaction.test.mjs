import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { configuration } from '../scripts/xiaolan-codex-server.mjs';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { CodexClient, launchOptions } from '../scripts/xiaolan/codex.mjs';
import { turnProgress } from '../scripts/xiaolan/turn-progress.mjs';
import { Chats, id } from '../scripts/xiaolan/storage.mjs';

async function temp(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'xiaolan-compact-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('默认交给原生模型判断压缩时机，显式阈值传给两种提供商和只读计划', async t => {
  const dir = await temp(t);
  const env = { XIAOLAN_API_KEY: 'fake', XIAOLAN_DATA_DIR: dir, XIAOLAN_DEEPSEEK_API_KEY: 'fake' };
  for (const value of ['-1', '0', '3.14', '2e5', '9007199254740992', 'bad']) {
    assert.throws(() => configuration({ ...env, XIAOLAN_AUTO_COMPACT_TOKENS: value }), /正整数/);
  }
  for (const value of ['', '83125']) {
    const agent = new HomeAgent(configuration({ ...env, XIAOLAN_AUTO_COMPACT_TOKENS: value }));
    try {
      for (const provider of ['openai', 'deepseek']) for (const plan of [false, true]) {
        const { args } = await launchOptions(agent.clientFor('ask', provider, plan).options);
        assert.deepEqual(args.filter(a => a.startsWith('model_auto_compact_token_limit=')),
          value ? ['model_auto_compact_token_limit=' + value] : []);
      }
    } finally { agent.close(); }
  }
});

test('只有已核对的 DeepSeek 版本加载 1M 目录，GPT 和其他模型沿用原生窗口', async t => {
  const dir = await temp(t);
  const env = { XIAOLAN_API_KEY: 'fake', XIAOLAN_DATA_DIR: dir, XIAOLAN_DEEPSEEK_API_KEY: 'fake' };
  const model = 'deepseek-v4.1-flash-1214';
  for (const version of [model, 'other-version']) {
    const agent = new HomeAgent(configuration({ ...env, XIAOLAN_DEEPSEEK_MODEL: version }));
    try {
      for (const provider of ['openai', 'deepseek']) for (const plan of [false, true]) {
        const { args } = await launchOptions(agent.clientFor('ask', provider, plan).options);
        const prefix = 'model_catalog_json=';
        const catalogs = args.filter(a => a.startsWith(prefix));
        assert.equal(catalogs.length, provider === 'deepseek' && version === model ? 1 : 0);
        assert.ok(!args.some(a => a.startsWith('model_context_window=')));
        if (!catalogs.length) continue;
        const file = JSON.parse(catalogs[0].slice(prefix.length));
        assert.ok(path.isAbsolute(file));
        const { models } = JSON.parse(await readFile(file, 'utf8'));
        assert.deepEqual(models.map(m => m.slug), [model]);
        const [info] = models;
        assert.equal(info.context_window, 1_048_576);
        assert.equal(info.max_context_window, info.context_window);
        assert.equal(info.effective_context_window_percent, 95);
        assert.equal(info.auto_compact_token_limit, null);
        assert.ok(info.model_messages.instructions_template.trim());
      }
    } finally { agent.close(); }
  }
});

function native() {
  const client = new CodexClient({});
  const calls = [], usage = [], controller = new AbortController();
  client.rpc = async (method, params) => { calls.push({ method, params }); return {}; };
  const notify = (method, extra = {}, turnId = 'compact') => client.receive({
    method, params: { threadId: 'a', turnId, ...extra },
  });
  const start = () => client.compact('a', { signal: controller.signal, onUsage: data => usage.push(data) });
  const end = (status = 'completed') => notify('turn/completed', { turn: { id: 'compact', status } });
  return { client, calls, controller, start, end, notify, usage };
}

test('手动压缩只发原生 RPC，空响应和上一轮迟到的通知不代表完成', async () => {
  const { client, calls, start, end, notify, usage } = native();
  const pending = start();
  await assert.rejects(start(), /busy/);
  assert.deepEqual(calls, [{ method: 'thread/compact/start', params: { threadId: 'a' } }]);
  notify('turn/completed', { turn: { id: 'old', status: 'completed' } }, 'old');
  notify('thread/tokenUsage/updated', { tokenUsage: 345 }, 'old');
  notify('turn/started');
  notify('thread/tokenUsage/updated', { threadId: 'other', tokenUsage: 300 });
  notify('thread/tokenUsage/updated', { tokenUsage: 299 }, 'old');
  notify('thread/tokenUsage/updated', { tokenUsage: 111 });
  notify('item/completed', { item: { type: 'contextCompaction' } });
  assert.equal(client.threads.size, 1);
  end();
  await pending;
  assert.deepEqual(usage, [111]);
  assert.equal(client.threads.size, 0);
});

test('缺少压缩回执、压缩失败、终态失败或根本未启动都不会报成功', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const outcome of ['missing', 'error', 'failed', 'timeout']) {
    const { client, start, end, notify } = native();
    const pending = start();
    await Promise.resolve();
    if (outcome === 'timeout') t.mock.timers.tick(26000);
    else {
      notify('turn/started');
      if (outcome !== 'missing') notify('item/completed', {
        item: { type: 'contextCompaction', error: outcome === 'error' ? {} : null },
      });
      end(outcome === 'failed' ? 'failed' : 'completed');
    }
    await assert.rejects(pending, outcome === 'failed' ? /turn_failed/ : /compact_unconfirmed/);
    assert.equal(client.threads.size, 0);
  }
});

test('压缩刚提交就按停，仍等到原生轮次 ID 再精确中断', async () => {
  const { client, calls, controller, start, end, notify } = native();
  const pending = start();
  controller.abort(Error('interrupted'));
  assert.equal(calls.length, 1);
  notify('turn/started');
  assert.deepEqual(calls[1], { method: 'turn/interrupt', params: { threadId: 'a', turnId: 'compact' } });
  assert.equal(client.threads.size, 1);
  end('interrupted');
  await assert.rejects(pending, /interrupted/);
  assert.equal(client.threads.size, 0);
});

test('自动压缩前后只更新原记录，不泄露内部内容、不充当工具成果、不触发 DeepSeek 接续', () => {
  for (const provider of ['openai', 'deepseek']) {
    const events = [];
    const timeline = turnProgress({ emit: (type, value) => events.push([type, value]), provider, config: {}, media: [] });
    const item = { type: 'contextCompaction', id: 'summary', summary: 'PRIVATE', text: 'PRIVATE' };
    timeline.tool('item/started', { item });
    timeline.tool('item/completed', { item });
    timeline.tool('item/completed', { item });
    const rows = events.filter(([type]) => type === 'progress').map(([, row]) => row);
    assert.deepEqual(rows.map(row => [row.label, row.running, row.failed]),
      [['压缩上下文', true, false], ['压缩上下文', false, false]]);
    assert.equal(rows[0].id, rows[1].id);
    assert.deepEqual(events.filter(([type]) => type === 'canSteer').map(([, value]) => value), [false, true]);
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE/);
    assert.ok(!timeline.continueIfNeeded());
    timeline.finish();
  }
});

test('网关意外重启只标记压缩中断，已完成回复、清单、媒体和原生绑定保持不变', async t => {
  const dir = await temp(t);
  const first = new Chats(dir);
  const owner = id(), chat = first.create(owner);
  chat.messages.push({ id: id(), role: 'user', text: '保留行程', media: [] }, {
    id: id(), role: 'assistant', status: 'completed', text: '第一站', steps: [{ step: '第一站', status: 'completed' }],
    media: [{ name: 'station.txt' }], compaction: { requestId: id(), status: 'running' },
  });
  chat.native.openai = { id: id(), turns: {}, through: 2 };
  first.put(chat);
  assert.equal(chat.running, 1);
  first.close();
  const next = new Chats(dir);
  try {
    const copy = next.get(owner, chat.id);
    assert.equal(copy.running, 0);
    assert.equal(copy.messages[1].compaction.status, 'interrupted');
    assert.deepEqual(copy.native, chat.native);
    assert.deepEqual(copy.messages, [chat.messages[0], { ...chat.messages[1], compaction: copy.messages[1].compaction }]);
  } finally { next.close(); }
});
