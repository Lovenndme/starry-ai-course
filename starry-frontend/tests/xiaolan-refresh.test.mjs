import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { keepWhileAway, putAway, takeBack } from '../src/lib/xiaolanAway.ts';
import { blank } from '../src/lib/xiaolanPending.ts';
import { enter, keepFull, leave, marked } from '../src/lib/xiaolanStep.ts';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const MB = 1024 * 1024;

/** Counts like Chrome: two bytes a character, ten megabytes for a tab. */
function tab() {
  const items = new Map();
  return { items, getItem: key => items.get(key) ?? null, removeItem: key => { items.delete(key); },
    setItem(key, value) {
      const others = [...items].reduce((sum, [k, v]) => sum + (k === key ? 0 : k.length + v.length), 0);
      if ((others + key.length + value.length) * 2 > 10 * MB) throw new DOMException('full', 'QuotaExceededError');
      items.set(key, value);
    } };
}
const file = (name, size, type = 'image/png') => ({ name, size, dataUrl: `data:${type};base64,` + randomBytes(size).toString('base64') });
const typed = (draft, more = {}) => ({ ...blank, draft, ...more });
const plain = drafts => JSON.parse(JSON.stringify([...drafts]));

test('刷新以后，每段对话写了一半的话、附件和计划开关都在', () => {
  const store = tab();
  const drafts = new Map([
    ['star', typed('让星星一闪一闪的\n写到一半 🦊', { plan: true, uploads: [file('照片.png', 301), { ...file('说明.md', 20, 'text/markdown'), document: true },
      { name: '星图.html', dataUrl: 'http://127.0.0.1:4181/api/xiaolan/media/x/v1.html', mediaName: 'v1.html', document: true, size: 9 }] })],
    ['story', typed('', { sent: { id: 'r1', ...typed('还没送到', { uploads: [file('b.webp', 4, 'image/webp')] }) } })],
  ]);
  const copy = { shown: { sessionId: 'star', title: '夏夜星图', messages: [{ id: 'u', role: 'user', text: 'data:不是附件，只是字', media: [] }] }, history: [{ id: 'star' }] };
  putAway(drafts, copy, store);
  const back = takeBack(store);
  assert.deepEqual(plain(back.drafts), plain(drafts));
  assert.deepEqual(back.copy, copy, '网关回答之前，先显示上次的内容');
  assert.equal(back.dropped, false);
  assert.equal(store.items.size, 0, '教室里电脑是共用的，页面回来以后存储里不留东西');
});

test('刷新保留长草稿、七个小附件和第六条排队消息', () => {
  const store = tab();
  const draft = typed('蓝'.repeat(12000) + '结尾🦊', { uploads: Array.from({ length: 7 }, (_, i) => file(i + '.png', 4)) });
  const queue = Array.from({ length: 6 }, (_, i) => ({ id: String(i), text: draft.draft + i }));
  const copy = { shown: { sessionId: 'star', messages: [], queue }, history: [] };
  putAway(new Map([['star', draft]]), copy, store);
  const back = takeBack(store);
  assert.deepEqual(plain(back.drafts), [['star', draft]]);
  assert.deepEqual(back.copy, copy);
  assert.equal(back.dropped, false);
});

test('发出去或清空了的，刷新以后不会再冒出来', () => {
  const store = tab();
  putAway(new Map([['star', typed('旧的', { uploads: [file('a.png', 3000)] })]]), { shown: 1 }, store);
  putAway(new Map(), { shown: 2 }, store);
  assert.deepEqual([...store.items.keys()].map(key => key.split('.').at(-1)), ['drafts', 'copy'], '上次离开时的附件也不能留下');
  assert.equal(takeBack(store).drafts.size, 0);
});

test('页面看不见或者要走了才存，回来就取走', t => {
  const store = globalThis.sessionStorage = tab();
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  t.after(() => { for (const name of ['sessionStorage', 'window', 'document']) delete globalThis[name]; });
  const turn = hidden => { document.hidden = hidden; document.dispatchEvent(new Event('visibilitychange')); };
  let asked = 0;
  keepWhileAway(() => { asked++; return [new Map([['star', typed('写到一半')]]), {}]; });
  assert.equal(store.items.size, 0);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(store.items.size, 2);
  turn(true);
  assert.equal(asked, 1, '刷新时先后有两个信号，几兆的附件只存一遍');
  turn(false);
  assert.equal(store.items.size, 0);
  turn(true);
  assert.equal(takeBack().drafts.get('star').draft, '写到一半', '平板切出去以后，页面可能被系统收走');
});

test('几兆的照片放得下，同一张只占一份', () => {
  const store = tab();
  const photo = file('照片.png', 7 * MB);
  const sent = { id: 'u', media: [{ kind: 'upload', url: photo.dataUrl }] };
  putAway(new Map([['star', typed('看这张', { uploads: [photo] })]]), { shown: { messages: [sent] } }, store);
  const back = takeBack(store);
  assert.ok(back.drafts.get('star').uploads[0].dataUrl === photo.dataUrl, '一个字节都不能变');
  assert.ok(back.copy.shown.messages[0].media[0].url === photo.dataUrl);
});

test('附件实在放不下时，字还在，并且说得出来', () => {
  const store = tab();
  putAway(new Map([['star', typed('写到一半', { uploads: [file('a.zip', 5 * MB), file('b.zip', 3 * MB)] })]]), { shown: {} }, store);
  const back = takeBack(store);
  assert.deepEqual([back.drafts.get('star').draft, back.drafts.get('star').uploads, back.dropped], ['写到一半', [], true]);
  assert.match(read('lib/useXiaolan.ts'), /if \(back\.dropped\) setError\('附件太大/);
});

test('存储不能用，或者存的东西坏了，就和第一次打开一样', t => {
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  t.after(() => { delete globalThis.sessionStorage; });
  putAway(new Map([['star', typed('字')]]), {});
  assert.equal(takeBack().drafts.size, 0);
  const store = tab();
  putAway(new Map([['star', typed('字')]]), {}, store);
  for (const key of store.items.keys()) store.items.set(key, '{');
  assert.equal(takeBack(store).drafts.size, 0);
});

/** A tab where `inner` steps belong to a page previewed in the window. */
function browser(t) {
  const steps = [{ state: { theirs: 1 } }];
  let at = 0;
  globalThis.history = { get state() { return steps[at].state; },
    pushState(state, _, url) { assert.equal(url, undefined, '地址不变'); steps.splice(++at, Infinity, { state }); },
    replaceState(state, _, url) { assert.equal(url, undefined, '地址不变'); steps[at] = { ...steps[at], state }; },
    back() { at--; } };
  globalThis.window = { navigation: { canGoBack: true, back() { while (steps[at].inner) at--; at--; return { committed: Promise.resolve(), finished: Promise.reject(new Error('interrupted')) }; } } };
  t.after(() => { delete globalThis.history; delete globalThis.window; });
  return { steps, get at() { return at; }, follow: () => steps.splice(++at, Infinity, { state: steps[at - 1].state, inner: true }) };
}

test('开着的小蓝是历史里的一步，关掉就退回去，不留空的一步', t => {
  const tab = browser(t);
  enter();
  assert.deepEqual(history.state, { theirs: 1, xiaolan: {} }, '别人记在历史里的东西要留着');
  keepFull(true);
  assert.equal(marked().full, true, '全屏记在同一步里，刷新以后还是全屏');
  tab.follow(); tab.follow();
  leave();
  assert.equal(tab.at, 0, '在预览的网页里点过链接，也一次退干净');
  leave(); keepFull(true);
  assert.deepEqual([tab.at, history.state], [0, { theirs: 1 }], '记号不在了，就不能再退，不然学生被带离页面');
  for (const navigation of [undefined, { canGoBack: false, back() { throw new Error('不能用'); } }]) {
    window.navigation = navigation;
    enter(); leave();
    assert.equal(tab.at, 0, '旧浏览器和双击打开的文件也退得回去');
  }
  history.pushState = () => { throw new Error('too many'); };
  enter();
  assert.equal(marked(), undefined);
});

test('后退、前进和刷新都跟着历史里的记号走', () => {
  const launcher = read('components/FloatingXiaolan.tsx');
  assert.match(launcher, /const early = marked\(\) && /, '没开着小蓝的页面，刷新时不去拿它的代码');
  assert.match(launcher, /addEventListener\('popstate'/);
  assert.match(launcher, /onClose=\{closeChat\}/);
  const sync = read('App.tsx').split("'starry:hash-sync'")[1].split('return;')[0];
  assert.match(sync, /replaceState\(window\.history\.state,/, '课堂载入时报的地址不能抹掉历史里的记号');
});
