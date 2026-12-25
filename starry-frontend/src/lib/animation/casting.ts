/**
 * 认人：剪下来的几片，谁是谁。
 *
 * 靠三样东西：书里写的长相和穿着有哪些颜色；同一个人在别的页里长什么样；主角多半站在最显眼的地方。
 * 对不上的不硬认，留在画上，学生自己来剪。纯计算，不碰页面。
 */
import { alike } from './spotter.ts';

/* ───────────── 颜色分成 13 种，和书里的说法对得上 ───────────── */

export const TINTS = ['black', 'gray', 'white', 'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'brown', 'skin'] as const;
type Tint = (typeof TINTS)[number];

export function tintOf(r: number, g: number, b: number): number {
  const top = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  const v = top / 255;
  const s = top ? (top - low) / top : 0;
  const name = ((): Tint => {
    if (v < 0.3) return 'black';
    if (s < 0.13) return v > 0.78 ? 'white' : 'gray';
    const d = top - low;
    const h = (top === r ? ((g - b) / d + 6) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
    if (s < 0.24 && v > 0.8 && h > 15 && h < 70) return 'white'; // 米白、奶油白
    if (h < 12 || h >= 348) return v < 0.5 ? 'brown' : v > 0.8 && s < 0.5 ? 'pink' : 'red';
    if (h < 37) return s < 0.48 && v > 0.55 ? 'skin' : v < 0.7 ? 'brown' : 'orange';
    if (h < 57) return v < 0.5 ? 'brown' : s < 0.35 ? 'skin' : 'yellow';
    if (h < 165) return 'green';
    if (h < 198) return 'cyan';
    if (h < 250) return 'blue';
    if (h < 300) return 'purple';
    return v < 0.5 ? 'purple' : 'pink';
  })();
  return TINTS.indexOf(name);
}

export function tintOfHex(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return tintOf(n >> 16, (n >> 8) & 255, n & 255);
}

/** 画出来的颜色和书里写的常常差一点：橙色的狐狸画得偏棕，绿色的龙画得偏黄 */
const KIN: Record<string, number> = {
  'white-gray': 0.5, 'gray-black': 0.4, 'orange-brown': 0.5, 'orange-yellow': 0.4, 'yellow-brown': 0.12, 'yellow-green': 0.25, 'red-pink': 0.5, 'red-orange': 0.2, 'red-brown': 0.15,
  'pink-purple': 0.4, 'cyan-green': 0.5, 'cyan-blue': 0.55, 'blue-purple': 0.4, 'skin-orange': 0.3, 'skin-pink': 0.4, 'skin-white': 0.55, 'skin-brown': 0.12, 'black-brown': 0.35, 'black-blue': 0.2,
};
const NEAR = TINTS.map((a) => Float32Array.from(TINTS, (b) => (a === b ? 1 : (KIN[`${a}-${b}`] ?? KIN[`${b}-${a}`] ?? 0))));

/** 长相里的一种颜色：是哪种、有多要紧、至少该占身上几成 */
export interface Wish {
  tint: number;
  weight: number;
  need: number;
}

/** 纸偶引擎读懂的长相：主色、头发、身上的东西 */
export interface Looks {
  kind: string;
  hue: string;
  hair?: string | null;
  items: { id: string; hue: string | null }[];
}

/** 名字里就带着的第二种颜色 */
const MARKS: Record<string, [Tint, number]> = { tiger: ['black', 0.1], bee: ['black', 0.14], panda: ['black', 0.18], cow: ['black', 0.1], penguin: ['white', 0.2] };

export function wishesOf({ kind, hue, hair, items }: Looks): Wish[] {
  const human = kind === 'boy' || kind === 'girl';
  const list: Wish[] = [human ? { tint: TINTS.indexOf('skin'), weight: 0.4, need: 0.08 } : { tint: tintOfHex(hue), weight: 1, need: 0.3 }];
  const mark = MARKS[kind];
  if (mark) list.push({ tint: TINTS.indexOf(mark[0]), weight: 0.5, need: mark[1] });
  if (hair) list.push({ tint: tintOfHex(hair), weight: 0.5, need: 0.08 });
  for (const item of items) if (item.hue) list.push({ tint: tintOfHex(item.hue), weight: 0.6, need: /coat|dress|shirt|overall|cape/.test(item.id) ? 0.16 : 0.05 });
  return list;
}

/** 这一片的颜色和写的长相有多合（0～1）：写到的颜色身上都有，身上的颜色也大多写到了 */
export function fits(tints: ArrayLike<number>, wishes: readonly Wish[]): number {
  let [sum, all, told] = [0, 0, 0];
  for (const { tint, weight, need } of wishes) {
    let share = 0;
    for (let i = 0; i < TINTS.length; i++) share += NEAR[tint][i] * tints[i];
    sum += weight * Math.min(1, share / need);
    all += weight;
  }
  if (!all) return 0.5;
  for (let i = 0; i < TINTS.length; i++) told += tints[i] * Math.max(...wishes.map(({ tint }) => NEAR[tint][i]));
  return (0.65 * sum) / all + 0.35 * Math.min(1, told / 0.6);
}

/** 画上每一格有多像他身上的颜色 */
export function tintLike(tints: ArrayLike<number>, wishes: readonly Wish[]): Float32Array {
  const like = TINTS.map((_, i) => Math.max(0, ...wishes.map(({ tint, weight }) => NEAR[tint][i] * Math.min(1, 0.4 + weight * 0.6))));
  return Float32Array.from(tints, (t) => like[t]);
}

/* ───────────── 对号入座 ───────────── */

export interface Person {
  id: string;
  wishes: readonly Wish[];
}

/** 剪下来的一片，认人要用到的几样 */
export interface Sample {
  tints: Float32Array;
  hues: Float32Array;
  area: number;
  salience: number;
  sure: number;
}

export interface Leaf {
  /** 这一页的文字里提到的人 */
  cast: readonly string[];
  figures: readonly Sample[];
}

/** 分数过这条线才认 */
const ENOUGH = 0.86;
/** 文字里提到的人加一点，没提到的扣一点。故事常常用「我」来讲，主角没写名字也多半在画里，只少扣一点 */
const TOLD = { yes: 0.1, lead: -0.1, no: -0.35 };
/** 没有别的页可以比的时候，当作有这么像 */
export const HALF_ALIKE = 0.42;

/** 和同一个人在别的页里的样子，平均有多像 */
export function likeKin(hues: Float32Array, kin: readonly Float32Array[]): number {
  return kin.length > 0 ? kin.reduce((sum, item) => sum + alike(item, hues), 0) / kin.length : HALF_ALIKE;
}

/** 一整片只有一种颜色：多半是云、桌子、墙，不是角色 */
const plainness = (tints: Float32Array) => Math.max(0, Math.max(...tints) - 0.65) * 1.1;

/** people 里第一个是主角。返回每一页里每一片是谁；认不出的是 null */
export function castFigures(leaves: readonly Leaf[], people: readonly Person[]): (string | null)[][] {
  const lead = people[0]?.id;
  let named: (string | null)[][] = leaves.map(({ figures }) => figures.map(() => null));
  for (let round = 0; round < 4; round++) {
    const before = named;
    named = leaves.map(({ cast, figures }, at) => {
      const big = figures.map(({ area, salience }) => Math.sqrt(area) * (0.3 + salience));
      const most = Math.max(...big, 1e-6);
      const plain = figures.map(({ tints }) => plainness(tints));
      const score = figures.map((figure, k) =>
        people.map(({ id, wishes }) => {
          const told = cast.includes(id) ? TOLD.yes : id === lead ? TOLD.lead : TOLD.no;
          const first = fits(figure.tints, wishes) + (id === lead ? (0.12 * big[k]) / most : 0) - plain[k] - ENOUGH;
          if (round === 0) return first + told * 0.3; // 头一遍主要看长相，免得文字没提到的人被认成提到的人
          // 和别的页里已经认出来的同一个人比一比
          const kin = leaves.flatMap((leaf, other) => (other === at ? [] : leaf.figures.filter((_, j) => before[other][j] === id)));
          return first + told + 1.8 * (likeKin(figure.hues, kin.map(({ hues }) => hues)) - HALF_ALIKE);
        }),
      );
      let best = -1;
      let answer: (string | null)[] = figures.map(() => null);
      const seat = (k: number, sum: number, taken: readonly number[], names: (string | null)[]) => {
        if (k === figures.length) {
          if (sum > best) {
            best = sum;
            answer = names;
          }
          return;
        }
        seat(k + 1, sum, taken, [...names, null]);
        people.forEach(({ id }, j) => {
          if (score[k][j] > 0 && !taken.includes(j)) seat(k + 1, sum + score[k][j], [...taken, j], [...names, id]);
        });
      };
      seat(0, 0, [], []);
      return answer;
    });
    if (JSON.stringify(before) === JSON.stringify(named)) break;
  }
  return named;
}

/**
 * 排除法：文字里写了他，别人都认完了还没找到他，这一页又剩下显眼的一片——灯光把颜色染变了的角色多半就是这样漏掉的。
 * 返回最像他的是第几片；都不像就是 -1。
 */
export function leftover(figures: readonly Sample[], names: readonly (string | null)[], { wishes }: Person, kin: readonly Float32Array[]): number {
  let best = -1;
  let top = 0.45;
  figures.forEach(({ tints, hues, area, salience, sure }, k) => {
    if (names[k] || area < 0.03 || salience < 0.5 || sure < 0.8) return;
    const score = fits(tints, wishes) + 1.8 * (likeKin(hues, kin) - HALF_ALIKE) - plainness(tints);
    if (score > top) {
      top = score;
      best = k;
    }
  });
  return best;
}
