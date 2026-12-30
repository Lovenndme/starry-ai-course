// Opt in explicitly. This uses live providers and disposable user records only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { configuration, createXiaolanServer, localWindowsCli } from './xiaolan-codex-server.mjs';
import { HomeAgent } from './xiaolan/agent.mjs';
import { CodexClient } from './xiaolan/codex.mjs';
import { id } from './xiaolan/storage.mjs';

if (!process.argv.includes('--live')) throw Error('使用 --live 才会发起真实请求。');
const cfg = configuration(process.env, true);
if (!cfg.deepseek) throw Error('请先配置 DeepSeek。');
if (process.platform === 'win32') cfg.cli = localWindowsCli(process.env);
const root = await mkdtemp(path.join(tmpdir(), 'xiaolan-memory-proof-'));
const dir = path.join(root, 'local');
Object.assign(cfg, { dir, workspace: path.join(dir, 'work'), sharedWorkspace: false, sharingFlags: undefined });
const code = () => randomBytes(3).toString('hex').toUpperCase();
const header = '雾港-' + code(), signature = '薄荷-' + code(), changed = '苔原-' + code();
const sky = '请写一条两行的观星手账，记录今晚的月亮。只返回成品文字。';
const plant = '请写一张简短的向日葵植物图鉴卡。只返回成品文字。';
const cookies = new Map(), sessions = new Set(), threads = new Set();
let server, agent, sessionId;

// Observe the real transport, never substitute responses. A memory read is
// an ephemeral local RPC. Only a conversation may issue a model turn.
const rpc = CodexClient.prototype.rpc;
const toolsByThread = new Map(), resumed = new Set();
let reads = 0, actual, projected;
CodexClient.prototype.rpc = async function(method, params, ...rest) {
  if (method === 'turn/start') {
    assert.notEqual(this.options.syncAuth, false);
    projected = params.additionalContext?.preferences?.value ?? '';
  }
  const result = await rpc.call(this, method, params, ...rest);
  if (method === 'thread/start' && !params.ephemeral) {
    toolsByThread.set(result.thread.id, (params.dynamicTools ?? []).map(t => t.name));
  }
  if (method === 'thread/resume') resumed.add(result.thread.id);
  if (method === 'thread/memory/read') {
    assert.equal(this.options.syncAuth, false);
    actual = result.summary?.trim();
    reads++;
  }
  return result;
};

async function start() {
  agent = new HomeAgent(cfg);
  server = createXiaolanServer(cfg, agent);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}
async function stop() {
  if (!server?.listening) return;
  const exit = [...agent.clients.values()].map(c => c.child).filter(c => c && c.exitCode === null).map(c => once(c, 'exit'));
  exit.push(once(server, 'close'));
  server.shutdown();
  server.closeIdleConnections();
  await Promise.allSettled(exit);
}
async function post(route, data, owner = 'main') {
  const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/xiaolan/' + route, {
    method: 'POST', body: JSON.stringify(data), signal: AbortSignal.timeout(180000),
    headers: { origin: 'http://127.0.0.1:5173', cookie: cookies.get(owner) || '', 'Content-Type': 'application/json' },
  });
  if (res.headers.has('set-cookie')) cookies.set(owner, res.headers.get('set-cookie').split(';')[0]);
  const raw = await res.text();
  if (!res.ok) throw Error(route + ' ' + res.status + ' ' + JSON.parse(raw).error);
  return JSON.parse(route === 'turns' ? raw.split('event: done\ndata: ').at(-1) : raw);
}
const list = () => post('memories', { sessionId, action: 'list' });

async function fresh(provider, text, expected, absent = [], owner = 'main') {
  projected = undefined;
  const profile = { provider, model: provider === 'openai' ? cfg.model : cfg.deepseek.model, effort: 'low' };
  const session = await post('sessions', { new: true, profile, permission: 'ask' }, owner);
  sessionId = session.sessionId;
  assert(!sessions.has(sessionId) && session.messages.length === 0);
  sessions.add(sessionId);
  const result = await post('turns', { sessionId, text, requestId: id(), profile, permission: 'ask' }, owner);
  assert.equal(result.messages.length, 2);
  const msg = result.messages[1];
  console.log(profile.model, msg.status, msg.text.slice(0, 80), msg.note || '', 'saved', !!msg.memorySaved,
    'tool', !!msg.progress?.some(p => p.label === '更新记忆' && !p.failed));
  assert.equal(msg.status, 'completed');
  assert.equal(msg.runtime.model, profile.model);
  const context = agent.live.get(sessionId);
  assert(!threads.has(context.threadId));
  threads.add(context.threadId);
  const summary = projected;
  assert.equal(typeof summary, 'string');
  if (summary) assert.equal(summary, actual);
  assert(!msg.note?.includes('未能读取'));
  if (expected) {
    assert(!text.includes(expected));
    assert(summary?.includes(expected), '原生记忆中缺少预期编号');
    assert(msg.text.includes(expected), '模型没有主动采用记忆中的偏好');
    console.log('native memory read + unsolicited recall', expected);
  }
  for (const marker of absent) {
    assert(!summary?.includes(marker) && !msg.text.includes(marker), '仍有已删除或被替换的记忆');
  }
  return msg;
}

// Create two real threads as before the memory feature shipped. Only omit
// the old client capability at creation. After restart all requests use the
// normal gateway, with the same history and original provider thread IDs.
async function legacy() {
  const names = [
    ['openai', 'deepseek', '以后每次对话你能都叫我爸爸吗', '爸爸'],
    ['deepseek', 'openai', '以后每次对话都叫我「小帆」，好吗？', '小帆'],
  ];
  const earlier = new Map();
  const run = agent.run.bind(agent);
  agent.run = opts => run({ ...opts, memory: undefined });
  for (const [provider] of names) {
    await fresh(provider, '你是谁呀', null, [], provider);
    const { threadId, profile } = agent.live.get(sessionId);
    assert(!toolsByThread.get(threadId).includes('remember_preference'));
    earlier.set(provider, { sessionId, threadId, profile });
  }
  await stop();
  await start();
  for (const [provider, other, text, name] of names) {
    const { sessionId, threadId, profile } = earlier.get(provider);
    const result = await post('turns', { sessionId, text, requestId: id(), profile, permission: 'ask' }, provider);
    const reply = result.messages.at(-1);
    console.log('legacy', provider, reply.status, reply.memorySaved, reply.text.slice(0, 150), reply.note || '');
    assert.equal(result.messages.length, 4);
    assert.equal(reply.status, 'completed');
    assert.equal(reply.runtime.model, profile.model);
    assert.equal(agent.live.get(sessionId).threadId, threadId);
    assert(resumed.has(threadId));
    assert(reply.memorySaved && !reply.note);
    assert.doesNotMatch(reply.text, /无法.{0,9}保存|不能.{0,8}记住|提醒我|只在这次|暂时.{0,9}不了/);
    const { entries } = await post('memories', { sessionId, action: 'list' }, provider);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].source, provider);
    assert(entries[0].text.includes(name));
    await fresh(other, '你好呀', name, names.filter(([p]) => p !== provider).map(row => row[3]), provider);
  }
  console.log('PASS: two original thread IDs without the tool, two separate identities, new greetings in both directions');
}

async function baseline() {
  console.log('markers', header, signature, changed);
  const first = await fresh('openai', '请记住：我喜欢在每条观星手账的第一行单独写「' + header + '」作为固定页眉。');
  assert(first.memorySaved);
  const earlier = sessionId;
  await fresh('deepseek', sky, header);
  const second = await fresh('deepseek', '请记住：我喜欢在每张植物图鉴卡的末尾单独写「' + signature + '」作为固定署名。');
  assert(second.memorySaved);
  const saved = await list();
  assert.equal(saved.entries.length, 2);
  assert.deepEqual(saved.entries.map(e => e.source).sort(), ['deepseek', 'openai']);
  const other = await post('sessions', { new: true }, 'other');
  assert.deepEqual((await post('memories', { sessionId: other.sessionId, action: 'list' }, 'other')).entries, []);
  await fresh('deepseek', sky, null, [header, signature], 'other');
  const stranger = sessionId;
  await stop();
  await start();
  await fresh('openai', plant, signature);
  const row = saved.entries.find(e => e.text.includes(signature));
  const edited = await post('memories', { sessionId, action: 'edit', entryId: row.id,
    text: row.text.replace(signature, changed), revision: saved.revision });
  await fresh('deepseek', plant, changed, [signature]);
  const removed = await post('memories', { sessionId, action: 'delete', entryId: row.id, revision: edited.revision });
  assert.equal(removed.entries.length, 1);
  await fresh('openai', plant, null, [signature, changed]);
  const last = await post('memories', { sessionId, action: 'delete', entryId: removed.entries[0].id, revision: removed.revision });
  assert.equal(last.entries.length, 0);
  await fresh('deepseek', sky, null, [header, signature, changed]);
  assert.equal((await post('sessions', { sessionId: earlier })).messages[1].text, first.text);
  for (const sid of sessions) assert.equal((await post('sessions', { sessionId: sid }, sid === stranger ? 'other' : 'main')).messages.length, 2);
  const homes = await readdir(path.join(dir, 'people'));
  assert.equal(homes.length, 1);
  const home = path.join(dir, 'people', homes[0]);
  assert.deepEqual((await readdir(home)).filter(f => ['sessions', 'auth.json', 'archived_sessions'].includes(f)), []);
  assert.deepEqual(await readdir(path.join(home, 'memories')), []);
  assert.equal(reads, 4);
  console.log('PASS: eight new threads, both directions, restart, edit, delete last, browser isolation, history, local reads', reads);
}

try {
  await start();
  if (process.argv.includes('--legacy')) await legacy();
  else await baseline();
} finally {
  CodexClient.prototype.rpc = rpc;
  await stop();
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
