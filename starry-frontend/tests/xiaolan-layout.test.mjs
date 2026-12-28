import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const sheets = readdirSync(new URL('../src/styles/', import.meta.url)).filter(f => /^xiaolan.*\.css$/.test(f));
/** 聊天窗口的全部界面文件 */
const windowFiles = ['components', 'pages'].flatMap(dir => readdirSync(new URL('../src/' + dir + '/', import.meta.url))
  .filter(f => /^Xiaolan.*\.tsx$/.test(f)).map(f => dir + '/' + f));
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

test('占满一行的按钮，内容从左边排起', () => {
  const all = sheets.flatMap(rules);
  const names = new Set(windowFiles.flatMap(file => [...read(file).matchAll(/<button\b[^<]*?className="([^"]+)"/g)]
    .flatMap(([, names]) => names.split(' '))));
  assert.ok(names.has('xlf-open'), '要查得到文件列表那一行');
  for (const name of names) {
    const own = all.filter(([s]) => s.split(', ').some(s => s.endsWith('.' + name))).map(([, body]) => body).join();
    if (!/flex: 1\b|width: 100%/.test(own)) continue;
    const filled = all.some(([s, body]) => s.startsWith(`.${name} `) && /flex: 1\b/.test(body));
    assert.ok(filled || /justify-content: flex-start|display: block/.test(own),
      `.${name} 占满一行，可按钮默认把内容放在中间，名字长短不一就左边对不齐。加上 justify-content: flex-start`);
  }
});

test('面板的代码和聊天窗口一起到', () => {
  for (const file of windowFiles) assert.doesNotMatch(read(file), /\b(?:lazy|import)\(/,
    file + ' 点开时才去取代码：慢了会先顶出占位再跳一次，一直取不到整个网页会变白。改成写在文件开头的 import');
  // 两份样式里有优先级一样的规则，靠先后决定谁说了算
  assert.match(read('pages/XiaolanHomeChat.tsx'), /styles\/xiaolan\.css';\nimport '\.\.\/styles\/xiaolan-files\.css'/,
    '文件面板的样式要紧跟在 xiaolan.css 后面，不然会被窗口的通用按钮样式盖掉');
  for (const file of windowFiles) if (file.startsWith('components/'))
    assert.doesNotMatch(read(file), /xiaolan-files\.css/, file + ' 自己引入面板样式，会排到 xiaolan.css 前面。只在 XiaolanHomeChat.tsx 里引入');
});
