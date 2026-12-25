/**
 * 剪漏的翅膀、尾巴、耳朵，认得出是不是他身上的。怎么去点、怎么补上去在 autocut，这里只管认。
 *
 * 小网常常时有时无：一个角色点了好几下，有几次带着翅膀，有几次没带，一平均就漏了。
 * 可同样冒出来的还有旁边的花、椅子、别的角色，所以要一块一块地认：看这一块自己的颜色、接缝和边线。
 * 拿补好以后的整个人去比是不行的：多一块花，整个人的颜色几乎不变。
 */
import { TOUCH_SIDE } from './nets.ts';
import { HUES, palette } from './spotter.ts';

const ON = 127;
const FINE = TOUCH_SIDE * TOUCH_SIDE;

/** 他身上该有哪些颜色，跟这一页别处的颜色比 */
export interface Tone {
  /** 眼下剪到的有多少格 */
  area: number;
  /** 眼下剪到的，各种颜色占几成；usual 是别的页里多半占几成 */
  here: Float32Array;
  usual: Float32Array;
  /** 每一种颜色，有多像是他身上的，不是这一页的景：0～1 */
  like: Float32Array;
}

/** mask：他的细蒙版；hues：TOUCH_SIDE 见方的小图上每格是哪种颜色；taken：已经有人的格子；kin：他在别的页里的颜色 */
export function toneOf(mask: Uint8Array, hues: Uint8Array, taken: Uint8Array, kin: readonly Float32Array[]): Tone {
  const here = palette(hues, (i) => mask[i] > ON);
  const back = palette(hues, (i) => !taken[i]);
  const like = here.map((v, h) => {
    const own = kin.reduce((sum, one) => sum + one[h], v) / (kin.length + 1);
    return own / (own + back[h] + 0.002);
  });
  const usual = here.map((_, h) => (kin.length > 1 ? kin.map((one) => one[h]).sort((a, b) => b - a)[Math.floor(kin.length / 4)] : 0));
  return { area: mask.reduce((n, v) => n + (v > ON ? 1 : 0), 0), here, usual, like };
}

/** 一块没人领的东西，是不是他身上的，看这几样 */
export interface Bit {
  /** 是他身子的几分之一 */
  big: number;
  /** 接得有多牢：接缝长度 ÷ 这一块的边长。0 就是没挨着 */
  seam: number;
  /** 离他多远，按他的个头算 */
  gap: number;
  /** 颜色有多像他身上的 */
  like: number;
  /** 他在别的页里有、这一页却少了的颜色，这一块补上了几成 */
  fills: number;
  /** 外面那一圈有几成看不出界线：真是一样东西，边上总有一条线 */
  loose: number;
}

/** small：TOUCH_SIDE 见方的小图；away：每一格离他多远；cells：这一块占的格子 */
export function bitOf(small: ArrayLike<number>, mask: Uint8Array, hues: Uint8Array, { area, here, usual, like }: Tone, away: Float32Array, cells: Int32Array): Bit {
  const side = TOUCH_SIDE;
  const inside = new Set(cells);
  const apart = (a: number, b: number) => Math.hypot(small[a * 4] - small[b * 4], small[a * 4 + 1] - small[b * 4 + 1], small[a * 4 + 2] - small[b * 4 + 2]);
  const share = new Float32Array(HUES);
  let [seam, gap, same, rim, loose] = [0, Infinity, 0, 0, 0];
  for (const i of cells) {
    share[hues[i]] += 1 / cells.length;
    same += like[hues[i]] / cells.length;
    gap = Math.min(gap, away[i]);
    let joined = false;
    for (const step of [1, -1, side, -side]) {
      const next = i + step;
      if (next < 0 || next >= FINE || (step * step === 1 && Math.floor(next / side) !== Math.floor(i / side)) || inside.has(next)) continue;
      if (mask[next] > ON) {
        joined = true;
        continue;
      }
      const [deep, out] = [i - step * 2, next + step * 2];
      rim++;
      if (apart(inside.has(deep) ? deep : i, out >= 0 && out < FINE && !inside.has(out) ? out : next) < 24) loose++;
    }
    if (joined) seam++;
  }
  const big = cells.length / area;
  const fills = share.reduce((sum, v, h) => sum + Math.min(v * big, Math.max(0, usual[h] * (1 + big) - here[h])), 0) / big;
  return { big, seam: seam / Math.sqrt(cells.length), gap: gap / Math.sqrt(area), like: same, fills, loose: rim ? loose / rim : 0 };
}

/** 点了几次，有一次说过「这也是他」：接得上、颜色对就算，大块的（桌子、椅子）还得有界线；没挨着的，得很近、颜色很像 */
export const wasHis = ({ big, seam, gap, like, loose }: Bit) =>
  big < (loose < 0.25 ? 0.5 : 0.12) && (seam > 0 ? (seam > 0.5 && like > 0.3) || (seam > 2.5 && like > 0.2) : gap < 0.1 && like > 0.45);

/**
 * 专门点了一下才看清的：旁边的花、椅子、别的角色也会这样冒出来，得外面有界线、颜色说得过去。
 * 越大越要像；嵌在他身子里的放宽一点，没挨着的、只碰到一点边的最严。
 */
export const mustBeHis = ({ big, seam, gap, like, fills, loose }: Bit) =>
  seam > 0.45
    ? loose < 0.18 && ((big < 0.25 && (like > 0.8 || like + fills > 0.6 + big * 1.6)) || (big < 0.4 && seam > 2.5 && like + fills > 0.65))
    : loose < 0.05 && gap < 0.025 && big < 0.1 && like + fills > 0.9;
