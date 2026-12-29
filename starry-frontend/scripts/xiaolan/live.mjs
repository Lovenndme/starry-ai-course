// Works that are still being made. While somebody watches, look at outputs/ about once a second and copy every page and
// picture that has stopped changing. The copies live in memory until the turn ends: they are not deliverables, get no
// version and never reach the database. A request names a copy, never a path.
import path from 'node:path';
import { id, presentFile } from './storage.mjs';

const visible = /\.(?:html?|svg|png|webp|jpe?g|gif)$/i;
const maxWorks = 12, maxFile = 8 * 1024 * 1024, maxTotal = 24 * 1024 * 1024;
/** Milliseconds between two looks, and the least between two copies of the same work. */
const every = 800, gap = 3000;

// A page written in parts holds still between two of them. Without its last tag it is not there yet.
function finished(name, bytes) {
  const type = /\.(html?|svg)$/i.exec(name)?.[1].toLowerCase();
  if (!type) return true;
  const text = bytes.toString('latin1'), end = text.slice(-2000);
  return type === 'svg' ? /<\/svg\s*>/i.test(end) : /<\/html\s*>/i.test(end) || !/<!doctype\s+html|<html\b/i.test(text);
}

/** `files` is what trackWorkspace() returns. `tell` gets the whole list whenever it is no longer the same. */
export function liveWorks(chatId, files, watched, tell) {
  const works = new Map();
  let timer, closed = false, told = '[]';

  const list = () => [...works.entries()].filter(([, work]) => work.read).sort(([, a], [, b]) => a.place - b.place)
    .map(([key, { name, size, copies }]) => ({ kind: 'file', live: true, name, size, title: path.basename(key),
      relativePath: key.split(path.sep).join('/'), mime: 'application/octet-stream',
      url: copies.length ? '/api/xiaolan/live/' + chatId + '/' + copies.at(-1).name : '' }));

  async function look() {
    const found = await files.changed();
    let place = 0;
    for (const [key, info] of found) {
      if (!visible.test(key) || (!works.has(key) && works.size >= maxWorks)) continue;
      const work = works.get(key) || { name: id() + '.file', copies: [], at: 0 };
      works.set(key, work);
      const state = JSON.stringify(info), still = work.state === state;
      Object.assign(work, { state, place: place++, missing: 0 });
      if (!still || work.read === state || Date.now() - work.at < gap) continue;
      const bytes = info.size <= maxFile ? await files.read(key, info).catch(() => null) : Buffer.alloc(0);
      // In use, or changed under our hands. The next look tries again.
      if (!bytes) continue;
      Object.assign(work, { read: state, size: info.size, at: Date.now() });
      if (!bytes.length || !finished(key, bytes) || work.copies.at(-1)?.bytes.equals(bytes)) continue;
      let total = bytes.length;
      for (const other of works.values()) if (other !== work) total += other.copies.at(-1)?.bytes.length || 0;
      // A window may still be loading the copy before this one.
      if (total <= maxTotal) work.copies = [...work.copies.slice(-1), { name: id(), bytes }];
    }
    // Some programs save by deleting the file first. Only what stays away is gone.
    for (const [key, work] of works) if (!found.has(key) && ++work.missing > 4) works.delete(key);
    const now = JSON.stringify(list());
    if (closed || now === told) return;
    told = now;
    tell(list());
  }

  // Nobody watching: nothing to look at. The first look after that catches up.
  const next = () => {
    timer = setTimeout(async () => {
      if (watched()) await look().catch(() => { /* The folder is busy. A look must never cost the turn. */ });
      if (!closed) next();
    }, every);
  };
  next();

  return {
    list,
    /** What the finished file is to be called. By that name the window knows it is the same work. */
    nameOf: relativePath => relativePath && works.get(path.normalize(relativePath))?.name,
    stop() { closed = true; clearTimeout(timer); },
    /** Sends a copy, with the same headers as a delivered file. False if there is none by that name. */
    serve(req, res, name, query) {
      for (const [key, { copies }] of works) {
        const copy = copies.find(item => item.name === name);
        if (!copy) continue;
        res.setHeader('Content-Type', 'application/octet-stream');
        const prepare = presentFile(res, { kind: 'file', title: path.basename(key) }, query);
        const body = prepare ? Buffer.from(prepare(copy.bytes.toString('utf8'))) : copy.bytes;
        res.setHeader('Content-Length', body.length);
        res.end(req.method === 'HEAD' ? undefined : body);
        return true;
      }
      return false;
    },
  };
}
