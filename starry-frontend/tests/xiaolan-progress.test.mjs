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
    else if (params.item?.type === 'reasoning' || method.startsWith('item/reasoning/summary')) log.summary(method, params);
    else log.tool(method, params);
  } });
  const send = (method, params) => client.receive({ method, params: { threadId: 't', turnId: 'now', ...params } });
  const start = item => send('item/started', { item });
  const end = item => send('item/completed', { item });
  const delta = (itemId, delta) => send('item/agentMessage/delta', { itemId, delta });
  const output = (itemId, delta) => send('item/commandExecution/outputDelta', { itemId, delta });
  const rows = () => [...new Map(events.filter(e => e.type === 'progress').map(e => [e.value.id, e.value])).values()];
  return { start, end, delta, output, send, events, rows, cwd, tool: log.tool, finish: log.finish, dispose: log.dispose };
}

const shell = id => ({ type: 'commandExecution', id, command: 'Get-Content 星空.csv' });
const text = (id, phase) => ({ type: 'agentMessage', id, phase });

test('所有 provider 在 turn/start 请求自动摘要', async () => {
  for (const mode of ['chatgpt', 'api', 'deepseek']) {
    const cli = new CodexClient({ mode });
    let request;
    cli.rpc = async (method, params) => {
      assert.equal(method, 'turn/start');
      request = params;
      return { turn: { id: 'now' } };
    };
    const job = cli.run('t', [], { signal: new AbortController().signal, effort: 'max' });
    cli.receive({ method: 'turn/completed', params: { threadId: 't', turn: { id: 'now', status: 'completed' } } });
    await job;
    assert.equal(request.effort, 'max');
    assert.equal(request.summary, 'auto');
  }
});

test('客户端只转发公开摘要事件，兼容网关只保留开始和结束信号', () => {
  for (const mode of ['chatgpt', 'api', 'deepseek']) {
    const cli = new CodexClient({ mode });
    const events = [];
    cli.threads.set('t', { turnId: 'now', onEvent: (method, params) => events.push([method, params]) });
    const send = (method, data) => cli.receive({ method, params: { threadId: 't', turnId: 'now', ...data } });
    const item = { type: 'reasoning', id: 'r', content: ['不可转发'], summary: ['**标记方位**'] };
    send('item/started', { item });
    send('item/reasoning/textDelta', { itemId: 'r', delta: '不可转发' });
    send('item/reasoning/summaryPartAdded', { itemId: 'r', summaryIndex: 0 });
    send('item/reasoning/summaryTextDelta', { itemId: 'r', summaryIndex: 0, delta: '**标记方位**' });
    send('item/completed', { item });
    assert.equal(events.length, 4);
    assert.doesNotMatch(JSON.stringify(events), /不可转发/);
    assert.equal(JSON.stringify(events).includes('标记方位'), true);
  }
});

test('标题按分段流式拼接，后一标题替换前一条，不进入回复、步骤或工具记录', () => {
  const f = fixture('openai');
  const titles = () => f.events.filter(e => e.type === 'liveTitle').map(e => e.value);
  const reasoning = { type: 'reasoning', id: 'r1' };
  const piece = (summaryIndex, delta, params = {}) => f.send('item/reasoning/summaryTextDelta',
    { itemId: 'r1', summaryIndex, delta, ...params });
  f.start(reasoning);
  piece(0, '*');
  piece(0, '*Designing SVG lay');
  assert.deepEqual(titles(), []);
  piece(0, 'out**');
  assert.deepEqual(titles(), ['Designing SVG layout']);
  piece(0, '\n\n不应显示正文');
  f.send('item/reasoning/summaryPartAdded', { itemId: 'r1', summaryIndex: 1 });
  piece(1, '**Planning machine');
  piece(1, ' base**');
  piece(0, '**不应显示旧段**');
  piece(2, '**不应显示旧轮**', { turnId: 'old' });
  piece(2, '**不应显示其他会话**', { threadId: 'another' });
  f.end({ ...reasoning, summary: ['**Designing SVG layout**', '**Planning machine base**'], content: ['不应显示'] });
  piece(3, '**不应显示迟到段**');
  assert.deepEqual(titles(), ['Designing SVG layout', 'Planning machine base']);
  assert.deepEqual(f.rows(), []);
  f.start(shell('command'));
  assert.equal(titles().at(-1), '');
  f.end({ ...shell('command'), exitCode: 0 });
  f.end({ type: 'reasoning', id: 'r2', summary: ['**前序**', '**正在定位北极星**\n\n不应显示正文'] });
  assert.equal(titles().at(-1), '正在定位北极星');
  f.start(text('note', 'commentary'));
  f.end({ ...text('note', 'commentary'), text: '已经标出了七颗星。' });
  assert.equal(titles().at(-1), '');
  f.start({ type: 'reasoning', id: 'r3' });
  f.send('item/reasoning/summaryTextDelta', { itemId: 'r3', summaryIndex: 0, delta: '**Finishing the map**' });
  f.start(text('answer', 'final_answer'));
  f.end({ ...text('answer', 'final_answer'), text: '完成。' });
  f.send('item/reasoning/summaryTextDelta', { itemId: 'r3', summaryIndex: 1, delta: '**不应显示迟到标题**' });
  f.finish();
  assert.deepEqual(titles().slice(-2), ['Finishing the map', '']);
  assert.deepEqual(f.rows().map(e => e.kind), ['tool', 'update']);
  assert.deepEqual(f.events.filter(e => e.type === 'delta').map(e => e.value), ['完成。']);
  assert.doesNotMatch(JSON.stringify(f.events), /不应显示|r[123]/);
});

test('摘要状态只能来自完整公开短标题，不取正文、密钥、路径、私有流或未标明性质的兼容接口文本', () => {
  for (const provider of ['openai', 'deepseek']) {
    const f = fixture(provider);
    const item = { type: 'reasoning', id: 'secret' };
    f.start(item);
    f.send('item/reasoning/textDelta', { itemId: item.id, delta: '**私有内容**' });
    const sections = ['不应显示', '正文\n**不应显示**', '**不应显示\n第二行**', '**fake-credential-for-tests**',
      '**Bearer somethingprivate**', '**<script>**', '**a'.padEnd(202, 'a') + '**',
      '**阅读 auth.json**', '**检查 ' + f.cwd + '**', '**不应显示**普通正文', '**不应显示\u202e**'];
    if (provider === 'deepseek') sections.push('兼容网关的长文开头\n\n很长的文本');
    sections.forEach((delta, summaryIndex) =>
      f.send('item/reasoning/summaryTextDelta', { itemId: item.id, summaryIndex, delta }));
    f.end({ ...item, content: ['**私有内容**'], summary: sections });
    f.finish();
    assert.equal(f.events.some(e => e.type === 'liveTitle'), false);
    assert.doesNotMatch(JSON.stringify(f.events), /私有|不应显示|credential|script|Bearer/);
  }
});

test('DeepSeek 标题由模型公开摘要即时生成，非固定状态文案', () => {
  const f = fixture('deepseek');
  const titles = () => f.events.filter(e => e.type === 'liveTitle').map(e => e.value);
  const item = { type: 'reasoning', id: 'ds-title' };
  f.start(item);
  f.send('item/reasoning/summaryTextDelta', { itemId: item.id, summaryIndex: 0, delta: '**定位北极星**' });
  f.send('item/reasoning/summaryPartAdded', { itemId: item.id, summaryIndex: 1 });
  f.send('item/reasoning/summaryTextDelta', { itemId: item.id, summaryIndex: 1, delta: '**绘制竖屏星图**' });
  assert.deepEqual(titles(), ['定位北极星', '绘制竖屏星图']);
  assert.equal(titles().includes('等待 DeepSeek 回复'), false);
  f.end({ ...item, summary: ['**定位北极星**', '**绘制竖屏星图**'] });
  f.finish();
  assert.equal(titles().at(-1), '');
});

test('DeepSeek 兼容网关返回普通公开摘要时，标题取模型摘要的第一句', () => {
  const f = fixture('deepseek');
  const titles = () => f.events.filter(e => e.type === 'liveTitle').map(e => e.value);
  const item = { type: 'reasoning', id: 'ds-prose' };
  f.start(item);
  f.send('item/reasoning/summaryTextDelta', {
    itemId: item.id, summaryIndex: 0,
    delta: 'We need to map the task before choosing the next tool. This second sentence stays out of the caption.'
  });
  assert.deepEqual(titles(), ['We need to map the task before choosing the next tool.']);
  assert.equal(titles().includes('等待 DeepSeek 回复'), false);
});

test('DeepSeek 公开进度首行标题进入灰字，正文不重复显示标题', () => {
  const f = fixture('deepseek');
  const titles = () => f.events.filter(e => e.type === 'liveTitle').map(e => e.value);
  f.start(text('ds-note', 'commentary'));
  f.delta('ds-note', '**检查星图布局**');
  assert.equal(titles().at(-1), '检查星图布局');
  f.end({
    ...text('ds-note', 'commentary'),
    text: '**检查星图布局**\n\n我会先确认页面结构，再继续下一步。',
  });
  assert.deepEqual(titles(), ['检查星图布局']);
  assert.equal(f.rows().at(-1).text, '我会先确认页面结构，再继续下一步。');
  f.start(shell('ds-command'));
  assert.equal(titles().at(-1), '检查星图布局');
  f.finish();
  assert.equal(titles().at(-1), '');
});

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
  assert.deepEqual(events.filter(e => e.type === 'status').slice(-2).map(e => e.value),
    ['正在停止重复重试', '已停止重复重试']);
  assert.equal(events.some(event => event.type === 'progress' && event.value.kind === 'update'), false);
  assert.equal(events.filter(event => event.type === 'progress' && event.value.failed && !event.value.running).length, 2);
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

test('连续执行和失败均不编造第一人称进度，真实说明仍在对应工具前出现', () => {
  const f = fixture();
  for (let i = 0; i < 12; ++i) {
    if (i === 6) f.end({ ...text('discovery', 'commentary'), text: '文件名含空格，我会把路径作为一个参数传进去。' });
    f.start(shell(String(i)));
    f.end({ ...shell(String(i)), exitCode: i === 4 ? 1 : 0 });
  }
  assert.equal(f.rows().length, 13);
  assert.equal(f.rows()[4].failed, true);
  assert.equal(f.rows()[6].text, '文件名含空格，我会把路径作为一个参数传进去。');
  assert.equal(f.rows().filter(e => e.kind === 'tool').length, 12);
  assert.equal(f.events.at(-1).value, '等待 DeepSeek 回复');
  assert.ok(f.rows().every(e => Number.isSafeInteger(e.updatedAt)));
  assert.doesNotMatch(JSON.stringify(f.events), /运行命令并查看结果|已完成 \d+ 项操作|刚才有操作未成功|正在处理/);
  const simple = fixture();
  simple.end({ ...text('a', null), text: '你好！' });
  simple.finish();
  assert.deepEqual(simple.rows(), []);
  assert.equal(simple.events.at(-1).value, '你好！');
});

test('只把首次合并后的原始结果交给熔断，展示脱敏回执和模型原话', () => {
  const f = fixture();
  const start = { ...shell('native-1'), status: 'inProgress' };
  assert.equal(f.tool('item/started', { item: start }), undefined);
  f.output(start.id, 'fake-credential-');
  f.output(start.id, 'for-tests\n未找到文件');
  const end = { item: { type: start.type, id: start.id, command: null, exitCode: 2 } };
  const result = f.tool('item/completed', end);
  assert.equal(result.command, start.command);
  assert.equal(result.aggregatedOutput, 'fake-credential-for-tests\n未找到文件');
  assert.equal(result.exitCode, 2);
  assert.notEqual(result.status, 'inProgress');
  assert.equal(f.tool('item/completed', end), undefined);
  f.start(start);
  f.output(start.id, '迟到的输出\n');
  assert.equal(f.rows().length, 1);
  assert.equal(f.rows()[0].failed, true);
  assert.match(f.rows()[0].output, /未找到文件/);
  assert.doesNotMatch(JSON.stringify(f.rows()), /fake-credential|native-1|迟到的输出/);
  f.start(text('a', 'commentary'));
  f.delta('a', '当前目录下没有这张表。');
  f.end({ ...text('a', 'commentary'), text: '当前目录下没有这张表。' });
  f.end({ ...text('a', 'commentary'), text: '当前目录下没有这张表。' });
  f.start(text('b', 'final_answer'));
  f.delta('b', '请上传这张表。');
  f.end({ ...text('b', 'final_answer'), text: '请上传这张表。' });
  f.finish();
  f.dispose();
  f.end(shell('late'));
  assert.deepEqual(f.rows().filter(row => row.kind === 'update').map(row => row.text), ['当前目录下没有这张表。']);
  assert.equal(f.rows().length, 2);
  assert.deepEqual(f.events.filter(e => e.type === 'delta').map(e => e.value), ['请上传这张表。']);
});

test('并行工具只显示真实回执，最后一项结束才切回等待，取消后不再显示迟到消息', () => {
  const f = fixture('openai');
  f.start(shell('a'));
  f.start(shell('b'));
  f.end(shell('b'));
  assert.equal(f.events.at(-1).value, '正在执行工具');
  f.end(shell('a'));
  assert.equal(f.events.at(-1).value, '等待模型回复');
  f.dispose();
  f.end({ ...text('late', 'commentary'), text: '已经完成了。' });
  assert.deepEqual(f.rows().map(row => row.kind), ['tool', 'tool']);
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
  assert.equal(a.rows()[0].output, '第一行\n第二行');
  assert.equal(a.rows()[0].running, true);
  assert.equal(b.rows()[0].output, '已完成');
  assert.equal(b.rows()[0].running, false);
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
  assert.match(f.rows()[0].output, /ok/);
  assert.equal(f.rows()[2].detail, 'local · query');
});

test('补丁与工具进度逐步刷新，只引用本会话的图片，限制单条日志大小', () => {
  const image = { relativePath: 'inputs/a.png', name: 'a.png' };
  const f = fixture('openai', [image]);
  f.start({ type: 'fileChange', id: 'file', changes: [] });
  f.send('item/fileChange/patchUpdated', { itemId: 'file', changes: [{ path: '表.txt', diff: '+天鹅座' }] });
  assert.match(f.rows()[0].output, /天鹅座/);
  f.end({ type: 'fileChange', id: 'file' });
  f.start({ type: 'mcpToolCall', id: 'm', server: 'test', tool: 'echo' });
  f.send('item/mcpToolCall/progress', { itemId: 'm', message: '正在载入' });
  assert.equal(f.rows()[1].output, '正在载入');
  f.end({ type: 'imageView', id: 'p', path: path.resolve(f.cwd, 'inputs/a.png') });
  f.end({ type: 'imageView', id: 'p2', path: '../inputs/a.png' });
  assert.equal(f.rows()[2].image, image);
  assert.equal(f.rows()[3].image, undefined);
  f.end({ ...shell('o'), aggregatedOutput: 'x'.repeat(50000) });
  assert.equal(f.rows().at(-1).output.length, 12000);
  assert.equal(f.rows().at(-1).truncated, true);
});
