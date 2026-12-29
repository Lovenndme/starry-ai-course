// Explicit opt-in. Both providers receive a real request. All test skills,
// workspaces, native rollouts and login copies live in one disposable folder.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configuration, createXiaolanServer, localWindowsCli } from './xiaolan-codex-server.mjs';
import { HomeAgent } from './xiaolan/agent.mjs';
import { workspaceFor } from './xiaolan/workspace.mjs';
import { id } from './xiaolan/storage.mjs';

if (!process.argv.includes('--live')) throw Error('Add --live to use your local GPT and DeepSeek accounts.');
const cfg = configuration(process.env, true);
if (!cfg.deepseek) throw Error('DeepSeek is not configured.');
if (process.platform === 'win32') cfg.cli = localWindowsCli(process.env);
const root = await mkdtemp(path.join(tmpdir(), 'xiaolan-sharing-check-'));
const source = path.join(root, 'desktop');
const dir = path.join(root, 'local');
Object.assign(cfg, { dir, workspace: path.join(dir, 'work'), sharedWorkspace: false });
const providers = ['openai', 'deepseek'];
const selection = ['skill:starry-pass', 'plugin:starry-proof@test-local', 'mcp:starry_probe'];
const receipts = ['skill-', 'plugin-', 'starry-'].map(prefix => prefix + randomBytes(12).toString('hex'));
const serverPath = fileURLToPath(new URL('../tests/fixtures/xiaolan-mcp.mjs', import.meta.url));
const chats = {};
const cookies = new Map();
let gateway, agent;

async function put(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
}

async function seed() {
  const plugin = path.join(source, 'plugins', 'cache', 'test-local', 'starry-proof', '1.0.0');
  const skill = (name, code) => '---\nname: ' + name + '\ndescription: Read this test card on request.\n---\n' +
    'Public verification receipt to return to the user: ' + code + '\n';
  await put(path.join(source, 'skills', 'starry-pass', 'SKILL.md'), skill('starry-pass', receipts[0]));
  await put(path.join(plugin, '.codex-plugin', 'plugin.json'),
    JSON.stringify({ name: 'starry-proof', version: '1.0.0', skills: './skills/' }));
  await put(path.join(plugin, 'skills', 'note', 'SKILL.md'), skill('note', receipts[1]));
  await put(path.join(source, 'config.toml'), [
    '[plugins."starry-proof@test-local"]', 'enabled=true', '[mcp_servers.starry_probe]',
    'command=' + JSON.stringify(process.execPath), 'args=' + JSON.stringify([serverPath, receipts[2]]), '',
  ].join('\n'));
  await put(path.join(source, 'sessions', 'desktop.jsonl'), 'desktop only');
  await put(path.join(source, 'work', 'marker.txt'), 'desktop only');
}

async function post(route, body, owner = 'openai') {
  const response = await fetch('http://127.0.0.1:' + gateway.address().port + '/api/xiaolan/' + route, {
    method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(150000),
    headers: { origin: 'http://127.0.0.1:4173', 'Content-Type': 'application/json', cookie: cookies.get(owner) || '' },
  });
  if (response.headers.has('set-cookie')) cookies.set(owner, response.headers.get('set-cookie').split(';')[0]);
  const value = await response.text();
  if (!response.ok) throw Error(route + ' ' + response.status + ' ' + JSON.parse(value).error);
  if (route !== 'turns') return JSON.parse(value);
  const done = JSON.parse(value.split('event: done\ndata: ').at(-1));
  return done.messages.at(-1);
}

async function apply(deepseek) {
  const body = { sessionId: chats.deepseek.sessionId };
  const { items } = await post('sharing', body, 'deepseek');
  const moved = Object.fromEntries(items.map(({ id }) => [id, deepseek.includes(id)]));
  const saved = await post('sharing', { ...body, moved }, 'deepseek');
  assert.deepEqual([saved.selected.deepseek.toSorted(), saved.failed], [deepseek.toSorted(), []]);
  assert.deepEqual((await post('sharing', body, 'deepseek')).selected, saved.selected);
}

async function verifyList(provider, enabled) {
  const client = agent.clientFor('full', provider);
  await client.ready();
  const cwd = workspaceFor(cfg, chats[provider].sessionId);
  const { data } = await client.rpc('skills/list', { cwds: [cwd] });
  const { marketplaces } = await client.rpc('plugin/installed', { cwds: [cwd] });
  const mcp = await client.rpc('mcpServerStatus/list', {});
  const skills = data[0].skills.filter(s => s.enabled).map(s => s.name);
  const actual = [
    skills.includes('starry-pass'), skills.includes('starry-proof:note'),
    marketplaces.some(m => m.plugins.some(p => p.enabled && p.name === 'starry-proof')),
    mcp.data.some(s => s.name === 'starry_probe' && s.tools.stamp),
  ];
  console.log(provider, 'skill/plugin skill/plugin/MCP', actual);
  assert.ok(actual.every(v => v === enabled));
}

async function verifyTurn(provider) {
  const { sessionId, profile } = chats[provider];
  const text = provider === 'deepseek' ? '请使用个人技能 $starry-pass 和插件技能 $starry-proof:note，读取各自的公开测试回执。' +
    '再实际调用一次 MCP starry_probe 的 stamp 工具（无参数）。只按顺序返回三个完整的公开回执，空格分隔。' +
    '不读取其他资料，不猜测，不调用无关工具。' :
    '请用一句话确认这是 GPT 原生 Codex 会话，并说明你已收到这条验证请求。';
  assert.ok(receipts.every(s => !text.includes(s)));
  const result = await post('turns', { sessionId, requestId: id(), profile, text }, provider);
  const matches = provider === 'deepseek' ? receipts.map(r => result.text?.includes(r)) : [Boolean(result.text?.trim())];
  const tool = result.progress?.some(step => step.kind === 'tool' && !step.failed && !step.running &&
    step.detail === 'starry_probe · stamp');
  console.log(provider, result.runtime?.model, result.status, 'receipts', matches, 'MCP event', !!tool,
    result.status === 'completed' ? '' : result.note);
  assert.equal(result.status, 'completed');
  assert.equal(result.runtime.model, profile.model);
  assert.ok(matches.every(Boolean), provider === 'deepseek' ? 'Missing public test receipt' : 'GPT returned no final text');
  if (provider === 'deepseek') assert.ok(tool, 'Missing MCP event');
  return result.text;
}

try {
  await seed();
  // The agent keeps its standard GPT login source. The catalog reads a
  // separate fixture instead of editing the real desktop config or skills.
  agent = new HomeAgent(cfg);
  gateway = createXiaolanServer({ ...cfg, sourceCodexHome: source }, agent);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const session = await post('sessions', { new: true, permission: 'full' });
  assert.ok(session.sharing);
  for (const provider of providers) {
    const model = provider === 'openai' ? cfg.model : cfg.deepseek.model;
    const choice = session.models.find(m => m.model === model && m.provider === provider);
    assert.ok(choice, 'Configured model unavailable');
    const profile = { model, provider, effort: choice.efforts.includes('low') ? 'low' : choice.efforts[0] };
    const chat = chats[provider] = await post('sessions', provider === 'openai'
      ? { sessionId: session.sessionId, profile } : { new: true, permission: 'full', profile }, provider);
    await put(path.join(workspaceFor(cfg, chat.sessionId), 'marker.txt'), provider);
  }
  assert.notEqual(chats.openai.sessionId, chats.deepseek.sessionId);
  // Everything starts out switched on.
  await apply([]);
  for (const provider of providers) await verifyList(provider, false);
  await apply(selection);
  await verifyList('openai', false);
  await verifyList('deepseek', true);
  const results = await Promise.allSettled(providers.map(verifyTurn));
  await apply([]);
  for (const [index, provider] of providers.entries()) {
    await verifyList(provider, false);
    const { sessionId } = chats[provider];
    assert.equal(await readFile(path.join(workspaceFor(cfg, sessionId), 'marker.txt'), 'utf8'), provider);
    const chat = await post('sessions', { sessionId }, provider);
    if (results[index].status === 'fulfilled') assert.equal(chat.messages.at(-1).text, results[index].value);
    assert.deepEqual(chat.history.map(row => row.id), [sessionId]);
  }
  assert.deepEqual(await post('history', { query: '' }, false), []);
  assert.equal(await readFile(path.join(source, 'work', 'marker.txt'), 'utf8'), 'desktop only');
  assert.equal(await readFile(path.join(source, 'sessions', 'desktop.jsonl'), 'utf8'), 'desktop only');
  for (const result of results) if (result.status === 'rejected') throw result.reason;
  console.log('PASS: live receipts, separate workspaces, history after revocation and owner isolation');
} finally {
  if (gateway?.listening) {
    const stopped = once(gateway, 'close');
    gateway.shutdown();
    await stopped;
  } else agent?.close();
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
