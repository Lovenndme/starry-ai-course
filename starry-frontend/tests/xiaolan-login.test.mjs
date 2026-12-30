import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HomeAgent, userError } from '../scripts/xiaolan/agent.mjs';
import { CodexClient, launchOptions } from '../scripts/xiaolan/codex.mjs';
import { LocalLogin, loginRevision } from '../scripts/xiaolan/local-login.mjs';
import { createXiaolanServer } from '../scripts/xiaolan-codex-server.mjs';
import { id } from '../scripts/xiaolan/storage.mjs';

const revoked = 'Your access token could not be refreshed because you have since logged out or signed in to another account. Please sign in again.';
const model = 'gpt-6.3-astra';

// Keep the real thread/turn lifecycle and error handling. Only replace the CLI
// transport, and use a disposable login marker, never the developer's profile.
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'starry-login-'));
  const file = path.join(dir, 'auth.json');
  const config = { mode: 'chatgpt', dir, workspace: path.join(dir, 'work'), model, reasoning: 'max',
    origins: [], deepseek: { model: 'deepseek-test', efforts: ['max'], key: 'test' } };
  const agent = new HomeAgent(config);
  agent.login = new LocalLogin(() => loginRevision(file));
  const clients = [], turns = [], starts = [], modelLists = [], checks = [];
  const account = { online: true };
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  t.after(async () => {
    resume.resolve();
    agent.close();
    await rm(dir, { recursive: true, force: true });
  });
  t.mock.method(CodexClient.prototype, 'connect', async function () {
    this.epoch++;
    clients.push(this);
  });
  t.mock.method(CodexClient.prototype, 'rpc', async function (method, params) {
    if (method === 'account/read') {
      checks.push(this);
      if (!account.online) throw Error('workspace routing discovery failed at private-id');
      return { account: { type: 'chatgpt' } };
    }
    if (method === 'model/list') {
      modelLists.push(this);
      return { data: [{ model, supportedReasoningEfforts: [{ reasoningEffort: 'max' }] }] };
    }
    if (method === 'thread/start' || method === 'thread/resume') {
      starts.push({ method, client: this });
      return { thread: { id: params.threadId || id(), ephemeral: false }, model: params.model, reasoningEffort: 'max',
        sandbox: { type: 'dangerFullAccess' }, approvalPolicy: 'never', approvalsReviewer: 'user' };
    }
    if (method === 'thread/turns/list') return { data: turns.filter(turn => turn.thread === params.threadId).reverse() };
    if (method === 'thread/list') return { data: [] };
    if (method === 'thread/inject_items') return {};
    assert.equal(method, 'turn/start');
    const text = params.input.at(-1).text;
    const turn = { id: id(), status: 'completed' };
    turns.push({ text, client: this, thread: params.threadId, id: turn.id, items: [
      { type: 'userMessage', clientId: params.clientUserMessageId, content: [{ type: 'text', text }] },
      { type: 'agentMessage', phase: 'final_answer', text: '收到' },
    ] });
    const send = (method, data) => this.receive({ method, params: { threadId: params.threadId, ...data } });
    send('turn/started', { turn });
    if (text === 'hold') { started.resolve(); await resume.promise; }
    if (text === 'revoked') send('error', { willRetry: false, error: { message: revoked + ' private-id' } });
    else {
      send('item/completed', { item: { type: 'agentMessage', phase: 'final_answer', text: '收到' } });
      send('turn/completed', { turn });
    }
    return { turn };
  });
  const send = (text, chat = 'chat', native) => agent.run({ id: chat, native, emit() {},
    messages: [{ id: id(), role: 'user', text, media: [] }], signal: AbortSignal.timeout(5000) });
  async function change() {
    await writeFile(file + '.new', 'same length');
    await rename(file + '.new', file);
  }
  return { config, agent, file, change, send, clients, starts, turns, modelLists, checks, account,
    started: started.promise, resume: resume.resolve };
}

test('普通终端启动读取本机 CA，证书或登录更换只更新 GPT，缺失时不降级且恢复后能重连', async t => {
  const f = await fixture(t);
  const { dir } = f.config;
  const file = path.join(dir, 'desktop CA.pem'), settings = path.join(dir, 'gpt-ca.json');
  const old = process.env;
  process.env = { ...old, SSL_CERT_FILE: 'python-bundle.pem' };
  delete process.env.CODEX_CA_CERTIFICATE;
  t.after(() => { process.env = old; });
  await writeFile(settings, JSON.stringify({ path: file }));
  await writeFile(file, 'first marker');
  const agent = new HomeAgent({ ...f.config, sourceCodexHome: dir, syncAuth: false });
  t.after(() => agent.close());
  const gpt = agent.client, ds = agent.clientFor('full', 'deepseek');
  const launch = await launchOptions(gpt.options);
  assert.equal(launch.env.CODEX_CA_CERTIFICATE, file);
  assert.equal(launch.env.SSL_CERT_FILE, undefined);
  assert.ok(!launch.args.join(' ').includes(file));
  assert.ok(launch.args.includes('shell_environment_policy.exclude=["CODEX_CA_CERTIFICATE"]'));
  for (const mode of ['api', 'deepseek']) {
    const { env } = await launchOptions({ ...ds.options, mode });
    assert.equal(env.CODEX_CA_CERTIFICATE, undefined);
    assert.equal(env.SSL_CERT_FILE, 'python-bundle.pem');
  }
  assert.equal(process.env.SSL_CERT_FILE, 'python-bundle.pem');
  await agent.ready();
  await f.change();
  const next = agent.client;
  assert.notEqual(next, gpt);
  assert.equal(next.options.codexCa, file);
  await writeFile(file + '.new', 'other marker');
  await rename(file + '.new', file);
  assert.notEqual(agent.client, next);
  await rm(file);
  await agent.ready('full', { localOnly: true });
  await assert.rejects(agent.ready(), error => /证书配置/.test(userError(error)));
  assert.equal(f.checks.length, 1);
  await writeFile(file, 'restored');
  await agent.ready();
  assert.equal(f.checks.length, 2);
  await writeFile(settings, '{"path":"relative.pem"}');
  await assert.rejects(agent.ready(), /local_ca_invalid/);
  process.env.CODEX_CA_CERTIFICATE = file;
  await agent.ready();
  assert.equal(agent.client.options.codexCa, file);
  assert.equal(agent.clientFor('full', 'deepseek'), ds);
});

test('工作区验证并发共享，失败后下次显式发送再验证，不会重放', async t => {
  const f = await fixture(t);
  f.account.online = false;
  await Promise.all([f.agent.ready(), f.agent.ready(), f.send('不应送达')].map(job =>
    assert.rejects(job, error => /工作区.*证书/.test(userError(error)))));
  assert.equal(f.checks.length, 1);
  assert.equal(f.starts.length, 0);
  await f.agent.models();
  assert.equal(f.checks.length, 1);
  f.account.online = true;
  await f.send('主动重试');
  assert.equal(f.checks.length, 2);
  assert.deepEqual(f.turns.map(turn => turn.text), ['主动重试']);
});

test('登录文件等长替换、注销和重新登录，下一轮按需重建连接与模型缓存，原会话只恢复一次', async t => {
  const f = await fixture(t);
  const native = {};
  await f.change();
  await f.agent.models();
  await f.send('first', 'chat', native);
  await f.send('second', 'chat', native);
  await f.agent.models();
  assert.equal(f.clients.length, 1);
  assert.equal(f.modelLists.length, 1);
  const first = f.agent.client;
  const oldQuota = f.agent.imageQuota;
  oldQuota.pauseUntil = Date.now() + 60000;
  await f.change();
  await f.send('third', 'chat', native);
  assert.notEqual(f.agent.client, first);
  assert.notEqual(f.agent.imageQuota, oldQuota);
  assert.equal(f.agent.imageQuota.pauseUntil, 0);
  assert.equal(first.starting, null);
  assert.equal(first.choices, null);
  assert.deepEqual(f.starts.map(x => x.method), ['thread/start', 'thread/resume']);
  assert.deepEqual(f.turns.map(x => x.text), ['first', 'second', 'third']);
  await f.agent.models();
  assert.equal(f.modelLists.length, 2);
  await rm(f.file);
  const signedOut = f.agent.client;
  signedOut.connect = async () => { throw Error('local_login'); };
  await assert.rejects(f.send('must not be dispatched'), error => /先在本机登录/.test(userError(error)));
  assert.equal(f.turns.length, 3);
  await f.change();
  await Promise.all([f.agent.ready(), f.agent.ready(), f.agent.models()]);
  assert.notEqual(f.agent.client, signedOut);
  assert.equal(f.clients.length, 3);
});

test('换号只更新个人模式的各权限连接，不触碰项目、DeepSeek 和其他正在生成的轮次', async t => {
  const f = await fixture(t);
  const project = new HomeAgent({ mode: 'api' });
  t.after(() => project.close());
  assert.equal(project.login, undefined);
  const deepseek = f.agent.clientFor('full', 'deepseek');
  const ask = f.agent.clientFor('ask'), approve = f.agent.clientFor('approve');
  const previous = f.agent.client;
  const pending = f.send('hold', 'old');
  await f.started;
  await f.change();
  await Promise.all([f.send('third', 'third'), f.send('fourth', 'fourth')]);
  assert.equal(f.clients.length, 2);
  assert.notEqual(f.agent.clientFor('ask'), ask);
  assert.notEqual(f.agent.clientFor('approve'), approve);
  assert.equal(f.agent.clientFor('full', 'deepseek'), deepseek);
  assert.equal(f.agent.login.draining.has(previous), true);
  assert.equal(previous.threads.size, 1);
  f.resume();
  await pending;
  assert.equal(f.agent.login.draining.size, 0);
  assert.equal(previous.starting, null);
  assert.equal(f.turns[1].client, f.turns[2].client);
  assert.notEqual(f.turns[0].client, f.turns[1].client);
});

test('无登录文件时也处理本次真实刷新错误，原请求不重放，下次主动发送重连', async t => {
  const f = await fixture(t);
  await assert.rejects(f.send('revoked'), error => {
    assert.match(userError(error), /登录.*确认当前账号.*重新发送/);
    assert.doesNotMatch(userError(error), /private-id|token/);
    return true;
  });
  assert.equal(f.turns.length, 1);
  await f.send('new message');
  assert.equal(f.clients.length, 2);
  assert.deepEqual(f.turns.map(x => x.text), ['revoked', 'new message']);
  assert.notEqual(f.turns[0].client, f.turns[1].client);
});

test('区分结构化 401、最终授权错误与暂时重试、限流、网络、停止和项目错误', async () => {
  for (const error of [{ message: 'token_revoked' }, { message: 'account id mismatch' }, { code: 'token_revoked' },
    { message: revoked }, { codexErrorInfo: 'unauthorized' },
    { codexErrorInfo: { responseStreamConnectionFailed: { httpStatusCode: 401 } } }]) {
    const client = new CodexClient({ mode: 'chatgpt' });
    client.rpc = async () => ({ turn: { id: 'turn' } });
    const work = client.run('t', [], { signal: AbortSignal.timeout(1000) });
    client.receive({ method: 'error', params: { threadId: 't', error, willRetry: true } });
    assert.ok(!client.loginRejected);
    client.receive({ method: 'turn/completed', params: { threadId: 't', turn: { status: 'failed', error } } });
    await assert.rejects(work, /local_login_changed/);
    assert.equal(client.loginRejected, true);
    client.close();
  }
  for (const mode of ['chatgpt', 'api', 'deepseek']) {
    const client = new CodexClient({ mode });
    for (const message of ['429', 'stream disconnected', 'interrupted', 'timeout', 'out of credits', 'file-4011']) {
      assert.equal(client.failure({ message }).message, message);
    }
    if (mode !== 'chatgpt') client.failure({ message: revoked });
    assert.ok(!client.loginRejected);
  }
});

test('DeepSeek 401 映射为 provider 授权错误，不冒充 ChatGPT 登录失效', () => {
  const client = new CodexClient({ mode: 'deepseek', provider: 'deepseek' });
  const error = client.failure({ message: '401 Unauthorized: Invalid token' });
  assert.equal(error.code, 'provider_unauthorized');
  assert.equal(error.provider, 'deepseek');
  assert.match(userError(error), /DeepSeek.*令牌无效/);
  assert.doesNotMatch(userError(error), /小蓝的登录已失效/);
});

async function gateway(f, exercise) {
  const server = createXiaolanServer(f.config, f.agent);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let cookie = '';
  const post = async (route, data = {}) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/xiaolan/' + route, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie },
      signal: AbortSignal.timeout(6000), body: JSON.stringify(data),
    });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    assert.equal(response.status, 200);
    if (!response.headers.get('content-type').includes('text/event-stream')) return response.json();
    const stream = await response.text();
    assert.doesNotMatch(stream, /private-id|token_revoked|access token|auth\.json/);
    return JSON.parse(stream.split('event: done\ndata: ').at(-1));
  };
  try {
    const { sessionId } = await post('sessions');
    await exercise((route, data) => post(route, { sessionId, ...data }));
  } finally {
    f.resume();
    const closed = once(server, 'close');
    server.shutdown();
    await closed;
  }
}

test('换号后 GPT 工作区发现失败，新对话、原生历史与 DeepSeek 仍可使用，恢复后接续 GPT', async t => {
  const f = await fixture(t);
  const gpt = { provider: 'openai', model, effort: 'max' };
  const ds = { provider: 'deepseek', model: f.config.deepseek.model, effort: 'max' };
  await gateway(f, async post => {
    assert.equal(f.checks.length, 0);
    await post('turns', { requestId: id(), text: '第一轮' });
    assert.equal(f.checks.length, 1);
    await f.change();
    f.account.online = false;
    const mixed = await post('sessions', { profile: ds });
    assert.deepEqual(mixed.messages.map(x => x.text), ['第一轮', '收到']);
    assert.ok(mixed.models.some(item => item.provider === 'deepseek'));
    assert.ok(mixed.models.some(item => item.provider === 'openai'));
    const fresh = await post('sessions', { new: true });
    assert.deepEqual(fresh.messages, []);
    assert.notEqual(fresh.sessionId, mixed.sessionId);
    const changed = await post('sessions', { sessionId: fresh.sessionId, profile: ds });
    assert.deepEqual((await post('sessions', { new: true })).profile, changed.profile);
    assert.equal(f.clients.some(client => client.options.mode === 'deepseek'), false);
    assert.equal((await post('turns', { requestId: id(), text: '第二轮' })).messages.at(-1).status, 'completed');
    assert.equal(f.checks.length, 1);
    const restored = await post('sessions', { profile: gpt });
    assert.deepEqual(restored.messages.map(x => x.text), ['第一轮', '收到', '第二轮', '收到']);
    const failed = await post('turns', { requestId: id(), text: '不应送达' });
    assert.match(failed.messages.at(-1).note, /工作区.*证书/);
    assert.equal(f.checks.length, 2);
    f.account.online = true;
    await post('turns', { requestId: id(), text: '第三轮' });
    assert.deepEqual(f.turns.map(x => x.client.options.mode), ['chatgpt', 'deepseek', 'chatgpt']);
    assert.equal(f.turns[0].thread, f.turns[2].thread);
    assert.equal(f.starts.at(-1).method, 'thread/resume');
  });
});

test('网关公开授权提示，刷新、watch 和同一请求编号都不重放失败消息', async t => {
  const f = await fixture(t);
  await gateway(f, async post => {
    const request = { requestId: id(), text: 'revoked' };
    const failed = await post('turns', request);
    assert.equal(failed.messages.at(-1).status, 'failed');
    assert.match(failed.messages.at(-1).note, /登录.*重新发送/);
    await post('sessions');
    await post('watch', request);
    await post('turns', request);
    assert.equal(f.turns.length, 1);
    const next = await post('turns', { requestId: id(), text: 'retry' });
    assert.equal(next.messages.at(-1).status, 'completed');
    assert.equal(next.messages.at(-1).text, '收到');
    assert.equal(f.turns.length, 2);
    assert.notEqual(f.turns[0].client, f.turns[1].client);
  });
});

test('生成中换号保留本轮结果，队列只在用户确认继续后交给新连接', async t => {
  const f = await fixture(t);
  await gateway(f, async post => {
    const first = id(), next = id();
    const active = post('turns', { requestId: first, text: 'hold' });
    await Promise.race([f.started, active]);
    await post('queue', { requestId: first, id: next, text: 'queued' });
    await f.change();
    f.resume();
    const paused = await active;
    assert.equal(paused.messages.at(-1).status, 'completed');
    assert.match(paused.messages.at(-1).note, /排队消息已暂停/);
    assert.equal(paused.queue[0].id, next);
    assert.equal(f.turns.length, 1);
    const result = await post('turns', { requestId: next, resume: true });
    assert.equal(result.messages.at(-1).status, 'completed');
    assert.equal(result.queue.length, 0);
    assert.deepEqual(f.turns.map(x => x.text), ['hold', 'queued']);
    assert.notEqual(f.turns[0].client, f.turns[1].client);
  });
});
