import test from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { createXiaolanServer } from '../scripts/xiaolan-codex-server.mjs';
import { id } from '../scripts/xiaolan/storage.mjs';
import { liveWorks } from '../scripts/xiaolan/live.mjs';
import { trackWorkspace } from '../scripts/xiaolan/workspace.mjs';

const html = (body, end = '</html>') => '<!doctype html><html><body>' + body + end;
const svg = (body, end = '</svg>') => '<svg xmlns="http://www.w3.org/2000/svg">' + body + end;

// ---- 怎么看、什么时候读：文件和时钟都是假的 ----

/** 一张假书桌。look() 走一步就是网关看一眼 */
function desk(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e6 });
  const files = new Map(), told = [], reads = [], state = { watched: true, looks: 0 };
  let stamp = 0;
  const live = liveWorks('chat', {
    async changed() { state.looks++; if (state.broken) throw Error('EPERM'); return new Map([...files].sort().map(([key, file]) => [key, file.info])); },
    async read(key) { reads.push(path.basename(key)); await state.reading; const file = files.get(key); if (file.busy) throw Error('EBUSY'); return file.bytes; },
  }, () => state.watched, list => told.push(list));
  const key = name => path.join('outputs', name);
  return { live, told, reads, state,
    put(name, content, more) {
      const bytes = Buffer.from(content);
      files.set(key(name), { bytes, info: { size: bytes.length, mtimeMs: ++stamp }, ...more });
    },
    drop: name => files.delete(key(name)),
    async look(times = 1) { while (times--) { t.mock.timers.tick(800); await new Promise(setImmediate); } },
    /** 每件作品的名字和它的缩略图里写着什么 */
    shown: () => live.list().map(work => [work.title, work.url && fetchCopy(live, work.url).body]),
  };
}
function fetchCopy(live, url, query = 'download', method = 'GET') {
  const headers = {}, res = { headers, setHeader: (key, value) => { headers[key.toLowerCase()] = value; }, end: data => { res.body = data?.toString(); } };
  res.found = live.serve({ method }, res, url.split('/').at(-1), new URLSearchParams(query));
  return res;
}

test('写完停住才拿去显示，改一次换一张，名字一直是同一个', async t => {
  const d = desk(t);
  d.put('首页.html', html('一'));
  await d.look();
  assert.deepEqual([d.told, d.reads], [[], []], '刚变过的文件可能还在写，先不碰');
  await d.look();
  assert.equal(d.told.length, 1);
  const [first] = d.told[0];
  assert.deepEqual({ ...first, name: '', url: '' }, { kind: 'file', live: true, name: '', url: '', title: '首页.html',
    relativePath: 'outputs/首页.html', size: Buffer.byteLength(html('一')), mime: 'application/octet-stream' });
  assert.match(first.name, /^[a-f0-9]{40}\.file$/);
  assert.match(first.url, /^\/api\/xiaolan\/live\/chat\/[a-f0-9]{40}$/, '地址里只有编号，没有文件名和路径');

  for (let i = 0; i < 8; i++) { d.put('首页.html', html('正在写' + i)); await d.look(); }
  assert.equal(d.reads.length, 1, '一直在变就一直不读');
  await d.look();
  const [second] = d.told[1];
  assert.equal(second.name, first.name);
  assert.notEqual(second.url, first.url);
  assert.deepEqual([fetchCopy(d.live, second.url).body, fetchCopy(d.live, first.url).body], [html('正在写7'), html('一')], '上一张先留着，窗口可能还没加载完');

  await d.look(4);
  d.put('首页.html', html('三')); await d.look(2);
  assert.equal(fetchCopy(d.live, first.url).found, false, '再往前的就不留了');
  assert.equal(d.told.length, 3, '没变化就不出声');
});

test('同一件作品两次更新至少隔三秒，内容没变就不重新加载', async t => {
  const d = desk(t);
  d.put('a.html', html('一')); await d.look(2);
  d.put('a.html', html('二')); await d.look(2);
  assert.equal(d.reads.length, 1, '才过了 1.6 秒');
  await d.look(2);
  assert.deepEqual([d.reads.length, d.shown()], [2, [['a.html', html('二')]]]);
  await d.look(4);
  const { url } = d.live.list()[0];
  d.put('a.html', html('二')); await d.look(3);
  assert.deepEqual([d.reads.length, d.live.list()[0].url, d.told.length], [3, url, 2], '只是又存了一遍');
});

test('写了一半的网页和图先只有卡片，补上结尾才有样子；改到一半时留着上一张', async t => {
  const d = desk(t);
  d.put('a.html', html('半', '')); d.put('b.svg', svg('半', '')); d.put('片段.html', '<p>没有外壳的一小段</p>'); d.put('c.png', '像素');
  await d.look(2);
  assert.deepEqual(d.shown(), [['a.html', ''], ['b.svg', ''], ['c.png', '像素'], ['片段.html', '<p>没有外壳的一小段</p>']]);
  d.put('a.html', html('整') + '\n<!-- 写于今天 -->\n'); d.put('b.svg', svg('整')); await d.look(5);
  assert.deepEqual(d.shown().slice(0, 2), [['a.html', html('整') + '\n<!-- 写于今天 -->\n'], ['b.svg', svg('整')]]);
  d.put('b.svg', svg('又半', '')); await d.look(5);
  assert.deepEqual(d.shown()[1], ['b.svg', svg('整')]);
  assert.equal(d.live.list()[1].size, Buffer.byteLength(svg('又半', '')), '大小说的是现在的文件');
});

test('被占用、删了重写、改名、删掉、文件夹打不开，都不出错，也不闪', async t => {
  const d = desk(t);
  d.put('a.html', html('一'), { busy: true }); d.put('z.svg', svg('一')); await d.look(3);
  assert.deepEqual([d.shown(), d.reads], [[['z.svg', svg('一')]], ['a.html', 'z.svg', 'a.html']], '一件读不到，别的照常，它下次再来');
  d.drop('z.svg'); await d.look(5);
  d.put('a.html', html('一')); await d.look(2);
  const [{ name }] = d.live.list(), before = d.told.length;

  d.drop('a.html'); await d.look(3);
  assert.equal(d.told.length, before, '有的程序存盘是先删再写');
  d.put('a.html', html('二')); await d.look(4);
  assert.deepEqual([d.live.list()[0].name, d.shown()], [name, [['a.html', html('二')]]]);

  d.state.broken = true; await d.look(9); d.state.broken = false;
  assert.equal(d.told.length, before + 1, '文件夹打不开不等于作品没了');

  d.drop('a.html'); d.put('b.html', html('二')); await d.look(2);
  assert.deepEqual(d.shown().map(([title]) => title), ['a.html', 'b.html']);
  await d.look(3);
  assert.deepEqual([d.shown().map(([title]) => title), d.live.list()[0].name === name], [['b.html'], false]);
  d.drop('b.html'); await d.look(5);
  assert.deepEqual(d.told.at(-1), [], '真没了就收走');
});

test('没人看着就不去翻文件夹，回来接着看；停了以后不读也不出声', async t => {
  const d = desk(t);
  d.put('a.html', html('一')); await d.look(2);
  const { looks } = d.state;
  d.state.watched = false; d.put('a.html', html('二')); await d.look(10);
  assert.deepEqual([d.state.looks, d.reads.length], [looks, 1]);
  d.state.watched = true; await d.look(2);
  assert.deepEqual(d.shown(), [['a.html', html('二')]]);

  const slow = Promise.withResolvers();
  d.state.reading = slow.promise; d.put('a.html', html('三')); await d.look(4);
  assert.equal(d.reads.length, 3, '正读着');
  d.live.stop(); slow.resolve(); await d.look(5);
  assert.deepEqual([d.told.length, d.reads.length], [2, 3]);
});

test('只管网页和图片，最多十二件', async t => {
  const d = desk(t);
  for (const name of ['说明.md', '数据.csv', '程序.js', '短片.mp4']) d.put(name, 'x');
  for (let i = 10; i < 24; i++) d.put(i + '.png', 'x' + i);
  await d.look(2);
  assert.deepEqual(d.live.list().map(work => work.title), Array.from({ length: 12 }, (_, i) => i + 10 + '.png'));
});

test('大文件只有卡片，同时留着的样子加起来不超过 24 MB', async t => {
  const d = desk(t), mb = 1024 * 1024;
  d.put('0.png', Buffer.alloc(8 * mb + 1));
  for (const name of ['1.png', '2.png', '3.png', '4.png']) d.put(name, Buffer.alloc(8 * mb, name));
  await d.look(2);
  assert.deepEqual(d.live.list().map(work => !!work.url), [false, true, true, true, false]);
  assert.equal(d.reads.includes('0.png'), false, '太大的不读进来');
  const { url } = d.live.list()[1];
  d.put('1.png', Buffer.alloc(8 * mb, 'x')); await d.look(4);
  assert.notEqual(d.live.list()[1].url, url, '自己换新的，不另外占地方');
  const small = d.live.list()[1].url;
  d.put('1.png', 'x'); await d.look(4); d.put('4.png', Buffer.alloc(7 * mb, 'y')); await d.look(4);
  assert.deepEqual([d.live.list()[1].url === small, d.live.list().map(work => !!work.url)], [false, [false, true, true, true, true]], '腾出地方以后，再改的那张就有了');
});

test('正在做的网页和做好的用同一套隔离，图片打开也不运行，下载是原样', async t => {
  const d = desk(t);
  d.put('页.html', html('一')); d.put('图.svg', svg('一')); await d.look(2);
  const [picture, page] = d.live.list().sort((a, b) => a.title.length - b.title.length);
  const isolated = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; " +
    "media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'";
  for (const query of ['', 'cover', 'keep', 'point']) {
    const { headers, body } = fetchCopy(d.live, page.url, query);
    assert.deepEqual([headers['content-type'], headers['content-security-policy'], headers['content-length']],
      ['text/html; charset=utf-8', isolated, Buffer.byteLength(body)], query);
    assert.match(body, query ? /^<!doctype html><script>[^]*<\/script><html>/ : /^<!doctype html><html>/, query);
  }
  assert.deepEqual([fetchCopy(d.live, page.url).body, fetchCopy(d.live, page.url).headers['content-type']], [html('一'), 'application/octet-stream']);
  assert.match(fetchCopy(d.live, picture.url, 'cover').headers['content-security-policy'], /^sandbox; default-src 'none'/);
  const { headers, body } = fetchCopy(d.live, picture.url, '');
  assert.deepEqual([headers['content-type'], body], ['application/octet-stream', svg('一')]);
  assert.match(headers['content-disposition'], /^attachment/);
  assert.equal(fetchCopy(d.live, page.url, '', 'HEAD').body, undefined);
});

// ---- 真网关、真文件、真时钟，只有模型是假的。几件事同时跑，免得一件一件等 ----

const origin = 'http://127.0.0.1:5173';
/** 一个小网关。小蓝收到哪句话就做哪件事 */
async function studio(t, jobs, options = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-live-'));
  const agent = { client: { ready: async () => {} }, close() {}, release() {},
    async run({ messages, signal, ...tools }) {
      const stopped = once(signal, 'abort').then(() => signal.throwIfAborted());
      stopped.catch(() => {});
      await jobs[messages.at(-1).text]({ ...tools, out: (...names) => path.join(tools.cwd, 'outputs', ...names), until: promise => Promise.race([promise, stopped]) });
    } };
  const server = createXiaolanServer({ dir, model: 'gpt-test', mode: 'chatgpt', origins: [origin], ...options }, agent);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    const ended = once(server, 'close');
    server.shutdown();
    await ended;
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, async student() {
    let cookie = '';
    const post = async (route, body = {}, signal) => {
      const res = await fetch(base + '/api/xiaolan/' + route, { method: 'POST', signal, body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin, cookie } });
      cookie ||= res.headers.get('set-cookie')?.split(';')[0] || '';
      return res;
    };
    const open = async (more = {}) => (await post('sessions', more)).json();
    const get = async (url, query = '') => fetch(base + url + query, { headers: { origin, cookie } });
    const { sessionId } = await open();
    /** 说一句话，或者回来接着看。next() 等到下一条合意的消息 */
    async function listen(body, route = 'turns') {
      const quit = new AbortController(), seen = [];
      const res = await post(route, { sessionId, ...body }, quit.signal);
      assert.equal(res.status, 200);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      async function next(type, wanted = () => true) {
        const late = Date.now() + 15000;
        while (Date.now() < late) {
          const at = text.indexOf('\n\n');
          if (at < 0) {
            const part = await reader.read();
            if (part.done) break;
            text += part.value;
            continue;
          }
          const [head, data] = text.slice(0, at).split('\n');
          text = text.slice(at + 2);
          if (!head.startsWith('event: ')) continue;
          const event = { type: head.slice(7), data: JSON.parse(data.slice(6)) };
          seen.push(event);
          if (event.type === type && wanted(event.data)) return event.data;
        }
        assert.fail('没等到 ' + type + '，只收到 ' + seen.map(event => event.type).join());
      }
      return { next, seen, leave: () => quit.abort() };
    }
    const requestId = id();
    return { sessionId, requestId, open, get, post, listen, say: text => listen({ text, requestId }) };
  } };
}
const works = list => list.map(work => work.title).join();
const text = async res => (assert.equal(res.status, 200), res.text());

test('边做边看，从第一眼到交付', { concurrency: true }, async t => {
  const step = () => Promise.withResolvers();

  await Promise.all([
    t.test('几秒内看得到，改了跟着换；做完原地变成正式的，中途的样子不留下', async t => {
      const [drawn, enough] = [step(), step()];
      const app = await studio(t, { async 画({ out, emit, until }) {
        await writeFile(out('首页.html'), html('一'));
        await until(drawn.promise);
        await writeFile(out('首页.html'), html('二')); await writeFile(out('星.svg'), svg('星')); await writeFile(out('记录.csv'), 'a,b');
        await until(enough.promise);
        await writeFile(out('首页.html'), html('三'));
        emit('delta', '做好了');
      } });
      const a = await app.student(), stream = await a.say('画'), began = Date.now();
      const [first] = await stream.next('live');
      assert.ok(Date.now() - began < 5000, Date.now() - began + ' 毫秒才看到');
      assert.equal(await text(await a.get(first.url, '?download')), html('一'));
      drawn.resolve();
      const both = await stream.next('live', list => list.some(work => work.title === '首页.html' && work.url !== first.url));
      const page = both.find(work => work.title === '首页.html');
      assert.deepEqual([works(both), page.name, await text(await a.get(page.url, '?download'))], ['星.svg,首页.html', first.name, html('二')], '记录.csv 要等做完');
      assert.deepEqual((await a.open({ sessionId: a.sessionId })).live, both, '刷新和换设备也接得上');
      assert.deepEqual((await a.open({ sessionId: a.sessionId })).messages.at(-1).media, [], '还没交付');

      enough.resolve();
      const { messages, live } = await stream.next('done');
      const { media } = messages.at(-1);
      assert.deepEqual([works(media), live], ['星.svg,记录.csv,首页.html', undefined]);
      const final = media.find(file => file.title === '首页.html');
      assert.deepEqual([final.name, final.relativePath, final.live, await text(await a.get(final.url, '?download'))], [first.name, 'outputs/首页.html', undefined, html('三')],
        '名字和正在做的时候一样，界面才知道是同一件；内容是最后写好的');
      assert.equal(new Set(media.map(file => file.name)).size, 3);
      for (const query of ['', '?cover', '?keep', '?point']) {
        const res = await a.get(final.url, query);
        assert.match(res.headers.get('content-security-policy'), /^sandbox allow-scripts; default-src 'none'/);
        assert.equal((await text(res)).includes('starry:place'), ['?keep', '?point'].includes(query), '直接打开和下载的是原样的作品');
      }
      assert.equal((await a.get(page.url)).status, 404, '交付以后，中途的样子就没有了');
      assert.equal(JSON.stringify(await a.open({ sessionId: a.sessionId })).includes('/live/'), false, '也没有存下来');
    }),

    t.test('别人和别的对话都拿不到，地址里带路径也没用', async t => {
      const app = await studio(t, { async 画({ out, until }) { await writeFile(out('a.html'), html('秘密')); await until(new Promise(() => {})); } });
      const [a, b] = [await app.student(), await app.student()];
      const stream = await a.say('画'), [{ url, name }] = await stream.next('live');
      const copy = url.split('/').at(-1), other = (await a.open({ new: true })).sessionId;
      assert.equal((await a.get(url)).status, 200);
      const root = '/api/xiaolan/live/';
      for (const [who, address] of [[b, url], [b, root + b.sessionId + '/' + copy], [a, root + other + '/' + copy], [a, root + a.sessionId + '/' + id()],
        [a, root + a.sessionId + '/' + name], [a, '/api/xiaolan/media/' + a.sessionId + '/' + name],
        [a, root + a.sessionId + '/..%2F..%2Foutputs%2Fa.html'], [a, root + a.sessionId + '/a.html'], [a, root + a.sessionId]]) {
        const res = await who.get(address);
        assert.equal(res.status, 404, address);
        assert.equal((await res.text()).includes('秘密'), false);
      }
      await a.post('interrupt', { sessionId: a.sessionId, requestId: a.requestId });
      await stream.next('done');
    }),

    ...['没做完', '停下'].map(end => t.test(end + '时按原来的规矩留草稿，不再有正在做的', async t => {
      const seen = step();
      const app = await studio(t, { async 画({ out, until }) {
        await writeFile(out('a.html'), html('一半'));
        await until(seen.promise);
        throw Error('timeout');
      } });
      const a = await app.student(), stream = await a.say('画'), [work] = await stream.next('live');
      if (end === '停下') await a.post('interrupt', { sessionId: a.sessionId, requestId: a.requestId });
      else seen.resolve();
      const { messages, live } = await stream.next('done');
      const [draft] = messages.at(-1).media;
      assert.deepEqual([messages.at(-1).status, live, draft.draft, draft.name, messages.at(-1).media.length], [end === '停下' ? 'interrupted' : 'failed', undefined, true, work.name, 1]);
      const res = await a.get(draft.url);
      assert.match(res.headers.get('content-disposition'), /^attachment/, '草稿不能当网页运行');
      assert.equal(await text(res), html('一半'));
      assert.equal((await a.get(work.url)).status, 404);
    })),

    t.test('窗口关了再打开，先给上次的样子，再接着更新', async t => {
      const [left, end] = [step(), step()];
      const app = await studio(t, { async 画({ out, until }) {
        await writeFile(out('a.html'), html('一'));
        await until(left.promise);
        await writeFile(out('a.html'), html('二')); await writeFile(out('b.png'), '像素');
        await until(end.promise);
      } });
      const a = await app.student(), stream = await a.say('画'), list = await stream.next('live');
      stream.leave();
      await delay(200);
      left.resolve();
      await delay(2600);
      const again = await a.listen({ requestId: a.requestId }, 'watch');
      assert.deepEqual((await again.next('snapshot')).live, list, '没人看的时候不去翻文件夹');
      const now = await again.next('live', works => works.length === 2);
      assert.deepEqual([now[0].name, await text(await a.get(now[0].url, '?download'))], [list[0].name, html('二')]);
      end.resolve();
      assert.equal(works((await again.next('done')).messages.at(-1).media), 'a.html,b.png');
    }),

    t.test('排着队的下一轮从头算起，上一轮的作品不会又说成正在做', async t => {
      const [asked, end] = [step(), step()];
      const app = await studio(t, {
        async 画({ out, until }) { await writeFile(out('a.html'), html('一')); await until(asked.promise); },
        async 再画({ out, until }) { await writeFile(out('b.html'), html('二')); await until(end.promise); },
      });
      const a = await app.student(), stream = await a.say('画'), [first] = await stream.next('live');
      assert.equal((await a.post('queue', { sessionId: a.sessionId, id: id(), requestId: a.requestId, text: '再画' })).status, 200);
      asked.resolve();
      assert.equal((await stream.next('snapshot', chat => chat.messages.length === 4)).live, undefined);
      const list = await stream.next('live');
      assert.equal(works(list), 'b.html');
      assert.notEqual(list[0].name, first.name);
      end.resolve();
      assert.deepEqual((await stream.next('done')).messages.filter(m => m.role === 'assistant').map(m => works(m.media)), ['a.html', 'b.html']);
    }),

    t.test('共用的文件夹只看这一轮动过的，和正式收作品时一样', async t => {
      const workspace = await mkdtemp(path.join(os.tmpdir(), 'starry-shared-'));
      t.after(() => rm(workspace, { recursive: true, force: true }));
      await mkdir(path.join(workspace, 'outputs'));
      await writeFile(path.join(workspace, 'outputs', '别人的.html'), html('别人的')); await writeFile(path.join(workspace, 'outputs', '旧.html'), html('旧'));
      const end = step();
      const app = await studio(t, { async 画({ cwd, out, until }) {
        await writeFile(path.join(cwd, '项目.html'), html('不在 outputs 里')); await writeFile(out('旧.html'), html('改过'));
        await until(end.promise);
      } }, { workspace, sharedWorkspace: true });
      const a = await app.student(), stream = await a.say('画');
      assert.equal(works(await stream.next('live')), '旧.html');
      end.resolve();
      assert.equal(works((await stream.next('done')).messages.at(-1).media), '旧.html');
    }),
  ]);
});

test('顺着链接逃出去的、文件夹里面的、中途换掉的，都不读', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-live-links-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const [cwd, outside] = [path.join(dir, 'work'), path.join(dir, 'outside')], out = name => path.join(cwd, 'outputs', name);
  await mkdir(outside);
  await writeFile(path.join(outside, '秘密.html'), html('秘密'));
  const files = await trackWorkspace(cwd);
  await writeFile(out('真.html'), html('真')); await writeFile(path.join(cwd, '外面.html'), html('不在 outputs 里'));
  await link(path.join(outside, '秘密.html'), out('硬链接.html'));
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(outside, out('目录.html'), type);
  await symlink(path.join(outside, '秘密.html'), out('软链接.html')).catch(error => assert.equal(error.code, 'EPERM', '没有权限建软链接的电脑上，跳过这一样'));
  const listed = await files.changed();
  assert.deepEqual([...listed.keys()], [path.join('outputs', '真.html')]);

  const [[key, info]] = listed;
  assert.equal(String(await files.read(key, info)), html('真'));
  await writeFile(out('假.html'), html('假')); await rename(out('假.html'), out('真.html'));
  assert.equal(await files.read(key, info), undefined, '看过以后被换成了别的文件，一样长也不行');
  await unlink(out('真.html')); await link(path.join(outside, '秘密.html'), out('真.html'));
  assert.equal(await files.read(key, info), undefined);
  await unlink(out('真.html'));
  await assert.rejects(files.read(key, info), { code: 'ENOENT' });

  await rename(path.join(cwd, 'outputs'), path.join(cwd, '原来的')); await symlink(outside, path.join(cwd, 'outputs'), type);
  assert.deepEqual([...await files.changed()], [], '整个 outputs 被换成了别处的文件夹');
  assert.equal(await files.read(path.join('outputs', '秘密.html'), info).catch(() => undefined), undefined);
});
