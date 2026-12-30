import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { Subagents } from '../scripts/xiaolan/subagents.mjs';
import { finishActivity, id } from '../scripts/xiaolan/storage.mjs';
import { executionView, subagentView } from '../src/lib/xiaolanExecution.ts';

test('Ultra 在创建、恢复、分叉均使用协作 V2，模型请求沿用实际档位，计划和画图不委派', async () => {
  const cwd = process.cwd(), profile = { model: 'deepseek-test', effort: 'ultra' };
  const client = new CodexClient({ mode: 'deepseek', model: profile.model });
  client.ready = async () => {};
  const requests = [];
  client.rpc = async (method, params) => {
    if (method === 'config/read') return { config: {} };
    if (method === 'mcpServerStatus/list') return { data: [] };
    requests.push({ method, ...params });
    if (method === 'turn/start') return { turn: { id: 'turn' } };
    return {
      thread: { id: 'current', cwd, forkedFromId: params.threadId }, cwd,
      model: params.model, reasoningEffort: params.config.model_reasoning_effort,
      approvalPolicy: 'never', approvalsReviewer: 'user',
      sandbox: params.sandbox === 'read-only' ? { type: 'readOnly', networkAccess: false } : { type: 'dangerFullAccess' },
    };
  };
  for (const opts of [{}, { threadId: 'current' }, { fork: { threadId: 'source', lastTurnId: 'tip', created() {} } }]) {
    await client.startThread({ cwd, profile, ...opts });
    const { config } = requests.at(-1);
    assert.equal(config.model_reasoning_effort, 'ultra');
    assert.equal(config['features.multi_agent_v2'], true);
    assert.equal(config['agents.max_concurrent_threads_per_session'], 2);
  }
  assert.deepEqual(requests.map(r => r.method), ['thread/start', 'thread/resume', 'thread/fork']);
  const work = client.run('current', [], { ...profile, signal: new AbortController().signal, onEvent() {} });
  client.receive({ method: 'turn/completed', params: { threadId: 'current', turn: { id: 'turn', status: 'completed' } } });
  await work;
  assert.equal(requests.at(-1).effort, 'ultra');
  assert.ok(requests.every(p => !Object.hasOwn(p, 'multiAgentMode')));
  await client.startThread({ cwd, profile, plan: true });
  assert.equal(requests.at(-1).config['features.multi_agent_v2'], false);
  assert.equal(requests.at(-1).config['agents.enabled'], false);
  const images = new CodexClient({ mode: 'chatgpt' });
  images.ready = client.ready;
  images.rpc = client.rpc;
  await images.startThread({ cwd, profile: { model: 'gpt-test', effort: 'ultra' }, nativeImage: true });
  assert.equal(requests.at(-1).config['agents.enabled'], false);
});

function fixture(t) {
  const client = new CodexClient({ mode: 'chatgpt' });
  const root = 'root-native', events = [], calls = [], ctl = new AbortController();
  const team = new Subagents({
    root, client, signal: ctl.signal, requestId: id(), model: 'gpt-test',
    cwd: process.cwd(), config: { key: 'private-fixture-value' },
    emit: (kind, value) => events.push([kind, structuredClone(value)]),
  });
  client.threads.set(root, { signal: ctl.signal, turnId: 'turn-parent', team,
    onEvent: (method, params) => team.notice(root, method, params.item) });
  client.rpc = async (method, params) => {
    calls.push([method, params]);
    if (method === 'thread/read') return { thread: {
      id: params.threadId, parentThreadId: params.threadId === 'nested' ? 'v2' : root,
      agentNickname: 'Hubble', canAcceptDirectInput: params.threadId === 'v1',
    } };
    if (method === 'turn/steer') return { turnId: params.expectedTurnId };
    if (method === 'thread/turns/list') return { data: [
      { id: params.threadId + '-turn', status: 'completed', items: [{ type: 'agentMessage', text: '补收结果' }] },
    ] };
    if (method === 'turn/interrupt') return {};
    throw Error('unexpected ' + method);
  };
  const deliver = (threadId, method, params = {}, rpcId) =>
    client.receive({ id: rpcId, method, params: { threadId, ...params } });
  function spawn(tid, sender = root) {
    const item = tid === 'v1' ? {
      type: 'collabAgentToolCall', id: 'dispatch', senderThreadId: sender, tool: 'spawnAgent',
      status: 'completed', receiverThreadIds: [tid], agentsStates: { [tid]: { status: 'pendingInit' } },
      prompt: '核对清单 private-fixture-value', model: 'deepseek-test',
    } : { id: 'spawn-' + tid, type: 'subAgentActivity', agentThreadId: tid, kind: 'started', agentPath: '/root/' + tid };
    deliver(sender, 'item/completed', { item });
    deliver(tid, 'turn/started', { turn: { id: tid + '-turn' } });
    return team.children.get(tid);
  }
  t.after(() => team.dispose());
  return { client, root, events, calls, ctl, team, deliver, spawn };
}

test('V1 派发与 V2 活动各自绑定子线程，重复通知、跨线程事件和陈旧回合不改用户看到的进度', async t => {
  const { client, root, events, team, deliver, spawn } = fixture(t);
  const a = spawn('v1'), b = spawn('v2'), c = spawn('nested', 'v2');
  await delay(0);
  assert.equal(spawn('v2'), b);
  assert.equal(team.children.size, 3);
  assert.equal(c.row.parentId, b.row.id);
  assert.equal(a.row.status, 'running');
  assert.equal(a.row.channel, 'direct');
  assert.equal(b.row.channel, 'relay');
  assert.equal(a.row.model, 'deepseek-test');
  assert.equal(b.row.taskName, 'v2');
  assert.equal(b.row.task, '');
  assert.notEqual(a.row.id, b.row.id);
  assert.match(a.row.task, /核对清单.*已隐藏/);
  const before = events.length;
  deliver(root, 'rawResponseItem/completed', { item: { type: 'function_call', name: 'spawn_agent', arguments: 'private-data' } });
  deliver('v2', 'item/reasoning/textDelta', { delta: 'private-data' });
  deliver('v2', 'item/completed', { item: { type: 'reasoning', content: ['private-data'] } });
  deliver('v2', 'item/completed', { item: { type: 'agentMessage', display: { mode: 'hide' }, text: 'private-data' } });
  deliver('v2', 'item/completed', { item: { type: 'agentMessage', display: { mode: 'block' }, text: 'private-data' } });
  deliver('v1', 'turn/completed', { turn: { id: 'wrong', status: 'completed' } });
  deliver('random', 'turn/started', { turn: { id: 'alien' } });
  deliver('nested', 'item/completed', { item: { type: 'subAgentActivity', agentThreadId: 'v1', kind: 'interrupted' } });
  assert.equal(events.length, before);
  const plan = [{ step: '核对数据', status: 'inProgress' }];
  deliver('v1', 'turn/plan/updated', { plan });
  deliver('v1', 'turn/plan/updated', { plan });
  assert.equal(events.length, before + 1);
  assert.deepEqual(a.row.steps, plan);
  assert.equal(b.row.steps, undefined);
  const command = { id: 'tool-native', type: 'commandExecution', command: 'echo private-fixture-value' };
  deliver('v2', 'item/started', { item: command });
  deliver('v2', 'item/completed', { item: { ...command, exitCode: 1, status: 'failed' } });
  assert.equal(b.row.activity.length, 1);
  assert.equal(b.row.activity[0].failed, true);
  assert.equal(b.row.activity[0].exitCode, 1);
  assert.equal(a.row.activity.length, 0);
  deliver('v2', 'item/completed', { item: { type: 'agentMessage', phase: 'commentary', text: '在核对数据。' } });
  deliver('v2', 'item/completed', { item: { type: 'agentMessage', phase: 'final_answer', text: '完成复核' } });
  deliver('v2', 'turn/completed', { turn: { id: 'v2-turn', status: 'completed' } });
  assert.equal(b.row.result, '完成复核');
  assert.equal(b.row.channel, undefined);
  deliver(root, 'item/completed', { item: { type: 'collabAgentToolCall', tool: 'wait', senderThreadId: root,
    receiverThreadIds: ['v1'], agentsStates: { v1: { status: 'completed', message: '结果一' } } } });
  deliver(root, 'item/completed', { item: { type: 'collabAgentToolCall', tool: 'closeAgent', senderThreadId: root,
    receiverThreadIds: ['v1'], agentsStates: { v1: { status: 'shutdown' } } } });
  assert.equal(a.row.result, '结果一');
  assert.equal(a.row.status, 'completed');
  deliver('nested', 'turn/completed', { turn: { id: 'nested-turn', status: 'failed', error: { message: '失败原因' } } });
  assert.equal(c.row.reason, '失败原因');
  assert.doesNotMatch(JSON.stringify(events), /private-|tool-native|root-native|turn-parent|threadId|agentPath|\/root\//);
  await team.settle();
  team.dispose();
  assert.equal(client.subagents.size, 0);
});

test('原生流重试只影响当前子线程，收到工作进度后恢复，错误正文不泄露', t => {
  const { spawn, deliver, events } = fixture(t);
  const one = spawn('v1'), two = spawn('v2');
  const retry = () => deliver('v1', 'error', { willRetry: true, error: { message: 'private-retry-diagnostic' } });
  retry();
  assert.equal(one.row.retrying, true);
  assert.equal(one.row.status, 'running');
  assert.equal(two.row.retrying, undefined);
  const count = events.length;
  retry();
  assert.equal(events.length, count);
  assert.doesNotMatch(JSON.stringify(events), /private-retry-diagnostic/);
  deliver('v1', 'turn/plan/updated', { plan: [{ step: '核对结果', status: 'inProgress' }] });
  assert.equal(one.row.retrying, undefined);
  retry();
  deliver('v1', 'turn/completed', { turn: { id: 'v1-turn', status: 'completed' } });
  assert.equal(one.row.retrying, undefined);
  assert.equal(one.row.status, 'completed');
});

test('子线程隐藏的答复不会通过父线程的等待结果重新出现', t => {
  const { root, events, spawn, deliver } = fixture(t);
  const a = spawn('v1');
  deliver('v1', 'item/completed', { item: { type: 'agentMessage', display: { mode: 'hide' }, text: 'hidden-body' } });
  deliver(root, 'item/completed', { item: { type: 'collabAgentToolCall', tool: 'wait', senderThreadId: root,
    receiverThreadIds: ['v1'], agentsStates: { v1: { status: 'completed', message: 'hidden-body' } } } });
  assert.equal(a.row.status, 'completed');
  assert.equal(a.row.result, undefined);
  assert.doesNotMatch(JSON.stringify(events), /hidden-body/);
});

test('直接发送与主线程转达分别校验目标，重复消息只送一次，控制指令不能传入原生 ID', async t => {
  const { calls, team, spawn, deliver, root } = fixture(t);
  const a = spawn('v1'), b = spawn('v2');
  await delay(0);
  await assert.rejects(team.manage({ action: 'stop', agentId: 'v1' }), /too_late/);
  const message = { action: 'message', agentId: a.row.id, text: '新要求', id: id() };
  const [one, two] = await Promise.all([team.manage(message), team.manage(message)]);
  assert.deepEqual(one, { channel: 'direct' });
  assert.deepEqual(two, one);
  await assert.rejects(team.manage({ ...message, agentId: b.row.id }), /too_late/);
  assert.deepEqual(await team.manage({ ...message, agentId: b.row.id, id: id() }), { channel: 'relay' });
  const steers = calls.filter(([method]) => method === 'turn/steer').map(([, data]) => data);
  assert.deepEqual(steers.map(s => s.threadId), ['v1', root]);
  assert.equal(steers[0].expectedTurnId, 'v1-turn');
  assert.match(steers[1].input[0].text, /\/root\/v2.*send_message/);
  await team.manage({ action: 'stop', agentId: b.row.id });
  assert.equal(a.row.status, 'running');
  assert.equal(b.row.status, 'stopping');
  deliver('v2', 'turn/completed', { turn: { id: 'v2-turn', status: 'interrupted' } });
  assert.equal(b.row.status, 'interrupted');
  assert.equal(b.row.channel, undefined);
  await assert.rejects(team.manage({ action: 'stop', agentId: b.row.id }), /too_late/);
  await delay(90);
  const [, notice] = calls.at(-1);
  assert.equal(notice.threadId, root);
  assert.match(notice.input[0].text, /停止.*\/root\/v2/);
  assert.deepEqual(calls.filter(([m]) => m === 'turn/interrupt'), [
    ['turn/interrupt', { threadId: 'v2', turnId: 'v2-turn' }],
  ]);
});

test('全部停止不停止父线程，V2 尚未确认中断时不提前打勾，后续轮次的旧事件不覆盖新进度', async t => {
  const { calls, team, spawn, deliver } = fixture(t);
  const a = spawn('v1'), b = spawn('v2');
  const result = await team.manage({ action: 'stopAll' });
  assert.deepEqual(result, { stopped: 2, requested: 2 });
  assert.equal(a.row.status, 'stopping');
  assert.equal(b.row.status, 'stopping');
  assert.deepEqual(calls.filter(([m]) => m === 'turn/interrupt').map(([, p]) => p.threadId), ['v1', 'v2']);
  deliver('v1', 'turn/completed', { turn: { id: 'v1-turn', status: 'interrupted' } });
  deliver('v2', 'turn/completed', { turn: { id: 'v2-turn', status: 'interrupted' } });
  deliver('v1', 'turn/started', { turn: { id: 'new' } });
  deliver('v1', 'turn/started', { turn: { id: 'v1-turn' } });
  deliver('v1', 'turn/completed', { turn: { id: 'v1-turn', status: 'interrupted' } });
  assert.equal(a.turnId, 'new');
  assert.equal(a.row.status, 'running');
});

test('主线程早于子线程结束时，按目标线程补收结果，停止主线程则向所有子线程发送原生中断', async t => {
  const { team, ctl, calls, spawn, deliver } = fixture(t);
  const a = spawn('v2');
  await team.settle();
  assert.equal(a.row.result, '补收结果');
  assert.equal(a.row.status, 'completed');
  const b = spawn('v1');
  ctl.abort();
  const wait = team.cancelAndWait();
  deliver('v1', 'turn/completed', { turn: { id: 'v1-turn', status: 'interrupted' } });
  await wait;
  assert.equal(b.row.status, 'interrupted');
  assert.deepEqual(calls.filter(([m]) => m === 'turn/interrupt').map(([, p]) => p.threadId), ['v1']);
  await assert.rejects(team.manage({ action: 'stopAll' }), /too_late/);
});

test('正在等待批准的操作归属对应子智能体，拒绝越过权限，结束后无法再申请', async t => {
  const { team, client, spawn, deliver } = fixture(t);
  const child = spawn('v1');
  const gate = Promise.withResolvers(), replies = [], approvals = [];
  team.onApproval = request => { approvals.push(request); return gate.promise; };
  client.child = {};
  client.send = value => replies.push(value);
  const ask = (n) => deliver('v1', 'item/commandExecution/requestApproval', { turnId: 'v1-turn' }, n);
  ask(1);
  await delay(0);
  assert.equal(child.row.status, 'waiting');
  assert.equal(approvals[0].agentName, 'Hubble');
  assert.equal(child.row.channel, undefined);
  gate.resolve('decline');
  await delay(0);
  assert.equal(child.row.status, 'running');
  deliver('v1', 'turn/completed', { turn: { id: 'v1-turn', status: 'completed' } });
  ask(2);
  deliver('v1', 'item/tool/call', { tool: 'remember_preference', turnId: 'v1-turn' }, 3);
  await delay(0);
  assert.equal(approvals.length, 1);
  assert.equal(replies.find(r => r.id === 2).result.decision, 'decline');
  assert.ok(replies.find(r => r.id === 3).error);
});

test('同对话唤醒已结束的原生子线程时生成新的管理编号，历史按钮不能改变新任务', async t => {
  const { team, client, root, ctl, spawn, deliver } = fixture(t);
  const old = spawn('v2');
  await delay(0);
  deliver('v2', 'turn/completed', { turn: { id: old.turnId, status: 'completed' } });
  team.dispose();
  const next = new Subagents({ root, client, signal: ctl.signal, requestId: id(), config: {},
    members: team.members, emit() {} });
  t.after(() => next.dispose());
  client.threads.get(root).team = next;
  deliver('v2', 'turn/started', { turn: { id: old.turnId } });
  assert.equal(next.children.size, 0);
  deliver('v2', 'turn/started', { turn: { id: 'followup' } });
  await delay(0);
  assert.notEqual(next.children.get('v2').row.id, old.row.id);
  assert.equal(next.children.get('v2').row.channel, 'relay');
  await assert.rejects(next.manage({ action: 'stop', agentId: old.row.id }), /too_late/);
});

test('重启后不伪造状态，历史记录没有控制权，不改动已经完成的子任务', () => {
  const message = { agents: [
    { status: 'running', channel: 'direct', canStop: true, activity: [{ kind: 'tool', running: true }] },
    { status: 'completed', result: '42', endedAt: 5 },
  ] };
  finishActivity(message);
  assert.equal(message.agents[0].status, 'unknown');
  assert.equal(message.agents[0].activity[0].stopped, true);
  assert.equal(message.agents[0].canStop, undefined);
  assert.equal(message.agents[0].channel, undefined);
  assert.deepEqual(message.agents[1], { status: 'completed', result: '42', endedAt: 5 });
});

test('桌面自动打开当前子任务，窄屏由用户打开，和执行计划互斥且历史选择只对本轮生效', () => {
  const a = { role: 'assistant', id: 'a', agents: [{}], steps: [{ step: '核对数据', status: 'pending' }] };
  const b = { role: 'assistant', id: 'b' };
  assert.equal(subagentView([a], false), a);
  assert.equal(subagentView([a], true), undefined);
  assert.equal(subagentView([a], false, { turn: 'a', narrow: false }), undefined);
  assert.equal(subagentView([a], false, { turn: 'a', narrow: false, selected: 'a' }), undefined);
  assert.equal(executionView([a], true, { turn: 'a', narrow: true, agents: 'a' }).panel, undefined);
  assert.equal(subagentView([a, b], false), undefined);
  assert.equal(subagentView([a, b], true, { turn: 'b', narrow: true, agents: 'a' }), a);
  assert.equal(subagentView([{ ...a, runtime: { plan: true } }], false), undefined);
});
