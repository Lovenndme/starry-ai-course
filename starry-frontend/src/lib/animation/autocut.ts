/**
 * 自动剪：一页画从头到尾怎么剪。只管算，不碰页面，后台线程、Node 里都能跑。
 *
 * 先看哪里显眼，再一处一处点，把点出来的归成几个角色（spotter）；
 * 每一页都看过以后认出谁是谁（casting），还差谁就照着他的颜色再找一遍；最后照着细蒙版剪下来。
 * 画一律先摆进一个正方形里（不够方的，把边上的颜色接出去），点的位置按这个正方形算，0～1。
 */
import { HALF_ALIKE, TINTS, fits, likeKin, tintLike, tintOf, type Person, type Sample } from './casting.ts';
import { bitOf, mustBeHis, toneOf, wasHis } from './mending.ts';
import { SPOT_SIDE, TOUCH_SIDE, type Eyes } from './nets.ts';
import { distanceTo, holesOf, liftPiece, piecesOf, type Piece, type Pixels, type Shape } from './scissors.ts';
import { GRID, findFigures, heartOf, hueMap, palette, seekFigure, type Figure, type Sight, type Tap } from './spotter.ts';

const ON = 127;
const FINE = TOUCH_SIDE * TOUCH_SIDE;
const CELLS = GRID * GRID;

/** 摆上桌的一张画：能点了 */
export interface Sheet {
  width: number;
  height: number;
  /** TOUCH_SIDE 见方的小图 */
  small: Uint8ClampedArray;
  /** 点过的每一下，得到的细蒙版 */
  pressed: Map<string, Uint8Array>;
}

/** 看过一遍的一页 */
export interface Page extends Sheet {
  picture: Pixels;
  sight: Sight;
  /** 每格是哪一种颜色（TINTS 里的第几种） */
  tints: Uint8Array;
  figures: Figure[];
}

/** 缩成正方形的小图：每格取它盖住的那几个点的平均 */
export function squareOf({ data, width, height }: Pixels, side: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(side * side * 4);
  const step = Math.max(width, height) / side;
  for (let y = 0; y < side; y++) {
    const top = Math.min(height - 1, Math.floor(y * step));
    const bottom = Math.min(height, Math.max(top + 1, Math.floor((y + 1) * step)));
    for (let x = 0; x < side; x++) {
      const left = Math.min(width - 1, Math.floor(x * step));
      const right = Math.min(width, Math.max(left + 1, Math.floor((x + 1) * step)));
      let [r, g, b] = [0, 0, 0];
      for (let v = top; v < bottom; v++) {
        for (let i = (v * width + left) * 4; i < (v * width + right) * 4; i += 4) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
      }
      const n = (bottom - top) * (right - left);
      const o = (y * side + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return out;
}

export function sheetOf(picture: Pixels): Sheet {
  return { width: picture.width, height: picture.height, small: squareOf(picture, TOUCH_SIDE), pressed: new Map() };
}

const keyOf = (taps: readonly Tap[]) => taps.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).join(' ');

/** 点一下（几个点说的是同一个东西），看手指底下的是哪一片。点过的不再算第二遍 */
function* press(eyes: Eyes, sheet: Sheet, taps: readonly Tap[]): Generator<void, Uint8Array> {
  const key = keyOf(taps);
  const known = sheet.pressed.get(key);
  if (known) return known;
  const mask = Uint8Array.from(yield* eyes.touch(sheet.small, taps), (v) => v * 255 + 0.5);
  sheet.pressed.set(key, mask);
  return mask;
}

function coarse(fine: Uint8Array): Uint8Array {
  const out = new Uint8Array(CELLS);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const i = y * 2 * TOUCH_SIDE + x * 2;
      out[y * GRID + x] = (fine[i] + fine[i + 1] + fine[i + TOUCH_SIDE] + fine[i + TOUCH_SIDE + 1] + 2) >> 2;
    }
  }
  return out;
}

/** 照着 spotter 说的一处处去点，把点出来的交还给它 */
function* follow<T>(eyes: Eyes, sheet: Sheet, work: Generator<Tap[], T, Uint8Array>): Generator<void, T> {
  let step = work.next();
  while (!step.done) step = work.next(coarse(yield* press(eyes, sheet, step.value)));
  return step.value;
}

/** 看一页：哪里显眼、有几个角色。want：最多找几个 */
export function* readPage(eyes: Eyes, picture: Pixels, want: number): Generator<void, Page> {
  const sheet = sheetOf(picture);
  const shine = yield* eyes.spot(squareOf(picture, SPOT_SIDE));
  const salience = new Float32Array(CELLS);
  const near = (at: number) => Math.floor(((at + 0.5) / GRID) * SPOT_SIDE);
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) salience[y * GRID + x] = shine[near(y) * SPOT_SIDE + near(x)];
  const tiny = squareOf(picture, GRID);
  const sight = { salience, hues: hueMap(tiny) };
  const tints = Uint8Array.from({ length: CELLS }, (_, i) => tintOf(tiny[i * 4], tiny[i * 4 + 1], tiny[i * 4 + 2]));
  yield;
  return { ...sheet, picture, sight, tints, figures: yield* follow(eyes, sheet, findFigures(sight, want)) };
}

/** 认人要用到的几样 */
export function sampleOf({ sight, tints }: Page, { mask, area, salience, sure }: Figure): Sample {
  const share = new Float32Array(TINTS.length);
  let n = 0;
  for (let i = 0; i < CELLS; i++) {
    if (mask[i] <= ON) continue;
    share[tints[i]]++;
    n++;
  }
  return { tints: share.map((v) => v / Math.max(1, n)), hues: palette(sight.hues, (i) => mask[i] > ON), area, salience, sure };
}

/**
 * 这一页还差一个人：照着他的颜色再找一遍。named：已经认出来的是 figures 里的第几个；kin：他在别的页里的颜色。
 * 找到了就排在 figures 最后。
 */
export function* seekPerson(eyes: Eyes, page: Page, named: readonly number[], { wishes }: Person, kin: readonly Float32Array[]): Generator<void, boolean> {
  const judge = (figure: Figure) => {
    const { tints, hues } = sampleOf(page, figure);
    const plain = Math.max(0, Math.max(...tints) - 0.65) * 1.1;
    const ragged = Math.max(0, figure.rough - 8) * 0.05;
    return fits(tints, wishes) + 2 * (likeKin(hues, kin) - HALF_ALIKE) - plain - ragged - (kin.length > 0 ? 1 : 1.05);
  };
  const found = yield* follow(eyes, page, seekFigure(page.sight, named.map((k) => page.figures[k]), tintLike(page.tints, wishes), judge));
  if (found) page.figures.push(found);
  return Boolean(found);
}

/* ───────────── 剪下来 ───────────── */

/** 小网的把握（0～255）：过了 ON 就算是他，不到 MAYBE 就是认定了不是他，中间的是吃不准 */
const MAYBE = 64;

/**
 * 身上围起来的洞补上。小网吃不准的（红脸蛋、抱着的罐子），是他身上的，多大都补；
 * 它认定了不是他的，是胳膊和身子中间透出来的景，只补针眼大的。sure：小网的把握；taken：别人的格子，不碰
 */
function plug(mask: Uint8Array, sure: Uint8Array, taken?: Uint8Array) {
  const solid = Uint8Array.from(mask, (v) => (v > ON ? 1 : 0));
  const main = piecesOf(solid, TOUCH_SIDE, TOUCH_SIDE, 1)[0]?.cells.length ?? 0;
  for (const { cells, edge } of piecesOf(solid, TOUCH_SIDE, TOUCH_SIDE, 0)) {
    if (edge || (cells.length >= main * 0.03 && cells.reduce((sum, i) => sum + sure[i], 0) < MAYBE * cells.length)) continue;
    for (const i of cells) if (!taken?.[i]) mask[i] = 255;
  }
}

/** 碎屑不要，洞补上。点到的那一块再小也留着。front：前面的角色占掉的格子 */
function tidy(mask: Uint8Array, taps: readonly Tap[], front?: Uint8Array): Uint8Array {
  const side = TOUCH_SIDE;
  const out = mask.map((v, i) => (front?.[i] ? 0 : v));
  const parts = piecesOf(Uint8Array.from(out, (v) => (v > ON ? 1 : 0)), side, side, 1);
  const tapped = new Set(taps.map(([x, y]) => Math.min(side - 1, Math.floor(y * side)) * side + Math.min(side - 1, Math.floor(x * side))));
  for (const { cells } of parts) {
    if (cells.length >= parts[0].cells.length * 0.06 || cells.some((i) => tapped.has(i))) continue;
    for (const i of cells) out[i] = 0;
  }
  plug(out, mask);
  return out;
}

/** 细蒙版 → 剪的形状。只留有东西的那一块 */
function shapeFrom(mask: Uint8Array, { width, height }: Sheet): Shape | null {
  const side = TOUCH_SIDE;
  let [left, right, top, bottom, area] = [side, -1, side, -1, 0];
  for (let i = 0; i < FINE; i++) {
    if (mask[i] <= 8) continue;
    left = Math.min(left, i % side);
    right = Math.max(right, i % side);
    top = Math.min(top, Math.floor(i / side));
    bottom = Math.floor(i / side);
    if (mask[i] > ON) area++;
  }
  if (area < FINE * 0.0004) return null;
  const scale = side / Math.max(width, height);
  /** 画到了边上：蒙版往外再接两格，免得边上一圈变淡 */
  const pad = 2;
  const [w, h] = [right - left + 1 + pad * 2, bottom - top + 1 + pad * 2];
  const cells = new Uint8ClampedArray(w * h);
  const inside = (v: number) => Math.min(side - 1, Math.max(0, v));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [u, v] = [left - pad + x, top - pad + y];
      if ((u >= left && u <= right && v >= top && v <= bottom) || u < 0 || v < 0 || u >= side || v >= side) cells[y * w + x] = mask[inside(v) * side + inside(u)];
    }
  }
  return { x: (left - pad) / scale, y: (top - pad) / scale, scale, w, h, mask: cells };
}

/** 要剪的一个人：figures 里的第几个；kin 是他在别的页里的颜色，拿来认剪漏的翅膀和尾巴 */
export interface Seat {
  k: number;
  kin?: readonly Float32Array[];
}

/** 正在拼的一个人。mask 是细蒙版；top 是点了几次里，小网最有把握的那一次 */
interface Body {
  seat: Seat;
  mask: Uint8Array;
  top: Uint8Array;
  lost: number;
}

/** 找到的一个角色：几次点出来的细蒙版叠在一起，边更准 */
function bodyOf(page: Page, seat: Seat): Body | null {
  const { taps, mask } = page.figures[seat.k];
  const layers = taps.map((group) => page.pressed.get(keyOf(group))).filter((layer) => layer !== undefined);
  if (layers.length === 0) return null;
  const [sum, top, front] = [new Uint8Array(FINE), new Uint8Array(FINE), new Uint8Array(FINE)];
  for (let i = 0; i < FINE; i++) {
    if (mask[cellOf(i)] === 0) front[i] = 1; // 前面的角色占掉的地方
    let v = 0;
    for (const layer of layers) {
      v += layer[i];
      top[i] = Math.max(top[i], layer[i]);
    }
    sum[i] = v / layers.length;
  }
  return { seat, mask: tidy(sum, taps.flat(), front), top, lost: 0 };
}

/** 细蒙版的一格，在 GRID 见方的小图里是哪一格 */
const cellOf = (i: number) => (Math.floor(i / TOUCH_SIDE) >> 1) * GRID + ((i % TOUCH_SIDE) >> 1);

/* ───────────── 剪漏的补回来 ───────────── */

/** 小网有这么一点把握，就值得去点一下看看；点过了还没补上的，算剪漏的 */
const HINT = 48;
/** 一个人最多多点几下 */
const MORE = 2;

/**
 * 翅膀、尾巴、耳朵、抱着的罐子，小网常常时有时无，几次一平均就漏了。先把它说过「这也是他」的补上，
 * 再去它吃不准的地方各点一下看清楚。是不是他身上的由 mending 认。others：别人的格子；strangers：没认出是谁的那几个。
 * 交回来的是剪得不全的程度，见 Clip.lost。
 */
function* mend(eyes: Eyes, page: Page, { seat, mask, top }: Body, others: Uint8Array, strangers: readonly Figure[]): Generator<void, number> {
  const side = TOUCH_SIDE;
  const hues = hueMap(page.small);
  const free = (i: number) => mask[i] <= ON && !others[i];
  /** 没人领的格子里，把握过了 line 的，一块一块分开 */
  const pieces = (layer: Uint8Array, line: number) => piecesOf(Uint8Array.from(layer, (v, i) => (v > line && free(i) ? 1 : 0)), side, side, 1).map(({ cells }) => cells);
  const measure = () => {
    const tone = toneOf(mask, hues, Uint8Array.from(mask, (v, i) => (v > ON || others[i] ? 1 : 0)), seat.kin ?? []);
    const away = distanceTo(Uint8Array.from(mask, (v) => (v > ON ? 0 : 1)), side, side);
    return { area: tone.area, away, least: Math.max(60, tone.area * 0.006), look: (cells: Int32Array) => bitOf(page.small, mask, hues, tone, away, cells) };
  };
  const foreign = (cells: Int32Array) => strangers.some((figure) => cells.reduce((n, i) => n + (figure.mask[cellOf(i)] > ON ? 1 : 0), 0) > cells.length / 2);
  const add = (cells: Int32Array, layer: Uint8Array) => {
    for (const i of cells) {
      mask[i] = Math.max(mask[i], layer[i]);
      for (const j of [i - 1, i + 1, i - side, i + side]) if (j >= 0 && j < FINE && free(j)) mask[j] = Math.max(mask[j], Math.min(ON, layer[j])); // 边上一圈跟着变淡，不留锯齿
    }
  };

  for (let round = 0; round < 3; round++) {
    const { least, look } = measure();
    const his = pieces(top, ON).filter((cells) => {
      if (cells.length < least || foreign(cells)) return false;
      const bit = look(cells);
      return (bit.seam > 0 || round === 0) && wasHis(bit); // 没挨着的只在头一轮认：长出来一块再往外够，会够到后面的人
    });
    if (his.length === 0) break;
    for (const cells of his) add(cells, top);
  }
  yield;
  const { least, look } = measure();
  const vague = pieces(top, HINT).filter((cells) => {
    if (cells.length < least || foreign(cells)) return false;
    const { gap, like, fills } = look(cells);
    return gap < 0.15 && like + fills > 0.7;
  });
  for (const cells of vague.slice(0, MORE)) {
    const spot = new Uint8Array(CELLS);
    for (const i of cells) spot[cellOf(i)] = 255;
    const tap = heartOf(spot);
    const layer = yield* press(eyes, page, [tap]);
    const at = Math.floor(tap[1] * side) * side + Math.floor(tap[0] * side);
    const seen = pieces(layer, ON).find((piece) => piece.includes(at));
    if (seen && !foreign(seen) && mustBeHis(measure().look(seen))) add(seen, layer);
  }
  plug(mask, mask, others);
  const { area, away } = measure();
  let left = 0;
  for (const cells of pieces(top, HINT)) {
    if (cells.length >= area * 0.003 && cells.some((i) => away[i] < Math.sqrt(area) * 0.05)) left += cells.filter((i) => away[i] > 1.5).length; // 紧贴着的一圈是边上的虚影，不算
  }
  return left / (area + left);
}

/** 剪下来的一个人 */
export interface Clip {
  k: number;
  shape: Shape;
  piece: Piece;
  /** 大约有几成身子留在画上了，0～1：挨着他、没人领、小网又吃不准的地方有多大。他一动，这些会留在原地 */
  lost: number;
}

/** 一页里认出来的几个，按 figures 的顺序一个个剪下来；前面剪走的，后面的就没有了 */
export function* cutPage(eyes: Eyes, page: Page, seats: readonly Seat[]): Generator<void, Clip[]> {
  const { picture } = page;
  const done: Clip[] = [];
  const bodies = [...seats].sort((a, b) => a.k - b.k).map((seat) => bodyOf(page, seat)).filter((body) => body !== null);
  const strangers = page.figures.filter((_, k) => !seats.some((seat) => seat.k === k));
  yield;
  for (const body of bodies) {
    const others = new Uint8Array(FINE);
    for (const { mask } of bodies.filter((other) => other !== body)) for (let i = 0; i < FINE; i++) if (mask[i] > ON) others[i] = 1;
    body.lost = yield* mend(eyes, page, body, others, strangers);
  }
  for (const { seat, mask, lost } of bodies) {
    const shape = shapeFrom(mask, page);
    yield;
    const piece = shape && liftPiece(picture, shape, 0, holesOf(done.map((item) => item.piece), picture.width, picture.height));
    if (shape && piece) done.push({ k: seat.k, shape, piece, lost });
    yield;
  }
  return done;
}

/** 留在画上的显眼东西：没剪的角色、蝴蝶、苹果。补背景时不能照着它们抄，不然同一样东西会冒出好几个 */
export function shyOf(page: Page, picks: readonly number[]): Uint8Array {
  const { width, height, sight, figures } = page;
  const cut = (i: number) => picks.some((k) => figures[k].mask[i] > ON);
  const cells = Uint8Array.from({ length: CELLS }, (_, i) => (!cut(i) && (sight.salience[i] > 0.5 || figures.some((figure) => figure.mask[i] > ON)) ? 1 : 0));
  const out = new Uint8Array(width * height);
  const step = GRID / Math.max(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[y * width + x] = cells[Math.floor((y + 0.5) * step) * GRID + Math.floor((x + 0.5) * step)];
  return out;
}

/* ───────────── 学生点一下 ───────────── */

/** 点的位置按原图像素算。gone：已经剪走的，不再要 */
export function* pressShape(eyes: Eyes, sheet: Sheet, points: readonly (readonly [number, number])[], gone?: Uint8Array): Generator<void, Shape | null> {
  const side = Math.max(sheet.width, sheet.height);
  const taps = points.map(([x, y]): Tap => [x / side, y / side]);
  const mask = (yield* press(eyes, sheet, taps)).slice();
  if (gone) {
    const scale = side / TOUCH_SIDE;
    for (let i = 0; i < FINE; i++) {
      const x = Math.floor(((i % TOUCH_SIDE) + 0.5) * scale);
      const y = Math.floor((Math.floor(i / TOUCH_SIDE) + 0.5) * scale);
      if (x < sheet.width && y < sheet.height && gone[y * sheet.width + x]) mask[i] = 0;
    }
  }
  return shapeFrom(tidy(mask, taps), sheet);
}
