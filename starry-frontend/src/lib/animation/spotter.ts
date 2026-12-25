/**
 * 在一张插画里找出角色，各剪成一片。不碰页面，也不管那两张小网是怎么算的：
 *
 * - 先有一张「哪里最显眼」的图（salience）；
 * - 再往显眼的地方各点一下，每点一下，会得到「点中的那个东西有多大一片」；
 * - 这里负责挑点哪里、把点出来的几片归成几个角色、没剪全的再补点一下。
 *
 * findFigures 是个生成器：它交出要点的几个点，外面把点出来的那一片还给它。
 */

/** 干活用的小图边长 */
export const GRID = 256;
const CELLS = GRID * GRID;

/** 点的位置，0～1。一次可以点好几下，说的是同一个角色 */
export type Tap = readonly [number, number];

/** 找到的一个角色 */
export interface Figure {
  /** 每一组点出来的是同一片，几片叠起来边更准 */
  taps: Tap[][];
  mask: Uint8Array;
  /** 占画面的几成 */
  area: number;
  /** 边有多肯定：0～1 */
  sure: number;
  /** 这一片有多显眼 */
  salience: number;
  /** 边有多毛糙：规规矩矩的一片在 10 以内，东一块西一块的会很大 */
  rough: number;
}

export interface Sight {
  /** GRID×GRID，0～1 */
  salience: Float32Array;
  /** GRID×GRID，每格是哪一种颜色（见 hueMap） */
  hues: Uint8Array;
}

/* ───────────── 颜色 ───────────── */

/** 明暗 4 档、两个色轴各 8 档，一共 256 种 */
export const HUES = 256;

/** 把 RGB 小图换成颜色编号 */
export function hueMap(rgb: ArrayLike<number>, stride = 4): Uint8Array {
  const out = new Uint8Array(rgb.length / stride);
  for (let i = 0; i < out.length; i++) {
    const [r, g, b] = [rgb[i * stride], rgb[i * stride + 1], rgb[i * stride + 2]];
    const l = (r * 2 + g * 5 + b) / 8;
    const a = Math.min(7, Math.max(0, Math.floor((r - g) / 32 + 4)));
    const y = Math.min(7, Math.max(0, Math.floor(((r + g) / 2 - b) / 32 + 4)));
    out[i] = (l >> 6) * 64 + a * 8 + y;
  }
  return out;
}

/** 一片里各种颜色占几成 */
export function palette(hues: Uint8Array, inside: (i: number) => boolean): Float32Array {
  const share = new Float32Array(HUES);
  let n = 0;
  for (let i = 0; i < hues.length; i++) {
    if (!inside(i)) continue;
    share[hues[i]]++;
    n++;
  }
  return n ? share.map((v) => v / n) : share;
}

/** 两片颜色有多像：0～1 */
export function alike(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.min(a[i], b[i]);
  return sum;
}

/* ───────────── 量一片 ───────────── */

const ON = 127;

interface Cut {
  taps: Tap[][];
  mask: Uint8Array;
  area: number;
  sure: number;
  salience: number;
  /** 贴着画边的长度，1 是一整条边 */
  edge: number;
  rough: number;
  votes: number;
}

function weigh(mask: Uint8Array, taps: Tap[][], salience: Float32Array, votes = 1): Cut {
  let [hi, lo, area, sum, edge, rim] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < CELLS; i++) {
    const v = mask[i];
    if (v > 64) lo++;
    if (v > 192) hi++;
    if (v <= ON) continue;
    area++;
    sum += salience[i];
    const x = i % GRID;
    if (!x || x === GRID - 1 || i < GRID || i >= CELLS - GRID) edge++;
    else if (mask[i - 1] <= ON || mask[i + 1] <= ON || mask[i - GRID] <= ON || mask[i + GRID] <= ON) rim++;
  }
  return { taps, mask, area: area / CELLS, sure: hi / Math.max(1, lo), salience: sum / Math.max(1, area), edge: edge / GRID, rough: rim / Math.sqrt(Math.max(1, area)), votes };
}

/** a 有几成在 b 里 */
function within(a: Uint8Array, b: Uint8Array): number {
  let [both, n] = [0, 0];
  for (let i = 0; i < CELLS; i++) {
    if (a[i] <= ON) continue;
    n++;
    if (b[i] > ON) both++;
  }
  return both / Math.max(1, n);
}

function overlap(a: Uint8Array, b: Uint8Array): number {
  let [both, any] = [0, 0];
  for (let i = 0; i < CELLS; i++) {
    const [x, y] = [a[i] > ON, b[i] > ON];
    if (x && y) both++;
    if (x || y) any++;
  }
  return both / Math.max(1, any);
}

/** 点到同一个东西的几片叠成一片：边越肯定的越算数 */
function pile(cuts: readonly Cut[], salience: Float32Array): Cut[] {
  const good = cuts.filter((cut) => cut.area > 0.004 && cut.area < 0.7 && cut.sure > 0.45).sort((a, b) => b.sure - a.sure);
  const piles: Cut[][] = [];
  for (const cut of good) {
    const home = piles.map((list) => ({ list, same: overlap(list[0].mask, cut.mask) })).sort((a, b) => b.same - a.same)[0];
    if (home && home.same > 0.72) home.list.push(cut);
    else piles.push([cut]);
  }
  return piles.map((list) => {
    const total = list.reduce((sum, cut) => sum + cut.sure, 0);
    const mask = new Uint8Array(CELLS);
    for (let i = 0; i < CELLS; i++) mask[i] = Math.round(list.reduce((sum, cut) => sum + cut.mask[i] * cut.sure, 0) / total);
    return weigh(mask, list.flatMap((cut) => cut.taps), salience, list.length);
  });
}

/* ───────────── 往哪里点 ───────────── */

const ROOM = 32;

/** 在得分高的地方挑几个互相离得远的点；格子边上的不挑，免得点在角色的边上 */
export function chooseTaps(score: Float32Array, most: number, floor: number, apart = 0.085): Tap[] {
  const step = GRID / ROOM;
  const cell = new Float32Array(ROOM * ROOM);
  for (let i = 0; i < CELLS; i++) cell[Math.floor(Math.floor(i / GRID) / step) * ROOM + Math.floor((i % GRID) / step)] += score[i] / (step * step);
  const inner = cell.map((v, i) => {
    const x = i % ROOM;
    const y = Math.floor(i / ROOM);
    return Math.min(v, x ? cell[i - 1] : v, x < ROOM - 1 ? cell[i + 1] : v, y ? cell[i - ROOM] : v, y < ROOM - 1 ? cell[i + ROOM] : v);
  });
  const taps: Tap[] = [];
  while (taps.length < most) {
    let best = -1;
    let top = 0;
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] <= floor) continue;
      const x = ((i % ROOM) + 0.5) / ROOM;
      const y = (Math.floor(i / ROOM) + 0.5) / ROOM;
      const far = taps.reduce((d, tap) => Math.min(d, Math.hypot(tap[0] - x, tap[1] - y)), 9);
      const worth = taps.length === 0 ? inner[i] : far < apart ? 0 : Math.min(far, 0.25) * (0.4 + inner[i]);
      if (worth > top) {
        top = worth;
        best = i;
      }
    }
    if (best < 0) break;
    taps.push([((best % ROOM) + 0.5) / ROOM, (Math.floor(best / ROOM) + 0.5) / ROOM]);
  }
  return taps;
}

/** 离这一片多远（格），只算到 reach 为止 */
function ringAround(mask: Uint8Array, reach: number): Float32Array {
  const d = new Float32Array(CELLS);
  for (let i = 0; i < CELLS; i++) d[i] = mask[i] > 100 ? 0 : reach + 1;
  const pull = (i: number, j: number, far: number) => {
    if (d[j] + far < d[i]) d[i] = d[j] + far;
  };
  for (let i = 0; i < CELLS; i++) {
    const x = i % GRID;
    if (x) pull(i, i - 1, 1);
    if (i >= GRID) pull(i, i - GRID, 1);
    if (x && i >= GRID) pull(i, i - GRID - 1, Math.SQRT2);
    if (x < GRID - 1 && i >= GRID) pull(i, i - GRID + 1, Math.SQRT2);
  }
  for (let i = CELLS - 1; i >= 0; i--) {
    const x = i % GRID;
    if (x < GRID - 1) pull(i, i + 1, 1);
    if (i < CELLS - GRID) pull(i, i + GRID, 1);
    if (x < GRID - 1 && i < CELLS - GRID) pull(i, i + GRID + 1, Math.SQRT2);
    if (x && i < CELLS - GRID) pull(i, i + GRID - 1, Math.SQRT2);
  }
  return d;
}

/** 这一片最厚实的地方：点在这里最不会点歪 */
export function heartOf(mask: Uint8Array): Tap {
  let depth = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) depth[i] = mask[i] > ON ? 1 : 0;
  let best = depth.indexOf(1);
  for (let round = 0; round < 60; round++) {
    const next = new Uint8Array(CELLS);
    let left = -1;
    for (let y = 1; y < GRID - 1; y++) {
      for (let x = 1; x < GRID - 1; x++) {
        const i = y * GRID + x;
        if (depth[i] && depth[i - 1] && depth[i + 1] && depth[i - GRID] && depth[i + GRID]) {
          next[i] = 1;
          left = i;
        }
      }
    }
    if (left < 0) break;
    best = left;
    depth = next;
  }
  return [((best % GRID) + 0.5) / GRID, (Math.floor(best / GRID) + 0.5) / GRID];
}

/* ───────────── 挑角色 ───────────── */

/** 一个一个挑：每次挑「把显眼的地方解释得最多、边又最肯定」的那一片，挑过的地方不再算 */
function pickBest(pool: Cut[], salience: Float32Array, want: number): Cut[] {
  let total = 0;
  for (const v of salience) if (v > 0.35) total += v;
  const left = Float32Array.from(salience);
  const taken = new Uint8Array(CELLS);
  const picks: Cut[] = [];
  const rest = pool.filter((cut) => cut.edge < 1.6 && cut.area < 0.62);
  while (picks.length < want && rest.length > 0) {
    let best = -1;
    let top = 0.12;
    for (let k = rest.length - 1; k >= 0; k--) {
      const cut = rest[k];
      let [gain, area, clash] = [0, 0, 0];
      for (let i = 0; i < CELLS; i++) {
        if (cut.mask[i] <= ON) continue;
        area++;
        if (taken[i]) clash++;
        else gain += left[i];
      }
      if (clash / area > 0.35) {
        rest.splice(k, 1);
        best = best > k ? best - 1 : best;
        continue;
      }
      const score = Math.sqrt(gain / Math.max(1, total)) * (0.25 + (0.75 * gain) / Math.max(1, area - clash)) * cut.sure * (0.55 + 0.45 * Math.min(1, cut.votes / 4));
      if (score > top) {
        top = score;
        best = k;
      }
    }
    if (best < 0) break;
    const [cut] = rest.splice(best, 1);
    const mask = Uint8Array.from(cut.mask, (v, i) => (taken[i] ? 0 : v)); // 前面的角色已经占掉的地方，让给前面的
    picks.push({ ...cut, mask });
    for (let i = 0; i < CELLS; i++) {
      if (mask[i] <= 100) continue;
      taken[i] = 1;
      left[i] = 0;
    }
  }
  return picks;
}

/** 新长出来的那块和原来的接得有多牢：接缝长度 ÷ 新长出来的大小 */
function seamOf(old: Uint8Array, next: Uint8Array): number {
  const fresh = (i: number) => next[i] > ON && old[i] <= ON;
  let [seam, size] = [0, 0];
  for (let i = GRID; i < CELLS - GRID; i++) {
    if (!fresh(i)) continue;
    size++;
    if (old[i - 1] > ON || old[i + 1] > ON || old[i - GRID] > ON || old[i + GRID] > ON) seam++;
  }
  return seam / Math.sqrt(Math.max(1, size));
}

/**
 * 只剪到头、少了翅膀：在旁边颜色一样、或者也很显眼的地方试着点一下，看是不是同一个角色身上的。
 * 最好认的是：点它的身子，长出来的也包括头——那就是一整个。
 */
function* grow(pick: Cut, others: readonly Cut[], sight: Sight): Generator<Tap[], Cut, Uint8Array> {
  const { salience, hues } = sight;
  const room = (next: Cut, now: Cut) => next.area < 0.5 && next.area < now.area * 6 && next.edge < now.edge + 0.35 && !others.some((other) => within(other.mask, next.mask) > 0.12);
  const tried: Tap[] = [];
  let now = pick;
  for (let round = 0; round < 3; round++) {
    const reach = 10 + 0.6 * Math.sqrt(now.area * CELLS);
    const ring = ringAround(now.mask, reach);
    const mine = palette(hues, (i) => now.mask[i] > ON);
    const far = palette(hues, (i) => ring[i] > reach);
    const score = new Float32Array(CELLS);
    for (let i = 0; i < CELLS; i++) {
      if (ring[i] < 2 || ring[i] > reach || others.some((other) => other.mask[i] > 60)) continue;
      score[i] = (0.55 * mine[hues[i]]) / (mine[hues[i]] + far[hues[i]] * 0.6 + 0.004) + 0.45 * salience[i];
    }
    const spots = chooseTaps(score, 3, 0.3, 0.12).filter((tap) => !tried.some((old) => Math.hypot(old[0] - tap[0], old[1] - tap[1]) < 0.06));
    let grown: Cut | null = null;
    for (const spot of spots) {
      tried.push(spot);
      const alone = weigh(yield [spot], [[spot]], salience);
      if (alone.sure > 0.72 && alone.area > now.area * 1.05 && within(now.mask, alone.mask) > 0.82 && room(alone, now)) {
        if (!grown || alone.sure > grown.sure) grown = alone;
        continue;
      }
      if (grown) continue;
      const taps = [heartOf(now.mask), spot];
      const both = weigh(yield taps, [taps], salience);
      if (both.sure < 0.88 || both.area < now.area * 1.05 || within(now.mask, both.mask) < 0.86 || !room(both, now)) continue;
      const fresh = (i: number) => both.mask[i] > ON && now.mask[i] <= ON;
      const same = alike(palette(hues, fresh), mine);
      const seam = seamOf(now.mask, both.mask);
      let [bright, size] = [0, 0];
      for (let i = 0; i < CELLS; i++) {
        if (!fresh(i)) continue;
        size++;
        bright += salience[i];
      }
      const shine = bright / Math.max(1, size);
      const times = both.area / now.area;
      const body = times > 1.75 && same > 0.45 && seam > 0.5; // 颜色一样、接得牢、又大：是身子
      const trim = times < 1.45 && shine > 0.6 && seam > 0.8; // 一样显眼、接得牢、又小：翅膀、帽子、手里拿的
      if (body || trim) grown = both;
    }
    if (!grown) break;
    now = { ...grown, votes: now.votes };
  }
  return now;
}

const asFigure = ({ taps, mask, area, sure, salience, rough }: Cut): Figure => ({ taps, mask, area, sure, salience, rough });

/** 先找最显眼的。want：最多找几个 */
export function* findFigures(sight: Sight, want: number): Generator<Tap[], Figure[], Uint8Array> {
  const { salience } = sight;
  const cuts: Cut[] = [];
  const first = chooseTaps(salience, 10, 0.3);
  for (const tap of first.length > 0 ? first : ([[0.5, 0.55], [0.3, 0.6], [0.7, 0.6]] as const)) cuts.push(weigh(yield [tap], [[tap]], salience));
  let picks = pickBest(pile(cuts, salience), salience, want);
  for (let k = 0; k < picks.length; k++) {
    const bigger = yield* grow(picks[k], picks.filter((_, j) => j !== k), sight);
    picks = picks.map((pick, j) => (j === k ? bigger : pick));
  }
  // 边碎得厉害的、占了大半张画的，多半是把树、大嘴和人连成了一片，不要；里头的人照着颜色还能再找（seekFigure）
  return picks.filter((pick) => pick.rough < 10 && pick.area < 0.5).map(asFigure);
}

/**
 * 还差一个没找着的：照着他身上的颜色，到剩下的地方去点。
 * wanted 是每一格有多像他（0～1）；judge 给剪出来的一片打分，0 分以下的不要。
 */
export function* seekFigure(sight: Sight, found: readonly Figure[], wanted: Float32Array, judge: (figure: Figure) => number): Generator<Tap[], Figure | null, Uint8Array> {
  const { salience } = sight;
  const others = found.map((figure): Cut => ({ ...figure, edge: 0, votes: 1 }));
  const near = found.map((figure) => ringAround(figure.mask, 4));
  const score = wanted.map((v, i) => (near.some((ring) => ring[i] <= 3) ? 0 : v));
  const cuts: Cut[] = [];
  for (const tap of chooseTaps(score, 8, 0.35, 0.1)) {
    const cut = weigh(yield [tap], [[tap]], salience);
    if (cut.sure > 0.75 && cut.area < 0.3 && cut.edge < 0.6 && !others.some((other) => within(cut.mask, other.mask) > 0.15 || within(other.mask, cut.mask) > 0.15)) cuts.push(cut);
  }
  const [best] = pile(cuts, salience).filter((cut) => cut.area > 0.008).map((cut) => ({ cut, points: judge(asFigure(cut)) })).filter(({ points }) => points > 0).sort((a, b) => b.points - a.points);
  if (!best) return null;
  const grown = yield* grow(best.cut, others, sight);
  return asFigure(judge(asFigure(grown)) > 0 ? grown : best.cut);
}
