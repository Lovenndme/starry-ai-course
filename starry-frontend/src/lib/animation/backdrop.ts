/**
 * 角色剪下来以后，搭好他们身后的布景：洞补上，再把两边接宽成 16:9。
 *
 * 插画是方的，银幕是宽的。以前上下各裁掉一截，角色的头常常被切掉；现在整张画都在，
 * 两边照着画接出去一点，角色也有地方走动。只算像素，不碰页面，后台线程和 Node 里都能跑。
 */
import type { FilmCast } from './film-script.mjs';
import { distanceTo, fillHole, holesOf, type Piece, type Pixels, type Shape } from './scissors.ts';
import type { CutActor, FilmFaces } from './types.ts';

/** 剪好的一个角色：他是谁、剪的形状、拿下来的那一片、存成的图、脸朝哪边；自动剪的还有剪得不全的程度 */
export interface Sprite {
  actor: FilmCast;
  shape: Shape;
  piece: Piece;
  uri: string;
  faces: FilmFaces;
  lost?: number;
}

/** 上场的演员，多记两条 */
export interface StageActor extends CutActor {
  /** 画的边上只画了半截的，剪下来那一边是直的，从哪儿到哪儿。取景和演的时候把直边藏在银幕外面 */
  edge?: { left?: [number, number]; right?: [number, number]; bottom?: [number, number] };
  /** 自动剪的，大约有几成身子留在画上了，0.01～1。他一动，这些会留在原地。没有就是剪全了，或者是学生自己剪的 */
  lost?: number;
}

const SCREEN = 16 / 9;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * 补好洞、接宽了的布景，原画在正中间。原画本来就够宽，就不接，wide 是 false。
 * shy：画里别的显眼的东西（没剪的角色、蝴蝶、苹果），非 0 的地方不拿来补，免得同一样东西冒出好几个。
 */
export function* backdropOf(picture: Pixels, pieces: readonly Piece[], shy?: Uint8Array): Generator<void, { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; wide: boolean }> {
  const { width, height } = picture;
  let data = Uint8ClampedArray.from(picture.data);
  if (pieces.length > 0) {
    const holes = holesOf(pieces, width, height);
    yield;
    const near = Uint8Array.from(distanceTo(holes.map((v) => 1 - v), width, height), (d) => (d < width * 0.014 ? 1 : 0)); // 边上沾着的影子、发丝一起补掉
    yield;
    data = yield* fillHole(picture, near, shy);
  }
  const side = Math.round((height * SCREEN - width) / 2);
  if (side < width * 0.02) return { data, width, height, wide: false };
  return { data: yield* widen(data, width, height, side, shy), width: width + side * 2, height, wide: true };
}

/**
 * 往两边接：把接出来的地方当成洞来补，天接着天，地接着地，房子接着房子。
 * 照着镜子翻过去也能接，可一眼就看得出左右一样，所以没用。接出来的很快就虚了，像镜头没对准的远处：抄重了的花和条纹化开了，看不出来。
 * 反正要虚，补的时候就用很小的图来算，快得多。
 */
function* widen(data: Uint8ClampedArray, width: number, height: number, side: number, shy?: Uint8Array): Generator<void, Uint8ClampedArray<ArrayBuffer>> {
  const wide = width + side * 2;
  const seam = Math.round(width * 0.05); // 原画最外面这一条和接出来的叠着过渡，接缝就看不见
  const canvas = new Uint8ClampedArray(wide * height * 4);
  const hole = new Uint8Array(wide * height).fill(1);
  const apart = shy && new Uint8Array(wide * height);
  for (let y = 0; y < height; y++) {
    canvas.set(data.subarray(y * width * 4, (y + 1) * width * 4), (y * wide + side) * 4);
    hole.fill(0, y * wide + side + seam, (y + 1) * wide - side - seam);
    if (shy) apart?.set(shy.subarray(y * width, (y + 1) * width), y * wide + side);
  }
  yield;
  const out = yield* fillHole({ data: canvas, width: wide, height }, hole, apart, 200);

  for (const edge of [side + seam, wide - side - seam - 1]) {
    yield* matchTone(out, wide, height, edge, edge > side + seam ? 1 : -1, side);
  }
  yield* fog(out, wide, height, side + seam, width);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < seam; x++) {
      const k = (x + 0.5) / seam;
      const own = k * k * (3 - 2 * k);
      for (const [from, to] of [[x, side + x], [width - 1 - x, side + width - 1 - x]]) {
        for (let q = 0; q < 3; q++) {
          const o = (y * wide + to) * 4 + q;
          out[o] = out[o] * (1 - own) + data[(y * width + from) * 4 + q] * own;
        }
      }
    }
  }
  return out;
}

/** 接缝两边深浅差一点，就把接出来的那边慢慢调过去：越靠近接缝调得越多 */
function* matchTone(data: Uint8ClampedArray, width: number, height: number, edge: number, out: 1 | -1, side: number): Generator<void, void> {
  const reach = Math.round(width * 0.006);
  const gap = new Float32Array(height * 3);
  for (let y = 0; y < height; y++) {
    for (let n = 1; n <= reach; n++) {
      const inner = (y * width + edge - out * (n - 1)) * 4;
      const outer = (y * width + edge + out * n) * 4;
      for (let q = 0; q < 3; q++) gap[y * 3 + q] += (data[inner + q] - data[outer + q]) / reach;
    }
  }
  yield;
  const even = new Float32Array(height * 3);
  const span = Math.round(height * 0.025);
  for (let y = 0; y < height; y++) {
    const [a, b] = [Math.max(0, y - span), Math.min(height - 1, y + span)];
    for (let q = 0; q < 3; q++) {
      let sum = 0;
      for (let v = a; v <= b; v++) sum += clamp(gap[v * 3 + q], -48, 48);
      even[y * 3 + q] = sum / (b - a + 1);
    }
  }
  yield;
  const far = Math.round(side * 0.7);
  for (let y = 0; y < height; y++) {
    for (let n = 1; n <= far; n++) {
      const x = edge + out * n;
      if (x < 0 || x >= width) break;
      const k = (1 - n / far) ** 2;
      const o = (y * width + x) * 4;
      for (let q = 0; q < 3; q++) data[o + q] += even[y * 3 + q] * k;
    }
  }
  yield;
}

/** 越往外越虚：先在缩小一半的图上备好几种虚的程度，每个点按离原画多远来取 */
function* fog(data: Uint8ClampedArray, width: number, height: number, side: number, page: number): Generator<void, void> {
  const [w, h] = [width >> 1, height >> 1];
  const half = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * 2 * width + x * 2) * 4;
      for (let q = 0; q < 3; q++) half[(y * w + x) * 3 + q] = (data[i + q] + data[i + 4 + q] + data[i + width * 4 + q] + data[i + width * 4 + 4 + q]) / 4;
    }
  }
  yield;
  const layers: Float32Array[] = [];
  for (const share of [0.006, 0.014, 0.028]) {
    layers.push(blur(layers.at(-1) ?? half, w, h, Math.max(1, Math.round(page * share * 0.5))));
    yield;
  }
  const at = (layer: Float32Array, x: number, y: number, q: number) => {
    const u = clamp(x / 2 - 0.25, 0, w - 1);
    const v = clamp(y / 2 - 0.25, 0, h - 1);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [p, r] = [u - i, v - j];
    const [i1, j1] = [Math.min(w - 1, i + 1), Math.min(h - 1, j + 1)];
    return (layer[(j * w + i) * 3 + q] * (1 - p) + layer[(j * w + i1) * 3 + q] * p) * (1 - r) + (layer[(j1 * w + i) * 3 + q] * (1 - p) + layer[(j1 * w + i1) * 3 + q] * p) * r;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x === side) x = width - side;
      const away = (x < side ? side - x : x - (width - side) + 1) / side;
      const depth = Math.min(1, away * 1.6) ** 0.7 * layers.length;
      const n = Math.min(layers.length - 1, Math.floor(depth));
      const k = depth - n;
      const o = (y * width + x) * 4;
      for (let q = 0; q < 3; q++) data[o + q] = (n === 0 ? data[o + q] : at(layers[n - 1], x, y, q)) * (1 - k) + at(layers[n], x, y, q) * k;
    }
    if (y % 40 === 39) yield;
  }
}

/** 方块平均，横竖各两遍 */
function blur(from: Float32Array, w: number, h: number, r: number): Float32Array {
  let a = from;
  for (const [lines, count, along, across] of [[h, w, 1, w], [w, h, w, 1], [h, w, 1, w], [w, h, w, 1]]) {
    const b = new Float32Array(a.length);
    for (let line = 0; line < lines; line++) {
      const cell = (i: number) => (line * across + clamp(i, 0, count - 1) * along) * 3;
      for (let q = 0; q < 3; q++) {
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += a[cell(i) + q];
        for (let i = 0; i < count; i++) {
          b[(line * across + i * along) * 3 + q] = sum / (r * 2 + 1);
          sum += a[cell(i + r + 1) + q] - a[cell(i - r) + q];
        }
      }
    }
    a = b;
  }
  return a;
}

/** 贴着画边的那一条占他身长的几成以上，才算被切掉了一截；只碰到一只脚尖、一根胡须的不算 */
const FLAT = 0.1;

function edgeOf({ x, y, width: w, height: h, cover }: Piece, width: number, height: number): StageActor['edge'] {
  const near = Math.ceil(width * 0.0015);
  /** 沿着一条边走一遍，贴着画边的是从哪儿到哪儿 */
  const touch = (length: number, first: number, start: number, cell: (n: number, deep: number) => number): [number, number] | undefined => {
    const hits = Array.from({ length }, (_, n) => n).filter((n) => {
      for (let deep = first; deep < first + near; deep++) if (cover[cell(n, deep)] > 0.5) return true;
      return false;
    });
    return hits.length > length * FLAT ? [((start + hits[0]) * 1000) / width, ((start + hits[hits.length - 1]) * 1000) / width] : undefined;
  };
  const left = x <= 0 ? touch(h, -x, y, (n, deep) => n * w + deep) : undefined;
  const right = x + w >= width ? touch(h, x + w - width, y, (n, deep) => n * w + w - 1 - deep) : undefined;
  const bottom = y + h >= height ? touch(w, y + h - height, x, (n, deep) => (h - 1 - deep) * w + n) : undefined;
  return left || right || bottom ? { ...(left && { left }), ...(right && { right }), ...(bottom && { bottom }) } : undefined;
}

/** 剪好的几片变成能上场的演员。位置按原画宽 1000 算。 */
export function actorsOf(sprites: readonly Sprite[], width: number, height: number): StageActor[] {
  const k = 1000 / width;
  return sprites.map(({ actor, shape, piece, uri, faces, lost = 0 }): StageActor => {
    const edge = edgeOf(piece, width, height);
    const kind = actor.kind === 'thing' || actor.kind === 'place' ? 'prop' : actor.kind;
    const standing = sprites.filter((other) => other.piece.foot[1] < piece.foot[1]).length; // 站得越靠下，离我们越近
    return {
      id: actor.id,
      name: actor.name,
      kind,
      aliases: actor.aliases ?? [],
      hang: kind === 'flyer' || (kind === 'prop' && piece.foot[1] < height * 0.55),
      z: 10 + standing,
      faces,
      flat: true,
      box: [piece.x * k, piece.y * k, piece.width * k, piece.height * k],
      foot: [piece.foot[0] * k, piece.foot[1] * k],
      img: uri,
      ...(edge ? { edge } : {}),
      ...(lost >= 0.005 ? { lost: Math.round(lost * 100) / 100 } : {}),
      shape,
    };
  });
}
