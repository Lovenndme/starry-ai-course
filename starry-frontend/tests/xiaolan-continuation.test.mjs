import test from 'node:test';
import assert from 'node:assert/strict';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';

const note = { id: 'm', type: 'agentMessage', text: '【进度：换算毫米】\n已经得到 12 英寸。' };
const command = { id: 'c', type: 'commandExecution', command: '3600 / 300', exitCode: 0, aggregatedOutput: '12' };
const question = { id: 'q', role: 'user', text: '把打印尺寸换算为毫米', media: [] };
const finish = (opts, item) => opts.onEvent('item/completed', { item });
function fixture(t, perform, provider = 'deepseek') {
  const events = [], calls = [], tokens = [], native = {};
  const agent = new HomeAgent({ deepseek: {} }, {
    epoch: 1, async ready() {}, release() {}, close() {}, async steer() {},
    async startThread() { return 'thread'; },
    async run(thread, input, opts) {
      calls.push({ thread, input, opts });
      opts.onStart('turn' + calls.length);
      await perform(opts, calls.length);
    },
  });
  t.after(() => agent.close());
  const run = overrides => agent.run({ id: 'web', messages: [question], native, cwd: process.cwd(),
    profile: { provider, model: 'test', effort: 'max' }, signal: AbortSignal.timeout(3000),
    emit(type, value) { events.push({ type, value }); },
    onNativeTurn(...token) { tokens.push(token); }, ...overrides });
  const values = kind => events.filter(e => e.type === kind).map(e => e.value);
  return { agent, run, calls, tokens, values, native };
}

test('DeepSeek 进度后正常结束，在原线程空输入接续一次，同一工具和消息 ID 可在下一原生轮复用', async t => {
  const f = fixture(t, (opts, n) => {
    if (n === 1) {
      finish(opts, command);
      finish(opts, note);
    } else {
      finish(opts, { ...command, command: '12 * 25.4', aggregatedOutput: '304.8' });
      finish(opts, { ...note, text: '**304.8** 毫米' });
    }
  });
  await f.run();
  assert.deepEqual(f.tokens, [['deepseek', 'turn1', undefined, 'turn1'], ['deepseek', 'turn2', 'turn1', 'turn1']]);
  assert.equal(f.calls[1].thread, f.calls[0].thread);
  assert.equal(f.calls[1].opts.signal, f.calls[0].opts.signal);
  assert.equal(f.calls[1].opts.parentTurnId, 'turn1');
  assert.equal(f.calls[1].opts.clientUserMessageId, undefined);
  assert.deepEqual(f.calls.map(c => c.input), [[{ type: 'text', text: question.text }], []]);
  assert.deepEqual(f.values('progress').map(row => row.text || row.command), ['3600 / 300', '已经得到 12 英寸。', '12 * 25.4']);
  assert.deepEqual(f.values('liveTitle'), ['换算毫米', '']);
  assert.deepEqual(f.values('delta'), ['**304.8** 毫米']);
  assert.equal(f.native.deepseek.through, 2);
});

test('仅有已完成工具或明确进度时最多接续一次，第二次仍无答复不伪造答案', async t => {
  for (const item of [note, command, { ...note, phase: 'commentary', text: '准备计算毫米数。' }]) {
    const f = fixture(t, opts => finish(opts, item));
    await f.run();
    assert.equal(f.calls.length, 2);
    assert.deepEqual(f.values('delta'), []);
  }
});

test('只在子任务结束且主对话缺少汇总时接续一次，不重发任务、带入隐藏内容或重复补答', async t => {
  for (const mode of ['missing', 'answered', 'unknown', 'question', 'again']) {
    const f = fixture(t, (opts, n) => {
      if (n > 1) {
        assert.equal(n, 2);
        assert.deepEqual(opts.outcomes.map(a => [a.status, a.result]), [['completed', '304.8'], ['interrupted', '']]);
        assert.doesNotMatch(JSON.stringify(opts.outcomes), /hidden-data|private-prompt|child-thread/);
        return finish(opts, mode === 'again' ? note : { ...note, text: '一项完成，另一项已停止。' });
      }
      const item = { type: 'collabAgentToolCall', id: 'dispatch', senderThreadId: 'thread',
        tool: 'spawnAgent', prompt: 'private-prompt', status: 'completed', receiverThreadIds: ['child-thread', 'other'] };
      opts.onEvent('item/started', { item });
      finish(opts, item);
      const team = opts.team;
      const one = team.children.get('child-thread'), two = team.children.get('other');
      team.event(two, 'item/completed', { item: { ...note, text: 'hidden-data', display: { mode: 'hide' } } });
      team.finish(two, 'interrupted');
      // The child can finish after the parent. No summary until that point.
      setImmediate(() => team.finish(one, mode === 'unknown' ? 'unknown' : 'completed', '304.8'));
      if (mode === 'answered') finish(opts, { ...note, text: '这是原答复。' });
      else if (mode === 'question') finish(opts, { ...note, text: '【进度：询问偏好】\n需要继续吗？' });
      else finish(opts, note);
    });
    Object.assign(f.agent.client, { threads: new Map(), subagents: new Map(), async rpc() { return {}; } });
    await f.run();
    const repair = mode === 'missing' || mode === 'again';
    assert.equal(f.calls.length, repair ? 2 : 1);
    if (repair) {
      assert.equal(f.calls[1].opts.parentTurnId, 'turn1');
      assert.deepEqual(f.calls[1].input, []);
    }
    assert.deepEqual(f.values('delta'), mode === 'answered' ? ['这是原答复。'] :
      mode === 'missing' ? ['一项完成，另一项已停止。'] : []);
    assert.equal(f.agent.client.subagents.size, 0);
  }
});

test('未确认创建子线程时，不接续、不以汇总为由重复派发', async t => {
  const f = fixture(t, opts => {
    opts.onEvent('item/started', { item: { type: 'collabAgentToolCall', tool: 'spawnAgent', senderThreadId: 'thread' } });
    finish(opts, note);
  });
  f.agent.client.subagents = new Map();
  await f.run();
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.values('delta'), []);
});

const nonzero = { ...command, status: 'failed', exitCode: 1, aggregatedOutput: 'SAMPLE_MISS' };
test('DeepSeek 命令非零退出后明确发出下一步进度，仍可在原线程接续，不代替模型重试', async t => {
  for (const progress of [note, { ...note, phase: 'commentary', text: '接下来换算毫米。' }]) {
    const f = fixture(t, (opts, n) => {
      if (n === 2) return finish(opts, { ...note, text: '检查结果不符合条件，已停止。' });
      finish(opts, nonzero);
      finish(opts, { ...nonzero, id: 'c2' });
      finish(opts, progress);
    });
    await f.run();
    assert.equal(f.calls.length, 2);
    assert.deepEqual(f.calls[1].input, []);
    assert.equal(f.calls[1].thread, f.calls[0].thread);
    assert.equal(f.calls[1].opts.parentTurnId, 'turn1');
    assert.equal(f.calls[1].opts.signal, f.calls[0].opts.signal);
    assert.deepEqual(f.values('progress').filter(row => row.command).map(row => row.exitCode), [1, 1]);
    assert.deepEqual(f.values('delta'), ['检查结果不符合条件，已停止。']);
  }
});

test('命令失败后只有较早进度、空标题、问题、最终答复或新失败时，不主动接续', async t => {
  for (const tail of [[], [{ ...note, text: '【进度：换算毫米】' }],
    [{ ...note, text: '【进度：核对原文】\n需要我继续吗？' }],
    [{ ...note, text: '当前无法继续。' }], [note, { ...nonzero, id: 'last' }]]) {
    const f = fixture(t, opts => {
      finish(opts, { ...note, id: 'before' });
      finish(opts, nonzero);
      for (const item of tail) finish(opts, item);
    });
    await f.run();
    assert.equal(f.calls.length, 1);
  }
});

test('明确进度不能覆盖拒绝、取消和工具错误，连续进度也不能无限接续', async t => {
  for (const failure of [{ status: 'declined' }, { status: 'cancelled' }, { status: 'canceled' },
    { error: 'unavailable' }, { failure: { type: 'usageLimitExceeded' } },
    { type: 'dynamicToolCall', tool: 'write_output', success: false }, {}]) {
    const f = fixture(t, opts => {
      finish(opts, { ...nonzero, ...failure });
      finish(opts, note);
    });
    await f.run();
    assert.equal(f.calls.length, Object.keys(failure).length ? 1 : 2);
  }
});

const planAt = completed => ['读回原文', '整理要点', '写入文件', '读回核对'].map((step, i) => ({
  step, status: i < completed ? 'completed' : i === completed ? 'inProgress' : 'pending',
}));

test('DeepSeek 同一清单在接续期间有成功操作和新增完成项时，允许多接一次并维持硬上限', async t => {
  for (const answer of [true, false]) {
    const f = fixture(t, (opts, n) => {
      finish(opts, command);
      opts.onEvent('turn/plan/updated', { plan: planAt(n) });
      finish(opts, answer && n === 3 ? { ...note, text: '还有一项未完成。' } : note);
    });
    await f.run();
    assert.equal(f.calls.length, 3);
    assert.deepEqual(f.calls.slice(1).map(call => call.input), [[], []]);
    assert.deepEqual(f.tokens.at(-1), ['deepseek', 'turn3', 'turn2', 'turn1']);
    assert.equal(f.calls[2].opts.signal, f.calls[0].opts.signal);
    assert.equal(f.calls[2].opts.parentTurnId, 'turn2');
    assert.equal(f.calls[2].opts.rootTurnId, 'turn1');
    assert.deepEqual(f.values('delta'), answer ? ['还有一项未完成。'] : []);
  }
});

test('重复清单、换任务、未执行、工具失败、提问和用户中止不能借清单再次接续', async t => {
  for (const mode of ['same', 'renamed', 'reverted', 'noAction', 'failed', 'asked', 'steered', 'aborted']) {
    const controller = new AbortController();
    const f = fixture(t, async (opts, n) => {
      const plan = planAt(n === 2 && mode === 'same' ? 1 : n);
      if (n === 2 && mode === 'renamed') plan[0].step = '另一个任务';
      if (n === 2 && mode === 'reverted') plan[0].status = 'pending';
      if (n === 1 || mode !== 'noAction') finish(opts, { ...command, exitCode: n === 2 && mode === 'failed' ? 1 : 0 });
      opts.onEvent('turn/plan/updated', { plan });
      if (n === 2 && mode === 'asked') finish(opts, { ...note, questions: [{ title: '核对哪份？' }] });
      if (n === 2 && mode === 'steered') await f.agent.steer('web', 'addition', '先暂停');
      if (n === 2 && mode === 'aborted') controller.abort(Error('interrupted'));
    });
    const run = f.run({ signal: controller.signal });
    if (mode === 'aborted') await assert.rejects(run, /interrupted/);
    else await run;
    assert.equal(f.calls.length, 2, mode);
  }
});

test('工具后的空消息不能视为结果，已流出的非空答复即使缺少完成事件也不触发接续', async t => {
  for (const value of ['', '304.8 毫米']) {
    const f = fixture(t, (opts, n) => {
      if (n === 2) return finish(opts, { ...note, text: '304.8 毫米' });
      finish(opts, command);
      opts.onEvent('item/started', { item: { id: 'm', type: 'agentMessage' } });
      if (value) opts.onEvent('item/agentMessage/delta', { itemId: 'm', delta: value });
      else finish(opts, { ...note, text: '' });
    });
    await f.run();
    assert.equal(f.calls.length, value ? 1 : 2);
    assert.deepEqual(f.values('delta'), ['304.8 毫米']);
  }
});

test('不因短答案、提问、计划、失败、未完成工具、用户补充、审批或模型切换而接续', async t => {
  const cases = [
    opts => finish(opts, { ...note, text: '**结论**\n304.8 毫米。' }),
    opts => finish(opts, { ...note, text: '可以。' }),
    opts => finish(opts, { ...note, text: '【进度：选择单位】\n需要换算成毫米吗？' }),
    opts => finish(opts, { ...note, delivery: 'async' }),
    opts => finish(opts, { ...note, phase: 'commentary', questions: [{ title: '请选择单位' }] }),
    opts => finish(opts, { ...command, exitCode: 7 }),
    opts => finish(opts, { ...command, status: 'declined' }),
    opts => finish(opts, { ...command, type: 'dynamicToolCall', tool: 'write_output', success: false }),
    opts => finish(opts, { ...command, type: 'plan', text: '请确认计划' }),
    opts => {
      finish(opts, { ...note, text: '304.8 毫米' });
      finish(opts, { ...command, type: 'contextCompaction' });
    },
    opts => opts.onEvent('item/started', { item: command }),
    opts => opts.onEvent('item/autoApprovalReview/started', {}),
    opts => opts.onEvent('model/rerouted', { toModel: 'other' }),
    opts => opts.onApproval({}),
    (_, agent) => agent.steer('web', 'addition', '先停一下'),
  ];
  for (const action of cases) {
    const f = fixture(t, async opts => {
      finish(opts, { ...note, id: 'start' });
      await action(opts, f.agent);
    });
    await f.run();
    assert.equal(f.calls.length, 1, String(action));
  }
  for (const [provider, plan] of [['openai', false], ['deepseek', true]]) {
    const f = fixture(t, opts => finish(opts, note), provider);
    await f.run({ plan });
    assert.equal(f.calls.length, 1);
  }
});

test('中断和上游错误直接结束，不重新提交任务', async t => {
  for (const mode of ['interrupted', 'upstream']) {
    const controller = new AbortController();
    const f = fixture(t, opts => {
      finish(opts, note);
      if (mode === 'interrupted') controller.abort(Error(mode));
      else throw Error(mode);
    });
    await assert.rejects(f.run({ signal: controller.signal }), { message: mode });
    assert.equal(f.calls.length, 1);
    assert.equal(f.values('liveTitle').at(-1), '');
  }
});

test('接续上下文只发给对应子轮，忽略迟到的父轮通知，后续正常提问无需接续', async () => {
  const client = new CodexClient({ mode: 'deepseek' });
  const requests = [];
  client.rpc = async (method, params) => {
    assert.equal(method, 'turn/start');
    requests.push(params);
    return { turn: { id: 't' + requests.length } };
  };
  const complete = id => client.receive({ method: 'turn/completed', params: { threadId: 'web', turn: { id, status: 'completed' } } });
  for (const n of [1, 2, 3, 4]) {
    const follow = n === 2 || n === 3;
    const job = client.run('web', follow ? [] : [{ type: 'text', text: question.text }], {
      signal: AbortSignal.timeout(3000), ...(follow ? { parentTurnId: 't' + (n - 1), rootTurnId: 't1' } : { clientUserMessageId: 'q' + n }),
    });
    if (follow) {
      complete('t1');
      if (n === 3) complete('t2');
      assert.ok(client.threads.has('web'));
    }
    complete('t' + n);
    await job;
  }
  assert.deepEqual(requests[0].additionalContext, requests[3].additionalContext);
  assert.equal(requests[3].additionalContext.completion, undefined);
  assert.equal(requests[3].parentTurnId, undefined);
  assert.equal(requests[2].parentTurnId, 't2');
  assert.equal(requests[2].rootTurnId, 't1');
  assert.equal(requests[2].additionalContext.progress, undefined);
  const child = requests[1];
  assert.equal(child.additionalContext.completion.kind, 'application');
  assert.equal(child.rootTurnId, 't1');
  assert.equal(child.parentTurnId, 't1');
  assert.equal(child.turnTrigger, 'xiaolan_progress');
  assert.equal(JSON.stringify(child).includes(question.text), false);
});

test('只用核对过的父轮问题和子轮答复恢复历史，缺失或混入其他提问时拒绝拼接', async t => {
  const parent = { id: 'parent', items: [
    { type: 'userMessage', clientId: question.id, content: [{ type: 'text', text: question.text }] }, note,
  ] };
  const child = { id: 'child', items: [{ ...note, text: '304.8 毫米' }] };
  const turns = [child, parent];
  const agent = new HomeAgent({ deepseek: {} }, { close() {}, async *savedTurns() { yield* turns; } });
  t.after(() => agent.close());
  const ref = { id: 'native', turns: {} };
  const chat = { native: { deepseek: ref }, messages: [{ ...question }, { text: '304.8 毫米', role: 'assistant' }] };
  const token = { provider: 'deepseek', parentTurnId: 'parent', turnId: 'child' };
  await agent.confirmTurn(chat, { ...token, parentTurnId: 'wrong' });
  assert.deepEqual(ref.turns, {});
  await agent.confirmTurn(chat, token);
  assert.deepEqual(ref.turns, { q: 'parent' });
  assert.deepEqual(ref.continuations, { q: 'child' });
  const reload = async () => {
    for (const message of chat.messages) delete message.text;
    await agent.hydrate(chat);
  };
  await reload();
  assert.deepEqual(chat.messages.map(m => m.text), [question.text, '304.8 毫米']);
  child.items.push(parent.items[0]);
  await assert.rejects(reload(), /thread_unavailable/);
  turns.shift();
  await assert.rejects(reload(), /thread_unavailable/);
});

test('清单二次接续必须逐轮匹配，按原始问题与最终答复恢复历史', async t => {
  const user = { type: 'userMessage', clientId: question.id, content: [{ type: 'text', text: question.text }] };
  const middle = { id: 'turn2', items: [note] };
  const turns = [{ id: 'turn3', items: [{ ...note, phase: 'final_answer', text: '已核对。' }] },
    middle, { id: 'turn1', items: [user, note] }];
  const agent = new HomeAgent({ deepseek: {} }, { close() {}, async *savedTurns() { yield* turns; } });
  t.after(() => agent.close());
  const ref = { id: 'native', turns: {} };
  const chat = { native: { deepseek: ref }, messages: [{ ...question }, { role: 'assistant', text: '已核对。' }] };
  const token = { provider: 'deepseek', rootTurnId: 'turn1', parentTurnId: 'turn2', turnId: 'turn3' };
  await agent.confirmTurn(chat, { ...token, parentTurnId: 'unrelated' });
  middle.items.push(user);
  await agent.confirmTurn(chat, token);
  assert.deepEqual(ref.turns, {});
  middle.items.pop();
  assert.equal(await agent.confirmTurn(chat, token), true);
  assert.deepEqual(ref.turns, { q: 'turn1' });
  assert.deepEqual(ref.continuations, { q: 'turn3' });
  for (const message of chat.messages) delete message.text;
  await agent.hydrate(chat);
  assert.deepEqual(chat.messages.map(m => m.text), [question.text, '已核对。']);
});
