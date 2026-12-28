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

test('点下去当场有反应，不等网关', () => {
  const hook = read('lib/useXiaolan.ts');
  const part = (from, to) => hook.slice(hook.indexOf(from), hook.indexOf(to, hook.indexOf(from)));
  const select = part('const select = useCallback', 'useEffect(');
  assert.ok(select.indexOf('setChat(') > 0 && select.indexOf('setChat(') < select.indexOf('await '),
    '打开和切换对话要先用 standIn 换上标题和内容，再去问网关。不然点完没反应，过一会儿整页跳一下');
  const send = part('function send(', 'function resumeQueue(');
  assert.ok(send.includes('setChat(c => addSent('), '发出去的话要马上出现在对话里');
  assert.match(read('pages/XiaolanHomeChat.tsx'), /sent: \{ id, draft: text, uploads, plan \}/, '网关没确认之前要留底，没送到才能退回输入框');
});

test('一眨眼就过去的等待和失焦，不闪', () => {
  assert.match(bodies('.xl-chat button:disabled').join(), /transition-delay: \.3s/, '网关多半 0.3 秒内就回来，按钮先别急着变淡，不然每点一次整排闪一下');
  assert.match(bodies('.xl-form').join(), /transition: border-color \.16s \.15s, box-shadow \.16s \.15s/, '点别的按钮会借走焦点，蓝圈等一等再褪');
  assert.match(bodies('.xl-form:focus-within').join(), /transition: none/, '换对话会换一个新的输入框，蓝圈要当场就在');
});

test('侧栏和文件面板滑着进出，半路能折回', () => {
  const move = +bodies('.xl-chat').join().match(/--xl-move: \.(\d+)s/)[1] * 10;
  const kept = +read('components/XiaolanTransitions.tsx').match(/still\(\) \? 0 : (\d+)/)[1];
  assert.ok(kept >= move && kept < move + 60, `收起的面板留了 ${kept} 毫秒，滑动要 ${move} 毫秒：少了会滑到一半消失，多了会挡着`);
  for (const [selector, body] of sheets.flatMap(rules)) if (/\.(xl-sidebar|xl-scrim|xlf-pane)$/.test(selector))
    assert.doesNotMatch(body, /(?<![\w-])animation:/, `「${selector}」用了关键帧动画，连按两次会从头再播。改用 transition 加 @starting-style`);
});
