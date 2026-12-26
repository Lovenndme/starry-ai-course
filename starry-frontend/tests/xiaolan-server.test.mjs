import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { createXiaolanServer, configuration } from '../scripts/xiaolan-codex-server.mjs';
import { id, Chats, normalizeUpload } from '../scripts/xiaolan/storage.mjs';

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

async function fixture(t, options = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'starry-home-'));
  const cfg = { dir, model: 'gpt-test', mode: 'chatgpt', origins: [origin], ...options };
  let base, server, calls = 0;
  const first = Promise.withResolvers(), gate = Promise.withResolvers();
  const additions = [];
  const agent = {
    client: { ready: async () => {} },
    close() {}, release() {},
    async steer(sessionId, messageId, text) { additions.push({ sessionId, messageId, text }); },
    async run({ messages, emit, signal, save, load, permission, onApproval, cwd }) {
      calls++;
      const m = messages.at(-1);
      if (m.text === 'approvals') {
        emit('runtime', { model: 'gpt-test', effort: 'max', sandbox: 'workspaceWrite', reviewer: permission });
        emit('progress', '正在准备文件');
        const votes = ['A','B'].map(command => onApproval({ kind: 'item/commandExecution/requestApproval', params: { command } }));
        first.resolve();
        emit('delta', (await Promise.all(votes)).join(','));
        return;
      }
      if (m.text === 'questions') {
        const vote = onApproval({ kind: 'item/tool/requestUserInput', params: { questions: [{ id: 'q', question: '选什么颜色？' }] } });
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
      if (m.text === 'read-back') {
        emit('delta', await readFile(path.join(cwd, 'outputs', '成品 1.html'), 'utf8').catch(() => '无文件'));
        return;
      }
      if (m.text === 'credits') {
        await writeFile(path.join(cwd, 'outputs', '中断.html'), '<svg>');
        throw Error('Your workspace is out of credits. Add credits to continue.');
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
  for (const input of [{}, { text: ' '.repeat(4) }, { text: 'x'.repeat(8001) }, { attachments: [{}] },
    { attachments: [{ dataUrl: 'data:image/png;base64,ZmFrZQ==' }] }, { attachments: [{dataUrl}, {dataUrl}] }]) {
    assert.equal((await a.request('turns', { sessionId, requestId: id(), ...input })).status, 400);
  }
  assert.equal(app.calls(), 0);
  assert.equal((await a.open({sessionId})).messages.length, 0);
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
  app.resume();
  const events = parse(await response.text());
  const saved = [{ id: extra.id, text: extra.text }];
  assert.deepEqual(events.filter(e => e.event === 'snapshot').at(-1).data.messages[0].additions, saved);
  assert.deepEqual(events.at(-1).data.messages[0].additions, saved);
  assert.equal((await a.request('steer', extra)).status, 200);
  assert.equal((await a.request('steer', { ...extra, id: id() })).status, 409);
  assert.equal(app.calls(), 1);
  await app.restart();
  assert.deepEqual((await a.open({ sessionId })).messages[0].additions, saved);
});

test('停止与请求编号绑定，保留已收到的回复，下一条可立即发送', async t => {
  const app = await fixture(t);
  const a = app.client();
  const { sessionId } = await a.open();
  const job = { sessionId, text: 'wait', requestId: id() };
  const response = await a.request('turns', job);
  await app.first;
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
  assert.deepEqual(result[2].media, [{ ...original, kind: 'upload' }]);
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
  await assert.rejects(normalizeUpload(dataUrl.replace('image/png', 'image/jpeg')));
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
