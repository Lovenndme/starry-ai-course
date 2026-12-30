import path from 'node:path';
import { lstat, mkdir, open, opendir, readdir, realpath, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { lstatSync, renameSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

// Chat file transfers are narrower than Codex's filesystem permissions. Never
// serve a path supplied in Markdown, a URL, or the contents of a model reply.
const types = new Set(('html htm svg css js ts jsx tsx mjs cjs py java c cpp h go rs json xml yaml yml ' +
  'md txt csv tsv sql log pdf docx xlsx pptx zip png webp jpg jpeg gif mp4 wav mp3').split(' '));
const maxTransfer = 24 * 1024 * 1024;
export const validName = name => typeof name === 'string' && name.length > 0 && name.length <= 160 &&
  !/^[. ]|[. ]$|[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name) &&
  !/^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(name) && types.has(path.extname(name).slice(1).toLowerCase());

export function workspaceFor(config, sessionId) {
  if (!/^[a-f0-9]{40}$/.test(sessionId)) throw Error('workspace');
  const root = config.workspace || path.join(config.dir, 'work');
  return config.sharedWorkspace ? root : path.join(root, sessionId);
}

// A user-specified project directory belongs to the original chats only.
// Forks always use a private directory we can also safely remove.
export function forBranch(config, branch) {
  return branch && config.sharedWorkspace
    ? { ...config, sharedWorkspace: false, workspace: path.join(config.dir, 'work') } : config;
}

// Only remove a gateway-owned, direct child of the default work folder.
// An explicit project folder can contain unrelated files. Never remove it.
async function ownedDirectory(config, sessionId) {
  if (config.sharedWorkspace) return;
  const target = path.resolve(workspaceFor(config, sessionId));
  const owned = path.resolve(config.dir, 'work', sessionId);
  if (path.relative(owned, target)) return;
  const info = await lstat(target, { bigint: true }).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!info) return;
  const base = await realpath(config.dir);
  const canonical = await realpath(target);
  if (info.isSymbolicLink() || !info.isDirectory() ||
      path.relative(path.join(base, 'work', sessionId), canonical)) throw Error('workspace');
  return { canonical, identity: [info.dev, info.ino, info.birthtimeNs].join(':') };
}

export async function removeWorkspace(config, sessionId) {
  const owned = await ownedDirectory(config, sessionId);
  if (!owned) return;
  const { canonical, identity } = owned;
  const options = { recursive: true, force: true, maxRetries: 2 };
  try {
    await rm(canonical, options);
  } catch (error) {
    // On Windows a stdio MCP can keep its cwd open for a minute after
    // thread/unsubscribe. Node may fail before removing even the first file.
    if (error.code !== 'EBUSY' || error.syscall !== 'rmdir' || error.path !== canonical ||
        (await ownedDirectory(config, sessionId))?.identity !== identity) throw error;
    for await (const entry of await opendir(canonical)) {
      await rm(path.join(canonical, entry.name), options);
    }
    if ((await readdir(canonical)).length) throw error;
    return identity;
  }
}

// Retry only the final non-recursive rmdir, including after a gateway restart.
// Never delete new content or a different directory that replaced the old one.
export async function finishEmptyDirectory(config, sessionId, identity) {
  const owned = await ownedDirectory(config, sessionId);
  if (!owned || owned.identity !== identity) return;
  await rmdir(owned.canonical).catch(error => {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
  });
}

export async function ensureFolder(root, ...segments) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const base = await realpath(root);
  if ((await lstat(root)).isSymbolicLink() || path.relative(path.resolve(root), base)) throw Error('workspace');
  let dir = base;
  for (const key of segments) {
    dir = path.join(dir, key);
    await mkdir(dir, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    const info = await lstat(dir);
    if (!info.isDirectory() || info.isSymbolicLink() || path.relative(dir, await realpath(dir))) throw Error('workspace');
  }
  return dir;
}

// New text deliverables only. Never feed a generated document through a
// Windows command line or let a later turn append to an existing draft.
export const outputTool = {
  type: 'function', name: 'write_output',
  description: '在本次对话的 outputs/ 新建 UTF-8 文本作品。创作 HTML、SVG 等文件首选此工具。无需目录检查或补丁。只传文件名。短文件 part 为 1。长文件第一段只写简短开头，再按 2、3 顺序续写，片段原样拼接。完整网页必须写到 </html> 才能交付。',
  inputSchema: {
    type: 'object', additionalProperties: false,
    properties: {
      filename: { type: 'string', description: '例如 index.html，不含目录' },
      part: { type: 'integer', minimum: 1 },
      content: { type: 'string', description: '这一段完整原文，不加 Markdown 围栏' },
    },
    required: ['filename', 'part', 'content'],
  },
};

export function outputWriter(cwd, signal) {
  const files = new Map();
  let tail = Promise.resolve(), closed = false, total = 0, segments = 0;
  async function write({ filename, part, content } = {}) {
    if (!validName(filename) || !/\.(?:html?|svg|css|[cm]?js|ts|md|txt|json|csv|xml|ya?ml|py)$/i.test(filename) ||
        typeof content !== 'string' || !content || !Number.isSafeInteger(part) || part < 1) {
      throw Error('output_format');
    }
    const file = files.get(filename);
    if (file?.part === part && file.content === content) return file.receipt;
    if (part !== (file?.part || 0) + 1) throw Error('output_sequence');
    const bytes = Buffer.byteLength(content);
    if ((!file && files.size >= 12) || total + bytes > maxTransfer) throw Error('output_limit');
    const target = path.join(await ensureFolder(cwd, 'outputs'), filename);
    signal.throwIfAborted();
    if (closed) throw Error('interrupted');
    const handle = await open(target, file ? 'r+' : 'wx', 0o600);
    try {
      const stat = await handle.stat({ bigint: true });
      if (!stat.isFile() || stat.nlink !== 1n || path.relative(target, await realpath(target)) ||
          (file && (file.ino !== stat.ino || file.dev !== stat.dev || file.mtime !== stat.mtimeNs ||
            file.size !== Number(stat.size)))) throw Error('output_changed');
      signal.throwIfAborted();
      if (closed) throw Error('interrupted');
      const data = Buffer.from(content);
      const size = Number(stat.size) + bytes;
      for (let offset = 0; offset < bytes;) {
        const { bytesWritten } = await handle.write(data, offset, bytes - offset, Number(stat.size) + offset);
        if (!bytesWritten) throw Error('output_write');
        offset += bytesWritten;
      }
      total += bytes;
      const document = file?.document || (/\.html?$/i.test(filename) && /<!doctype\s+html|<html\b/i.test(content));
      const incomplete = document && !/<\/html\s*>\s*$/i.test(content);
      const receipt = '已写入 outputs/' + filename + ' 第 ' + part + ' 段，共 ' + size + ' 字节。' +
        (incomplete ? '网页尚未写完。下一段编号为 ' + (part + 1) + '，完整文档以 </html> 结束。' : '');
      files.set(filename, { part, content, receipt, document, incomplete, size, ino: stat.ino, dev: stat.dev,
        mtime: (await handle.stat({ bigint: true })).mtimeNs });
      segments++;
      return receipt;
    } finally { await handle.close(); }
  }
  return {
    write(args) {
      const result = tail.then(() => write(args));
      tail = result.catch(() => {});
      return result;
    },
    get segments() { return segments; },
    incomplete() { return [...files.values()].some(file => file.incomplete); },
    close() { closed = true; return tail; },
  };
}

export function decodeDocument(name, dataUrl) {
  if (!validName(name) || typeof dataUrl !== 'string') throw Error('upload');
  const match = /^data:[\w.+/-]*;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  const bytes = match && Buffer.from(match[1], 'base64');
  if (!bytes?.length || bytes.length > 8388608) throw Error('upload');
  return bytes;
}

export async function placeUpload(cwd, name, bytes) {
  if (!validName(name)) throw Error('upload');
  const key = randomBytes(10).toString('hex');
  const dir = await ensureFolder(cwd, 'inputs', key);
  await writeFile(path.join(dir, name), bytes, { flag: 'wx', mode: 0o600 });
  return ['inputs', key, name].join('/');
}

export async function undoUpload(cwd, relativePath) {
  const parts = relativePath.split('/');
  if (parts.length !== 3 || parts[0] !== 'inputs' || !/^[a-f0-9]{20}$/.test(parts[1]) || !validName(parts[2])) return;
  const target = path.resolve(cwd, ...parts);
  if (path.relative(target, await realpath(target))) return;
  await unlink(target);
  await rmdir(path.dirname(target));
}

export const validFolder = name => typeof name === 'string' && name.length > 0 && name.length <= 160 &&
  !/^[. ]|[. ]$|[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name) &&
  !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name);

async function inventory(cwd, shared, checkpoint) {
  const files = new Map();
  const folders = shared ? ['outputs'] : ['outputs', ''];
  // Only inspect project sources in a private workspace. Live polling still
  // visits just outputs/. Ignore caches, package trees and original uploads.
  let extra = 0;
  async function scan(sub) {
    const dir = path.join(cwd, sub);
    const stat = await lstat(dir).catch(() => null);
    if (!stat?.isDirectory() || stat.isSymbolicLink() || path.relative(dir, await realpath(dir))) return;
    let count = 0;
    for await (const entry of await opendir(dir)) {
      if (++count > 256 || (sub && sub !== 'outputs' && ++extra > 512)) {
        checkpoint?.limited();
        break;
      }
      if (checkpoint && entry.isDirectory() && validFolder(entry.name) &&
          !/^(?:node_modules|__pycache__|venv)$/i.test(entry.name) && (sub || !/^(?:inputs|outputs)$/i.test(entry.name))) {
        if (folders.length < 64) folders.push(path.join(sub, entry.name));
        else checkpoint.limited();
      }
      if (!entry.isFile() || entry.name.startsWith('.') || /^(?:handoff|agents|claude)\.md$/i.test(entry.name)) continue;
      if (!validName(entry.name)) { checkpoint?.limited(); continue; }
      const key = path.join(sub, entry.name);
      const info = await lstat(path.join(cwd, key)).catch(() => null);
      if (info?.isFile() && info.nlink === 1 && (checkpoint || info.size > 0))
        files.set(key, { dev: info.dev, ino: info.ino, size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs });
      else checkpoint?.limited();
    }
  }
  for (const sub of folders) {
    if (!sub || sub === 'outputs') await scan(sub);
    else await scan(sub).catch(() => checkpoint.limited());
  }
  return files;
}

// Only an explicit continuation can redeliver an unchanged file. Resolve
// local links against the previous draft records, never against a user path.
export async function linkedDrafts(text, source, load) {
  const verified = new Map();
  if (!source || !text.includes(']')) return verified;
  const { marked } = await import('marked');
  const drafts = source.media.filter(f => f.kind === 'file' && f.draft && f.relativePath);
  marked.walkTokens(marked.lexer(text, { silent: true }), token => {
    if (token.type !== 'link') return;
    let target;
    try { target = decodeURIComponent(token.href).replaceAll('\\','/'); } catch { return; }
    if (/^(?:[a-z][\w+.-]+:|\/\/)/i.test(target) && !/^(?:[a-z]:\/|sandbox:\/|file:\/\/\/)/i.test(target)) return;
    target = target.replace(/#L\d+.*$|:\d+(?::\d+)?$/i, '').replace(/^\.\//, '');
    const file = drafts.find(f => target === f.relativePath) ||
      drafts.filter(f => target.endsWith('/' + f.relativePath)).sort((a,b) => b.relativePath.length - a.relativePath.length)[0];
    if (file) verified.set(file.relativePath, () => load(file));
  });
  return verified;
}

// The file that was listed, and nothing that has taken its place since.
async function readListed(file, info) {
  if (path.relative(file, await realpath(file))) return;
  const handle = await open(file, 'r');
  try {
    const st = await handle.stat();
    if (!st.isFile() || st.nlink !== 1 || st.dev !== info.dev || st.ino !== info.ino || st.size !== info.size) return;
    const data = Buffer.alloc(st.size);
    const { bytesRead } = await handle.read(data, 0, st.size, 0);
    if (bytesRead === st.size) return data;
  } finally { await handle.close(); }
}

// An older version goes back to the place it was delivered from. It is written out beside the file first, so what
// stands there is replaced in one step or not at all. Nothing but a plain file of the gateway's own two folders is.
export async function stageFile(cwd, relativePath, bytes, shared = false) {
  const folders = relativePath.split('/'), name = folders.pop();
  if (!validName(name) || ((shared || folders.length) && folders.join('/') !== 'outputs')) throw Error('workspace');
  const dir = await ensureFolder(cwd, ...folders);
  const target = path.join(dir, name), [staged, before] = [1, 2].map(() => path.join(dir, '.' + randomBytes(10).toString('hex')));
  const info = await lstat(target).catch(error => { if (error.code !== 'ENOENT') throw error; });
  // Where case does not matter, the file may be spelled differently by now.
  const current = info?.isFile() && await readListed(await realpath(target), info);
  if (info && !current) throw Error('workspace');
  const clear = () => Promise.all([staged, before].map(file => rm(file, { force: true })));
  try {
    for (const [file, data] of [[staged, bytes], [before, current]]) if (data) await writeFile(file, data, { flag: 'wx', mode: 0o600 });
  } catch (error) { await clear(); throw error; }
  /** Answers with the way back. */
  const place = () => {
    const now = lstatSync(target, { throwIfNoEntry: false });
    // An editor saved it once more in the meantime. Nobody has kept that yet.
    if (now?.mtimeMs !== info?.mtimeMs || now?.size !== info?.size) throw Error('changed');
    renameSync(staged, target);
    return () => current ? renameSync(before, target) : rmSync(target, { force: true });
  };
  return { current, place, clear };
}

export async function trackWorkspace(root, shared = false, plan = false, checkpoint) {
  // A new chat needs a valid cwd even when it starts read-only. Do not
  // create outputs/ or publish unrelated edits made while drafting a plan.
  if (plan) {
    await ensureFolder(root);
    return;
  }
  await ensureFolder(root, 'outputs');
  const cwd = await realpath(root);
  const privateFiles = shared ? undefined : checkpoint;
  const before = await inventory(cwd, shared, privateFiles);
  const same = (key, info) => JSON.stringify(before.get(key)) === JSON.stringify(info);
  async function collect(save, signal, linked) {
    const after = await inventory(cwd, shared, privateFiles);
    let count = 0, total = 0, omitted = 0;
    const extras = [];
    for (const [key, info] of after) {
      const relativePath = key.split(path.sep).join('/');
      const unchanged = same(key, info);
      const original = unchanged && linked?.get(relativePath);
      if (unchanged && !original) continue;
      signal.throwIfAborted();
      if (privateFiles && (!info.size || !['.', 'outputs'].includes(path.dirname(key)))) {
        extras.push([key, info]);
        continue;
      }
      if (count >= 12 || total + info.size > maxTransfer) {
        if (privateFiles) extras.push([key, info]);
        omitted++;
        continue;
      }
      const bytes = await readListed(path.join(cwd, key), info).catch(() => null);
      if (!bytes) {
        if (privateFiles) { privateFiles.limited(); await privateFiles.save(relativePath, null); }
        omitted++;
        continue;
      }
      if (original) {
        const draft = await original().catch(() => null);
        if (!draft || !bytes.equals(draft.bytes)) { omitted++; continue; }
      }
      await save(bytes, 'file', path.basename(key), { relativePath });
      count++;
      total += bytes.length;
    }
    if (privateFiles) {
      // Reuse the immutable media records above for ordinary deliveries.
      // Store deletions, empty files and changes outside the public delivery.
      for (const key of before.keys()) if (!after.has(key)) await privateFiles.save(key.split(path.sep).join('/'), null);
      let size = 0;
      for (const [key, info] of extras) {
        signal.throwIfAborted();
        const bytes = size + info.size <= maxTransfer && await readListed(path.join(cwd, key), info).catch(() => null);
        // An older version would be misleading if we missed a change.
        if (!bytes) privateFiles.limited();
        await privateFiles.save(key.split(path.sep).join('/'), bytes || null);
        if (bytes) size += bytes.length;
      }
    }
    return omitted;
  }
  // For a look while the turn is still running: by the same rules, and never outside outputs/.
  return Object.assign(collect, {
    changed: async () => new Map([...await inventory(cwd, true)].filter(([key, info]) => !same(key, info))),
    read: (key, info) => readListed(path.join(cwd, key), info),
  });
}
