import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { createXiaolanServer } from '../scripts/xiaolan-codex-server.mjs';
import { Chats, id } from '../scripts/xiaolan/storage.mjs';
import { groupFiles } from '../src/lib/xiaolanFiles.ts';
import { sortOut } from '../src/lib/xiaolanWorks.ts';

const origin = 'http://127.0.0.1:5173';
const png = await createCanvas(8, 5).encode('png');

/** The real gateway in a folder of its own. Each line of a message is a file to make, 「画」 is a picture, 「断」 breaks off. */
async function gateway(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-works-'));
  let made = 0, server, base;
  const agent = {
    client: { ready: async () => {} }, close() {}, release() {},
    async run({ messages, emit, save, cwd }) {
      for (const line of messages.at(-1).text.split('\n')) {
        if (line === '断') throw Error('timeout');
        if (line === '画') await save(png, 'image', '小蓝绘画');
        else if (line !== '看') await writeFile(path.join(cwd, 'outputs', line), '<p>第 ' + ++made + ' 份</p>' + (line.endsWith('.html') ? '</html>' : ''));
      }
      emit('delta', '好了');
    },
  };
  const open = async () => {
    server = createXiaolanServer({ dir, model: 'gpt-test', mode: 'chatgpt', origins: [origin] }, agent).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  };
  const close = async () => { const ended = once(server, 'close'); server.shutdown(); await ended; };
  await open();
  t.after(async () => { await close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, close, open, person() {
    let cookie = '';
    const ask = async (route, body = {}) => {
      const response = await fetch(base + '/api/xiaolan/' + route,
        { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify(body) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      assert.equal(response.status, 200, route);
      return response;
    };
    const post = async (route, body) => (await ask(route, body)).json();
    return {
      post,
      works: async () => (await post('works')).works,
      get: url => fetch(base + url, { headers: { origin, cookie } }),
      async say(sessionId, text, attachments) {
        await (await ask('turns', { sessionId, requestId: id(), text, attachments })).text();
        return (await post('sessions', { sessionId })).messages;
      },
    };
  } };
}

test('作品页只有本人的作品：同一个文件算一个，归档的在，上传的、草稿、再次用到的都不在', async t => {
  const app = await gateway(t), a = app.person(), b = app.person();
  const upload = (filename, text) => ({ filename, dataUrl: 'data:text/plain;base64,' + Buffer.from(text).toString('base64') });
  const moon = (await a.post('sessions')).sessionId;
  await a.say(moon, '月亮.html\n画', [upload('素材.txt', '暮色')]);
  const reused = (await a.say(moon, '星星.csv')).at(-1).media[0];
  await a.say(moon, '月亮.html', [{ mediaName: reused.name }]);
  await a.say(moon, '没写完.html\n断');
  const rain = (await a.post('sessions', { new: true })).sessionId;
  const messages = await a.say(rain, '月亮.html');
  await a.post('organize', { sessionId: rain, change: { title: '雨夜' } });
  await a.post('organize', { sessionId: rain, change: { archived: true } });
  await a.post('organize', { sessionId: moon, change: { title: '月光海' } });
  const theirs = (await b.post('sessions')).sessionId;
  await b.say(theirs, '别人的.html');

  const works = await a.works();
  assert.deepEqual(works.map(work => [work.title, work.name, work.versions.length]),
    [['雨夜', '月亮', 1], ['月光海', '月亮', 2], ['月光海', '星星', 1], ['月光海', '月光海', 1]],
    '新的在前。两段对话里同名的是两件作品，「小蓝绘画」这种名字换成对话标题');
  assert.deepEqual(works.map(work => work.chat), [rain, moon, moon, moon]);
  const before = (await a.post('sessions', { sessionId: moon })).messages;
  const own = before.filter(message => message.role === 'assistant').map(message => ({ ...message, media: message.media.filter(file => !file.draft) }));
  assert.deepEqual(works.filter(work => work.chat === moon).map(work => work.versions), groupFiles(own), '归并要和对话里的文件列表一样');
  assert.deepEqual(works[0].versions, messages.at(-1).media);
  assert.ok(works.every((work, i) => !i || work.updated <= works[i - 1].updated));

  const other = await b.works();
  assert.deepEqual(other.map(work => work.name), ['别人的']);
  assert.equal((await a.get(other[0].versions[0].url)).status, 404);
  assert.equal((await a.get(works[0].versions[0].url)).status, 200);
  assert.deepEqual(await app.person().works(), [], '没做过东西的人看到的是空的');
});

test('作品的视频当封面放时说得出自己是视频，苹果的浏览器只认这个', async t => {
  const app = await gateway(t), a = app.person();
  const { sessionId } = await a.post('sessions');
  const [film] = (await a.say(sessionId, '星河.mp4')).at(-1).media;
  const cover = await a.get(film.url + '?cover');
  assert.equal(cover.headers.get('content-type'), 'video/mp4');
  assert.match(cover.headers.get('content-security-policy'), /^sandbox; default-src 'none'/);
  assert.match((await a.get(film.url)).headers.get('content-disposition'), /^attachment/);
});

/** Chats written straight into the store, as an older version or a crash may have left them. */
async function store(t, rows) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-works-'));
  new Chats(dir).close();
  const db = new DatabaseSync(path.join(dir, 'chats.db'));
  const put = db.prepare("INSERT INTO chats (id,owner,title,messages,updated,running,profile) VALUES (?,?,?,?,?,0,'{}')");
  db.exec('BEGIN');
  for (const [owner, title, messages, updated] of rows) put.run(id(), owner, title, typeof messages === 'string' ? messages : JSON.stringify(messages), updated);
  db.exec('COMMIT');
  db.close();
  const chats = new Chats(dir);
  t.after(async () => { chats.close(); await rm(dir, { recursive: true, force: true }); });
  return chats;
}
const file = (title, extra) => ({ name: id() + '.file', mime: 'application/octet-stream', kind: 'file', title, size: 9,
  url: '/api/xiaolan/media/x/y', relativePath: 'outputs/' + title, ...extra });

test('坏掉的记录只少它自己，别的作品照样在；旧记录没写时间就用对话的', async t => {
  const reply = (media, extra) => ({ id: id(), role: 'assistant', text: '好了', media, ...extra });
  const chats = await store(t, [
    ['me', '好的', [reply([file('月亮.html'), null, { name: 'x' }, 7, file('星星.html', { url: undefined })], { startedAt: 5000, durationMs: 200 })], 9000],
    ['me', '断了一半', '[{"role":"assistant","media":[{"na', 9500],
    ['me', '不是列表', '{"role":"assistant"}', 9600],
    ['me', '有一条没有作品栏', [reply([file('太阳.html')]), { role: 'assistant' }, reply([file('彩虹.html')]), reply([file('太阳.html')])], 9700],
    ['me', '旧的', [reply([file('风车.html')]), reply([file('风车.html')])], 4000],
    ['me', '更旧的', [reply([file('云.html'), file('雨.html')]), reply([file('雪.html')])], 3000],
    ['you', '别人的', [reply([file('秘密.html')])], 9999],
  ]);
  assert.deepEqual(chats.works('me').map(({ name, updated, versions }) => [name, updated, versions.length]),
    [['太阳', 9700, 2], ['彩虹', 9700, 1], ['月亮', 5200, 1], ['风车', 4000, 2],
      ['雪', 3000, 1], ['雨', 3000, 1], ['云', 3000, 1]], '时间一样的，后交的在前');
});

test('一百段长对话、一千多件作品，一下就列出来', async t => {
  const progress = Array.from({ length: 12 }, (_, i) => ({ kind: 'tool', id: String(i), label: '执行命令', command: 'node check.mjs', output: '好 "x"\n'.repeat(80) }));
  const chats = await store(t, Array.from({ length: 100 }, (_, c) => ['me', '对话 ' + c, Array.from({ length: 24 }, (_, i) =>
    ({ id: id(), role: i % 2 ? 'assistant' : 'user', text: '第 ' + i + ' 句', progress, startedAt: c * 100 + i, media: i % 2 ? [file('作品 ' + i + '.html')] : [] })), c]));
  const start = performance.now();
  assert.equal(chats.works('me').length, 1200);
  const spent = performance.now() - start;
  t.diagnostic(spent.toFixed(1) + ' 毫秒');
  assert.ok(spent < 1000, '网关一次只做一件事，列作品的时候别的对话都在等：' + spent.toFixed(0) + ' 毫秒');
});

test('有样子可看的上墙，表格、文档、代码收在下面；搜作品名、对话标题和文件名都找得到', () => {
  const work = (title, extra, name = title.replace(/\.\w+$/, ''), chat = '一段对话') => ({ chat: '1', title: chat, name, updated: 1, versions: [file(title, extra)] });
  const image = { kind: 'image', mime: 'image/webp' }, names = list => list.map(item => item.versions.at(-1).title);
  const works = [work('摇摇车.html'), work('小蓝绘画', image, '云上的邮局', '云上的邮局'), work('天气.csv'), work('狐狸.SVG'), work('短片.mp4'), work('片子', { kind: 'video', mime: 'video/mp4' }),
    work('汇总.xlsx'), work('动图.gif'), work('game.js')];
  const { wall, rest } = sortOut(works, '');
  assert.deepEqual(names(wall), ['摇摇车.html', '小蓝绘画', '狐狸.SVG', '短片.mp4', '片子', '动图.gif']);
  assert.deepEqual(names(rest), ['天气.csv', '汇总.xlsx', 'game.js']);
  const found = query => { const { wall, rest } = sortOut(works, query); return names([...wall, ...rest]); };
  assert.deepEqual(found(' 邮局 '), ['小蓝绘画']);
  assert.deepEqual(found('svg'), ['狐狸.SVG']);
  assert.equal(found('一段对话').length, 8);
  assert.deepEqual(found('长颈鹿'), []);
});

test('墙和旁边的面板一起动，看不见的封面不加载，滚动时封面停下', async () => {
  const read = name => readFile(new URL('../src/' + name, import.meta.url), 'utf8');
  const [css, wall, cover] = await Promise.all(['styles/xiaolan.css', 'components/XiaolanWorks.tsx', 'components/XiaolanCover.tsx'].map(read));
  const [, seconds, curve] = /--xl-move: ([\d.]+)s (cubic-bezier\([^)]*\))/.exec(css);
  assert.ok(wall.includes(`{ duration: ${seconds * 1000}, easing: '${curve}' }`), 'XiaolanWorks 里卡片滑动的时长和曲线要和 --xl-move 一样，不然卡片和面板各走各的');
  assert.match(cover, /closest\('[^']*\.xl-page-list/, '作品页自己滚动。FileCover 的观察范围漏了它，封面要等露出来才开始加载');
  assert.match(wall, /playing=\{\(moving \|\| over\) && !held\}/, '滚动时封面要停下，照样动的话帧数少一半');
});

test('在作品页看旧版只有「接着改」一个黑按钮，点了先到那段对话，再把这一版换成最新', async () => {
  const read = name => readFile(new URL('../src/' + name, import.meta.url), 'utf8');
  const [panel, home] = await Promise.all(['components/XiaolanInspector.tsx', 'pages/XiaolanHomeChat.tsx'].map(read));
  assert.match(panel, /restore=\{home \? null : /, '作品页的面板上已经有「接着改」，看旧版时不要再摆一个「从这一版接着改」');
  const [body] = /async function goHome\([^]*?\n  \}/.exec(home);
  const steps = ['const older = change && file.name !== versions.at(-1)!.name;', 'const there = changeChat(id,', 'if (!older) return;', 'await there;', 'await restore(file, id);']
    .map(step => body.indexOf(step));
  assert.ok(steps[0] > 0 && steps.every((at, i) => !i || at > steps[i - 1]), '旧版要等那段对话打开了再换，不能当附件塞进去：' + steps);
});
