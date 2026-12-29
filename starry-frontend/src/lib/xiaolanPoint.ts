import type { Media } from './xiaolan';

// A student points at a part of a work and says how it should change. The page tells what is there, and it is a page anyone may
// have written: what it says is only taken over once it is known to be harmless.
// Like a quote, what was pointed at travels in the words of the message. The models read it as it is, and the gateway need not know.

export type Box = { x: number; y: number; w: number; h: number };
export type Part = {
  /** What it belongs to and it itself, from the outside in. The page finds each again by its `path`. */
  levels: { name: string; path: string }[];
  rect: Box; kind: 'shape' | 'text' | 'area';
  /** As large as the scene. */ big?: boolean;
  /** The page draws a line along its outline. */ ring?: boolean;
  /** Of its corners. */ round?: number;
  /** Where it is, for whoever changes the source. */ where: string;
};

const number = (n: unknown) => Number.isFinite(n) ? n as number : 0;
const box = (r: any): Box => ({ x: number(r?.x), y: number(r?.y), w: number(r?.w), h: number(r?.h) });
const cut = (text: string, most: number) => text.length > most ? text.slice(0, most).replace(/[\uD800-\uDBFF]$/, '') + '…' : text;
const words = (text: unknown, most: number) => cut(String(text ?? '').replace(/[\s【】「」›<>`]+/g, ' ').trim(), most);
/** A path is read by a model, too. One with anything but a selector in it is not told. */
const selector = (path: string) => path.length <= 200 && /^[\w\-#.:()>\\ \u00b7\u3400-\u9fff"=[\]]+$/.test(path) ? path : '';
const telling = ['data-name', 'id', 'class', 'fill', 'stroke', 'd', 'points', 'cx', 'cy', 'r', 'x', 'y', 'width', 'height'];
/** The start of its tag. Four attributes are enough to know it by. */
function tag(raw: any) {
  if (!/^[a-z][\w-]{0,30}$/i.test(raw?.tag)) return '';
  const known = telling.flatMap(name => {
    const value = raw.attributes?.[name];
    return typeof value === 'string' && (name === 'data-name' ? words(value, 12) === value : /^[\w#.,%()\s-]+$/.test(value))
      ? [' ' + name + '="' + cut(value.replace(/\s+/g, ' '), 40) + '"'] : [];
  });
  return '<' + raw.tag + known.slice(0, 4).join('') + '>';
}
const place = ({ x, y, w, h }: Box, view: Box) => {
  const [left, top, wide, high] = [x / view.w, y / view.h, w / view.w, h / view.h].map(n => Math.round(n * 100) + '%');
  return `左 ${left}、上 ${top}、宽 ${wide}、高 ${high}`;
};

/** What the page said is at a place. */
export function readPart(raw: any, view: Box): Part | undefined {
  const rect = box(raw?.rect);
  if (!Array.isArray(raw?.levels) || !raw.levels.length || !rect.w || !rect.h) return;
  const text = words(raw.text, 40);
  const levels = raw.levels.slice(-3).map((level: any) => ({ name: words(level?.name, 12) || '这一块', path: String(level?.path) }));
  return { levels, rect, kind: text ? 'text' : 'shape', big: !!raw.big, ring: !!raw.ring, round: Math.min(number(raw.round), rect.h / 2),
    where: [selector(levels.at(-1).path), tag(raw), text && '文字「' + text + '」', place(rect, view)].filter(Boolean).join('，') };
}
/** A place that was drawn around, or where there is nothing with an edge of its own. */
export function readArea(raw: any, rect: Box, view: Box): Part {
  const names = [...new Set((Array.isArray(raw?.names) ? raw.names : []).map((name: unknown) => words(name, 12)).filter(Boolean))].slice(0, 6).join('、');
  const parts = (Array.isArray(raw?.parts) ? raw.parts : []).slice(0, 3).map(tag).filter(Boolean).join(' ');
  const [x, y, w, h, width, height] = (Array.isArray(raw?.canvas) ? raw.canvas : []).map((n: unknown) => Math.round(number(n)));
  return { levels: [{ name: '这一块' + (names && '：' + names), path: '' }], rect, kind: 'area',
    where: [place(rect, view), names && '里面有 ' + names, parts && '里面有 ' + parts,
      width && `在 ${width}×${height} 的画布上是 x ${x} 到 ${x + w}、y ${y} 到 ${y + h}`].filter(Boolean).join('，') };
}

export type Said = { part: Pick<Part, 'levels' | 'where'>; note: string };
export const lastOf = (part: Pick<Part, 'levels'>) => part.levels.at(-1)!;
const line = ({ part, note }: Said) => '【' + part.levels.map(level => level.name).join(' › ') + '】' + note.replace(/\s*[\n\u2028\u2029]\s*/g, ' ').trim();
/** The message as it is sent. */
export const writePoints = (file: Media, view: Box, said: Said[]) =>
  `在作品 ${file.relativePath || file.title} 的画面上，我指着 ${said.length} 处说：\n` + said.map((one, i) => i + 1 + '. ' + line(one)).join('\n') +
  `\n\n位置（画面 ${Math.round(view.w)}×${Math.round(view.h)}）：\n` + said.map(({ part }, i) => i + 1 + '. ' + part.where).join('\n');
/** Whether this message says it. Two parts without a name can be told the same, so the place counts as well. */
export const says = (message: string | undefined, one: Said) => [line(one), one.part.where].every(text => (message + '\n').includes('. ' + text + '\n'));

/** Takes such a message apart again. */
export function readPoints(message: string) {
  const [, file, said, where] = /^在作品 (.+) 的画面上，我指着 \d+ 处说：\n([^]+?)\n\n位置（画面 \d+×\d+）：\n([^]+)$/.exec(message) || [];
  if (!file) return;
  const paths = where.split('\n').map(text => /^\d+\. ([^，]+)，</.exec(text)?.[1]);
  const points = said.split('\n').map((text, i) => {
    const [, names, note] = /^\d+\. 【([^】]+)】(.*)$/.exec(text) || [];
    return { names: names?.split(' › '), note, path: paths[i] };
  });
  return points.every(point => point.names) ? { file, points } : undefined;
}
/** What the student sees of it where there is only room for words. */
export const plainPoints = (message: string) =>
  readPoints(message)?.points.map(({ names, note }) => '【' + names.join(' › ') + '】' + note).join('\n') ?? message;
