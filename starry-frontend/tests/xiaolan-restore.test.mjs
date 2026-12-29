import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, rmSync } from 'node:fs';
import { link, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createXiaolanServer } from '../scripts/xiaolan-codex-server.mjs';
import { HomeAgent, broughtBack } from '../scripts/xiaolan/agent.mjs';
import { Chats, id } from '../scripts/xiaolan/storage.mjs';
import { restoreVersion } from '../scripts/xiaolan/versions.mjs';

const origin = 'http://127.0.0.1:5173';
const page = body => '\ufeff<!doctype html>\r\n<title>星图 🌟</title>' + body;
/** close：先关掉占着这个文件夹的东西再删，不然 Windows 上删不掉 */
const temp = async (t, close) => {
  // macOS 的临时目录是个链接，网关只认真正的位置
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'starry-restore-')));
  t.after(async () => { await close?.(); await rm(dir, { recursive: true, force: true }); });
  return dir;
};

/** 听得懂几句话的假模型：「写 …」写首页，「读」不动文件，「失败」半路断掉，「等」等到放行 */
function fakeCodex() {
  const turns = [], inputs = [], threads = [], gate = Promise.withResolvers(), waiting = Promise.withResolvers();
  return { inputs, threads, resume: gate.resolve, waiting: waiting.promise, client: {
    epoch: 1, ready: async () => {}, close() {}, release() {}, models: async () => [], savedThreads: async () => [], organize: async () => {},
    startThread: async ({ threadId, profile }) => threadId || 'thread-' + profile.provider,
    async *savedTurns(thread) { yield* turns.filter(turn => turn.thread === thread).toReversed(); },
    async run(thread, input, { onStart, onEvent, clientUserMessageId, cwd }) {
      threads.push(thread);
      const turn = 'turn-' + inputs.push(input), { text } = input.find(part => part.type === 'text');
      onStart(turn);
      const [, name = '首页.html', body] = /^写(?:到 (\S+))? ([^]*)$/.exec(text) || [];
      if (body) await writeFile(path.join(cwd, 'outputs', name), page(body));
      if (text.includes('等')) { waiting.resolve(); await gate.promise; }
      if (text.includes('失败')) throw Error('timeout');
      const item = { id: turn + '-answer', type: 'agentMessage', phase: 'final_answer', text: '好了' };
      onEvent('item/completed', { item });
      turns.push({ id: turn, thread, status: 'completed', items: [{ type: 'userMessage', clientId: clientUserMessageId, content: input }, item] });
    },
  } };
}

async function studio(t, options = {}) {
  const dir = await temp(t, () => close()), codex = fakeCodex();
  const config = { dir, model: 'gpt-test', mode: 'chatgpt', origins: [origin],
    deepseek: { model: 'deepseek-test', efforts: ['max'] }, ...options };
  let server;
  const listen = async () => {
    server = createXiaolanServer(config, new HomeAgent(config, codex.client));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  };
  const close = async () => { const ended = once(server, 'close'); server.shutdown(); await ended; };
  await listen();
  function student() {
    let cookie = '';
    const post = async (route, body = {}) => {
      const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/xiaolan/' + route, {
        method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin, cookie } });
      cookie ||= res.headers.get('set-cookie')?.split(';')[0] || '';
      return res;
    };
    const open = async (more = {}) => (await post('sessions', more)).json();
    const say = async (sessionId, text, more = {}) => {
      const res = await post('turns', { sessionId, requestId: id(), text, ...more });
      assert.equal(res.status, 200);
      return JSON.parse((await res.text()).split('event: done\ndata: ')[1]);
    };
    return { post, open, say,
      restore: (sessionId, file) => post('restore', { sessionId, name: file.name }),
      read: async file => Buffer.from(await (await fetch('http://127.0.0.1:' + server.address().port + file.url + '?download', { headers: { origin, cookie } })).arrayBuffer()) };
  }
  return { ...codex, config, dir, student, outputs: (sessionId, ...names) => path.join(options.workspace || path.join(dir, 'work', sessionId), 'outputs', ...names),
    restart: async () => { await close(); await listen(); } };
}
const works = chat => chat.messages.flatMap(message => message.media).filter(file => file.kind === 'file');
const refused = async (res, status, words) => {
  const { error } = await res.json();
  assert.deepEqual([res.status, words.test(error)], [status, true], error);
  assert.doesNotMatch(error, /[a-z]{3}|[/\\]/i, '学生看得到的话里没有英文和路径');
};

test('换回旧版：内容一字不差，多出一版，以前的都还在，重开也在，不找模型', async t => {
  const app = await studio(t), a = app.student();
  const { sessionId } = await a.open();
  await a.say(sessionId, '写 第一版');
  const before = await a.say(sessionId, '写 第二版');
  const [first, second] = works(before);
  const other = (await a.open({ new: true })).sessionId;
  await a.say(other, '你好');

  const res = await a.restore(sessionId, first);
  assert.equal(res.status, 200);
  const added = await res.json();
  assert.equal(added.length, 1);
  const [third] = added;
  assert.deepEqual([third.from, third.title, third.relativePath, third.kind, third.draft], [first.name, '首页.html', 'outputs/首页.html', 'file', undefined]);
  assert.ok(Math.abs(third.at - Date.now()) < 5000, '版本菜单上写得出时间');
  const wanted = Buffer.from(page('第一版'));
  for (const bytes of [await a.read(third), await a.read(first), await readFile(app.outputs(sessionId, '首页.html'))]) assert.deepEqual(bytes, wanted);
  assert.deepEqual(await a.read(second), Buffer.from(page('第二版')));
  assert.deepEqual(await readdir(app.outputs(sessionId)), ['首页.html'], '不留下写到一半的东西');

  const { history } = await a.open({ sessionId: other });
  assert.deepEqual(history.map(row => [row.id, row.unread]), [[sessionId, ''], [other, '']], '只排到前面去，不亮未读');

  assert.deepEqual(await (await a.restore(sessionId, first)).json(), added, '连点两下只算一次');
  for (const again of [false, true]) {
    if (again) await app.restart();
    const chat = await a.open({ sessionId });
    assert.deepEqual(works(chat), [first, second, third]);
    assert.deepEqual(chat.messages.map(m => [m.role, m.text, m.status]), before.messages.map(m => [m.role, m.text, m.status]), '不算一轮回复');
    assert.equal(chat.title, before.title);
  }
  assert.equal(app.inputs.length, 3);

  assert.deepEqual(works(await a.say(sessionId, '读')), [first, second, third], '下一轮没动它，就不再交一次');
  const fourth = works(await a.say(sessionId, '写 第四版')).at(-1);
  const [back] = await (await a.restore(sessionId, second)).json();
  assert.deepEqual([works(await a.open({ sessionId })).map(file => file.from), back.from], [[undefined, undefined, first.name, undefined, second.name], second.name]);
  assert.deepEqual([await a.read(back), await a.read(fourth)], [page('第二版'), page('第四版')].map(text => Buffer.from(text)));
});

test('交付以后被改过的文件，先留一份再换', async t => {
  const app = await studio(t), a = app.student();
  const { sessionId } = await a.open();
  await a.say(sessionId, '写 第一版');
  const [first] = works(await a.say(sessionId, '写 第二版')), target = app.outputs(sessionId, '首页.html');
  await writeFile(target, '学生自己改的');
  const [mine, back] = await (await a.restore(sessionId, first)).json();
  assert.deepEqual([mine.from, back.from, (await a.read(mine)).toString()], [undefined, first.name, '学生自己改的']);
  await writeFile(target, '又改了');
  const more = await (await a.restore(sessionId, first)).json();
  assert.deepEqual([more.length, await readFile(target, 'utf8')], [2, page('第一版')], '上次换回来以后又动过，要再换一次，不能当成已经换好了');
  await rm(app.outputs(sessionId), { recursive: true });
  const [again] = await (await a.restore(sessionId, first)).json();
  assert.deepEqual([again.from, await readFile(target, 'utf8')], [first.name, page('第一版')], '文件夹被删掉了也换得回来');
  await a.say(sessionId, '写 第三版');
  await writeFile(target, page('第一版'));
  assert.equal((await (await a.restore(sessionId, first)).json()).length, 1, '自己把旧版拷回去过，不用再多存一份');
});

test('不该换的都不换，文件和版本原样不动', async t => {
  const app = await studio(t), a = app.student(), b = app.student();
  await b.open();
  const { sessionId } = await a.open();
  const upload = { filename: '首页.html', dataUrl: 'data:text/html;base64,' + Buffer.from('上传的').toString('base64') };
  await a.say(sessionId, '写 第一版', { attachments: [upload] });
  await a.say(sessionId, '写 半成品，然后失败');
  const before = await a.say(sessionId, '写 第三版');
  const [first, draft, latest] = works(before), attached = before.messages[0].media[0];
  assert.equal(draft.draft, true);
  const same = async () => {
    assert.equal(await readFile(app.outputs(sessionId, '首页.html'), 'utf8'), page('第三版'));
    assert.deepEqual(works(await a.open({ sessionId })), works(before));
    assert.deepEqual(await readdir(app.outputs(sessionId)), ['首页.html']);
  };
  await refused(await b.restore(sessionId, first), 404, /找不到/);
  await refused(await a.restore((await a.open({ new: true })).sessionId, first), 404, /找不到/);
  await refused(await a.restore(sessionId, latest), 409, /最新/);
  for (const file of [draft, attached]) await refused(await a.restore(sessionId, file), 400, /不能/);
  for (const name of ['../chats.db', id() + '.file', undefined]) await refused(await a.restore(sessionId, { name }), 404, /找不到/);
  await same();

  const job = { sessionId, text: '等', requestId: id() }, running = await a.post('turns', job);
  await app.waiting;
  await refused(await a.restore(sessionId, first), 409, /正忙/);
  app.resume();
  await running.text();
  await a.post('organize', { sessionId, change: { archived: true } });
  await refused(await a.restore(sessionId, first), 409, /先恢复/);
  await a.post('organize', { sessionId, change: { archived: false } });
  await same();
  await rm(path.join(app.dir, 'media', sessionId, first.name));
  await refused(await a.restore(sessionId, first), 404, /不在了/);
  await same();
});

test('同时来的两下只多一版，换的时候不收新消息', async t => {
  const app = await studio(t), a = app.student();
  const { sessionId } = await a.open();
  await a.say(sessionId, '写 第一版');
  const [first] = works(await a.say(sessionId, '写 第二版'));
  const [one, two, turn] = await Promise.all([a.restore(sessionId, first), a.restore(sessionId, first),
    a.post('turns', { sessionId, requestId: id(), text: '读' })]);
  await turn.text();
  for (const res of [one, two, turn]) assert.ok([200, 409].includes(res.status), String(res.status));
  // 哪个先到都行，先到的那个做完之前别的进不来
  assert.equal(works(await a.open({ sessionId })).length, 2 + Number(one.ok || two.ok));
});

test('共用的文件夹：别人在用就等，只碰 outputs，不碰学生原来的文件', async t => {
  const workspace = await temp(t), app = await studio(t, { workspace, sharedWorkspace: true }), a = app.student();
  const { sessionId } = await a.open();
  await a.say(sessionId, '写 第一版');
  const [first] = works(await a.say(sessionId, '写 第二版'));
  const running = await a.post('turns', { sessionId: (await a.open({ new: true })).sessionId, text: '等', requestId: id() });
  await app.waiting;
  await refused(await a.restore(sessionId, first), 429, /文件夹/);
  app.resume();
  await running.text();
  assert.equal((await a.restore(sessionId, first)).status, 200);
  await writeFile(path.join(workspace, '首页.html'), '学生的');
  await tamper(app, sessionId, '首页.html');
  await refused(await a.restore(sessionId, first), 409, /换回去/);
  assert.equal(await readFile(path.join(workspace, '首页.html'), 'utf8'), '学生的');
});

test('同一个名字换了写法，还是写回原来那个文件', { skip: !['win32', 'darwin'].includes(process.platform) && '只有这两个系统不分大小写' }, async t => {
  const app = await studio(t), a = app.student();
  const { sessionId } = await a.open();
  // 重音和字母分开写的名字，macOS 上很常见
  const name = 'Lǜ星图.html'.normalize('NFD');
  await a.say(sessionId, '写到 ' + name + ' 第一版');
  const [first] = works(await a.say(sessionId, '写到 ' + name + ' 第二版'));
  assert.equal(first.relativePath, 'outputs/' + name);
  await rename(app.outputs(sessionId, name), app.outputs(sessionId, name.toLowerCase()));
  assert.equal((await (await a.restore(sessionId, first)).json()).length, 1, '还是第二版那个文件，没被改过');
  const names = await readdir(app.outputs(sessionId));
  assert.deepEqual([names.length, await readFile(app.outputs(sessionId, names[0]), 'utf8')], [1, page('第一版')]);
});

/** 直接改数据库里记的位置。网关自己写不出这样的记录 */
async function tamper(app, sessionId, relativePath) {
  const db = new DatabaseSync(path.join(app.dir, 'chats.db'));
  const row = db.prepare('SELECT messages FROM chats WHERE id=?').get(sessionId), messages = JSON.parse(row.messages);
  for (const file of messages.flatMap(m => m.media)) if ('relativePath' in file) file.relativePath = relativePath;
  db.prepare('UPDATE chats SET messages=? WHERE id=?').run(JSON.stringify(messages), sessionId);
  db.close();
}

test('位置写到外面、换成链接的，一个也写不出去', async t => {
  const app = await studio(t), a = app.student(), outside = await temp(t);
  const { sessionId } = await a.open();
  await a.say(sessionId, '写 第一版');
  const [first] = works(await a.say(sessionId, '写 第二版')), target = app.outputs(sessionId, '首页.html');
  const work = path.join(app.dir, 'work', sessionId), listed = await readdir(work, { recursive: true });
  for (const place of ['../首页.html', 'outputs/../../首页.html', 'outputs\\..\\..\\首页.html', path.join(outside, '首页.html'), '/首页.html', '//server/首页.html',
    'inputs/首页.html', 'outputs/里面/首页.html', 'outputs/.首页.html', 'outputs/首页.exe', 'outputs/', '']) {
    await tamper(app, sessionId, place);
    await refused(await a.restore(sessionId, first), place ? 409 : 400, /换回/);
  }
  await tamper(app, sessionId, 'outputs/首页.html');
  assert.deepEqual([await readdir(outside), await readdir(work, { recursive: true }), await readFile(target, 'utf8')], [[], listed, page('第二版')]);

  const secret = path.join(outside, '别人的.html');
  await writeFile(secret, '别人的');
  for (const connect of [link, symlink]) {
    await rm(target);
    // Windows 上建文件链接要有权限
    try { await connect(secret, target); } catch (error) { if (error.code === 'EPERM') continue; throw error; }
    await refused(await a.restore(sessionId, first), 409, /换回去/);
    assert.equal(await readFile(secret, 'utf8'), '别人的');
  }
  await rm(app.outputs(sessionId), { recursive: true });
  await symlink(outside, app.outputs(sessionId), process.platform === 'win32' ? 'junction' : 'dir');
  await refused(await a.restore(sessionId, first), 409, /换回去/);
  assert.deepEqual(await readdir(outside), ['别人的.html']);
  assert.equal(works(await a.open({ sessionId })).length, 2);
});

/** 不经过网关，直接对着数据库和文件夹：交付过「一」「二」两版，文件夹里是「二」 */
async function bench(t) {
  const dir = await temp(t, () => chats.close()), chats = new Chats(dir), cwd = path.join(dir, 'work'), target = path.join(cwd, 'outputs', '首页.html');
  const chat = chats.create('我');
  const version = body => chats.save(chat.id, Buffer.from(body), 'file', '首页.html', { relativePath: 'outputs/首页.html' });
  const media = JSON.parse(JSON.stringify([await version('一'), await version('二')]));
  chat.messages = [{ id: 'q', role: 'user', text: '写', media: [] }, { id: 'a', role: 'assistant', text: '好', status: 'completed', media }];
  chats.put(chat);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, '二');
  /** 文件还是这份，版本一个没多，也没有落下多余的东西 */
  const same = async (body = '二') => {
    assert.deepEqual([await readFile(target, 'utf8'), await readdir(path.dirname(target)), (await readdir(path.join(dir, 'media', chat.id))).sort()],
      [body, ['首页.html'], media.map(file => file.name).sort()]);
    assert.deepEqual(works(chats.get('我', chat.id)), media);
  };
  return { chats, chat, cwd, target, media, same, restore: () => restoreVersion(chats, chat, cwd, media[0].name) };
}

test('写到一半失败，文件还是原来那份，也不多出一版', async t => {
  const { chats, chat, cwd, target, media, same } = await bench(t);
  const { put, save } = chats;
  chats.save = async () => { throw Error('ENOSPC'); };
  await assert.rejects(restoreVersion(chats, chat, cwd, media[0].name), /ENOSPC/);
  await same();
  chats.save = save;
  chats.put = () => { throw Error('SQLITE_FULL'); };
  await assert.rejects(restoreVersion(chats, chat, cwd, media[0].name), /SQLITE_FULL/);
  await same();
  chats.put = function (item) {
    put.call(this, item);
    // 记好了，可写好的文件在换上去之前没了
    const dir = path.dirname(target);
    for (const file of readdirSync(dir)) if (file.startsWith('.')) rmSync(path.join(dir, file));
  };
  await assert.rejects(restoreVersion(chats, chat, cwd, media[0].name), { code: 'ENOENT' });
  chats.put = put;
  assert.deepEqual(works(chats.get('我', chat.id)), media, '文件没换成，数据库里也不能记');
  await same();
  assert.equal((await restoreVersion(chats, chat, cwd, media[0].name))[0].from, media[0].name);
  assert.equal(await readFile(target, 'utf8'), '一');
});

test('文件换上去了却记不进数据库，就换回来，学生自己改过的那份还在', async t => {
  const { chats, target, same, restore } = await bench(t), { db } = chats;
  const full = async () => {
    chats.db = { prepare: sql => db.prepare(sql), exec(sql) { if (sql === 'COMMIT') throw Error('SQLITE_FULL'); db.exec(sql); } };
    await assert.rejects(restore(), /SQLITE_FULL/);
    chats.db = db;
  };
  await writeFile(target, '学生自己改的');
  await full();
  await same('学生自己改的');
  await rm(target);
  await full();
  assert.deepEqual(await readdir(path.dirname(target)), [], '原来没有这个文件，就还是没有');
  await writeFile(target, '学生自己改的');
  assert.equal((await restore()).length, 2, '再点一次，先留一份再换');
  assert.deepEqual([await readFile(target, 'utf8'), await readdir(path.dirname(target))], ['一', ['首页.html']]);
});

test('换的那一刻别的程序又存了一次，不盖掉它，请学生再点一次', async t => {
  const { chats, target, same, restore } = await bench(t), { save } = chats;
  chats.save = async function (...rest) { const item = await save.apply(this, rest); await writeFile(target, '刚刚又存的'); return item; };
  await assert.rejects(restore(), { status: 409, message: /又被改过/ });
  chats.save = save;
  await same('刚刚又存的');
  assert.equal((await restore()).length, 2);
});

test('文件正被别的程序打开着，说得清楚，关掉就能换', { skip: process.platform !== 'win32' && '只有 Windows 会占住文件' }, async t => {
  const app = await studio(t), a = app.student();
  const { sessionId } = await a.open();
  await a.say(sessionId, '写 第一版');
  const [first] = works(await a.say(sessionId, '写 第二版')), target = app.outputs(sessionId, '首页.html');
  const program = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "$file = [IO.File]::Open($env:STARRY_FILE, 'Open', 'Read', 'Read'); 'ready'; [Console]::In.ReadLine(); $file.Close()"],
    { env: { ...process.env, STARRY_FILE: target }, stdio: 'pipe', windowsHide: true });
  const closed = once(program, 'close');
  await once(program.stdout, 'data');
  const trying = a.restore(sessionId, first);
  await delay(300);
  await refused(await a.restore(sessionId, first), 409, /正忙/);
  await refused(await a.post('turns', { sessionId, requestId: id(), text: '读' }), 409, /./);
  await refused(await trying, 409, /打开着/);
  assert.equal(await readFile(target, 'utf8'), page('第二版'));
  assert.deepEqual([await readdir(app.outputs(sessionId)), works(await a.open({ sessionId })).length], [['首页.html'], 2]);
  program.stdin.end('\n');
  await closed;
  assert.equal((await a.restore(sessionId, first)).status, 200);
});

const noted = input => input.filter(part => part.type === 'text' && /换回了以前的版本/.test(part.text)).map(part => JSON.parse(part.text.slice(part.text.indexOf('['))));

test('换回以后的下一轮告诉模型先重读，只说一次，没说成下次再说，两家模型都有', async t => {
  for (const provider of ['openai', 'deepseek']) {
    const app = await studio(t), a = app.student();
    const { sessionId } = await a.open();
    const { profile } = await a.open({ sessionId, profile: { provider, model: provider === 'openai' ? 'gpt-test' : 'deepseek-test', effort: 'max' } });
    await a.say(sessionId, '写 第一版');
    const [first, second] = works(await a.say(sessionId, '写 第二版'));
    const told = async text => { const chat = await a.say(sessionId, text); return [chat, noted(app.inputs.at(-1))]; };

    await a.restore(sessionId, first);
    assert.equal((await a.post('turns', { sessionId, requestId: id(), text: '' })).status, 400);
    const [chat, note] = await told('帽子改成金色');
    assert.deepEqual(note, [['outputs/首页.html']], provider + '：没发出去的不算说过');
    const input = app.inputs.at(-1);
    assert.equal(input.findIndex(part => part.text === '帽子改成金色'), 0, '学生的话排在最前面，不然原文对不上');
    const saved = new Chats(app.dir);
    assert.equal(saved.db.prepare('SELECT messages FROM chats WHERE id=?').get(sessionId).messages.includes('帽子改成金色'), false, '和 Codex 里的原话对得上');
    saved.close();
    await app.restart();
    assert.equal((await a.open({ sessionId })).messages.at(-2).text, chat.messages.at(-2).text, '说明不会混进学生的话里');
    assert.deepEqual((await told('读'))[1], [], '说过一次就够了');

    await a.restore(sessionId, second);
    await a.restore(sessionId, first);
    assert.deepEqual((await told('读，然后失败'))[1], [['outputs/首页.html']], '换了两次也只说一遍');
    assert.deepEqual((await told('读'))[1], [['outputs/首页.html']], '上一轮断掉了，再说一次');
    assert.deepEqual((await told('读'))[1], []);

    await a.restore(sessionId, second);
    await told('写 第五版，然后失败');
    assert.deepEqual((await told('读'))[1], [], '模型又写过，最新的已经不是换回来的那一版');
    assert.deepEqual([profile.provider, ...new Set(app.threads)], [provider, 'thread-' + provider]);
  }
});

test('换了一家模型接着聊，也知道文件换回去过', () => {
  const file = (name, from) => ({ kind: 'file', name, relativePath: 'outputs/首页.html', from });
  const turn = (n, media = [], status = 'completed') => [{ id: 'q' + n, role: 'user', media: [] }, { id: 'a' + n, role: 'assistant', status, media }];
  const messages = [...turn(1, [file('一'), file('二'), file('三', '一')]), ...turn(2), { id: 'q3', role: 'user', media: [] }];
  assert.deepEqual(broughtBack(messages, 4), [], '第二轮就是它答的，已经说过');
  assert.deepEqual(broughtBack(messages, 2), ['outputs/首页.html'], '第二轮是另一家答的，它只看过第一轮');
  assert.deepEqual(broughtBack(messages), ['outputs/首页.html'], '头一回来的也要知道');
  assert.deepEqual(broughtBack([...turn(1, [file('一'), file('三', '一')]), ...turn(2, [file('四')]), messages.at(-1)], 2), [], '后来又有了新的一版');
});
