/**
 * 自动剪刀的两只眼睛：两个很小的网络，全在学生自己的电脑上算，不联网。
 *
 * - spot 看一眼整张画，哪里是显眼的角色（U²-Netp）；
 * - touch 按点到的地方，圈出一整个东西（MediaPipe magic_touch）。
 *
 * 图表和权重在 public/courseware/lesson3/cutter-pack.js，由 scripts/lesson3-art/cutter/ 生成。
 * 打开时先把图表排成一长串小活儿；看一张画，就是把这一串从头做到尾。费时间的活儿交给
 * WebAssembly（kernels.ts 编译出来的）。每做完一件就 yield 一次：中途可以停，也不会卡住别的事。
 */

/** 一步运算：做什么、结果的编号、输入的编号……卷积后面跟着权重的位置、通道数、核的大小、步长、间隔、输出的上限 */
type Step =
  | readonly [kind: 'conv' | 'depth', out: number, from: number, at: number, channels: number, size: number, stride: number, gap: number, top: number]
  | readonly [kind: 'pool' | 'mean' | 'sig', out: number, from: number]
  | readonly [kind: 'up', out: number, from: number, times: number]
  | readonly [kind: 'like', out: number, from: number, model: number]
  | readonly [kind: 'add' | 'mul', out: number, from: number, other: number]
  | readonly [kind: 'cat', out: number, ...from: number[]];

type ConvStep = Extract<Step, { readonly 8: number }>;

interface NetGraph {
  /** 输入的画几格见方、几个通道 */
  side: number;
  channels: number;
  /** 权重存成 8 位整数，还是 16 位小数 */
  bits: 8 | 16;
  in: number;
  out: number;
  steps: readonly Step[];
}

export interface NetPack {
  graph: Readonly<Record<'spot' | 'touch', NetGraph>>;
  /** 编译好的 kernels.ts、两个网络的权重，都是 base64 */
  kernels: string;
  weights: string;
}

export const SPOT_SIDE = 320;
export const TOUCH_SIDE = 512;

export interface Eyes {
  /** 整张画缩成 SPOT_SIDE 见方的 RGBA → 每格多显眼，0～1 */
  spot(rgba: Uint8ClampedArray): Generator<void, Float32Array>;
  /** 整张画缩成 TOUCH_SIDE 见方的 RGBA，加上点的位置（0～1，可以点好几下）→ 每格像不像点到的那一个，0～1 */
  touch(rgba: Uint8ClampedArray, taps: readonly (readonly [number, number])[]): Generator<void, Float32Array>;
}

type Kernel = (...args: number[]) => void;
type Kernels = Record<'conv' | 'depth' | 'resize' | 'pool' | 'add' | 'weave', Kernel> & { memory: WebAssembly.Memory; base(): number };

/** 一份中间结果：从内存的哪里起，几行、几列、几个通道 */
interface Sheet {
  at: number;
  h: number;
  w: number;
  c: number;
}

/** 一件小活儿最多做这么多次乘法，几毫秒就做完 */
const CHORE = 1.6e7;
/** 点一下，画成半径这么大的圆点（512 格里） */
const DOT = 4.3;

const round64 = (bytes: number) => (bytes + 63) & ~63;
const isConv = (step: Step): step is ConvStep => step[0] === 'conv' || step[0] === 'depth';
/** 算一个输出通道，要用到几个权重 */
const eachOf = (step: ConvStep, from: Sheet) => step[5] ** 2 * (step[0] === 'conv' ? from.c : 1);

/** 这一步要读哪几份结果。like 只照着另一份的大小放大，不读它的内容 */
function readsOf(step: Step): readonly number[] {
  if (step[0] === 'cat') return step.slice(2) as number[];
  return step[0] === 'add' || step[0] === 'mul' ? [step[2], step[3]] : [step[2]];
}

/** 每一步的结果有多大 */
function measure(net: NetGraph): Sheet[] {
  const sheets: Sheet[] = [];
  sheets[net.in] = { at: 0, h: net.side, w: net.side, c: net.channels };
  for (const step of net.steps) {
    const from = sheets[step[2]];
    const out = { ...from };
    if (isConv(step)) Object.assign(out, { h: Math.ceil(from.h / step[6]), w: Math.ceil(from.w / step[6]), c: step[4] });
    else if (step[0] === 'pool') Object.assign(out, { h: Math.ceil(from.h / 2), w: Math.ceil(from.w / 2) });
    else if (step[0] === 'mean') Object.assign(out, { h: 1, w: 1 });
    else if (step[0] === 'up') Object.assign(out, { h: from.h * step[3], w: from.w * step[3] });
    else if (step[0] === 'like') Object.assign(out, { h: sheets[step[3]].h, w: sheets[step[3]].w });
    else if (step[0] === 'cat') out.c = readsOf(step).reduce((sum, id) => sum + sheets[id].c, 0);
    sheets[step[1]] = out;
  }
  return sheets;
}

/** 从 start 起给每份结果排位置：后面再也用不到的，腾出来给别人。返回排到哪里为止 */
function arrange(net: NetGraph, sheets: Sheet[], start: number): number {
  const last: number[] = [];
  net.steps.forEach((step, i) => readsOf(step).forEach((id) => (last[id] = i)));
  last[net.out] = Infinity;
  const free: [at: number, room: number][] = [[start, Infinity]];
  const sizeOf = ({ h, w, c }: Sheet) => round64(h * w * c * 4);
  let end = start;
  const place = (sheet: Sheet) => {
    const size = sizeOf(sheet);
    const i = free.findIndex(([, room]) => room >= size);
    const [at, room] = free[i];
    if (room === size) free.splice(i, 1);
    else free[i] = [at + size, room - size];
    sheet.at = at;
    end = Math.max(end, at + size);
  };
  place(sheets[net.in]);
  net.steps.forEach((step, i) => {
    place(sheets[step[1]]);
    for (const id of new Set(readsOf(step))) if (last[id] === i) free.push([sheets[id].at, sizeOf(sheets[id])]);
    free.sort((a, b) => a[0] - b[0]);
    for (let k = free.length - 1; k > 0; k--) if (free[k - 1][0] + free[k - 1][1] === free[k][0]) free[k - 1][1] += free.splice(k, 1)[0][1];
  });
  return end;
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** 16 位小数还原成普通小数 */
function halfOf(v: number): number {
  const power = (v >> 10) & 31;
  const size = power > 0 ? (1 + (v & 1023) / 1024) * 2 ** (power - 15) : ((v & 1023) / 1024) * 2 ** -14;
  return v & 0x8000 ? -size : size;
}

/** 把一个卷积的权重展开，输出通道每 8 个捆成一捆，捆头是它们的偏置 */
function bundle({ buffer }: Uint8Array<ArrayBuffer>, at: number, bits: 8 | 16, channels: number, each: number): Float32Array {
  const small = bits === 8;
  const scale = small ? new Float32Array(buffer, at, channels) : null;
  const bias = new Float32Array(buffer, small ? at + channels * 4 : at, channels);
  const start = bias.byteOffset + channels * 4;
  const values = small ? new Int8Array(buffer, start, channels * each) : new Uint16Array(buffer, start, channels * each);
  const long = (1 + each) * 8;
  const out = new Float32Array(Math.ceil(channels / 8) * long);
  for (let n = 0; n < channels; n++) {
    const head = (n >> 3) * long + (n & 7);
    out[head] = bias[n];
    for (let k = 0; k < each; k++) out[head + 8 + k * 8] = scale ? values[n * each + k] * scale[n] : halfOf(values[n * each + k]);
  }
  return out;
}

/** 一个网络准备开工：每一步的结果有多大，每个卷积的权重展开成什么样 */
function unpack(net: NetGraph, raw: Uint8Array<ArrayBuffer>) {
  const sheets = measure(net);
  const bundles = net.steps.map((step) => (isConv(step) ? bundle(raw, step[3], net.bits, step[4], eachOf(step, sheets[step[2]])) : null));
  return { net, sheets, bundles };
}

/** 打开素材包。电脑太旧、算不了的，会直接报错，由外面改用手画圈剪 */
export async function openEyes({ graph, kernels, weights }: NetPack): Promise<Eyes> {
  const { instance } = await WebAssembly.instantiate(bytesOf(kernels), {});
  const K = instance.exports as unknown as Kernels;
  const raw = bytesOf(weights);

  /** 内存不够就再要一些 */
  const reach = (end: number) => {
    const short = end - K.memory.buffer.byteLength;
    if (short > 0) K.memory.grow(Math.ceil(short / 65536));
  };

  /* 内存这样分：先是一排 0 和卷积的权重，后面是中间结果。两个网络轮流算，中间结果用同一块地方；
     看整张画要的地方大得多，真的要看了再去要 */
  let shelf = round64(K.base());
  const nets = [unpack(graph.spot, raw), unpack(graph.touch, raw)];
  const widest = Math.max(...nets.flatMap(({ sheets }) => sheets.map(({ c }) => c)));
  reach(nets.flatMap(({ bundles }) => bundles).reduce((sum, item) => sum + round64(item?.byteLength ?? 0), shelf + widest * 4 + 64));
  const keep = (data: Float32Array): number => {
    const at = shelf;
    new Float32Array(K.memory.buffer, at, data.length).set(data);
    shelf = round64(at + data.byteLength);
    return at;
  };
  const zero = keep(new Float32Array(widest));
  const plans = nets.map(({ bundles, ...plan }) => ({ ...plan, places: bundles.map((item) => (item ? keep(item) : 0)) }));
  const view = ({ at, h, w, c }: Sheet) => new Float32Array(K.memory.buffer, at, h * w * c);

  const [spotNet, touchNet] = plans.map(({ net, sheets, places }) => {
    const end = arrange(net, sheets, shelf);
    const chores: (() => void)[] = [];
    /** 一步太大，就按行分成几件小活儿。cost 是一行要做多少次乘法 */
    const byRows = (height: number, cost: number, work: (from: number, to: number) => void) => {
      const rows = Math.max(1, Math.floor(CHORE / cost));
      for (let y = 0; y < height; y += rows) chores.push(() => work(y, Math.min(height, y + rows)));
    };
    net.steps.forEach((step, i) => {
      const from = sheets[step[2]];
      const out = sheets[step[1]];
      const wide = out.w * out.c;
      if (isConv(step)) {
        const [kind, , , , channels, size, stride, gap, top] = step;
        const edge = (outside: number, inside: number) => Math.max(0, (outside - 1) * stride + (size - 1) * gap + 1 - inside) >> 1;
        const shape = kind === 'conv' ? [from.at, from.h, from.w, from.c, out.at, out.w, channels] : [from.at, from.h, from.w, channels, out.at, out.w];
        const rest = [places[i], size, size, stride, gap, edge(out.h, from.h), edge(out.w, from.w), top > 0 ? 0 : -3.4e38, top > 1 ? top : 3.4e38, zero];
        byRows(out.h, wide * eachOf(step, from), (y0, y1) => K[kind](...shape, ...rest, y0, y1));
      } else if (step[0] === 'pool') byRows(out.h, wide * 4, (y0, y1) => K.pool(from.at, from.h, from.w, from.c, out.at, y0, y1));
      else if (step[0] === 'up' || step[0] === 'like') byRows(out.h, wide * 4, (y0, y1) => K.resize(from.at, from.h, from.w, from.c, out.at, out.h, out.w, y0, y1));
      else if (step[0] === 'add') byRows(out.h, wide * 2, (y0, y1) => K.add(from.at + y0 * wide * 4, sheets[step[3]].at + y0 * wide * 4, out.at + y0 * wide * 4, (y1 - y0) * wide));
      else if (step[0] === 'cat') {
        let skip = 0;
        for (const { at, w, c } of readsOf(step).map((id) => sheets[id])) {
          const to = out.at + skip * 4;
          byRows(out.h, w * c * 2, (y0, y1) => K.weave(at + y0 * w * c * 4, c, to + y0 * wide * 4, out.c, (y1 - y0) * w));
          skip += c;
        }
      } else if (step[0] === 'mean') {
        chores.push(() => {
          const [a, sum] = [view(from), view(out).fill(0)];
          for (let k = 0; k < a.length; k++) sum[k % from.c] += a[k];
          for (let k = 0; k < from.c; k++) sum[k] /= from.h * from.w;
        });
      } else if (step[0] === 'mul') {
        chores.push(() => {
          const [a, b, to] = [view(from), view(sheets[step[3]]), view(out)]; // b 每个通道一个数
          for (let k = 0; k < a.length; k++) to[k] = a[k] * b[k % from.c];
        });
      } else {
        chores.push(() => {
          const [a, to] = [view(from), view(out)];
          for (let k = 0; k < a.length; k++) to[k] = 1 / (1 + Math.exp(-a[k]));
        });
      }
    });
    return { side: net.side, end, input: sheets[net.in], chores, output: sheets[net.out] };
  });

  /** 中间结果只有一块地方：又开始看下一张，没看完的那张就作废 */
  let turn = 0;
  function* look({ side, end, input, chores, output }: typeof spotNet, rgba: Uint8ClampedArray, fill: (input: Float32Array) => void): Generator<void, Float32Array> {
    if (rgba.length !== side * side * 4) throw new Error(`画要先缩成 ${side} 见方`);
    const mine = ++turn;
    reach(end);
    fill(view(input));
    for (const chore of chores) {
      yield;
      if (turn !== mine) throw new Error('已经在看下一张画了，这一张不算了');
      chore();
    }
    return view(output).slice();
  }

  return {
    spot: (rgba) =>
      look(spotNet, rgba, (input) => {
        let brightest = 1; // 训练时，每张画都先按最亮的一点调过亮度
        for (let i = 0; i < rgba.length; i++) if (i % 4 < 3 && rgba[i] > brightest) brightest = rgba[i];
        for (let i = 0, k = 0; i < rgba.length; i += 4) {
          input[k++] = (rgba[i] / brightest - 0.485) / 0.229;
          input[k++] = (rgba[i + 1] / brightest - 0.456) / 0.224;
          input[k++] = (rgba[i + 2] / brightest - 0.406) / 0.225;
        }
      }),
    touch: (rgba, taps) =>
      look(touchNet, rgba, (input) => {
        for (let i = 0; i < rgba.length; i++) input[i] = i % 4 < 3 ? rgba[i] / 255 : 0;
        for (const tap of taps) {
          const [cx, cy] = tap.map((v) => Math.round(v * TOUCH_SIDE));
          for (let y = Math.max(0, cy - 4); y <= Math.min(TOUCH_SIDE - 1, cy + 4); y++) {
            for (let x = Math.max(0, cx - 4); x <= Math.min(TOUCH_SIDE - 1, cx + 4); x++) {
              if (Math.hypot(x - cx, y - cy) <= DOT) input[(y * TOUCH_SIDE + x) * 4 + 3] = 1;
            }
          }
        }
      }),
  };
}
