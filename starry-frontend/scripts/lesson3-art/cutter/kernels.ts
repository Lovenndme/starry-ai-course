/* 自动剪刀最费时间的几步，用 AssemblyScript 写，编译成 3 KB 的 WebAssembly，由 make.sh 装进素材包。
 *
 * 数据都按「行、列、通道」排，一格一个 f32。权重每 8 个输出通道一捆：先是这 8 个的偏置，
 * 再一个点一个点、一个输入通道一个输入通道地排，每次 8 个数。捆扎在 src/lib/animation/nets.ts 里做。
 * 算哪几行由 y0、y1 说了算：一步可以分几次算完，中间能停。 */

const TABLE: usize = memory.data(4 * 4 * 49, 16); // 核最大 7×7，一次算 4 个像素：每个点该从哪里取数
const TAIL: usize = memory.data(32, 16);

/** 从哪里起可以放自己的数据 */
export function base(): usize { return __heap_base; }

/** 第 y 行第 x 列在哪里；画外面都当 0 */
@inline function at(src: usize, y: i32, x: i32, h: i32, w: i32, pix: usize, zero: usize): usize {
  return y >= 0 && y < h && x >= 0 && x < w ? src + (<usize>(y * w + x)) * pix : zero;
}

/** 写下 8 个通道；最后不满 8 个的，只写有的那几个 */
@inline function put(dst: usize, a: v128, b: v128, room: i32): void {
  if (room >= 8) { v128.store(dst, a); v128.store(dst, b, 16); return; }
  v128.store(TAIL, a); v128.store(TAIL, b, 16);
  memory.copy(dst, TAIL, <usize>room << 2);
}

/** 卷积：4 个像素、8 个输出通道一起算 */
export function conv(src: usize, inH: i32, inW: i32, inC: i32, dst: usize, outW: i32, outC: i32, w: usize, kh: i32, kw: i32, stride: i32, dil: i32, padT: i32, padL: i32, lo: f32, hi: f32, zero: usize, y0: i32, y1: i32): void {
  const taps = kh * kw, pix = <usize>inC << 2, out = <usize>outC << 2;
  const block = (<usize>(taps * inC) * 8 + 8) << 2;
  const vlo = f32x4.splat(lo), vhi = f32x4.splat(hi);
  for (let y = y0; y < y1; y++) {
    let x = 0, d = dst + <usize>(y * outW) * out;
    for (; x + 4 <= outW; x += 4, d += out * 4) {
      let q = TABLE;
      for (let v = 0; v < kh; v++) for (let u = 0; u < kw; u++) for (let k = 0; k < 4; k++, q += 4) store<u32>(q, <u32>at(src, y * stride - padT + v * dil, (x + k) * stride - padL + u * dil, inH, inW, pix, zero));
      let p = w;
      for (let c = 0; c < outC; c += 8, p += block) {
        let a0 = v128.load(p), a1 = v128.load(p, 16), b0 = a0, b1 = a1, c0 = a0, c1 = a1, d0 = a0, d1 = a1, r = p + 32;
        for (let t = 0; t < taps; t++) {
          const e = TABLE + (<usize>t << 4), p0 = <usize>load<u32>(e), p1 = <usize>load<u32>(e, 4), p2 = <usize>load<u32>(e, 8), p3 = <usize>load<u32>(e, 12);
          for (let i: usize = 0; i < pix; i += 4, r += 32) {
            const w0 = v128.load(r), w1 = v128.load(r, 16);
            const s0 = v128.load32_splat(p0 + i), s1 = v128.load32_splat(p1 + i), s2 = v128.load32_splat(p2 + i), s3 = v128.load32_splat(p3 + i);
            a0 = f32x4.add(a0, f32x4.mul(w0, s0)); a1 = f32x4.add(a1, f32x4.mul(w1, s0));
            b0 = f32x4.add(b0, f32x4.mul(w0, s1)); b1 = f32x4.add(b1, f32x4.mul(w1, s1));
            c0 = f32x4.add(c0, f32x4.mul(w0, s2)); c1 = f32x4.add(c1, f32x4.mul(w1, s2));
            d0 = f32x4.add(d0, f32x4.mul(w0, s3)); d1 = f32x4.add(d1, f32x4.mul(w1, s3));
          }
        }
        const z = d + (<usize>c << 2), room = outC - c;
        put(z, f32x4.min(f32x4.max(a0, vlo), vhi), f32x4.min(f32x4.max(a1, vlo), vhi), room);
        put(z + out, f32x4.min(f32x4.max(b0, vlo), vhi), f32x4.min(f32x4.max(b1, vlo), vhi), room);
        put(z + out * 2, f32x4.min(f32x4.max(c0, vlo), vhi), f32x4.min(f32x4.max(c1, vlo), vhi), room);
        put(z + out * 3, f32x4.min(f32x4.max(d0, vlo), vhi), f32x4.min(f32x4.max(d1, vlo), vhi), room);
      }
    }
    for (; x < outW; x++, d += out) { // 一行里剩下的几个像素
      let q = TABLE;
      for (let v = 0; v < kh; v++) for (let u = 0; u < kw; u++, q += 4) store<u32>(q, <u32>at(src, y * stride - padT + v * dil, x * stride - padL + u * dil, inH, inW, pix, zero));
      let p = w;
      for (let c = 0; c < outC; c += 8, p += block) {
        let a0 = v128.load(p), a1 = v128.load(p, 16), r = p + 32;
        for (let t = 0; t < taps; t++) {
          const p0 = <usize>load<u32>(TABLE + (<usize>t << 2));
          for (let i: usize = 0; i < pix; i += 4, r += 32) {
            const s0 = v128.load32_splat(p0 + i);
            a0 = f32x4.add(a0, f32x4.mul(v128.load(r), s0)); a1 = f32x4.add(a1, f32x4.mul(v128.load(r, 16), s0));
          }
        }
        put(d + (<usize>c << 2), f32x4.min(f32x4.max(a0, vlo), vhi), f32x4.min(f32x4.max(a1, vlo), vhi), outC - c);
      }
    }
  }
}

/** 每个通道各算各的卷积。通道数一定是 8 的倍数，pack.py 会检查 */
export function depth(src: usize, inH: i32, inW: i32, n: i32, dst: usize, outW: i32, w: usize, kh: i32, kw: i32, stride: i32, dil: i32, padT: i32, padL: i32, lo: f32, hi: f32, zero: usize, y0: i32, y1: i32): void {
  const taps = kh * kw, pix = <usize>n << 2, vlo = f32x4.splat(lo), vhi = f32x4.splat(hi);
  for (let y = y0; y < y1; y++) {
    let d = dst + <usize>(y * outW) * pix;
    for (let x = 0; x < outW; x++, d += pix) {
      let q = TABLE;
      for (let v = 0; v < kh; v++) for (let u = 0; u < kw; u++, q += 4) store<u32>(q, <u32>at(src, y * stride - padT + v * dil, x * stride - padL + u * dil, inH, inW, pix, zero));
      let r = w;
      for (let c: usize = 0; c < pix; c += 32) {
        let a = v128.load(r), b = v128.load(r, 16); r += 32;
        for (let t = 0; t < taps; t++, r += 32) {
          const p = <usize>load<u32>(TABLE + (<usize>t << 2)) + c;
          a = f32x4.add(a, f32x4.mul(v128.load(r), v128.load(p))); b = f32x4.add(b, f32x4.mul(v128.load(r, 16), v128.load(p, 16)));
        }
        v128.store(d + c, f32x4.min(f32x4.max(a, vlo), vhi)); v128.store(d + c, f32x4.min(f32x4.max(b, vlo), vhi), 16);
      }
    }
  }
}

/** 放大：双线性，按格子的中心对齐 */
export function resize(src: usize, inH: i32, inW: i32, n: i32, dst: usize, outH: i32, outW: i32, y0: i32, y1: i32): void {
  const pix = <usize>n << 2, ky = <f32>inH / <f32>outH, kx = <f32>inW / <f32>outW;
  let d = dst + <usize>(y0 * outW) * pix;
  for (let y = y0; y < y1; y++) {
    const fy = max<f32>(0, min<f32>((<f32>y + 0.5) * ky - 0.5, <f32>(inH - 1))), ya = <i32>fy, yb = min(ya + 1, inH - 1), v = fy - <f32>ya;
    const ra = src + <usize>(ya * inW) * pix, rb = src + <usize>(yb * inW) * pix;
    for (let x = 0; x < outW; x++, d += pix) {
      const fx = max<f32>(0, min<f32>((<f32>x + 0.5) * kx - 0.5, <f32>(inW - 1))), xa = <i32>fx, xb = min(xa + 1, inW - 1), u = fx - <f32>xa;
      const a = ra + <usize>xa * pix, b = ra + <usize>xb * pix, c = rb + <usize>xa * pix, e = rb + <usize>xb * pix;
      const nu: f32 = <f32>1 - u, nv: f32 = <f32>1 - v, ka: f32 = nu * nv, kb: f32 = u * nv, kc: f32 = nu * v, ke: f32 = u * v;
      const va = f32x4.splat(ka), vb = f32x4.splat(kb), vc = f32x4.splat(kc), ve = f32x4.splat(ke);
      let i: usize = 0;
      for (; i + 16 <= pix; i += 16) v128.store(d + i, f32x4.add(f32x4.add(f32x4.mul(v128.load(a + i), va), f32x4.mul(v128.load(b + i), vb)), f32x4.add(f32x4.mul(v128.load(c + i), vc), f32x4.mul(v128.load(e + i), ve))));
      for (; i < pix; i += 4) store<f32>(d + i, load<f32>(a + i) * ka + load<f32>(b + i) * kb + load<f32>(c + i) * kc + load<f32>(e + i) * ke);
    }
  }
}

/** 缩小一半：2×2 里取最大的，单出来的边也算一格 */
export function pool(src: usize, inH: i32, inW: i32, n: i32, dst: usize, y0: i32, y1: i32): void {
  const pix = <usize>n << 2, outW = (inW + 1) >> 1;
  let d = dst + <usize>(y0 * outW) * pix;
  for (let y = y0; y < y1; y++) for (let x = 0; x < outW; x++, d += pix) {
    const ya = y * 2, yb = min(ya + 1, inH - 1), xa = x * 2, xb = min(xa + 1, inW - 1);
    const a = src + <usize>(ya * inW + xa) * pix, b = src + <usize>(ya * inW + xb) * pix, c = src + <usize>(yb * inW + xa) * pix, e = src + <usize>(yb * inW + xb) * pix;
    let i: usize = 0;
    for (; i + 16 <= pix; i += 16) v128.store(d + i, f32x4.max(f32x4.max(v128.load(a + i), v128.load(b + i)), f32x4.max(v128.load(c + i), v128.load(e + i))));
    for (; i < pix; i += 4) store<f32>(d + i, max<f32>(max<f32>(load<f32>(a + i), load<f32>(b + i)), max<f32>(load<f32>(c + i), load<f32>(e + i))));
  }
}

/** 两份一样大的数据，逐个相加 */
export function add(a: usize, b: usize, dst: usize, count: i32): void {
  const end = <usize>count << 2;
  let i: usize = 0;
  for (; i + 16 <= end; i += 16) v128.store(dst + i, f32x4.add(v128.load(a + i), v128.load(b + i)));
  for (; i < end; i += 4) store<f32>(dst + i, load<f32>(a + i) + load<f32>(b + i));
}

/** 把几份数据的通道拼到一起，一次放一份：每格写 n 个，再跳到下一格（一格共 total 个） */
export function weave(src: usize, n: i32, dst: usize, total: i32, cells: i32): void {
  const pix = <usize>n << 2, step = <usize>total << 2;
  for (let k = 0; k < cells; k++, src += pix, dst += step) {
    let i: usize = 0;
    for (; i + 16 <= pix; i += 16) v128.store(dst + i, v128.load(src + i));
    for (; i < pix; i += 4) store<f32>(dst + i, load<f32>(src + i));
  }
}
