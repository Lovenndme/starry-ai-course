import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Exercise the same renderer as the file inspector, plan card and chat.
// Middleware mode loads TSX and local assets without opening an HTTP port.
let vite, XiaolanReply, XiaolanTask;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' },
    define: { 'location.hostname': '"localhost"' }
  });
  ({ XiaolanReply } = await vite.ssrLoadModule('/src/components/XiaolanReply.tsx'));
  ({ XiaolanTask } = await vite.ssrLoadModule('/src/components/XiaolanChecklist.tsx'));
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
