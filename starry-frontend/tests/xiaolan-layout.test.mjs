import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { setImmediate as tick } from 'node:timers/promises';
import { createElement, Suspense } from 'react';
import { renderToString } from 'react-dom/server';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const sheets = readdirSync(new URL('../src/styles/', import.meta.url)).filter(f => /^xiaolan.*\.css$/.test(f));
/** 每条样式规则：[选择器, 声明] */
const rules = file => [...read('styles/' + file).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(([, selector, body]) => [selector.trim().replace(/\s+/g, ' '), body.replace(/\s+/g, ' ')]);
const bodies = selector => rules('xiaolan.css').filter(([s]) => s.split(', ').includes(selector)).map(([, body]) => body);

test('按钮禁用时变淡，不会让本该藏着的按钮露出来', () => {
  for (const [selector, body] of sheets.flatMap(rules)) {
    if (!/button:disabled$/.test(selector) || !/opacity:/.test(body)) continue;
    assert.fail(`「${selector}」管着所有按钮，会盖过「⋯」自己的 opacity: 0，切换对话时整列都露出来。把 opacity 放进 :where(…)`);
  }
  assert.match(bodies(':where(.xl-chat button:disabled)').join(), /opacity: \.\d+/, '禁用的按钮还是要变淡');
});

test('滚动条占掉的宽度不算进去，滚动区里外左右对齐', () => {
  assert.match(bodies('.xl-scroll').join(), /scrollbar-gutter: stable both-edges/, '两边都要给滚动条留位置，正文才和输入框同一条中线');
  for (const selector of ['.xl-content', '.xl-history section', '.xl-command-topic']) {
    const widths = bodies(selector).flatMap(body => body.match(/(?<![\w-])width: [^;]+/g) || []);
    assert.ok(widths.length, selector + ' 要写明宽度');
    for (const width of widths) assert.ok(width.includes('100cqw') && !width.includes('100%'),
      `${selector} 的「${width}」少了滚动条那一截，会和滚动区外面的内容错开。改用 100cqw`);
  }
  assert.match(bodies('.xl-sidebar').join(), /container-type: inline-size/, '侧栏里的 100cqw 要按侧栏算');
  for (const selector of ['.xl-history', '.xl-search-command-list'])
    assert.match(bodies(selector).join(), /overflow: hidden auto/, selector + ' 里的行比可见区宽一个滚动条，不关掉横向滚动会多出一条横的滚动条');
});

test('等宽字体都带中文字体，中文不会变成宋体', () => {
  let stacks = 0;
  for (const file of sheets) for (const [, body] of rules(file)) for (const [stack] of body.matchAll(/[^;]*\bmonospace\b/g)) {
    stacks++;
    assert.match(stack, /"Microsoft YaHei UI", monospace/, `${file} 的「${stack.trim()}」在 Windows 上会用宋体写中文。改用 var(--xl-mono)`);
  }
  assert.ok(stacks);
});

test('第一次点开的面板不先换成占位内容', async () => {
  for (const file of ['components', 'pages'].flatMap(dir => readdirSync(new URL('../src/' + dir + '/', import.meta.url)).map(f => dir + '/' + f)))
    if (/\/Xiaolan.*\.tsx$/.test(file)) assert.doesNotMatch(read(file), /\blazy\(/,
      file + ' 用 lazy 会先顶出占位内容，至少 300 毫秒后再跳一次。改用 lib/early');

  const { early } = await import('../src/lib/early.ts');
  const html = Panel => renderToString(createElement(Suspense, { fallback: '占位' }, createElement(Panel, { name: '星空.html' })));
  const panel = { default: ({ name }) => createElement('p', null, name) };

  const Ready = early(async () => panel);
  await tick();
  assert.equal(html(Ready), '<!--$--><p>星空.html</p><!--/$-->');

  assert.match(html(early(() => new Promise(() => {}))), /占位/, '代码还没取到时才用占位');

  let calls = 0;
  const Flaky = early(async () => { if (!calls++) throw new Error('断网'); return panel; });
  await tick();
  html(Flaky);
  assert.equal(calls, 2, '提前取失败了，打开时要再取一次');
});
