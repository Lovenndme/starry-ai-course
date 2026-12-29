import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { credential, desktopExtensions, directory, readPlugin, readServer, readSkill, segment, text } from './desktop-extensions.mjs';
import { Problem } from './storage.mjs';

// These two subtrees belong exclusively to the local gateway. Never edit a
// user's config.toml, install into the source, or mount a desktop directory.
const market = 'starry-shared';
const marker = '.starry-selection.json';
const managed = [['skills', market], ['plugins', 'cache', market]];
// Each profile is a home of its own and gets copies of its own. DeepSeek has all
// that was not switched off. GPT comes with the plugins of the ChatGPT account,
// and has only what the owner of this computer put on a list.
const profiles = {
  deepseek: { home: 'codex-home', temp: '.sharing-', find: desktopExtensions },
  openai: { home: 'openai-codex-home', temp: '.gpt-sharing-', find: listed },
};
const unsafe = () => new Problem(409, '共享目录不安全或已有其他文件，请检查小蓝的本地配置。');
function contains(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
const overlap = (a, b) => contains(a, b) || contains(b, a);
const validId = id => typeof id === 'string' && /^(?:(?:skill|mcp):[\w-]{1,80}|plugin:[\w-]{1,80}@[\w-]{1,80})$/.test(id);

// The list says what one person has installed, so it stays with their data. No
// list is an empty one. A broken list says nothing, so nothing is touched.
async function listed(source, roots, declared) {
  const ids = JSON.parse(await text(path.join(roots[0], 'gpt-extensions.json')) ?? '[]');
  if (!Array.isArray(ids) || !ids.every(validId)) throw unsafe();
  if (!ids.length) return new Map();
  const entries = await desktopExtensions(source, roots, declared);
  return new Map([...entries].filter(([id]) => ids.includes(id)));
}

// Windows will not rename a folder while anything in it is open, and a virus
// scan or the search index opens new files for a moment.
const held = error => ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
async function move(from, to) {
  for (let wait = 16; ; wait *= 2) {
    try { return await rename(from, to); }
    catch (error) {
      if (!held(error) || wait > 1024) throw error;
      await delay(wait);
    }
  }
}

// A swap takes the folder away for an instant, so look again before judging.
const owned = (root, parts) => look(root, parts).catch(() => look(root, parts));
async function look(root, parts) {
  let dir = root;
  for (const part of parts) {
    dir = path.join(dir, part);
    const info = await lstat(dir).catch(e => { if (e.code !== 'ENOENT') throw e; });
    if (!info) return;
    if (!info.isDirectory() || info.isSymbolicLink()) throw unsafe();
  }
  const file = path.join(dir, marker);
  const info = await lstat(file).catch(() => null);
  if (!info?.isFile() || info.nlink !== 1 || info.size > 1024 * 1024) throw unsafe();
  let state;
  try { state = JSON.parse(await readFile(file, 'utf8')); } catch { throw unsafe(); }
  const { owner, ids, plugins, off = [], failed = [] } = state ?? {};
  if (owner !== market || ![ids, off].every(list => Array.isArray(list) && list.every(validId)) ||
      !Array.isArray(plugins) || !plugins.every(segment) || !Array.isArray(failed)) throw unsafe();
  return state;
}

// Keep the same configuration on cold start, permissions changes, and native
// thread resume. Only registry names and our private cache path reach argv.
export async function sharingFlags(home, plan = false) {
  const state = await owned(home, managed[1]);
  if (plan) {
    // Every process finds the skills in its home by itself. Close them one by one.
    const skills = (state?.ids || []).filter(id => id.startsWith('skill:'))
      .map(id => path.join(home, ...managed[0], id.slice('skill:'.length), 'SKILL.md'));
    return skills.length ? ['skills.config=[' + skills.map(file => '{path=' + JSON.stringify(file) + ',enabled=false}') + ']'] : [];
  }
  // A conversation moves to a new process when the extensions change, and only
  // one process may have it open. Let go of it as soon as we ask.
  const flags = ['thread_unload_delay_secs=0'];
  if (!state?.plugins.length) return flags;
  return [
    ...flags,
    'marketplaces.' + market + '={source_type="local",source=' + JSON.stringify(path.join(home, ...managed[1])) + '}',
    ...state.plugins.map(name => 'plugins.' + name + '@' + market + '.enabled=true'),
  ];
}

const skip = /^(?:\.|node_modules$|__pycache__$|(?:sessions?|archived_sessions|work|workspaces?|history|memories|logs?|credentials|secrets|tokens?|auth|config)(?:\.|$))|\.(?:jsonl|sqlite\d*|db|pem|key|pfx|p12|env|log|pyc)$/i;
// A file the desktop has open spoils its own extension only, and not for long.
const busy = () => { throw new Problem(409, '有文件正被占用，过一会儿再试。'); };
async function copySkills(source, target, budget) {
  if (!await directory(source).catch(busy)) busy();
  await mkdir(target, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(source, { withFileTypes: true }).catch(busy)) {
    if (skip.test(entry.name)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (++budget.files > 4000) throw new Problem(400, '文件太多或太大。');
    if (entry.isDirectory() && !entry.isSymbolicLink()) { await copySkills(from, to, budget); continue; }
    const info = await lstat(from).catch(busy);
    if (!info.isFile() || info.nlink !== 1) throw new Problem(400, '里面有文件链接。');
    if ((budget.size += info.size) > 64 * 1024 * 1024) throw new Problem(400, '文件太多或太大。');
    const bytes = await readFile(from).catch(busy);
    if (credential.test(bytes.toString('latin1'))) throw new Problem(400, '里面有疑似密钥。');
    await writeFile(to, bytes, { mode: info.mode & 0o100 ? 0o700 : 0o600, flag: 'wx' });
  }
}

// Names, sizes and times are enough to notice that the desktop's files changed.
async function fingerprint({ type, name, folder, version, skills, server, servers }) {
  const seen = [version, server || servers];
  async function walk(dir, at) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (skip.test(entry.name) || seen.length > 4000) continue;
      const file = path.join(dir, entry.name), here = at + '/' + entry.name;
      if (entry.isDirectory()) { seen.push(here); await walk(file, here); continue; }
      const { size, mtimeMs } = await lstat(file);
      seen.push([here, size, mtimeMs]);
    }
  }
  for (const part of type === 'skill' ? [{ name, folder }] : skills || []) await walk(part.folder, part.name);
  return createHash('sha256').update(JSON.stringify(seen)).digest('hex').slice(0, 16);
}

async function json(file, data) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
}

// Whatever cannot be copied is left out and named. The others go ahead.
async function stage(folder, items, off, prints) {
  const [skills, plugins] = managed.map((_, i) => path.join(folder, String(i)));
  const manifest = { name: market, plugins: [] };
  const servers = Object.create(null);
  const used = new Set(['plugin:starry-local-mcp']);
  let budget = { size: 0, files: 0 };
  const ids = [], failed = [];
  async function pack({ name, version, skills: folders, servers }) {
    const dir = path.join(plugins, name, version);
    const meta = { name, version };
    if (folders?.length) {
      meta.skills = './skills/';
      for (const { name, folder } of folders) await copySkills(folder, path.join(dir, 'skills', name), budget);
    }
    if (Object.keys(servers).length) {
      meta.mcpServers = './.mcp.json';
      await json(path.join(dir, '.mcp.json'), { mcpServers: servers });
    }
    await json(path.join(dir, '.codex-plugin', 'plugin.json'), meta);
    manifest.plugins.push({ name, source: { source: 'local', path: './' + name + '/' + version } });
  }
  for (const item of items) {
    const { id, type, name } = item;
    const names = (type === 'plugin' ? ['plugin:' + name, ...Object.keys(item.servers).map(key => 'mcp:' + key)]
      : type === 'mcp' ? [id] : []).map(key => key.toLowerCase());
    const taken = names.find(key => used.has(key));
    if (taken) {
      failed.push({ id, reason: taken.startsWith('mcp:') ? '有同名的 MCP 已经打开了。' : '有同名的插件已经打开了。' });
      continue;
    }
    const before = { ...budget };
    try {
      if (type === 'skill') await copySkills(item.folder, path.join(skills, name), budget);
      if (type === 'plugin') await pack(item);
      if (type === 'mcp') servers[name] = item.server;
      for (const key of names) used.add(key);
      ids.push(id);
    } catch (error) {
      if (!(error instanceof Problem)) throw error;
      failed.push({ id, reason: error.message });
      if (error.status === 409) delete prints[id];
      budget = before;
      await rm(path.join(type === 'skill' ? skills : plugins, name), { recursive: true, force: true });
    }
  }
  // Register selected MCPs through Codex's native plugin loader, so neither
  // command arguments nor endpoint URLs are exposed in the process list.
  if (Object.keys(servers).length) await pack({ name: 'starry-local-mcp', version: '1.0.0', servers });
  if (manifest.plugins.length) await json(path.join(plugins, '.agents/plugins/marketplace.json'), manifest);
  const state = { owner: market, ids, plugins: manifest.plugins.map(p => p.name), off, failed, prints };
  // Either folder alone can tell what was chosen, also when nothing is on.
  for (const dir of [skills, plugins]) await json(path.join(dir, marker), state);
  return state;
}

const copied = ({ ids, prints }) => ids.map(id => [id, prints?.[id]]);

// Whatever can be copied and was not switched off. Of two with the same name,
// the one already in use comes first and stays.
const wanted = (entries, state, off) => [...new Set([...state?.ids || [], ...entries.keys()])]
  .filter(id => entries.has(id) && !entries.get(id).blocked && !off.includes(id));

export class DesktopSharing {
  constructor(config, changed = () => {}, profile = 'deepseek') {
    Object.assign(this, profiles[profile]);
    this.config = config;
    this.changed = changed;
    this.last = Promise.resolve();
  }

  // One change at a time, in the order they came.
  queue(job) {
    const run = this.last.then(job);
    this.last = run.catch(() => {});
    return run;
  }

  async catalog() {
    const { dir, sourceCodexHome, workspace } = this.config;
    // A swap does skills first. Reading in reverse always finds one of the two.
    const plugins = await owned(dir, [this.home, ...managed[1]]);
    const skills = await owned(dir, [this.home, ...managed[0]]);
    const state = plugins ?? skills;
    const declared = [...state?.ids || [], ...state?.off || []].some(id => !id.startsWith('skill:'));
    let entries, warning;
    try { entries = await this.find(sourceCodexHome, [dir, workspace], declared); }
    catch {
      // Switching off must remain possible after a missing or broken desktop config.
      entries = await this.copies(state?.ids || []);
      warning = 'Codex 的设置读不出来，先照上次的用。';
    }
    // Only what was switched off is written down, and for good. A new extension
    // starts switched on. Older markers know just the opposite, what was on.
    const off = state?.off ?? (state && !warning
      ? [...entries.keys()].filter(id => !entries.get(id).blocked && !state.ids.includes(id)) : []);
    // One that was only in use at the time gets another try before the next turn.
    const stuck = (state?.failed || []).map(item => item?.id).filter(id => state.prints?.[id]);
    const items = Array.from(entries.values(), ({ id, type, label, about, icon, note, blocked }) =>
      ({ id, type, label, about, icon, note, blocked }));
    return { entries, state, whole: !!state && isDeepStrictEqual(skills, plugins), warning, off,
      view: { warning, selected: { deepseek: wanted(entries, state, off).filter(id => !stuck.includes(id)) }, items } };
  }

  // What was shared last time, as far as the copies themselves can tell.
  async copies(ids) {
    const home = path.join(this.config.dir, this.home);
    const local = await readFile(path.join(home, ...managed[1], 'starry-local-mcp', '1.0.0', '.mcp.json'), 'utf8')
      .then(JSON.parse).catch(() => ({}));
    const entries = await Promise.all(ids.map(async id => {
      const [type, name] = id.split(/[:@]/);
      const entry = type === 'skill' ? await readSkill(path.join(home, ...managed[0], name), name)
        : type === 'mcp' ? readServer(name, local.mcpServers?.[name], [])
          : await readPlugin(home, name + '@' + market, new Set(), []).catch(() => {});
      return entry && [id, { ...entry, id }];
    }));
    return new Map(entries.filter(Boolean));
  }

  // The page says which switches moved, never what it thinks is on. So two
  // pages, or one with an old list, cannot undo each other.
  save({ moved }) {
    return this.queue(async () => {
      if (!moved || Object.entries(moved).some(([id, on]) => !validId(id) || typeof on !== 'boolean')) {
        throw new Problem(400, '共享选项无效。');
      }
      const now = await this.catalog();
      const off = now.off.filter(id => !moved[id]);
      for (const id of now.entries.keys()) if (moved[id] === false && !off.includes(id)) off.push(id);
      const failed = await this.arrange(off, now);
      // Told once, when it stops working or somebody tries to switch it on.
      const known = (now.state?.failed || []).map(item => item.id);
      const news = failed.filter(({ id }) => moved[id] || !known.includes(id));
      const { view } = await this.catalog();
      return { ...view, failed: news, selected: { deepseek: view.selected.deepseek.filter(id => !news.some(item => item.id === id)) } };
    });
  }

  // Follow whatever changed on the desktop. When its settings cannot be read,
  // that says nothing about what is installed, so nothing is touched.
  tidy() {
    return this.queue(async () => {
      const now = await this.catalog();
      if (!now.warning) await this.arrange(now.off, now);
    });
  }

  async arrange(off, { entries, state, whole, warning }) {
    const items = wanted(entries, state, off).map(id => entries.get(id));
    if (!state && !items.length && !off.length) return [];
    // An older marker remains one until the desktop can tell what else there was.
    if (warning && !state?.off) off = undefined;
    const prints = Object.fromEntries(await Promise.all(items.map(async item =>
      [item.id, await fingerprint(item).catch(() => {})])));
    if (whole && isDeepStrictEqual([state.off, state.prints], [off, prints])) return state.failed;
    const { dir, sourceCodexHome, workspace } = this.config;
    const root = await realpath(dir);
    const src = await realpath(sourceCodexHome).catch(() => path.resolve(sourceCodexHome));
    const work = await realpath(workspace).catch(() => path.resolve(workspace));
    const home = path.join(root, this.home);
    if (overlap(src, root) || overlap(src, work) || overlap(work, home)) throw unsafe();
    // A turn that was still using an old copy may have kept it from going.
    for (const name of await readdir(root)) {
      if (name.startsWith(this.temp)) await rm(path.join(root, name), { recursive: true, force: true }).catch(() => {});
    }
    const temp = await mkdtemp(path.join(root, this.temp));
    const changes = [];
    let cleanup = true;
    try {
      const fresh = await stage(temp, items, off, prints);
      for (const [index, parts] of managed.entries()) {
        const before = await owned(root, [this.home, ...parts]);
        const next = path.join(temp, String(index));
        const dest = path.join(home, ...parts);
        await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
        if (!await directory(root, this.home, ...parts.slice(0, -1))) throw unsafe();
        changes.push({ dest, backup: next + '-old', next, before });
      }
      if (whole && isDeepStrictEqual(copied(state), copied(fresh))) {
        // The model gets the same as before. Only what we remember changed.
        for (const { next, dest } of changes) await move(path.join(next, marker), path.join(dest, marker));
        return fresh.failed;
      }
      // All copies and validation have finished before the first visible change.
      for (const change of changes) {
        if (change.before) { await move(change.dest, change.backup); change.moved = true; }
        await move(change.next, change.dest);
        change.installed = true;
      }
      return fresh.failed;
    } catch (error) {
      for (const c of changes.reverse()) {
        try {
          if (c.installed) await move(c.dest, c.next);
          if (c.moved) await move(c.backup, c.dest);
        } catch { cleanup = false; }
      }
      if (error instanceof Problem) throw error;
      throw new Problem(409, held(error) ? '没能换上，有文件正被占用。过一会儿再试。' : '无法更新共享项目，请检查文件后重试。');
    } finally {
      // Even after a step back, a process started meanwhile may have seen half.
      if (changes.some(c => c.moved || c.installed)) this.changed();
      if (cleanup) await rm(temp, { recursive: true, force: true }).catch(() => {});
    }
  }
}
