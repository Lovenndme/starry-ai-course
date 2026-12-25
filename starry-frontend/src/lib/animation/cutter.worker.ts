/** 自动剪刀的后台线程：每次收一件活，做完把结果寄回去。页面不会被卡住。 */
import { cutPage, pressShape, readPage, sampleOf, seekPerson, sheetOf, shyOf, type Page, type Sheet } from './autocut.ts';
import { actorsOf, backdropOf, type Sprite } from './backdrop.ts';
import type { Person, Sample } from './casting.ts';
import type { FilmCast } from './film-script.mjs';
import { openEyes, type Eyes, type NetPack } from './nets.ts';
import type { Pixels, Shape } from './scissors.ts';
import type { SegmentCut } from './types.ts';

/** 能接的活：ask 是寄来的，give 是寄回去的 */
export interface CutterJobs {
  /** 磨剪刀 */
  open: { ask: { pack: NetPack }; give: true };
  /** 看一页：找出几个角色，寄回认人要用的样子 */
  read: { ask: { page: string; picture: Pixels; want: number }; give: Sample[] };
  /** 这一页还差一个人，照着他的颜色再找找 */
  seek: { ask: { page: string; named: number[]; person: Person; kin: Float32Array[] }; give: Sample | null };
  /** 照着认好的人剪下来，补好背景。kin：他在别的页里的颜色 */
  cut: { ask: { page: string; seats: { k: number; actor: FilmCast; kin: Float32Array[] }[] }; give: SegmentCut | null };
  /** 剪纸台上摊开一张画 */
  sheet: { ask: { picture: Pixels }; give: true };
  /** 点一下摊开的那张画 */
  press: { ask: { points: (readonly [number, number])[]; gone?: Uint8Array }; give: Shape | null };
}

export type CutterAsk = { [K in keyof CutterJobs]: { id: number; kind: K } & CutterJobs[K]['ask'] }[keyof CutterJobs];
export type CutterGive = { id: number; give?: unknown; broken?: true };

const pages = new Map<string, Page>();
let eyes: Eyes | null = null;
let table: Sheet | null = null;

function drain<T>(work: Generator<void, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** 存成图。画里没有透明的地方、浏览器又存不了 webp，就存 jpeg，免得太大 */
async function uriOf(data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, solid: boolean): Promise<string> {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0);
  let file = await canvas.convertToBlob({ type: 'image/webp', quality: 0.92 });
  if (solid && file.type !== 'image/webp') file = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${file.type};base64,${btoa(text)}`;
}

const work: { [K in keyof CutterJobs]: (ask: CutterJobs[K]['ask'], eyes: Eyes) => CutterJobs[K]['give'] | Promise<CutterJobs[K]['give']> } = {
  open: () => true,
  read: ({ page: name, picture, want }, eyes) => {
    const page = drain(readPage(eyes, picture, want));
    pages.set(name, page);
    return page.figures.map((figure) => sampleOf(page, figure));
  },
  seek: ({ page: name, named, person, kin }, eyes) => {
    const page = pages.get(name) as Page;
    return drain(seekPerson(eyes, page, named, person, kin)) ? sampleOf(page, page.figures[page.figures.length - 1]) : null;
  },
  cut: async ({ page: name, seats }, eyes) => {
    const page = pages.get(name) as Page;
    pages.delete(name);
    const { picture } = page;
    const sprites: Sprite[] = [];
    for (const { k, shape, piece, lost } of drain(cutPage(eyes, page, seats))) {
      const { actor } = seats.find((seat) => seat.k === k) as { actor: FilmCast };
      sprites.push({ actor, shape, piece, uri: await uriOf(piece.data, piece.width, piece.height, false), faces: 'front', lost });
    }
    if (sprites.length === 0) return null;
    const { data, width, height, wide } = drain(backdropOf(picture, sprites.map(({ piece }) => piece), shyOf(page, seats.map(({ k }) => k))));
    return { bg: await uriOf(data, width, height, true), ...(wide ? { wide } : {}), actors: actorsOf(sprites, picture.width, picture.height), auto: true };
  },
  sheet: ({ picture }) => {
    table = sheetOf(picture);
    return true;
  },
  press: ({ points, gone }, eyes) => (table ? drain(pressShape(eyes, table, points, gone)) : null),
};

const post = self as unknown as { postMessage: (give: CutterGive) => void; onmessage: ((event: MessageEvent<CutterAsk>) => void) | null };
let last: Promise<void> = Promise.resolve();

post.onmessage = ({ data }) => {
  // 一件做完再做下一件：剪一页时中途要等图存好，不能让别的活插进来
  last = last.then(async () => {
    try {
      if (data.kind === 'open') eyes = await openEyes(data.pack);
      if (!eyes) throw new Error('剪刀还没磨好');
      const give = await (work[data.kind] as (ask: CutterAsk, eyes: Eyes) => unknown)(data, eyes);
      post.postMessage({ id: data.id, give });
    } catch {
      post.postMessage({ id: data.id, broken: true });
    }
  });
};
