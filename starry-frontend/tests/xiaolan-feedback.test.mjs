import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { publicActivity, toolDetails } from '../scripts/xiaolan/activity.mjs';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { commandOutcome, createCommandFailureGuard } from '../scripts/xiaolan/failure-guard.mjs';
import { outputWriter, trackWorkspace } from '../scripts/xiaolan/workspace.mjs';
import { localWindowsCli } from '../scripts/xiaolan-codex-server.mjs';

test('本机 Windows 网关保留指定 CLI，优先使用绝对 PATH，缺失时才寻找桌面版', () => {
  const exe = 'C:\\tools\\codex.exe';
  const bundle = 'C:\\Program Files\\WindowsApps\\OpenAI.Codex';
  const never = () => { throw Error('unexpected query'); };
  assert.equal(localWindowsCli({ XIAOLAN_CODEX_PATH: exe }, never, never), exe);
  assert.equal(localWindowsCli({ PATH: ';"C:\\tools";.' }, never, file => file === exe), exe);
  const resource = bundle + '\\app\\resources\\codex.exe';
  assert.equal(localWindowsCli({ PATH: '.;bin' }, () => bundle + '\r\n', file => file === resource), resource);
  assert.throws(() => localWindowsCli({}, () => '', () => true), /XIAOLAN_CODEX_PATH/);
  assert.throws(() => localWindowsCli({}, never), /XIAOLAN_CODEX_PATH/);
});

const shell = (command, exitCode = 0, aggregatedOutput = '') =>
  ({ type: 'commandExecution', command, exitCode, aggregatedOutput, id: 'test' });
const patch = (body, reason, file = 'bike.html') => shell(
  "$patch = @'\n*** Begin Patch\n*** Add File: outputs/" + file + "\n+" + body +
  "\n*** End Patch\n'@\napply_patch $patch", reason ? 1 : 0, reason || 'Success. Updated the following files:\nA outputs/' + file);
const endError = "Invalid patch: The last line of the patch must be '*** End Patch'";
const options = { limit: 12000, clean: x => x, cwd: 'home' };

test('交错的成功探测不能解除同一文件的重复错误，改写补丁也能熔断', () => {
  const guard = createCommandFailureGuard();
  assert.equal(guard.observe(patch('one', endError)), undefined);
  assert.equal(guard.observe(shell('Get-Location')), undefined);
  assert.equal(guard.observe(shell('Get-Command apply_patch')), undefined);
  const stop = guard.observe(patch('two', endError));
  assert.equal(stop.count, 2);
  assert.match(stop.reason, /结束标记/);
  guard.reset();
  const legacy = patch('wrong', 'Error: --codex-run-as-apply-patch requires a UTF-8 PATCH argument.');
  legacy.exitCode = 0;
  assert.equal(toolDetails(legacy, options).failed, true);
  assert.match(commandOutcome(legacy).reason, /UTF-8/);
  assert.equal(commandOutcome(shell('Get-Content log.txt', 0, legacy.aggregatedOutput)).failed, false);
  for (const item of [legacy, patch('long', 'The command line is too long.'), shell('Get-Command bash'),
    patch('end', endError), patch('test', endError, 'probe.txt'), patch('ok', null, 'probe.txt'),
    patch('new'), patch('more', endError), patch('more fixed'), ...Array.from({ length: 12 }, (_, n) => patch(String(n)))]) {
    assert.equal(guard.observe(item), undefined);
  }
});

test('rg 无匹配和真正执行失败分开处理，保留复合命令、取消和截断的错误', () => {
  const search = shell("rg -n 'a|b' file.html", 1);
  assert.equal(commandOutcome(search).empty, true);
  assert.equal(commandOutcome(shell("rg -n 'a|b' page.html; rg -n 'url\\([^#]' page.html", 1, '35:a')).empty, true);
  for (const item of [shell('rg abc missing', 2), shell('rg foo | bad-command', 1),
    shell('rg foo; exit 1', 1), shell('bad-command; rg -n foo', 1), { ...search, truncated: true },
    { ...search, status: 'declined' }, { ...search, aggregatedOutput: 'rg: error' }]) {
    assert.equal(commandOutcome(item).failed, true);
  }
});

test('同一文件换写法仍找不到时会停止，真正读到或写入后重置计数', () => {
  const guard = createCommandFailureGuard();
  const miss = shell("Get-Content -LiteralPath '.\\outputs\\星图.txt'", 1, 'Cannot find path');
  const variant = shell('Get-Content outputs/星图.txt -Raw', 1, 'PathNotFound');
  assert.equal(guard.observe(miss), undefined);
  assert.equal(guard.observe(shell('Get-Location')), undefined);
  assert.deepEqual(guard.observe(variant), { reason: '找不到目标文件或目录', count: 2, consecutive: 1 });
  guard.reset();
  assert.equal(guard.observe(miss), undefined);
  assert.equal(guard.observe(shell('Get-Content outputs/星图.txt')), undefined);
  assert.equal(guard.observe(miss), undefined);
  assert.equal(guard.observe({ type: 'dynamicToolCall', tool: 'write_output', success: true,
    arguments: { filename: '星图.txt' } }), undefined);
  assert.equal(guard.observe(variant), undefined);
  assert.equal(guard.observe(shell('Get-Content outputs/另一张.txt', 1, 'PathNotFound')), undefined);
  assert.equal(commandOutcome(shell('Get-Content $variable', 1, 'PathNotFound')).file, undefined);
  assert.equal(commandOutcome(shell('Get-Content a.txt | other-command', 1, 'PathNotFound')).file, undefined);
  assert.equal(toolDetails(miss, options).detail, '星图.txt');
});

test('同一工具连续写入失败才熔断，写入成功会解除旧失败', () => {
  const guard = createCommandFailureGuard();
  const write = { type: 'dynamicToolCall', tool: 'write_output', success: false };
  assert.equal(guard.observe(write), undefined);
  assert.equal(guard.observe({ ...write, success: true }), undefined);
  assert.equal(guard.observe(write), undefined);
  assert.equal(guard.observe(write).reason, '连续写入作品失败');
});

test('旧会话只在展示时过滤网关套话，保留真实进度、命令和错误', () => {
  const message = { progress: [
    { kind: 'update', text: '已完成 4 项操作，接下来我会运行命令并查看结果。' },
    { kind: 'tool', command: patch('x', endError).command, failed: true, output: endError, id: '1' },
    { kind: 'update', text: '刚才有操作未成功，我接下来会运行命令并查看结果。' },
    { kind: 'tool', command: 'Get-Location', id: '2' },
    { kind: 'update', text: '车轮已经画好了。' },
  ] };
  const view = publicActivity(message);
  assert.equal(view.progress.length, 3);
  assert.equal(view.progress[0].detail, 'bike.html');
  assert.match(view.progress[0].reason, /结束标记/);
  assert.equal(view.progress[2].text, '车轮已经画好了。');
  assert.equal(message.progress.length, 5);
  assert.equal(message.progress[1].reason, undefined);
});

test('覆盖旧版第一句、报数、失败预告的全部分支，不改写模型自己的同名句子', () => {
  const intents = ['运行命令并查看结果', '查看目录结构', '读取相关文件', '查找需要的文件', '修改相关文件',
    '查看图片', '调用工具处理这一步', '分配协作任务', '整理上下文', '搜索网页', '生成图片', '绘制图片', '生成动画', '绘制作品'];
  for (const prefix of ['我先', '刚才有操作未成功，我接下来会', '已完成 4 项操作，接下来我会']) {
    for (const intent of intents) {
      const row = { kind: 'update', text: prefix + intent + '。' };
      const action = { kind: 'tool', label: '调用工具' };
      const fresh = { ...row, updatedAt: Date.now() };
      const original = { kind: 'update', text: '目录下只有一份带日期的星图，我会按这个日期绘制。' };
      assert.deepEqual(publicActivity({ progress: [row, action, fresh, action, original] }).progress,
        [action, fresh, action, original]);
    }
  }
});

test('收到原生停止确认才结束本轮，提前抵达的回执不会停止下一轮', async () => {
  const cli = new CodexClient({});
  const actions = [];
  const start = Promise.withResolvers();
  cli.rpc = async (method, params) => {
    if (method === 'turn/start') return start.promise;
    actions.push([method, params.threadId, params.turnId]);
  };
  const job = cli.run('chat', [], { signal: new AbortController().signal,
    onEvent() { throw Error('repeated_tool_failure'); } });
  const event = { method: 'item/completed', params: { threadId: 'chat', turnId: 'first' } };
  cli.receive(event);
  cli.receive(event);
  assert.equal(cli.threads.size, 1);
  assert.deepEqual(actions, [['turn/interrupt', 'chat', 'first']]);
  cli.receive({ method: 'turn/completed', params: { threadId: 'chat', turn: { id: 'first', status: 'interrupted' } } });
  await assert.rejects(job, /repeated_tool_failure/);
  start.resolve({ turn: { id: 'first' } });
  await delay(1);
  assert.equal(actions.length, 1);
  assert.equal(cli.threads.size, 0);
});

test('停止回执缺失时不得宣称已经熔断', async () => {
  const cli = new CodexClient({});
  cli.rpc = async method => {
    if (method === 'turn/start') return { turn: { id: 't' } };
    throw Error('rpc_timeout');
  };
  const job = cli.run('a', [], { signal: new AbortController().signal,
    onEvent() { throw Error('repeated_tool_failure'); } });
  cli.receive({ method: 'item/completed', params: { threadId: 'a', turnId: 't' } });
  await assert.rejects(job, /interrupt_unconfirmed/);
});

test('写入工具仅在本轮新建文件，分片重发幂等、拒绝覆盖与越界、检测未完成网页并从工具回执提取事实', async t => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'xl-file-test-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const signal = new AbortController().signal;
  const collect = await trackWorkspace(cwd);
  const writer = outputWriter(cwd, signal);
  const doc = { filename: '网页.html', part: 1, content: '<!DOCTYPE html><html><svg>私有内容</svg>' };
  await assert.rejects(writer.write({ ...doc, filename: '../abc.html' }), /output_format/);
  const first = await writer.write(doc);
  assert.equal(writer.incomplete(), true);
  assert.equal(await writer.write(doc), first);
  assert.equal(writer.segments, 1);
  const view = toolDetails({ id: 'one', type: 'dynamicToolCall', tool: 'write_output', arguments: doc,
    success: true, contentItems: [{ type: 'inputText', text: first }] }, options);
  assert.doesNotMatch(view.output, /调用|write_output|不要提前结束/);
  for (const running of [true, false]) {
    const row = toolDetails({ id: 'partial', type: 'dynamicToolCall', tool: 'write_output',
      contentItems: [{ type: 'inputText', text: first + '\n仅给执行模型的提醒' }] }, { ...options, running });
    assert.doesNotMatch(JSON.stringify(row), /仅给执行模型的提醒|下一段编号/);
  }
  assert.equal(view.bytes, Buffer.byteLength(doc.content));
  assert.equal(view.incomplete, true);
  assert.doesNotMatch(JSON.stringify(view), /私有内容/);
  await assert.rejects(writer.write({ ...doc, part: 3 }), /output_sequence/);
  await writer.write({ ...doc, part: 2, content: '</html>' });
  assert.equal(writer.incomplete(), false);
  const bytes = [];
  await collect(async data => bytes.push(data.toString()), signal);
  assert.deepEqual(bytes, [doc.content + '</html>']);
  const target = path.join(cwd, 'outputs', doc.filename);
  await writeFile(target, '用户改动');
  await assert.rejects(writer.write({ ...doc, part: 3 }), /output_changed/);
  await assert.rejects(outputWriter(cwd, signal).write(doc), /EEXIST/);
  assert.equal(await readFile(target, 'utf8'), '用户改动');
  await writer.close();
});

test('长作品只提醒同一轮主模型，原文出现在工具之间，提示和回执不会变成模型发言', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xl-native-stage-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const id = 'a'.repeat(40), cwd = path.join(dir, 'work', id), events = [], receipts = [];
  const update = '星点已经连成北斗七星，勺柄朝向画面右侧。';
  let requests = 0;
  const client = {
    epoch: 1, async ready() {}, release() {}, close() {},
    async startThread({ tools, onReady }) {
      assert.ok(tools.some(tool => tool.name === 'write_output'));
      onReady({ sandbox: 'dangerFullAccess' });
      return 'thread';
    },
    async run(_thread, _input, { onEvent, onStart, tool }) {
      requests++;
      onStart('turn');
      for (let part = 1; part <= 6; part++) {
        const args = { filename: 'sky.html', part, content: part === 1 ? '<html>' : part === 6 ? '</html>' : '<p>星</p>' };
        const item = { type: 'dynamicToolCall', id: String(part), tool: 'write_output', arguments: args };
        onEvent('item/started', { item });
        const receipt = await tool('write_output', args);
        receipts.push(receipt);
        onEvent('item/completed', { item: { ...item, success: true, contentItems: [{ type: 'inputText', text: receipt }] } });
        if (part === 4) onEvent('item/completed', { item: { type: 'agentMessage', id: 'note', text: update } });
      }
      onEvent('item/completed', { item: { type: 'agentMessage', id: 'answer', text: '星图已保存。' } });
    },
  };
  const agent = new HomeAgent({ mode: 'deepseek', model: 'deepseek-test', dir }, client);
  t.after(() => agent.close());
  await agent.runOnClient(client, { id, messages: [{ role: 'user', id: 'q', text: '绘制星图', media: [] }],
    cwd, signal: new AbortController().signal, profile: { provider: 'deepseek', model: 'deepseek-test', effort: 'max' },
    emit(type, value) { events.push({ type, value }); } });
  assert.equal(requests, 1);
  assert.deepEqual(receipts.map(s => s.includes('公开进度消息')), [false, false, false, true, false, false]);
  assert.match(receipts[3], /同一响应的工具调用前/);
  assert.doesNotMatch(receipts[3], /单独发/);
  assert.doesNotMatch(JSON.stringify(events), /公开进度消息|不要转述回执|下一段编号|已完成 \d+ 项操作/);
  const rows = events.filter(e => e.type === 'progress' && !e.value.running).map(e => e.value);
  assert.deepEqual(rows.map(e => e.text || e.part), [1, 2, 3, 4, update, 5, 6]);
  assert.deepEqual(events.filter(e => e.type === 'delta').map(e => e.value), ['星图已保存。']);
});
