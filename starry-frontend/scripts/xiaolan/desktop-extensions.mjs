// Read only the desktop's extension declarations. Never start a desktop App
// Server to enumerate them: starting it can also launch every personal MCP.
import path from 'node:path';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { parse } from 'smol-toml';
import { Problem } from './storage.mjs';

export const segment = name => typeof name === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(name) &&
  !/^(con|prn|aux|nul|com\d|lpt\d|constructor|prototype)$/i.test(name);
const versionName = name => /^[a-z0-9][a-z0-9._+-]{0,79}$/i.test(name) && !name.endsWith('.');
const byVersion = new Intl.Collator('en', { numeric: true });
const readable = /^[\p{L}\p{N} &·+._-]{1,64}$/u;
const pictures = new Map([['png', 'image/png'], ['svg', 'image/svg+xml'], ['webp', 'image/webp'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg']]);
export const credential = /-----BEGIN (?:\w+ )?PRIVATE KEY-----|\b(?:gh[pousr]_|sk-)[\w-]{24,}/;
const unavailable = '要靠 Codex 桌面版，或者要单独登录。';
const incomplete = '插件文件不全。';

// Refuse links at every level, including junctions and files with hard links.
export async function directory(root, ...parts) {
  let folder = root;
  for (const part of ['', ...parts]) {
    folder = path.join(folder, part);
    const info = await lstat(folder).catch(e => { if (e.code !== 'ENOENT') throw e; });
    if (!info?.isDirectory() || info.isSymbolicLink()) return;
  }
  return folder;
}

export async function text(name, max = 2 * 1024 * 1024) {
  const info = await lstat(name).catch(e => { if (e.code !== 'ENOENT') throw e; });
  if (!info) return;
  if (!info.isFile() || info.nlink !== 1 || info.size > max) throw new Problem(400, '请检查 Codex 扩展文件的类型和大小。');
  return (await readFile(name, 'utf8')).replace(/^\uFEFF/, '');
}

// Enough YAML for one text: plain, quoted, folded or literal, at the top or
// under a parent key. Anything else counts as missing.
function yaml(source, ...keys) {
  let value = source.replaceAll('\r', '');
  for (const key of keys) {
    const level = /^ *(?=[^\s#])/m.exec(value)?.[0];
    value = new RegExp('^' + level + key + ': *(.*(?:\\n(?:' + level + ' .*| *$))*)', 'm').exec(value)?.[1];
    if (!value) return;
  }
  value = value.trim();
  if (/^[|>]/.test(value)) return value.replace(/^.*\n?/, '').trim();
  if (value[0] === "'") return /^'((?:[^']|'')*)'/.exec(value)?.[1].replaceAll("''", "'");
  if (value[0] === '"') {
    try { return JSON.parse(/^"(?:[^"\\]|\\[^])*"/.exec(value)[0].replace(/\s+/g, ' ')); } catch { return; }
  }
  if (!/^(?:[[{&*!%@`]|- )/.test(value)) return value.replace(/(?:^|\s)#.*/g, '').trim();
}

// One line for the page. The dot in gsap.to(), 3.5 or e.g. ends no sentence.
const sentence = /^.*?(?:[。！？]|(?<!\b[A-Za-z]\.[A-Za-z])[.!?](?= [^a-z]|$))/u;
function line(value, whole = false) {
  if (typeof value !== 'string' || credential.test(value)) return;
  const text = value.replace(/\s+/g, ' ').trim();
  const letters = [...((!whole && sentence.exec(text)?.[0]) || text).replace(/[。.]+$/, '')];
  return (letters.length > 200 ? letters.slice(0, 199).join('') + '…' : letters.join('')) || undefined;
}

// The first small picture that really lies in the extension's own folder.
async function picture(folder, ...names) {
  for (const name of names) {
    const parts = typeof name === 'string' ? name.replace(/^\.\//, '').split('/') : [];
    const mime = pictures.get(/\.(\w+)$/.exec(parts.at(-1))?.[1].toLowerCase());
    if (!mime || parts.some(part => /^\.{0,2}$|[\\:]/.test(part))) continue;
    try {
      if (!await directory(folder, ...parts.slice(0, -1))) continue;
      const file = path.join(folder, ...parts);
      const info = await lstat(file);
      if (info.isFile() && info.nlink === 1 && info.size <= 64 * 1024) {
        return 'data:' + mime + ';base64,' + (await readFile(file)).toString('base64');
      }
    } catch { /* The page has a picture of its own. */ }
  }
}

async function children(root, valid = segment) {
  if (!root) return [];
  return (await readdir(root, { withFileTypes: true }))
    .filter(d => d.isDirectory() && !d.isSymbolicLink() && valid(d.name)).map(d => d.name);
}

// An MCP is an executable, not a URL or command the web client can supply.
// Reject credentials and desktop environment bindings instead of silently
// dropping restrictions or forwarding auth state to another provider.
// Native plugin manifests don't support every config.toml policy. In
// particular, never flatten an enabled_tools restriction into unrestricted use.
const mcpKeys = new Set(['command','args','url','type','enabled','startup_timeout_sec','tool_timeout_sec','cwd']);
const secret = /(?:passw(?:or)?d|secret|authorization|api[-_]?key|bearer\s|cookie|(?:access|refresh)[-_]?token|--(?:token|header|auth|key)\b|[?&]token=|sk-[\w-]{16,}|gh[pousr]_[\w-]{16,})/i;
function portableServer(server, excluded) {
  if (!server || typeof server !== 'object' || (server.enabled !== undefined && server.enabled !== true) ||
      [server.startup_timeout_sec, server.tool_timeout_sec].some(n => n !== undefined && !(Number.isFinite(n) && n > 0)) ||
      Object.keys(server).some(k => !mcpKeys.has(k)) || secret.test(JSON.stringify(server))) return;
  if (server.url !== undefined) {
    if (server.command !== undefined || server.args !== undefined || server.cwd !== undefined ||
        typeof server.url !== 'string' || (server.type && !['http', 'streamable_http'].includes(server.type))) return;
    let url;
    try { url = new URL(server.url); } catch { return; }
    if (url.username || url.password || url.search || url.hash ||
        !(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname)))) return;
    return server;
  }
  if ((server.type && server.type !== 'stdio') || typeof server.command !== 'string' || !server.command ||
      (!path.isAbsolute(server.command) && !/^[\w-][\w.-]*$/.test(server.command)) ||
      (server.args !== undefined && (!Array.isArray(server.args) || !server.args.every(a => typeof a === 'string')))) return;
  if (server.cwd !== undefined && (typeof server.cwd !== 'string' || !path.isAbsolute(server.cwd))) return;
  for (const arg of [server.command, server.cwd, ...(server.args || [])]) {
    if (!arg) continue;
    if (/(?:^|[\\/])(?:\.codex|\.starry)(?:[\\/]|$)|\$\{|%[\w]+%|[\x00-\x1f]/i.test(arg) ||
        excluded.some(root => arg.replaceAll('\\', '/').toLowerCase().includes(root))) return;
  }
  return server;
}

async function skillFolders(root, disabled) {
  const folders = [];
  for (const name of await children(root)) {
    const folder = path.join(root, name);
    const file = path.join(folder, 'SKILL.md');
    if (disabled.has(file.toLowerCase()) || disabled.has(folder.toLowerCase())) continue;
    const info = await lstat(file).catch(() => null);
    if (info?.isFile() && info.nlink === 1) folders.push({ name, folder });
  }
  return folders;
}

// How a skill names and describes itself. What cannot be read is left out.
export async function readSkill(folder, name) {
  const read = async (dir, file) => (dir && await text(path.join(dir, file)).catch(() => {})) || '';
  const look = await read(await directory(folder, 'agents').catch(() => {}), 'openai.yaml');
  const head = /^---[ \t]*\r?\n([^]*?)\n---/.exec(await read(folder, 'SKILL.md'))?.[1] || '';
  const title = yaml(look, 'interface', 'display_name');
  return { type: 'skill', id: 'skill:' + name, name, folder, label: title && readable.test(title) ? title : name,
    about: line(yaml(look, 'interface', 'short_description'), true) || line(yaml(head, 'description')),
    icon: await picture(folder, yaml(look, 'interface', 'icon_large'), yaml(look, 'interface', 'icon_small')) };
}

export function readServer(name, config, excluded) {
  const server = portableServer(config, excluded);
  const online = config?.url !== undefined && !/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?![\w.-])/i.test(config.url);
  return { type: 'mcp', id: 'mcp:' + name, label: name, name, server, about: online ? '连到网上的服务' : '在这台电脑上运行',
    blocked: server ? undefined : unavailable };
}

const plugin = (id, name) => ({ id: 'plugin:' + id, type: 'plugin', name, label: name, blocked: incomplete });
export async function readPlugin(source, id, disabled, excluded) {
  const [name, market, extra] = id.split('@');
  if (!segment(name) || !segment(market) || extra !== undefined || name === 'starry-local-mcp') return;
  const base = await directory(source, 'plugins', 'cache', market, name);
  const version = (await children(base, versionName)).sort(byVersion.compare).at(-1);
  const entry = plugin(id, name);
  if (!version) return entry;
  const folder = path.join(base, version);
  const meta = await directory(folder, '.codex-plugin');
  if (!meta) return entry;
  const manifest = JSON.parse(await text(path.join(meta, 'plugin.json'), 256 * 1024) || '{}');
  if (manifest.name !== name) return entry;
  const look = manifest.interface;
  if (typeof look?.displayName === 'string' && readable.test(look.displayName)) entry.label = look.displayName;
  entry.about = line(look?.shortDescription, true) || line(manifest.description);
  entry.icon = await picture(folder, look?.logo, look?.composerIcon);
  const skills = /^(?:\.\/)?skills\/?$/.test(manifest.skills)
    ? await skillFolders(await directory(folder, 'skills'), disabled) : [];
  const hasSkills = skills.length > 0;
  const servers = Object.create(null);
  let partial = Boolean(manifest.hooks || manifest.apps);
  if (manifest.mcpServers) {
    const data = /^(?:\.\/)?\.mcp\.json$/.test(manifest.mcpServers)
      ? JSON.parse(await text(path.join(folder, '.mcp.json'), 256 * 1024) || '{}') : manifest.mcpServers;
    const configs = data?.mcpServers || data;
    if (configs && typeof configs === 'object') {
      for (const [key, config] of Object.entries(configs)) {
        if (segment(key) && portableServer(config, excluded)) servers[key] = config;
        else partial = true;
      }
    } else partial = true;
  }
  const hasMcp = !!Object.keys(servers).length;
  if (!hasSkills && !hasMcp) return { ...entry, blocked: unavailable };
  return { ...entry, blocked: undefined, version, skills, servers,
    note: partial ? (hasMcp ? '仅一部分' : '仅技能') : undefined };
}

export async function desktopExtensions(source, privateRoots = [], declared = false) {
  if (!await directory(source)) throw new Problem(409, '找不到可用的本机 Codex 目录。');
  let config;
  try {
    const settings = await text(path.join(source, 'config.toml'));
    // Caught halfway through being saved, the file is gone or empty.
    if (!settings && declared) throw Error('unfinished');
    config = parse(settings || '');
  } catch { throw new Problem(409, '无法读取 Codex 配置，请检查 config.toml。'); }
  const entries = [];
  const excluded = [source, ...privateRoots].filter(Boolean).map(s => path.resolve(s).replaceAll('\\', '/').toLowerCase());
  const root = await directory(source, 'skills');
  const disabled = new Set((config.skills?.config || []).filter(s => s.enabled === false && typeof s.path === 'string')
    .map(s => path.resolve(s.path).toLowerCase()));
  entries.push(...await Promise.all((await skillFolders(root, disabled)).map(({ name, folder }) => readSkill(folder, name))));
  for (const [id, value] of Object.entries(config.plugins || {})) {
    if (value?.enabled !== true) continue;
    // Unreadable for now is not uninstalled, which would forget the choice as well.
    const entry = await readPlugin(source, id, disabled, excluded).catch(() => plugin(id, id.split('@')[0]));
    if (entry) entries.push(entry);
  }
  for (const [name, configValue] of Object.entries(config.mcp_servers || {})) {
    if (!segment(name) || configValue?.enabled === false) continue;
    entries.push(readServer(name, configValue, excluded));
  }
  return new Map(entries.sort((a, b) => a.label.localeCompare(b.label, 'zh-CN')).map(e => [e.id, e]));
}
