import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { CodexClient, launchOptions } from '../scripts/xiaolan/codex.mjs';

const readonly = { type: 'readOnly', networkAccess: false };
const signal = () => AbortSignal.timeout(5000);

test('计划进程不加载共享插件、外部工具或授权，并保留普通进程的设置', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xl-plan-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const options = { dir, mode: 'deepseek', permission: 'full', key: 'fixture',
    sharingFlags: async () => ['plugins.foo.enabled=true'] };
  const planning = await launchOptions({ ...options, plan: true });
  const normal = await launchOptions(options);
  for (const setting of ['sandbox_mode="read-only"', 'approval_policy="never"', 'features.plugins=false',
    'features.apps=false', 'features.hooks=false', 'features.browser_use=false', 'features.computer_use=false']) {
    assert.ok(planning.args.includes(setting), setting);
  }
  assert.ok(!planning.args.includes('plugins.foo.enabled=true'));
  assert.ok(planning.args.includes('tools.update_plan.enabled=false'));
  assert.ok(!planning.args.includes('tools.update_plan.enabled=true'));
  assert.ok(normal.args.includes('tools.update_plan.enabled=true'));
  assert.ok(normal.args.includes('plugins.foo.enabled=true'));
  assert.ok(normal.args.includes('sandbox_mode="danger-full-access"'));
  assert.equal(normal.env.CODEX_HOME, planning.env.CODEX_HOME);
});

test('两种模型三档权限在同一原生会话切换只读，实施恢复原沙箱、审批和工具', async t => {
  const model = 'test-model', cwd = await mkdtemp(path.join(tmpdir(), 'xl-plan-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const starts = [], turns = [];
  t.mock.method(CodexClient.prototype, 'connect', async function () { this.epoch++; });
  t.mock.method(CodexClient.prototype, 'rpc', async function (method, p) {
    if (method === 'config/read') return { config: { windows: { sandbox: 'elevated' }, mcp_servers: { local: {} } } };
    if (method === 'mcpServerStatus/list') return { data: [{ runtimeStatus: 'disabled' }] };
    if (method === 'thread/start' || method === 'thread/resume') {
      starts.push({ client: this, method, p });
      const sandbox = p.sandbox === 'read-only' ? readonly
        : { type: p.sandbox === 'workspace-write' ? 'workspaceWrite' : 'dangerFullAccess' };
      return { thread: { id: p.threadId || 'original' }, model, sandbox,
        approvalPolicy: p.approvalPolicy, approvalsReviewer: p.approvalsReviewer };
    }
    assert.equal(method, 'turn/start');
    turns.push(p);
    const turn = { id: 'turn-' + turns.length, status: 'completed' };
    this.receive({ method: 'turn/started', params: { threadId: p.threadId, turn } });
    this.receive({ method: 'turn/completed', params: { threadId: p.threadId, turn } });
    return { turn };
  });
  for (const provider of ['openai', 'deepseek']) for (const [permission, sandbox, policy, reviewer] of [
    ['full', 'dangerFullAccess', 'never', 'user'],
    ['approve', 'workspaceWrite', 'on-request', 'auto_review'],
    ['ask', 'workspaceWrite', 'on-request', 'user'],
  ]) {
    starts.length = turns.length = 0;
    const agent = new HomeAgent({ mode: 'api', model, deepseek: { model } });
    t.after(() => agent.close());
    const native = {}, messages = [], runtime = [];
    for (const plan of [false, true, true, false]) {
      messages.push({ id: 'q-' + messages.length, role: 'user', text: '说明', media: [] });
      await agent.run({ id: 'conversation', native, messages, cwd, permission, plan, signal: signal(),
        profile: { model, effort: 'max', provider },
        emit(event, data) { if (event === 'runtime') runtime.push(data); } });
      messages.push({ role: 'assistant', text: '答复', media: [], ...(plan && { proposal: '准备内容，写入文件' }) });
    }
    assert.deepEqual(starts.map(s => s.method), ['thread/start', 'thread/resume', 'thread/resume']);
    assert.notEqual(starts[0].client, starts[1].client);
    assert.equal(starts[0].client, starts[2].client);
    const plan = starts[1].p;
    assert.equal(plan.sandbox, 'read-only');
    assert.equal(plan.approvalPolicy, 'never');
    assert.equal(plan.approvalsReviewer, 'user');
    assert.equal(plan.config['windows.sandbox'], undefined);
    assert.equal(plan.config['shell_environment_policy.set'], undefined);
    assert.equal(plan.config['tools.update_plan.enabled'], false);
    assert.equal(plan.config.mcp_servers.local.enabled, false);
    assert.equal(starts[2].p.config.mcp_servers, undefined);
    assert.deepEqual(turns.map(p => p.threadId), Array(4).fill('original'));
    assert.deepEqual(turns.map(p => p.collaborationMode?.mode), [undefined, 'plan', 'plan', 'default']);
    assert.deepEqual(runtime.map(r => r.sandbox), [sandbox, 'readOnly', 'readOnly', sandbox]);
    for (const p of turns.slice(1, 3)) {
      assert.deepEqual(p.sandboxPolicy, readonly);
      assert.equal(p.approvalPolicy, 'never');
      assert.equal(p.approvalsReviewer, 'user');
      assert.equal(p.additionalContext?.files, undefined, '只读轮次不能继承写入提示');
    }
    if (provider === 'deepseek') {
      assert.doesNotMatch(turns[0].additionalContext.files?.value || '', /update_plan/);
      assert.match(turns[3].additionalContext.files.value, /update_plan.*逐项执行/);
    }
    assert.equal(turns[3].sandboxPolicy.type, sandbox);
    assert.equal(turns[3].approvalPolicy, policy);
    assert.equal(turns[3].approvalsReviewer, reviewer);
    if (process.platform === 'win32') {
      if (sandbox === 'workspaceWrite') {
        assert.equal(turns[3].sandboxPolicy.excludeTmpdirEnvVar, true);
        assert.equal(turns[3].sandboxPolicy.excludeSlashTmp, true);
        assert.deepEqual(turns[3].sandboxPolicy.writableRoots, [cwd]);
        const temp = path.join(cwd, '.tmp');
        assert.deepEqual(starts[0].p.config['shell_environment_policy.set'], { TEMP: temp, TMP: temp },
          '用户的 TEMP 在沙盒里写不进去，PowerShell 会限制自己，中文变成乱码。给它对话文件夹里的一处');
        assert.ok((await stat(temp)).isDirectory());
      } else {
        assert.equal(starts[0].p.config['shell_environment_policy.set'], undefined);
      }
      if (provider === 'deepseek') {
        assert.match(turns[3].additionalContext.files.value, /Set-Content/);
        assert.doesNotMatch(turns[3].additionalContext.files.value, /write_output/, '普通工作区不应宣称有直写工具');
      }
    }
  }
});

test('原生只读回执、网络权限或 MCP 禁用状态不合预期时，在调用模型前停止', async () => {
  for (const [sandbox, status] of [[{ type: 'dangerFullAccess' }], [{ type: 'workspaceWrite' }],
    [{ ...readonly, networkAccess: true }], [readonly, 'connected']]) {
    const client = new CodexClient({ model: 'gpt-test', plan: true });
    client.ready = async () => {};
    client.rpc = async (method, params) => {
      if (method === 'config/read') return { config: {} };
      if (method === 'mcpServerStatus/list') return params.cursor
        ? { data: [{ runtimeStatus: status }] } : { data: [], nextCursor: 'more' };
      assert.equal(method, 'thread/start');
      if (process.platform === 'win32') assert.equal(params.config['windows.sandbox'], 'unelevated');
      return { thread: { id: 'T' }, model: 'gpt-test', sandbox, approvalPolicy: 'never', approvalsReviewer: 'user' };
    };
    await assert.rejects(client.startThread({}), /permission_mismatch/);
    await assert.rejects(client.run('T', [], { signal: signal(), collaboration: 'default' }), /permission_mismatch/);
  }
});

test('计划拒绝动态写工具和提权，仍可回答原生问题', async () => {
  const client = new CodexClient({ plan: true }), answers = [], approvals = [];
  client.child = { stdin: { end() {} }, exitCode: 0 };
  client.send = response => answers[response.id] = response.result;
  client.rpc = async () => ({ turn: { id: 'round' } });
  let calls = 0;
  const run = client.run('T', [], { collaboration: 'plan', signal: signal(), onEvent() {},
    tool: () => { calls++; }, onApproval: item => {
      approvals.push(item.kind);
      return { decision: 'accept', answers: ['蓝色'] };
    } });
  const request = (id, method, params) => client.receive({ id, method, params: { threadId: 'T', turnId: 'round', ...params } });
  request(1, 'item/commandExecution/requestApproval');
  request(2, 'item/fileChange/requestApproval');
  request(3, 'item/permissions/requestApproval', { permissions: { network: { enabled: true } } });
  request(4, 'mcpServer/elicitation/request', { mode: 'form' });
  request(5, 'item/tool/requestUserInput', { questions: [{ id: 'color' }] });
  request(6, 'item/tool/call', { tool: 'write_output' });
  request(7, 'item/tool/call', { tool: 'render_art' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(answers[1].decision, 'decline');
  assert.equal(answers[2].decision, 'decline');
  assert.deepEqual(answers[3].permissions, {});
  assert.equal(answers[4].action, 'decline');
  assert.deepEqual(answers[5].answers.color.answers, ['蓝色']);
  assert.deepEqual(approvals, ['item/tool/requestUserInput']);
  assert.equal(answers[6].success, false);
  assert.equal(answers[7].success, false);
  assert.equal(calls, 0);
  client.receive({ method: 'turn/completed', params: { threadId: 'T', turn: { id: 'round', status: 'completed' } } });
  await run;
  client.close();
});
