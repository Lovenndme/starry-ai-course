import { setTimeout as delay } from 'node:timers/promises';
import { Problem } from './storage.mjs';
import { stageFile } from './workspace.mjs';

const inUse = error => ['EBUSY', 'EPERM', 'EACCES'].includes(error.code);
function explain(error) {
  if (inUse(error)) return new Problem(409, '这个文件正在别的程序里打开着，请关掉它再试一次。');
  if (error.message === 'changed') return new Problem(409, '这个文件刚才又被改过，请再点一次。');
  return error.message === 'workspace' ? new Problem(409, '这个文件原来的位置被别的东西占着，没法换回去。') : error;
}

/**
 * Makes an older version of a work the newest again: the same bytes in the same place, delivered once more. No version
 * is ever taken away, so nobody has to be asked first. Returns what was added to the last reply.
 */
export async function restoreVersion(chats, chat, cwd, name, shared) {
  const all = chat.messages.flatMap(message => message.media);
  // A version attached to a later question carries the same name. The delivery came first.
  const file = all.find(item => item.name === name);
  if (!file) throw new Problem(404, '找不到这一版。');
  if (file.kind !== 'file' || file.draft || !file.relativePath) throw new Problem(400, '这个文件不能换回以前的版本。');
  const { title, relativePath } = file;
  const latest = all.findLast(item => item.kind === 'file' && item.relativePath === relativePath);
  if (latest === file) throw new Problem(409, '这已经是最新的一版了。');
  const { bytes } = await chats.load(chat.id, file).catch(() => { throw new Problem(404, '这一版的内容已经不在了。'); });
  const added = [];
  let spot;
  const keep = async (data, more) =>
    added.push({ ...await chats.save(chat.id, data, 'file', title, { relativePath }), at: Date.now(), ...more });
  try {
    spot = await stageFile(cwd, relativePath, bytes, shared);
    const { current } = spot;
    // The first click was already answered.
    if (latest.from === name && current?.equals(bytes)) return [latest];
    // Changed after it was delivered, by the student or another program. That is worth keeping, too.
    const known = await chats.load(chat.id, latest).catch(() => null);
    if (current?.length && !current.equals(bytes) && !(known && current.equals(known.bytes))) await keep(current);
    await keep(bytes, { from: name });
    for (let wait = 40; ; wait *= 2) {
      const now = chats.get(chat.owner, chat.id);
      now.messages.at(-1).media.push(...added);
      try { chats.putAlong(now, spot.place); return added; }
      catch (error) {
        // On Windows a virus scanner may still be holding what was written a moment ago.
        if (wait > 700 || !inUse(error)) throw error;
        await delay(wait);
      }
    }
  } catch (error) {
    await Promise.allSettled(added.map(item => chats.discard(chat.id, item)));
    throw explain(error);
  } finally { await spot?.clear().catch(() => { /* Its name keeps it out of every delivery. */ }); }
}
