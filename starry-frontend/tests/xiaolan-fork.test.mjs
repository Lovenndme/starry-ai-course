import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { Chats, id } from '../scripts/xiaolan/storage.mjs';
import { forkChat } from '../scripts/xiaolan/fork.mjs';

const input = (clientId, text) => ({ type: 'userMessage', clientId, content: [{ type: 'text', text }] });
const output = text => ({ type: 'agentMessage', phase: 'final_answer', text });
const turn = (key, ...items) => ({ id: key, status: 'completed', items });
const pair = (text, runtime = { model: 'gpt-test', effort: 'high' }) => [
  { id: id(), role: 'user', text, media: [] },
  { id: id(), role: 'assistant', text: text.toUpperCase(), media: [], status: 'completed', runtime },
];

async function setup(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'fork-check-'));
  const config = { dir, mode: 'api', model: 'gpt-test', deepseek: { model: 'ds-test' } };
  const chats = new Chats(dir);
  const logs = [], removed = [], releases = [], threads = new Map();
  const client = {
    async startThread({ fork, profile, plan, permission, cwd }) {
      const { threadId, lastTurnId, created } = fork;
      const turns = threads.get(threadId);
      const child = id();
      logs.push({ threadId, lastTurnId, profile, plan, permission, cwd, child });
      created(child);
      const end = turns.findIndex(item => item.id === lastTurnId);
      assert.notEqual(end, -1);
      threads.set(child, turns.slice(0, end + 1));
      return child;
    },
    async *savedTurns(threadId) { yield* [...threads.get(threadId)].reverse(); },
    async organize(threadId, key) {
      assert.equal(key, 'delete');
      removed.push(threadId);
      threads.delete(threadId);
    },
    async release(threadId) { releases.push(threadId); },
    close() {},
  };
  const agent = new HomeAgent(config, client);
  const owner = 'one';
  const source = chats.create(owner);
  const lookup = key => chats.get(owner, key);
  const cut = (messageId, parent = source.id) => forkChat({ chats, agent, config, source: lookup(parent), messageId });
  t.after(async () => { agent.close(); chats.close(); await rm(dir, { recursive: true, force: true }); });
  return { config, chats, client, source, lookup, logs, threads, cut, removed, releases, agent };
}

function mixed({ chats, source, threads }) {
  const [a, A] = pair('one'), [b, B] = pair('two', { model: 'ds-test', effort: 'medium' });
  const [c, C] = pair('three');
  Object.assign(source, { messages: [a, A, b, B, c, C], permission: 'ask', queue: [{ id: id(), text: 'future' }],
    profile: { provider: 'openai', ...C.runtime }, native: {
      openai: { id: 'gpt-parent', through: 6, turns: { [a.id]: 'a', [c.id]: 'c' } },
      deepseek: { id: 'ds-parent', through: 4, turns: { [b.id]: 'b' },
        continuations: { [b.id]: 'end' }, memoryTool: true },
    } });
  threads.set('gpt-parent', [turn('a', input(a.id, a.text), output(A.text)), turn('c', input(c.id, c.text), output(C.text))]);
  threads.set('ds-parent', [turn('b', input(b.id, b.text)), turn('mid'), turn('end', output(B.text))]);
  chats.put(source);
  return { a, b, c };
}

test('多模型在网页轮次分别截断，续答使用最后一段，正文仍按原请求首次发言回读', async t => {
  const lab = await setup(t);
  const { lookup, cut, source, logs, agent, chats, threads } = lab;
  const { a, b } = mixed(lab);
  const early = lookup((await cut(a.id)).sessionId);
  assert.deepEqual(Object.keys(early.native), ['openai']);
  const copy = lookup((await cut(b.id)).sessionId);
  assert.equal(copy.messages.length, 4);
  assert.deepEqual(copy.queue, []);
  assert.deepEqual(copy.profile, { provider: 'deepseek', model: 'ds-test', effort: 'medium' });
  assert.deepEqual(logs.map(item => item.lastTurnId), ['a', 'end', 'a']);
  assert.ok(logs.every(r => r.permission === 'ask' && r.child !== r.threadId));
  assert.equal(threads.get(copy.native.openai.id).length, 1);
  assert.equal(copy.native.openai.through, 2);
  assert.equal(copy.native.deepseek.through, 4);
  assert.equal(copy.native.deepseek.memoryTool, true);
  assert.equal(copy.messages[2].text, undefined);
  await agent.hydrate(copy);
  assert.deepEqual(copy.messages, source.messages.slice(0, 4));
  assert.ok(chats.hasFork('one', 'deepseek', 'ds-parent'));
  assert.ok(!chats.hasFork('other', 'deepseek', 'ds-parent'));
  assert.equal(lookup(source.id).messages.length, 6);
  const nested = lookup((await cut(b.id, copy.id)).sessionId);
  assert.equal(nested.native.deepseek.parent, copy.native.deepseek.id);
  assert.equal(nested.branch.sessionId, copy.id);
  assert.notEqual(nested.id, copy.id);
  // Multiple levels of retained history become eligible from the leaves up.
  chats.remove('one', source.id, null, source.native);
  chats.remove('one', copy.id, null, copy.native);
  assert.deepEqual(chats.releasedHistory(), []);
  chats.remove('one', nested.id);
  const released = chats.releasedHistory();
  assert.deepEqual(new Set(released.map(row => row.thread)), new Set(Object.values(copy.native).map(ref => ref.id)));
  for (const row of released) chats.forgetHistory(row);
  assert.deepEqual(chats.releasedHistory().map(row => row.thread), ['ds-parent']);
  chats.remove('one', early.id);
  assert.equal(chats.releasedHistory().length, 2);
});

test('计划和中断保留恢复正文。兼容旧版没有文本映射的轮次，并防止分叉到压缩中的当前轮', async t => {
  const { chats, source, threads, cut, logs, lookup } = await setup(t);
  const [a, A] = pair('plan'), [b, B] = pair('halt');
  A.proposal = '只读计划';
  A.runtime.plan = true;
  A.text = '';
  B.status = 'interrupted';
  source.messages = [a, A, b, B];
  source.native = { openai: { id: 'root', turns: {}, through: 4, boundaries: { [b.id]: 'b' } } };
  threads.set('root', [turn('a', input(a.id, a.text)), { ...turn('b', input(b.id, b.text)), status: 'interrupted' }]);
  chats.put(source);
  const plan = lookup((await cut(A.id)).sessionId);
  assert.deepEqual(plan.messages, [a, A]);
  assert.equal(logs[0].plan, true);
  assert.equal(logs[0].lastTurnId, 'a');
  assert.deepEqual(plan.native.openai.boundaries, { [a.id]: 'a' });
  assert.deepEqual(lookup((await cut(B.id)).sessionId).messages, source.messages);
  assert.equal(logs[1].lastTurnId, 'b');
  B.compaction = { status: 'running' };
  chats.put(source);
  await assert.rejects(cut(b.id), { status: 409 });
  assert.equal(logs.length, 2);
});

test('第二个提供商失败或错误返回全量历史时回滚所有新线程和工作区，保留原线程', async t => {
  const lab = await setup(t);
  const { b } = mixed(lab);
  const { client, source, threads, cut, chats, config, logs, releases, removed } = lab;
  const start = client.startThread.bind(client);
  client.startThread = async params => {
    const child = await start(params);
    if (params.fork.threadId === 'gpt-parent') threads.get(child).push(turn('unrequested'));
    return child;
  };
  await assert.rejects(cut(b.id), { status: 409 });
  assert.deepEqual(removed, logs.map(l => l.child));
  assert.deepEqual(releases, removed);
  assert.deepEqual([...threads.keys()].sort(), ['ds-parent', 'gpt-parent']);
  assert.deepEqual(chats.list(source.owner).map(c => c.id), [source.id]);
  assert.deepEqual(await readdir(chats.root), []);
  assert.deepEqual(await readdir(path.join(config.dir, 'work')), []);
});

test('分支只接受安全的工作区路径；同名最新文件不能覆盖历史版本', async t => {
  const { chats, source, cut, config } = await setup(t);
  const [a, A] = pair('unsafe');
  source.messages = [a, A];
  const original = path.join(config.dir, 'keep.txt');
  await writeFile(original, 'preserve');
  const file = await chats.save(source.id, Buffer.from('data'), 'file', 'test.txt');
  for (const name of ['../../keep.txt', 'outputs/../keep.txt', 'C:/bad/test.txt', 'src/COM1/name.txt', 'outputs/a\\b.txt']) {
    A.workDelta = [[name, file.name]];
    chats.put(source);
    await assert.rejects(cut(a.id), { status: 409 });
  }
  assert.equal(await readFile(original, 'utf8'), 'preserve');
  assert.deepEqual(await readdir(path.join(config.dir, 'work')), []);
});

test('原生返回父 ID、错误来源或原工作区时绝不把父线程当作可撤销的新线程', async t => {
  const { config } = await setup(t);
  const client = new CodexClient(config);
  client.threadConfig = async () => ({});
  client.ready = async () => {};
  const created = [];
  const fork = { threadId: 'parent', lastTurnId: 'end', created: key => created.push(key) };
  const cwd = path.join(config.dir, 'copy');
  for (const [id, forkedFromId] of [['parent', 'parent'], ['unrelated', 'another'], ['new-id', 'parent']]) {
    client.rpc = async (method, params) => {
      assert.equal(method, 'thread/fork');
      assert.equal(params.lastTurnId, 'end');
      assert.equal(params.cwd, cwd);
      assert.equal(params.threadId, 'parent');
      assert.equal(params.excludeTurns, true);
      return { thread: { id, forkedFromId, cwd: config.dir }, cwd };
    };
    await assert.rejects(client.startThread({ cwd, fork }), /thread_unavailable|workspace/);
  }
  assert.deepEqual(created, ['new-id']);
});
