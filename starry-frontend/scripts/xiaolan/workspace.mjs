import path from 'node:path';
import { lstat, mkdir, open, opendir, realpath, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

// Chat file transfers are narrower than Codex's filesystem permissions. Never
// serve a path supplied in Markdown, a URL, or the contents of a model reply.
const types = new Set(('html htm svg css js ts jsx tsx mjs cjs py java c cpp h go rs json xml yaml yml ' +
  'md txt csv tsv sql log pdf docx xlsx pptx zip png webp jpg jpeg gif mp4 wav mp3').split(' '));
const maxTransfer = 24 * 1024 * 1024;
const validName = name => typeof name === 'string' && name.length > 0 && name.length <= 160 &&
  !/^[. ]|[. ]$|[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name) &&
  !/^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(name) && types.has(path.extname(name).slice(1).toLowerCase());

export function workspaceFor(config, sessionId) {
  if (!/^[a-f0-9]{40}$/.test(sessionId)) throw Error('workspace');
  const root = config.workspace || path.join(config.dir, 'work');
  return config.sharedWorkspace ? root : path.join(root, sessionId);
}

// Only remove a gateway-owned, direct child of the default work folder.
// An explicit project folder can contain unrelated files. Never remove it.
export async function removeWorkspace(config, sessionId) {
  if (config.sharedWorkspace) return;
  const target = path.resolve(workspaceFor(config, sessionId));
  const owned = path.resolve(config.dir, 'work', sessionId);
  if (path.relative(owned, target)) return;
  const info = await lstat(target).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!info) return;
  const base = await realpath(config.dir);
  const canonical = await realpath(target);
  if (info.isSymbolicLink() || !info.isDirectory() ||
      path.relative(path.join(base, 'work', sessionId), canonical)) throw Error('workspace');
  await rm(canonical, { recursive: true, force: true, maxRetries: 2 });
}

async function ensureFolder(root, ...segments) {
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

async function inventory(cwd, shared) {
  const files = new Map();
  for (const sub of (shared ? ['outputs'] : ['outputs', ''])) {
    const dir = path.join(cwd, sub);
    const stat = await lstat(dir).catch(() => null);
    if (!stat?.isDirectory() || stat.isSymbolicLink() || path.relative(dir, await realpath(dir))) continue;
    let count = 0;
    for await (const entry of await opendir(dir)) {
      if (++count > 256) break;
      if (!entry.isFile() || !validName(entry.name) || /^(?:handoff|agents|claude)\.md$/i.test(entry.name)) continue;
      const key = path.join(sub, entry.name);
      const info = await lstat(path.join(cwd, key)).catch(() => null);
      if (info?.isFile() && info.nlink === 1 && info.size > 0)
        files.set(key, { dev: info.dev, ino: info.ino, size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs });
    }
  }
  return files;
}

export async function trackWorkspace(root, shared = false) {
  await ensureFolder(root, 'outputs');
  const cwd = await realpath(root);
  const before = await inventory(cwd, shared);
  return async (save, signal) => {
    const after = await inventory(cwd, shared);
    let count = 0, total = 0, omitted = 0;
    for (const [key, info] of after) {
      if (JSON.stringify(before.get(key)) === JSON.stringify(info)) continue;
      signal.throwIfAborted();
      if (count >= 12 || total + info.size > maxTransfer) { omitted++; continue; }
      const file = path.join(cwd, key);
      const bytes = await (async () => {
        if (path.relative(file, await realpath(file))) return;
        const handle = await open(file, 'r');
        try {
          const st = await handle.stat();
          if (!st.isFile() || st.nlink !== 1 || st.dev !== info.dev || st.ino !== info.ino || st.size !== info.size) return;
          const data = Buffer.alloc(st.size);
          const { bytesRead } = await handle.read(data, 0, st.size, 0);
          if (bytesRead === st.size) return data;
        } finally { await handle.close(); }
      })().catch(() => null);
      if (!bytes) { omitted++; continue; }
      await save(bytes, 'file', path.basename(key), { relativePath: key.split(path.sep).join('/') });
      count++;
      total += bytes.length;
    }
    return omitted;
  };
}
