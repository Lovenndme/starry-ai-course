import type { Media, Message } from './xiaolan';

export const textType = /\.(?:html?|svg|css|[mc]?js|[jt]sx?|py|java|c|cpp|h|go|rs|json|xml|ya?ml|md|txt|csv|tsv|sql|log)$/i;
const visualType = /\.(?:png|webp|jpe?g|gif|mp4|mp3|wav)$/i;
export const isText = (file: Media) => ['file','attachment'].includes(file.kind) && textType.test(file.title);
// A draft can be reviewed as inert text. It is never a runnable preview.
export const canInspect = (file: Media) => file.url !== '' && (isText(file) || (!file.draft &&
  (file.kind !== 'attachment' && file.kind !== 'file' || visualType.test(file.title))));
export const isHtml = (file: Media) => file.kind === 'file' && !file.draft && /\.html?$/i.test(file.title);
/** Shown as an image, wherever it came from. */
export const isPicture = (file: Media) => !file.draft &&
  (file.mime.startsWith('image/') || /\.(?:svg|png|webp|jpe?g|gif)$/i.test(file.title));
export const isFilm = (file: Media) => !file.draft && (file.kind === 'video' || /\.mp4$/i.test(file.title));
export const canRender = (file: Media) => !file.draft && canInspect(file) &&
  (!isText(file) || isHtml(file) || /\.(?:svg|md|csv|tsv)$/i.test(file.title));

/** Its number and unit stay on one line. */
export function fileSize(bytes?: number) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + '\u00a0B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + '\u00a0KB';
  return (bytes / 1048576).toFixed(1) + '\u00a0MB';
}

// An upload, two same-named files in different folders and two versions
// of one deliverable are three different cases. Reuse does not add a version.
export function groupFiles(messages: Message[]) {
  const seen = new Set<string>();
  const groups = new Map<string, Media[]>();
  for (const message of messages) {
    for (const file of message.media) {
      if (seen.has(file.name)) continue;
      seen.add(file.name);
      const key = file.kind === 'file' && file.relativePath ? 'out:' + file.relativePath : file.name;
      const versions = groups.get(key) || [];
      versions.push(file);
      groups.delete(key);
      groups.set(key, versions);
    }
  }
  return Array.from(groups.values()).reverse();
}

/** The works still being made stand in the last reply, until each is delivered under the same name. */
export function withLive(messages: Message[], live: Media[] = []) {
  const last = messages.at(-1);
  const making = live.filter(work => !last?.media.some(file => file.name === work.name));
  return last && making.length ? [...messages.slice(0, -1), { ...last, media: [...last.media, ...making] }] : messages;
}

/** The last reply gets what making an older version the newest again has added. The gateway may answer with one that is there already. */
export function withAdded(messages: Message[], added: Media[]) {
  const last = messages.at(-1)!, fresh = added.filter(file => !messages.some(m => m.media.some(f => f.name === file.name)));
  return fresh.length ? [...messages.slice(0, -1), { ...last, media: [...last.media, ...fresh] }] : messages;
}

export function versionParts(versions: Media[], i: number) {
  const { live, draft, from } = versions[i];
  const source = from ? versions.findIndex(v => v.name === from) + 1 : 0;
  return { name: live ? '正在做' : '版本 ' + (i + 1), state: live ? '' : draft ? '草稿' : i === versions.length - 1 ? '最新' : '',
    source: source ? '来自版本 ' + source : '' };
}
export function versionName(versions: Media[], i: number) {
  const { name, state, source } = versionParts(versions, i);
  return name + (state && ' · ' + state) + (source && `（${source}）`);
}

/** The version that has this page already. One that was made the newest again is the older one to the letter. */
export function firstOf(versions: Media[], file: Media): Media {
  const source = file.from && versions.find(v => v.name === file.from);
  return source ? firstOf(versions, source) : file;
}

/** When a version was made, as far as that is known. */
export function versionTime(messages: Message[], file: Media, now = new Date()) {
  const { startedAt, durationMs = 0 } = messages.find(m => m.media.some(f => f.name === file.name)) || {};
  const at = file.at ?? (startedAt && startedAt + durationMs);
  if (!at || file.live) return '';
  const date = new Date(at), clock = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === now.toDateString() ? clock : date.getMonth() + 1 + '/' + date.getDate() + ' ' + clock;
}

export type DiffLine = { type: 'same' | 'add' | 'remove'; text: string; left?: number; right?: number };
export function compareText(before: string, after: string) {
  const split = (s: string) => s ? s.replace(/\r\n?/g, '\n').split('\n') : [];
  const a = split(before), b = split(after);
  if (a.length + b.length > 8000) return null;
  const result: DiffLine[] = [];
  let i = 0, j = 0, endA = a.length, endB = b.length;
  const equal = () => result.push({ type: 'same', text: a[i], left: ++i, right: ++j });
  while (i < endA && j < endB && a[i] === b[j]) equal();
  while (endA > i && endB > j && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const width = endB - j + 1, cells = (endA - i + 1) * width;
  // A fully rewritten, large document must not block the browser. Refuse a
  // quadratic diff and still allow switching between the two source files.
  if (cells > 1200000) return null;
  const lcs = new Uint16Array(cells);
  const index = (x: number, y: number) => (endA - x) * width + endB - y;
  for (let x = endA - 1; x >= i; x--) for (let y = endB - 1; y >= j; y--) {
    lcs[index(x,y)] = a[x] === b[y] ? 1 + lcs[index(x+1,y+1)] : Math.max(lcs[index(x+1,y)], lcs[index(x,y+1)]);
  }
  let added = 0, removed = 0;
  while (i < endA || j < endB) {
    if (i < endA && j < endB && a[i] === b[j]) equal();
    else if (j >= endB || (i < endA && lcs[index(i+1,j)] >= lcs[index(i,j+1)])) {
      removed++;
      result.push({ type: 'remove', text: a[i], left: ++i });
    } else {
      added++;
      result.push({ type: 'add', text: b[j], right: ++j });
    }
  }
  while (i < a.length) equal();
  return { lines: result, added, removed };
}

// Read just the visible portion. Quoted fields may contain separators, escaped
// quotes and literal newlines. Values are always displayed as inert text.
export function tablePreview(value: string, delimiter: string) {
  let quoted = false, cell = '', row: string[] = [];
  const rows: string[][] = [];
  const text = value.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  let limited = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === undefined || (!quoted && (c === delimiter || c === '\n'))) {
      if (row.length < 25) row.push(cell);
      else limited = true;
      cell = '';
      if (c === delimiter) continue;
      if (c === undefined && text.endsWith('\n')) break;
      if (rows.length >= 201) { limited = true; break; }
      rows.push(row);
      row = [];
    } else if (c === '"' && (quoted || !cell)) {
      if (quoted && text[i+1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else cell += c;
  }
  return { rows, limited };
}
