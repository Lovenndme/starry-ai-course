import test from 'node:test';
import assert from 'node:assert/strict';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';

const profile = { provider: 'openai', model: 'gpt-test', effort: 'high' };
const question = (n) => ({ id: 'q' + n, text: '问题' + n, role: 'user', media: [] });
const answer = (n) => ({ id: 'a' + n, text: '答案' + n, role: 'assistant', media: [] });

test('主对话只按绑定的原生 ID 恢复，响应错配或原文件丢失时不另开线程', async () => {
  const calls = [];
  const cli = new CodexClient({ mode: 'chatgpt' });
  cli.ready = async () => {};
  const thread = { id: 'original', ephemeral: false };
  cli.rpc = async (method, params) => {
    calls.push({ method, params });
    return { thread, model: profile.model, reasoningEffort: 'high', sandbox: { type: 'workspaceWrite' },
      approvalPolicy: 'on-request', approvalsReviewer: 'user' };
  };
  const opts = { permission: 'ask', threadId: 'original', profile, cwd: process.cwd(),
    instructions: 'trusted', tools: [{ name: 'demo' }] };
  assert.equal(await cli.startThread(opts), 'original');
  const { method, params } = calls[0];
  assert.equal(method, 'thread/resume');
  assert.equal(params.threadId, 'original');
  assert.equal(params.excludeTurns, true);
  assert.equal(params.developerInstructions, 'trusted');
  assert.equal(params.sandbox, 'workspace-write');
  for (const key of ['history', 'path', 'dynamicTools', 'ephemeral']) assert.ok(!(key in params));
  thread.id = 'unrelated';
  await assert.rejects(cli.startThread(opts), /thread_unavailable/);
  thread.id = 'original';
  thread.ephemeral = true;
  await assert.rejects(cli.startThread(opts), /thread_unavailable/);
  cli.rpc = async method => { assert.equal(method, 'thread/resume'); throw Error('no rollout'); };
  await assert.rejects(cli.startThread(opts), /no rollout/);
  assert.ok(calls.every(c => c.method === 'thread/resume'));
});

test('旧对话首次续聊导入一次，切换提供商只补入另一方新增的公开消息', async t => {
  const native = {}, calls = [], injected = [];
  const client = {
    epoch: 1, async ready() {}, close() {}, release() {},
    async startThread(opts) {
      calls.push([opts.profile.provider, opts.threadId]);
      return opts.threadId || opts.profile.provider + '-thread';
    },
    async run(threadId, input, handlers) { handlers.onStart('turn-' + handlers.clientUserMessageId); },
    async injectHistory(threadId, items) {
      injected.push([threadId, items.map(item => item.content[0].text)]);
      return true;
    },
  };
  const agent = new HomeAgent({}, client);
  t.after(() => agent.close());
  const messages = [question(1), answer(1)];
  async function run(n, provider = 'openai') {
    messages.push(question(n));
    await agent.run({ id: 'web', messages, native, profile: { ...profile, provider },
      emit() {}, signal: AbortSignal.timeout(3000) });
    messages.push(answer(n));
  }
  await run(2);
  agent.release('web');
  await run(3);
  await run(4, 'deepseek');
  await run(5);
  client.epoch++;
  await run(6);
  assert.deepEqual(calls, [['openai', undefined], ['openai', 'openai-thread'], ['deepseek', undefined],
    ['openai', 'openai-thread'], ['openai', 'openai-thread']]);
  assert.deepEqual(injected, [['openai-thread', ['问题1', '答案1']],
    ['deepseek-thread', ['问题1', '答案1', '问题2', '答案2', '问题3', '答案3']],
    ['openai-thread', ['问题4', '答案4']]]);
});

test('按轮和用户消息 ID 读取原生正文，忽略其他会话、私有工具与非最终输出', async t => {
  const user = question(1), reply = answer(1);
  const turn = { id: 'turn', items: [
    { type: 'userMessage', clientId: user.id, content: [{ type: 'text', text: user.text }] },
    { type: 'agentMessage', phase: 'commentary', text: '不进入正文' },
    { type: 'reasoning', text: 'private' }, { type: 'commandExecution', text: 'secret' },
    { type: 'agentMessage', phase: 'final_answer', text: reply.text },
  ] };
  const ref = { id: 'owned', turns: {} };
  const agent = new HomeAgent({}, {
    close() {}, async *savedTurns(id, limit) {
      assert.equal(id, ref.id);
      if (limit !== 1) yield { id: 'other', items: [] };
      yield turn;
    },
  });
  t.after(() => agent.close());
  const chat = { native: { openai: ref }, messages: [user, reply] };
  const token = { provider: 'openai', turnId: 'turn' };
  await agent.confirmTurn(chat, { ...token, turnId: 'unrelated' });
  assert.deepEqual(ref.turns, {});
  await agent.confirmTurn(chat, token);
  assert.deepEqual(ref.turns, { q1: 'turn' });
  delete user.text;
  delete reply.text;
  await agent.hydrate(chat);
  assert.deepEqual(chat.messages, [question(1), answer(1)]);
  delete user.text;
  turn.items[0].clientId = 'wrong';
  await assert.rejects(agent.hydrate(chat), /thread_unavailable/);
});
