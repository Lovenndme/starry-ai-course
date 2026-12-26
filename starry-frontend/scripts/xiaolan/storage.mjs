import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createReadStream, mkdirSync, rmSync } from 'node:fs';
import { writeFile, readFile, stat, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { imageSize } from 'image-size';
import { loadImage, createCanvas } from '@napi-rs/canvas';

export const id = () => randomBytes(20).toString('hex');
export const validId = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const mediaName = /^[a-f0-9]{40}\.(?:jpg|png|webp|mp4|gif|file)$/;
export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const missing = () => new Problem(404, '找不到这段对话或作品。');
const invalidImage = () => new Problem(400, '请上传有效的 PNG、JPG 或 WebP 图片，文件不超过 8 MB。');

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

// One local gateway process owns this directory. SQLite holds only text and metadata.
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
      'CREATE INDEX IF NOT EXISTS chat_history ON chats (owner, updated DESC);');
    const columns = this.db.prepare('PRAGMA table_info(chats)').all().map(row => row.name);
    if (!columns.includes('permission')) this.db.exec("ALTER TABLE chats ADD COLUMN permission TEXT NOT NULL DEFAULT 'full'");
    this.write = this.db.prepare('INSERT INTO chats (id,owner,title,messages,updated,running,permission) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET ' +
      'title=excluded.title,messages=excluded.messages,updated=excluded.updated,running=excluded.running,permission=excluded.permission WHERE owner=excluded.owner');
    for (const row of this.db.prepare('SELECT * FROM chats WHERE running=1').all()) {
      const messages = JSON.parse(row.messages);
      const last = messages.at(-1);
      last.status = 'interrupted';
      last.note = '服务重启，已保留收到的内容。';
      this.put({ ...row, messages });
    }
  }

  list(owner) {
    return this.db.prepare("SELECT id,title,updated,running FROM chats WHERE owner=? AND messages<>'[]' ORDER BY updated DESC LIMIT 100").all(owner);
  }

  get(owner, sessionId) {
    if (!validId(sessionId)) throw missing();
    const row = this.db.prepare('SELECT * FROM chats WHERE owner=? AND id=?').get(owner, sessionId);
    if (!row) throw missing();
    return { ...row, messages: JSON.parse(row.messages) };
  }

  create(owner) {
    // Empty drafts are cheap and hidden from the history until the first message.
    const existing = this.db.prepare("SELECT id FROM chats WHERE owner=? AND messages='[]' LIMIT 1").get(owner);
    if (existing) return this.get(owner, existing.id);
    if (this.list(owner).length >= 100) throw new Problem(409, '对话已满，请先删除一段旧对话。');
    const chat = { id: id(), owner, title: '新对话', messages: [], permission: 'full' };
    this.put(chat);
    return chat;
  }

  put(chat) {
    chat.updated = Date.now();
    chat.running = Number(chat.messages.at(-1)?.status === 'running');
    this.write.run(chat.id, chat.owner, chat.title, JSON.stringify(chat.messages), chat.updated, chat.running, chat.permission || 'full');
  }

  remove(owner, sessionId) {
    const chat = this.get(owner, sessionId);
    if (chat.running) throw new Problem(409, '请先停止生成再删除。');
    this.db.prepare('DELETE FROM chats WHERE owner=? AND id=?').run(owner, sessionId);
    rmSync(path.join(this.root, sessionId), { recursive: true, force: true });
  }

  file(sessionId, name) {
    if (!validId(sessionId) || !mediaName.test(name)) throw missing();
    return path.join(this.root, sessionId, name);
  }

  async save(sessionId, bytes, kind, title, dimensions = { width: 960, height: 540 }) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 24 * 1024 * 1024) throw Error('media_size');
    const video = kind === 'video';
    if (video && bytes.toString('ascii', 4, 8) !== 'ftyp') throw Error('encoding');
    const document = kind === 'file' || kind === 'attachment';
    const { mime, ext, width, height } = document ? { mime: 'application/octet-stream', ext: 'file' }
      : video ? { mime: 'video/mp4', ext: 'mp4', ...dimensions }
      : kind === 'gif' ? { mime: 'image/gif', ext: 'gif', ...imageSize(bytes) } : identify(bytes);
    const name = id() + '.' + ext;
    const filename = this.file(sessionId, name);
    mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    await writeFile(filename, bytes, { mode: 0o600, flag: 'wx' });
    return { name, mime, kind, title, width, height, url: '/api/xiaolan/media/' + sessionId + '/' + name,
      ...(document ? { size: bytes.length, relativePath: dimensions.relativePath } : {}) };
  }

  async load(sessionId, file) {
    return { mime: file.mime, bytes: await readFile(this.file(sessionId, file.name)) };
  }

  async discard(sessionId, file) {
    await rm(this.file(sessionId, file.name), { force: true });
  }

  async serve(req, res, owner, sessionId, name, download) {
    const file = this.file(sessionId, name);
    const chat = this.get(owner, sessionId);
    const media = chat.messages.flatMap(m => m.media).find(item => item.name === name);
    if (!media) throw missing();
    const { size } = await stat(file).catch(() => { throw missing(); });
    let start = 0, end = size - 1;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', media.mime);
    if (media.kind === 'file' || media.kind === 'attachment') {
      // Never execute generated HTML with the origin or cookies of the site.
      const preview = !download && media.kind === 'file' && !media.draft && /\.html?$/i.test(media.title);
      res.setHeader('Content-Security-Policy', "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; " +
        "style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'");
      res.setHeader('Referrer-Policy', 'no-referrer');
      if (preview) res.setHeader('Content-Type', 'text/html; charset=utf-8');
      else res.setHeader('Content-Disposition', "attachment; filename=\"xiaolan-file\"; filename*=UTF-8''" +
        encodeURIComponent(media.title).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)));
    } else if (download) res.setHeader('Content-Disposition', 'attachment; filename="xiaolan-' + name + '"');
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
