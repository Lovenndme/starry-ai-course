import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { desktopExtensions, directory, segment } from './desktop-extensions.mjs';
import { Problem } from './storage.mjs';

// These two subtrees belong exclusively to the local gateway. Never edit a
// user's config.toml, install into the source, or mount a desktop directory.
const market = 'starry-shared';
const marker = '.starry-selection.json';
const managed = [['skills', market], ['plugins', 'cache', market]];
// GPT stays on the native desktop profile. Only the isolated DeepSeek profile
// can opt into copied extensions.
const homes = { deepseek: 'codex-home' };
const unsafe = () => new Problem(409, '共享目录不安全或已有其他文件，请检查小蓝的本地配置。');
function contains(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
const overlap = (a, b) => contains(a, b) || contains(b, a);
const validId = id => typeof id === 'string' && /^(?:(?:skill|mcp):[\w-]{1,80}|plugin:[\w-]{1,80}@[\w-]{1,80})$/.test(id);

async function owned(root, parts) {
  let dir = root;
  for (const part of parts) {
    dir = path.join(dir, part);
    const info = await lstat(dir).catch(e => { if (e.code !== 'ENOENT') throw e; });
    if (!info) return;
    if (!info.isDirectory() || info.isSymbolicLink()) throw unsafe();
  }
  const file = path.join(dir, marker);
  const info = await lstat(file).catch(() => null);
  if (!info?.isFile() || info.nlink !== 1 || info.size > 65536) throw unsafe();
  let state;
  try { state = JSON.parse(await readFile(file, 'utf8')); } catch { throw unsafe(); }
  if (state?.owner !== market || !Array.isArray(state.ids) || !state.ids.every(validId) ||
      !Array.isArray(state.plugins) || !state.plugins.every(segment)) throw unsafe();
  return state;
}

// Keep the same configuration on cold start, permissions changes, and native
// thread resume. Only registry names and our private cache path reach argv.
export async function sharingFlags(home) {
  const state = await owned(home, managed[1]);
  if (!state?.plugins.length) return [];
  return [
    'marketplaces.' + market + '={source_type="local",source=' + JSON.stringify(path.join(home, ...managed[1])) + '}',
    ...state.plugins.map(name => 'plugins.' + name + '@' + market + '.enabled=true'),
  ];
}

const skip = /^(?:\.|node_modules$|__pycache__$|(?:sessions?|archived_sessions|work|workspaces?|history|memories|logs?|credentials|secrets|tokens?|auth|config)(?:\.|$))|\.(?:jsonl|sqlite\d*|db|pem|key|pfx|p12|env|log|pyc)$/i;
async function copySkills(source, target, budget) {
  if (!await directory(source)) throw unsafe();
  await mkdir(target, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (skip.test(entry.name)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (++budget.files > 4000) throw new Problem(400, '所选扩展文件太多，请减少共享项目。');
    if (entry.isDirectory() && !entry.isSymbolicLink()) { await copySkills(from, to, budget); continue; }
    const info = await lstat(from);
    if (!info.isFile() || info.nlink !== 1) throw new Problem(409, '扩展包含文件链接，无法安全共享。');
    if ((budget.size += info.size) > 64 * 1024 * 1024) throw new Problem(400, '所选扩展超过 64 MB，请减少共享项目。');
    const bytes = await readFile(from);
    if (/-----BEGIN (?:\w+ )?PRIVATE KEY-----|\b(?:gh[pousr]_|sk-)[\w-]{24,}/.test(bytes.toString('latin1'))) {
      throw new Problem(400, '所选扩展包含疑似凭据，未共享。');
    }
    await writeFile(to, bytes, { mode: info.mode & 0o100 ? 0o700 : 0o600, flag: 'wx' });
  }
}

async function json(file, data) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
}

async function stage(folder, items) {
  // An empty selection still needs a private destination for the old snapshot.
  await mkdir(folder, { mode: 0o700 });
  const [skills, plugins] = managed.map((_, i) => path.join(folder, String(i)));
  const manifest = { name: market, plugins: [] };
  const servers = Object.create(null);
  const used = new Set();
  const budget = { size: 0, files: 0 };
  const packages = [];
  for (const item of items) {
    if (item.type === 'skill') await copySkills(item.folder, path.join(skills, item.name), budget);
    if (item.type === 'plugin') packages.push(item);
    if (item.type === 'mcp') servers[item.name] = item.server;
  }
  // Register selected MCPs through Codex's native plugin loader, so neither
  // command arguments nor endpoint URLs are exposed in the process list.
  if (Object.keys(servers).length) packages.push({ name: 'starry-local-mcp', version: '1.0.0', servers });
  for (const { name, version, skills: folders, servers } of packages) {
    const key = name.toLowerCase();
    if (used.has(key)) throw new Problem(400, '不能同时共享两个同名插件。');
    used.add(key);
    const dir = path.join(plugins, name, version);
    const meta = { name, version };
    if (folders?.length) {
      meta.skills = './skills/';
      for (const { name, folder } of folders) await copySkills(folder, path.join(dir, 'skills', name), budget);
    }
    if (Object.keys(servers).length) {
      for (const server of Object.keys(servers)) {
        const id = 'mcp:' + server.toLowerCase();
        if (used.has(id)) throw new Problem(400, '共享项包含同名 MCP 服务。');
        used.add(id);
      }
      meta.mcpServers = './.mcp.json';
      await json(path.join(dir, '.mcp.json'), { mcpServers: servers });
    }
    await json(path.join(dir, '.codex-plugin', 'plugin.json'), meta);
    manifest.plugins.push({ name, source: { source: 'local', path: './' + name + '/' + version } });
  }
  if (packages.length) await json(path.join(plugins, '.agents/plugins/marketplace.json'), manifest);
  const state = { owner: market, ids: items.map(item => item.id), plugins: packages.map(p => p.name) };
  if (items.some(i => i.type === 'skill')) await json(path.join(skills, marker), state);
  // Keep an explicit empty marker so clearing the defaults stays cleared on
  // the next catalog read.
  await json(path.join(plugins, marker), state);
}

export class DesktopSharing {
  constructor(config) { this.config = config; }

  async catalog() {
    const { dir, sourceCodexHome, deepseek, workspace } = this.config;
    const state = await owned(dir, [homes.deepseek, ...managed[1]]) ??
      await owned(dir, [homes.deepseek, ...managed[0]]);
    let entries, warning;
    try { entries = await desktopExtensions(sourceCodexHome, [dir, workspace]); }
    catch {
      // Uninstall must remain possible after a missing or broken desktop config.
      entries = new Map();
      warning = '无法读取本机 Codex 配置，仍可关闭共享。';
    }
    for (const id of state?.ids || []) {
      if (!entries.has(id)) entries.set(id, { id, type: id.split(':')[0], label: id.split(':')[1], blocked: '来源已失效' });
    }
    // First use starts with every portable item checked. An explicit marker
    // with an empty list means the user deliberately disabled everything.
    const selected = { deepseek: state ? state.ids : [...entries.values()].filter(item => !item.blocked).map(item => item.id) };
    const items = Array.from(entries.values(), ({ id, type, label, blocked, note }) => ({ id, type, label, blocked, note }));
    const revision = createHash('sha256').update(JSON.stringify([selected, [...entries.values()]])).digest('hex');
    return { entries, view: { selected, items, revision, warning } };
  }

  async save({ selected, revision }) {
    const { entries, view } = await this.catalog();
    if (revision !== view.revision) throw new Problem(409, '共享列表已变化，请刷新后重新选择。');
    const providers = ['deepseek'];
    if (!selected || typeof selected !== 'object' || Object.keys(selected).length !== 1 ||
        !Array.isArray(selected.deepseek) || selected.deepseek.length > 128 ||
        new Set(selected.deepseek).size !== selected.deepseek.length) throw new Problem(400, '共享选项无效。');
    const { dir, sourceCodexHome, workspace, deepseek } = this.config;
    if (!deepseek && selected.deepseek?.length) throw new Problem(400, 'DeepSeek 未配置，请先取消此列的共享。');
    const root = await realpath(dir);
    const src = await realpath(sourceCodexHome).catch(() => path.resolve(sourceCodexHome));
    const work = await realpath(workspace).catch(() => path.resolve(workspace));
    if (overlap(src, root) || overlap(src, work)) throw unsafe();
    const temp = await mkdtemp(path.join(root, '.sharing-'));
    const changes = [];
    let cleanup = true;
    try {
      for (const provider of providers) {
        const ids = selected[provider];
        if (!ids.length && !view.selected[provider].length) continue;
        const items = ids.map(id => entries.get(id));
        if (items.some(e => !e || e.blocked)) throw new Problem(400, '请选择本机可共享的项目。');
        const home = path.join(root, homes[provider]);
        if (overlap(work, home)) throw unsafe();
        const batch = path.join(temp, provider);
        await stage(batch, items);
        for (const [index, parts] of managed.entries()) {
          const before = await owned(root, [homes[provider], ...parts]);
          const next = path.join(batch, String(index));
          const exists = !!await directory(next);
          if (!before && !exists) continue;
          const dest = path.join(home, ...parts);
          await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
          if (!await directory(root, homes[provider], ...parts.slice(0, -1))) throw unsafe();
          changes.push({ dest, backup: next + '-old', next, before, exists });
        }
      }
      // All copies and validation have finished before the first visible change.
      for (const change of changes) {
        if (change.before) { await rename(change.dest, change.backup); change.moved = true; }
        if (change.exists) { await rename(change.next, change.dest); change.installed = true; }
      }
    } catch (error) {
      for (const c of changes.reverse()) {
        try {
          if (c.installed) await rename(c.dest, c.next);
          if (c.moved) await rename(c.backup, c.dest);
        } catch { cleanup = false; }
      }
      throw error instanceof Problem ? error : new Problem(409, '无法更新共享项目，请检查文件后重试。');
    } finally {
      if (cleanup) await rm(temp, { recursive: true, force: true }).catch(() => {});
    }
  }
}
