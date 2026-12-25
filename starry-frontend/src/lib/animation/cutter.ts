/**
 * 自动剪刀在页面这一头：读进素材包，开几个后台线程去算，页面照常能点。
 * 全在学生自己的电脑上算，不联网。这台机器用不了，就返回 false 或 null，页面照旧用手画圈剪。
 */
import { castFigures, leftover, wishesOf, type Person, type Sample } from './casting.ts';
import CutterWorker from './cutter.worker.ts?worker&inline';
import type { CutterGive, CutterJobs } from './cutter.worker.ts';
import { loadCutterPack, type StarryPuppetsEngine } from './engine.ts';
import type { FilmCast } from './film-script.mjs';
import type { Shape } from './scissors.ts';
import type { FilmBook, FilmBookSegment, SegmentCut } from './types.ts';

/* ───────────── 后台线程 ───────────── */

class Hand {
  private readonly worker = new CutterWorker();
  private readonly waiting = new Map<number, { resolve: (give: never) => void; reject: (why: Error) => void }>();
  private count = 0;
  private gone = false;

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<CutterGive>) => {
      const who = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.broken) who?.reject(new Error('这一刀没有剪成'));
      else who?.resolve(data.give as never);
    };
    this.worker.onerror = () => this.quit();
  }

  ask<K extends keyof CutterJobs>(kind: K, ask: CutterJobs[K]['ask'], transfer: Transferable[] = []): Promise<CutterJobs[K]['give']> {
    return new Promise((resolve, reject) => {
      if (this.gone) {
        reject(new Error('剪刀收起来了'));
        return;
      }
      const id = ++this.count;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, kind, ...ask }, transfer);
    });
  }

  quit() {
    this.gone = true;
    this.worker.terminate();
    for (const { reject } of this.waiting.values()) reject(new Error('剪刀收起来了'));
    this.waiting.clear();
  }

  get alive() {
    return !this.gone;
  }
}

async function newHand(): Promise<Hand> {
  const pack = await loadCutterPack();
  const hand = new Hand();
  try {
    await hand.ask('open', { pack });
  } catch (error) {
    hand.quit(); // 没磨成的也占着内存，收走
    throw error;
  }
  return hand;
}

/** 剪纸台自己留一把：小蓝正忙着剪整本书时，学生点一下也不用等 */
let mine: Promise<Hand | null> | null = null;

function tableHand(): Promise<Hand | null> {
  const now = (mine ??= newHand().catch(() => null));
  return now.then((hand) => {
    if (hand?.alive) return hand;
    if (mine === now) mine = null; // 坏了就再磨一把；磨不成，下次再试
    return hand && tableHand();
  });
}

/** 剪刀磨好了没有。头一次要读进几兆的素材包。 */
export async function readyCutter(): Promise<boolean> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return false;
  return (await tableHand()) !== null;
}

/* ───────────── 点一下剪下来 ───────────── */

let table: { picture: ImageData; hand: Hand } | null = null;

/**
 * 在画上点一下，剪下点到的那一整个；漏了一块，就连同前面点过的再点一下漏掉的地方。
 * 点的位置按 picture 的像素算；gone 里非 0 的点已经剪走了，不再要。没找到就是 null。
 */
export async function tapShape(picture: ImageData, taps: readonly (readonly [number, number])[], gone?: Uint8Array): Promise<Shape | null> {
  const hand = (await readyCutter()) ? await tableHand() : null;
  if (!hand) return null;
  try {
    if (table?.picture !== picture || table.hand !== hand) {
      table = { picture, hand };
      await hand.ask('sheet', { picture: { data: picture.data, width: picture.width, height: picture.height } });
    }
    return await hand.ask('press', { points: [...taps], gone });
  } catch {
    table = null;
    return null;
  }
}

/* ───────────── 一整本自动剪 ───────────── */

export interface AutoCutOptions {
  signal: AbortSignal;
  /** 只剪这几段。别的段也会看一眼：同一个人在几页里都长一个样，合起来才认得准 */
  only: readonly string[];
  /** 学生正看着哪一段，就先剪哪一段 */
  first?: () => string | undefined;
  /** 每剪好一段就交一段；看过了，一个角色都没认出来就是 null。没看成的不交 */
  onCut: (segmentId: string, cut: SegmentCut | null) => void;
}

/** 和剪纸台用一样大的图，剪的形状才对得上 */
const MOST = 1280;

/** 把图读成像素，太大的先缩小 */
export async function pixelsOf(source: string | Blob): Promise<ImageData> {
  let picture: HTMLImageElement | ImageBitmap;
  if (typeof source === 'string') {
    picture = Object.assign(new Image(), { src: source });
    await picture.decode();
  } else picture = await createImageBitmap(source);
  const [w, h] = picture instanceof HTMLImageElement ? [picture.naturalWidth, picture.naturalHeight] : [picture.width, picture.height];
  const scale = Math.min(1, MOST / Math.max(w, h));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(w * scale), height: Math.round(h * scale) });
  const pen = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  pen.fillStyle = '#fff'; // 图里透明的地方当白纸
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

const isLiving = ({ kind }: FilmCast) => kind !== 'thing' && kind !== 'place';

/** 书里的每个人：他的演员表，和写到的长相 */
function peopleOf(book: FilmBook): { cast: Map<string, FilmCast>; people: Person[] } {
  const puppets = window.StarryPuppets as StarryPuppetsEngine;
  const cast = new Map<string, FilmCast>();
  const people: Person[] = [];
  for (const character of (book.characters ?? []).filter((one) => one?.name)) {
    const actor = puppets.castOf(book, character.name).find((one) => one.name === character.name);
    if (!actor || cast.has(actor.id)) continue;
    cast.set(actor.id, { id: actor.id, name: actor.name, kind: actor.kind, aliases: actor.aliases });
    people.push({ id: actor.id, wishes: wishesOf(puppets.look(character)) });
  }
  // 故事里没写长相的（比如只有一个「小演员」），谁最显眼就是谁
  for (const actor of book.segments.flatMap((segment) => segment.cast).filter(isLiving)) {
    if (cast.has(actor.id)) continue;
    cast.set(actor.id, actor);
    people.push({ id: actor.id, wishes: [] });
  }
  return { cast, people };
}

interface Desk {
  segment: FilmBookSegment;
  hand: Hand;
  samples: Sample[];
  names: (string | null)[];
}

/** 把一本书里的角色自动剪下来，认出谁是谁。剪刀用不了，一页都没看成，就返回 false。 */
export async function autoCut(book: FilmBook, { signal, only, first: nowAt, onCut }: AutoCutOptions): Promise<boolean> {
  if (!(await readyCutter()) || signal.aborted) return false;
  const isWanted = ({ segmentId }: FilmBookSegment) => only.includes(segmentId);
  const drawn = book.segments.filter(({ image }) => image);
  if (!drawn.some(isWanted)) return true;
  const waiting = [...drawn.filter(isWanted), ...drawn.filter((segment) => !isWanted(segment))];
  const { cast, people } = peopleOf(book);
  /** 从剩下的里挑下一段：学生正看着的那一段最先 */
  const take = <T,>(list: T[], idOf: (item: T) => string): T | undefined => {
    const at = nowAt ? list.findIndex((item) => idOf(item) === nowAt()) : -1;
    return list.splice(Math.max(0, at), 1)[0];
  };

  // 每把剪刀要占一百多兆内存：内存小的电脑少开一把
  const room = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 8 ? 2 : 3;
  const crew = Math.min(waiting.length, room, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
  const hands = (await Promise.all(Array.from({ length: crew }, () => newHand().catch(() => null)))).filter((hand) => hand !== null);
  const stop = () => hands.forEach((hand) => hand.quit());
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  if (hands.length === 0) return false;

  try {
    // 先把每一页都看一遍
    const desks: Desk[] = [];
    const again = new Set<string>();
    /** 看不成一页就换一把剪刀再看；两把都看不成，这一页就算了 */
    const look = async (hand: Hand): Promise<Hand | null> => {
      for (let segment = take(waiting, (item) => item.segmentId); segment; segment = take(waiting, (item) => item.segmentId)) {
        const { segmentId } = segment;
        const want = Math.min(4, Math.max(3, segment.cast.filter(isLiving).length + 1));
        const picture = await pixelsOf(segment.image?.uri ?? '').catch(() => null);
        const samples = picture && (await hand.ask('read', { page: segmentId, picture: { data: picture.data, width: picture.width, height: picture.height }, want }, [picture.data.buffer]).catch(() => null));
        if (signal.aborted) return null;
        if (samples) desks.push({ segment, hand, samples, names: [] });
        else if (picture && !again.has(segmentId)) {
          again.add(segmentId);
          waiting.push(segment);
          if (!desks.some((desk) => desk.hand === hand)) hand.quit();
          return null; // 多半是这把剪刀坏了，剩下的交给别的
        }
      }
      return hand;
    };
    let fit: Hand[] = hands;
    while (waiting.length > 0 && fit.length > 0) fit = (await Promise.all(fit.map(look))).filter((hand) => hand !== null);
    if (signal.aborted || desks.length === 0) return false;
    desks.sort((a, b) => a.segment.order - b.segment.order); // 哪一页先看完，要看电脑忙不忙；认人不能跟着变
    const named = castFigures(desks.map(({ segment, samples }) => ({ cast: segment.cast.map((actor) => actor.id), figures: samples })), people);
    desks.forEach((desk, i) => (desk.names = named[i]));

    /** 他在别的页里的样子。只拿头一遍认出来的比：几页同时在剪，后来找到的有先有后 */
    const known = desks.flatMap((desk) => desk.samples.map(({ hues }, k) => ({ desk, hues, id: desk.names[k] })));
    const kinOf = (id: string, here: Desk) => known.filter((one) => one.id === id && one.desk !== here).map(({ hues }) => hues);
    await Promise.all(
      hands.map(async (hand) => {
        const mine = desks.filter((desk) => desk.hand === hand && isWanted(desk.segment));
        for (let desk = take(mine, (item) => item.segment.segmentId); desk; desk = take(mine, (item) => item.segment.segmentId)) {
          const { segment, samples, names } = desk;
          try {
            for (const person of people) {
              if (names.includes(person.id) || (person !== people[0] && !segment.cast.some((actor) => actor.id === person.id))) continue; // 主角常常只写「我」
              const named = names.flatMap((id, k) => (id ? [k] : []));
              const found = await hand.ask('seek', { page: segment.segmentId, named, person, kin: kinOf(person.id, desk) });
              if (!found) continue;
              samples.push(found);
              names.push(person.id);
            }
            for (const person of people) {
              if (names.includes(person.id) || !segment.cast.some((actor) => actor.id === person.id)) continue;
              const k = leftover(samples, names, person, kinOf(person.id, desk));
              if (k >= 0) names[k] = person.id;
            }
            const seats = names.flatMap((id, k) => {
              const actor = id ? (segment.cast.find((one) => one.id === id) ?? cast.get(id)) : undefined;
              return actor ? [{ k, actor, kin: kinOf(actor.id, desk) }] : [];
            });
            const cut = await hand.ask('cut', { page: segment.segmentId, seats });
            if (!signal.aborted) onCut(segment.segmentId, cut);
          } catch {
            /* 这一页没剪成，留给学生自己剪 */
          }
          if (signal.aborted) return;
        }
      }),
    );
    return !signal.aborted;
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}
