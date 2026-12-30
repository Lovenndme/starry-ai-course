import test from 'node:test';
import assert from 'node:assert/strict';
import { access, lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { createXiaolanServer, configuration } from '../scripts/xiaolan-codex-server.mjs';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { id, Chats, normalizeUpload } from '../scripts/xiaolan/storage.mjs';
import { approvalTimeoutMs, decide, waitForDecision } from '../scripts/xiaolan/approvals.mjs';
import { turnProgress } from '../scripts/xiaolan/turn-progress.mjs';
import { finishEmptyDirectory } from '../scripts/xiaolan/workspace.mjs';

const origin = 'http://127.0.0.1:5173';
const canvas = createCanvas(8, 5);
canvas.getContext('2d').fillRect(0, 0, 8, 5);
const png = await canvas.encode('png');
const dataUrl = 'data:image/png;base64,' + png.toString('base64');
const auth = cookie => ({ 'content-type': 'application/json', origin, cookie });
const parse = s => s.split('\n\n').filter(x => x.startsWith('event:')).map(x => {
  const [name, data] = x.split('\n');
  return { event: name.slice(7), data: JSON.parse(data.slice(6)) };
});

async function fixture(t, options = {}, nativeClient) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-home-'));
  const cfg = { dir, model: 'gpt-test', mode: 'chatgpt', origins: [origin], ...options };
  let base, server, calls = 0;
  const first = Promise.withResolvers(), gate = Promise.withResolvers();
  const additions = [];
  const agent = nativeClient ? new HomeAgent(cfg, nativeClient) : {
    client: { ready: async () => {} },
    close() {}, release() {},
    async steer(sessionId, messageId, text) { additions.push({ sessionId, messageId, text }); },
    async run({ messages, emit, signal, save, load, permission, onApproval, cwd, profile, plan }) {
      calls++;
      const m = messages.at(-1);
      if (m.text === 'progress-only') {
        const timeline = turnProgress({ emit, config: cfg, cwd, provider: 'deepseek', media: [] });
        emit('runtime', { model: 'deepseek-test', effort: 'max' });
        timeline.message('item/completed', { item: {
          id: 'height', type: 'agentMessage', text: '【进度：计算缩略图高度】\n接着核对缩放后的高度。',
        } });
        assert.equal(timeline.continueIfNeeded(), true);
        timeline.message('item/completed', { item: {
          id: 'height', type: 'agentMessage', text: '【进度：复核像素】',
        } });
        assert.equal(timeline.continueIfNeeded(), false);
        timeline.finish();
        return;
      }
      if (m.text === 'captions') {
        emit('liveTitle', 'Designing SVG layout');
        emit('liveTitle', 'Positioning stars');
        first.resolve();
        await Promise.race([gate.promise, once(signal, 'abort')]);
        signal.throwIfAborted();
        emit('liveTitle', '');
        emit('delta', '完成。');
        return;
      }
      if (m.text === 'execution-steps') {
        const steps = [
          { step: '检查资料', status: 'completed' },
          { step: '核对数据', status: 'inProgress' },
          { step: '交付清单', status: 'pending' },
        ];
        emit('steps', steps);
        emit('steps', structuredClone(steps));
        first.resolve();
        await Promise.race([gate.promise, once(signal, 'abort')]);
        signal.throwIfAborted();
        emit('steps', steps.map(({ step }) => ({ step, status: 'completed' })));
        emit('delta', '已交付。');
        return;
      }
      if (m.text === 'timeline') {
        const command = { id: '2', kind: 'tool', label: '执行命令', command: 'Get-Content 星图.csv', running: true };
        emit('previewDelta', '读取');
        emit('progress', { id: '1', kind: 'update', text: '读取星图。' });
        emit('progress', command);
        emit('progress', { ...command, output: '7' });
        first.resolve();
        await Promise.race([gate.promise, once(signal, 'abort')]);
        signal.throwIfAborted();
        emit('progress', { ...command, running: false, output: '7,13', duration: 452, exitCode: 0 });
        emit('previewDelta', '合计 20');
        emit('delta', '合计 20');
        return;
      }
      if (plan) {
        emit('runtime', { ...profile, plan, sandbox: 'readOnly', reviewer: 'user' });
        emit('usage', { used: 420, window: 12000 });
        emit('steps', [{ step: '阅读附件', status: 'completed' }]);
        emit('proposalDelta', '旧版');
        emit('proposal', '确认后的计划');
        return;
      }
      if (m.text === 'read-files') {
        for (const f of m.media) {
          if (f.kind === 'attachment') emit('delta', await readFile(path.join(cwd, f.relativePath), 'utf8'));
          else emit('delta', (await load(f)).mime);
        }
        return;
      }
      if (m.text === 'approvals') {
        emit('runtime', { model: 'gpt-test', effort: 'max', sandbox: 'workspaceWrite', reviewer: permission });
        emit('progress', '正在准备文件');
        const votes = ['A','B'].map(command => onApproval({ kind: 'item/commandExecution/requestApproval', params: { command } }));
        first.resolve();
        emit('delta', (await Promise.all(votes)).join(','));
        return;
      }
      if (m.text === 'questions' || m.text === 'timed-question') {
        const vote = onApproval({ kind: 'item/tool/requestUserInput', params: {
          autoResolutionMs: m.text === 'timed-question' ? 45000 : null, questions: [{ id: 'q', question: '选什么颜色？',
          options: [{ label: '湖蓝 (Recommended)', description: '像夏天的海' }, { label: '草绿', description: '' }] }] } });
        first.resolve();
        emit('delta', JSON.stringify(await vote));
        return;
      }
      if (m.text === 'document') {
        const source = await readFile(path.join(cwd, m.media[0].relativePath), 'utf8');
        await writeFile(path.join(cwd, 'outputs', '成品 1.html'), '<!doctype html><title>成品</title>' + source);
        await writeFile(path.join(cwd, 'HANDOFF.MD'), '工作笔记');
        emit('delta','已写入');
        return;
      }
      if (m.text === 'v1' || m.text === 'v2') {
        const sub = path.join(cwd, 'src', 'layout');
        await mkdir(sub, { recursive: true });
        await writeFile(path.join(cwd, 'outputs', 'index.html'), m.text);
        await writeFile(path.join(sub, 'theme.css'), m.text);
        await writeFile(path.join(sub, 'empty.js'), m.text === 'v1' ? 'filled' : '');
        await writeFile(path.join(sub, '.private.json'), 'unrelated');
        if (m.text === 'v1') await writeFile(path.join(cwd, 'notes.md'), 'old');
        else {
          await rm(path.join(cwd, 'notes.md'));
          await writeFile(path.join(cwd, 'outputs', 'later.txt'), 'later');
        }
        emit('delta', '好了');
        return;
      }
      if (m.text.startsWith('<title>')) {
        await writeFile(path.join(cwd, 'outputs', 'index.html'), m.text);
        emit('delta', '做好了');
        return;
      }
      if (m.text === 'read-back') {
        emit('delta', await readFile(path.join(cwd, 'outputs', '成品 1.html'), 'utf8').catch(() => '无文件'));
        return;
      }
      if (m.text === 'credits') {
        await writeFile(path.join(cwd, 'outputs', '中断.html'), '<svg>');
        throw Error('Your workspace is out of credits. Add credits to continue.');
      }
      if (m.text === 'ready-before-interruption') {
        await writeFile(path.join(cwd, 'outputs', '成品 1.html'), '<p>完成</p>');
        await writeFile(path.join(cwd, 'outputs', '草稿.txt'), '还没有完成');
        throw Error('timeout');
      }
      if (m.text === 'deliver-existing') {
        emit('delta','[打开作品](outputs/成品%201.html) [资料](https://example.com/outputs/草稿.txt)');
        return;
      }
      if (m.text === 'finish') {
        const partial = path.join(cwd, 'outputs', '中断.html');
        await writeFile(partial, await readFile(partial,'utf8') + '</svg>');
        emit('delta', '已继续');
        return;
      }
      if (m.text === 'fail') throw Error('hidden-secret-key-XYZ');
      if (m.text === 'image') {
        const uploaded = await load(m.media[0]);
        assert.equal(uploaded.mime, 'image/webp');
        await save(png, 'image', '测试图');
      }
      if (m.text === 'reuse') {
        const original = await load(m.media[0]);
        assert.equal(original.mime, 'image/png');
        assert.deepEqual(original.bytes, png);
      }
      emit('status', '已连接');
      emit('delta', '流式');
      if (m.text === 'wait') {
        emit('canSteer', true);
        first.resolve();
        await Promise.race([gate.promise, once(signal, 'abort')]);
        signal.throwIfAborted();
      }
      emit('delta', '回答🌟');
    },
  };
  async function listen() {
    server = createXiaolanServer(cfg, agent);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }
  async function close() {
    const ended = once(server, 'close');
    server.shutdown();
    await ended;
  }
  await listen();
  t.after(async () => { await close(); await rm(dir, { recursive: true, force: true }); });
  function client(extra = {}) {
    let cookie = '';
    async function request(route, body = {}, headers = {}) {
      const response = await fetch(base + '/api/xiaolan/' + route, {
        method: 'POST', headers: { ...auth(cookie), ...extra, ...headers }, body: JSON.stringify(body),
      });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      return response;
    }
    return {
      request,
      async open(data) { const res = await request('sessions', data); assert.equal(res.status, 200); return res.json(); },
      async turn(data) { const res = await request('turns', data); assert.equal(res.status, 200); return parse(await res.text()); },
      get(url, headers = {}) { return fetch(base + url, { headers: { origin, cookie, ...extra, ...headers } }); },
    };
  }
  return { client, dir, additions, first: first.promise, resume: gate.resolve, calls: () => calls, restart: async () => { await close(); await listen(); } };
}

test('按用户消息或答复分叉，恢复当时版本、附件和私有依赖，不串号、不沿用较晚的工作区', async t => {
  const app = await fixture(t);
  const one = app.client(), stranger = app.client();
  const { sessionId } = await one.open({ permission: 'ask' });
  const turn = async (text, attachments) =>
    (await one.turn({ sessionId, requestId: id(), text, attachments })).at(-1).data;
  const first = await turn('v1', [{ filename: 'note.txt', dataUrl: 'data:text/plain;base64,QUJD' }]);
  const version = first.messages[1].media.find(f => f.title === 'index.html');
  const second = await turn('v2', [{ mediaName: version.name }]);
  const at = (session, key) => path.join(app.dir, 'work', session, key);
  const read = (session, key) => readFile(at(session, key), 'utf8');
  const absent = (session, key) => assert.rejects(read(session, key), { code: 'ENOENT' });
  const cut = { sessionId, messageId: first.messages[0].id };
  assert.equal((await stranger.request('fork', cut)).status, 404);
  assert.equal((await one.request('fork', { sessionId, messageId: id() })).status, 404);
  const earlier = await (await one.request('fork', { ...cut, permission: 'full', cwd: app.dir })).json();
  const copy = await one.open(earlier);
  assert.equal(copy.permission, 'ask');
  assert.equal(copy.branch.sessionId, sessionId);
  assert.equal(copy.branch.messageId, first.messages[1].id);
  assert.equal(copy.history.find(r => r.id === sessionId).hasBranches, true);
  assert.equal(copy.messages.length, 2);
  assert.doesNotMatch(JSON.stringify(copy.messages), /workDelta|workSaved|later.txt|theme.css/);
  const child = earlier.sessionId;
  assert.notEqual(child, sessionId);
  const upload = copy.messages[0].media[0];
  assert.equal(await read(child, upload.relativePath), 'ABC');
  assert.equal(await read(child, 'outputs/index.html'), 'v1');
  assert.equal(await read(child, 'notes.md'), 'old');
  assert.equal(await read(child, 'src/layout/theme.css'), 'v1');
  await absent(child, 'outputs/later.txt');
  await absent(child, 'src/layout/.private.json');
  const ownFile = copy.messages[1].media.find(f => f.title === 'index.html');
  assert.notEqual(ownFile.name, version.name);
  assert.equal((await stranger.get(ownFile.url)).status, 404);
  assert.equal((await one.get(ownFile.url.replace(child, sessionId))).status, 404);
  assert.equal(await (await one.get(ownFile.url)).text(), 'v1');
  const db = new DatabaseSync(path.join(app.dir, 'chats.db'), { readOnly: true });
  const raw = JSON.parse(db.prepare('SELECT messages FROM chats WHERE id=?').get(child).messages);
  db.close();
  const css = raw[1].workDelta.find(([key]) => key.endsWith('theme.css'))[1];
  assert.equal((await one.get('/api/xiaolan/media/' + child + '/' + css)).status, 404);
  await writeFile(at(child, 'src/layout/theme.css'), 'changed in child');
  assert.equal(await read(sessionId, 'src/layout/theme.css'), 'v2');
  const restored = await one.request('restore', { sessionId, name: version.name });
  assert.equal(restored.status, 200);
  const latest = await (await one.request('fork', { sessionId, messageId: second.messages[3].id })).json();
  assert.equal(await read(latest.sessionId, 'outputs/index.html'), 'v1');
  assert.equal(await read(latest.sessionId, 'src/layout/empty.js'), '');
  assert.equal(await read(latest.sessionId, 'src/layout/theme.css'), 'v2');
  assert.equal(await read(latest.sessionId, 'outputs/later.txt'), 'later');
  await absent(latest.sessionId, 'notes.md');
  const all = (await one.open(latest)).messages;
  const v1 = all[1].media.find(f => f.title === 'index.html');
  assert.equal(all[2].media[0].name, v1.name);
  assert.equal(all[3].media.at(-1).from, v1.name);
  assert.equal(await read(latest.sessionId, all[2].media[0].relativePath), 'v1');
  assert.equal((await one.request('remove', { sessionId })).status, 200);
  await app.restart();
  assert.deepEqual((await one.open(earlier)).messages, copy.messages);
  assert.equal(await (await one.get(ownFile.url)).text(), 'v1');
  assert.equal((await one.request('remove', earlier)).status, 200);
  await absent(child, 'outputs/index.html');
  assert.equal(await read(latest.sessionId, 'outputs/index.html'), 'v1');
  assert.equal(app.calls(), 2);
});

test('原对话进行中只能分叉已结束的轮次，不复制队列，不打断原任务', async t => {
  const app = await fixture(t);
  const user = app.client();
  const { sessionId } = await user.open();
  const first = id(), second = id();
  await user.turn({ sessionId, requestId: first, text: 'hello' });
  const pending = user.turn({ sessionId, requestId: second, text: 'wait' });
  await app.first;
  try {
    const queued = { sessionId, requestId: second, id: id(), text: '原对话独有的排队消息' };
    assert.equal((await user.request('queue', queued)).status, 200);
    assert.equal((await user.request('fork', { sessionId, messageId: second })).status, 409);
    const answer = await user.request('fork', { sessionId, messageId: first });
    assert.equal(answer.status, 200);
    const copy = await user.open(await answer.json());
    assert.equal(copy.messages.length, 2);
    assert.deepEqual(copy.queue, []);
    assert.equal(copy.requestId, undefined);
    const original = await user.open({ sessionId });
    assert.equal(original.requestId, second);
    assert.equal(original.queue[0].id, queued.id);
    assert.equal((await user.request('queue', { sessionId, id: queued.id })).status, 200);
  } finally { app.resume(); }
  assert.equal((await pending).at(-1).data.messages.at(-1).status, 'completed');
  assert.equal(app.calls(), 2);
});

test('分叉发现版本丢失时不复制现有工作区，不留下空分支或损坏父会话', async t => {
  const app = await fixture(t), user = app.client();
  const { sessionId } = await user.open();
  const { messages } = (await user.turn({ sessionId, requestId: id(), text: 'v1' })).at(-1).data;
  const file = messages[1].media[0];
  await rm(path.join(app.dir, 'media', sessionId, file.name));
  assert.equal((await user.request('fork', { sessionId, messageId: messages[1].id })).status, 409);
  for (const part of ['media', 'work']) assert.deepEqual(await readdir(path.join(app.dir, part)), [sessionId]);
  assert.equal((await user.open({ sessionId })).history.length, 1);
});

test('项目模式缺密钥、非 GPT 模型、生产使用个人登录均拒绝启动', () => {
  assert.throws(() => configuration({}), /XIAOLAN_API_KEY/);
  assert.throws(() => configuration({ NODE_ENV: 'production' }, true), /禁止/);
  assert.throws(() => configuration({ XIAOLAN_API_KEY: 'fake', XIAOLAN_CODEX_MODEL: 'other' }), /GPT/);
  assert.throws(() => configuration({ XIAOLAN_API_KEY: 'fake', NODE_ENV: 'production' }), /HTTPS/);
});

test('网站使用原生工具时，运行实例只能接受代理指定的一个用户', async t => {
  const secret = 's'.repeat(40);
  const env = { XIAOLAN_API_KEY:'fake', XIAOLAN_ORIGIN:'https://example.org', XIAOLAN_PROXY_SECRET:secret, NODE_ENV:'production' };
  assert.throws(() => configuration(env), /XIAOLAN_WORKER_USER/);
  const { workerUser } = configuration({...env, XIAOLAN_WORKER_USER:'one'});
  const app = await fixture(t, { secret, workerUser, mode:'api' });
  const connected = user => app.client({'x-starry-secret': secret, 'x-starry-user':user});
  assert.equal((await connected('other').request('sessions')).status,403);
  assert.equal((await connected('one').request('sessions')).status,200);
});

test('只允许明确来源，拒绝普通表单和无效输入，不创建模型请求', async t => {
  const app = await fixture(t);
  const a = app.client();
  const bad = await a.request('sessions', {}, { origin: 'https://invalid.example' });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  assert.equal((await a.request('sessions', {}, { 'content-type': 'text/plain' })).status, 415);
  const { sessionId } = await a.open();
  for (const input of [{}, { text: ' '.repeat(4) }, { text: {} }, { attachments: [{}] },
    { attachments: [{ dataUrl: 'data:image/png;base64,ZmFrZQ==' }] }, { attachments: { dataUrl } }]) {
    assert.equal((await a.request('turns', { sessionId, requestId: id(), ...input })).status, 400);
  }
  assert.equal(app.calls(), 0);
  assert.equal((await a.open({sessionId})).messages.length, 0);
});

test('同一轮可读取七张图片，长消息、补充和排队都能超过原来的字符数和 32 KB', async t => {
  const app = await fixture(t), client = app.client();
  const { sessionId } = await client.open();
  const attachments = Array.from({ length: 7 }, (_, i) => ({ dataUrl, imageName: i + '.png' }));
  const send = text => ({ sessionId, requestId: id(), text });
  const images = (await client.turn({ ...send('read-files'), attachments })).at(-1).data;
  assert.equal(images.messages[1].text, 'image/webp'.repeat(7));
  assert.deepEqual(images.messages[0].media.map(f => f.title), attachments.map(f => f.imageName));

  const long = '试'.repeat(12000) + '🌟';
  await client.turn(send(long));
  const job = send('wait');
  const stream = await client.request('turns', job);
  await app.first;
  for (const route of ['steer','queue']) {
    assert.equal((await client.request(route, { ...job, id: id(), text: ' ' })).status, 400);
    const message = { ...job, id: id(), text: route + long };
    for (let i = 0; i < 2; i++) assert.equal((await client.request(route, message)).status, 200);
  }
  app.resume();
  const final = parse(await stream.text()).at(-1).data;
  assert.deepEqual(final.messages.filter(m => m.role === 'user').map(m => m.text), ['read-files', long, 'wait', 'queue' + long]);
  assert.deepEqual(app.additions.map(a => a.text), ['steer' + long]);
  assert.equal(app.calls(), 4);
  await app.restart();
  assert.deepEqual((await client.open({ sessionId })).messages, final.messages);
});

test('连续发送超过 16 次后，排队跨过第 80 轮，重开后还能续聊', async t => {
  const app = await fixture(t), client = app.client();
  const { sessionId } = await client.open();
  for (let n = 1; n <= 74; ++n) await client.turn({ sessionId, requestId: id(), text: String(n) });
  const job = { sessionId, requestId: id(), text: 'wait' };
  const stream = await client.request('turns', job);
  await app.first;
  for (let n = 76; n <= 83; n++) {
    const r = await client.request('queue', { ...job, id: id(), text: String(n) });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).length, n - 75);
  }
  app.resume();
  const end = parse(await stream.text()).at(-1).data;
  assert.deepEqual(end.queue, []);
  assert.equal(end.messages.length, 166);
  await app.restart();
  const chat = (await client.turn({ sessionId, requestId: id(), text: '84' })).at(-1).data;
  assert.deepEqual(chat.messages.filter(m => m.role === 'user').map(m => m.text),
    Array.from({ length: 84 }, (_, i) => i === 74 ? 'wait' : String(i + 1)));
  assert.equal(app.calls(), 84);
});

test('同一身份的五个独立工作区可以同时执行，停一个不影响其余四个', async t => {
  const app = await fixture(t), client = app.client();
  const running = [];
  for (let i = 0; i < 5; i++) {
    const { sessionId } = await client.open({ new: true });
    const job = { sessionId, requestId: id(), text: 'wait' };
    const response = await client.request('turns', job);
    assert.equal(response.status, 200);
    running.push({ job, response });
  }
  assert.equal(new Set(running.map(({ job }) => job.sessionId)).size, 5);
  // SSE headers are committed before each workspace finishes preparing.
  for (let i = 0; i < 200 && app.calls() < 5; ++i) await delay(10);
  assert.equal(app.calls(), 5);
  assert.equal((await client.request('interrupt', running[0].job)).status, 200);
  app.resume();
  const statuses = await Promise.all(running.map(async ({ response }) => parse(await response.text()).at(-1).data.messages[1].status));
  assert.deepEqual(statuses, ['interrupted', ...Array(4).fill('completed')]);
  assert.equal(app.calls(), 5);
});

test('混合上传按顺序精确读取，坏批次零落盘，复用旧版本不能跨会话', async t => {
  const app = await fixture(t), a = app.client();
  const { sessionId } = await a.open();
  const document = (name, value) => ({ filename: name, dataUrl: 'data:text/plain;base64,' + Buffer.from(value).toString('base64') });
  const batch = [document('素材.txt','甲'), { dataUrl }, document('素材.txt','乙'), { dataUrl }];
  const job = attachments => ({ sessionId, text: 'read-files', requestId: id(), attachments });
  const invalid = [...batch, document('../out.txt','无效')];
  assert.equal((await a.request('turns',job(invalid))).status,400);
  assert.equal((await a.request('turns',job([document('大.txt','A'.repeat(8388608)),batch[0]]))).status,400);
  for (const root of ['media','work']) await assert.rejects(access(path.join(app.dir,root,sessionId)),{code:'ENOENT'});
  const result = (await a.turn(job(batch))).at(-1).data;
  assert.equal(result.messages[1].text,'甲image/webp乙image/webp');
  assert.equal((await (await a.request('history',{query:'素材.txt'})).json())[0].id,sessionId);
  assert.notEqual(result.messages[0].media[0].relativePath,result.messages[0].media[2].relativePath);
  const file = (await a.turn({ ...job([batch[0]]), text:'document' })).at(-1).data.messages.at(-1).media[0];
  const reuse = job([{mediaName:file.name}]);
  assert.equal((await a.turn(reuse)).at(-1).data.messages.at(-1).text,'<!doctype html><title>成品</title>甲');
  assert.equal((await a.request('turns',{...reuse,sessionId:(await a.open({new:true})).sessionId})).status,400);
});

test('长消息的默认标题取完整首句，不截断表情或影响原文', async t => {
  const app = await fixture(t), a = app.client();
  const {sessionId} = await a.open();
  const text = '将两张截图整理成图片清单。请按上传顺序生成 UTF-8 的 CSV，识别每张图的主题和具体内容。';
  const first = (await a.turn({sessionId, requestId:id(), text})).at(-1).data;
  assert.equal(first.title,'将两张截图整理成图片清单');
  assert.equal(first.messages[0].text,text);
  const next = await a.open({new:true});
  const long = (await a.turn({sessionId:next.sessionId,requestId:id(),text:'🪐'.repeat(55)})).at(-1).data;
  assert.equal(long.title,'🪐'.repeat(31)+'…');
});

test('做出作品的对话改用作品名，只换一次，自己起的名字永远不动，按原话还能搜到', async t => {
  const app = await fixture(t), a = app.client();
  // The title when a turn begins, and when it ends.
  const make = async (sessionId, text) => {
    const events = await a.turn({ sessionId, requestId: id(), text });
    return [events[0].data.title, events.at(-1).data.title];
  };
  const rename = (sessionId, title) => a.request('organize', { sessionId, change: { title } });
  const search = async query => (await (await a.request('history', { query })).json()).map(row => row.title);

  const { sessionId } = await a.open();
  assert.deepEqual(await make(sessionId, '画一辆摇摇车'), ['画一辆摇摇车', '画一辆摇摇车'], '只聊天时还是第一句话');
  assert.deepEqual(await make(sessionId, '<title>御驾摇摇 · SVG 动画</title>'), ['画一辆摇摇车', '御驾摇摇'], '和作品一起换');
  assert.equal((await a.open({ sessionId })).history[0].title, '御驾摇摇');
  assert.deepEqual(await make(sessionId, '<title>登基大典</title>'), ['御驾摇摇', '御驾摇摇'], '接着改，名字不来回换');
  await app.restart();
  assert.equal((await a.open({ sessionId })).title, '御驾摇摇');
  assert.deepEqual(await search('画一辆'), ['御驾摇摇']);
  await rename(sessionId, '我的摇摇车');
  assert.equal((await make(sessionId, '<title>第三版</title>'))[1], '我的摇摇车');
  for (const query of ['摇摇车', '画一辆', '登基']) assert.deepEqual(await search(query), ['我的摇摇车'], query);

  const mine = (await a.open({ new: true })).sessionId;
  await make(mine, '你好');
  await rename(mine, '你');
  assert.equal((await make(mine, '<title>星图</title>'))[1], '你', '先起了名字再做作品，也不动');
  const plain = (await a.open({ new: true })).sessionId;
  assert.equal((await make(plain, '<title>无标题文档</title>'))[1], '<title>无标题文档</title>', '网页和文件名都太笼统，留着原话');
  assert.equal((await make(plain, '<title>海底餐厅</title>'))[1], '海底餐厅', '后来的作品有了名字再换');
});

test('以前的对话第一次打开就换成作品名，次序不变，在哪里改过名的都不动', async t => {
  const threads = [];
  const client = new CodexClient({});
  client.ready = async () => {};
  client.savedThreads = async ids => threads.filter(thread => ids.includes(thread.id));
  client.matches = async () => false;
  const app = await fixture(t, {}, client), a = app.client();
  await a.open();
  const old = new Chats(app.dir);
  const { owner } = old.db.prepare('SELECT owner FROM chats').get();
  const long = '创建一个html文件，内容是SVG绘制一个秦始皇骑摇摇车的2D动画，要求精美';
  /** A row as an earlier version left it. A native one keeps its words in Codex only. */
  async function row(title, page, { thread, draft, text = long } = {}) {
    const chat = old.create(owner), file = await old.save(chat.id, Buffer.from('<title>' + page + '</title>'), 'file', 'index.html');
    const question = id();
    Object.assign(chat, { title, messages: [{ id: question, role: 'user', text, media: [] },
      { id: id(), role: 'assistant', text: '好了', media: [draft ? { ...file, draft } : file], status: 'completed' }] });
    if (thread) {
      threads.push({ id: chat.id, name: null, preview: text, ...thread });
      chat.native = { openai: { id: chat.id, through: 2, turns: { [question]: 'turn' } } };
    }
    old.put(chat);
    await delay(2);
  }
  await row([...long].slice(0, 31).join('') + '…', '御驾摇摇');
  await row([...long].slice(0, 32).join(''), '鹈鹕骑单车', { thread: {} });
  await row('我的摇摇车', '甲', { thread: { name: '我的摇摇车' } });
  await row('创建一个html文件', '乙', { thread: { name: '创建一个html文件' } });
  await row('读不到原话', '丙', { thread: { preview: undefined } });
  await row('起过的名字', '丁');
  await row('没写完', '戊', { draft: true, text: '没写完' });
  const updated = old.list(owner).map(item => item.updated);
  old.close();
  await app.restart();
  const titles = ['没写完', '起过的名字', '读不到原话', '创建一个html文件', '我的摇摇车', '鹈鹕骑单车', '御驾摇摇'];
  for (const again of [false, true]) {
    const { history } = await a.open();
    assert.deepEqual(history.map(item => item.title), titles, again ? '再打开也一样' : '');
    assert.deepEqual(history.map(item => item.updated), updated);
  }
  const search = async query => (await (await a.request('history', { query })).json()).map(item => item.title);
  assert.deepEqual(await search('秦始皇骑'), ['起过的名字', '鹈鹕骑单车', '御驾摇摇'], '正文只在 Codex 里的，也按原话找得到');
  threads[0].name = '在 Codex 里改的';
  assert.equal((await a.open()).history.at(-2).title, '在 Codex 里改的');
  const later = new Chats(app.dir);
  later.put(later.get(owner, threads[0].id));
  later.close();
  assert.deepEqual(await search('秦始皇骑'), ['在 Codex 里改的', '起过的名字', '御驾摇摇'], '改过名、接着聊过，也还找得到');
});

test('搜索标题与正文，重命名、置顶、归档、恢复按所有者隔离，重启保留', async t => {
  const app = await fixture(t), a = app.client(), b = app.client();
  const { sessionId } = await a.open();
  await a.turn({ sessionId, requestId:id(), text:'主题' });
  const change = async (change, who=a) => who.request('organize',{ sessionId, change });
  const search = async (query, who=a) => (await who.request('history',{query})).json();
  assert.equal((await change({title:'颜色 2026'})).status,200);
  assert.equal((await change({title:' '})).status,400);
  assert.equal((await change({title:'错',pinned:true})).status,400);
  assert.equal((await change({pinned:true})).status,200);
  assert.equal((await change({archived:true},b)).status,404);
  assert.equal((await search('主题',b)).length,0);
  assert.equal((await search('颜色'))[0].id,sessionId);
  assert.equal((await search('流式回答'))[0].id,sessionId);
  assert.equal((await search('主题'))[0].pinned,1);
  assert.equal((await search('title')).length,0);
  assert.equal((await change({archived:true})).status,200);
  await app.restart();
  assert.notEqual((await a.open()).sessionId,sessionId);
  assert.equal((await a.open({sessionId})).archived,1);
  assert.equal((await a.request('turns',{sessionId,requestId:id(),text:'误发'})).status,409);
  assert.equal((await change({archived:false})).status,200);
  const old = await a.open({sessionId});
  assert.equal(old.title,'颜色 2026');
  assert.equal(old.pinned,1);
  assert.equal(old.archived,0);
});

test('本机新对话只用模型列出的 Ultra，保留手选、重开及继承的强度', async t => {
  const efforts = ['low', 'max', 'ultra'];
  const app = await fixture(t, { preferUltra: true }, {
    async ready() {}, close() {},
    async models() { return [{ model: 'gpt-test', efforts }]; },
  });
  const a = app.client();
  const { sessionId, profile } = await a.open({ new: true });
  assert.equal(profile.effort, 'ultra');
  const max = { ...profile, effort: 'max' };
  assert.deepEqual((await a.open({ sessionId, profile: max })).profile, max);
  assert.deepEqual((await a.open({ sessionId })).profile, max);
  assert.deepEqual((await a.open({ new: true })).profile, max);
  assert.deepEqual((await app.client().open({ new: true, profile: max })).profile, max);
  efforts.pop();
  assert.deepEqual((await app.client().open({ new: true })).profile, max);
});

test('拒绝未提供的模型与过期权限，独立计划事件可以完成并在重启后读取', async t => {
  const app = await fixture(t), a = app.client();
  const { sessionId, models, profile } = await a.open({permission:'ask'});
  assert.equal(models[0].model,profile.model);
  for (const bad of [null,{model:'other',effort:'max'},{...profile,effort:'nonsense'}]) {
    assert.equal((await a.request('sessions',{sessionId,profile:bad})).status,400);
  }
  const msg = {sessionId,text:'只给计划',plan:true,requestId:id(),profile};
  assert.equal((await a.request('turns',{...msg,permission:'full'})).status,409);
  assert.equal((await a.request('turns',{...msg,profile:{...profile,effort:'other'}})).status,409);
  assert.equal((await a.request('turns',{...msg,profile:{...profile,provider:'deepseek'}})).status,409);
  const plan = (await a.turn(msg)).at(-1).data.messages[1];
  assert.equal(plan.status,'completed');
  assert.equal(plan.proposal,'确认后的计划');
  assert.equal(plan.text,'');
  assert.equal(plan.runtime.plan,true);
  assert.equal(plan.steps[0].status,'completed');
  assert.equal(plan.usage.used,420);
  assert.equal((await (await a.request('history',{query:'确认后的计划'})).json())[0].id,sessionId);
  await app.restart();
  assert.deepEqual((await a.open({sessionId})).messages[1],plan);
});

test('计划重连和排队保留只读状态，不创建 outputs 或附上其他程序写的文件，实施时保留原权限', async t => {
  const app = await fixture(t), a = app.client();
  const { sessionId } = await a.open({ permission: 'approve' });
  const cwd = path.join(app.dir, 'work', sessionId);
  const job = { sessionId, requestId: id(), text: 'captions', plan: true };
  const result = await a.request('turns', job);
  await app.first;
  const snapshot = await a.open({ sessionId });
  assert.equal(snapshot.permission, 'approve');
  assert.equal(snapshot.activePlan, true);
  assert.equal(snapshot.live, undefined);
  assert.deepEqual(await readdir(cwd), []);
  await writeFile(path.join(cwd, 'elsewhere.txt'), '另一个进程');
  const next = { sessionId, requestId: job.requestId, id: id(), text: '继续规划', plan: false };
  assert.equal((await a.request('queue', next)).status, 200);
  app.resume();
  const events = parse(await result.text());
  const opening = events.filter(e => e.event === 'snapshot');
  assert.deepEqual(opening.map(e => e.data.activePlan), [true, true]);
  const end = events.at(-1).data;
  assert.equal(end.messages[3].runtime.sandbox, 'readOnly');
  assert.equal(end.activePlan, undefined);
  assert.equal(end.permission, 'approve');
  assert.deepEqual(end.messages.flatMap(m => m.media), []);
  assert.deepEqual(await readdir(cwd), ['elsewhere.txt']);
  await app.restart();
  const implemented = await a.turn({ sessionId, requestId: id(), text: '<title>实施</title>', plan: false });
  assert.equal(implemented[0].data.activePlan, false);
  assert.equal(implemented.at(-1).data.permission, 'approve');
  assert.equal(implemented.at(-1).data.messages.at(-1).media[0].title, 'index.html');
});

test('分开切换模型和强度后，保存选择，拒绝过期设置，下一轮使用已确认的组合', async t => {
  const deepseek = { model: 'deepseek-test', efforts: ['low', 'high', 'max'] };
  const app = await fixture(t, { deepseek }), client = app.client();
  const { sessionId, profile: initial } = await client.open();
  assert.equal(initial.provider, 'openai');
  const choice = { model: deepseek.model, provider: 'deepseek', effort: initial.effort };
  const high = { ...choice, effort: 'high' };
  assert.deepEqual((await client.open({ sessionId, profile: choice })).profile, choice);
  assert.deepEqual((await client.open({ sessionId, profile: high })).profile, high);
  const bad = { ...high, effort: 'ultra' };
  assert.equal((await client.request('sessions', { sessionId, profile: bad })).status, 400);
  await app.restart();
  assert.deepEqual((await client.open({ sessionId })).profile, high);
  const msg = { sessionId, requestId: id(), text: '验证选择', plan: true };
  assert.equal((await client.request('turns', { ...msg, profile: choice })).status, 409);
  const end = (await client.turn({ ...msg, profile: high })).at(-1).data;
  assert.deepEqual(end.profile, high);
  assert.deepEqual(end.messages[1].runtime, { ...high, plan: true, sandbox: 'readOnly', reviewer: 'user' });
  deepseek.model = 'deepseek-new';
  assert.equal((await client.request('turns', { ...msg, requestId: id(), profile: high })).status, 400);
  assert.equal(app.calls(), 1);
  assert.deepEqual((await client.open({ sessionId, profile: initial })).profile, initial);
});

test('超长正文、无阶段预览和计划都能跨过旧上限，重开后全文不变', async t => {
  const client = new CodexClient({});
  client.ready = async () => {};
  client.startThread = async () => id();
  client.savedThreads = async () => [];
  const calls = [];
  let kind, text;
  client.rpc = async (method, { threadId }) => {
    if (method === 'thread/turns/list') return { data: [] };
    if (method === 'thread/unsubscribe') return;
    calls.push(method);
    if (method !== 'turn/start') return {};
    const turnId = id(), itemId = id();
    const send = (method, extra) => client.receive({ method, params: { threadId, turnId, ...extra } });
    send('turn/started', { turn: { id: turnId } });
    const item = { id: itemId, type: kind.startsWith('plan') ? 'plan' : 'agentMessage' };
    if (kind === 'answer') item.phase = 'final_answer';
    send('item/started', { item });
    if (kind !== 'plan-final') {
      for (const delta of [text.slice(0, -3), text.slice(-3, -1), text.slice(-1)]) {
        send('item/' + item.type + '/delta', { itemId, delta });
      }
    }
    // No second copy to rescue a clipped preview.
    send('item/completed', { item: { ...item, text: kind === 'preview' ? '' : text } });
    send('turn/completed', { turn: { id: turnId, status: 'completed' } });
    return { turn: { id: turnId } };
  };
  const app = await fixture(t, {}, client), api = app.client();
  const sessions = [];
  for (kind of ['answer', 'preview', 'plan', 'plan-final']) {
    const { sessionId } = await api.open({ new: true });
    const plan = kind.startsWith('plan');
    text = '长'.repeat(plan ? 60000 : 100000) + '💡尾';
    const events = await api.turn({ sessionId, requestId: id(), text: kind, plan });
    const last = events.at(-1).data.messages.at(-1);
    assert.equal(last.status, 'completed', kind + ' ' + last.note);
    const field = plan ? 'proposal' : 'text';
    assert.equal(last[field], text);
    if (kind !== 'plan-final') {
      const type = kind === 'preview' ? 'previewDelta' : plan ? 'proposalDelta' : 'delta';
      assert.equal(events.filter(e => e.event === type).map(e => e.data).join(''), text);
    }
    sessions.push({ sessionId, field, text });
  }
  assert.deepEqual(calls, Array(4).fill('turn/start'));
  await app.restart();
  for (const { sessionId, field, text } of sessions) {
    assert.equal((await api.open({ sessionId })).messages.at(-1)[field], text);
  }
});

test('长任务跨过一小时后仍可接回同一轮并完成，保留实际耗时', async t => {
  const app = await fixture(t), a = app.client();
  const { sessionId } = await a.open();
  const job = { sessionId, requestId: id() };
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const response = await a.request('turns', { ...job, text: 'wait' });
  await app.first;
  const elapsed = 65 * 60_000;
  t.mock.timers.tick(elapsed);
  const watch = await a.request('watch', job);
  app.resume();
  const end = parse(await response.text()).at(-1).data;
  const resumed = parse(await watch.text());
  assert.equal(end.messages[1].status, 'completed');
  assert.equal(end.messages[1].durationMs, elapsed);
  assert.equal(end.messages[1].text, '流式回答🌟');
  assert.equal(resumed[0].data.messages[1].status, 'running');
  assert.deepEqual(resumed.at(-1).data, end);
  assert.equal(app.calls(), 1);
});

test('排队自动串行、取消、去重，切换窗口继续监听，运行中重命名不覆盖结果', async t => {
  const app = await fixture(t), a = app.client(), b = app.client();
  const { sessionId } = await a.open();
  const requestId = id();
  const response = await a.request('turns',{sessionId,requestId,text:'wait'});
  await app.first;
  const next = {sessionId,requestId,id:id(),text:'消息二'};
  const third = {sessionId,requestId,id:id(),text:'取消'};
  assert.equal((await b.request('queue',next)).status,404);
  assert.equal((await a.request('queue',{...next,requestId:id()})).status,409);
  for (const item of [next,next,third]) assert.equal((await a.request('queue',item)).status,200);
  assert.equal((await a.request('queue',{sessionId,id:third.id})).status,200);
  assert.equal((await a.open({sessionId})).queue.length,1);
  assert.equal((await a.request('organize',{sessionId,change:{title:'队列测试'}})).status,200);
  const watching = await a.request('watch',{sessionId,requestId});
  app.resume();
  const end = parse(await response.text()).at(-1).data;
  assert.deepEqual(end,parse(await watching.text()).at(-1).data);
  assert.equal(end.title,'队列测试');
  assert.equal(end.messages.length,4);
  assert.equal(end.messages[2].id,next.id);
  assert.equal(end.messages[3].status,'completed');
  assert.equal(end.queue.length,0);
  assert.equal(app.calls(),2);
});

test('停止、上游失败和重启后暂停队列，明确继续才发送', async t => {
  const app = await fixture(t), a = app.client();
  const { sessionId } = await a.open();
  const requestId = id();
  const response = await a.request('turns',{sessionId,requestId,text:'wait'});
  await app.first;
  const first = id(), last = id();
  await a.request('queue',{sessionId,requestId,id:first,text:'fail'});
  await a.request('queue',{sessionId,requestId,id:last,text:'done'});
  await a.request('interrupt',{sessionId,requestId});
  assert.equal(parse(await response.text()).at(-1).data.queue.length,2);
  await app.restart();
  assert.equal(app.calls(),1);
  assert.equal((await a.open({sessionId})).queue.length,2);
  assert.equal((await a.request('turns',{sessionId,requestId:last,resume:true})).status,409);
  const failed = (await a.turn({sessionId,requestId:first,resume:true})).at(-1).data;
  assert.equal(failed.messages.at(-1).status,'failed');
  assert.equal(failed.queue.length,1);
  assert.equal(app.calls(),2);
  const end = (await a.turn({sessionId,requestId:last,resume:true})).at(-1).data;
  assert.equal(end.messages.at(-1).status,'completed');
  assert.equal(end.queue.length,0);
  assert.equal(app.calls(),3);
});

test('创建会话等待 Codex 就绪，启动失败返回可重试错误', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-home-ready-'));
  const cfg = { dir, model: 'gpt-test', mode: 'chatgpt', origins: [origin] };
  const agent = {
    client: { ready: async () => { throw Error('rpc_timeout'); } },
    close() {}, release() {},
  };
  const server = createXiaolanServer(cfg, agent);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { const ended = once(server, 'close'); server.shutdown(); await ended; await rm(dir, { recursive: true, force: true }); });
  const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/xiaolan/sessions', {
    method: 'POST', headers: auth(''), body: '{}',
  });
  assert.equal(res.status, 503);
  assert.match(await res.text(), /暂时|重试/);
});

test('流式消息按顺序到达，重发同一编号只生成一次，重启和切换会话不丢内容', async t => {
  const app = await fixture(t);
  const a = app.client();
  const { sessionId } = await a.open();
  const args = { sessionId, requestId: id(), text: '蓝星' };
  const turn = await a.turn(args);
  assert.deepEqual(turn.map(e => e.event), ['snapshot', 'status', 'delta', 'delta', 'done']);
  assert.equal(turn.at(-1).data.messages.at(-1).text, '流式回答🌟');
  assert.deepEqual((await a.turn(args)).map(e => e.event), ['done']);
  assert.equal(app.calls(), 1);
  const second = await a.open({ new: true });
  assert.notEqual(second.sessionId, sessionId);
  assert.equal(second.messages.length, 0);
  await a.turn({ ...args, sessionId: second.sessionId, requestId: id(), text: '橙星' });
  await app.restart();
  const third = await a.open({ new: true });
  assert.equal(third.history.length, 2);
  assert.equal((await a.open({ sessionId })).messages[0].text, '蓝星');
  assert.equal((await a.open({ sessionId: second.sessionId })).messages[0].text, '橙星');
});

test('灰色标题只出现在当前运行快照，断线续接只恢复最新一条，完成或中断不写入聊天历史', async t => {
  for (const interrupt of [false, true]) {
    const app = await fixture(t);
    const client = app.client();
    const { sessionId } = await client.open();
    const job = { sessionId, text: 'captions', requestId: id() };
    const original = await client.request('turns', job);
    await app.first;
    const watch = await client.request('watch', job);
    const session = await client.open({ sessionId });
    assert.equal(session.liveTitle, 'Positioning stars');
    assert.doesNotMatch(JSON.stringify(session.messages), /Designing|Positioning|liveTitle/);
    if (interrupt) await client.request('interrupt', job);
    else app.resume();
    const live = parse(await original.text());
    const resumed = parse(await watch.text());
    assert.deepEqual(live.filter(e => e.event === 'liveTitle' && e.data).map(e => e.data),
      ['Designing SVG layout', 'Positioning stars']);
    assert.equal(resumed[0].data.liveTitle, 'Positioning stars');
    assert.equal(resumed.at(-1).event, 'done');
    assert.doesNotMatch(JSON.stringify(resumed.at(-1).data), /Designing|Positioning|liveTitle/);
    assert.equal(app.calls(), 1);
    await app.restart();
    assert.doesNotMatch(JSON.stringify(await client.open({ sessionId })), /Designing|Positioning|liveTitle/);
  }
});

test('DeepSeek 接续后仍只有进度，网关保留说明并报告缺少答案，不再重试也不保存标题', async t => {
  const app = await fixture(t);
  const client = app.client();
  const { sessionId } = await client.open();
  const events = await client.turn({ sessionId, requestId: id(), text: 'progress-only' });
  assert.deepEqual(events.filter(e => e.event === 'liveTitle').map(e => e.data), ['计算缩略图高度', '复核像素', '']);
  assert.equal(events.some(e => e.event === 'delta'), false);
  await app.restart();
  for (const snapshot of [events.at(-1).data, await client.open({ sessionId })]) {
    const reply = snapshot.messages.at(-1);
    assert.equal(reply.status, 'failed');
    assert.match(reply.note, /没有给出最终答复/);
    assert.equal(reply.text, '');
    assert.deepEqual(reply.progress.map(row => row.text), ['接着核对缩放后的高度。']);
    assert.doesNotMatch(JSON.stringify(snapshot), /【进度|计算缩略图高度|复核像素|liveTitle/);
  }
  assert.equal(app.calls(), 1);
});

test('工具更新、刷新续接和重启后都保留每次调用的唯一位置，预览不混入正文', async t => {
  const app = await fixture(t);
  const client = app.client();
  const { sessionId } = await client.open();
  const job = { sessionId, text: 'timeline', requestId: id() };
  const original = await client.request('turns', job);
  await app.first;
  const watch = await client.request('watch', job);
  const partial = (await client.open({ sessionId })).messages.at(-1);
  await original.body.cancel();
  app.resume();
  const resumed = parse(await watch.text());
  assert.deepEqual(partial, resumed[0].data.messages.at(-1));
  assert.equal(partial.progress.length, 2);
  assert.equal(partial.progress[1].output, '7');
  assert.equal(partial.progress[1].running, true);
  assert.equal(partial.preview, undefined);
  assert.equal(partial.text, '');
  const result = resumed.at(-1).data.messages.at(-1);
  assert.equal(result.preview, undefined);
  assert.equal(result.text, '合计 20');
  assert.deepEqual(result.progress.map(p => p.text || p.output), ['读取星图。', '7,13']);
  assert.equal(result.progress[1].running, false);
  assert.equal(result.progress[1].exitCode, 0);
  assert.equal(app.calls(), 1);
  await app.restart();
  assert.deepEqual((await client.open({ sessionId })).messages.at(-1), result);
});

test('执行步骤变化立即落盘，重连复用同一轮，重复上报和其他对话不会覆盖进度', async t => {
  const app = await fixture(t);
  const client = app.client();
  const { sessionId } = await client.open();
  const job = { sessionId, text: 'execution-steps', requestId: id() };
  const original = await client.request('turns', job);
  await app.first;
  const db = new DatabaseSync(path.join(app.dir, 'chats.db'), { readOnly: true });
  let persisted;
  try {
    persisted = JSON.parse(db.prepare('SELECT messages FROM chats WHERE id=?').get(sessionId).messages).at(-1).steps;
  } finally { db.close(); }
  const watch = await client.request('watch', job);
  const reopened = await client.open({ sessionId });
  app.resume();
  const events = parse(await original.text());
  const reattached = parse(await watch.text());
  assert.deepEqual(persisted.map(s => s.status), ['completed', 'inProgress', 'pending']);
  assert.deepEqual(reopened.messages.at(-1).steps, persisted);
  assert.deepEqual(reattached[0].data.messages.at(-1).steps, persisted);
  assert.equal(events.filter(e => e.event === 'steps').length, 2);
  assert.deepEqual(reattached.at(-1).data.messages.at(-1).steps.map(s => s.status), Array(3).fill('completed'));
  assert.equal(app.calls(), 1);
  await app.restart();
  assert.equal((await client.open({ new: true })).messages.length, 0);
  assert.deepEqual((await client.open({ sessionId })).messages.at(-1).steps, events.at(-1).data.messages.at(-1).steps);
});

test('手动压缩复用原生绑定，刷新和重试只旁听，停止和失败都不覆盖已有答案', { timeout: 15000 }, async t => {
  const native = new CodexClient({}), threadId = id();
  native.ready = async () => {};
  native.savedThreads = async () => [];
  native.savedTurns = async function* () {};
  native.startThread = async ({ threadId: resume }) => resume || threadId;
  let turns = 0, compactions = 0, current;
  native.run = async (thread, input, { onStart, onEvent }) => {
    assert.equal(thread, threadId);
    turns++;
    onStart(id());
    onEvent('thread/tokenUsage/updated', { tokenUsage: { last: { totalTokens: 8000 }, modelContextWindow: 9000 } });
    onEvent('item/completed', { item: { type: 'agentMessage', id: id(), phase: 'final_answer', text: '已保留行程' } });
  };
  native.compact = async (thread, { signal, onUsage, plan }) => {
    assert.equal(thread, threadId);
    compactions++;
    const { promise, resolve, reject } = Promise.withResolvers();
    current = { resolve, reject, plan };
    onUsage({ last: { totalTokens: 1333 }, modelContextWindow: 9000 });
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    return promise;
  };
  const app = await fixture(t, { deepseek: { key: 'test', model: 'deepseek-test', efforts: ['medium'] } }, native);
  const client = app.client();
  const { sessionId, canCompact, profile } = await client.open();
  assert.equal(canCompact, false);
  const request = { sessionId, requestId: id(), after: id(), plan: true };
  assert.equal((await client.request('compact', request)).status, 400);
  const first = (await client.turn({ sessionId, requestId: id(), text: '保留行程' })).at(-1).data;
  assert.equal(first.canCompact, true);
  assert.equal((await client.request('compact', request)).status, 409);
  request.after = first.messages.at(-1).id;
  assert.equal((await app.client().request('compact', request)).status, 404);
  const other = await client.open({ sessionId, profile: { provider: 'deepseek', model: 'deepseek-test', effort: 'medium' } });
  assert.equal(other.canCompact, false);
  assert.equal((await client.request('compact', request)).status, 400);
  assert.equal((await client.request('compact', { ...request, profile })).status, 409);
  assert.equal((await client.open({ sessionId, profile })).canCompact, true);
  const original = await client.request('compact', request);
  assert.equal(original.status, 200);
  assert.equal(current.plan, true);
  const watched = await client.request('watch', request);
  const repeated = await client.request('compact', request);
  assert.equal(compactions, 1);
  const live = await client.open({ sessionId });
  assert.equal(live.compacting, true);
  assert.equal(live.canSteer, false);
  assert.equal(live.requestId, request.requestId);
  assert.equal(live.messages.length, 2);
  assert.equal(live.messages[1].compaction.status, 'running');
  assert.equal(live.messages[1].usage.used, 8000);
  assert.equal((await client.request('queue', { ...request, id: id(), text: '下一步' })).status, 409);
  assert.equal((await client.request('turns', { sessionId, requestId: id(), text: '下一步' })).status, 409);
  current.resolve();
  for (const res of [original, watched, repeated, await client.request('compact', request)]) {
    const done = parse(await res.text()).at(-1);
    assert.equal(done.event, 'done');
    assert.equal(done.data.requestId, undefined);
    assert.equal(done.data.messages[1].usage.used, 1333);
    assert.equal(done.data.messages[1].compaction.status, 'completed');
    assert.equal(done.data.messages[1].text, '已保留行程');
  }
  assert.equal(compactions, 1);
  assert.equal((await client.request('compact', { ...request, requestId: id() })).status, 409);
  await app.restart();
  const saved = await client.open({ sessionId });
  assert.equal(saved.messages[1].compaction.requestId, request.requestId);
  for (const status of ['interrupted', 'failed']) {
    request.after = request.requestId;
    request.requestId = id();
    const res = await client.request('compact', request);
    assert.equal(res.status, 200);
    if (status === 'interrupted') await client.request('interrupt', request);
    else current.reject(Error('compact_unconfirmed'));
    const reply = parse(await res.text()).at(-1).data.messages[1];
    assert.equal(reply.compaction.status, status);
    assert.equal(reply.status, 'completed');
    assert.equal(reply.text, '已保留行程');
    assert.equal(reply.usage.used, 1333);
    if (status === 'failed') assert.match(reply.compaction.note, /压缩完成确认/);
  }
  assert.equal(turns, 1);
  const next = (await client.turn({ sessionId, requestId: id(), text: '下一步' })).at(-1).data;
  assert.equal(next.messages.length, 4);
  assert.equal(next.messages[1].compaction.status, 'failed');
  assert.equal(next.messages[3].status, 'completed');
  assert.equal(turns, 2);
});

test('子智能体按当前用户、对话、请求和子任务四项校验，刷新与重启只恢复公开进度', async t => {
  const native = new CodexClient({});
  native.ready = async () => {};
  native.startThread = async () => 'parent-id';
  native.savedThreads = async () => [];
  const started = Promise.withResolvers(), steered = [];
  native.rpc = async (method, { threadId, expectedTurnId }) => {
    if (method === 'thread/turns/list') return { data: [] };
    if (method === 'thread/read') return { thread: {
      id: threadId, parentThreadId: 'parent-id', agentNickname: 'Euler', canAcceptDirectInput: true,
    } };
    if (method === 'turn/steer') {
      steered.push(threadId);
      return { turnId: expectedTurnId };
    }
    if (method !== 'turn/start') return {};
    const send = (threadId, method, extra) => native.receive({ method, params: { threadId, ...extra } });
    send(threadId, 'turn/started', { turn: { id: 'main-turn' } });
    send(threadId, 'item/completed', { item: { type: 'collabAgentToolCall', id: 'call',
      tool: 'spawnAgent', status: 'completed', senderThreadId: threadId,
      receiverThreadIds: ['child-id'], prompt: '查清问题' } });
    send('child-id', 'turn/started', { turn: { id: 'child-turn' } });
    send('child-id', 'turn/plan/updated', { plan: [{ step: '查看详情', status: 'inProgress' }] });
    started.resolve(() => {
      for (const [tid, turn, text] of [['child-id', 'child-turn', '子任务完成'], [threadId, 'main-turn', '总结']]) {
        send(tid, 'item/completed', { item: { type: 'agentMessage', id: id(), phase: 'final_answer', text } });
        send(tid, 'turn/completed', { turn: { id: turn, status: 'completed' } });
      }
    });
    return { turn: { id: 'main-turn' } };
  };
  const app = await fixture(t, {}, native), api = app.client();
  const { sessionId } = await api.open();
  const requestId = id();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const response = await api.request('turns', { sessionId, requestId, text: '请委派任务' });
  const finish = await started.promise;
  const read = async () => (await api.open({ sessionId })).messages.at(-1);
  try {
    const reply = await read();
    const agent = reply.agents[0];
    assert.equal(agent.name, 'Euler');
    assert.equal(agent.steps[0].step, '查看详情');
    const db = new DatabaseSync(path.join(app.dir, 'chats.db'), { readOnly: true });
    try {
      const saved = () => JSON.parse(db.prepare('SELECT messages FROM chats WHERE id=?').get(sessionId).messages).at(-1);
      t.mock.timers.tick(2999);
      assert.equal(saved().agents, undefined);
      t.mock.timers.tick(1);
      assert.deepEqual(saved().agents, reply.agents);
    } finally { db.close(); }
    assert.equal(reply.steps, undefined);
    const op = { sessionId, requestId, agentId: agent.id, action: 'message', id: id(), text: '检查遗漏' };
    const run = async change => (await api.request('subagents', { ...op, ...change })).status;
    assert.equal((await app.client().request('subagents', op)).status, 404);
    assert.equal(await run({ requestId: id() }), 409);
    assert.equal(await run({ agentId: id() }), 409);
    assert.equal(await run({ sessionId: id() }), 404);
    assert.equal(await run({ agentId: 'child-id' }), 400);
    assert.equal(await run({ action: 'arbitrary_rpc' }), 400);
    assert.equal(await run({ text: 'x'.repeat(4001) }), 400);
    assert.equal(await run({ text: '   ' }), 400);
    assert.equal(await run(), 200);
    assert.equal(await run(), 200);
    assert.deepEqual(steered, ['child-id']);
    assert.equal((await read()).agents[0].activity[0].text, op.text);
  } finally { finish(); }
  const raw = await response.text();
  assert.doesNotMatch(raw, /parent-id|child-id|main-turn|child-turn|senderThreadId|receiverThreadIds/);
  assert.ok(parse(raw).some(e => e.event === 'subagent' && e.data.status === 'completed'));
  const reply = await read();
  assert.equal(reply.text, '总结');
  assert.equal(reply.agents[0].result, '子任务完成');
  assert.equal(reply.agents[0].channel, undefined);
  assert.equal((await api.request('subagents', { sessionId, requestId, action: 'stopAll' })).status, 409);
  await app.restart();
  assert.deepEqual((await read()).agents, reply.agents);
});

test('进度写入失败不会触发 turn/interrupt，空闲时补存最新步骤且不重发模型请求', async t => {
  const native = new CodexClient({});
  native.ready = async () => {};
  native.startThread = async () => id();
  native.savedThreads = async () => [];
  const calls = [], started = Promise.withResolvers();
  native.rpc = async (method, { threadId }) => {
    if (method === 'thread/turns/list') return { data: [] };
    if (method === 'thread/unsubscribe') return;
    calls.push(method);
    if (method !== 'turn/start') return {};
    const turnId = id();
    const notify = (method, extra) => native.receive({ method, params: { threadId, turnId, ...extra } });
    notify('turn/started', { turn: { id: turnId } });
    notify('turn/plan/updated', { plan: [{ step: '检查', status: 'inProgress' }] });
    started.resolve({ notify, turnId });
    return { turn: { id: turnId } };
  };
  const app = await fixture(t, {}, native), client = app.client();
  const { sessionId } = await client.open();
  const job = { sessionId, text: '执行检查', requestId: id() };
  const db = new DatabaseSync(path.join(app.dir, 'chats.db'));
  const persisted = () => JSON.parse(db.prepare('SELECT messages FROM chats WHERE id=?').get(sessionId).messages).at(-1);
  const plan = [{ step: '检查', status: 'completed' }, { step: '交付', status: 'inProgress' }];
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  try {
    db.exec(`CREATE TRIGGER fail_steps BEFORE UPDATE ON chats
      WHEN NEW.running = 1 AND json_extract(NEW.messages, '$[#-1].steps') IS NOT NULL
      BEGIN SELECT RAISE(ABORT,'simulated private details'); END`);
    const original = await client.request('turns', job);
    const { notify, turnId } = await started.promise;
    assert.deepEqual(calls, ['turn/start']);
    assert.equal(persisted().steps, undefined);
    t.mock.timers.tick(1000);
    notify('turn/plan/updated', { plan });
    assert.deepEqual((await client.open({ sessionId })).messages.at(-1).steps, plan);
    const watch = await client.request('watch', job);
    db.exec('DROP TRIGGER fail_steps');
    t.mock.timers.tick(1999);
    assert.equal(persisted().steps, undefined);
    t.mock.timers.tick(1);
    assert.deepEqual(persisted().steps, plan);
    notify('item/completed', { item: { id: id(), type: 'agentMessage', phase: 'final_answer', text: '检查通过' } });
    notify('turn/completed', { turn: { id: turnId, status: 'completed' } });
    const events = parse(await original.text()), resumed = parse(await watch.text());
    const last = events.at(-1).data.messages.at(-1);
    assert.deepEqual(resumed[0].data.messages.at(-1).steps, plan);
    assert.deepEqual(resumed.at(-1).data, events.at(-1).data);
    assert.equal(events.filter(e => e.event === 'steps').length, 2);
    assert.equal(last.status, 'completed');
    assert.equal(last.text, '检查通过');
    assert.equal(last.note, undefined);
    assert.deepEqual(calls, ['turn/start']);
  } finally { db.close(); }
  await app.restart();
  assert.equal((await client.open({ sessionId })).messages.at(-1).text, '检查通过');
});

test('保存异常时不启动未提交的请求，不重复补充，不把失败的入队带进下一轮', async t => {
  const app = await fixture(t), client = app.client();
  const { sessionId } = await client.open();
  const job = { sessionId, requestId: id(), text: 'wait' };
  const db = new DatabaseSync(path.join(app.dir, 'chats.db'));
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  try {
    db.exec(`CREATE TRIGGER fail_start BEFORE UPDATE ON chats WHEN NEW.running = 1
      BEGIN SELECT RAISE(ABORT,'simulated start failure'); END`);
    assert.equal((await client.request('turns', job)).status, 500);
    assert.equal(app.calls(), 0);
    db.exec('DROP TRIGGER fail_start');
    const stream = await client.request('turns', job);
    await app.first;
    db.exec(`CREATE TRIGGER fail_live BEFORE UPDATE ON chats WHEN NEW.running = 1
      BEGIN SELECT RAISE(ABORT,'simulated progress failure'); END`);
    const addition = { ...job, id: id(), text: '只补充一次' };
    for (let i = 0; i < 2; i++) assert.equal((await client.request('steer', addition)).status, 200);
    assert.equal(app.additions.length, 1);
    assert.equal((await client.request('queue', { ...job, id: id(), text: '不得执行' })).status, 500);
    assert.deepEqual((await client.open({ sessionId })).queue, []);
    app.resume();
    const done = parse(await stream.text()).at(-1).data;
    assert.equal(done.messages[1].status, 'completed');
    assert.deepEqual(done.messages[0].additions, [{ id: addition.id, text: addition.text }]);
    db.exec('DROP TRIGGER fail_live');
    await client.turn({ sessionId, requestId: id(), text: '下一轮' });
    t.mock.timers.tick(60000);
    assert.equal(app.calls(), 2);
    assert.equal((await client.open({ sessionId })).messages.length, 4);
  } finally { db.close(); }
});

test('持久写入故障时仍返回真实结果并提示保存失败，手动停止有效', async t => {
  for (const stop of [false, true]) {
    const app = await fixture(t), client = app.client();
    const { sessionId } = await client.open();
    const job = { sessionId, requestId: id(), text: 'execution-steps' };
    const db = new DatabaseSync(path.join(app.dir, 'chats.db'));
    try {
      db.exec(`CREATE TRIGGER fail_after_start BEFORE UPDATE ON chats WHEN OLD.running = 1
        BEGIN SELECT RAISE(ABORT, 'private database detail'); END`);
      const stream = await client.request('turns', job);
      await app.first;
      if (stop) assert.equal((await (await client.request('interrupt', job)).json()).stopped, true);
      else app.resume();
      const raw = await stream.text();
      assert.doesNotMatch(raw, /private database detail/);
      const reply = parse(raw).at(-1).data.messages.at(-1);
      assert.match(reply.note, /本地保存失败/);
      assert.equal(reply.status, stop ? 'interrupted' : 'completed');
      if (stop) assert.match(reply.note, /已停止生成/);
      else assert.equal(reply.text, '已交付。');
      assert.equal(app.calls(), 1);
    } finally { db.close(); }
  }
});

test('停止执行后保留已收到的命令和输出，历史中不会继续显示执行中', async t => {
  const app = await fixture(t);
  const client = app.client();
  const { sessionId } = await client.open();
  const job = { sessionId, text: 'timeline', requestId: id() };
  const response = await client.request('turns', job);
  await app.first;
  await client.request('interrupt', job);
  const result = parse(await response.text()).at(-1).data.messages.at(-1);
  assert.equal(result.status, 'interrupted');
  assert.equal(result.progress[1].running, false);
  assert.equal(result.progress[1].failed, true);
  assert.equal(result.progress[1].output, '7');
});

test('运行中可接回部分内容，同一对话禁止并行提交，不允许误删', async t => {
  const app = await fixture(t);
  const a = app.client();
  const { sessionId } = await a.open();
  const job = { sessionId, text: 'wait', requestId: id() };
  const original = await a.request('turns', job);
  await app.first;
  const second = await a.request('watch', job);
  const duplicate = await a.request('turns', job);
  assert.equal((await a.request('turns', { ...job, requestId: id() })).status, 409);
  assert.equal((await a.request('remove', job)).status, 409);
  assert.equal((await a.open({ sessionId })).messages[1].text, '流式');
  await original.body.cancel();
  app.resume();
  for (const response of [second, duplicate]) {
    const events = parse(await response.text());
    assert.equal(events[0].data.messages[1].text, '流式');
    assert.equal(events.at(-1).data.messages[1].status, 'completed');
  }
  assert.equal(app.calls(), 1);
});

test('共享目录同一时间只允许一个对话写入，其他对话可在完成后重试，独立目录可并行', async t => {
  for (const sharedWorkspace of [true, false]) {
    const app = await fixture(t, { sharedWorkspace });
    const a = app.client();
    const { sessionId } = await a.open();
    const running = await a.request('turns', { sessionId, text: 'wait', requestId: id() });
    await app.first;
    const other = await a.open({ new: true });
    const request = { sessionId: other.sessionId, text: 'credits', requestId: id() };
    const second = await a.request('turns', request);
    if (sharedWorkspace) {
      assert.equal(second.status, 429);
      assert.match((await second.json()).error, /文件夹/);
      assert.equal((await a.open({ sessionId: other.sessionId })).messages.length, 0);
      assert.equal(app.calls(), 1);
    } else {
      assert.equal(second.status, 200);
      assert.equal(parse(await second.text()).at(-1).data.messages.at(-1).media.length, 1);
    }
    app.resume();
    assert.deepEqual(parse(await running.text()).at(-1).data.messages.at(-1).media, []);
    if (sharedWorkspace) {
      const retry = (await a.turn(request)).at(-1).data.messages.at(-1);
      assert.equal(retry.media[0].title, '中断.html');
    }
    assert.equal(app.calls(), 2);
  }
});

test('补充要求仅投递到当轮，去重并保存，不能跨用户、跨轮或在结束后补发', async t => {
  const app = await fixture(t);
  const a = app.client(), b = app.client();
  const { sessionId } = await a.open();
  const job = { sessionId, text: 'wait', requestId: id() };
  const response = await a.request('turns', job);
  await app.first;
  const extra = { ...job, id: id(), text: '只说薄荷' };
  assert.equal((await b.request('steer', extra)).status, 404);
  assert.equal((await a.request('steer', { ...extra, requestId: id() })).status, 409);
  assert.equal((await a.request('steer', { ...extra, text: ' ' })).status, 400);
  assert.equal((await a.request('steer', extra)).status, 200);
  assert.equal((await a.request('steer', extra)).status, 200);
  assert.deepEqual(app.additions, [{ sessionId, messageId: extra.id, text: extra.text }]);
  const saved = [{ id: extra.id, text: extra.text }];
  for (let i = 2; i <= 8; i++) {
    const addition = { id: id(), text: '第 ' + i + ' 条补充' };
    assert.equal((await a.request('steer', { ...job, ...addition })).status, 200);
    saved.push(addition);
  }
  assert.equal((await a.request('steer', { ...job, ...saved.at(-1) })).status, 200);
  assert.deepEqual(app.additions, saved.map(({ id: messageId, text }) => ({ sessionId, messageId, text })));
  app.resume();
  const events = parse(await response.text());
  assert.deepEqual(events.filter(e => e.event === 'snapshot').at(-1).data.messages[0].additions, saved);
  assert.deepEqual(events.at(-1).data.messages[0].additions, saved);
  assert.equal((await a.request('steer', extra)).status, 200);
  assert.equal((await a.request('steer', { ...extra, id: id() })).status, 409);
  assert.equal(app.calls(), 1);
  await app.restart();
  assert.deepEqual((await a.open({ sessionId })).messages[0].additions, saved);
});

test('长任务仍可按请求编号停止，保留已收到的回复，下一条可立即发送', async t => {
  const app = await fixture(t);
  const a = app.client();
  const { sessionId } = await a.open();
  const job = { sessionId, text: 'wait', requestId: id() };
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const response = await a.request('turns', job);
  await app.first;
  t.mock.timers.tick(2 * 60 * 60_000);
  assert.equal((await (await a.request('interrupt', { ...job, requestId: id() })).json()).stopped, false);
  assert.equal((await (await a.request('interrupt', job)).json()).stopped, true);
  const partial = parse(await response.text()).at(-1).data.messages[1];
  assert.equal(partial.text, '流式');
  assert.equal(partial.status, 'interrupted');
  assert.equal((await a.turn({ sessionId, text: 'next', requestId: id() })).at(-1).data.messages[3].status, 'completed');
});

test('禁止跨浏览器读取、停止、删除，图片类型校验、分段下载与删除都生效', async t => {
  const app = await fixture(t);
  const a = app.client(), b = app.client();
  const { sessionId } = await a.open();
  const job = { sessionId, text: 'image', attachments: [{ dataUrl }], requestId: id() };
  const result = await a.turn(job);
  const image = result.find(e => e.event === 'media').data;
  const url = image.url;
  assert.equal(image.width, 8);
  assert.equal(image.height, 5);
  assert.deepEqual(Buffer.from(await (await a.get(url)).arrayBuffer()), png);
  const slice = await a.get(url, { Range: 'bytes=1-7' });
  assert.equal(slice.status, 206);
  assert.deepEqual(Buffer.from(await slice.arrayBuffer()), png.subarray(1, 8));
  assert.equal((await a.get(url, { Range: 'bytes=-6' })).status, 206);
  assert.equal((await a.get(url, { Range: 'bytes=778899-' })).status, 416);
  assert.match((await a.get(url + '?download')).headers.get('content-disposition'), /^attachment/);
  assert.equal((await b.get(url)).status, 404);
  for (const r of ['sessions','interrupt','turns','watch','remove']) assert.equal((await b.request(r, job)).status, 404);
  assert.equal((await a.request('remove', { sessionId })).status, 200);
  assert.equal((await a.get(url)).status, 404);
  assert.equal((await a.open()).history.length, 0);
});

test('上传图片的工作副本与模型像素一致，同名互不覆盖，重新引用从不可变快照恢复', async t => {
  const app = await fixture(t);
  const a = app.client();
  const { sessionId } = await a.open();
  const job = attachments => ({sessionId,requestId:id(),text:'read-files',attachments});
  const image = { imageName:'白鹭 1.png', dataUrl };
  const result = (await a.turn(job([image,image,{imageName:'../out.png',dataUrl}]))).at(-1).data;
  const [one,two,unknown] = result.messages[0].media;
  assert.equal(one.title,image.imageName);
  assert.match(one.relativePath,/^inputs\/[0-9a-f]{20}\/白鹭 1\.webp$/);
  assert.notEqual(one.relativePath,two.relativePath);
  assert.match(unknown.relativePath,/^inputs\/[0-9a-f]{20}\/上传的图片\.webp$/);
  const dir = path.join(app.dir,'work',sessionId);
  const pixels = await normalizeUpload(dataUrl);
  assert.equal(one.size,pixels.length);
  assert.deepEqual(await readFile(path.join(dir,one.relativePath)),pixels);
  await writeFile(path.join(dir,one.relativePath),'edited');
  const repeated = (await a.turn(job([{mediaName:one.name}]))).at(-1).data.messages.at(-2).media[0];
  assert.notEqual(repeated.relativePath,one.relativePath);
  assert.deepEqual(await readFile(path.join(dir,repeated.relativePath)),pixels);
  assert.deepEqual(await readFile(path.join(dir,two.relativePath)),pixels);
  const full = { filename:'full.txt',dataUrl:'data:text/plain;base64,'+Buffer.alloc(8388608,65).toString('base64') };
  assert.equal((await a.request('turns',job([full,{mediaName:one.name}]))).status,400);
  assert.equal((await a.request('turns',job([{...image,filename:'doc.txt'}]))).status,400);
  assert.equal((await a.request('turns',job([{imageName:'new.png',mediaName:one.name}]))).status,400);
  assert.equal(app.calls(),2);
});

test('用这张图按会话复用原始像素，不接受其他用户、其他对话或混合上传的图片标识', async t => {
  const app = await fixture(t);
  const a = app.client(), b = app.client();
  const { sessionId } = await a.open();
  const created = await a.turn({ sessionId, requestId: id(), text: 'image', attachments: [{ dataUrl }] });
  const original = created.at(-1).data.messages[1].media[0];
  const attachment = { mediaName: original.name };
  const args = { sessionId, requestId: id(), text: 'reuse', attachments: [attachment] };
  const other = await a.open({ new: true });
  const foreign = await b.open();
  assert.equal((await b.request('turns', { ...args, sessionId: foreign.sessionId })).status, 400);
  assert.equal((await a.request('turns', { ...args, sessionId: other.sessionId })).status, 400);
  assert.equal((await a.request('turns', { ...args, attachments: [{ ...attachment, dataUrl }] })).status, 400);
  assert.equal((await a.request('turns', { ...args, attachments: [{ mediaName: '../file' }] })).status, 400);
  const result = (await a.turn(args)).at(-1).data.messages;
  assert.equal(result[3].status, 'completed');
  const [reused] = result[2].media;
  assert.match(reused.relativePath,/^inputs\/[0-9a-f]{20}\/测试图\.png$/);
  assert.deepEqual(await readFile(path.join(app.dir,'work',sessionId,reused.relativePath)),png);
  assert.deepEqual(reused,{ ...original, kind:'upload', relativePath:reused.relativePath });
  assert.equal(app.calls(), 2);
});

test('项目模式校验反向代理身份并隔离不同学生', async t => {
  const secret = 's'.repeat(40);
  const { client } = await fixture(t, { secret, mode: 'api' });
  assert.equal((await client().request('sessions')).status, 401);
  assert.equal((await client({ 'x-starry-user': 'studentA' }).request('sessions')).status, 401);
  const a = client({ 'x-starry-secret': secret, 'x-starry-user': 'studentA' });
  const b = client({ 'x-starry-secret': secret, 'x-starry-user': 'studentB' });
  const { sessionId } = await a.open();
  assert.equal((await b.request('sessions', { sessionId })).status, 404);
  const events = await a.turn({ sessionId, text: 'fail', requestId: id() });
  assert.equal(events.at(-1).data.messages.at(-1).status, 'failed');
  assert.doesNotMatch(JSON.stringify(events), /hidden-secret|studentA/);
});

test('异常退出后历史中的运行状态改为中断，不重复扣费或留下永久转圈', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-home-test-'));
  const chats = new Chats(dir);
  const chat = chats.create('a');
  chat.messages.push({ role: 'assistant', text: '部分', status: 'running', media: [] });
  chats.put(chat);
  chats.close();
  const next = new Chats(dir);
  t.after(async () => { next.close(); await rm(dir, { recursive: true, force: true }); });
  assert.equal(next.get('a', chat.id).messages[0].status, 'interrupted');
  assert.equal(next.list('a')[0].unread, 'interrupted', '人不在的时候断掉的，侧栏要标出来');
  await assert.rejects(normalizeUpload(dataUrl.replace('image/png', 'image/jpeg')));
});

test('没人看着就结束的对话记成没看过，打开才算看过，次序不变', async t => {
  const app = await fixture(t);
  const a = app.client(), b = app.client();
  const list = async () => (await a.request('history', { query: '' })).json();
  const until = async (sessionId, ready) => {
    for (let i = 0; i < 200; i++, await delay(10)) {
      const row = (await list()).find(item => item.id === sessionId);
      if (ready(row)) return row;
    }
    assert.fail('等不到那个状态');
  };
  const ended = row => !row.running;

  const star = (await a.open()).sessionId;
  const left = await a.request('turns', { sessionId: star, text: 'wait', requestId: id() });
  await app.first;
  await left.body.cancel();
  assert.equal((await list())[0].unread, '', '还没做完，没有结果可看');
  app.resume();
  assert.equal((await until(star, ended)).unread, 'completed');

  const hello = (await a.open({ new: true })).sessionId;
  await a.turn({ sessionId: hello, text: '你好', requestId: id() });
  const before = await list();
  assert.deepEqual(before.map(row => [row.id, row.unread]), [[hello, ''], [star, 'completed']], '看着它做完的，不用再标');

  assert.equal((await (await a.request('organize', { sessionId: star, change: { pinned: true } })).json()).unread, 'completed', '置顶和改名不算看过');
  assert.equal((await b.request('sessions', { sessionId: star })).status, 404);
  await app.restart();
  assert.equal((await list())[1].unread, 'completed', '别人打不开，重启也不丢');
  assert.deepEqual((await a.open({ sessionId: star })).history.map(row => [row.id, row.unread, row.updated]),
    before.map(row => [row.id, '', row.updated]), '打开就是看过，排的位置不动');

  const ask = async (sessionId, text) => {
    const job = { sessionId, text, requestId: id() };
    const stream = await a.request('turns', job);
    const { waiting } = await until(sessionId, row => row.waiting);
    await stream.body.cancel();
    return { ...job, waiting };
  };
  const allow = await ask(star, 'approvals');
  assert.equal(allow.waiting, 'approval');
  const { history } = await a.open({ sessionId: hello });
  assert.equal(history[0].waiting, 'approval', '换到别的对话，还看得见这一段在等人');
  for (const { approvalId } of (await a.open({ sessionId: star })).approvals) {
    assert.equal((await a.request('approve', { sessionId: star, approvalId, decision: 'accept' })).status, 200);
  }
  const allowed = await until(star, ended);
  assert.deepEqual([allowed.waiting, allowed.unread], [undefined, 'completed'], '答应了就不再等人');
  await (await a.request('watch', allow)).text();
  assert.equal((await list())[0].unread, '', '断线期间做完的，接回来就看到了');

  const stop = await ask(star, 'approvals');
  await a.request('interrupt', stop);
  assert.equal((await until(star, ended)).unread, '', '自己按停的，不用再提醒');

  const question = await ask(hello, 'questions');
  assert.equal(question.waiting, 'answer');
  await a.request('interrupt', question);
  await until(hello, ended);
});

test('窗口关着也问得到谁在做、谁在等、谁做好了，没变化就先不回话', async t => {
  const app = await fixture(t);
  const a = app.client(), b = app.client();
  const news = async (seen, who = a) => (await who.request('news', { seen })).json();
  const states = ({ chats }) => chats.map(row => [row.id, row.waiting || (row.running ? 'running' : row.unread)]);
  const { sessionId } = await a.open();
  const leave = async text => {
    const job = { sessionId, text, requestId: id() };
    await (await a.request('turns', job)).body.cancel();
    return job;
  };
  assert.deepEqual((await news()).chats, []);

  await leave('wait');
  await app.first;
  const working = await news();
  assert.deepEqual(states(working), [[sessionId, 'running']]);
  assert.deepEqual((await news('', b)).chats, [], '别人的对话一个字也不给');
  const held = news(working.seen);
  assert.equal(await Promise.race([held, delay(700)]), undefined, '没变化还马上回话，网页就会一刻不停地问');
  app.resume();
  let now = await held;
  assert.deepEqual(states(now), [[sessionId, 'completed']]);

  const job = await leave('timed-question');
  while (!now.chats[0]?.waiting) now = await news(now.seen);
  assert.deepEqual(states(now), [[sessionId, 'answer']]);
  const { left, timeoutMs } = now.chats[0];
  assert.equal(timeoutMs, 45000);
  assert.ok(left > timeoutMs - 10000 && left <= timeoutMs, '还剩多少时间：' + left);
  await delay(20);
  assert.ok((await a.open({ sessionId })).approvals[0].left < left, '晚一点打开窗口，剩下的时间也要跟着少');
  const answered = news(now.seen);
  await a.request('interrupt', job);
  assert.deepEqual((await answered).chats, [], '自己按停的不用再说');
  const untimed = await leave('questions');
  now = await news();
  while (!now.chats[0]?.waiting) now = await news(now.seen);
  assert.deepEqual(states(now), [[sessionId, 'answer']]);
  for (const card of [now.chats[0], (await a.open({ sessionId })).approvals[0]]) {
    assert.equal(card.left, undefined);
    assert.equal(card.timeoutMs, undefined);
  }
  const watch = await a.request('watch', untimed);
  await a.request('interrupt', untimed);
  const done = parse(await watch.text()).at(-1);
  assert.equal(done.event, 'done');
  assert.deepEqual(done.data.approvals, []);
  assert.equal(done.data.messages.at(-1).status, 'interrupted');
});

test('普通提问只用原生期限，未指定时等到作答、跳过或停止，权限仍按时拒绝', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  const active = { controller: new AbortController(), approvals: new Map() };
  const ask = params => waitForDecision(active, { kind: 'item/tool/requestUserInput',
    params: { questions: [{ id: 'q', question: '选什么颜色？' }], ...params } }, () => {});
  const pending = () => [...active.approvals.values()].map(a => a.view);
  const plain = ask({ autoResolutionMs: null, isBlocking: true });
  const skip = ask({ isBlocking: false });
  const timed = ask({ autoResolutionMs: 9000 });
  const long = ask({ autoResolutionMs: 600000 });
  const approval = waitForDecision(active, { kind: 'item/commandExecution/requestApproval', params: {} }, () => {});
  const [a, b, c, d, e] = pending();
  assert.equal(a.left, undefined);
  assert.equal(b.left, undefined);
  assert.equal(c.timeoutMs, 9000);
  assert.equal(e.left, approvalTimeoutMs);
  assert.equal(approvalTimeoutMs, 300000);
  t.mock.timers.tick(8999);
  assert.equal(c.left, 1);
  assert.equal(pending().length, 5);
  t.mock.timers.tick(1);
  assert.equal(await timed, 'decline');
  t.mock.timers.tick(approvalTimeoutMs - 9000);
  assert.equal(await approval, 'decline');
  assert.equal(d.left, 300000);
  t.mock.timers.tick(300000);
  assert.equal(await long, 'decline');
  assert.deepEqual(pending(), [a, b]);
  decide(active, { approvalId: a.approvalId, decision: 'accept', answers: ['蓝色'] });
  decide(active, { approvalId: b.approvalId, decision: 'decline' });
  assert.deepEqual(await plain, { decision: 'accept', answers: ['蓝色'] });
  assert.equal(await skip, 'decline');
  assert.equal(await ask({ autoResolutionMs: 0 }), 'decline');
  const stopped = ask({});
  active.controller.abort();
  assert.equal(await stopped, 'decline');
  assert.equal(pending().length, 0);
});

test('悬浮球带着作品，看过的、收起来的、别人的都不提', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-home-test-'));
  const chats = new Chats(dir);
  t.after(async () => { chats.close(); await rm(dir, { recursive: true, force: true }); });
  const end = (owner, title, status) => {
    const chat = Object.assign(chats.create(owner), { title, unread: status, messages: [
      { role: 'user', text: '画一张', media: [{ name: '参考.png' }] },
      { role: 'assistant', text: '好了', status, media: [{ name: title + '.html' }] },
    ] });
    chats.put(chat);
    return chat;
  };
  const star = end('a', '星图', 'completed'), rain = end('a', '雨声', 'completed');
  end('a', '半成品', 'failed');
  end('b', '别人的', 'completed');
  const media = () => Object.fromEntries(chats.news('a').map(row => [row.title, row.media.map(file => file.name)]));
  assert.deepEqual(media(), { 星图: ['星图.html'], 雨声: ['雨声.html'], 半成品: [] }, '没做完的不拿草稿当作品');
  chats.read(star);
  await chats.organize(rain, { archived: true });
  assert.deepEqual(media(), { 半成品: [] });
});

test('权限保存到会话，自动审查转给用户的请求不能静默放行，刷新、并发批准与拒绝互不覆盖', async t => {
  const app = await fixture(t);
  const a = app.client(), b = app.client();
  const { sessionId, permission } = await a.open();
  assert.equal(permission, 'full');
  assert.equal((await a.request('sessions', { sessionId, permission:'root' })).status, 400);
  assert.equal((await a.open({ sessionId, permission:'approve' })).permission, 'approve');
  const job = { sessionId, requestId:id(), text:'approvals' };
  const original = await a.request('turns',job);
  await app.first;
  const state = await a.open({ sessionId });
  assert.equal(state.approvals.length, 2);
  assert.equal(state.messages[1].runtime.reviewer, 'approve');
  assert.deepEqual(state.messages[1].progress, ['正在准备文件']);
  const watch = await a.request('watch', job);
  assert.equal((await a.request('sessions', {sessionId,permission:'full'})).status,409);
  const one = { sessionId, approvalId:state.approvals[0].approvalId, decision:'decline' };
  assert.equal((await b.request('approve',one)).status,404);
  assert.equal((await a.request('approve',one)).status,200);
  assert.equal((await a.request('approve',one)).status,409);
  assert.equal((await a.open({ sessionId })).approvals.length,1);
  assert.equal((await a.request('approve', { ...one, approvalId:state.approvals[1].approvalId, decision:'accept' })).status,200);
  for (const result of [original, watch]) {
    const events = parse(await result.text());
    assert.equal(events.at(-1).data.messages.at(-1).text,'decline,accept');
    assert.equal(events.filter(e => e.event === 'approvalClosed').length,2);
    assert.deepEqual(events.at(-1).data.approvals, []);
  }
  await app.restart();
  assert.equal((await a.open({sessionId})).permission,'approve');
});

test('待回答问题可继续，空答案拒绝提交，中断时清理尚未处理的批准', async t => {
  const app = await fixture(t);
  const a = app.client();
  const { sessionId } = await a.open({permission:'ask'});
  const turn = await a.request('turns',{sessionId, requestId:id(), text:'questions'});
  await app.first;
  const { approvals } = await a.open({sessionId});
  const body = {sessionId, approvalId:approvals[0].approvalId, decision:'accept'};
  assert.deepEqual(approvals[0].questions[0].options, ['湖蓝', '草绿']);
  assert.deepEqual(approvals[0].questions[0].hints, ['推荐 · 像夏天的海', '']);
  assert.equal((await a.request('approve',body)).status,400);
  assert.equal((await a.request('approve',{...body,answers:['青蓝']})).status,200);
  assert.match(parse(await turn.text()).at(-1).data.messages[1].text,/青蓝/);
  const requestId = id();
  const next = await a.request('turns',{sessionId, requestId, text:'approvals'});
  await a.request('interrupt',{sessionId,requestId});
  const result = parse(await next.text()).at(-1).data;
  assert.equal(result.messages.at(-1).status,'interrupted');
  assert.deepEqual(result.approvals, []);
});

test('原生提问按同轮提交回执收尾，恢复正文且不重放请求', { timeout: 20000 }, async t => {
  const final = text => ({ type: 'agentMessage', phase: 'final_answer', text });
  const previous = turn => [{ ...turn, id: 'old', items: [turn.items[0], final('其他回答')] }];
  const indexing = turn => [{ ...turn, status: 'inProgress' }];
  for (const sample of [
    { name: '计划模式的历史没有 agentMessage', plan: true, receipt: true },
    { name: '普通模式的历史保留空 final_answer', history: final(''), receipt: true },
    { name: '流缺失时只恢复同轮的最终正文', history: final('原生答复'), text: '原生答复' },
    { name: '已流式交付的正文不重复', live: final('流式答复'), history: final('流式答复'), text: '流式答复' },
    { name: '索引初次为空，复查确认空答', first: () => [], reads: 2, history: final(''), receipt: true },
    { name: '初次仍是上一轮，复查恢复本轮正文', first: previous, reads: 2,
      history: final('本轮答复'), text: '本轮答复' },
    { name: '本轮索引仍在写入，复查确认已完成', first: indexing, reads: 2, receipt: true },
    { name: '两次均是上一轮，禁止串答', first: previous, second: previous, reads: 2 },
    { name: '复查时读取失败，禁止当作空答成功', first: () => [], second: () => { throw Error('offline'); }, reads: 2 },
    { name: '已有流式正文时不复查旧索引', first: previous, live: final('流式答复'), text: '流式答复' },
    { name: '索引写入期间发现 clientId 不符，不复查', first: indexing, mismatch: true },
    { name: '跳过提问', skip: true },
    { name: '原生请求在用户提交前失效', expired: true },
    { name: '无关请求的 resolved 不算回执', unrelated: true },
    { name: '原生读取失败', unavailable: true },
    { name: '用户消息标识不符', mismatch: true, history: final('其他回答') },
    { name: '作答后仍有工具失败', live: { id: 'read', type: 'commandExecution',
      command: 'exit 1', status: 'failed', exitCode: 1 } },
    { name: '中断', status: 'interrupted' },
    { name: '上游失败', status: 'failed' },
  ]) await t.test(sample.name, async t => {
    // Exercise the actual JSON-RPC, approval, SSE, persistence and hydration
    // paths. Only the App Server process is replaced by protocol fixtures.
    const client = new CodexClient({});
    const threadId = id(), turnId = id(), started = Promise.withResolvers(), sent = Promise.withResolvers();
    let runs = 0, reads = 0, turn;
    client.child = { stdin: { end() {} }, exitCode: 0 };
    client.ready = async () => {};
    client.startThread = async () => threadId;
    client.savedThreads = async () => [];
    client.send = message => sent.resolve(message);
    client.rpc = async (method, params) => {
      if (method === 'thread/unsubscribe') return;
      assert.equal(params.threadId, threadId);
      if (method === 'thread/turns/list') {
        reads++;
        if (sample.unavailable) throw Error('offline');
        if (reads === 1 && sample.first) return { data: sample.first(turn) };
        if (reads === 2 && sample.second) return { data: sample.second(turn) };
        return { data: [turn] };
      }
      assert.equal(method, 'turn/start');
      runs++;
      const user = { type: 'userMessage', content: params.input, clientId: sample.mismatch ? id() : params.clientUserMessageId };
      turn = { id: turnId, status: sample.status || 'completed', items: [user, ...(sample.history ? [sample.history] : [])] };
      started.resolve();
      return { turn };
    };
    const api = (await fixture(t, {}, client)).client();
    const { sessionId } = await api.open();
    const job = { sessionId, requestId: id(), plan: sample.plan, text: '只提问，不输出普通文字' };
    const stream = await api.request('turns', job);
    await started.promise;
    const notify = (method, params, id) => client.receive({ method, id, params: { threadId, turnId, ...params } });
    notify('item/tool/requestUserInput', { questions: [{ id: 'color', question: '选什么颜色？' }] }, 0);
    const { approvals } = await api.open({ sessionId });
    assert.equal(approvals.length, 1);
    const body = { sessionId, approvalId: approvals[0].approvalId, decision: sample.skip ? 'decline' : 'accept', answers: ['青蓝'] };
    if (sample.expired) notify('serverRequest/resolved', { requestId: 0 });
    assert.equal((await api.request('approve', body)).status, sample.expired ? 409 : 200);
    const answers = sample.expired || sample.skip ? {} : { color: { answers: ['青蓝'] } };
    assert.deepEqual(await sent.promise, { id: 0, result: { answers } });
    if (!sample.expired) notify('serverRequest/resolved', { requestId: sample.unrelated ? 1 : 0 });
    if (sample.live) notify('item/completed', { item: sample.live });
    notify('turn/completed', { turn: { id: turn.id, status: turn.status } });
    const events = parse(await stream.text());
    assert.equal(events.at(-1).event, 'done');
    assert.equal(events.filter(e => e.event === 'approvalClosed').length, 1);
    assert.equal(reads, sample.reads ?? (sample.expired || sample.skip || sample.unrelated || sample.status ? 0 : 1));
    const replay = (await api.turn(job)).at(-1).data;
    for (const state of [events.at(-1).data, replay, await api.open({ sessionId })]) {
      assert.deepEqual(state.approvals, []);
      const reply = state.messages.at(-1);
      assert.equal(reply.text, sample.text || '');
      assert.equal(reply.status, sample.receipt || sample.text ? 'completed' : sample.status || 'failed');
      if (sample.receipt) assert.equal(reply.note, '已提交答案');
      else if (sample.text) assert.equal(reply.note, undefined);
      else assert.doesNotMatch(reply.note, /已提交答案/);
      assert.doesNotMatch(JSON.stringify(reply), /青蓝|其他回答/);
    }
    assert.equal(runs, 1);
  });
});

test('网页上传文件、生成 HTML、预览隔离、中文下载、重读与跨会话校验', async t => {
  const app = await fixture(t);
  const a = app.client(), b = app.client();
  const { sessionId } = await a.open();
  const attachment = { filename:'素材.txt', dataUrl:'data:text/plain;base64,' + Buffer.from('暮色').toString('base64') };
  const job = { sessionId, requestId:id(), text:'document', attachments:[attachment] };
  for (const filename of ['../escape.txt','a\\b.txt','..','CON.txt','x.exe','.env','a:b.md']) {
    assert.equal((await a.request('turns', { ...job, attachments:[{...attachment,filename}] })).status,400);
  }
  const events = await a.turn(job);
  const [input, output] = events.at(-1).data.messages;
  assert.equal(input.media[0].kind,'attachment');
  assert.equal(output.media.length,1);
  const file = output.media[0];
  assert.equal(file.kind,'file');
  assert.equal(file.relativePath,'outputs/成品 1.html');
  const expected = '<!doctype html><title>成品</title>暮色';
  const page = await a.get(file.url);
  assert.match(page.headers.get('content-type'),/^text\/html/);
  assert.match(page.headers.get('content-security-policy'), /sandbox allow-scripts; default-src 'none'/);
  assert.doesNotMatch(page.headers.get('content-security-policy'), /allow-same-origin/);
  assert.equal(await page.text(),expected);
  const download = await a.get(file.url+'?download');
  assert.match(download.headers.get('content-disposition'),/filename\*=UTF-8''%E6%88%90%E5%93%81%201.html/);
  assert.equal(await download.text(),expected);
  assert.equal((await b.get(file.url)).status,404);
  const read = async current => (await a.turn({sessionId:current,requestId:id(),text:'read-back'})).at(-1).data.messages.at(-1);
  const round2 = await read(sessionId);
  assert.equal(round2.text,expected);
  assert.equal(round2.media.length,0);
  assert.equal((await read((await a.open({new:true})).sessionId)).text,'无文件');
  assert.equal((await a.request('remove',{sessionId})).status,200);
  assert.equal((await a.get(file.url)).status,404);
  await assert.rejects(access(path.join(app.dir,'work',sessionId)),{code:'ENOENT'});
});

test('卡片封面和预览用同一套隔离，上传的网页不运行，别人打不开', async t => {
  const app = await fixture(t);
  const a = app.client(), b = app.client();
  const { sessionId } = await a.open();
  const upload = (filename, text) => ({ filename, dataUrl:'data:text/plain;base64,' + Buffer.from(text).toString('base64') });
  const attachments = [upload('素材.txt','暮色'), upload('网页.html','<script></script>'), upload('星.svg','<svg/>')];
  const [input, output] = (await a.turn({ sessionId, requestId:id(), text:'document', attachments })).at(-1).data.messages;
  const { url } = output.media[0];
  const page = await a.get(url), cover = await a.get(url+'?cover'), body = await cover.text();
  assert.match(cover.headers.get('content-type'),/^text\/html/);
  assert.equal(cover.headers.get('content-security-policy'),page.headers.get('content-security-policy'));
  assert.equal(Number(cover.headers.get('content-length')),Buffer.byteLength(body));
  assert.match(body,/^<!doctype html><script>/,'脚本排到 doctype 前面，整页会按旧规矩排版');
  assert.equal(body.replace(/<script>[^]*<\/script>/,''),await page.text());
  assert.equal((await b.get(url+'?cover')).status,404);
  const [, html, svg] = await Promise.all(input.media.map(file => a.get(file.url+'?cover')));
  assert.match(html.headers.get('content-disposition'),/^attachment/);
  assert.equal(svg.headers.get('content-type'),'image/svg+xml');
  assert.doesNotMatch(svg.headers.get('content-security-policy'),/script/);
});

test('额度耗尽时保留未完成下载，刷新不额外请求模型，继续后产生新的独立可预览版本', async t => {
  const app = await fixture(t);
  const a = app.client();
  const {sessionId} = await a.open();
  const job = {sessionId, requestId:id(), text:'credits'};
  const reply = (await a.turn(job)).at(-1).data.messages.at(-1);
  assert.equal(reply.status,'failed');
  assert.match(reply.note,/额度不足/);
  assert.equal(reply.media[0].draft,true);
  assert.ok(reply.startedAt > 0);
  const old = reply.media[0].url;
  const file = await a.get(old);
  assert.match(file.headers.get('content-disposition'),/^attachment/);
  assert.equal(await file.text(),'<svg>');
  assert.match((await a.get(old+'?cover')).headers.get('content-disposition'),/^attachment/);
  await app.restart();
  const replay = (await a.turn(job)).at(-1).data.messages.at(-1);
  assert.equal(replay.media[0].url,old);
  assert.equal(app.calls(),1);
  const final = (await a.turn({sessionId,requestId:id(),text:'finish'})).at(-1).data.messages.at(-1);
  assert.equal(final.status,'completed');
  assert.equal(final.media.length,1);
  assert.equal(final.media[0].draft,undefined);
  const page = await a.get(final.media[0].url);
  assert.match(page.headers.get('content-type'),/^text\/html/);
  assert.equal(await page.text(),'<svg></svg>');
  assert.equal(await (await a.get(old)).text(),'<svg>');
});

test('主动继续可交付已写完的草稿，跨重启与再次失败仍可用，拒绝过期请求和无关链接', async t => {
  const app = await fixture(t);
  const a = app.client();
  const {sessionId} = await a.open();
  const turn = async (text, continueDraft) =>
    (await a.turn({sessionId, requestId:id(), text, continueDraft})).at(-1).data.messages.at(-1);
  const first = await turn('ready-before-interruption');
  assert.equal(first.media.length,2);
  const old = first.media.find(f => f.title.endsWith('html'));
  assert.equal(old.draft,true);
  const retry = await turn('fail', first.id);
  assert.equal(retry.draftFrom,first.id);
  assert.equal(retry.media.length,0);
  await app.restart();
  const stale = {sessionId, requestId:id(), text:'deliver-existing', continueDraft:first.id};
  assert.equal((await a.request('turns',stale)).status,409);
  assert.equal((await a.request('turns',{...stale,continueDraft:retry.id,plan:true})).status,409);
  const final = await turn('deliver-existing',retry.id);
  assert.equal(final.status,'completed');
  assert.equal(final.media.length,1);
  const [file] = final.media;
  assert.equal(file.title,old.title);
  assert.notEqual(file.name,old.name);
  assert.equal(file.draft,undefined);
  assert.match((await a.get(old.url)).headers.get('content-disposition'),/^attachment/);
  assert.equal(await (await a.get(file.url)).text(),'<p>完成</p>');
  assert.equal((await a.request('turns',{...stale,continueDraft:final.id})).status,409);
  assert.equal((await turn('deliver-existing')).media.length,0);
});

test('继续时未改写的交付物必须与本会话草稿逐字节相同', async t => {
  const app = await fixture(t);
  const a = app.client();
  const {sessionId} = await a.open();
  const first = (await a.turn({sessionId, requestId:id(), text:'ready-before-interruption'})).at(-1).data.messages.at(-1);
  await writeFile(path.join(app.dir,'work',sessionId,'outputs','成品 1.html'), '<p>变更</p>');
  const final = (await a.turn({sessionId, requestId:id(), text:'deliver-existing',continueDraft:first.id})).at(-1).data.messages.at(-1);
  assert.equal(final.media.length,0);
  assert.match(final.note,/未附上/);
});

test('进程占用会话工作目录时仍能删除内容并撤销下载，重启后回收空目录', async t => {
  const app = await fixture(t);
  const a = app.client();
  const { sessionId } = await a.open();
  const events = await a.turn({ sessionId, requestId: id(), text: 'credits' });
  const file = events.at(-1).data.messages.at(-1).media[0];
  const cwd = path.join(app.dir, 'work', sessionId);
  const child = spawn(process.execPath, ['-e', 'process.stdin.resume(); console.log("ready")'], {
    cwd, stdio: 'pipe', windowsHide: true,
  });
  const closed = once(child, 'close');
  try {
    await once(child.stdout, 'data');
    assert.equal((await a.request('remove', { sessionId })).status, 200);
    assert.equal((await a.request('sessions', { sessionId })).status, 404);
    assert.equal((await a.get(file.url)).status, 404);
    if (process.platform === 'win32') assert.deepEqual(await readdir(cwd), []);
    assert.equal(child.exitCode, null);
  } finally {
    child.stdin.end();
    await closed;
  }
  await app.restart();
  for (let i = 0; i < 50 && await access(cwd).then(() => true, () => false); i++) await delay(20);
  await assert.rejects(access(cwd), { code: 'ENOENT' });
});

test('延迟回收只能移除原空目录，保留后来写入的文件和同名替换目录', async t => {
  const app = await fixture(t);
  const sessionId = id();
  const cwd = path.join(app.dir, 'work', sessionId);
  await mkdir(cwd, { recursive: true });
  const stat = await lstat(cwd, { bigint: true });
  const identity = [stat.dev, stat.ino, stat.birthtimeNs].join(':');
  const file = path.join(cwd, '后来添加.txt');
  await writeFile(file, '保留');
  await finishEmptyDirectory(app, sessionId, identity);
  assert.equal(await readFile(file, 'utf8'), '保留');
  await rm(file);
  await finishEmptyDirectory(app, sessionId, 'another-directory');
  assert.deepEqual(await readdir(cwd), []);
  await finishEmptyDirectory(app, sessionId, identity);
  await assert.rejects(access(cwd), { code: 'ENOENT' });
});

test('删除对话不误删用户指定的工作目录，拒绝沿着目录链接写入或删除别处文件', async t => {
  const shared = await mkdtemp(path.join(os.tmpdir(),'starry-shared-'));
  t.after(()=>rm(shared,{recursive:true,force:true}));
  const keep = path.join(shared,'已有文件.txt');
  await writeFile(keep,'保留');
  const a = (await fixture(t,{workspace:shared,sharedWorkspace:true})).client();
  const {sessionId} = await a.open();
  await a.turn({sessionId,requestId:id(),text:'hello'});
  assert.equal((await a.request('remove',{sessionId})).status,200);
  assert.equal(await readFile(keep,'utf8'),'保留');
  const app = await fixture(t), b = app.client();
  const {sessionId:other} = await b.open();
  await mkdir(path.join(app.dir,'work'),{recursive:true});
  await symlink(shared,path.join(app.dir,'work',other),process.platform === 'win32' ? 'junction' : 'dir');
  const result = (await b.turn({sessionId:other,requestId:id(),text:'hello'})).at(-1).data.messages.at(-1);
  assert.equal(result.status,'failed');
  assert.equal(app.calls(),0);
  assert.equal((await b.request('remove',{sessionId:other})).status,500);
  assert.equal(await readFile(keep,'utf8'),'保留');
});
