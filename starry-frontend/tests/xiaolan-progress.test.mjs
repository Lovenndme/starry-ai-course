import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { displayCommand } from '../scripts/xiaolan/activity.mjs';
import { turnProgress } from '../scripts/xiaolan/turn-progress.mjs';
import { createCommandFailureGuard } from '../scripts/xiaolan/failure-guard.mjs';

function fixture(provider = 'deepseek', media = []) {
  const events = [];
  const emit = (type, value) => events.push({ type, value });
  const cwd = path.resolve('测试空间');
  const log = turnProgress({ config: { deepseek: { key: 'fake-credential-for-tests' } }, cwd, media, provider, emit });
  const client = new CodexClient({});
  client.threads.set('t', { turnId: 'now', onEvent(method, params) {
    if (params.item?.type === 'agentMessage' || method === 'item/agentMessage/delta') log.message(method, params);
    else log.tool(method, params);
  } });
  const send = (method, params) => client.receive({ method, params: { threadId: 't', turnId: 'now', ...params } });
  const start = item => send('item/started', { item });
  const end = item => send('item/completed', { item });
  const delta = (itemId, delta) => send('item/agentMessage/delta', { itemId, delta });
  const output = (itemId, delta) => send('item/commandExecution/outputDelta', { itemId, delta });
  const rows = () => [...new Map(events.filter(e => e.type === 'progress').map(e => [e.value.id, e.value])).values()];
  return { start, end, delta, output, send, events, rows, cwd, finish: log.finish, dispose: log.dispose };
}

const shell = id => ({ type: 'commandExecution', id, command: 'Get-Content 星空.csv' });
const text = (id, phase) => ({ type: 'agentMessage', id, phase });

test('命令失败熔断，允许一次相同命令修正但阻止无限重试', () => {
  const guard = createCommandFailureGuard();
  const failed = command => ({ type: 'commandExecution', command, exitCode: 1 });
  assert.equal(guard.observe(failed('apply_patch --same')), undefined);
  assert.deepEqual(guard.observe(failed('apply_patch --same')), { count: 2, consecutive: 2 });

  const reset = createCommandFailureGuard();
  assert.equal(reset.observe(failed('one')), undefined);
  assert.equal(reset.observe({ type: 'commandExecution', command: 'one', exitCode: 0 }), undefined);
  assert.equal(reset.observe(failed('one')), undefined);
  assert.equal(reset.observe(failed('two')), undefined);
  assert.equal(reset.observe(failed('three')), undefined);
  assert.deepEqual(reset.observe(failed('four')), { count: 1, consecutive: 4 });
});

test('代理级熔断会停止重复命令，并把停止状态公开给首页小蓝', async () => {
  const events = [];
  const item = id => ({ type: 'commandExecution', id, command: 'apply_patch --same', exitCode: 1 });
  const client = {
    epoch: 1,
    async ready() {},
    async startThread() { return 'thread'; },
    async run(_threadId, _input, options) {
      options.onStart?.('turn');
      for (const id of ['one', 'two']) {
        options.onEvent('item/started', { item: item(id) });
        options.onEvent('item/completed', { item: item(id) });
      }
    },
    release() {},
    close() {},
  };
  const agent = new HomeAgent({ mode: 'deepseek', model: 'deepseek-test', reasoning: 'max' }, client);
  try {
    await assert.rejects(agent.runOnClient(client, {
      id: 'chat',
      messages: [{ role: 'user', text: '测试失败熔断', media: [] }],
      emit: (type, value) => events.push({ type, value }),
      signal: new AbortController().signal,
      load: async () => Buffer.alloc(0),
      save: async () => {},
      cwd: path.resolve('测试空间'),
      profile: { provider: 'deepseek', model: 'deepseek-test', effort: 'max' },
    }), error => error?.message === 'repeated_tool_failure');
  } finally {
    agent.close();
  }
  assert.equal(events.some(event => event.type === 'status' && event.value === '已停止重复重试'), true);
  assert.equal(events.some(event => event.type === 'progress' && /停止继续重试/.test(event.value?.text)), true);
});

test('无阶段标记和兼容网关误标 final_answer 都按工具分界，不把多次进度写进答案', () => {
  for (const phase of [null, 'final_answer', 'partial_answer']) {
    const f = fixture();
    f.start(text('a', phase));
    f.delta('a', '先读');
    assert.equal(f.events.at(-1).type, 'previewDelta');
    f.end({ ...text('a', phase), text: '先读表格。' });
    f.start(shell('b'));
    assert.deepEqual(f.rows().map(r => r.kind), ['update', 'tool']);
    assert.equal(f.rows()[1].running, true);
    f.output('b', '7\n');
    assert.equal(f.rows()[1].output, '7');
    f.end({ ...shell('b'), aggregatedOutput: '7\n13\n', exitCode: 0, durationMs: 530 });
    f.end({ ...text('c', phase), text: '看到了两个数。' });
    f.start(shell('d'));
    f.end({ ...shell('d'), aggregatedOutput: '20' });
    f.start(text('e', phase));
    f.delta('e', '合计 20');
    f.end({ ...text('e', phase), text: '合计 20' });
    f.finish();
    assert.deepEqual(f.events.filter(e => e.type === 'delta').map(e => e.value), ['合计 20']);
    assert.deepEqual(f.rows().map(r => r.text || r.output), ['先读表格。', '7\n13', '看到了两个数。', '20']);
    assert.equal(f.rows()[1].duration, 530);
    assert.equal(f.rows()[1].running, false);
  }
});

test('GPT 公开进度和答案都实时显示，命令按启动顺序原地刷新，忽略过期和私有事件', () => {
  const f = fixture('openai');
  f.start(text('w', 'commentary'));
  f.delta('w', '看文件');
  assert.equal(f.rows()[0].text, '看文件');
  f.end({ ...text('w', 'commentary'), text: '看文件内容。' });
  f.start(shell('one'));
  f.start(shell('two'));
  f.end({ ...shell('two'), exitCode: 2, aggregatedOutput: '第二条未找到文件' });
  f.send('item/commandExecution/outputDelta', { turnId: 'old', itemId: 'one', delta: '不应显示\n' });
  f.send('item/reasoning/textDelta', { itemId: 'one', delta: '不应显示\n' });
  f.end({ type: 'reasoning', summary: ['不应显示'] });
  f.output('one', '第一条\n');
  f.end({ ...shell('one'), exitCode: 0 });
  f.start(text('final', 'final_answer'));
  f.delta('final', '已处理');
  assert.equal(f.events.at(-1).type, 'delta');
  f.end({ ...text('final', 'final_answer'), text: '已处理' });
  f.finish();
  assert.deepEqual(f.rows().map(e => e.text || e.output), ['看文件内容。', '第一条', '第二条未找到文件']);
  assert.equal(f.rows()[2].failed, true);
  assert.doesNotMatch(JSON.stringify(f.events), /不应显示/);
  assert.equal(f.events.filter(e => e.type === 'delta').length, 1);
});

test('沉默工具轮次按实际动作在首条、连续四次和失败后补进度，纯文字不插入提示', () => {
  const f = fixture();
  for (let i = 0; i < 6; ++i) {
    f.start(shell(String(i)));
    f.end({ ...shell(String(i)), exitCode: i === 4 ? 1 : 0 });
  }
  assert.deepEqual(f.rows().map(e => e.kind), ['update','tool','tool','tool','tool','update','tool','update','tool']);
  assert.match(f.rows()[7].text, /未成功/);
  const simple = fixture();
  simple.end({ ...text('a', null), text: '你好！' });
  simple.finish();
  assert.deepEqual(simple.rows(), []);
  assert.equal(simple.events.at(-1).value, '你好！');
});

test('输出短时间连发时补发最后一行，工具停止或本轮退出后取消待发更新', async () => {
  const a = fixture(), b = fixture(), c = fixture();
  for (const f of [a, b, c]) {
    f.start(shell('x'));
    f.output('x', '第一行\n');
    f.output('x', '第二行\n');
  }
  b.end({ ...shell('x'), aggregatedOutput: '已完成', exitCode: 0 });
  c.dispose();
  const countAfterStop = c.events.length;
  await delay(150);
  assert.equal(a.rows()[1].output, '第一行\n第二行');
  assert.equal(a.rows()[1].running, true);
  assert.equal(b.rows()[1].output, '已完成');
  assert.equal(b.rows()[1].running, false);
  assert.equal(c.events.length, countAfterStop);
});

test('命令去除 PowerShell 启动器和转义，敏感文件、分片凭据、私有参数不进入展示事件', () => {
  const wrapper = '"C:\\Program Files\\PowerShell\\pwsh.exe" -NoProfile -Command ';
  const body = 'try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch {}\n';
  assert.equal(displayCommand(wrapper + "'" + body + "Get-Content '\"'星表.csv'\""), "Get-Content '星表.csv'");
  assert.equal(displayCommand('node probe.js'), 'node probe.js');
  const f = fixture();
  f.start(shell('a'));
  f.output('a', '公开\nfake-credential-');
  f.output('a', 'for-tests\n');
  f.end({ ...shell('a'), aggregatedOutput: 'token=hidden_value\nAuthorization: Bearer private_data\nok' });
  f.end({ ...shell('b'), command: 'Get-Content .env', aggregatedOutput: 'private_data' });
  f.end({ type: 'mcpToolCall', id: 'm', server: 'local', tool: 'query',
    arguments: { apiKey: 'private_data' }, result: { structuredContent: 'private_data' } });
  f.end({ type: 'fileChange', id: 'edit', changes: [{ path: '.env', diff: 'private_data' }] });
  assert.doesNotMatch(JSON.stringify(f.events), /fake-credential|private_data|hidden_value/);
  assert.match(f.rows()[1].output, /ok/);
  assert.equal(f.rows()[3].detail, 'local · query');
});

test('补丁与工具进度逐步刷新，只引用本会话的图片，限制单条日志大小', () => {
  const image = { relativePath: 'inputs/a.png', name: 'a.png' };
  const f = fixture('openai', [image]);
  f.start({ type: 'fileChange', id: 'file', changes: [] });
  f.send('item/fileChange/patchUpdated', { itemId: 'file', changes: [{ path: '表.txt', diff: '+天鹅座' }] });
  assert.match(f.rows()[1].output, /天鹅座/);
  f.end({ type: 'fileChange', id: 'file' });
  f.start({ type: 'mcpToolCall', id: 'm', server: 'test', tool: 'echo' });
  f.send('item/mcpToolCall/progress', { itemId: 'm', message: '正在载入' });
  assert.equal(f.rows()[2].output, '正在载入');
  f.end({ type: 'imageView', id: 'p', path: path.resolve(f.cwd, 'inputs/a.png') });
  f.end({ type: 'imageView', id: 'p2', path: '../inputs/a.png' });
  assert.equal(f.rows()[3].image, image);
  assert.equal(f.rows()[4].image, undefined);
  f.end({ ...shell('o'), aggregatedOutput: 'x'.repeat(50000) });
  assert.equal(f.rows().at(-1).output.length, 12000);
  assert.equal(f.rows().at(-1).truncated, true);
});
