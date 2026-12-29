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
const unavailable = '需要桌面环境或独立授权';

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

async function text(name, max = 2 * 1024 * 1024) {
  const info = await lstat(name).catch(e => { if (e.code !== 'ENOENT') throw e; });
  if (!info) return;
  if (!info.isFile() || info.nlink !== 1 || info.size > max) throw new Problem(400, '请检查 Codex 扩展文件的类型和大小。');
  return (await readFile(name, 'utf8')).replace(/^\uFEFF/, '');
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

async function readPlugin(source, id, disabled, excluded) {
  const [name, market, extra] = id.split('@');
  if (!segment(name) || !segment(market) || extra !== undefined || name === 'starry-local-mcp') return;
  const base = await directory(source, 'plugins', 'cache', market, name);
  const version = (await children(base, versionName)).sort(byVersion.compare).at(-1);
  const entry = { id: 'plugin:' + id, type: 'plugin', name, label: name, blocked: '本机没有可用的插件文件' };
  if (!version) return entry;
  const folder = path.join(base, version);
  const meta = await directory(folder, '.codex-plugin');
  if (!meta) return entry;
  const manifest = JSON.parse(await text(path.join(meta, 'plugin.json'), 256 * 1024) || '{}');
  if (manifest.name !== name) return entry;
  const title = manifest.interface?.displayName;
  if (typeof title === 'string' && /^[\p{L}\p{N} &·+._-]{1,64}$/u.test(title)) entry.label = title;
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
    note: hasMcp ? (partial ? '含可迁移的 MCP 服务' : '包含 MCP 服务') : partial ? '仅共享技能' : undefined };
}

export async function desktopExtensions(source, privateRoots = []) {
  if (!await directory(source)) throw new Problem(409, '找不到可用的本机 Codex 目录。');
  let config;
  try { config = parse(await text(path.join(source, 'config.toml')) || ''); }
  catch { throw new Problem(409, '无法读取 Codex 配置，请检查 config.toml。'); }
  const entries = [];
  const excluded = [source, ...privateRoots].filter(Boolean).map(s => path.resolve(s).replaceAll('\\', '/').toLowerCase());
  const root = await directory(source, 'skills');
  const disabled = new Set((config.skills?.config || []).filter(s => s.enabled === false && typeof s.path === 'string')
    .map(s => path.resolve(s.path).toLowerCase()));
  for (const { name, folder } of await skillFolders(root, disabled)) {
    entries.push({ type: 'skill', id: 'skill:' + name, label: name, name, folder });
  }
  for (const [id, value] of Object.entries(config.plugins || {})) {
    if (value?.enabled !== true) continue;
    const entry = await readPlugin(source, id, disabled, excluded).catch(() => null);
    if (entry) entries.push(entry);
  }
  for (const [name, configValue] of Object.entries(config.mcp_servers || {})) {
    if (!segment(name) || configValue?.enabled === false) continue;
    const server = portableServer(configValue, excluded);
    entries.push({ type: 'mcp', id: 'mcp:' + name, label: name, name, server,
      blocked: server ? undefined : '依赖桌面环境、授权或专用配置' });
  }
  return new Map(entries.sort((a, b) => a.label.localeCompare(b.label, 'zh-CN')).map(e => [e.id, e]));
}
