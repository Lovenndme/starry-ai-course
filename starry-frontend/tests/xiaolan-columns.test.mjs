import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { arrange, columnsIn } from '../src/lib/xiaolanColumns.ts';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const css = read('styles/xiaolan.css');
const files = read('styles/xiaolan-files.css');
const page = read('pages/XiaolanHomeChat.tsx');
const inspector = read('components/XiaolanInspector.tsx');
const number = (source, pattern) => +source.match(pattern)[1];
const at = (width, state) => arrange({ columns: columnsIn(width), work: false, docked: true, drawer: false, ...state });

test('执行清单比作品预览更窄，宽度足够时保留左侧历史', () => {
  assert.deepEqual([899, 900, 901, 1079, 1080, 1339, 1340].map(w => columnsIn(w, 'plan')), [1, 1, 2, 2, 3, 3, 3]);
  assert.equal(columnsIn(1080), 2);
  assert.equal(at(1080, { work: true, columns: columnsIn(1080, 'plan') }).sidebar, true);
  assert.equal(at(900, { work: true, columns: columnsIn(900, 'plan') }).covered, true);
});

/** 样式里写的宽度，窗口这么宽时是几像素 */
const px = (value, width, side) => Function('max', 'clamp', 'return ' + value.replaceAll('var(--xl-side)', side)
  .replace(/([\d.]+)cqw/g, (_, n) => n * width / 100).replaceAll('px', ''))(Math.max, (min, n, max) => Math.min(Math.max(min, n), max));
const three = width => {
  const side = px(css.match(/--xl-side: ([^;]+);/)[1], width);
  const work = px(files.match(/--xlf-width: ([^;]+);/)[1], width, side);
  return { side, chat: width - side - work, work };
};

test('窗口够宽就三栏并排：打开作品，侧栏不收、不盖、不锁住正文', () => {
  for (const width of [1340, 1604, 1920]) {
    assert.deepEqual(at(width, { work: true }), { overlay: false, sidebar: true, covered: false }, `窗口宽 ${width}，侧栏、对话、作品都要在`);
    assert.deepEqual(at(width, { work: true, docked: false }), { overlay: false, sidebar: false, covered: false }, '自己收起的侧栏，打开作品时不会冒出来');
  }
});

test('放不下三栏时侧栏让位，叫出来就盖在上面，收起作品又回来', () => {
  assert.deepEqual(at(1203), { overlay: false, sidebar: true, covered: false });
  assert.deepEqual(at(1203, { work: true }), { overlay: true, sidebar: false, covered: false }, '侧栏让位，正文还能用');
  assert.deepEqual(at(1203, { work: true, drawer: true }), { overlay: true, sidebar: true, covered: true });
  assert.match(page, /if \(!overlay\) setDrawer\(false\)/, '叫出来过一次的侧栏，下次放不下时不能自己盖上来');
});

test('手机上一次只看一样', () => {
  assert.deepEqual(at(390), { overlay: true, sidebar: false, covered: false });
  assert.deepEqual(at(390, { work: true }), { overlay: true, sidebar: false, covered: true });
  assert.deepEqual(at(390, { drawer: true }), { overlay: true, sidebar: true, covered: true });
});

test('三栏的门槛按内容定：对话里的文件卡片放得完整，作品最宽，按钮排得成一行', () => {
  const card = number(css, /\.xl-file \{[^}]*?width: min\(100%, (\d+)px\)/) + number(css, /\.xl-content, \.xl-footer \{ width: min\(calc\(100cqw - (\d+)px\)/);
  const row = number(files, /@container xl-files \(width >= (\d+)px\)/);
  for (let width = 900; width <= 2600; width += 4) {
    if (columnsIn(width) < 3) continue;
    const { side, chat, work } = three(width);
    assert.ok(chat >= card, `窗口宽 ${width} 时对话只剩 ${Math.round(chat)}，放一张文件卡片连两边的空要 ${card}`);
    assert.ok(work >= row, `窗口宽 ${width} 时作品只有 ${Math.round(work)}，按钮要 ${row} 才排得成一行，会多出一排`);
    assert.ok(work > chat && work > side, `窗口宽 ${width} 时，作品要拿到最多的地方`);
  }
  const { chat, work } = three(1604);
  assert.ok(work >= 800 && chat >= 500, `用户的窗口宽 1604：作品 ${Math.round(work)}，对话 ${Math.round(chat)}`);
});

test('全屏和关闭小蓝固定在窗口的右上角，按钮只有一排，× 只有一个', () => {
  const main = page.slice(page.indexOf('<Glide '), page.indexOf('</Glide>'));
  const corner = page.slice(page.indexOf('<div className="xl-corner"')).split('</div>')[0];
  for (const label of ['收起作品', '全屏', '关闭小蓝对话']) assert.ok(!main.includes(`'${label}'`) && !main.includes(`"${label}"`),
    `「${label}」放进对话栏，会跟着对话栏的宽窄跑来跑去。它在 .xl-corner 里`);
  assert.match(corner, /aria-label=\{workButton\}[^]*'全屏'[^]*aria-label="关闭小蓝对话"/);
  assert.match(css, /\.xl-corner \{ position: absolute;[^}]*top: 0; right: 0;/);
  assert.match(inspector, /\{close \? <button[^>]*aria-label="关闭文件面板"/);
  assert.match(page, /close=\{narrow \? dismissPreview : undefined\}/, '作品盖住整个窗口时才有自己的 ×。并排时再放一个，就有两个 × 挨着，点错会关掉整个小蓝');

  const [, gap] = css.match(/\.xl-corner \{ display: flex;[^}]*?gap: (\d+)px;/), size = number(css, /\.xl-chat \.xl-tool \{ width: (\d+)px/);
  const room = css => number(css, /--xl-corner: (\d+)px/), takes = buttons => 4 + buttons * size + (buttons - 1) * gap + 12;
  assert.equal(room(css), takes(corner.match(/<button/g).length), '角上的按钮多了或少了，--xl-corner 要跟着改，不然会压住作品栏的按钮');
  assert.equal(room(css.slice(css.indexOf('.xl-chat { --xl-corner'))), takes(2), '小窗口里没有全屏钮');
});

test('拖作品栏的边，按整个窗口算宽度', () => {
  assert.match(inspector, /closest\('dialog'\)!\.getBoundingClientRect\(\)/);
  assert.doesNotMatch(inspector, /parentElement[^\n]*getBoundingClientRect/, '作品栏外面那层是 display: contents，量出来宽 0，一拖就缩到最窄');
});

test('栏在滑的时候，样式不会半路换一套', () => {
  const least = number(css, /\.xl-main \{ min-width: (\d+)px; \}/);
  for (const file of readdirSync(new URL('../src/styles/', import.meta.url)).filter(f => /^xiaolan.*\.css$/.test(f)))
    for (const [rule, width] of read('styles/' + file).matchAll(/@container xl-main \(max-width: (\d+)px\)/g))
      assert.ok(width < least, `${file} 的「${rule}」：对话栏在 ${least} 以上来回滑，滑到 ${width} 字号和边距会跳一下。改成问窗口：@container xl-chat`);
});

test('对话栏变宽变窄，正读着的那一段不动', () => {
  assert.match(page, /node\.scrollTop \+= el\.getBoundingClientRect\(\)\.top[^\n]*\s*lastTop\.current = node\.scrollTop;/,
    '上面的字重新换行，高度变了，要把差的补回去。lastTop 不跟着改，会当成学生自己在翻');
  assert.match(page, /onClickCapture=\{event => \{\s*if \(event\.target instanceof Element\) hold\(event\.currentTarget, event\.target\)/, '点开的那张卡片要留在手指底下');
});
