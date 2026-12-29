import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { displayCommand, publicActivity } from '../scripts/xiaolan/activity.mjs';
import { turnProgress } from '../scripts/xiaolan/turn-progress.mjs';

function fixture(provider = 'deepseek', media = [], options = {}) {
  const events = [];
  const emit = (type, value) => events.push({ type, value });
  const cwd = path.resolve('测试空间');
  const log = turnProgress({ config: { deepseek: { key: 'fake-credential-for-tests' } }, cwd, media, provider, emit, ...options });
  const client = new CodexClient({});
  client.threads.set('t', { turnId: 'now', onEvent(method, params) {
    if (params.item?.type === 'agentMessage' || method === 'item/agentMessage/delta') log.message(method, params);
    else if (params.item?.type === 'reasoning' || method.startsWith('item/reasoning/summary')) log.summary(method, params);
    else if (method === 'turn/plan/updated') log.steps(params.plan);
    else log.tool(method, params);
  } });
  const send = (method, params) => client.receive({ method, params: { threadId: 't', turnId: 'now', ...params } });
  const start = item => send('item/started', { item });
  const end = item => send('item/completed', { item });
  const delta = (itemId, delta) => send('item/agentMessage/delta', { itemId, delta });
  const output = (itemId, delta) => send('item/commandExecution/outputDelta', { itemId, delta });
  const rows = () => [...new Map(events.filter(e => e.type === 'progress').map(e => [e.value.id, e.value])).values()];
  return { start, end, delta, output, send, events, rows, cwd, finish: log.finish, dispose: log.dispose,
    continueIfNeeded: log.continueIfNeeded };
}

const shell = id => ({ type: 'commandExecution', id, command: 'Get-Content 星空.csv' });
const text = (id, phase) => ({ type: 'agentMessage', id, phase });

test('原生执行清单只公开本轮脱敏后的步骤，保留第 32 项之后的未完成任务', () => {
  for (const provider of ['openai', 'deepseek']) {
    const f = fixture(provider);
    const plan = Array.from({ length: 70 }, (_, i) => ({ step: '任务 ' + i, status: 'completed' }));
    plan[0].step = f.cwd + '/文档\n  fake-credential-for-tests';
    plan.at(-1).status = 'inProgress';
    f.send('turn/plan/updated', { turnId: 'old', plan });
    f.send('turn/plan/updated', { plan, explanation: 'secret' });
    plan.at(-1).status = 'completed';
    f.send('turn/plan/updated', { plan });
    f.finish();
    f.send('turn/plan/updated', { plan: [] });
    const snapshots = f.events.filter(e => e.type === 'steps').map(e => e.value);
    assert.equal(snapshots.length, 2);
    assert.equal(snapshots[0].length, 70);
    assert.equal(snapshots[0][0].step, './文档 [已隐藏]');
    assert.deepEqual(snapshots.map(s => s.at(-1).status), ['inProgress', 'completed']);
    assert.doesNotMatch(JSON.stringify(snapshots), /secret|fake-credential|测试空间/);
    assert.equal(f.rows().length, 0);
  }
});

test('清单异常或超出上限时不把截断后的片段算作完整进度', () => {
  const f = fixture();
  const task = { step: '阅读', status: 'completed' };
  for (const plan of [[task, { step: ' ', status: 'pending' }], [task, { ...task, status: 'bogus' }],
    Array(256).fill(task).concat({ step: '交付', status: 'pending' })]) f.send('turn/plan/updated', { plan });
  assert.deepEqual(f.events.filter(e => e.type === 'steps'), []);
  f.send('turn/plan/updated', { plan: [task] });
  f.send('turn/plan/updated', { plan: [{ step: '', status: 'pending' }] });
  f.send('turn/plan/updated', { plan: [] });
  assert.deepEqual(f.events.filter(e => e.type === 'steps').map(e => e.value), [[task], []]);
});

test('DeepSeek 原生执行清单是工具边界，清单和先前进度不冒充最终交付', () => {
  const f = fixture();
  f.end({ ...text('progress'), text: '题目已经选好，接下来核对答案。' });
  f.send('turn/plan/updated', { plan: [{ step: '核对答案', status: 'inProgress' }] });
  assert.equal(f.rows()[0].text, '题目已经选好，接下来核对答案。');
  assert.equal(f.continueIfNeeded(), true);
  assert.equal(f.continueIfNeeded(), false);
  f.send('turn/plan/updated', { plan: [{ step: '核对答案', status: 'completed' }] });
  f.end({ ...text('answer'), text: '答案是木星。' });
  f.finish();
  assert.deepEqual(f.events.filter(e => e.type === 'delta').map(e => e.value), ['答案是木星。']);
});

const captionOptions = {
  config: { deepseek: { key: 'fake-credential-for-tests', baseUrl: 'https://example.invalid/v1/', model: 'deepseek-test' } },
  task: '缩放图片后计算高度', signal: new AbortController().signal,
};
const captionResponse = content => Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });

test('只有工具、没有进度时最多请求一次同模型短标题，不传命令、输出或私有摘要', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body), redirect: opts.redirect });
    return captionResponse('换算图片高度');
  });
  const f = fixture('deepseek', [], captionOptions);
  f.end({ type: 'reasoning', id: 'r', summary: ['不应展示的普通段落。'] });
  f.start(shell('first'));
  f.end({ ...shell('first'), aggregatedOutput: 'abc123', exitCode: 0 });
  f.start(shell('second'));
  await delay(0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.invalid/v1/chat/completions');
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].body.model, 'deepseek-test');
  assert.equal(calls[0].body.tools, undefined);
  assert.deepEqual(JSON.parse(calls[0].body.messages[1].content), { 任务: captionOptions.task, 动作: '执行命令' });
  assert.doesNotMatch(JSON.stringify(calls), /Get-Content|星空.csv|abc123|不应展示|fake-credential/);
  f.finish();
  assert.deepEqual(f.events.filter(e => e.type === 'liveTitle').map(e => e.value), ['换算图片高度', '']);
  assert.equal(f.rows().some(r => r.kind === 'update'), false);
});

test('已经给出标题、能从公开进度提取动作、直接答复、非 DeepSeek 和敏感输入不请求短标题', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => captionResponse('不应调用'));
  for (const [provider, task, note] of [
    ['deepseek', '处理图片', '【进度：核对宽度】\n先算宽度。'],
    ['deepseek', '处理图片', '我先核对图片宽度。'],
    ['deepseek', '检查 token=abc123'],
    ['deepseek', '检查 C:\\private\\notes.txt'],
    ['deepseek', '核对 fake-credential-for-tests'],
    ['openai', '处理图片'],
  ]) {
    const f = fixture(provider, [], { ...captionOptions, task });
    if (note) f.end({ ...text('m'), text: note });
    f.start(shell('c'));
    f.finish();
  }
  const direct = fixture('deepseek', [], captionOptions);
  direct.end({ ...text('m'), text: '500 像素' });
  direct.finish();
  assert.equal(fetch.mock.callCount(), 0);
});

test('兼容中文引号和数学符号，单独数字、路径和多句答案仍不能当作补充标题', async t => {
  let result;
  t.mock.method(globalThis, 'fetch', async () => captionResponse(result));
  for (const [value, title] of [
    ['“核对 210 − 35 的差值”。', '核对 210 − 35 的差值'],
    ['【进度：换算总格数÷组数】', '换算总格数÷组数'],
    ['786432', ''], ['核对 C:\\private', ''], ['计算结果。下一句。', ''],
  ]) {
    result = value;
    const f = fixture('deepseek', [], captionOptions);
    f.start(shell('cmd'));
    await delay(0);
    assert.deepEqual(f.events.filter(e => e.type === 'liveTitle').map(e => e.value), title ? [title] : []);
    f.dispose();
  }
});

test('迟到的标题不覆盖主模型，故障、终止、敏感和非法标题都不影响答复', async t => {
  let reply, pending;
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    pending = opts.signal;
    return reply.promise;
  });
  for (const mode of ['end', 'new', 'abort', 'failed', 'invalid', 'private', 'network']) {
    const controller = new AbortController();
    const f = fixture('deepseek', [], { ...captionOptions, signal: controller.signal });
    reply = Promise.withResolvers();
    f.start(shell('c'));
    f.end({ ...shell('c'), exitCode: mode === 'failed' ? 1 : 0 });
    if (mode === 'end') f.finish();
    if (mode === 'new') f.end({ ...text('next'), text: '【进度：新动作】' });
    if (mode === 'abort') controller.abort();
    if (['end', 'new', 'abort', 'failed'].includes(mode)) assert.ok(pending.aborted);
    if (mode === 'network') reply.reject(Error('unavailable'));
    else reply.resolve(captionResponse(mode === 'invalid' ? '**正文**' :
      mode === 'private' ? 'fake-credential-for-tests' : '计算过时的宽度'));
    await delay(0);
    if (mode !== 'end' && mode !== 'abort') {
      f.end({ ...text('answer'), text: '回答仍然可见。' });
      f.finish();
      assert.equal(f.events.find(e => e.type === 'delta').value, '回答仍然可见。');
    }
    const titles = f.events.filter(e => e.type === 'liveTitle' && e.value).map(e => e.value);
    assert.deepEqual(titles, mode === 'new' ? ['新动作'] : []);
  }
});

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

test('DeepSeek 不把摘要字段中的自由文本截成标题', () => {
  const f = fixture('deepseek');
  const titles = () => f.events.filter(e => e.type === 'liveTitle').map(e => e.value);
  const item = { type: 'reasoning', id: 'ds-prose' };
  f.start(item);
  f.send('item/reasoning/summaryTextDelta', {
    itemId: item.id, summaryIndex: 0,
    delta: 'We need to map the task before choosing the next tool. This second sentence stays out of the caption.'
  });
  f.end({ ...item, summary: ['An unmarked paragraph.'] });
  assert.deepEqual(titles(), []);
});

test('漏写标题时只从已确认的模型进度里提取原话，不把普通答案、工具输出和敏感内容当标题', () => {
  for (const [note, expected] of [
    ['我先用一条 PowerShell 命令计算总像素。', '计算总像素'],
    ['第一步得到 12 英寸。接下来我会用另一条 PowerShell 命令，换算成毫米。', '换算成毫米'],
    ['我先用 PowerShell 计算十五片、每片八厘米的总长度，看它等于多少厘米。', '计算十五片、每片八厘米的总长度'],
    ['我再用另一条独立的 PowerShell 命令，把 120 厘米换算成米，换算关系是每米 100 厘米。', '把 120 厘米换算成米'],
    ['接下来，我用 PowerShell 按每米 100 厘米把 120 厘米换算成米。', '按每米 100 厘米把 120 厘米换算成米'],
    ['我先核对 fake-credential-for-tests。', ''],
    ['我先读取 C:\\secret\\note.txt。', ''],
    ['先看看这个链接 https://example.test', ''],
    ['我先检查 token=abcdef。', ''],
    ['接下来我会运行命令并查看结果。', ''],
  ]) {
    const f = fixture();
    const titles = () => f.events.filter(e => e.type === 'liveTitle' && e.value).map(e => e.value);
    f.end({ ...text('a'), text: note });
    assert.deepEqual(titles(), []);
    f.start(shell('b'));
    assert.deepEqual(titles(), expected ? [expected] : []);
    f.end({ ...shell('b'), exitCode: 0, aggregatedOutput: '工具输出不能做标题。' });
    f.end({ ...text('c'), text: '按比例缩放后的宽度是 800。' });
    f.finish();
    assert.equal(f.rows()[0].text, note);
    assert.deepEqual(titles(), expected ? [expected] : []);
    assert.equal(f.events.filter(e => e.type === 'delta').at(-1).value, '按比例缩放后的宽度是 800。');
  }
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

test('DeepSeek 各阶段的分片标题只进灰字，预览、更新和工具前提交均只含正文', () => {
  const caption = '起稿小蓝号飞船与薄荷色舷窗';
  const body = '我先画星海，再加上**向日葵**。';
  for (const phase of [undefined, 'final_answer', 'partial_answer', 'commentary']) {
    for (const separator of ['\n', '  \r\n\r\n', '：', ' — ']) {
      const f = fixture();
      const message = text('sketch', phase);
      const content = '  **' + caption + '**' + separator + body;
      f.start(message);
      for (const chunk of content) f.delta(message.id, chunk);
      f.end({ ...message, text: content });
      f.start(shell('inspect'));
      assert.deepEqual(f.events.filter(e => e.type === 'liveTitle').map(e => e.value), [caption]);
      const preview = f.events.filter(e => e.type === 'previewDelta').map(e => e.value).join('');
      assert.equal(preview, phase === 'commentary' ? '' : body);
      for (const e of f.events.filter(e => e.type === 'progress' && e.value.kind === 'update')) {
        assert.ok(e.value.text && body.startsWith(e.value.text));
      }
      assert.deepEqual(f.rows().map(row => row.text || row.kind), [body, 'tool']);
      f.finish();
      assert.equal(f.events.filter(e => e.type === 'liveTitle').at(-1).value, '');
    }
  }
});

test('DeepSeek 只有标题不占一行，完成事件可单独给出标题，也兼容只在增量中提供正文', () => {
  for (const phase of [undefined, 'commentary']) {
    const f = fixture();
    f.end({ ...text('title', phase), text: '**核对舷窗轮廓**' });
    f.start(shell('first'));
    assert.deepEqual(f.rows().map(r => r.kind), ['tool']);
    assert.equal(f.events.some(e => e.type === 'previewDelta'), false);
    assert.equal(f.events.filter(e => e.type === 'liveTitle').at(-1).value, '核对舷窗轮廓');
    f.end({ ...shell('first'), exitCode: 0 });
    f.start(text('second', phase));
    f.delta('second', '**校正坐标**\n坐标已取整。');
    f.end(text('second', phase));
    f.start(shell('second-tool'));
    assert.equal(f.events.filter(e => e.type === 'liveTitle').at(-1).value, '校正坐标');
    assert.deepEqual(f.rows().map(r => r.text || r.kind), ['tool', '坐标已取整。', 'tool']);
    f.finish();
  }
});

test('DeepSeek 保留行内强调和完整最终答案，GPT 的进度不受影响', () => {
  const f = fixture();
  f.start(text('note'));
  f.delta('note', '**重点**');
  f.delta('note', '是保留舷窗轮廓。');
  f.end(text('note'));
  f.start(shell('read'));
  f.end({ ...shell('read'), exitCode: 0 });
  assert.equal(f.rows()[0].text, '**重点**是保留舷窗轮廓。');
  const answer = '**检查结果**\n\n图上有**两扇**舷窗。';
  f.start(text('answer', 'final_answer'));
  f.delta('answer', answer);
  f.end({ ...text('answer', 'final_answer'), text: answer });
  f.finish();
  assert.deepEqual(f.events.filter(e => e.type === 'delta').map(e => e.value), [answer]);
  assert.equal(f.events.some(e => e.type === 'liveTitle' && e.value === '检查结果'), false);
  assert.equal(f.rows().length, 2);
  const gpt = fixture('openai');
  gpt.end({ ...text('note', 'commentary'), text: answer });
  assert.equal(gpt.rows()[0].text, answer);
});

test('单独加粗的最终数值在流式预览和完成时都不会抢占灰字', () => {
  for (const phase of [undefined, 'final_answer']) {
    const f = fixture();
    f.end({ ...text('first'), text: '【进度：核对两个数之差】' });
    f.end({ ...shell('test'), exitCode: 0 });
    f.start(text('final', phase));
    for (const chunk of '**175**') f.delta('final', chunk);
    f.end({ ...text('final', phase), text: '**175**' });
    f.finish();
    assert.deepEqual(f.events.filter(e => e.type === 'liveTitle').map(e => e.value), ['核对两个数之差', '']);
    assert.deepEqual(f.events.filter(e => e.type === 'delta').map(e => e.value), ['**175**']);
  }
});

test('DeepSeek 过滤掉的标题不会退回预览或进度，回看时不二次剥离正文的开头', () => {
  const f = fixture();
  const body = '**配色**：舷窗用薄荷绿。';
  f.start(text('color'));
  f.delta('color', '**隐藏 fake-credential-');
  f.delta('color', 'for-tests**\n' + body);
  f.end({ ...text('color'), delivery: 'async' });
  f.finish();
  assert.doesNotMatch(JSON.stringify(f.events), /fake-credential|隐藏|liveTitle/);
  assert.deepEqual(f.events.filter(e => e.type === 'previewDelta').map(e => e.value), [body]);
  const message = { runtime: { model: 'deepseek-test' }, progress: f.rows() };
  assert.deepEqual(publicActivity(message).progress.map(p => p.text), [body]);
});

test('DeepSeek 在接收标题时中断不留下 Markdown 碎片，后续迟到消息不会重新点亮标题', () => {
  const f = fixture();
  f.start(text('stream'));
  f.delta('stream', '**检查薄荷');
  f.dispose();
  f.delta('stream', '色舷窗**\n继续检查。');
  f.end({ ...text('stream'), text: '**检查薄荷色舷窗**\n继续检查。' });
  assert.deepEqual(f.events, []);
});

test('模型标记的动态标题按字符流入时只进灰字，工具之后的普通加粗答案原样保留', () => {
  for (const phase of [undefined, 'final_answer', 'commentary']) {
    const f = fixture();
    const first = text('ratio', phase);
    const note = '先核对 1920 × 1200 的宽高比。';
    f.start(first);
    for (const ch of '【进度：核对原始宽高比】\r\n' + note) f.delta(first.id, ch);
    f.end(first);
    f.start(shell('calc'));
    f.end({ ...shell('calc'), exitCode: 0 });
    f.end({ ...text('answer'), text: '**8:5**，缩略图高 **500 像素**。' });
    f.finish();
    assert.deepEqual(f.events.filter(e => e.type === 'liveTitle').map(e => e.value), ['核对原始宽高比', '']);
    assert.deepEqual(f.rows().map(r => r.text || r.kind), [note, 'tool']);
    assert.deepEqual(f.events.filter(e => e.type === 'delta').map(e => e.value), ['**8:5**，缩略图高 **500 像素**。']);
    assert.doesNotMatch(JSON.stringify(f.events), /【|进度：/);
  }
});

test('模型把明确标注的进度当成最后一条消息时，不伪装成最终答复或重发工具', () => {
  const f = fixture();
  f.end({ ...shell('first'), exitCode: 0 });
  f.end({ ...text('second'), text: '【进度:核对缩略图高度】\n接下来核对高度。' });
  f.finish();
  assert.deepEqual(f.rows().map(r => r.text || r.kind), ['tool', '接下来核对高度。']);
  assert.equal(f.events.some(e => e.type === 'delta'), false);
  assert.equal(f.events.filter(e => e.type === 'liveTitle').at(-1).value, '');
});

test('只识别专用进度前缀，保留一般方括号，敏感标题不能回流到正文', () => {
  const f = fixture();
  f.start(text('check'));
  f.delta('check', '【进度：隐藏 fake-credential-for-tests】\n检查颜色。');
  f.end(text('check'));
  f.start(shell('check-color'));
  f.end({ ...shell('check-color'), exitCode: 0 });
  f.start(text('answer'));
  for (const ch of '【进度表】**颜色**已确认。') f.delta('answer', ch);
  f.end(text('answer'));
  f.finish();
  assert.doesNotMatch(JSON.stringify(f.events), /fake-credential|隐藏|liveTitle/);
  assert.equal(f.rows()[0].text, '检查颜色。');
  assert.equal(f.events.find(e => e.type === 'delta').value, '【进度表】**颜色**已确认。');
});

test('旧 DeepSeek 工作过程只清理首行标题，保留原始历史、工具、行内强调和最终回答', () => {
  const tool = { kind: 'tool', updatedAt: 1, command: 'Get-Location', failed: true };
  const note = { kind: 'update', text: '**起稿小蓝号飞船与薄荷色舷窗**\n我先画**星海**。', updatedAt: 1 };
  const message = { runtime: { model: 'deepseek-v4.1-flash-1214' }, text: '**已完成**\n绘本已生成。',
    progress: [note, tool, { ...note, text: '**检查星海**' }, tool, { ...note, text: '**重点**是光线。' }] };
  const original = structuredClone(message);
  const view = publicActivity(message);
  assert.deepEqual(view.progress, [{ ...note, text: '我先画**星海**。' }, tool, tool,
    { ...note, text: '**重点**是光线。' }]);
  assert.equal(view.text, original.text);
  assert.deepEqual(message, original);
  const gpt = { ...message, runtime: { model: 'gpt-6.3-astra' } };
  assert.equal(publicActivity(gpt), gpt);
});

// Drive the real CodexClient event path: an exception in a progress callback
// would send turn/interrupt, even if the model had another action ready.
const failedCommand = (command, aggregatedOutput = 'test failed') =>
  ({ type: 'commandExecution', command, status: 'failed', exitCode: 1, aggregatedOutput });
const sameCheck = failedCommand('node check.cjs');
const failureScenarios = {
  '原样重复失败': Array(5).fill(sameCheck),
  '修改后仍报同一错误': Array.from({ length: 5 }, () => [
    { type: 'fileChange', status: 'completed', changes: [{ path: 'main.js' }] }, sameCheck,
  ]).flat(),
  '连续不同命令失败': ['one','two','three','four','five'].map(name => failedCommand(name)),
  '同一文件换写法仍读不到': [
    failedCommand('Get-Content outputs/a.txt', 'Cannot find path'),
    { type: 'commandExecution', command: 'Get-Location', exitCode: 0 },
    failedCommand('Get-Content -LiteralPath ./outputs/a.txt -Raw', 'PathNotFound'),
  ],
  '作品工具重复写入失败': Array(3).fill({ type: 'dynamicToolCall', tool: 'write_output', success: false }),
};

for (const provider of ['openai', 'deepseek']) {
  for (const [name, attempts] of Object.entries(failureScenarios)) {
    if (provider === 'openai' && attempts[0].tool === 'write_output') continue;
    test(provider + ' ' + name + '，网关保留失败明细，让模型在原轮继续并交付', async t => {
      const events = [], calls = [];
      const model = provider === 'openai' ? 'gpt-6.3-astra' : 'deepseek-test';
      const client = new CodexClient({ mode: provider === 'openai' ? 'api' : provider });
      const agent = new HomeAgent({ model }, client);
      t.after(() => agent.close());
      client.ready = async () => {};
      client.startThread = async () => 'thread';
      client.rpc = async method => {
        calls.push(method);
        if (method !== 'turn/start') return {};
        const send = (method, params) => client.receive({ method, params: { threadId: 'thread', turnId: 'turn', ...params } });
        send('turn/started', { turn: { id: 'turn' } });
        const items = [...attempts, { type: 'commandExecution', command: 'node alternate.cjs', exitCode: 0 },
          { type: 'agentMessage', phase: 'final_answer', text: '替代方案检查通过。' }];
        for (const [i, item] of items.entries()) {
          send('item/completed', { item: { ...item, id: String(i) } });
        }
        send('turn/completed', { turn: { id: 'turn', status: 'completed' } });
        return { turn: { id: 'turn' } };
      };
      await agent.runOnClient(client, {
        id: 'chat', cwd: path.resolve('测试空间'), profile: { provider, model, effort: 'max' },
        messages: [{ role: 'user', text: '检查并修复', media: [] }],
        emit: (type, value) => events.push({ type, value }), signal: AbortSignal.timeout(5000),
      });
      assert.deepEqual(calls, ['turn/start']);
      const rows = events.filter(e => e.type === 'progress').map(e => e.value);
      assert.equal(rows.filter(row => row.failed).length, attempts.filter(a => a.exitCode === 1 || a.success === false).length);
      assert.equal(rows.at(-1).command, 'node alternate.cjs');
      assert.equal(rows.at(-1).failed, false);
      assert.deepEqual(events.filter(e => e.type === 'delta').map(e => e.value), ['替代方案检查通过。']);
    });
  }
}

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

test('仅合并首次完成回执，保留原始命令和退出码，展示脱敏输出和模型原话', () => {
  const f = fixture();
  const start = { ...shell('native-1'), status: 'inProgress' };
  f.start(start);
  f.output(start.id, 'fake-credential-');
  f.output(start.id, 'for-tests\n未找到文件');
  const end = { type: start.type, id: start.id, command: null, exitCode: 2 };
  f.end(end);
  f.end({ ...end, exitCode: 0 });
  assert.equal(f.rows()[0].command, start.command);
  assert.equal(f.rows()[0].exitCode, 2);
  assert.equal(f.rows()[0].running, false);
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
