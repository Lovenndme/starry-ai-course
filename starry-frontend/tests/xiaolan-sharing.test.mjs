import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { configuration, createXiaolanServer } from '../scripts/xiaolan-codex-server.mjs';
import { launchOptions } from '../scripts/xiaolan/codex.mjs';
import { DesktopSharing, sharingFlags } from '../scripts/xiaolan/sharing.mjs';
import { id } from '../scripts/xiaolan/storage.mjs';

const origin = 'http://127.0.0.1:5173';
const empty = { deepseek: [] };
const selection = { deepseek: ['skill:sky', 'plugin:print@demo', 'mcp:paper'] };
const market = path.join('plugins', 'cache', 'starry-shared');
const skill = path.join('skills', 'starry-shared', 'sky');
const read = file => readFile(file, 'utf8');
const put = async (file, content) => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
};

async function fixture(t) {
  const base = await mkdtemp(path.join(tmpdir(), 'starry-share-'));
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 4 }));
  const source = path.join(base, '桌面');
  const dir = path.join(base, '小蓝');
  const cfg = { dir, mode: 'chatgpt', model: 'gpt-test', sourceCodexHome: source, workspace: path.join(dir, 'work'),
    origins: [origin], deepseek: { model: 'deepseek-test', efforts: ['low'] }, sharingFlags };
  const gpt = path.join(dir, 'openai-codex-home'), ds = path.join(dir, 'codex-home');
  await mkdir(cfg.workspace, { recursive: true });
  const plugin = path.join(source, 'plugins', 'cache', 'demo', 'print', '1.10.0');
  const config = path.join(source, 'config.toml');
  await put(config, [
    '[[skills.config]]', 'enabled=false', 'path=' + JSON.stringify(path.join(source, 'skills', 'private', 'SKILL.md')),
    '[plugins."print@demo"]', 'enabled=true', '[plugins."other@demo"]', 'enabled=false',
    '[mcp_servers.paper]', 'command="node"', 'args=["paper.mjs"]',
    '[mcp_servers.private]', 'command="node"', 'env={ API_KEY="must-not-copy" }',
    '[mcp_servers.headers]', 'url="https://example.com"', 'http_headers={ Authorization="must-not-copy" }',
    '[mcp_servers.policy]', 'command="node"', 'enabled_tools=["allowed"]',
    '[mcp_servers.flag]', 'command="node"', 'args=["--token","must-not-copy"]',
    '[mcp_servers.url]', 'url="https://example.com/?token=must-not-copy"',
    '[mcp_servers.disabled]', 'enabled=false', 'command="node"',
    '[mcp_servers.bound]', 'command="node"', 'cwd=' + JSON.stringify(path.join(source, 'sessions')),
  ].join('\n'));
  await put(path.join(source, 'auth.json'), 'desktop-auth');
  await put(path.join(source, 'work', 'project.txt'), 'desktop-only');
  await put(path.join(source, 'sessions', 'chat.jsonl'), 'history');
  for (const s of ['sky','private','.system']) await put(path.join(source, 'skills', s, 'SKILL.md'), s);
  for (const f of ['.env','auth.json','history.jsonl','work/a.txt','db.sqlite','credentials.json']) {
    await put(path.join(source, 'skills', 'sky', f), 'private');
  }
  await put(path.join(source, 'skills', 'sky', 'assets', 'note.txt'), 'public');
  await put(path.join(plugin, '.codex-plugin', 'plugin.json'), JSON.stringify({
    name: 'print', skills: './skills/', mcpServers: './.mcp.json', hooks: './private', apps: './personal',
    interface: { displayName: 'Print' },
  }));
  await put(path.join(plugin, 'skills', 'draw', 'SKILL.md'), 'print');
  await put(path.join(plugin, 'skills', 'misc', 'private.txt'), 'private');
  await put(path.join(plugin, '.mcp.json'), JSON.stringify({ mcpServers: {
    ink: { command: 'node', args: ['ink.mjs'] }, unsafe: { command: 'node', env: { KEY: 'must-not-copy' } },
  } }));
  const sharing = new DesktopSharing(cfg);
  const view = async () => (await sharing.catalog()).view;
  const save = async selected => sharing.save({ revision: (await view()).revision, selected });
  return { base, cfg, source, dir, gpt, ds, plugin, config, sharing, view, save };
}

test('本机扩展默认不共享，返回的目录只含可展示字段，屏蔽私有配置与受限工具', async t => {
  const { view, dir, source } = await fixture(t);
  const data = await view();
  assert.deepEqual(data.selected, { deepseek: ['mcp:paper', 'plugin:print@demo', 'skill:sky'] });
  assert.deepEqual(await readdir(dir), ['work']);
  const text = JSON.stringify(data);
  assert.ok(!text.includes(source));
  assert.doesNotMatch(text, /must-not-copy|paper\.mjs|ink\.mjs|desktop-auth|desktop-only|\.mcp\.json|command|\.system/);
  assert.deepEqual(data.items.filter(i => !i.blocked).map(i => i.id).sort(),
    ['mcp:paper', 'plugin:print@demo', 'skill:sky']);
  assert.deepEqual(data.items.filter(i => i.blocked).map(i => i.id).sort(),
    ['mcp:bound', 'mcp:flag', 'mcp:headers', 'mcp:policy', 'mcp:private', 'mcp:url']);
});

test('按提供商同步到独立原生目录，重启仍可见，重同步与撤回不改动原配置、历史或工作区', async t => {
  const { cfg, dir, gpt, ds, source, config, save } = await fixture(t);
  const before = await read(config);
  const originals = ['chats.db', 'work/a.txt', 'openai-codex-home/config.toml', 'openai-codex-home/auth.json',
    'codex-home/sessions/rollout.jsonl', 'codex-home/skills/custom/SKILL.md'];
  for (const file of originals) await put(path.join(dir, file), file);
  await save(selection);
  assert.deepEqual((await new DesktopSharing(cfg).catalog()).view.selected, selection);
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'sky');
  assert.deepEqual((await readdir(path.join(ds, skill))).sort(), ['SKILL.md','assets']);
  assert.equal(await read(path.join(ds, skill, 'assets', 'note.txt')), 'public');
  assert.deepEqual(await sharingFlags(gpt), []);
  const pkg = path.join(ds, market, 'print', '1.10.0');
  assert.deepEqual(await readdir(path.join(pkg, 'skills')), ['draw']);
  assert.equal(await read(path.join(pkg, 'skills', 'draw', 'SKILL.md')), 'print');
  assert.doesNotMatch(await read(path.join(pkg, '.codex-plugin', 'plugin.json')), /apps|hooks/);
  assert.deepEqual(Object.keys(JSON.parse(await read(path.join(pkg, '.mcp.json'))).mcpServers), ['ink']);
  assert.deepEqual(Object.keys(JSON.parse(await read(path.join(ds, market, 'starry-local-mcp', '1.0.0', '.mcp.json'))).mcpServers), ['paper']);
  const { args, env } = await launchOptions({ ...cfg, mode: 'deepseek', key: 'test' });
  assert.equal(env.CODEX_HOME, ds);
  assert.ok(args.includes('plugins.print@starry-shared.enabled=true'));
  assert.doesNotMatch(args.join(' '), /paper\.mjs|must-not-copy|ink\.mjs/);
  await put(path.join(source, 'skills', 'sky', 'SKILL.md'), 'updated');
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'sky');
  await save(selection);
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'updated');
  await save(empty);
  assert.deepEqual(await sharingFlags(ds), []);
  await assert.rejects(read(path.join(ds, skill, 'SKILL.md')), { code: 'ENOENT' });
  for (const file of originals) assert.equal(await read(path.join(dir, file)), file);
  assert.equal(await read(config), before);
  assert.equal(await read(path.join(source, 'auth.json')), 'desktop-auth');
  assert.equal(await read(path.join(source, 'sessions', 'chat.jsonl')), 'history');
  assert.equal(await read(path.join(source, 'work', 'project.txt')), 'desktop-only');
});

test('拒绝伪造、越界、冲突、敏感内容及过期选择，任一侧失败保留两侧上次快照', async t => {
  const { source, sharing, view, save, gpt, dir } = await fixture(t);
  const original = await view();
  await save(selection);
  await assert.rejects(sharing.save({ revision: original.revision, selected: empty }), { status: 409 });
  for (const bad of [['../../auth.json'], ['skill:sky','skill:sky'], ['skill:private'], [null], ['mcp:headers'], [{ command: 'node' }]]) {
    await assert.rejects(save({ deepseek: bad }), { status: 400 });
  }
  await assert.rejects(save({ deepseek: [], other: [] }), { status: 400 });
  await put(path.join(source, 'skills', 'unsafe', 'SKILL.md'), '-----BEGIN PRIVATE KEY-----');
  await assert.rejects(save({ deepseek: ['skill:unsafe'] }), { status: 400 });
  assert.deepEqual((await view()).selected, selection);
  await assert.rejects(readdir(path.join(dir, 'openai-codex-home')), { code: 'ENOENT' });
  assert.ok(!(await readdir(dir)).some(v => v.startsWith('.sharing-')));
});

test('桌面配置损坏或源文件已删除，仍可撤回已共享的扩展', async t => {
  const { config, save, view } = await fixture(t);
  await save(selection);
  await writeFile(config, 'invalid[');
  const data = await view();
  assert.ok(data.warning && data.items.every(item => item.blocked));
  await save(empty);
  assert.deepEqual((await view()).selected, empty);
});

test('拒绝源目录链接、硬链接、目标链接和未经管理的目录，绝不覆盖私人文件', async t => {
  const { source, view, save, cfg, ds } = await fixture(t);
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(path.join(source, 'skills', 'sky'), path.join(source, 'skills', 'linked'), type);
  assert.ok(!(await view()).items.some(item => item.id === 'skill:linked'));
  const hard = path.join(source, 'skills', 'sky', 'linked.md');
  await link(path.join(source, 'auth.json'), hard);
  await assert.rejects(save(selection), { status: 409 });
  await rm(hard);
  await symlink(path.join(source, 'sessions'), path.join(source, 'skills', 'sky', 'misc'), type);
  await assert.rejects(save(selection), { status: 409 });
   await mkdir(ds, { recursive: true });
   await symlink(path.join(source, 'skills'), path.join(ds, 'skills'), type);
  await assert.rejects(save(selection), { status: 409 });
  assert.equal(await read(path.join(source, 'auth.json')), 'desktop-auth');
  await assert.rejects(new DesktopSharing({ ...cfg, dir: source }).save({
    selected: selection, revision: (await new DesktopSharing({ ...cfg, dir: source }).catalog()).view.revision,
  }), { status: 409 });
});

test('同名目录已有人使用时不覆盖，托管标记异常时不接受路径', async t => {
  const { view, ds, save } = await fixture(t);
  const userFile = path.join(ds, market, 'mine.txt');
  await put(userFile, 'preserve');
  await assert.rejects(save(selection), { status: 409 });
  await put(path.join(ds, market, '.starry-selection.json'),
    JSON.stringify({ owner: 'starry-shared', ids: ['../../auth.json'], plugins: ['anything'] }));
  await assert.rejects(view(), { status: 409 });
  assert.equal(await read(userFile), 'preserve');
});
