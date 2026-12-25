/**
 * 剪纸台背后的计算，不碰页面：
 *
 * - traceLoop：随手画一圈，沿着圈里那个角色的边剪；followLoop 就照画的线剪；outline 沿着自己画的画剪；
 * - liftPiece：照剪好的形状，把那一片从图上拿下来；
 * - fillHole：角色剪走以后，用旁边的画把洞补上。
 *
 * 都写成分步的生成器：做一小步停一下，由 inSteps 让页面喘口气，剪的时候画面不会卡死。
 */

/** 一张图的像素，每个点 RGBA 四个数（ImageData 可以直接传进来） */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

/** 圈的点，按原图的像素算 */
export type Loop = readonly (readonly [number, number])[];

/** 剪出来的形状：一张小图，每格 0～255；(x, y) 是它左上角在原图里的位置，原图 1 个像素等于这里 scale 格 */
export interface Shape {
  x: number;
  y: number;
  scale: number;
  w: number;
  h: number;
  mask: Uint8ClampedArray;
}

/** 剪下来的一片，手剪的外面带一圈白纸边。x、y 是它左上角在原图里的位置，foot 是脚底；cover 记着哪些点是画、哪些只是纸边 */
export interface Piece extends Pixels {
  data: Uint8ClampedArray<ArrayBuffer>;
  x: number;
  y: number;
  foot: [number, number];
  cover: Float32Array;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export async function inSteps<T>(work: Generator<void, T>, budget = 14): Promise<T> {
  for (;;) {
    const until = performance.now() + budget;
    while (performance.now() < until) {
      const step = work.next();
      if (step.done) return step.value;
    }
    await new Promise((resolve) => setTimeout(resolve));
  }
}

/* ───────────── 公用的小工具 ───────────── */

/** 每个点离最近的 0 有多远（倒角距离，约等于像素） */
export function distanceTo(mask: Uint8Array, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h);
  const far = w + h;
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? far : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? far : d[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + Math.SQRT2, at(x + 1, y - 1) + Math.SQRT2);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + Math.SQRT2, at(x - 1, y + 1) + Math.SQRT2);
    }
  }
  return d;
}

/** 圈里的格子记 1（逐行扫，交叉的圈按奇偶算） */
function insideLoop(loop: Loop, w: number, h: number): Uint8Array {
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const cross: number[] = [];
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const [ax, ay] = loop[i];
      const [bx, by] = loop[j];
      if (ay > y + 0.5 !== by > y + 0.5) cross.push(ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax));
    }
    cross.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cross.length; k += 2) mask.fill(1, y * w + clamp(Math.ceil(cross[k] - 0.5), 0, w), y * w + clamp(Math.floor(cross[k + 1] - 0.5) + 1, 0, w));
  }
  return mask;
}

/** 连成一片的各块；edge：碰到了图的边 */
export function piecesOf(mask: Uint8Array, w: number, h: number, value: number): { cells: Int32Array; edge: boolean }[] {
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const pieces: { cells: Int32Array; edge: boolean }[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (seen[start] || mask[start] !== value) continue;
    let [read, write, edge] = [0, 0, false];
    const visit = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= w || y >= h) {
        edge = true;
        return;
      }
      const i = y * w + x;
      if (seen[i] || mask[i] !== value) return;
      seen[i] = 1;
      queue[write++] = i;
    };
    visit(start % w, Math.floor(start / w));
    while (read < write) {
      const x = queue[read] % w;
      const y = Math.floor(queue[read++] / w);
      visit(x - 1, y);
      visit(x + 1, y);
      visit(x, y - 1);
      visit(x, y + 1);
    }
    pieces.push({ cells: queue.slice(0, write), edge });
  }
  return pieces.sort((a, b) => b.cells.length - a.cells.length);
}

/** 3×3 平均两遍：边不再是一格一格的锯齿。1 变成 255 */
function soften(mask: ArrayLike<number>, w: number, h: number): Uint8ClampedArray {
  let from = Float32Array.from(mask);
  for (let pass = 0; pass < 2; pass++) {
    const to = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) sum += from[clamp(y + v, 0, h - 1) * w + clamp(x + u, 0, w - 1)];
        to[y * w + x] = sum / 9;
      }
    }
    from = to;
  }
  return Uint8ClampedArray.from(from, (v) => v * 255);
}

/* ───────────── 沿着边剪 ───────────── */

/** 每格记 5 个数：颜色 L、a、b，加上打了折的位置 x、y（同样的颜色，近处的更像一伙） */
const DIM = 5;
const SPREAD = 25;
const GROUPS = 7;
/** 每团颜色至少有这么散，免得纸纹和噪点各成一团 */
const FLOOR = 20;

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const cube = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);

/** 缩小成干活用的小图，颜色换成 Lab：两种颜色看着差多少，数字就差多少 */
function shrink(image: Pixels, x0: number, y0: number, scale: number, w: number, h: number): Float32Array {
  const cells = new Float32Array(w * h * DIM);
  const span = (at: number, from: number, limit: number): [number, number] => {
    const a = Math.min(limit - 1, Math.floor(from + at / scale));
    return [a, Math.min(limit, Math.max(a + 1, Math.floor(from + (at + 1) / scale)))];
  };
  for (let y = 0; y < h; y++) {
    const [top, bottom] = span(y, y0, image.height);
    for (let x = 0; x < w; x++) {
      const [left, right] = span(x, x0, image.width);
      let [r, g, b] = [0, 0, 0];
      for (let v = top; v < bottom; v++) {
        for (let u = left; u < right; u++) {
          const i = (v * image.width + u) * 4;
          r += LINEAR[image.data[i]];
          g += LINEAR[image.data[i + 1]];
          b += LINEAR[image.data[i + 2]];
        }
      }
      const n = (bottom - top) * (right - left);
      const X = cube((0.4124 * r + 0.3576 * g + 0.1805 * b) / n / 0.9505);
      const Y = cube((0.2126 * r + 0.7152 * g + 0.0722 * b) / n);
      const Z = cube((0.0193 * r + 0.1192 * g + 0.9505 * b) / n / 1.089);
      cells.set([116 * Y - 16, 500 * (X - Y), 200 * (Y - Z), (x / Math.max(w, h)) * SPREAD, (y / Math.max(w, h)) * SPREAD], (y * w + x) * DIM);
    }
  }
  return cells;
}

/** 抹平纸纹和蜡笔印，留下轮廓：只和颜色接近的邻居取平均 */
function calm(cells: Float32Array, w: number, h: number): Float32Array {
  const out = cells.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * DIM;
      let [l, a, b, n] = [0, 0, 0, 0];
      for (let v = Math.max(0, y - 2); v <= Math.min(h - 1, y + 2); v++) {
        for (let u = Math.max(0, x - 2); u <= Math.min(w - 1, x + 2); u++) {
          const j = (v * w + u) * DIM;
          const d = ((cells[j] - cells[i]) ** 2 + (cells[j + 1] - cells[i + 1]) ** 2 + (cells[j + 2] - cells[i + 2]) ** 2) / 196;
          const k = 1 / (1 + d * d);
          l += cells[j] * k;
          a += cells[j + 1] * k;
          b += cells[j + 2] * k;
          n += k;
        }
      }
      out[i] = l / n;
      out[i + 1] = a / n;
      out[i + 2] = b / n;
    }
  }
  return out;
}

interface Blob5 {
  mean: Float64Array;
  /** 1 / (2 × 方差) */
  tight: Float64Array;
  share: number;
}

/** 把一堆点归成几团（k-means），记下每团在哪、有多散、占多少 */
function gather(cells: Float32Array, weight: Float32Array): Blob5[] {
  const n = weight.length;
  const gap = (i: number, c: Float64Array) => {
    let d = 0;
    for (let q = 0; q < DIM; q++) d += (cells[i * DIM + q] - c[q]) ** 2;
    return d;
  };
  let total = 0;
  let next = 0;
  for (let i = 0; i < n; i++) {
    total += weight[i];
    if (weight[i] > weight[next]) next = i;
  }
  if (total < 1) return [];
  const centers: Float64Array[] = [];
  const near = new Float64Array(n).fill(Infinity);
  for (let k = 0; k < GROUPS; k++) {
    // 新的一团从离已有各团远的地方起头；按远近挑，不总挑最孤单的那个点
    centers.push(Float64Array.from(cells.subarray(next * DIM, next * DIM + DIM)));
    let sum = 0;
    for (let i = 0; i < n; i++) {
      if (!weight[i]) continue;
      near[i] = Math.min(near[i], gap(i, centers[k]));
      sum += near[i] * weight[i];
    }
    let left = sum * ((k * 0.618 + 0.5) % 1);
    for (let i = 0; i < n && left > 0; i++) {
      if (!weight[i]) continue;
      left -= near[i] * weight[i];
      next = i;
    }
  }
  let sums: Float64Array[] = [];
  for (let round = 0; round < 7; round++) {
    sums = centers.map(() => new Float64Array(DIM * 2 + 1));
    for (let i = 0; i < n; i++) {
      if (!weight[i]) continue;
      let best = 0;
      let low = Infinity;
      for (let k = 0; k < GROUPS; k++) {
        const d = gap(i, centers[k]);
        if (d < low) {
          low = d;
          best = k;
        }
      }
      const s = sums[best];
      for (let q = 0; q < DIM; q++) {
        s[q] += cells[i * DIM + q] * weight[i];
        s[q + DIM] += cells[i * DIM + q] ** 2 * weight[i];
      }
      s[DIM * 2] += weight[i];
    }
    sums.forEach((s, k) => {
      if (s[DIM * 2] > 0) for (let q = 0; q < DIM; q++) centers[k][q] = s[q] / s[DIM * 2];
    });
  }
  return sums.flatMap((s, k) => {
    const size = s[DIM * 2];
    if (!size) return [];
    const spread = centers[k].map((mean, q) => Math.max(0, s[q + DIM] / size - mean * mean) + FLOOR);
    return [{ mean: centers[k], tight: spread.map((v) => 0.5 / v), share: size / total / Math.sqrt(spread.reduce((a, b) => a * b, 1)) }];
  });
}

function likely(blobs: Blob5[], cells: Float32Array, i: number): number {
  let p = 1e-12;
  for (const { mean, tight, share } of blobs) {
    let e = 0;
    for (let q = 0; q < DIM; q++) e += (cells[i * DIM + q] - mean[q]) ** 2 * tight[q];
    if (e < 30) p += share * Math.exp(-e);
  }
  return p;
}

/**
 * 剪一遍。每一轮：按现在的猜测，分别记下「角色」和「背景」各有哪些颜色；再让每一格去问邻居——
 * 颜色一样的邻居意见一致，颜色差得多的地方就是边。
 * near：离线多近的地方多半是背景（占圈的大小几成）；gone：已经剪走的地方，当它不存在。
 */
function* trace(image: Pixels, loop: Loop, gone: Uint8Array | undefined, { side, near, rounds, sweeps }: { side: number; near: number; rounds: number; sweeps: number }): Generator<void, Shape & { gap: number }> {
  const xs = loop.map((p) => p[0]);
  const ys = loop.map((p) => p[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const margin = Math.max(right - left, bottom - top) * 0.14;
  const x0 = Math.max(0, Math.floor(left - margin));
  const y0 = Math.max(0, Math.floor(top - margin));
  const [wide, tall] = [Math.min(image.width, Math.ceil(right + margin)) - x0, Math.min(image.height, Math.ceil(bottom + margin)) - y0];
  const scale = Math.min(1, side / Math.max(wide, tall));
  const w = Math.max(3, Math.round(wide * scale));
  const h = Math.max(3, Math.round(tall * scale));
  const drawn = insideLoop(loop.map(([x, y]) => [(x - x0) * scale, (y - y0) * scale] as const), w, h);
  const size = Math.sqrt(drawn.reduce((a, b) => a + b, 0)) || 1;
  const outside = distanceTo(drawn.map((v) => 1 - v), w, h);
  const inside = Uint8Array.from(outside, (d) => (d <= size * 0.02 ? 1 : 0)); // 手一抖画进了角色里：线外面留一点余地
  const depth = distanceTo(inside, w, h);
  const here = Uint8Array.from(inside, (_, i) => (gone?.[Math.floor(y0 + (Math.floor(i / w) + 0.5) / scale) * image.width + Math.floor(x0 + ((i % w) + 0.5) / scale)] ? 0 : 1));
  yield;
  const cells = calm(shrink(image, x0, y0, scale, w, h), w, h);
  yield;

  const differ = (i: number, j: number) => (cells[i * DIM] - cells[j * DIM]) ** 2 + (cells[i * DIM + 1] - cells[j * DIM + 1]) ** 2 + (cells[i * DIM + 2] - cells[j * DIM + 2]) ** 2;
  let sum = 0;
  for (let y = 0; y + 1 < h; y++) for (let x = 0; x + 1 < w; x++) sum += differ(y * w + x, y * w + x + 1) + differ(y * w + x, y * w + x + w);
  const sharp = 1.25 / (sum / (2 * (w - 1) * (h - 1)) + 1e-6);
  /** 和右边、下面那一格有多「一伙」：颜色差得越多越小 */
  const toRight = new Float32Array(w * h);
  const toDown = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x + 1 < w && here[i] && here[i + 1]) toRight[i] = Math.exp(-sharp * differ(i, i + 1)) + 0.0006;
      if (y + 1 < h && here[i] && here[i + w]) toDown[i] = Math.exp(-sharp * differ(i, i + w)) + 0.0006;
    }
  }
  const place = Float32Array.from(depth, (d) => {
    const q = Math.min(1, d / size / near);
    return 0.06 + 0.88 * q * q * (3 - 2 * q);
  });
  const own = Float32Array.from(place, (v, i) => (inside[i] && here[i] ? v : 0));
  yield;

  for (let round = 0; round < rounds; round++) {
    const actor = gather(cells, own.map((v, i) => (inside[i] && v > 0.5 ? v : 0)));
    yield;
    const ground = gather(cells, own.map((v, i) => (here[i] ? (inside[i] ? (v < 0.5 ? 1 - v : 0) : 1) : 0)));
    yield;
    const hint = new Float32Array(w * h);
    for (let i = 0; i < hint.length; i++) {
      if (!inside[i] || !here[i]) continue;
      const yes = likely(actor, cells, i) * place[i];
      hint[i] = yes / (yes + likely(ground, cells, i) * (1 - place[i]));
    }
    yield;
    for (let sweep = 0; sweep < sweeps; sweep++) {
      for (let odd = 0; odd < 2; odd++) {
        for (let y = 0; y < h; y++) {
          for (let x = (y + odd) & 1; x < w; x += 2) {
            const i = y * w + x;
            if (!inside[i] || !here[i]) continue;
            const e = toRight[i];
            const s = toDown[i];
            const wst = x ? toRight[i - 1] : 0;
            const nth = y ? toDown[i - w] : 0;
            const goal = ((e && e * own[i + 1]) + (s && s * own[i + w]) + (wst && wst * own[i - 1]) + (nth && nth * own[i - w]) + 0.022 * hint[i]) / (e + s + wst + nth + 0.022);
            own[i] = clamp(own[i] + 1.6 * (goal - own[i]), 0, 1);
          }
        }
      }
      if (sweep % 10 === 9) yield;
    }
  }

  // 收拾干净：碎屑不要，身上的小窟窿补上
  const rough = Uint8Array.from(own, (v) => (v > 0.47 ? 1 : 0));
  const mask = new Uint8Array(w * h);
  const pieces = piecesOf(rough, w, h, 1);
  const main = pieces[0]?.cells.length ?? 0;
  for (const { cells: piece } of pieces) if (piece.length > main * 0.08) for (const i of piece) mask[i] = 1;
  for (const { cells: hole, edge } of piecesOf(mask, w, h, 0)) if (!edge && hole.length < main * 0.05) for (const i of hole) mask[i] = 1;
  yield;

  const rim: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (mask[i] && !(mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w])) rim.push(depth[i] / size);
    }
  }
  rim.sort((a, b) => a - b);
  return { x: x0, y: y0, scale, w, h, mask: soften(mask, w, h), gap: rim[rim.length >> 1] ?? 0 };
}

/** 沿着圈里那个角色的边剪。先粗剪一遍，量出这一圈画得离边多远，再照着细剪。 */
export function* traceLoop(image: Pixels, loop: Loop, gone?: Uint8Array): Generator<void, Shape> {
  const { gap } = yield* trace(image, loop, gone, { side: 120, near: 0.35, rounds: 2, sweeps: 30 });
  return yield* trace(image, loop, gone, { side: 240, near: clamp(0.06 + 1.75 * gap, 0.12, 0.5), rounds: 4, sweeps: 60 });
}

/** 就照画的线剪，一点不改 */
export function followLoop(loop: Loop): Shape {
  const xs = loop.map((p) => p[0]);
  const ys = loop.map((p) => p[1]);
  const [left, top] = [Math.floor(Math.min(...xs)) - 4, Math.floor(Math.min(...ys)) - 4];
  const [wide, tall] = [Math.ceil(Math.max(...xs)) + 4 - left, Math.ceil(Math.max(...ys)) + 4 - top];
  const scale = Math.min(1, 480 / Math.max(wide, tall));
  const w = Math.ceil(wide * scale);
  const h = Math.ceil(tall * scale);
  return { x: left, y: top, scale, w, h, mask: soften(insideLoop(loop.map(([x, y]) => [(x - left) * scale, (y - top) * scale] as const), w, h), w, h) };
}

/** 自己画的画（透明底，只有笔画）：沿最外面的线剪。线里面没涂色的也算身体，线没画拢也不要紧。白纸一张时返回 null。 */
export function outline(ink: Pixels): Shape | null {
  const { width: w, height: h } = ink;
  const blank = Uint8Array.from({ length: w * h }, (_, i) => (ink.data[i * 4 + 3] > 40 ? 0 : 1));
  if (!blank.includes(0)) return null;
  const gap = Math.max(w, h) * 0.014; // 线头之间差这么一点，就当是画拢了
  const open = Uint8Array.from(distanceTo(blank, w, h), (d) => (d > gap ? 1 : 0));
  const closed = new Uint8Array(w * h).fill(1);
  for (const { cells, edge } of piecesOf(open, w, h, 1)) if (edge) for (const i of cells) closed[i] = 0;
  const body = Uint8Array.from(distanceTo(closed, w, h), (d, i) => (d > gap || !blank[i] ? 1 : 0));
  let [left, right, top, bottom] = [w, 0, h, 0];
  for (let i = 0; i < body.length; i++) {
    if (!body[i]) continue;
    left = Math.min(left, i % w);
    right = Math.max(right, i % w);
    top = Math.min(top, Math.floor(i / w));
    bottom = Math.floor(i / w);
  }
  const [x, y, wide, tall] = [left - 3, top - 3, right - left + 7, bottom - top + 7]; // 四周留三格，边才抹得顺
  const mask = Uint8Array.from({ length: wide * tall }, (_, i) => {
    const [u, v] = [x + (i % wide), y + Math.floor(i / wide)];
    return u >= 0 && v >= 0 && u < w && v < h ? body[v * w + u] : 0;
  });
  return { x, y, scale: 1, w: wide, h: tall, mask: soften(mask, wide, tall) };
}

/**
 * 照着形状把那一片拿下来，外面留 rim 宽的白纸边；已经剪走的地方（gone）不算。什么都没剪到时返回 null。
 * rim 是 0 就不留白边：边往里收一点、收得柔和，颜色也不沾背后的景——小蓝自动剪的用这一种。
 */
export function liftPiece(image: Pixels, shape: Shape, rim: number, gone?: Uint8Array): Piece | null {
  const cell = (i: number, j: number) => (i < 0 || j < 0 || i >= shape.w || j >= shape.h ? 0 : shape.mask[j * shape.w + i]);
  /** 这个点有多少在形状里：小图放大到原图，边是顺的 */
  const share = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= image.width || y >= image.height || gone?.[y * image.width + x]) return 0;
    const u = (x + 0.5 - shape.x) * shape.scale - 0.5;
    const v = (y + 0.5 - shape.y) * shape.scale - 0.5;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [p, q] = [u - i, v - j];
    const m = (cell(i, j) * (1 - p) + cell(i + 1, j) * p) * (1 - q) + (cell(i, j + 1) * (1 - p) + cell(i + 1, j + 1) * p) * q;
    return clamp(((m / 255 - 0.5) * 2) / shape.scale + 0.5, 0, 1);
  };
  const [x0, y0] = [Math.floor(shape.x), Math.floor(shape.y)];
  const [wide, tall] = [Math.ceil(shape.w / shape.scale) + 1, Math.ceil(shape.h / shape.scale) + 1];
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let y = y0; y < y0 + tall; y++) {
    for (let x = x0; x < x0 + wide; x++) {
      if (share(x, y) <= 0.5) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < left) return null;
  const pad = Math.ceil(rim) + 1;
  const [x1, y1] = [left - pad, top - pad];
  const [width, height] = [right - left + 1 + pad * 2, bottom - top + 1 + pad * 2];
  const cover = Float32Array.from({ length: width * height }, (_, i) => share(x1 + (i % width), y1 + Math.floor(i / width)));
  const away = distanceTo(Uint8Array.from(cover, (v) => (v > 0.5 ? 0 : 1)), width, height);
  const data = new Uint8ClampedArray(width * height * 4);
  let [sum, count] = [0, 0];
  for (let i = 0; i < cover.length; i++) {
    const [x, y] = [x1 + (i % width), y1 + Math.floor(i / width)];
    const from = (y * image.width + x) * 4;
    for (let q = 0; q < 3; q++) data[i * 4 + q] = cover[i] ? image.data[from + q] * cover[i] + 255 * (1 - cover[i]) : 255;
    data[i * 4 + 3] = 255 * Math.max(cover[i], clamp(rim + 0.5 - away[i], 0, 1));
    if (cover[i] > 0.5 && y > bottom - (bottom - top) * 0.08) {
      sum += x;
      count++;
    }
  }
  const piece: Piece = { x: x1, y: y1, width, height, data, cover, foot: [sum / count, bottom] };
  if (rim === 0) trim(piece, image);
  return piece;
}

/** 边上收进这么宽（像素，按画宽 1000 算） */
const TUCK = 1.6;

/**
 * 不留白边的剪法：最外面那一两个点掺着背后的景，换个地方站就成了一圈脏边。
 * 所以边往里收一点，剩下的边上的点改用里面的颜色。画的边沿不收：那里本来就是断开的，不是角色的轮廓。
 */
function trim(piece: Piece, image: Pixels): void {
  const { width, height, data, cover, x: x1, y: y1 } = piece;
  const wide = Math.max(1, (TUCK * image.width) / 1000);
  const onPage = (i: number) => {
    const [x, y] = [x1 + (i % width), y1 + Math.floor(i / width)];
    return x >= 0 && y >= 0 && x < image.width && y < image.height;
  };
  const depth = distanceTo(Uint8Array.from(cover, (v, i) => (v > 0.5 || !onPage(i) ? 1 : 0)), width, height);
  const deep = Math.ceil(wide * 2.5);
  for (let i = 0; i < cover.length; i++) {
    if (!cover[i] || !onPage(i)) {
      data[i * 4 + 3] = 0;
      continue;
    }
    const [u, v] = [i % width, Math.floor(i / width)];
    if (depth[i] < deep) {
      let [r, g, b, n] = [0, 0, 0, 0]; // 附近更靠里的点说了算，越靠里、越近越算数
      for (let q = Math.max(0, v - deep); q <= Math.min(height - 1, v + deep); q++) {
        for (let p = Math.max(0, u - deep); p <= Math.min(width - 1, u + deep); p++) {
          const j = q * width + p;
          if (depth[j] <= depth[i] || !onPage(j)) continue;
          const k = Math.min(depth[j], deep) ** 3 / (1 + (p - u) ** 2 + (q - v) ** 2);
          const from = ((y1 + q) * image.width + x1 + p) * 4;
          r += image.data[from] * k;
          g += image.data[from + 1] * k;
          b += image.data[from + 2] * k;
          n += k;
        }
      }
      const from = ((y1 + v) * image.width + x1 + u) * 4;
      const own = n ? clamp((depth[i] - wide) / (deep - wide), 0, 1) : 1;
      [r, g, b].forEach((c, q) => (data[i * 4 + q] = image.data[from + q] * own + (n ? (c / n) * (1 - own) : 0)));
    }
    data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, (depth[i] - wide * 0.5) / wide));
  }
}

/** 这几片剪走以后，图上哪些地方空了 */
export function holesOf(pieces: Iterable<Piece>, width: number, height: number): Uint8Array {
  const holes = new Uint8Array(width * height);
  for (const piece of pieces) {
    for (let i = 0; i < piece.cover.length; i++) if (piece.cover[i] > 0.5) holes[(piece.y + Math.floor(i / piece.width)) * width + piece.x + (i % piece.width)] = 1;
  }
  return holes;
}

/* ───────────── 补洞 ───────────── */

interface Level {
  w: number;
  h: number;
  color: Float32Array;
  hole: Uint8Array;
  /** 不许拿来抄的格子 */
  shy: Uint8Array;
}

/** 缩小一半：只平均洞外面的点；四个点里有一个在洞里，就还算洞 */
function halve(big: Level): Level {
  const w = big.w >> 1;
  const h = big.h >> 1;
  const color = new Float32Array(w * h * 3);
  const hole = new Uint8Array(w * h);
  const shy = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * w + x;
      let n = 0;
      for (let k = 0; k < 4; k++) {
        const i = (y * 2 + (k >> 1)) * big.w + x * 2 + (k & 1);
        if (big.shy[i]) shy[o] = 1;
        if (big.hole[i]) continue;
        n++;
        for (let q = 0; q < 3; q++) color[o * 3 + q] += big.color[i * 3 + q];
      }
      if (n) for (let q = 0; q < 3; q++) color[o * 3 + q] /= n;
      hole[o] = n < 4 ? 1 : 0;
    }
  }
  return { w, h, color, hole, shy };
}

const RAYS = Array.from({ length: 16 }, (_, k) => [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)] as const);

/** 最小的那张先铺底色：往四面八方看，最先看到的颜色里挑最合群的一种，不混色。左右看到的更算数：地接着地，天接着天 */
function drape({ w, h, color, hole, shy }: Level): void {
  const found: [number, number[]][] = [];
  const look = (i: number, skip: Uint8Array | null) => {
    const seen: number[][] = [];
    for (const [dx, dy] of RAYS) {
      for (let r = 1; ; r++) {
        const x = Math.round((i % w) + dx * r);
        const y = Math.round(Math.floor(i / w) + dy * r);
        if (x < 0 || y < 0 || x >= w || y >= h) break;
        const j = y * w + x;
        if (hole[j] || skip?.[j]) continue;
        seen.push([color[j * 3], color[j * 3 + 1], color[j * 3 + 2], (dx * dx * 7 + 1) / (r + 1) ** 1.3]);
        break;
      }
    }
    return seen;
  };
  for (let i = 0; i < hole.length; i++) {
    if (!hole[i]) continue;
    let seen = look(i, shy);
    if (seen.length === 0) seen = look(i, null);
    let low = Infinity;
    let best = [0, 0, 0];
    for (const a of seen) {
      const d = seen.reduce((sum, b) => sum + b[3] * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), 0);
      if (d < low) {
        low = d;
        best = a;
      }
    }
    found.push([i, best]);
  }
  for (const [i, c] of found) for (let q = 0; q < 3; q++) color[i * 3 + q] = c[q];
}

/**
 * 从很小的图补起，一层层放大。每一层，洞里每个小方块都去画里别处找最像的一块，再一起投票决定颜色（PatchMatch）。
 * 离得近、一样高的地方更受欢迎：地上的洞用旁边的地来补，不会补出一块天。
 *
 * shy：非 0 的地方不许拿来抄（旁边还站着别的角色，抄进洞里就成了双胞胎）；它自己原样不动。
 * 都不许抄的话，就当没说。side：缩小到这么大来算，越小越快、越粗。
 */
export function* fillHole(image: Pixels, hole: Uint8Array, shy?: Uint8Array, side = 420): Generator<void, Uint8ClampedArray<ArrayBuffer>> {
  const { width: W, height: H } = image;
  const scale = Math.min(1, side / Math.max(W, H));
  const base: Level = { w: Math.round(W * scale), h: Math.round(H * scale), color: new Float32Array(0), hole: new Uint8Array(0), shy: new Uint8Array(0) };
  base.color = new Float32Array(base.w * base.h * 3);
  base.hole = new Uint8Array(base.w * base.h);
  base.shy = new Uint8Array(base.w * base.h);
  for (let y = 0; y < base.h; y++) {
    const top = Math.floor(y / scale);
    const bottom = Math.min(H, Math.max(top + 1, Math.floor((y + 1) / scale)));
    for (let x = 0; x < base.w; x++) {
      const left = Math.floor(x / scale);
      const right = Math.min(W, Math.max(left + 1, Math.floor((x + 1) / scale)));
      const o = y * base.w + x;
      const n = (bottom - top) * (right - left);
      let [r, g, b] = [0, 0, 0];
      for (let v = top; v < bottom; v++) {
        for (let i = v * W + left; i < v * W + right; i++) {
          if (hole[i]) base.hole[o] = 1;
          else if (shy?.[i]) base.shy[o] = 1;
          r += image.data[i * 4];
          g += image.data[i * 4 + 1];
          b += image.data[i * 4 + 2];
        }
      }
      base.color[o * 3] = r / n;
      base.color[o * 3 + 1] = g / n;
      base.color[o * 3 + 2] = b / n;
    }
  }
  const levels = [base];
  while (Math.min(levels[0].w, levels[0].h) > 90) levels.unshift(halve(levels[0]));
  yield;

  let seed = 7;
  const dice = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; // 固定的骰子：同一张画每次补得一样
  let below: { level: Level; source: Int32Array | null } | null = null;

  for (const [depth, level] of levels.entries()) {
    const { w, h, color, hole: gap } = level;
    const R = depth ? 3 : 2;
    /** 小方块碰到了 mask 里的格子 */
    const touches = (mask: Uint8Array, x: number, y: number) => {
      for (let v = Math.max(0, y - R); v <= Math.min(h - 1, y + R); v++) for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u++) if (mask[v * w + u]) return true;
      return false;
    };
    /** 以它为中心的整个小方块都在洞外面：可以拿来抄 */
    const good = new Uint8Array(w * h);
    /** 小方块碰到了洞：要给它找样子 */
    const need: number[] = [];
    let spots: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (touches(gap, x, y)) need.push(i);
        else if (x >= R && y >= R && x < w - R && y < h - R) spots.push(i);
      }
    }
    if (shy) {
      const open = spots.filter((i) => !touches(level.shy, i % w, Math.floor(i / w)));
      if (open.length > 0) spots = open;
    }
    for (const i of spots) good[i] = 1;
    const under = below;
    const parent = (i: number, l: Level) => Math.min(l.h - 1, Math.floor(i / w) >> 1) * l.w + Math.min(l.w - 1, (i % w) >> 1);
    if (!under) drape(level);
    else for (let i = 0; i < gap.length; i++) if (gap[i]) for (let q = 0; q < 3; q++) color[i * 3 + q] = under.level.color[parent(i, under.level) * 3 + q];
    if (!spots.length) {
      below = { level, source: null };
      continue;
    }

    const source = new Int32Array(w * h).fill(-1);
    const cost = new Float64Array(w * h);
    for (const p of need) {
      const old = under?.source ? under.source[parent(p, under.level)] : -1;
      if (under && old >= 0) {
        const q = Math.min(h - 1, Math.floor(old / under.level.w) * 2 + (Math.floor(p / w) & 1)) * w + Math.min(w - 1, (old % under.level.w) * 2 + ((p % w) & 1));
        if (good[q]) source[p] = q;
      }
      if (source[p] < 0) source[p] = spots[Math.floor(dice() * spots.length)];
    }
    /** 两个小方块差多少；比 stop 还多就不用算完 */
    const compare = (p: number, q: number, stop: number) => {
      const px = p % w;
      const py = (p - px) / w;
      const qx = q % w;
      const dy = ((q - qx) / w - py) / h;
      const dx = (qx - px) / w;
      let d = 3e6 * dy * dy + 3e5 * dx * dx;
      const left = px < R ? -px : -R;
      const right = px + R >= w ? w - 1 - px : R;
      const last = py + R >= h ? h - 1 - py : R;
      for (let v = py < R ? -py : -R; v <= last && d < stop; v++) {
        let a = (p + v * w + left) * 3;
        let b = (q + v * w + left) * 3;
        for (let u = left; u <= right; u++, a += 3, b += 3) {
          const r = color[a] - color[b];
          const g = color[a + 1] - color[b + 1];
          const l = color[a + 2] - color[b + 2];
          d += r * r + g * g + l * l;
        }
      }
      return d;
    };
    const rounds = depth ? ([3, 6, 10][levels.length - 1 - depth] ?? 14) : 14; // 小图上多试几遍，越大的图越贵，也越不用试
    for (let round = 0; round < rounds; round++) {
      for (const p of need) cost[p] = compare(p, source[p], Infinity);
      for (let pass = 0; pass < 2; pass++) {
        const back = (round + pass) & 1;
        const step = back ? 1 : -1;
        for (let n = 0; n < need.length; n++) {
          const p = need[back ? need.length - 1 - n : n];
          const x = p % w;
          const y = Math.floor(p / w);
          const consider = (q: number) => {
            if (q < 0 || q >= good.length || !good[q] || q === source[p]) return;
            const d = compare(p, q, cost[p]);
            if (d < cost[p]) {
              cost[p] = d;
              source[p] = q;
            }
          };
          // 邻居抄的那块，旁边一格多半也合适；再在附近随便试几个，越试越近
          if (x + step >= 0 && x + step < w && source[p + step] >= 0) consider(source[p + step] - step);
          if (y + step >= 0 && y + step < h && source[p + step * w] >= 0) consider(source[p + step * w] - step * w);
          for (let r = Math.max(w, h) / 2; r > 1; r /= 2) {
            const a = Math.round((source[p] % w) + (dice() * 2 - 1) * r);
            const b = Math.round(Math.floor(source[p] / w) + (dice() * 2 - 1) * r);
            if (a >= 0 && b >= 0 && a < w && b < h) consider(b * w + a);
          }
          if (n % 1500 === 1499) yield;
        }
      }
      const votes = new Float64Array(w * h * 4);
      const usual = Float64Array.from(need, (p) => cost[p]).sort()[Math.floor(need.length * 0.75)] + 1;
      for (const p of need) {
        const px = p % w;
        const py = (p - px) / w;
        const k = Math.exp(-cost[p] / (0.7 * usual)) + 1e-6; // 越像的说话越算数
        for (let v = Math.max(-R, -py); v <= R && py + v < h; v++) {
          for (let u = Math.max(-R, -px); u <= R && px + u < w; u++) {
            const a = p + v * w + u;
            if (!gap[a]) continue;
            const b = (source[p] + v * w + u) * 3;
            votes[a * 4] += color[b] * k;
            votes[a * 4 + 1] += color[b + 1] * k;
            votes[a * 4 + 2] += color[b + 2] * k;
            votes[a * 4 + 3] += k;
          }
        }
      }
      for (let i = 0; i < gap.length; i++) if (gap[i] && votes[i * 4 + 3]) for (let q = 0; q < 3; q++) color[i * 3 + q] = votes[i * 4 + q] / votes[i * 4 + 3];
      yield;
    }
    below = { level, source };
  }

  // 小图只管「抄哪里」，颜色到原图上去取，笔触不会糊
  const out = Uint8ClampedArray.from(image.data);
  const { level, source } = below as NonNullable<typeof below>;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!hole[i]) continue;
      const cx = Math.min(level.w - 1, Math.floor(x * scale));
      const cy = Math.min(level.h - 1, Math.floor(y * scale));
      let [r, g, b, n] = [0, 0, 0, 0];
      for (let k = 0; k < 5; k++) { // 自己这一格算两份，上下左右各一份
        const px = cx + (k === 1 ? -1 : k === 2 ? 1 : 0);
        const py = cy + (k === 3 ? -1 : k === 4 ? 1 : 0);
        const q = px < 0 || py < 0 || px >= level.w || py >= level.h || !source ? -1 : source[py * level.w + px];
        if (q < 0) continue;
        const u = q % level.w;
        const X = Math.round(x + (u - px) / scale);
        const Y = Math.round(y + ((q - u) / level.w - py) / scale);
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const from = Y * W + X;
        if (hole[from] || (shy?.[from] && !level.shy[q])) continue;
        const share = k ? 1 : 2;
        r += image.data[from * 4] * share;
        g += image.data[from * 4 + 1] * share;
        b += image.data[from * 4 + 2] * share;
        n += share;
      }
      const flat = (cy * level.w + cx) * 3;
      out[i * 4] = n ? r / n : level.color[flat];
      out[i * 4 + 1] = n ? g / n : level.color[flat + 1];
      out[i * 4 + 2] = n ? b / n : level.color[flat + 2];
      out[i * 4 + 3] = 255;
    }
    if (y % 80 === 79) yield;
  }
  return out;
}
