import test from 'node:test';
import assert from 'node:assert/strict';
import { caller, callTitle, cameUp, inSight } from '../src/lib/xiaolanNotify.ts';

const chat = (state, more) => ({ id: 'star', title: '夏夜星图', state, media: [], ...more });
const work = [{ name: 'star.html', title: '星图.html' }];

/** 一个浏览器里的几个标签页。时间自己拨，弹出来的都记在 shown 里。 */
function browser(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shown = [], taken = new Set();
  return {
    shown,
    open: () => shown.filter(call => call.open).map(call => call.title),
    tab(seen = false) {
      const page = { seen, on: true, went: [] };
      return Object.assign(page, caller(id => page.went.push(id), {
        isCalling: () => page.on,
        inSight: () => page.seen,
        pause: ms => new Promise(done => setTimeout(done, ms)),
        async claim(what, run) {
          if (taken.has(what)) return;
          taken.add(what);
          await run();
          taken.delete(what);
        },
        show(title, body, id, go) {
          const call = { title, body, id, go, open: true };
          shown.push(call);
          return () => { call.open = false; };
        },
      }));
    },
    async pass(ms) {
      for (let i = 0; i < ms; i += 100) { t.mock.timers.tick(100); await new Promise(setImmediate); }
    },
  };
}

test('标签页不在前面，或者窗口没有焦点，都算看不见', () => {
  for (const [hidden, focus, seen] of [[false, true, true], [true, false, false], [false, false, false]]) {
    globalThis.document = { hidden, hasFocus: () => focus };
    assert.equal(inSight(), seen);
  }
  delete globalThis.document;
});

test('通知的标题和悬浮球是一套话，开头都有小蓝', () => {
  assert.equal(callTitle(chat('done', { media: work })), '小蓝做好了');
  assert.equal(callTitle(chat('done')), '小蓝回复了');
  assert.equal(callTitle(chat('unfinished')), '小蓝没做完');
  assert.equal(callTitle(chat('answer')), '小蓝在等你回答');
  assert.equal(callTitle(chat('approval')), '小蓝在等你确认');
});

test('变了才算新消息：头一回听说的、还在做的、没变的都不算', () => {
  for (const state of ['answer', 'approval', 'done', 'unfinished']) {
    assert.deepEqual(cameUp([chat('running')], [chat(state)]), [chat(state)]);
    assert.deepEqual(cameUp([], [chat(state)]), [], '离开以前就有的');
    assert.deepEqual(cameUp([chat(state)], [chat(state)]), []);
  }
  assert.deepEqual(cameUp([chat('approval')], [chat('running')]), []);
});

test('看不见的时候做完：弹一次，只写对话标题，点一下回到那段对话', async t => {
  const { shown, tab, pass } = browser(t), page = tab();
  page.hear([chat('running'), chat('running', { id: 'moon' })]);
  page.hear([chat('done', { media: work }), chat('running', { id: 'moon' })]);
  page.hear([chat('done', { media: work }), chat('running', { id: 'moon' })]);
  await pass(6000);
  page.hear([chat('done', { media: work }), chat('running', { id: 'moon' })]);
  await pass(6000);
  assert.deepEqual(shown.map(({ title, body, id }) => [title, body, id]), [['小蓝做好了', '夏夜星图', 'star']]);
  shown[0].go();
  assert.deepEqual(page.went, ['star']);
});

test('正看着、刚好回来了、自己点了停止、没打开，都不弹', async t => {
  const { shown, tab, pass } = browser(t);
  const seeing = tab(true), returning = tab(), stopping = tab(), off = tab();
  off.on = false;
  for (const [i, page] of [seeing, returning, stopping, off].entries()) page.hear([chat('running', { id: String(i) })]);
  seeing.hear([chat('done', { id: '0' })]);
  returning.hear([chat('done', { id: '1' })]);
  // 停下来的对话，窗口和网关都不再提它。
  stopping.hear([]);
  off.hear([chat('done', { id: '3' })]);
  await pass(300);
  returning.seen = true;
  await pass(6000);
  assert.deepEqual(shown, []);
});

test('开着两个标签页：都看不见时只弹一次，有一页正看着就不弹', async t => {
  const { shown, tab, pass } = browser(t), one = tab(), two = tab();
  for (const page of [one, two]) page.hear([chat('running')]);
  one.hear([chat('done')]);
  await pass(500);
  // 另一页晚半秒才听说。
  two.hear([chat('done')]);
  await pass(6000);
  assert.equal(shown.length, 1);
  for (const page of [one, two]) page.hear([chat('running')]);
  one.seen = true;
  two.hear([chat('approval')]);
  await pass(500);
  one.hear([chat('approval')]);
  await pass(6000);
  assert.equal(shown.length, 1);
});

test('同一段对话只挂着最新的一条：过时了就收掉，回来看见了全收掉', async t => {
  const { shown, open, tab, pass } = browser(t), page = tab();
  const moon = state => chat(state, { id: 'moon' });
  page.hear([chat('running'), moon('running')]);
  page.hear([chat('approval'), moon('unfinished')]);
  await pass(1000);
  assert.deepEqual(open(), ['小蓝在等你确认', '小蓝没做完']);
  page.hear([chat('running'), moon('unfinished')]);
  assert.deepEqual(open(), ['小蓝没做完'], '没等到人，小蓝自己往下做了');
  page.hear([chat('done'), moon('unfinished')]);
  await pass(1000);
  assert.deepEqual(open(), ['小蓝没做完', '小蓝回复了']);
  page.clear();
  assert.deepEqual(open(), []);
  assert.equal(shown.length, 3);
});

/** 每种浏览器都重新认一遍。permission 是还没问过时的许可，answer 是问了以后学生怎么选。 */
async function meet(t, { permission = 'default', answer = permission, phone, none, locks = {} }) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const made = [], kept = new Map(), asked = [];
  class Notification {
    static permission = permission;
    static requestPermission() { asked.push(answer); return Promise.resolve(Notification.permission = answer); }
    constructor(title, options) {
      if (phone) throw new TypeError('Illegal constructor');
      if (Notification.permission === 'granted') made.push(Object.assign(this, { title, options, open: true }));
    }
    close() { this.open = false; }
  }
  const now = { window: { isSecureContext: true, focus: () => made.push('回到前面'), ...(!none && { Notification }) }, Notification, navigator: { locks },
    localStorage: { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) } };
  for (const [name, value] of Object.entries(now)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]);
  }
  return { made, asked, ...await import('../src/lib/xiaolanNotify.ts?' + t.name) };
}

test('电脑上：点了才问，同意以后先弹一条样子，过一会儿自己收', async t => {
  const { made, asked, canCall, isCalling, mayOffer, setCalling } = await meet(t, { answer: 'granted' });
  assert.deepEqual([canCall(), isCalling(), mayOffer()], [true, false, true]);
  const answer = setCalling(true);
  assert.equal(asked.length, 1, '当场就问，晚一步 Safari 和 Firefox 不认');
  assert.equal(await answer, 'granted');
  assert.deepEqual([isCalling(), mayOffer()], [true, false]);
  assert.deepEqual([made[0].title, made[0].open, Object.keys(made[0].options)], ['小蓝会这样叫你', true, ['body', 'icon', 'tag']]);
  t.mock.timers.tick(6000);
  assert.equal(made[0].open, false);
  await setCalling(false);
  assert.deepEqual([isCalling(), mayOffer()], [false, false], '自己关掉的，不再问');
  await setCalling(true);
  assert.equal(isCalling(), true);
});

test('不同意、关掉了、以前就拒绝的，都不再问', async t => {
  for (const answer of ['denied', 'default']) await t.test('选了 ' + answer, async t => {
    const { made, mayOffer, setCalling } = await meet(t, { answer });
    assert.equal(await setCalling(true), answer);
    Notification.permission = 'default';
    assert.equal(mayOffer(), false);
    assert.deepEqual(made, []);
  });
  await t.test('点了叉', async t => {
    const { asked, mayOffer, setCalling } = await meet(t, {});
    await setCalling(false);
    assert.deepEqual([mayOffer(), asked.length], [false, 0]);
  });
  await t.test('早就拒绝', async t => {
    const { canCall, mayOffer } = await meet(t, { permission: 'denied' });
    assert.deepEqual([canCall(), mayOffer()], [true, false]);
  });
});

test('手机上：没有通知，或者一用就报错，入口都不出现', async t => {
  for (const kind of [{ none: true }, { phone: true }]) await t.test(Object.keys(kind)[0], async t => {
    const { canCall, isCalling, mayOffer } = await meet(t, kind);
    assert.deepEqual([canCall(), isCalling(), mayOffer()], [false, false, false]);
  });
});

test('点通知：先把浏览器叫到前面，收掉通知，再去那段对话', async t => {
  const held = [];
  const { made, caller } = await meet(t, { permission: 'granted', locks: {
    async request(name, options, run) { held.push([name, options]); await run({}); },
  } });
  globalThis.document = { hidden: true, hasFocus: () => false };
  t.after(() => { delete globalThis.document; });
  const page = caller(id => made.push(id));
  page.hear([chat('running')]);
  page.hear([chat('done')]);
  t.mock.timers.tick(800);
  await new Promise(setImmediate);
  assert.deepEqual(held, [['starry.xiaolan.call.stardone', { ifAvailable: true }]]);
  const [call] = made;
  assert.deepEqual([call.title, call.options.body, call.options.tag], ['小蓝回复了', '夏夜星图', 'starry-xiaolan-star']);
  call.onclick();
  assert.deepEqual([made.slice(1), call.open], [['回到前面', 'star'], false]);
});
