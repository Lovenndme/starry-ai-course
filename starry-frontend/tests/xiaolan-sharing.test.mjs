import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import disk, { link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createXiaolanServer } from '../scripts/xiaolan-codex-server.mjs';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { CodexClient, launchOptions } from '../scripts/xiaolan/codex.mjs';
import { DesktopSharing, sharingFlags } from '../scripts/xiaolan/sharing.mjs';
import { id } from '../scripts/xiaolan/storage.mjs';

const origin = 'http://127.0.0.1:5173';
const empty = { deepseek: [] };
const selection = { deepseek: ['mcp:paper', 'plugin:print@demo', 'skill:sky'] };
const market = path.join('plugins', 'cache', 'starry-shared');
const skills = path.join('skills', 'starry-shared');
const skill = path.join(skills, 'sky');
const marker = '.starry-selection.json';
const letGo = 'thread_unload_delay_secs=0';
const junction = process.platform === 'win32' ? 'junction' : 'dir';
const read = file => readFile(file, 'utf8');
const put = async (file, content) => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
};

/** 从现在的样子到「正好开着这几个」，要拨哪几下 */
const moves = ({ items, selected }, ids) => ({ moved: Object.fromEntries(items.map(({ id }) => [id, ids.includes(id)])
  .filter(([id, on]) => on !== selected.deepseek.includes(id))) });

async function fixture(t) {
  const base = await mkdtemp(path.join(tmpdir(), 'starry-share-'));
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
  let changes = 0, swaps = 0;
  const sharing = new DesktopSharing(cfg, () => { changes++; });
  const forGpt = new DesktopSharing(cfg, () => { swaps++; }, 'openai');
  const view = async () => (await sharing.catalog()).view;
  const save = async ({ deepseek }) => sharing.save(moves(await view(), deepseek));
  const f = { base, cfg, source, dir, gpt, ds, plugin, config, sharing, view, save, changes: () => changes,
    /** 用户只关掉这几个 */
    turnOff: (...ids) => sharing.save({ moved: Object.fromEntries(ids.map(id => [id, false])) }),
    turnOn: (...ids) => sharing.save({ moved: Object.fromEntries(ids.map(id => [id, true])) }),
    install: (name, content = name, file = 'SKILL.md') => put(path.join(source, 'skills', name, file), content),
    uninstall: name => rm(path.join(source, 'skills', name), { recursive: true }),
    shared: async () => (await readdir(path.join(ds, skills))).filter(name => name !== marker).sort(),
    leftovers: async () => (await readdir(dir)).filter(name => name.startsWith('.sharing-')),
    /** GPT 的名单。写成字，就原样写进去 */
    allow: ids => put(path.join(dir, 'gpt-extensions.json'), typeof ids === 'string' ? ids : JSON.stringify(ids)),
    follow: () => forGpt.tidy(), swaps: () => swaps,
    /** GPT 那份里有哪些技能、哪些插件 */
    given: () => Promise.all([skills, market].map(async at =>
      (await readdir(path.join(gpt, at)).catch(() => [])).filter(name => !name.startsWith('.')).sort())) };
  t.after(async () => {
    await f.stop?.();
    await rm(base, { recursive: true, force: true, maxRetries: 4 });
  });
  return f;
}

test('读目录只看不写，返回的只有可展示的内容，屏蔽私有配置与受限工具', async t => {
  const { view, dir, source } = await fixture(t);
  const data = await view();
  assert.deepEqual(data.selected, { deepseek: ['mcp:paper', 'plugin:print@demo', 'skill:sky'] });
  assert.deepEqual(await readdir(dir), ['work']);
  const text = JSON.stringify(data);
  assert.ok(!text.includes(source));
  assert.doesNotMatch(text, /must-not-copy|paper\.mjs|ink\.mjs|desktop-auth|desktop-only|\.mcp\.json|command|\.system|example\.com/);
  assert.deepEqual(data.items.filter(i => !i.blocked).map(i => i.id).sort(),
    ['mcp:paper', 'plugin:print@demo', 'skill:sky']);
  assert.deepEqual(data.items.filter(i => i.blocked).map(i => i.id).sort(),
    ['mcp:bound', 'mcp:flag', 'mcp:headers', 'mcp:policy', 'mcp:private', 'mcp:url']);
  const allowed = ['id', 'type', 'label', 'about', 'icon', 'note', 'blocked'];
  for (const item of data.items) assert.deepEqual(Object.keys(item).filter(key => !allowed.includes(key)), []);
});

test('技能自己起的名字和一句话说明：各种写法都认得，认不得就当没有', async t => {
  const { view, source } = await fixture(t);
  const cases = {
    'yaml-first': ['Sky Painter', '画一片天空', 'description: 不用这句',
      'interface:\n  display_name: "Sky Painter"\n  short_description: \'画一片天空。\'\n'],
    'yaml-partly': [, '用自己的说明', 'description: 用自己的说明。后面还有。', 'interface:\n  brand_color: "#fff"\n'],
    'yaml-elsewhere': [, '说明', 'description: 说明', 'display_name: 不在 interface 里\npolicy:\n  display_name: 也不是\n'],
    'bad-name': [, '说明', 'description: 说明', 'interface:\n  display_name: "<img src=x>"\n'],
    plain: [, 'Look at the sky', 'description: Look at the sky. Then draw it.'],
    question: [, '想画画吗？', 'description: 想画画吗？用它。'],
    quoted: [, 'Say "hi": twice', 'description: "Say \\"hi\\": twice. Then stop."'],
    single: [, "It's here", "description: 'It''s here. Then more.'"],
    folded: [, '第一行 接着写完', 'description: >-\n  第一行\n  接着写完。后面还有一句。\nlicense: MIT'],
    literal: [, 'One line goes on', 'description: |\n  One line\n  goes   on. Next.\n\n  Another.'],
    dots: [, 'Use gsap.to() in GSAP 3.5, e.g. for tweens', 'description: Use gsap.to() in GSAP 3.5, e.g. for tweens. More.'],
    comment: [, '画图', 'description: 画图 # 内部备注'],
    windows: [, 'Two lines', 'name: windows\r\ndescription: >\r\n  Two\r\n  lines.\r\nlicense: MIT\r'],
    long: [, '长'.repeat(199) + '…', 'description: ' + '长'.repeat(300)],
    secret: [, , 'description: use ghp_' + 'a'.repeat(36)],
    list: [, , 'description: [1, 2'],
    nested: [, , 'metadata:\n  description: 不是它'],
    nothing: [, , 'name: nothing'],
  };
  for (const [name, [, , head, yaml]] of Object.entries(cases)) {
    await put(path.join(source, 'skills', name, 'SKILL.md'), '\uFEFF---\n' + head + '\n---\n正文 description: 不看这里');
    if (yaml) await put(path.join(source, 'skills', name, 'agents', 'openai.yaml'), yaml);
  }
  // 说明读不出来，也只是没有说明
  await mkdir(path.join(source, 'skills', 'nothing', 'agents', 'openai.yaml'), { recursive: true });
  const items = Object.fromEntries((await view()).items.map(item => [item.id, item]));
  for (const [name, [label = name, about]] of Object.entries(cases)) {
    assert.deepEqual([items['skill:' + name].label, items['skill:' + name].about], [label, about], name);
  }
});

test('插件和 MCP 的说明、带不全的提醒、用不了的原因，都是给人看的话', async t => {
  const { view, source, config } = await fixture(t);
  const manifest = (name, more) => ({ name, interface: { shortDescription: 'About ' + name + '.' }, ...more });
  const plugins = {
    whole: manifest('whole', { skills: './skills/', description: '不用这句' }),
    part: manifest('part', { skills: './skills/', apps: './x', interface: undefined, description: 'Draw it. Then more.' }),
    parts: manifest('parts', { mcpServers: { pen: { command: 'node' } }, hooks: './x' }),
    desktop: manifest('desktop', { apps: './x' }),
    broken: undefined,
  };
  for (const [name, data] of Object.entries(plugins)) {
    const folder = path.join(source, 'plugins', 'cache', 'm', name, '1.0.0');
    await put(path.join(folder, '.codex-plugin', 'plugin.json'), data ? JSON.stringify(data) : '{"name":');
    await put(path.join(folder, 'skills', 'one', 'SKILL.md'), 'one');
  }
  await writeFile(config, [...Object.keys(plugins), 'gone'].map(name => '[plugins."' + name + '@m"]\nenabled=true').join('\n') +
    '\n[mcp_servers.web]\nurl="https://example.com/mcp"\n[mcp_servers.near]\nurl="http://127.0.0.1:9/mcp"\n[mcp_servers.run]\ncommand="node"\n');
  const items = (await view()).items.filter(item => item.type !== 'skill');
  const beyond = '要靠 Codex 桌面版，或者要单独登录。', missing = '插件文件不全。';
  assert.deepEqual(Object.fromEntries(items.map(({ id, about, note, blocked }) => [id, [about, note, blocked]])), {
    'plugin:whole@m': ['About whole', undefined, undefined],
    'plugin:part@m': ['Draw it', '仅技能', undefined],
    'plugin:parts@m': ['About parts', '仅一部分', undefined],
    'plugin:desktop@m': ['About desktop', undefined, beyond],
    'plugin:broken@m': [undefined, undefined, missing],
    'plugin:gone@m': [undefined, undefined, missing],
    'mcp:web': ['连到网上的服务', undefined, undefined],
    'mcp:near': ['在这台电脑上运行', undefined, undefined],
    'mcp:run': ['在这台电脑上运行', undefined, undefined],
  });
});

test('图标只收扩展自己文件夹里的小图，跳出去的、链接、太大的都不要，换下一张', async t => {
  const { view, source, config } = await fixture(t);
  const small = Buffer.from('small'), big = Buffer.alloc(64 * 1024 + 1);
  const url = (mime, data = small) => 'data:' + mime + ';base64,' + data.toString('base64');
  const skill = path.join(source, 'skills', 'art');
  await put(path.join(source, 'outside.png'), 'outside');
  await put(path.join(source, 'twin.png'), 'twin');
  await put(path.join(skill, 'SKILL.md'), 'art');
  for (const name of ['a.png', 'b.svg', 'c.webp', 'd.JPG', 'e.gif', 'f.html']) await put(path.join(skill, 'assets', name), small);
  await put(path.join(skill, 'assets', 'edge.png'), big.subarray(1));
  await put(path.join(skill, 'assets', 'big.png'), big);
  await symlink(source, path.join(skill, 'assets', 'away'), junction);
  await link(path.join(source, 'twin.png'), path.join(skill, 'assets', 'hard.png'));
  const icon = async (large, little = '') => {
    await put(path.join(skill, 'agents', 'openai.yaml'), 'interface:\n  icon_large: "' + large + '"\n  icon_small: "' + little + '"\n');
    return (await view()).items.find(item => item.id === 'skill:art').icon;
  };
  assert.equal(await icon('./assets/a.png'), url('image/png'));
  assert.equal(await icon('assets/b.svg'), url('image/svg+xml'));
  assert.equal(await icon('./assets/c.webp'), url('image/webp'));
  assert.equal(await icon('./assets/d.JPG'), url('image/jpeg'));
  assert.equal(await icon('./assets/edge.png'), url('image/png', big.subarray(1)));
  for (const bad of ['./assets/big.png', './assets/e.gif', './assets/f.html', './assets/hard.png', './assets/away/outside.png',
    './assets/away', '../../outside.png', './assets/../../../outside.png', '..\\\\..\\\\outside.png', '/outside.png',
    path.join(source, 'outside.png').replaceAll('\\', '/'), 'https://example.com/a.png', './assets/none.png', './assets/a.png/x.png']) {
    assert.equal(await icon(bad), undefined, bad);
    assert.equal(await icon(bad, './assets/b.svg'), url('image/svg+xml'), bad);
  }

  const plugin = path.join(source, 'plugins', 'cache', 'm', 'pen', '1.0.0');
  await writeFile(config, '[plugins."pen@m"]\nenabled=true\n');
  await put(path.join(plugin, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'pen', apps: './x',
    interface: { logo: './assets/logo.png', composerIcon: './assets/mark.svg' } }));
  await put(path.join(plugin, 'assets', 'logo.png'), big);
  await put(path.join(plugin, 'assets', 'mark.svg'), small);
  const pen = async () => (await view()).items.find(item => item.id === 'plugin:pen@m').icon;
  assert.equal(await pen(), url('image/svg+xml'), 'logo 太大就用小的那张，用不了的插件也有图标');
  await put(path.join(plugin, 'assets', 'logo.png'), small);
  assert.equal(await pen(), url('image/png'));
});

test('只抄进 DeepSeek 自己的原生目录，重启仍可见，撤回不改动原配置、历史或工作区', async t => {
  const { cfg, dir, gpt, ds, source, config, save } = await fixture(t);
  const before = await read(config);
  const originals = ['chats.db', 'work/a.txt', 'openai-codex-home/config.toml', 'openai-codex-home/auth.json',
    'codex-home/sessions/rollout.jsonl', 'codex-home/skills/custom/SKILL.md'];
  for (const file of originals) await put(path.join(dir, file), file);
  assert.deepEqual((await save(selection)).selected, selection, '回执就是保存之后的样子');
  assert.deepEqual((await new DesktopSharing(cfg).catalog()).view.selected, selection);
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'sky');
  assert.deepEqual((await readdir(path.join(ds, skill))).sort(), ['SKILL.md','assets']);
  assert.equal(await read(path.join(ds, skill, 'assets', 'note.txt')), 'public');
  assert.deepEqual(await sharingFlags(gpt), [letGo]);
  const pkg = path.join(ds, market, 'print', '1.10.0');
  assert.deepEqual(await readdir(path.join(pkg, 'skills')), ['draw']);
  assert.equal(await read(path.join(pkg, 'skills', 'draw', 'SKILL.md')), 'print');
  assert.doesNotMatch(await read(path.join(pkg, '.codex-plugin', 'plugin.json')), /apps|hooks/);
  assert.deepEqual(Object.keys(JSON.parse(await read(path.join(pkg, '.mcp.json'))).mcpServers), ['ink']);
  assert.deepEqual(Object.keys(JSON.parse(await read(path.join(ds, market, 'starry-local-mcp', '1.0.0', '.mcp.json'))).mcpServers), ['paper']);
  const { args, env } = await launchOptions({ ...cfg, mode: 'deepseek', key: 'test' });
  assert.equal(env.CODEX_HOME, ds);
  assert.ok(args.includes('plugins.print@starry-shared.enabled=true'));
  assert.ok(args.includes(letGo), '换连接以后，同一段对话要能马上在新进程里接着说');
  assert.doesNotMatch(args.join(' '), /paper\.mjs|must-not-copy|ink\.mjs/);
  await put(path.join(source, 'skills', 'sky', 'SKILL.md'), 'updated');
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'sky');
  await save(selection);
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'updated');
  await save(empty);
  assert.deepEqual(await sharingFlags(ds), [letGo]);
  await assert.rejects(read(path.join(ds, skill, 'SKILL.md')), { code: 'ENOENT' });
  for (const file of originals) assert.equal(await read(path.join(dir, file)), file);
  assert.equal(await read(config), before);
  assert.equal(await read(path.join(source, 'auth.json')), 'desktop-auth');
  assert.equal(await read(path.join(source, 'sessions', 'chat.jsonl')), 'history');
  assert.equal(await read(path.join(source, 'work', 'project.txt')), 'desktop-only');
});

test('只认「哪一个、开还是关」：写错的整次拒绝，编造的、用不了的拨了也没有用', async t => {
  const { sharing, view, turnOn, turnOff, dir, ds, leftovers } = await fixture(t);
  await turnOff('mcp:paper');
  const before = await view();
  assert.deepEqual(before.selected, { deepseek: ['plugin:print@demo', 'skill:sky'] });
  for (const moved of [null, 'skill:sky', ['skill:sky'], { 'skill:sky': 'off' }, { 'skill:sky': null }, { '../../auth.json': true },
    { 'skill:sky': false, 'skill:../x': false }]) {
    await assert.rejects(sharing.save({ moved }), { status: 400 }, JSON.stringify(moved));
  }
  for (const turn of [turnOn, turnOff]) {
    assert.deepEqual(await turn('skill:made-up', 'plugin:made@up'), { ...before, failed: [] });
  }
  assert.deepEqual((await turnOn('skill:private', 'mcp:headers')).selected, before.selected);
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'sky');
  await assert.rejects(readdir(path.join(dir, 'openai-codex-home')), { code: 'ENOENT' });
  assert.deepEqual(await leftovers(), []);
});

test('一项有问题只落下它自己，回执里说清是哪一项、为什么', async t => {
  const { source, config, sharing, install, turnOn, turnOff, view, ds, shared, leftovers } = await fixture(t);
  const plugin = path.join(source, 'plugins', 'cache', 'demo');
  await install('key'); await install('key', 'x ghp_' + 'a'.repeat(36), 'notes/deep.txt');
  await install('huge'); await install('huge', '', 'data.bin');
  await truncate(path.join(source, 'skills', 'huge', 'data.bin'), 64 * 1024 * 1024 + 1);
  await install('hard'); await link(path.join(source, 'auth.json'), path.join(source, 'skills', 'hard', 'linked.md'));
  await install('soft'); await symlink(path.join(source, 'sessions'), path.join(source, 'skills', 'soft', 'misc'), junction);
  // 第二个技能里才有密钥，前面抄好的一半也不能留下
  await put(path.join(plugin, 'half', '1.0.0', '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'half', skills: './skills/' }));
  await put(path.join(plugin, 'half', '1.0.0', 'skills', 'a', 'SKILL.md'), 'a');
  await put(path.join(plugin, 'half', '1.0.0', 'skills', 'b', 'SKILL.md'), '-----BEGIN PRIVATE KEY-----');
  await writeFile(config, await read(config) + '\n[plugins."half@demo"]\nenabled=true\n');
  await install('zoo');
  const saved = await sharing.save({ moved: {} });
  assert.deepEqual(saved.failed, [
    { id: 'plugin:half@demo', reason: '里面有疑似密钥。' }, { id: 'skill:hard', reason: '里面有文件链接。' },
    { id: 'skill:huge', reason: '文件太多或太大。' }, { id: 'skill:key', reason: '里面有疑似密钥。' },
    { id: 'skill:soft', reason: '里面有文件链接。' }]);
  const rest = { deepseek: ['mcp:paper', 'plugin:print@demo', 'skill:sky', 'skill:zoo'] };
  assert.deepEqual(saved.selected, rest);
  assert.deepEqual((await view()).selected, rest, '没成的那几项不算打开');
  assert.deepEqual(await shared(), ['sky', 'zoo']);
  assert.deepEqual((await readdir(path.join(ds, market))).sort(), ['.agents', marker, 'print', 'starry-local-mcp']);
  assert.equal(await read(path.join(source, 'auth.json')), 'desktop-auth');
  assert.deepEqual(await leftovers(), []);

  // 说过一次就够了，拨别的不再重复；非要打开它，才再说一遍
  assert.deepEqual((await turnOff('skill:zoo')).failed, []);
  assert.deepEqual((await turnOn('skill:hard')).failed, [{ id: 'skill:hard', reason: '里面有文件链接。' }]);

  // 用户没有关过它。修好以后不用再拨，自己就补上
  await rm(path.join(source, 'skills', 'key', 'notes'), { recursive: true });
  await sharing.tidy();
  assert.deepEqual(await shared(), ['key', 'sky']);
  assert.deepEqual((await view()).selected, { deepseek: ['mcp:paper', 'plugin:print@demo', 'skill:sky', 'skill:key'] });
});

test('源文件正被别的程序占着，这次先落下它，不用再拨，下次自己补上', async t => {
  const { sharing, view, save, shared, ds, turnOff } = await fixture(t);
  const real = disk.readFile;
  const lock = on => {
    disk.readFile = on ? async (file, ...rest) => {
      if (String(file).endsWith(path.join('sky', 'assets', 'note.txt'))) throw Object.assign(Error('locked'), { code: 'EBUSY' });
      return real(file, ...rest);
    } : real;
    syncBuiltinESMExports();
  };
  t.after(() => lock(false));
  lock(true);
  const saved = await save(selection);
  assert.deepEqual(saved.failed, [{ id: 'skill:sky', reason: '有文件正被占用，过一会儿再试。' }]);
  assert.deepEqual(saved.selected, { deepseek: ['mcp:paper', 'plugin:print@demo'] });
  assert.deepEqual(await shared(), []);
  assert.equal((await sharingFlags(ds)).length, 4, '别的照样打开了');
  // 页面上它弹回去了。这时拨别的，不能把它也算成用户关掉的
  assert.deepEqual((await turnOff('mcp:paper')).failed, []);
  assert.deepEqual(await shared(), []);
  lock(false);
  assert.ok((await view()).selected.deepseek.includes('skill:sky'), '开口之前就会再试一次');
  await sharing.tidy();
  assert.deepEqual(await shared(), ['sky']);
});

test('同名的插件或 MCP，已经打开的留着，后开的那一项没成', async t => {
  const { source, config, save, turnOff, turnOn, view } = await fixture(t);
  const add = (name, market, servers) => put(path.join(source, 'plugins', 'cache', market, name, '1.0.0', '.codex-plugin', 'plugin.json'),
    JSON.stringify({ name, mcpServers: servers }));
  await add('Print', 'aaa', { pen: { command: 'node' } });
  await add('desk', 'aaa', { Paper: { command: 'node' } });
  await writeFile(config, await read(config) + '\n[plugins."Print@aaa"]\nenabled=true\n[plugins."desk@aaa"]\nenabled=true\n');
  await save(selection);
  // 在列表里它们排在前面，也抢不走正在用的
  const saved = await turnOn('plugin:desk@aaa', 'plugin:Print@aaa');
  assert.deepEqual(saved.failed, [{ id: 'plugin:desk@aaa', reason: '有同名的 MCP 已经打开了。' },
    { id: 'plugin:Print@aaa', reason: '有同名的插件已经打开了。' }]);
  assert.deepEqual(saved.selected, selection);
  const next = await turnOff('plugin:print@demo', 'mcp:paper');
  assert.deepEqual([next.failed, next.selected], [[], { deepseek: ['skill:sky', 'plugin:desk@aaa', 'plugin:Print@aaa'] }], '让出名字，后面的就接上');
});

test('从没选过就是全部打开，而且真的抄过去；没有变化就一个文件都不动', async t => {
  const { sharing, view, ds, config, shared, turnOff, changes } = await fixture(t);
  await writeFile(config, await read(config) + '\n[mcp_servers.zebra]\ncommand="node"\n');
  const before = await view();
  await sharing.tidy();
  assert.deepEqual(await shared(), ['sky']);
  assert.deepEqual((await sharingFlags(ds)).slice(2), ['plugins.print@starry-shared.enabled=true', 'plugins.starry-local-mcp@starry-shared.enabled=true']);
  assert.deepEqual(await view(), before);
  assert.equal(changes(), 1);
  const stamps = () => Promise.all([skills, market].map(async dir => (await stat(path.join(ds, dir, marker), { bigint: true })).mtimeNs));
  let stamp = await stamps();
  await sharing.tidy();
  await sharing.save({ moved: { 'skill:sky': true } });
  assert.deepEqual([changes(), await stamps()], [1, stamp]);
  await turnOff('mcp:zebra');
  await turnOff('skill:sky');
  stamp = await stamps();
  await sharing.tidy();
  assert.deepEqual([changes(), await stamps()], [3, stamp], '刚保存完不用再抄一遍');
});

test('什么都没装就什么都不写；副本被删掉一半会补回来，选择不变；上次没清干净的顺手清掉', async t => {
  const bare = await fixture(t);
  await rm(path.join(bare.source, 'skills'), { recursive: true });
  await writeFile(bare.config, '');
  await bare.sharing.tidy();
  assert.deepEqual(await bare.save(empty), { ...(await bare.view()), failed: [] });
  assert.deepEqual(await readdir(bare.dir), ['work']);

  const { sharing, view, ds, dir, turnOff, leftovers } = await fixture(t);
  await turnOff('mcp:paper');
  const before = await view();
  for (const [gone, file] of [[skills, path.join(skill, 'SKILL.md')], [market, path.join(market, 'print', '1.10.0', 'skills', 'draw', 'SKILL.md')]]) {
    await rm(path.join(ds, gone), { recursive: true });
    await put(path.join(dir, '.sharing-old', 'x.txt'), 'x');
    assert.deepEqual(await view(), before);
    await sharing.tidy();
    assert.ok(await read(path.join(ds, file)));
    assert.deepEqual(await leftovers(), []);
  }
  assert.deepEqual(await view(), before);
});

test('正好赶上换文件夹的那一下来读，再看一眼就好，不误报', async t => {
  const { sharing, view, ds } = await fixture(t);
  await sharing.tidy();
  const before = await view(), flags = await sharingFlags(ds), real = disk.lstat;
  t.after(() => { disk.lstat = real; syncBuiltinESMExports(); });
  for (const look of [view, () => sharingFlags(ds)]) {
    let missed = 0;
    disk.lstat = async (file, ...rest) => {
      if (String(file).endsWith(marker) && !missed++) throw Object.assign(Error('moved'), { code: 'ENOENT' });
      return real(file, ...rest);
    };
    syncBuiltinESMExports();
    assert.deepEqual(await look(), look === view ? before : flags);
    assert.ok(missed > 1);
  }
});

test('改过、升级、新装、卸载，副本自己跟上；关掉的一直关着', async t => {
  const { sharing, view, source, config, plugin, install, uninstall, turnOn, turnOff, shared, ds, changes } = await fixture(t);
  await install('quiet');
  await sharing.tidy();
  await turnOff('skill:quiet');
  assert.deepEqual(await shared(), ['sky']);

  await install('sky', 'much better');
  await install('fresh');
  await sharing.tidy();
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'much better');
  assert.deepEqual(await shared(), ['fresh', 'sky'], '新装的默认就开着，关掉的还是关着');

  await put(path.join(plugin, '..', '1.11.0', '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'print', skills: './skills/' }));
  await put(path.join(plugin, '..', '1.11.0', 'skills', 'draw', 'SKILL.md'), 'print 1.11');
  await uninstall('fresh');
  await sharing.tidy();
  assert.equal(await read(path.join(ds, market, 'print', '1.11.0', 'skills', 'draw', 'SKILL.md')), 'print 1.11');
  assert.deepEqual((await readdir(path.join(ds, market, 'print'))), ['1.11.0']);
  assert.deepEqual(await shared(), ['sky']);
  assert.ok(!(await view()).items.some(item => item.id === 'skill:fresh'), '卸载了的不再列出来');
  await writeFile(config, (await read(config)).replace('"paper.mjs"', '"paper-2.mjs"'));
  await sharing.tidy();
  assert.match(await read(path.join(ds, market, 'starry-local-mcp', '1.0.0', '.mcp.json')), /paper-2\.mjs/);

  // 停用、升级到一半、卸载，看上去都是「不见了」。回来以后还是关着
  await uninstall('quiet');
  const count = changes();
  await sharing.tidy();
  assert.equal(changes(), count, '本来就没抄的东西卸掉了，不用换连接');
  assert.deepEqual((await turnOff('mcp:paper')).selected, { deepseek: ['plugin:print@demo', 'skill:sky'] });
  await install('quiet');
  await sharing.tidy();
  assert.deepEqual(await shared(), ['sky']);
  await turnOn('skill:quiet');
  assert.deepEqual(await shared(), ['quiet', 'sky']);
  assert.equal(await read(path.join(source, 'skills', 'sky', '.env')), 'private');
});

test('老的标记里没有关掉的名单：当时没选的算关掉，现有的选择一项不变，之后新装的默认打开', async t => {
  for (const ids of [['skill:sky'], []]) {
    const { sharing, view, ds, config, install, shared } = await fixture(t);
    await install('unused');
    const old = JSON.stringify({ owner: 'starry-shared', ids, plugins: [] });
    if (ids.length) {
      await put(path.join(ds, skill, 'SKILL.md'), 'sky');
      await put(path.join(ds, skills, marker), old);
    }
    await put(path.join(ds, market, marker), old);
    const before = await view();
    assert.deepEqual(before.selected, { deepseek: ids });
    await sharing.tidy();
    assert.deepEqual(await view(), before);
    await install('later');
    await sharing.tidy();
    assert.deepEqual((await view()).selected, { deepseek: [...ids, 'skill:later'] });
    assert.deepEqual(await shared(), ['later', ...ids.map(id => id.slice(6))]);
    // 当时用不了的，不是用户没选。后来能用了，也默认打开
    await writeFile(config, (await read(config)).replace('enabled_tools=["allowed"]', ''));
    assert.deepEqual((await view()).selected, { deepseek: [...ids, 'skill:later', 'mcp:policy'] });
  }
});

test('桌面配置损坏、正在保存或整个不见，什么都不动；仍能一个一个关，读得到以后照旧', async t => {
  const { sharing, config, source, base, install, turnOff, view, ds, shared, changes } = await fixture(t);
  await install('quiet');
  await sharing.tidy();
  await turnOff('skill:quiet');
  const good = await read(config), healthy = await view(), count = changes();
  const copies = async () => [await read(path.join(ds, skills, marker)), await read(path.join(ds, market, marker)), await shared()];
  const before = await copies();
  const away = path.join(base, 'away');
  for (const [breakIt, mend] of [
    [() => writeFile(config, 'invalid['), () => writeFile(config, good)],
    [() => writeFile(config, ''), () => writeFile(config, good)],
    [() => rm(config), () => writeFile(config, good)],
    [() => rename(source, away), () => rename(away, source)],
  ]) {
    await breakIt();
    await sharing.tidy();
    const data = await view();
    assert.equal(data.warning, 'Codex 的设置读不出来，先照上次的用。');
    assert.deepEqual(data.selected, healthy.selected);
    assert.deepEqual(data.items.map(item => [item.id, item.blocked]).sort(),
      [['mcp:paper', undefined], ['plugin:print@demo', undefined], ['skill:sky', undefined]]);
    assert.deepEqual([await copies(), changes()], [before, count]);
    await mend();
    assert.deepEqual(await view(), healthy);
  }

  await writeFile(config, 'invalid[');
  await turnOff('plugin:print@demo');
  assert.deepEqual((await view()).selected, { deepseek: ['mcp:paper', 'skill:sky'] });
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'sky');
  assert.deepEqual((await sharingFlags(ds)).slice(2), ['plugins.starry-local-mcp@starry-shared.enabled=true']);
  await writeFile(config, good);
  await install('later');
  await sharing.tidy();
  assert.deepEqual((await view()).selected, { deepseek: ['mcp:paper', 'skill:sky', 'skill:later'] }, '之前关掉的、刚才关掉的，都还关着');
  await writeFile(config, 'invalid[');
  await turnOff('mcp:paper', 'skill:sky', 'skill:later');
  assert.deepEqual((await view()).selected, empty);
});

test('配置读不出来时动过老的标记，读得到以后也只多关了那一项', async t => {
  const { sharing, config, turnOff, view, ds, install } = await fixture(t);
  await install('unused');
  const good = await read(config);
  await put(path.join(ds, skill, 'SKILL.md'), 'sky');
  const old = JSON.stringify({ owner: 'starry-shared', ids: ['skill:sky', 'mcp:paper'], plugins: ['starry-local-mcp'] });
  await put(path.join(ds, skills, marker), old);
  await put(path.join(ds, market, marker), old);
  await put(path.join(ds, market, 'starry-local-mcp', '1.0.0', '.mcp.json'), JSON.stringify({ mcpServers: { paper: { command: 'node' } } }));
  await writeFile(config, 'invalid[');
  await turnOff('mcp:paper');
  await writeFile(config, good);
  await sharing.tidy();
  assert.deepEqual((await view()).selected, { deepseek: ['skill:sky'] });
});

test('硬链接、内部的文件夹链接只落下那一项；目标是链接、和 Codex 用同一个目录就整次拒绝，绝不碰私人文件', async t => {
  const { source, view, save, cfg, ds } = await fixture(t);
  await symlink(path.join(source, 'skills', 'sky'), path.join(source, 'skills', 'linked'), junction);
  assert.ok(!(await view()).items.some(item => item.id === 'skill:linked'));
  await mkdir(ds, { recursive: true });
  await symlink(path.join(source, 'skills'), path.join(ds, 'skills'), junction);
  await assert.rejects(save(selection), { status: 409 });
  assert.deepEqual((await readdir(path.join(source, 'skills'))).sort(), ['.system', 'linked', 'private', 'sky']);
  assert.equal(await read(path.join(source, 'auth.json')), 'desktop-auth');
  const same = new DesktopSharing({ ...cfg, dir: source });
  await assert.rejects(same.save({ moved: {} }), { status: 409 });
  await assert.rejects(same.tidy(), { status: 409 });
});

test('同名目录已有人使用时不覆盖，托管标记异常时不接受路径', async t => {
  const { view, ds, save, sharing } = await fixture(t);
  const userFile = path.join(ds, market, 'mine.txt');
  await put(userFile, 'preserve');
  await assert.rejects(save(selection), { status: 409 });
  await assert.rejects(sharing.tidy(), { status: 409 });
  const good = { owner: 'starry-shared', ids: ['skill:sky'], plugins: ['anything'], off: [], failed: [] };
  for (const bad of [{ ids: ['../../auth.json'] }, { off: ['../../auth.json'] }, { off: 'skill:sky' }, { plugins: ['../x'] }, { failed: {} }, { owner: 'me' }]) {
    await put(path.join(ds, market, marker), JSON.stringify({ ...good, ...bad }));
    await assert.rejects(view(), { status: 409 }, JSON.stringify(bad));
  }
  await put(path.join(ds, market, marker), 'null');
  await assert.rejects(view(), { status: 409 });
  assert.equal(await read(userFile), 'preserve');
});

test('Windows 上刚写完的文件会被系统占用一小会儿：等一等再换；一直占着就照实说，原来的副本完好', {
  skip: process.platform !== 'win32' && '别的系统上文件开着也能换',
}, async t => {
  const { save, turnOff, ds, view, leftovers, changes } = await fixture(t);
  await save(selection);
  let file = await open(path.join(ds, skill, 'SKILL.md'));
  const released = delay(300).then(() => file.close());
  assert.deepEqual((await turnOff('mcp:paper')).selected, { deepseek: ['plugin:print@demo', 'skill:sky'] });
  await released;
  assert.equal(changes(), 2);

  // 技能那边已经换过去了，插件这边换不了，两边都要退回来
  file = await open(path.join(ds, market, 'print', '1.10.0', 'skills', 'draw', 'SKILL.md'));
  await assert.rejects(turnOff('skill:sky'), { status: 409, message: '没能换上，有文件正被占用。过一会儿再试。' });
  assert.deepEqual((await view()).selected, { deepseek: ['plugin:print@demo', 'skill:sky'] });
  assert.equal(await read(path.join(ds, skill, 'SKILL.md')), 'sky');
  assert.equal(await read(path.join(ds, market, 'print', '1.10.0', 'skills', 'draw', 'SKILL.md')), 'print');
  assert.deepEqual(await leftovers(), []);
  await file.close();
  assert.deepEqual((await turnOff('skill:sky')).selected, { deepseek: ['plugin:print@demo'] });
});

// ---- GPT 那一份：只有名单里的 ----

const listed = ['skill:sky', 'plugin:print@demo'];
const stamps = home => Promise.all([skills, market].map(async at => (await stat(path.join(home, at, marker), { bigint: true })).mtimeNs));

test('没有名单，GPT 起进程的参数和目录一点不变，什么都不写', async t => {
  const { cfg, dir, gpt, follow, swaps } = await fixture(t);
  await follow();
  assert.deepEqual([await readdir(dir), swaps()], [['work'], 0]);
  for (const plan of [false, true]) {
    const start = sharingFlags => launchOptions({ ...cfg, syncAuth: false, plan, sharingFlags });
    assert.deepEqual(await start(sharingFlags), await start());
  }
  assert.deepEqual(await readdir(gpt), []);
});

test('给 GPT 的只有名单里的，别的一个也不抄；它原来的文件、DeepSeek 那一份都不动', async t => {
  const { sharing, view, gpt, ds, config, install, allow, follow, given, shared, swaps, changes } = await fixture(t);
  const own = ['auth.json', 'skills/.system/imagegen/SKILL.md', 'plugins/cache/openai-curated-remote/print/2.0.0/.codex-plugin/plugin.json'];
  for (const file of own) await put(path.join(gpt, file), file);
  await install('other');
  await sharing.tidy();
  const before = await read(config), theirs = [await view(), await shared(), await stamps(ds), await sharingFlags(ds)];
  // 桌面上停用的、没装的、带不过去的，写进名单也没有用，也不碍事
  await allow([...listed, 'skill:private', 'skill:nowhere', 'plugin:nowhere@demo', 'mcp:headers']);
  await follow();
  assert.deepEqual([await given(), swaps()], [[['sky'], ['print']], 1]);
  assert.deepEqual((await readdir(path.join(gpt, skill))).sort(), ['SKILL.md', 'assets']);
  assert.equal(await read(path.join(gpt, market, 'print', '1.10.0', 'skills', 'draw', 'SKILL.md')), 'print');
  assert.deepEqual(await sharingFlags(gpt), [letGo,
    'marketplaces.starry-shared={source_type="local",source=' + JSON.stringify(path.join(gpt, market)) + '}',
    'plugins.print@starry-shared.enabled=true']);
  for (const file of own) assert.equal(await read(path.join(gpt, file)), file);
  assert.equal(await read(config), before);
  assert.deepEqual([await view(), await shared(), await stamps(ds), await sharingFlags(ds)], theirs);
  assert.equal(changes(), 1, 'DeepSeek 的连接不用换');
});

test('GPT 平时带着这几项起进程。计划进程一项都不带，自己会扫到的技能也关上；标记坏了也照样起得来', async t => {
  const { cfg, gpt, ds, sharing, allow, follow } = await fixture(t);
  await allow(listed);
  await Promise.all([follow(), sharing.tidy()]);
  /** 比没有这一套时多了哪些参数。原来的一个不少 */
  async function added(options) {
    const start = async sharingFlags => (await launchOptions({ ...cfg, syncAuth: false, key: 'test', ...options, sharingFlags }))
      .args.filter(arg => arg !== '-c');
    const [given, plain] = [await start(sharingFlags), await start()];
    assert.deepEqual(given.filter(arg => plain.includes(arg)), plain);
    return given.filter(arg => !plain.includes(arg));
  }
  const plan = true, mode = 'deepseek', [mine, theirs] = [await sharingFlags(gpt), await sharingFlags(ds)].map(flags => flags.slice(1));
  assert.deepEqual([await added(), mine.length], [mine, 2]);
  assert.deepEqual(await added({ plan }), ['skills.config=[{path=' + JSON.stringify(path.join(gpt, skill, 'SKILL.md')) + ',enabled=false}]']);
  assert.deepEqual([await added({ mode }), await added({ mode, plan })], [theirs, []], 'DeepSeek 照旧');
  await writeFile(path.join(gpt, market, marker), '{}');
  assert.deepEqual([await added(), await added({ plan })], [[], []]);
});

test('桌面更新、升级、卸载，名单增减，GPT 都跟上；没变就一个文件都不动', async t => {
  const { gpt, plugin, install, uninstall, allow, follow, given, swaps } = await fixture(t);
  await allow('\uFEFF' + JSON.stringify(listed));
  await follow();
  const stamp = await stamps(gpt);
  await install('fresh');
  await follow();
  assert.deepEqual([await given(), await stamps(gpt), swaps()], [[['sky'], ['print']], stamp, 1], '新装的不在名单里，和 GPT 无关');

  await install('sky', 'much better');
  await put(path.join(plugin, '..', '1.11.0', '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'print', skills: './skills/' }));
  await put(path.join(plugin, '..', '1.11.0', 'skills', 'draw', 'SKILL.md'), 'print 1.11');
  await follow();
  assert.equal(await read(path.join(gpt, skill, 'SKILL.md')), 'much better');
  assert.deepEqual(await readdir(path.join(gpt, market, 'print')), ['1.11.0']);
  await uninstall('sky');
  await follow();
  assert.deepEqual(await given(), [[], ['print']]);
  await install('sky');
  await allow(['skill:fresh', 'skill:sky']);
  await follow();
  assert.deepEqual([await given(), await sharingFlags(gpt)], [[['fresh', 'sky'], []], [letGo]]);
  await rm(path.join(gpt, '..', 'gpt-extensions.json'));
  await follow();
  assert.deepEqual([await given(), await sharingFlags(gpt), await sharingFlags(gpt, true), swaps()], [[[], []], [letGo], [], 5]);
});

test('名单写坏了、桌面设置读不出来，GPT 那份什么都不删；修好以后照旧', async t => {
  const { source, base, config, gpt, install, allow, follow, given, swaps } = await fixture(t);
  await allow(listed);
  await follow();
  const good = await read(config), before = [await given(), await stamps(gpt), 1], away = path.join(base, 'away');
  for (const [breakIt, mend] of [
    ...['', 'skill:sky', '{"skill:sky":true}', '["skill:sky",]', '["skill:sky","../../auth.json"]', '[1]', 'null'].map(text => [() => allow(text), () => allow(listed)]),
    [() => writeFile(config, 'invalid['), () => writeFile(config, good)],
    [() => writeFile(config, ''), () => writeFile(config, good)],
    [() => rename(source, away), () => rename(away, source)],
  ]) {
    await breakIt();
    await follow();
    assert.deepEqual([await given(), await stamps(gpt), swaps()], before, String(breakIt));
    await mend();
    await follow();
    assert.deepEqual([await given(), await stamps(gpt), swaps()], before);
  }
  await install('sky', 'later');
  await follow();
  assert.equal(await read(path.join(gpt, skill, 'SKILL.md')), 'later');
});

test('两家同时在抄，谁也不清掉谁抄到一半的；各自上次没清干净的，各自清', { timeout: 20000 }, async t => {
  const { dir, gpt, ds, sharing, install, allow, follow, given, shared, leftovers } = await fixture(t);
  await allow(listed);
  for (const temp of ['.sharing-old', '.gpt-sharing-old']) await put(path.join(dir, temp, 'x.txt'), 'x');
  const real = disk.readFile, began = Promise.withResolvers(), over = Promise.withResolvers();
  t.after(() => { over.resolve(); disk.readFile = real; syncBuiltinESMExports(); });
  // GPT 那边抄到一半停住，这时 DeepSeek 从头到尾抄完一遍
  disk.readFile = async (file, ...rest) => {
    if (String(file).endsWith(path.join('sky', 'assets', 'note.txt'))) { began.resolve(); await over.promise; }
    return real(file, ...rest);
  };
  syncBuiltinESMExports();
  const following = follow();
  await began.promise;
  disk.readFile = real;
  syncBuiltinESMExports();
  await sharing.tidy();
  assert.deepEqual([await shared(), await given(), await leftovers()], [['sky'], [[], []], []]);
  over.resolve();
  await following;
  assert.deepEqual(await given(), [['sky'], ['print']]);
  for (const home of [gpt, ds]) assert.equal(await read(path.join(home, skill, 'assets', 'note.txt')), 'public');
  assert.deepEqual((await readdir(dir)).filter(name => name.startsWith('.')), []);
});

// ---- 真网关、真的连接管理、真文件，只有 Codex 进程是假的 ----

async function gateway(t, options, list) {
  const f = await fixture(t);
  Object.assign(f.cfg, options);
  if (list) await f.allow(list);
  const clients = [], ended = new Set(), turns = [], opened = [], slow = new Map(), held = [], refusals = {};
  const hold = () => {
    const began = Promise.withResolvers(), over = Promise.withResolvers();
    held.push(over);
    return { began: began.promise, begin: began.resolve, over: over.promise, release: over.resolve };
  };
  let cookie = '', sessionId;
  const sharers = new Set();
  const { queue, arrange } = DesktopSharing.prototype, { close } = CodexClient.prototype;
  t.mock.method(DesktopSharing.prototype, 'queue', function (job) { sharers.add(this); return queue.call(this, job); });
  t.mock.method(CodexClient.prototype, 'close', function () { ended.add(this); return close.call(this); });
  t.mock.method(CodexClient.prototype, 'connect', async function () {
    clients.push(this);
    // 进程启动时看到哪些扩展，这辈子就是哪些
    this.extensions = await sharingFlags(this.options.mode === 'deepseek' ? f.ds : f.gpt);
    this.epoch++;
  });
  t.mock.method(CodexClient.prototype, 'rpc', async function (method, params) {
    if (method === 'account/read') return { account: { type: 'chatgpt' } };
    if (method === 'thread/start' || method === 'thread/resume' || method === 'thread/archive') opened.push({ method, client: this });
    slow.get(method)?.begin();
    await slow.get(method)?.over;
    const refusal = refusals[method]?.shift();
    if (refusal) throw Error(refusal);
    if (method === 'thread/start' || method === 'thread/resume') {
      return { thread: { id: params.threadId || id(), ephemeral: false }, model: params.model,
        reasoningEffort: params.config.model_reasoning_effort, modelProvider: params.modelProvider,
        sandbox: { type: 'dangerFullAccess' }, approvalPolicy: 'never', approvalsReviewer: 'user' };
    }
    if (method !== 'turn/start') return { data: [] };
    const { text } = params.input.at(-1), turn = { id: id(), status: 'completed' };
    if (text !== '开场') turns.push({ text, client: this });
    const send = (method, data) => this.receive({ method, params: { threadId: params.threadId, ...data } });
    send('turn/started', { turn });
    slow.get(text)?.begin();
    await slow.get(text)?.over;
    if (text === '401') send('turn/completed', { turn: { ...turn, status: 'failed', error: { message: '401 Unauthorized: Invalid token' } } });
    send('item/completed', { item: { type: 'agentMessage', phase: 'final_answer', text: '收到' } });
    send('turn/completed', { turn });
    return { turn };
  });
  const server = createXiaolanServer(f.cfg, new HomeAgent(f.cfg));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const idle = () => Promise.all([...sharers].map(sharing => sharing.last));
  await idle();
  assert.equal(clients.length, 0, '没有人打开小蓝，就不起进程');
  const shut = () => {
    const closed = once(server, 'close');
    server.shutdown();
    return closed;
  };
  f.stop = async () => {
    for (const { resolve } of held) resolve();
    await Promise.all([shut(), idle()]);
  };
  const post = async (route, body = {}, headers = { origin }) => {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/xiaolan/' + route, { method: 'POST',
      headers: { 'content-type': 'application/json', cookie, ...headers }, signal: AbortSignal.timeout(15000), body: JSON.stringify(body) });
    cookie ||= res.headers.get('set-cookie')?.split(';')[0] || '';
    return res;
  };
  // 先说一句开场，不然下一段「新对话」还是这一段空的
  const chat = async provider => {
    const profile = provider && { model: 'deepseek-test', effort: 'low', provider };
    const { sessionId } = await (await post('sessions', { new: true, permission: 'full', profile })).json();
    async function say(text, requestId = id()) {
      const res = await post('turns', { sessionId, requestId, text });
      assert.equal(res.status, 200);
      return JSON.parse((await res.text()).split('event: done\ndata: ').at(-1)).messages.at(-1);
    }
    await say('开场');
    return { sessionId, say };
  };
  ({ sessionId } = await chat());
  const catalog = async () => (await post('sharing', { sessionId })).json();
  const turn = (moved, headers) => post('sharing', { sessionId, moved }, headers);
  const save = async (deepseek, headers) => turn(moves(await catalog(), deepseek).moved, headers);
  return Object.assign(f, { clients, ended, turns, opened, refusals, post, chat, catalog, turn, save, sessionId, idle, shut,
    native: () => clients.filter(client => client.options.mode === 'chatgpt'),
    /** 小蓝收到这句话就一直写，或者 Codex 一直停在这一步，直到放行 */
    slow(text) { const wait = hold(); slow.set(text, wait); return wait; },
    /** 按住这一家的下一次更换，直到放行 */
    holdChange(home = 'codex-home') {
      const wait = hold();
      let once = true;
      t.mock.method(DesktopSharing.prototype, 'arrange', async function (...args) {
        if (once && this.home === home) {
          once = false;
          wait.begin();
          await wait.over;
        }
        return arrange.apply(this, args);
      });
      return wait;
    } });
}

test('没有接上 DeepSeek 就没有这一页，也什么都不抄', async t => {
  const g = await gateway(t, { deepseek: null });
  assert.equal((await (await g.post('sessions', {})).json()).sharing, undefined);
  assert.equal((await g.post('sharing', { sessionId: g.sessionId })).status, 404);
  assert.equal((await g.turn({ 'skill:sky': false })).status, 404);
  await assert.rejects(readdir(g.ds), { code: 'ENOENT' });
});

test('DeepSeek 每次开口之前先对一遍：没打开过那一页也已经全开，新装的当场能用；GPT 不等', async t => {
  const g = await gateway(t);
  const gpt = await g.chat(), ds = await g.chat('deepseek');
  assert.deepEqual(await g.shared(), ['sky'], '没有人打开过那一页');
  const old = g.clients.at(-1);
  await g.install('fresh');
  const change = g.holdChange(), answer = ds.say('用一下新装的');
  await change.began;
  assert.equal((await gpt.say('GPT 的')).status, 'completed');
  assert.deepEqual(g.turns.map(turn => turn.text), ['GPT 的'], '还没抄完，先不开口');
  change.release();
  assert.equal((await answer).status, 'completed');
  assert.deepEqual(await g.shared(), ['fresh', 'sky']);
  assert.notEqual(g.turns.at(-1).client, old);

  // 抄不成也不耽误说话，下一次再来
  await g.install('more');
  t.mock.method(DesktopSharing.prototype, 'arrange', async () => { throw Error('disk'); }, { times: 1 });
  assert.equal((await ds.say('二')).status, 'completed');
  assert.deepEqual(await g.shared(), ['fresh', 'sky']);
  assert.equal((await ds.say('三')).status, 'completed');
  assert.deepEqual(await g.shared(), ['fresh', 'more', 'sky']);
});

test('GPT 正在回复时也能保存，它的连接一根都不动；只有本机首页能改', async t => {
  const g = await gateway(t);
  const gpt = await g.chat(), long = g.slow('慢慢写');
  const answer = gpt.say('慢慢写');
  await long.began;
  const res = await g.save(['mcp:paper']);
  assert.equal(res.status, 200);
  const saved = await res.json(), now = await g.catalog();
  assert.deepEqual(saved, { ...now, failed: [] }, '回执就是保存之后的目录');
  assert.deepEqual(saved.selected, { deepseek: ['mcp:paper'] });
  assert.deepEqual(await g.shared(), []);
  long.release();
  assert.deepEqual([(await answer).status, (await answer).text], ['completed', '收到']);
  await gpt.say('再说一句');
  assert.equal(g.native().length, 1);
  assert.ok(!g.ended.has(g.native()[0]));
  for (const headers of [{}, { origin: 'http://127.0.0.1:9999' }, { origin: 'null' }]) {
    assert.equal((await g.save([], headers)).status, 403);
  }
  assert.equal((await g.post('sharing', { sessionId: id() })).status, 404);
  assert.deepEqual((await g.catalog()).selected, { deepseek: ['mcp:paper'] });
});

test('正在更换时，DeepSeek 的新一轮等换完再开始，GPT 和别的请求照常', async t => {
  const g = await gateway(t);
  const gpt = await g.chat(), ds = await g.chat('deepseek'), other = await g.chat('deepseek');
  const change = g.holdChange(), saving = g.save(['mcp:paper']);
  await change.began;
  const waiting = ds.say('DeepSeek 的'), stopped = id(), regret = other.say('不说了', stopped);
  assert.equal((await gpt.say('GPT 的')).status, 'completed');
  assert.equal((await g.post('history', { query: '' })).status, 200);
  await g.post('interrupt', { sessionId: other.sessionId, requestId: stopped });
  await delay(50);
  assert.deepEqual(g.turns.map(turn => turn.text), ['GPT 的']);
  change.release();
  assert.equal((await saving).status, 200);
  assert.equal((await waiting).status, 'completed');
  assert.equal((await regret).status, 'interrupted');
  assert.deepEqual(g.turns.map(turn => turn.text), ['GPT 的', 'DeepSeek 的']);
  assert.deepEqual(g.turns.at(-1).client.extensions.slice(2), ['plugins.starry-local-mcp@starry-shared.enabled=true'], '用上的就是刚拨的那一套');

  // 等着的时候停下的那一轮，不用再为它启动一个进程
  await g.install('fresh');
  const again = g.holdChange(), requestId = id(), nothing = other.say('还是不说了', requestId), { length } = g.clients;
  await again.began;
  await g.post('interrupt', { sessionId: other.sessionId, requestId });
  again.release();
  assert.equal((await nothing).status, 'interrupted');
  assert.deepEqual([await g.shared(), g.clients.length], [['fresh'], length]);
});

test('正在 DeepSeek 上跑的那一轮不会被掐断，答完旧连接才关；同一段对话接着在新连接里说', async t => {
  const g = await gateway(t);
  const a = await g.chat('deepseek'), b = await g.chat('deepseek'), long = g.slow('慢慢写');
  const answer = a.say('慢慢写');
  await long.began;
  const old = g.turns.at(-1).client;
  assert.equal((await g.save(['skill:sky'])).status, 200);
  assert.equal((await b.say('另一段')).status, 'completed');
  const fresh = g.turns.at(-1).client;
  assert.notEqual(fresh, old);
  assert.deepEqual([old.extensions.length, fresh.extensions.length], [4, 1]);
  assert.ok(!g.ended.has(old));
  long.release();
  assert.deepEqual([(await answer).status, (await answer).text], ['completed', '收到']);
  assert.ok(g.ended.has(old));
  assert.equal((await a.say('接着说')).status, 'completed');
  assert.deepEqual(g.opened.at(-1), { method: 'thread/resume', client: fresh });
  assert.ok(!g.ended.has(fresh));

  // 连接刚拿到手、还没开口的那一轮，也算在跑
  await g.save(['mcp:paper']);
  const opening = g.slow('thread/resume'), next = b.say('刚要说');
  await opening.began;
  const { client } = g.opened.at(-1);
  await g.save([]);
  assert.ok(!g.ended.has(client));
  opening.release();
  assert.equal((await next).status, 'completed');
  assert.equal(g.turns.at(-1).client, client);
  assert.ok(g.ended.has(client));
});

test('DeepSeek 用的东西没变就不换连接，变了才换，闲着的旧连接马上关', async t => {
  const g = await gateway(t);
  const ds = await g.chat('deepseek');
  await ds.say('一');
  const { client } = g.turns.at(-1);
  await g.save(['mcp:paper', 'plugin:print@demo', 'skill:sky']);
  await g.install('key', 'x ghp_' + 'a'.repeat(36));
  const { failed } = await (await g.save(['mcp:paper', 'plugin:print@demo', 'skill:sky', 'skill:key'])).json();
  assert.deepEqual(failed, [{ id: 'skill:key', reason: '里面有疑似密钥。' }]);
  await g.save(['mcp:paper', 'plugin:print@demo', 'skill:sky']);
  await ds.say('二');
  assert.equal(g.turns.at(-1).client, client);
  assert.ok(!g.ended.has(client));
  await g.save(['mcp:paper']);
  assert.ok(g.ended.has(client));
  await ds.say('三');
  assert.notEqual(g.turns.at(-1).client, client);
});

test('两个标签页各拨一个，前后脚都在路上：两下都算数，谁也不会把对方的拨回去', async t => {
  const g = await gateway(t);
  const saves = t.mock.method(DesktopSharing.prototype, 'save').mock;
  const change = g.holdChange(), first = g.turn({ 'skill:sky': false });
  await change.began;
  const second = g.turn({ 'mcp:paper': false });
  while (saves.callCount() < 2) await delay(5);
  change.release();
  assert.deepEqual([(await first).status, (await second).status], [200, 200]);
  assert.deepEqual((await (await second).json()).selected, { deepseek: ['plugin:print@demo'] });
  // 另一页拿着更早的清单，拨的是卸载了的，也只是没有用
  await g.uninstall('sky');
  assert.deepEqual((await (await g.turn({ 'skill:sky': true })).json()).selected, { deepseek: ['plugin:print@demo'] });
});

test('旧进程还没放开这段对话，接着说和归档都等一等；别的错误不重试，停下就不等', async t => {
  const g = await gateway(t);
  const ds = await g.chat('deepseek'), tries = method => g.opened.filter(call => call.method === method).length;
  const waiting = ['thread 1 already has an active writer', 'thread 1 is closing; retry thread/resume after the thread is closed'];
  await ds.say('一');
  await g.save([]);
  g.refusals['thread/resume'] = [...waiting];
  assert.equal((await ds.say('二')).status, 'completed');
  assert.equal(tries('thread/resume'), 3);
  assert.equal(g.turns.length, 2, '话只说了一遍');

  await g.save(['mcp:paper']);
  g.refusals['thread/resume'] = ['no rollout found'];
  assert.equal((await ds.say('三')).status, 'failed');
  assert.equal(tries('thread/resume'), 4);

  g.refusals['thread/resume'] = Array(20).fill(waiting[0]);
  const requestId = id(), stopped = ds.say('四', requestId);
  await delay(100);
  await g.post('interrupt', { sessionId: ds.sessionId, requestId });
  assert.equal((await stopped).status, 'interrupted');
  assert.ok(tries('thread/resume') < 10);

  g.refusals['thread/archive'] = [...waiting];
  const archive = ({ sessionId }) => g.post('organize', { sessionId, change: { archived: true } });
  assert.equal((await archive(ds)).status, 200);
  assert.equal(tries('thread/archive'), 3);

  // 归档正等着，这时又换了一次连接：接着用新的，已经关掉的那个不能再被拉起来
  const late = await g.chat('deepseek');
  g.refusals['thread/archive'] = Array(5).fill(waiting[0]);
  const archiving = archive(late);
  while (tries('thread/archive') < 7) await delay(5);
  await g.save([]);
  assert.equal((await archiving).status, 200);
  assert.ok(!g.ended.has(g.opened.at(-1).client));
});

test('DeepSeek 的令牌失效说的是 DeepSeek，不会当成 ChatGPT 掉了登录', async t => {
  const g = await gateway(t);
  const ds = await g.chat('deepseek'), gpt = await g.chat();
  await gpt.say('你好');
  const failed = await ds.say('401');
  assert.match(failed.note, /DeepSeek.*令牌无效/);
  await gpt.say('还在');
  await ds.say('还在');
  assert.equal(g.clients.length, 2);
  assert.equal(g.ended.size, 0);
});

test('GPT 的那几项：网关一起来就有，没接 DeepSeek 也一样；重新打开小蓝时跟上桌面，答到一半的不换', { timeout: 20000 }, async t => {
  const g = await gateway(t, { deepseek: null }, listed);
  const sky = () => read(path.join(g.gpt, skill, 'SKILL.md'));
  await g.idle();
  assert.deepEqual([await g.given(), await sky(), g.native().length], [[['sky'], ['print']], 'sky', 1], '第一个进程就带着，不用再换');
  const chat = await g.chat(), long = g.slow('慢慢写'), requestId = id();
  await g.idle();
  const answer = chat.say('慢慢写', requestId);
  await long.began;
  const { client } = g.turns.at(-1);
  assert.deepEqual(client.extensions.slice(2), ['plugins.print@starry-shared.enabled=true']);

  // 桌面更新了，又开了一段新对话：先不换，排着队的下一句也不会被当成换了账号
  await g.install('sky', 'better');
  await g.post('queue', { sessionId: chat.sessionId, id: id(), requestId, text: '排着队的' });
  await g.chat();
  await g.idle();
  assert.deepEqual([await sky(), g.ended.has(client)], ['sky', false]);
  long.release();
  assert.deepEqual([(await answer).status, (await answer).note], ['completed', undefined]);
  assert.deepEqual(g.turns.map(turn => [turn.text, turn.client === client]), [['慢慢写', true], ['排着队的', true]]);

  await g.post('sessions', { sessionId: chat.sessionId });
  await g.idle();
  assert.deepEqual([await sky(), g.ended.has(client)], ['better', true]);
  for (let i = 0; i < 400 && g.native().at(-1) === client; i++) await delay(5);
  const next = g.native().at(-1);
  await chat.say('接着说');
  assert.equal(g.turns.at(-1).client, next, '新进程在开口之前就起好了');
  assert.deepEqual(g.opened.at(-1), { method: 'thread/resume', client: next });
});

test('GPT 开口不翻桌面，正赶上在换才等它换完；打开小蓝和 DeepSeek 都不用等', { timeout: 20000 }, async t => {
  const g = await gateway(t, {}, listed);
  const gpt = await g.chat(), ds = await g.chat('deepseek');
  await g.idle();
  const looks = t.mock.method(DesktopSharing.prototype, 'tidy').mock;
  await gpt.say('一');
  assert.equal(looks.callCount(), 0);
  const { client } = g.turns.at(-1);

  await g.install('sky', 'better');
  const change = g.holdChange('openai-codex-home');
  assert.equal((await g.post('sessions', { sessionId: gpt.sessionId })).status, 200);
  await change.began;
  const answer = gpt.say('二');
  assert.equal((await ds.say('DeepSeek 的')).status, 'completed');
  await delay(50);
  assert.deepEqual(g.turns.map(turn => turn.text), ['一', 'DeepSeek 的']);
  change.release();
  assert.equal((await answer).status, 'completed');
  assert.notEqual(g.turns.at(-1).client, client);
  assert.equal(await read(path.join(g.gpt, skill, 'SKILL.md')), 'better');

  // 正在换的时候关掉小蓝：换完就完了，不再起新进程
  await g.install('sky', 'best');
  const last = g.holdChange('openai-codex-home'), { length } = g.clients;
  await g.post('sessions', { sessionId: gpt.sessionId });
  await last.began;
  g.stop = null;
  await g.shut();
  last.release();
  await g.idle();
  await delay(50);
  assert.deepEqual([g.clients.length, await read(path.join(g.gpt, skill, 'SKILL.md'))], [length, 'best']);
});

test('GPT 的名单写坏了、抄不成，都不耽误聊天，下次再来', async t => {
  const g = await gateway(t, {}, 'skill:sky');
  const gpt = await g.chat();
  await g.idle();
  assert.equal((await gpt.say('一')).status, 'completed');
  await assert.rejects(readdir(g.gpt), { code: 'ENOENT' });
  await g.allow(listed);
  t.mock.method(DesktopSharing.prototype, 'arrange', async () => { throw Error('disk'); }, { times: 1 });
  const open = async () => { await g.post('sessions', { sessionId: gpt.sessionId }); await g.idle(); };
  await open();
  assert.deepEqual([(await gpt.say('二')).status, await g.given()], ['completed', [[], []]]);
  await open();
  assert.deepEqual([(await gpt.say('三')).status, await g.given()], ['completed', [['sky'], ['print']]]);
});
