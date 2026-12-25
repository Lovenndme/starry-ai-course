/**
 * 剪纸台上，手里这一片怎么跟着「点一下」变：
 * 点一下剪下来；再点漏掉的地方，补上；补错了，再点它一下，去掉。
 *
 * 只算形状，不碰页面。「点哪里剪哪里」的剪刀（cutter.ts 的 tapShape）从外面传进来。
 */
import { distanceTo, piecesOf, type Shape } from './scissors.ts';

/** 原画上的一个点，按像素算 */
export type Point = readonly [number, number];

/** 点这几下，剪出来的是哪一整个；没剪到就是 null */
export type Snip = (taps: readonly Point[]) => Promise<Shape | null>;

/** 手里这一片；taps 是点过的地方，画圈剪的、小蓝剪的没有。vague：贴着老长一段画边，像是背景，先别当真 */
export interface InHand {
  shape: Shape;
  taps: readonly Point[];
  vague?: boolean;
}

/** 刚点到的这一块是谁的。his：小小一块挨着他，是他漏掉的；other：隔着一段，多半是另一个角色；unsure：挨着，个头却不小，说不准 */
export type Whose = 'his' | 'other' | 'unsure';

export type Tapped =
  | (InHand & { did: 'cut' | 'drop' })
  /** alone 是单单点到的那一块 */
  | (InHand & { did: 'add'; alone: Shape; whose: Whose })
  /** 没剪到东西 */
  | { did: 'miss' }
  /** 点的是手里本来就有的，先不动；真想去掉点到的这一块，就换成 less */
  | { did: 'same'; less?: InHand };

/** 一格里过了一半，就算在形状里 */
const HALF = 127;

/** 量一量原画上任意一点有多「在里面」：0～255 */
function depthOf({ x, y, scale, w, h, mask }: Shape): (px: number, py: number) => number {
  const cell = (i: number, j: number) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : mask[j * w + i]);
  return (px, py) => {
    const u = (px - x) * scale - 0.5;
    const v = (py - y) * scale - 0.5;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [p, q] = [u - i, v - j];
    return (cell(i, j) * (1 - p) + cell(i + 1, j) * p) * (1 - q) + (cell(i, j + 1) * (1 - p) + cell(i + 1, j + 1) * p) * q;
  };
}

export const holds = (shape: Shape, [x, y]: Point): boolean => depthOf(shape)(x, y) > HALF;

/** 这个点离这一片有多远；就在它身上是 0 */
export function awayFrom(shape: Shape, point: Point): number {
  if (holds(shape, point)) return 0;
  const { x, y, scale, w, mask } = shape;
  let near = Infinity;
  for (let i = 0; i < mask.length; i++) if (mask[i] > HALF) near = Math.min(near, Math.hypot(x + ((i % w) + 0.5) / scale - point[0], y + (Math.floor(i / w) + 0.5) / scale - point[1]));
  return near;
}

/** 占原画多少个像素 */
export const sizeOf = ({ mask, scale }: Shape): number => mask.reduce((sum, v) => sum + (v > HALF ? 1 : 0), 0) / scale ** 2;

/** 两片叠在一起的有多少个像素 */
export function sharedSize(a: Shape, b: Shape): number {
  const inB = depthOf(b);
  let count = 0;
  for (let i = 0; i < a.mask.length; i++) if (a.mask[i] > HALF && inB(a.x + ((i % a.w) + 0.5) / a.scale, a.y + (Math.floor(i / a.w) + 0.5) / a.scale) > HALF) count++;
  return count / a.scale ** 2;
}

/** 两片铺到同一张格子上。格子和 a 对齐，a 那一半原样不动 */
function together(a: Shape, b: Shape): { frame: Omit<Shape, 'mask'>; inA: Float32Array; inB: Float32Array } {
  const scale = Math.max(a.scale, b.scale);
  const before = (from: number, to: number) => from - Math.ceil(Math.max(0, from - to) * scale) / scale;
  const [x, y] = [before(a.x, b.x), before(a.y, b.y)];
  const w = Math.ceil((Math.max(a.x + a.w / a.scale, b.x + b.w / b.scale) - x) * scale);
  const h = Math.ceil((Math.max(a.y + a.h / a.scale, b.y + b.h / b.scale) - y) * scale);
  const [da, db] = [depthOf(a), depthOf(b)];
  const lay = (depth: (px: number, py: number) => number) => Float32Array.from({ length: w * h }, (_, i) => depth(x + ((i % w) + 0.5) / scale, y + (Math.floor(i / w) + 0.5) / scale));
  return { frame: { x, y, scale, w, h }, inA: lay(da), inB: lay(db) };
}

/** 每个点离这些地方有多远 */
const farFrom = (inside: Uint8Array, w: number, h: number) => distanceTo(Uint8Array.from(inside, (v) => (v ? 0 : 1)), w, h);
const solid = (depth: Float32Array) => Uint8Array.from(depth, (v) => (v > HALF ? 1 : 0));

/** 补上一块：两片拼成一片，中间的细缝也合上 */
export function joinShapes(a: Shape, b: Shape): Shape {
  const { frame, inA, inB } = together(a, b);
  const { w, h, scale } = frame;
  const mask = new Uint8ClampedArray(w * h);
  const [fromA, fromB] = [inA, inB].map((depth) => farFrom(solid(depth), w, h));
  const seam = Math.max(2, 5 * scale);
  for (let i = 0; i < mask.length; i++) mask[i] = fromA[i] + fromB[i] < seam ? 255 : Math.max(inA[i], inB[i]);
  return { ...frame, mask };
}

/** 去掉一块：连它的边一起去干净，剩下的碎屑也不要 */
export function dropShape(a: Shape, b: Shape): Shape {
  const { frame, inA, inB } = together(a, b);
  const { w, h } = frame;
  const mask = Uint8ClampedArray.from(inA, (v, i) => Math.min(v, 255 - inB[i] * 3));
  const seen = new Uint8Array(w * h);
  const parts: number[][] = [];
  for (let start = 0; start < mask.length; start++) {
    if (seen[start] || mask[start] <= HALF) continue;
    const part = [start];
    seen[start] = 1;
    for (const i of part) {
      for (const [near, ok] of [[i - 1, i % w > 0], [i + 1, i % w < w - 1], [i - w, i >= w], [i + w, i < mask.length - w]] as const) {
        if (!ok || seen[near] || mask[near] <= HALF) continue;
        seen[near] = 1;
        part.push(near);
      }
    }
    parts.push(part);
  }
  const most = Math.max(0, ...parts.map((part) => part.length));
  const crumb = new Uint8Array(w * h);
  for (const part of parts) if (part.length < most * 0.04) for (const i of part) crumb[i] = 1;
  if (crumb.includes(1)) {
    const near = farFrom(crumb, w, h);
    const keep = farFrom(Uint8Array.from(mask, (v, i) => (v > HALF && !crumb[i] ? 1 : 0)), w, h);
    for (let i = 0; i < mask.length; i++) if (near[i] < 3 && near[i] < keep[i]) mask[i] = 0;
  }
  return { ...frame, mask };
}

/** 形状的每一格，是不是别人已经剪走的地方。gone：和原画一样大，剪走的点不是 0 */
function goneIn({ x, y, scale, w, h }: Shape, gone: Uint8Array, width: number): Uint8Array {
  const height = gone.length / width;
  return Uint8Array.from({ length: w * h }, (_, i) => {
    const [px, py] = [Math.floor(x + ((i % w) + 0.5) / scale), Math.floor(y + (Math.floor(i / w) + 0.5) / scale)];
    return px >= 0 && py >= 0 && px < width && py < height && gone[py * width + px] ? 1 : 0;
  });
}

/** 别人已经剪走的，不算在这一片里：不然下回照着形状重新摆出来，先摆的会把后摆的占掉 */
export function leaveOut(shape: Shape, gone: Uint8Array, width: number): Shape {
  const taken = goneIn(shape, gone, width);
  return shape.mask.some((v, i) => v && taken[i]) ? { ...shape, mask: shape.mask.map((v, i) => (taken[i] ? 0 : v)) } : shape;
}

/** 画在纸上的：线圈住的都是他身上的。白白的脸、没涂色的肚子，剪刀会漏掉一块，都补满；别人剪走的不算 */
export function fillIn(shape: Shape, gone: Uint8Array, width: number): Shape {
  const { w, h, mask } = shape;
  const inside = Uint8Array.from(mask, (v) => (v > HALF ? 1 : 0));
  const taken = goneIn(shape, gone, width);
  const full = mask.slice();
  for (const { cells, edge } of piecesOf(inside, w, h, 0)) {
    if (edge || cells.some((i) => taken[i])) continue;
    // 洞边上一圈本来是淡的，也填实，不留印子
    for (const i of cells) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) full[Math.min(h - 1, Math.max(0, Math.floor(i / w) + y)) * w + Math.min(w - 1, Math.max(0, (i % w) + x))] = 255;
  }
  return { ...shape, mask: full };
}

/** 两片之间最近隔着多少像素；挨着就是 0 */
export function gapBetween(a: Shape, b: Shape): number {
  const { frame, inA, inB } = together(a, b);
  const away = farFrom(solid(inA), frame.w, frame.h);
  let near = Infinity;
  for (let i = 0; i < inB.length; i++) if (inB[i] > HALF) near = Math.min(near, away[i]);
  return Math.max(0, near - 1) / frame.scale;
}

/** 最厚实的地方：离边最远的一点。小蓝剪的、画圈剪的没有点过，就当点的是这里 */
export function heartOf(shape: Shape): Point {
  const { x, y, scale, w, h, mask } = shape;
  const deep = distanceTo(Uint8Array.from({ length: (w + 2) * (h + 2) }, (_, i) => {
    const [u, v] = [(i % (w + 2)) - 1, Math.floor(i / (w + 2)) - 1];
    return u >= 0 && v >= 0 && u < w && v < h && mask[v * w + u] > HALF ? 1 : 0;
  }), w + 2, h + 2);
  let best = 0;
  for (let i = 0; i < deep.length; i++) if (deep[i] > deep[best]) best = i;
  return [x + ((best % (w + 2)) - 0.5) / scale, y + (Math.floor(best / (w + 2)) - 0.5) / scale];
}

/** 贴着画边的有多长，一条边算 1。背景常常贴着一大圈，角色很少这样 */
export function edgeOf(shape: Shape, { width, height }: { width: number; height: number }): number {
  const depth = depthOf(shape);
  const steps = 64;
  let on = 0;
  for (let i = 0; i < steps; i++) {
    const [x, y] = [((i + 0.5) / steps) * width, ((i + 0.5) / steps) * height];
    for (const [px, py] of [[x, 1], [x, height - 1], [1, y], [width - 1, y]]) if (depth(px, py) > HALF) on++;
  }
  return on / steps;
}
/** 贴边的比一整条边还长：就是背景，不剪。过了半条边：剪下来，问一声对不对 */
const BACKDROP = 1;
const VAGUE = 0.6;

/** 点到的东西占了手里这一片的这么多，去掉就不剩什么了：点的就是他自己 */
const ITSELF = 0.75;
/** 隔开画宽的这么多，就不算挨着 */
const APART = 0.02;
/** 新点到的一块有他这么大，就可能是另一个角色 */
const SIZABLE = 0.2;

/**
 * 在画上点一下，手里这一片变成什么样；手里还空着、手里的像是背景，就重新剪下点到的那一整个。
 * paper：画有多大；polish：剪下来的一块，先收拾一下再用。
 */
export async function tapOnce(snip: Snip, hand: InHand | null, point: Point, paper: { width: number; height: number }, polish = (shape: Shape) => shape): Promise<Tapped> {
  if (!hand || hand.vague) {
    const shape = await snip([point]);
    const edge = shape ? edgeOf(shape, paper) : 0;
    return shape && edge <= BACKDROP ? { did: 'cut', shape: polish(shape), taps: [point], ...(edge > VAGUE ? { vague: true } : {}) } : { did: 'miss' };
  }
  const first = hand.taps[0] ?? heartOf(hand.shape);
  if (holds(hand.shape, point)) {
    // 点到的东西连着最早点的那个地方，就是他自己
    const part = await snip([point]);
    if (!part || holds(part, first)) return { did: 'same' };
    const taps = [first, ...hand.taps.slice(1).filter((tap) => !holds(part, tap))];
    const own = (await Promise.all(taps.map((tap) => snip([tap])))).filter((shape) => shape !== null).reduce<Shape | null>((a, b) => (a ? joinShapes(a, b) : b), null);
    // 点的地方在他身子外面：剪刀会顺手捎上他的一点（点天空，捎上一只眼睛），是他的都留着
    const outside = own !== null && !holds(own, point);
    const extra = outside ? dropShape(polish(part), own) : polish(part);
    const less = { shape: dropShape(hand.shape, extra), taps };
    if (outside && taps.length < hand.taps.length) return { did: 'drop', ...less }; // 是前面点了补上的，再点一下就去掉
    return sharedSize(hand.shape, extra) > sizeOf(hand.shape) * ITSELF ? { did: 'same' } : { did: 'same', less };
  }
  // 单点漏掉的那一块最干净；它自己剪不出来，再连着原来点过的地方一起试
  const fair = (shape: Shape | null): shape is Shape => shape !== null && holds(shape, point) && edgeOf(shape, paper) <= BACKDROP;
  const taps = [first, ...hand.taps.slice(1), point];
  const single = await snip([point]);
  const rough = fair(single) ? single : await snip(taps);
  if (!fair(rough)) return { did: 'miss' };
  const part = polish(rough);
  const whose = gapBetween(hand.shape, part) > paper.width * APART ? 'other' : sizeOf(part) - sharedSize(part, hand.shape) > sizeOf(hand.shape) * SIZABLE ? 'unsure' : 'his';
  return { did: 'add', shape: joinShapes(hand.shape, part), taps, alone: part, whose };
}
