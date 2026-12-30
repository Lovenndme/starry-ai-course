import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { executionView, stepState } from '../src/lib/xiaolanExecution.ts';

// Exercise the same renderer as the file inspector, plan card and chat.
// Middleware mode loads TSX and local assets without opening an HTTP port.
let vite, XiaolanReply, XiaolanTask, XiaolanExecution, ExecutionButton;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' },
    define: { 'location.hostname': '"localhost"' }
  });
  ({ XiaolanReply } = await vite.ssrLoadModule('/src/components/XiaolanReply.tsx'));
  ({ XiaolanTask } = await vite.ssrLoadModule('/src/components/XiaolanChecklist.tsx'));
  ({ XiaolanExecution, ExecutionButton } = await vite.ssrLoadModule('/src/components/XiaolanExecution.tsx'));
});
after(() => vite?.close());

const render = text => renderToStaticMarkup(createElement(XiaolanReply, { text, files: [], open() {} }));
const marks = html => Array.from(html.matchAll(/class="xl-task-mark" role="img" aria-label="([^"]+)"/g), m => m[1]);

test('紧凑和分段清单每项只画一次状态，保留正文中的 Markdown', () => {
  for (const separator of ['\n', '\n\n']) {
    const html = render(['- [ ] **打开** 文件', '- [x] 看 `示例`', '- [X] [完成](https://example.org)'].join(separator));
    assert.deepEqual(marks(html), ['待完成', '已完成', '已完成']);
    assert.doesNotMatch(html, /☑|☐|\[[ xX]\]|<input|<button/);
    assert.match(html, /<strong>打开<\/strong> 文件/);
    assert.match(html, /<code>示例<\/code>/);
    assert.match(html, /<a href="https:\/\/example.org"[^>]*>完成<\/a>/);
  }
});

test('父项的完成样式只作用于自身，子项、说明和普通行仍可独立阅读', () => {
  const html = render('- [x] 整理\n  - [ ] 照片\n  - [x] 文字\n\n  备注\n\n- 普通行');
  assert.deepEqual(marks(html), ['已完成', '待完成', '已完成']);
  assert.match(html, /整理<\/p><\/div><ul class="xl-checklist">/);
  assert.match(html, /<\/ul><p>备注<\/p><\/li><li><p>普通行<\/p>/);
  assert.doesNotMatch(html, /\[[ xX]\]/);
});

test('有序列表保留起始编号，普通列表、字面方括号和代码示例不转换', () => {
  const html = render('3. [x] 已核对\n4. 普通行\n\n- 数据\n- 清单\n\n* [ ] [x] 原文\n\n~~~md\n- [ ] 示例\n~~~');
  assert.deepEqual(marks(html), ['已完成', '待完成']);
  assert.match(html, /<ol start="3">/);
  assert.match(html, /<ul><li>数据<\/li><li>清单<\/li><\/ul>/);
  assert.match(html, /\[x\] 原文/);
  assert.match(html, /<code>- \[ \] 示例<\/code>/);
});

test('执行计划的进行中状态与已完成状态可区分，不能手动改写', () => {
  const html = renderToStaticMarkup(createElement('ol', null, ['pending', 'inProgress', 'completed']
    .map(status => createElement(XiaolanTask, { status, key: status }, '执行步骤'))));
  assert.deepEqual(marks(html), ['待完成', '进行中', '已完成']);
  assert.doesNotMatch(html, /<button|<input|tabindex/);
});

const task = {
  role: 'assistant', id: 'alpha', status: 'running',
  steps: [{ step: '选择知识点', status: 'completed' }, { step: '编写题目', status: 'inProgress' },
    { step: '读回核对', status: 'pending' }],
};

test('最新执行清单在宽屏自动展开，窄屏等待点开，新问题不会沿用旧进度', () => {
  const view = executionView([task], false);
  assert.equal(view.panel, task);
  assert.equal(executionView([task], true).panel, undefined);
  assert.equal(executionView([task], true, { turn: 'alpha', selected: 'alpha', narrow: true }).panel, task);
  const hidden = { turn: 'alpha', narrow: false };
  assert.equal(executionView([task], false, hidden).panel, undefined);
  assert.equal(executionView([{ ...task, status: 'completed' }], false, hidden).current.id, task.id);
  const noPlan = [task, { role: 'user', id: 'q' }, { role: 'assistant', id: 'beta' }];
  assert.deepEqual(executionView(noPlan, false), { panel: undefined, current: undefined });
  assert.equal(executionView(noPlan, false, { turn: 'beta', selected: 'alpha', narrow: false }).panel, task);
  assert.equal(executionView([...noPlan, { ...task, id: 'gamma' }], false, hidden).panel.id, 'gamma');
  assert.equal(executionView([{ ...task, runtime: { plan: true } }], false).panel, undefined);
  assert.equal(executionView([{ ...task, steps: [] }], false).panel, undefined);
});

test('子智能体列表独立显示步骤和停止状态，历史或失联时隐藏所有运行控制', async () => {
  const { XiaolanSubagents } = await vite.ssrLoadModule('/src/components/XiaolanSubagents.tsx');
  const agents = [
    { id: 'alpha', name: 'Euclid', startedAt: Date.now(), status: 'running', canStop: true,
      task: '准备材料', activity: [], steps: [{ step: '准备清单', status: 'inProgress' }] },
    { id: 'bravo', name: 'Tesla', startedAt: 10, endedAt: 1000, status: 'interrupted', task: '整理预算', activity: [] },
  ];
  const panel = props => renderToStaticMarkup(createElement(XiaolanSubagents, { agents, sessionId: 'user', drafts: new Map(), ...props }));
  const live = panel({ request: 'now' });
  assert.match(live, /Euclid.*准备清单.*步骤 0 \/ 1.*Tesla.*已停止/);
  assert.match(live, /全部停止/);
  assert.match(panel({ agents: [{ ...agents[0], retrying: true }] }), /正在重试/);
  assert.doesNotMatch(panel({ narrow: true, history: true, request: 'now' }), /全部停止|停止子任务|直接发送/);
  assert.doesNotMatch(panel({}), /全部停止/);
});

test('卡片上的计数只来自原生完成项，停止、失败、提前回复都不伪造完成或保留转圈', () => {
  for (const [status, state] of Object.entries({ running: '进行中', interrupted: '未完成', completed: '未完成', failed: '执行失败' })) {
    const reply = { ...task, status };
    const html = renderToStaticMarkup(createElement(XiaolanExecution, { reply, close() {} }));
    assert.deepEqual(marks(html), ['已完成', state, '待完成']);
    assert.match(html, /aria-valuemax="3" aria-valuenow="1"/);
    assert.match(html, /aria-label="执行计划"/);
    assert.equal(html.includes('aria-current="step"'), status === 'running');
    assert.doesNotMatch(html, /<input/);
    const closed = renderToStaticMarkup(createElement(ExecutionButton, { reply, open() {} }));
    assert.match(closed, /已完成 1 \/ 3/);
  }
  const untouched = { ...task, steps: task.steps.map(row => ({ ...row, status: 'pending' })) };
  assert.match(renderToStaticMarkup(createElement(ExecutionButton, { reply: untouched, open() {} })), /stroke-dashoffset="1"/,
    '一步没做时，样式按这个值藏起圆环两头留下的小点');
  assert.equal(stepState('completed', 'interrupted'), 'completed');
  assert.equal(stepState('pending', 'failed'), 'pending');
});

test('回看旧轮次时区分历史清单和当前清单', () => {
  const props = { reply: { ...task, status: 'completed' }, history: true };
  const html = renderToStaticMarkup(createElement(XiaolanExecution, props));
  assert.match(html, /<h3>历史执行计划<\/h3>/);
  assert.match(html, /aria-label="历史执行计划"/);
  assert.match(renderToStaticMarkup(createElement(ExecutionButton, props)), /查看历史执行计划/);
});
