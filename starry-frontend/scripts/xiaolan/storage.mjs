import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createReadStream, mkdirSync, rmSync } from 'node:fs';
import { writeFile, readFile, stat, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { imageSize } from 'image-size';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { coverPage, keepPage, pointPage } from './cover.mjs';
import { isOpening, pageTitle, workTitle } from './titles.mjs';

export const id = () => randomBytes(20).toString('hex');
export const validId = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const pictures = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4' };
const mediaName = /^[a-f0-9]{40}\.(?:jpg|png|webp|mp4|gif|file)$/;
export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const missing = () => new Problem(404, '找不到这段对话或作品。');
const invalidImage = () => new Problem(400, '请上传有效的 PNG、JPG 或 WebP 图片，文件不超过 8 MB。');

// Also used for an interrupted turn recovered after a gateway restart.
export function finishActivity(message) {
  for (const agent of message.agents || []) {
    delete agent.canStop;
    delete agent.channel;
    delete agent.caption;
    delete agent.retrying;
    if (['starting', 'running', 'waiting', 'stopping'].includes(agent.status)) {
      // A gateway restart is not confirmation that the native child stopped.
      agent.status = 'unknown';
      agent.endedAt = Date.now();
    }
    for (const item of agent.activity || []) {
      if (item.running) { item.running = false; item.stopped = true; }
    }
  }
  if (message.preview) {
    (message.progress ??= []).push({ kind: 'update', text: message.preview.slice(0, 4096) });
    delete message.preview;
  }
  for (const item of message.progress || []) {
    if (item.kind === 'tool' && item.running) {
      item.running = false;
      item.failed = true;
    }
  }
}

function identify(bytes) {
  let data;
  try { data = imageSize(bytes); } catch { throw invalidImage(); }
  const mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[data.type];
  if (!mime || !data.width || !data.height || data.width * data.height > 24000000 || Math.max(data.height, data.width) > 12000) {
    throw invalidImage();
  }
  return { mime, ext: data.type, width: data.width, height: data.height };
}

// Decode and re-encode the pixels to drop filenames, metadata and any non-image payload.
export async function normalizeUpload(data) {
  const match = typeof data === 'string' && /^data:(image\/(?:jpeg|png|webp));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(data);
  if (!match) throw invalidImage();
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > 8388608 || identify(bytes).mime !== match[1]) throw invalidImage();
  try {
    const image = await loadImage(bytes);
    const factor = Math.min(1, 2048 / Math.max(image.width, image.height));
    const canvas = createCanvas(Math.max(1, Math.round(image.width * factor)), Math.max(1, Math.round(image.height * factor)));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return await canvas.encode('webp', 93);
  } catch { throw invalidImage(); }
}

// Codex owns the conversation. Keep the web-only metadata and a recovery copy
// of unfinished/legacy messages. Omit text only after an exact native readback.
function webMessages(chat) {
  const refs = Object.values(chat.native || {});
  if (!refs.length) return chat.messages;
  return chat.messages.map((message, i) => {
    const request = message.role === 'user' ? message : chat.messages[i - 1];
    if (!refs.some(ref => Object.hasOwn(ref.turns, request?.id))) return message;
    const { text, ...metadata } = message;
    return metadata;
  });
}

function decode(row) {
  return { ...row, messages: JSON.parse(row.messages), profile: JSON.parse(row.profile),
    queue: JSON.parse(row.queue), native: JSON.parse(row.native), branch: JSON.parse(row.branch) ?? undefined };
}

/** Sets the headers for a file that Xiaolan or the student made. If it goes out as a page, returns what to do to it first. */
export function presentFile(res, media, query) {
  const download = query.has('download'), cover = query.has('cover');
  // Never execute generated HTML with the origin or cookies of the site.
  const page = !download && media.kind === 'file' && !media.draft && /\.html?$/i.test(media.title);
  res.setHeader('Content-Security-Policy', "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; " +
    "style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  const picture = cover && !media.draft && pictures[/\.(\w+)$/.exec(media.title)?.[1].toLowerCase()];
  if (page) res.setHeader('Content-Type', 'text/html; charset=utf-8');
  else if (picture) {
    // Shown through <img> or <video>, where nothing runs. Nothing may run when it is opened directly either.
    res.setHeader('Content-Type', picture);
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:");
  }
  else res.setHeader('Content-Disposition', "attachment; filename=\"xiaolan-file\"; filename*=UTF-8''" +
    encodeURIComponent(media.title).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)));
  return page && (cover ? coverPage : query.has('keep') ? keepPage : query.has('point') && pointPage);
}

// One local gateway process owns this directory.
// Media is streamed from files outside the Vite web root, including byte ranges for video.
export class Chats {
  constructor(dir) {
    this.root = path.join(dir, 'media');
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path.join(dir, 'chats.db'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2000; PRAGMA secure_delete=ON;' +
      'CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,' +
      ' messages TEXT NOT NULL, updated INTEGER NOT NULL, running INTEGER NOT NULL,' +
      " permission TEXT NOT NULL DEFAULT 'full');" +
      'CREATE TABLE IF NOT EXISTS empty_workspaces (id TEXT PRIMARY KEY, identity TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS fork_history (owner TEXT, provider TEXT, thread TEXT, parent TEXT, permission TEXT,' +
      ' PRIMARY KEY(owner,provider,thread));' +
      'CREATE INDEX IF NOT EXISTS chat_history ON chats (owner, updated DESC);');
    const columns = this.db.prepare('PRAGMA table_info(chats)').all().map(row => row.name);
    if (!columns.includes('permission')) this.db.exec("ALTER TABLE chats ADD COLUMN permission TEXT NOT NULL DEFAULT 'full'");
    for (const [key, schema] of Object.entries({
      pinned: 'INTEGER NOT NULL DEFAULT 0', archived: 'INTEGER NOT NULL DEFAULT 0',
      profile: 'TEXT', queue: "TEXT NOT NULL DEFAULT '[]'", native: "TEXT NOT NULL DEFAULT '{}'",
      // How the last reply ended, if nobody had the chat open.
      unread: "TEXT NOT NULL DEFAULT ''",
      // The words it opened with, once the title is something else. From then on only a person renames it.
      opening: 'TEXT', branch: 'TEXT',
    })) {
      if (!columns.includes(key)) this.db.exec('ALTER TABLE chats ADD COLUMN ' + key + ' ' + schema);
    }
    this.write = this.db.prepare('INSERT INTO chats (id,owner,title,messages,updated,running,permission,profile,queue,native,unread,opening,branch) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET ' +
      'title=excluded.title,messages=excluded.messages,updated=excluded.updated,running=excluded.running,permission=excluded.permission,' +
      'profile=excluded.profile,queue=excluded.queue,native=excluded.native,unread=excluded.unread,opening=excluded.opening WHERE owner=excluded.owner');
    for (const row of this.db.prepare('SELECT * FROM chats WHERE running=1').all()) {
      const chat = decode(row);
      const last = chat.messages.at(-1);
      if (last.compaction?.status === 'running') {
        // Compaction has no assistant reply of its own. Never mark the
        // previous, already delivered answer as interrupted.
        last.compaction.status = 'interrupted';
        last.compaction.note = '服务重启，未确认压缩结果。';
        this.put(chat);
        continue;
      }
      chat.unread = last.status = 'interrupted';
      finishActivity(last);
      last.note = '服务重启，已保留收到的内容。';
      this.put(chat);
    }
  }

  list(owner, query = '') {
    // Only inspect message bodies for a user-initiated search. Never send the
    // transcript or serialized media metadata to the sidebar.
    const filter = query ? " AND (instr(lower(title),lower(?))>0 OR instr(lower(opening),lower(?))>0 OR EXISTS (SELECT 1 FROM json_each(messages) m " +
      "WHERE instr(lower(json_extract(m.value,'$.text')),lower(?))>0 OR instr(lower(json_extract(m.value,'$.proposal')),lower(?))>0 " +
      "OR EXISTS (SELECT 1 FROM json_each(m.value,'$.media') f WHERE instr(lower(json_extract(f.value,'$.title')),lower(?))>0) " +
      "OR EXISTS (SELECT 1 FROM json_each(m.value,'$.additions') a WHERE instr(lower(json_extract(a.value,'$.text')),lower(?))>0)))" : '';
    // Messages are JSON arrays. SQLite can check their byte length without
    // loading every transcript to compare it against the empty array.
    const rows = this.db.prepare("SELECT id,title,updated,running,pinned,archived,unread FROM chats WHERE owner=? AND octet_length(messages)>octet_length('[]')" +
      filter + ' ORDER BY updated DESC').all(owner, ...(query ? Array(6).fill(query) : []));
    const parents = new Set(this.db.prepare("SELECT DISTINCT json_extract(branch,'$.sessionId') AS source FROM chats " +
      'WHERE owner=? AND branch IS NOT NULL').all(owner).map(row => row.source));
    for (const row of rows) if (parents.has(row.id)) row.hasBranches = true;
    return rows;
  }

  /** What the launcher speaks of while no window is open: chats at work, and works nobody has seen yet. */
  news(owner) {
    return this.db.prepare("SELECT id,title,running,unread,CASE unread WHEN 'completed' THEN json_extract(messages,'$[#-1].media') END AS media " +
      "FROM chats WHERE owner=? AND archived=0 AND (running=1 OR unread<>'') ORDER BY updated DESC LIMIT 20").all(owner)
      .map(row => ({ ...row, media: JSON.parse(row.media || '[]') }));
  }

  /** Everything Xiaolan finished for this person, the latest first. The same file delivered again in one chat is a version of one work,
   *  as in groupFiles on the page. Goes by what the chats have on record and opens none of the files. */
  works(owner) {
    const works = [];
    for (const { id, title, updated, messages } of this.db.prepare('SELECT id,title,updated,messages FROM chats WHERE owner=?').iterate(owner)) {
      const own = new Map(), seen = new Set();
      try {
        for (const { role, media, startedAt, durationMs } of JSON.parse(messages)) {
          if (role !== 'assistant') continue;
          for (const file of media || []) {
            if (!['name', 'title', 'url', 'mime'].every(key => typeof file?.[key] === 'string') || file.draft || seen.has(file.name)) continue;
            seen.add(file.name);
            const key = file.kind === 'file' && file.relativePath ? 'out:' + file.relativePath : file.name;
            const versions = [...own.get(key)?.versions || [], file];
            own.delete(key);
            // 「index」 and 「小蓝绘画」 say nothing. The chat has a better name.
            own.set(key, { chat: id, title, name: workTitle(file.title.replace(/\.\w+$/, '')) || title, versions,
              // Older replies do not say when they were made.
              updated: Number.isFinite(startedAt) ? startedAt + (Number(durationMs) || 0) : updated });
          }
        }
      } catch { /* A chat that cannot be read must not take the others along. */ }
      works.push(...[...own.values()].reverse());
    }
    return works.sort((a, b) => b.updated - a.updated);
  }

  bindings(owner) {
    return this.db.prepare("SELECT id, native, archived, permission, title, opening FROM chats WHERE owner=? AND native<>'{}' ORDER BY updated DESC")
      .all(owner).map(row => ({ ...row, native: JSON.parse(row.native) }));
  }

  refreshTitle(owner, row, name) {
    if (!name || (row.title === name && row.opening != null)) return;
    this.db.prepare('UPDATE chats SET title=?,opening=COALESCE(opening,title) WHERE owner=? AND id=? AND title=? AND running=0')
      .run(name.slice(0, 80), owner, row.id, row.title);
  }

  /** Once in its life a chat is called after the first work in it that has a name. Never against a name somebody chose. */
  async nameAfterWork(chat, text = chat.messages[0].text) {
    const { id, owner, title, messages } = chat;
    if (chat.opening != null || text == null || !isOpening(title, text, messages[0].media)) return;
    const name = await this.workName(chat);
    // Somebody may have named it while the page was being read.
    if (!name || chat.opening != null) return;
    this.db.prepare('UPDATE chats SET title=?,opening=? WHERE owner=? AND id=? AND opening IS NULL').run(name, title, owner, id);
    Object.assign(chat, { title: name, opening: title });
  }

  async workName({ id, messages }) {
    const page = file => Number(file.kind === 'file' && /\.html?$/i.test(file.title));
    for (const { role, media } of messages) {
      if (role !== 'assistant') continue;
      for (const file of media.filter(item => !item.draft).sort((a, b) => page(b) - page(a))) {
        const html = page(file) ? await this.load(id, file).then(({ bytes }) => bytes.toString(), () => '') : '';
        const name = workTitle(pageTitle(html)) || workTitle(file.title.replace(/\.\w+$/, ''));
        if (name) return name;
      }
    }
  }

  /** Chats from before works gave them names. Their place in the list stays the same. */
  async nameOlder(owner, openings) {
    // Snapshot just the IDs. Load one transcript by primary key at a time,
    // without holding a SQLite cursor across file reads and title updates.
    const pending = this.db.prepare("SELECT id FROM chats WHERE owner=? AND opening IS NULL AND running=0 AND octet_length(messages)>octet_length('[]')").all(owner);
    const read = this.db.prepare('SELECT * FROM chats WHERE id=? AND owner=? AND opening IS NULL AND running=0');
    for (const { id } of pending) {
      const row = read.get(id, owner);
      if (!row) continue;
      const chat = decode(row);
      await this.nameAfterWork(chat, chat.messages[0].text ?? openings.get(chat.id));
    }
  }

  async organize(chat, change, sync) {
    const keys = Object.keys(change || {});
    const key = keys[0];
    if (keys.length !== 1 || !['title', 'pinned', 'archived'].includes(key) || !chat.messages.length) {
      throw new Problem(400, '对话操作无效。');
    }
    let value = change[key];
    if (key === 'title') {
      if (typeof value !== 'string' || !value.trim() || value.length > 80) throw new Problem(400, '标题需为 1 到 80 个字。');
      value = value.trim().replace(/\s+/g, ' ');
    } else {
      if (typeof value !== 'boolean') throw new Problem(400, '对话操作无效。');
      if (key === 'archived' && value && chat.running) throw new Problem(409, '请先停止生成再归档。');
      value = Number(value);
    }
    if (sync && key !== 'pinned') await sync(key, value);
    this.db.prepare('UPDATE chats SET ' + (key === 'title' ? 'opening=COALESCE(opening,title),' : '') + key + '=? WHERE owner=? AND id=?')
      .run(value, chat.owner, chat.id);
    if (key === 'title') chat.opening ??= chat.title;
    chat[key] = value;
  }

  // Reading preferences must not deserialize a potentially very long transcript.
  requireSession(owner, sessionId) {
    if (!validId(sessionId) || !this.db.prepare('SELECT 1 FROM chats WHERE owner=? AND id=?').get(owner, sessionId)) {
      throw missing();
    }
  }

  get(owner, sessionId) {
    if (!validId(sessionId)) throw missing();
    const row = this.db.prepare('SELECT * FROM chats WHERE owner=? AND id=?').get(owner, sessionId);
    if (!row) throw missing();
    return decode(row);
  }

  emptyDraft(owner) {
    const existing = this.db.prepare("SELECT id FROM chats WHERE owner=? AND octet_length(messages)=octet_length('[]') LIMIT 1").get(owner);
    return existing ? this.get(owner, existing.id) : null;
  }

  create(owner) {
    // Empty drafts are cheap and hidden from the history until the first message.
    const existing = this.emptyDraft(owner);
    if (existing) return existing;
    const chat = { id: id(), owner, title: '新对话', messages: [], permission: 'full', queue: [], native: {} };
    this.put(chat);
    return chat;
  }

  put(chat) {
    chat.updated = Date.now();
    const last = chat.messages.at(-1);
    chat.running = Number(last?.status === 'running' || last?.compaction?.status === 'running');
    this.write.run(chat.id, chat.owner, chat.title, JSON.stringify(webMessages(chat)), chat.updated, chat.running, chat.permission || 'full',
      chat.profile ? JSON.stringify(chat.profile) : null, JSON.stringify(chat.queue || []), JSON.stringify(chat.native || {}), chat.unread || '', chat.opening ?? null,
      chat.branch ? JSON.stringify(chat.branch) : null);
  }

  /** A put() together with a step outside the database, or neither. The step answers with the way back from it.
   *  Being synchronous, nothing else gets in between. */
  putAlong(chat, step) {
    let back;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.put(chat);
      back = step();
      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* On a full disk SQLite has done so itself. */ }
      back?.();
      throw error;
    }
  }

  /** Not a put(): reading a chat must not move it to the top of the history. */
  read(chat) {
    this.db.prepare("UPDATE chats SET unread='' WHERE owner=? AND id=? AND unread<>''").run(chat.owner, chat.id);
    chat.unread = '';
  }

  emptyWorkspaces() {
    return this.db.prepare('SELECT id, identity FROM empty_workspaces').all();
  }

  forgetEmptyWorkspace(id) {
    this.db.prepare('DELETE FROM empty_workspaces WHERE id=?').run(id);
  }

  // Codex refuses thread/delete while a fork uses that rollout. Keep only
  // native IDs required to retry, never a second copy of the conversation.
  hasFork(owner, provider, thread) {
    return !!this.db.prepare("SELECT 1 FROM chats, json_each(chats.native) ref WHERE owner=? AND branch IS NOT NULL " +
      "AND ref.key=? AND json_extract(ref.value,'$.parent')=? UNION ALL " +
      'SELECT 1 FROM fork_history WHERE owner=? AND provider=? AND parent=? LIMIT 1')
      .get(owner, provider, thread, owner, provider, thread);
  }

  releasedHistory() {
    return this.db.prepare('SELECT * FROM fork_history').all()
      .filter(row => !this.hasFork(row.owner, row.provider, row.thread));
  }

  forgetHistory({ owner, provider, thread }) {
    this.db.prepare('DELETE FROM fork_history WHERE owner=? AND provider=? AND thread=?').run(owner, provider, thread);
  }

  retainHistory(chat, provider, ref) {
    this.db.prepare('INSERT OR IGNORE INTO fork_history (owner,provider,thread,parent,permission) VALUES (?,?,?,?,?)')
      .run(chat.owner, provider, ref.id, ref.parent ?? null, chat.permission);
  }

  remove(owner, sessionId, emptyDirectory, retained = {}) {
    const chat = this.get(owner, sessionId);
    if (chat.running) throw new Problem(409, '请先停止生成再删除。');
    rmSync(path.join(this.root, sessionId), { recursive: true, force: true });
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (emptyDirectory) {
        this.db.prepare('INSERT INTO empty_workspaces (id,identity) VALUES (?,?)').run(sessionId, emptyDirectory);
      }
      for (const [provider, ref] of Object.entries(retained)) this.retainHistory(chat, provider, ref);
      this.db.prepare('DELETE FROM chats WHERE owner=? AND id=?').run(owner, sessionId);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  file(sessionId, name) {
    if (!validId(sessionId) || !mediaName.test(name)) throw missing();
    return path.join(this.root, sessionId, name);
  }

  async save(sessionId, bytes, kind, title, dimensions = { width: 960, height: 540 }, known) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 24 * 1024 * 1024) throw Error('media_size');
    const video = kind === 'video';
    if (video && bytes.toString('ascii', 4, 8) !== 'ftyp') throw Error('encoding');
    const document = kind === 'file' || kind === 'attachment';
    const { mime, ext, width, height } = document ? { mime: 'application/octet-stream', ext: 'file' }
      : video ? { mime: 'video/mp4', ext: 'mp4', ...dimensions }
      : kind === 'gif' ? { mime: 'image/gif', ext: 'gif', ...imageSize(bytes) } : identify(bytes);
    const name = known || id() + '.' + ext;
    const filename = this.file(sessionId, name);
    mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    await writeFile(filename, bytes, { mode: 0o600, flag: 'wx' });
    return { name, mime, kind, title, width, height, size: bytes.length, url: '/api/xiaolan/media/' + sessionId + '/' + name,
      ...(dimensions.relativePath ? { relativePath: dimensions.relativePath } : {}) };
  }

  async load(sessionId, file) {
    return { mime: file.mime, bytes: await readFile(this.file(sessionId, file.name)) };
  }

  async discard(sessionId, file) {
    await rm(this.file(sessionId, file.name), { force: true });
  }

  async serve(req, res, owner, sessionId, name, query) {
    const file = this.file(sessionId, name);
    const chat = this.get(owner, sessionId);
    const media = chat.messages.flatMap(m => m.media).find(item => item.name === name);
    if (!media) throw missing();
    const { size } = await stat(file).catch(() => { throw missing(); });
    let start = 0, end = size - 1;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', media.mime);
    if (media.kind === 'file' || media.kind === 'attachment') {
      const prepare = presentFile(res, media, query);
      if (prepare) {
        const page = Buffer.from(prepare(await readFile(file, 'utf8')));
        res.setHeader('Content-Length', page.length);
        return res.end(req.method === 'HEAD' ? undefined : page);
      }
    } else if (query.has('download')) res.setHeader('Content-Disposition', 'attachment; filename="xiaolan-' + name + '"');
    if (req.headers.range) {
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (range && range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(end, Number(range[2]));
      } else if (range && range[2]) start = Math.max(0, size - Number(range[2]));
      else start = size;
      if (start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + size });
        return res.end();
      }
      res.statusCode = 206;
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    }
    res.setHeader('Content-Length', end - start + 1);
    if (req.method === 'HEAD') return res.end();
    await pipeline(createReadStream(file, { start, end }), res);
  }

  close() { this.db.close(); }
}
