import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { putAway, takeBack } from '../src/lib/xiaolanAway.ts';
import { blank, moveDraft, saveDraft, settle } from '../src/lib/xiaolanPending.ts';
import { besideQuote, clipQuote, longest, roomFor, splitQuote, wasClipped, withQuote } from '../src/lib/xiaolanQuote.ts';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const quotes = {
  一句: '图书馆的钟敲了十三下。',
  多行: '第一行\n第二行',
  中间有空行: '第一段\n\n第二段',
  里面本来就有引用: '小提示：\n> 先摆星星\n> 再连线',
  代码: 'const stars = [];\n\n  for (const s of stars) {\n    draw(s);\n  }',
  '行尾、行首有空格': '  缩进的一行  \n下一行',
  表情: '小狐狸🦊\n👩‍🚀站在云上',
};

test('引用拼在话前面，拆开还是原来那两样', () => {
  assert.equal(withQuote({ quote: '第一段\n\n第二段', draft: '为什么？' }), '> 第一段\n>\n> 第二段\n\n为什么？');
  assert.equal(withQuote({ quote: undefined, draft: '为什么？' }), '为什么？');
  for (const [name, quote] of Object.entries(quotes))
    for (const draft of ['为什么？', '第一句\n\n第二句', '> 我自己也打了一个引用\n\n再问一句', '', '>_< 看不懂'])
      assert.deepEqual(splitQuote(withQuote({ quote, draft })), { quote, draft }, name + ' + ' + JSON.stringify(draft));
});

test('手打的「> 」开头也算引用，表情和代码里的 > 不算', () => {
  assert.deepEqual(splitQuote('> 你说的\n我不同意'), { quote: '你说的', draft: '我不同意' });
  for (const message of ['>_<', '>>> print(1)', '你好\n> 后面才有', '>', '> \n>', '', '3 > 2'])
    assert.deepEqual(splitQuote(message), { draft: message }, JSON.stringify(message));
});

test('引用最多 2000 字，截断了看得出来，不会切坏表情', () => {
  assert.equal(clipQuote('\n\n  第一行\r\n第二行\n\n\n\n第三行 \n'), '  第一行\n第二行\n\n第三行', '两头的空行去掉，缩进留着');
  assert.equal(clipQuote(' \n\t'), '');
  const whole = '好'.repeat(2000), long = clipQuote(whole + '多');
  assert.deepEqual([clipQuote(whole), wasClipped(whole)], [whole, false]);
  assert.deepEqual([long, wasClipped(long), clipQuote(long)], [whole + '…', true, long]);
  const cut = clipQuote('好'.repeat(1999) + '🦊');
  assert.deepEqual([cut, wasClipped(cut)], ['好'.repeat(1999) + '…', true]);
  assert.equal(wasClipped('话没说完…'), false);
});

test('引用加正文正好能写到 8000 字', () => {
  assert.equal(longest, 8000);
  assert.equal(roomFor(), 8000);
  for (const quote of [...Object.values(quotes), clipQuote('一\n'.repeat(3000))])
    assert.equal(withQuote({ quote, draft: '字'.repeat(roomFor(quote)) }).length, 8000);
});

const asked = { ...blank, draft: '为什么？', quote: '钟敲了十三下' };
test('引用跟着草稿走：存着、没发成退回来、搬家、刷新', () => {
  const drafts = new Map();
  saveDraft(drafts, 'star', { quote: '钟敲了十三下' });
  assert.equal(drafts.get('star').quote, '钟敲了十三下', '还没写字也留着');
  saveDraft(drafts, 'star', { quote: undefined });
  assert.equal(drafts.has('star'), false);

  const lost = more => new Map([['star', { ...blank, ...more, sent: { id: 'u9', ...asked } }]]);
  let sent = lost();
  settle(sent, { sessionId: 'star', messages: [] });
  assert.deepEqual([sent.get('star').draft, sent.get('star').quote, sent.get('star').sent], ['为什么？', '钟敲了十三下', undefined], '没送到，两样一起回来');
  sent = lost({ draft: '还有', quote: '书在翻页' });
  settle(sent, { sessionId: 'star', messages: [] });
  assert.deepEqual([sent.get('star').draft, sent.get('star').quote], ['为什么？\n还有', '钟敲了十三下\n\n书在翻页'], '后来又写的、又引用的都不丢');
  sent = lost({ quote: '书在翻页' });
  settle(sent, { sessionId: 'star', messages: [{ id: 'u9' }] });
  assert.deepEqual([sent.get('star').draft, sent.get('star').quote], ['', '书在翻页'], '送到了，只留后来引用的');

  const moved = new Map([['', asked]]);
  moveDraft(moved, '', 'new');
  assert.deepEqual([moved.get('new').draft, moved.get('new').quote], ['为什么？', '钟敲了十三下']);

  const kept = new Map(), store = { setItem: (k, v) => kept.set(k, v), getItem: k => kept.get(k) ?? null, removeItem: k => kept.delete(k) };
  putAway(new Map([['star', { ...asked, sent: { id: 'u9', ...asked } }]]), null, store);
  const back = takeBack(store).drafts.get('star');
  assert.deepEqual([back.quote, back.sent.quote], ['钟敲了十三下', '钟敲了十三下']);
});

const line = (top, left = 300, right = 700) => ({ left, right, top, bottom: top + 24 });
const view = { left: 100, top: 60, right: 900, bottom: 660 }, size = { width: 80, height: 32 };
const put = (lines, more) => besideQuote(lines, view, size, { back: false, touch: false, ...more });
test('「引用」贴着手边，不挡选中的字，也不出界', () => {
  assert.deepEqual(put([line(300)], { x: 640 }), { x: 600, y: 262 }, '一行：在上方，对着松手的地方');
  assert.deepEqual(put([line(300), line(324, 100, 500)], { x: 420 }), { x: 380, y: 354 }, '往下拖多行：在下方');
  assert.deepEqual(put([line(300), line(324)], { x: 320, back: true }), { x: 280, y: 262 }, '往上拖多行：在上方');
  assert.equal(put([line(70)]).y, 100, '上边没地方，换到下面');
  assert.equal(put([line(600), line(624)]).y, 562, '下边没地方，换到上面');
  assert.deepEqual([put([line(300, 100, 130)]).x, put([line(300, 860, 900)]).x], [100, 820], '贴着左右两边时往里让');
  assert.equal(put([line(300, 300, 340), line(300, 340, 420)]).y, 262, '一行里有粗体和代码，还是一行');
  assert.equal(put([line(300)], { touch: true }).y, 352, '手指选的：系统菜单在上面，按钮在下面，让开选字的小把手');
  const all = put([line(40), line(700)]);
  assert.ok(all.y >= view.top && all.y + size.height <= view.bottom, '选得比窗口还高，按钮也看得见');
});

test('发消息的每条路都带着引用，选着字的时候页面不自己动', () => {
  const page = read('pages/XiaolanHomeChat.tsx'), composer = read('components/XiaolanComposer.tsx'), styles = read('styles/xiaolan-quote.css');
  for (const call of ['send(message, uploads, plan)', 'api.queue(message, accepted)', 'steer(message, accepted)'])
    assert.ok(page.includes(call), '这里要发拼好引用的话：' + call);
  assert.equal(page.match(/bottom\.current && !picking\(/g)?.length, 2, '选着字的时候，两处跟着往下滚的地方都要停住');
  assert.match(page, /<Said text=\{m\.text\}\/>/, '气泡里不能露出 >');
  assert.match(composer, /wordsOf = \(text: string\) => splitQuote\(plainPoints\(text\)\)\.draft;[^]*\{wordsOf\(item\.text\)\}<\/span>/, '排队那一行不能露出 >，也不能露出指着的位置');
  assert.match(composer, /<Morph on=\{asked\?\.approvalId \|\| quote\}>/, '引用块进出时，输入框要顺着长高、收回');
  assert.match(styles, /\.xl-form \{ align-content: unsafe end; \}/, '少了 unsafe，引用块进来时写字的那一行会先掉下去再回来');
  assert.match(styles, /\.xl-quoting > \.xl-quote > blockquote \{ -webkit-line-clamp: 2; \}/, '输入框上面最多两行');
  assert.match(styles, /\.xl-scroll \{ user-select: text; \}[^]*\.xl-chat\[data-picking\] \{ user-select: none; \}/, '手滑出对话时，不能把侧栏和输入框也选上');
});
