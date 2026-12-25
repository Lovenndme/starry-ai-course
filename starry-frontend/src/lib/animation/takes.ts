/**
 * 同一段戏换着拍：「重新生成」「换个演法」和画面旁边的快捷按钮都从这里出。纯逻辑，不碰页面。
 *
 * 没说过话的段，小蓝多备了几种演法，一种一种换着来；说过话的段，学生说的动作一个都不改，只换镜头、快慢、配合和效果。
 * 不靠随机：同一部片子、第几次换，得到的总是同一种。
 */
import { assembleScript, isHalf, linesOf, plotOf, rehearse } from './books.ts';
import { ONLY_SHIFTED, tellChange } from './director.ts';
import { hear, mergeRevisedSegment, reviseSegmentLocally, storyActions, type FilmCast, type FilmScriptSegment } from './film-script.mjs';
import { sameWords, touch, versionOf, withIdea, withVersion } from './project.ts';
import type { FilmBook, FilmBookSegment, FilmIdeas, FilmProject, FilmVersion } from './types.ts';

const isLiving = ({ kind }: FilmCast) => kind !== 'thing' && kind !== 'place';

/** 从第 by 个开始数，数到头再接着数前面的 */
const turned = <T,>(list: readonly T[], by: number): T[] => list.map((_, index) => list[(index + by) % list.length]);

/** 演出来的样子：只看动作、镜头、效果，不看是谁写的 */
export const lookOf = ({ seconds, beats, camera, effects, mood, transition }: FilmScriptSegment): string => JSON.stringify([seconds, beats, camera, effects, mood, transition]);

const reviseOn = (segment: FilmBookSegment, base: FilmScriptSegment, note: string) => reviseSegmentLocally({ ...segment, approxSec: base.seconds }, base, note);

type Troupe = Pick<FilmBook, 'art' | 'characters'>;

/** 这一段里能自己动的演员，按书里的角色排，主角在前。插画书只有剪下来的才行；一个都没剪，就是空的 */
export function moversOf({ art, characters = [] }: Troupe, segment: FilmBookSegment): FilmCast[] {
  const able = segment.cast.filter(({ id, kind }) => kind !== 'place' && (art !== 'page' || segment.cut?.actors.some((actor) => actor.id === id)));
  const living = able.filter(isLiving);
  const names = characters.map(({ name }) => name);
  const rank = ({ name }: FilmCast) => (names.includes(name) ? names.indexOf(name) : names.length);
  return (living.length > 0 ? living : able).sort((a, b) => rank(a) - rank(b));
}

/** 画的左边或右边切掉了他一截：走开、转圈都会露出那道直边，只让他在原地演 */
const isStuck = ({ cut }: FilmBookSegment, { id }: FilmCast) => cut?.actors.some((actor) => actor.id === id && isHalf(actor)) ?? false;

/* ---------- 小蓝备好的几种演法 ---------- */

/** 车是开的，小鸟是飞的：怎么进来、怎么走、原地做什么、停下来做什么 */
const GAIT: Record<FilmCast['kind'], readonly [comes: string, goes: string, act: string, rest: string]> = {
  character: ['走进来', '跑', '挥挥手', '回头看一看'],
  flyer: ['飞进来', '飞', '拍拍翅膀', '回头看一看'],
  vehicle: ['开进来', '开', '按喇叭', '停一下'],
  thing: ['滑进来', '滑', '晃一晃', '停一下'],
  place: ['滑进来', '滑', '晃一晃', '停一下'],
};
const FLOURISHES = ['花瓣飘下来', '彩纸飘下来', '冒泡泡', '爱心飘起来', '星光点点'];
/** 不热闹的段落，配合的动作也轻一点；「睡衣」不算睡 */
const QUIET = /难过|伤心|叹气|低下头|睡(?![衣袋帽])|对不起|悄悄|安静/;
const ASLEEP = /睡(?![衣袋帽])/;
const WEATHER: Record<FilmScriptSegment['mood'], string> = {
  sunny: '彩纸飘下来',
  warm: '花瓣飘下来',
  funny: '冒泡泡',
  magic: '星光点点',
  calm: '树叶飘下来',
  night: '萤火虫飞过来',
  tense: '刮起大风',
  sad: '下起小雨',
};

/** 默认演法里演的事，不带镜头 */
const readyPlot = (segment: FilmBookSegment) => segment.defaultIdea.replace(/，镜头[^，]*$/, '');

/** 学生的书：换四种走位、配合和镜头。plot 是书里这一段能演的事，每一种都照着演；没有就让主角在台上走一走。stuck 是走不开的几个人 */
function stagings(segment: FilmBookSegment, plot: string, lead: FilmCast, partner: FilmCast | undefined, stuck: readonly FilmCast[]): string[] {
  const { name, kind } = lead;
  const [comes, goes, act, rest] = GAIT[kind];
  const stays = stuck.includes(lead);
  const quiet = QUIET.test(segment.sourceText);
  const asleep = ASLEEP.test(plot);
  /* 「团团从左边走进来，」后面接「捧着种子」；要是「和阿球坐下」，就得把团团再说一遍，不然坐下的只有阿球 */
  const follows = plot.startsWith(name) && !/^[和跟与]/.test(plot.slice(name.length)) ? plot.slice(name.length) : plot;
  /* 旁边的人跟着做点什么。睡着了，就别再动来动去 */
  const reacts = (does: string) => (partner && !asleep ? `${partner.name}${does}，` : '');
  const greets = GAIT[partner?.kind ?? 'character'][2];
  const whirl = (actor?: FilmCast) => (quiet || (actor && stuck.includes(actor)) ? '点点头' : '转个圈');
  const cheers = partner || !plot || asleep ? reacts(quiet ? '点点头' : '高兴地跳起来') : `${name}${quiet ? '点点头' : '高高跳起来'}，`;
  const flourish = quiet ? '花瓣飘下来' : FLOURISHES[segment.order % FLOURISHES.length];
  return [
    `${name}${stays ? '' : '从左边'}${comes}，${follows || `停一下，再${act}`}，镜头推近${name}`,
    `${plot || `${name}高高跳起来，再落回原地`}，${cheers}${flourish}，镜头慢慢拉远`,
    plot
      ? `${name}${stays ? '左右看看' : `从右边${comes}`}，${follows}，${reacts(quiet ? '点点头' : greets)}镜头跟着${name}`
      : `${name}${stays ? `左右看看，再${act}` : `${goes}到右边，${rest}，再${goes}回来`}，${reacts(greets)}镜头跟着${name}`,
    `${name}先停一下，${plot ? `${follows}，${reacts('回头看一看')}` : `再${whirl(lead)}，${reacts(`跟着${whirl(partner)}`)}`}一开始镜头推近${name}，最后镜头拉远`,
  ];
}

/** 他最后出了画面：再加动作要排在开头，不然演了也看不见 */
function leaves(script: FilmScriptSegment, ids: readonly string[]): boolean {
  return ids.some((id) => {
    const last = script.beats.filter((beat) => !beat.extra && beat.actor === id).at(-1);
    return last?.action === 'exit' || last?.action === 'vanish' || Boolean(last?.to?.startsWith('out-'));
  });
}

/** 样书的默认剧本是一帧一帧排好的，不推倒重来：在上面加一两个动作，换换镜头 */
function variations(segment: FilmBookSegment): string[][] {
  const script = rehearse(segment);
  const living = segment.cast.filter(isLiving);
  const [lead = living[0], partner = living.find((actor) => actor !== lead) ?? lead] = living.filter(({ id }) => script.beats.some((beat) => beat.actor === id));
  if (!lead) return [];
  const say = ({ id, name }: FilmCast, does: string) => `${leaves(script, [id]) ? '一开始' : ''}${name}${does}`;
  const together = `${leaves(script, living.map(({ id }) => id)) ? '一开始' : '最后'}大家一起跳起来`;
  const weather = WEATHER[script.mood];
  const ways = ['sad', 'calm', 'night'].includes(script.mood)
    ? [
        ['慢一点', `镜头跟着${lead.name}`],
        ['先停一下', '镜头慢慢拉远', weather],
        [say(lead, '回头看一看'), `一开始镜头推近${lead.name}，最后镜头拉远`],
      ]
    : [
        [say(lead, '转个圈'), `镜头跟着${lead.name}`],
        [together, '镜头慢慢拉远', weather],
        [say(partner, '跳起来'), `一开始镜头推近${partner.name}，最后镜头拉远`],
      ];
  // 说了也不会变的话（镜头本来就在拉远）不留着
  return ways.map((notes) => notes.reduce((said, note) => (lookOf(rehearse(segment, [...said, note])) === lookOf(rehearse(segment, said)) ? said : [...said, note]), [segment.defaultIdea]));
}

/** 这种演法演出来，有没有人真的在动：插画书里，做动作的那个可能还粘在画上 */
export function comesAlive(book: Troupe, segment: FilmBookSegment, script: FilmScriptSegment): boolean {
  const able = moversOf(book, segment);
  return able.length === 0 || script.beats.some(({ actor }) => actor === 'all' || able.some(({ id }) => id === actor));
}

/** 剧本里有他的戏，可插画上没剪出他来：说了也看不到他动 */
export function hiddenIn({ cast, cut }: FilmBookSegment, script: FilmScriptSegment): FilmCast[] {
  return cut ? cast.filter(({ id }) => !cut.actors.some((actor) => actor.id === id) && script.beats.some(({ actor, extra }) => actor === id && !extra)) : [];
}

/** 小蓝给这一段备好的几种演法，头一种是默认的。剪下来的角色先上场，走得开的当主角；相邻两段从不同的一种换起，不会一起跳 */
export function preparedTakes(book: Troupe, segment: FilmBookSegment): string[][] {
  const usual = [segment.defaultIdea];
  if (segment.script) return [usual, ...turned(variations(segment), segment.order - 1)];
  const able = moversOf(book, segment);
  const cast = able.length > 0 ? able : segment.cast.filter(isLiving);
  if (cast.length === 0) return [usual];
  const doing = storyActions(plotOf(segment), segment.cast).length > 0 ? hear(readyPlot(segment), segment.cast).beats.map(({ actor }) => actor) : [];
  const stuck = cast.filter((actor) => isStuck(segment, actor));
  const star = cast.find(({ id }) => doing.includes(id));
  const lead = star ?? cast.find((actor) => !stuck.includes(actor)) ?? cast[0];
  const partner = cast.find((actor) => actor !== lead && isLiving(actor));
  const others = turned(stagings(segment, star ? readyPlot(segment) : '', lead, partner, stuck), segment.order - 1).map((idea) => [idea]);
  return comesAlive(book, segment, rehearse(segment)) ? [usual, ...others] : others;
}

const everyTake = new WeakMap<FilmBookSegment, string[][]>();

/** 这一段说过的话里，开头有几句是小蓝准备的。剪了新角色主角会换人，所以谁当主角、走不走得开的说法都认 */
export function preparedCount(segment: FilmBookSegment, said: readonly string[] = []): number {
  let takes = everyTake.get(segment);
  if (!takes) {
    const pairs = segment.cast.flatMap((lead) => [undefined, ...segment.cast.filter((actor) => actor !== lead)].map((partner) => [lead, partner] as const));
    const every = () => pairs.flatMap(([lead, partner]) => ['', readyPlot(segment)].flatMap((plot) => [[], [lead], partner ? [partner] : [], partner ? [lead, partner] : []].flatMap((stuck) => stagings(segment, plot, lead, partner, stuck))));
    takes = [[segment.defaultIdea], ...(segment.script ? variations(segment) : [...new Set(every())].map((idea) => [idea]))];
    everyTake.set(segment, takes);
  }
  return Math.max(0, ...takes.filter((take) => take.every((text, index) => said[index] === text)).map((take) => take.length));
}

/** 这一段学生自己说过、改过；只是换了一种小蓝备好的演法，不算 */
export function isMine(segment: FilmBookSegment, said: readonly string[] = []): boolean {
  return said.length > preparedCount(segment, said);
}

/** 换一种没见过的演法；几种都见过了，就按顺序轮。只备了一种时返回 undefined */
export function nextTake(project: FilmProject, segment: FilmBookSegment): string[] | undefined {
  const usual = [segment.defaultIdea];
  const now = project.ideas[segment.segmentId] ?? usual;
  const seen = project.versions.map((version) => version.ideas[segment.segmentId] ?? usual);
  const takes = preparedTakes(project.book, segment);
  const rest = turned(takes, takes.findIndex((take) => sameWords(take, now)) + 1).filter((take) => !sameWords(take, now));
  return rest.find((take) => !seen.some((said) => sameWords(said, take))) ?? rest[0];
}

/** 这种演法用一句话怎么说。样书是在默认演法上加几句，只念加的 */
export function takeText(segment: FilmBookSegment, said: readonly string[] = []): string {
  const words = segment.script && said.length > 1 ? said.slice(1) : said;
  return words.length > 0 ? words.join('，') : segment.defaultIdea;
}

/** 记下用哪一种；用回默认的，就和没说过话一样 */
const withTake = (project: FilmProject, segment: FilmBookSegment, take: string[]): FilmProject => withIdea(project, segment.segmentId, sameWords(take, [segment.defaultIdea]) ? null : take);

/** 刚剪好角色：小蓝准备的演法里做动作的那个还粘在画上，就换成剪下来的来演 */
export function withPlayers(project: FilmProject, segmentId: string): FilmProject {
  const segment = project.book.segments.find((item) => item.segmentId === segmentId);
  const said = project.ideas[segmentId];
  if (!segment || isMine(segment, said) || comesAlive(project.book, segment, rehearse(segment, said))) return project;
  const [take] = preparedTakes(project.book, segment);
  return withTake(project, segment, take);
}

/* ---------- 说过话的段：动作不改，换一种拍法 ---------- */

/** 学生说的动作：谁、做什么、去哪、几次、多大。小蓝自己补的不算 */
const actsOf = (script: FilmScriptSegment) => script.beats.filter((beat) => !beat.extra).map(({ actor, action, to, from, times, amount, say }) => JSON.stringify([actor, action, to, from, times, amount, say]));

/** before 里的动作，after 里一个不少，先后也没变 */
export function keepsActs(before: FilmScriptSegment, after: FilmScriptSegment): boolean {
  const rest = actsOf(after);
  return actsOf(before).every((act) => {
    const at = rest.indexOf(act);
    rest.splice(0, at + 1);
    return at >= 0;
  });
}

/** 几种拍法。学生自己说过镜头、快慢、效果的，那一样就不动 */
function treatments(book: Troupe, segment: FilmBookSegment, base: FilmScriptSegment, said: readonly string[]): string[][] {
  const words = said.join('，');
  const { cues, effects } = hear(words, segment.cast);
  const cast = moversOf(book, segment);
  const doing = base.beats.filter((beat) => !beat.extra).map(({ actor }) => actor);
  const lead = cast.find(({ id }) => id === doing.find((actor) => actor !== 'all')) ?? cast[0] ?? segment.cast[0];
  const other = cast.find(({ id }) => !doing.includes(id)) ?? cast.find((actor) => actor !== lead);
  const answer = (does: string) => (other ? `${leaves(base, [other.id]) ? '一开始' : ''}${other.name}${does}` : '先停一下');
  const ways = [
    [`镜头跟着${lead.name}`, answer(GAIT[other?.kind ?? 'thing'][2])],
    [`一开始镜头推近${lead.name}，最后镜头拉远`, answer('跳一下'), WEATHER[base.mood]],
    ['镜头慢慢拉远', '慢一点', FLOURISHES[segment.order % FLOURISHES.length]],
    [`镜头推近${lead.name}`, '快一点', answer(other && isStuck(segment, other) ? '点点头' : '转个圈')],
  ];
  const settled = (note: string) => (cues.length > 0 && note.includes('镜头')) || (/[慢快]/.test(words) && /^[慢快]一点$/.test(note)) || (effects.length > 0 && [...FLOURISHES, ...Object.values(WEATHER)].includes(note));
  return ways.map((notes) => notes.filter((note) => !settled(note)));
}

const PAUSES = [['先停一下'], ['最后多停一会儿'], ['先停一下', '最后多停一会儿'], ['先停一下', '先停一下']];

/** 这几句话的原版：没换过拍法的头一版；小蓝认真写过的，用小蓝写的 */
function originOf(project: FilmProject, segment: FilmBookSegment): FilmScriptSegment {
  const said = project.ideas[segment.segmentId];
  const takes = project.versions
    .filter((version) => !version.take && sameWords(version.ideas[segment.segmentId], said))
    .flatMap((version) => version.script.segments.filter((item) => item.segmentId === segment.segmentId));
  return takes.filter((take) => take.by === 'ai').at(-1) ?? takes[0] ?? rehearse(segment, said);
}

/** 大致的样子：差一点点时间不算两样 */
const gistOf = ({ seconds, beats, camera, effects, mood, transition }: FilmScriptSegment) =>
  JSON.stringify([Math.round(seconds), beats.map(({ actor, action, to, times }) => [actor, action, to, times]), camera.map(({ move, target }) => [move, target]), effects.map(({ type }) => type), mood, transition]);

/** 说过话的一段换一种拍法。turn 是第几次换；fresh 是小蓝刚重写的，已经看得出不一样就直接用 */
function restage(project: FilmProject, segment: FilmBookSegment, turn: number, fresh?: FilmScriptSegment): FilmScriptSegment {
  const { book } = project;
  const said = project.ideas[segment.segmentId] ?? [];
  const seen = project.versions.flatMap((version) => version.script.segments.filter((item) => item.segmentId === segment.segmentId));
  const now = versionOf(project)?.script.segments.find((item) => item.segmentId === segment.segmentId);
  if (fresh && now && gistOf(fresh) !== gistOf(now)) return fresh;

  const base = fresh ?? originOf(project, segment);
  const ways = [...turned(treatments(book, segment, base, said), turn + segment.order - 2), ...PAUSES];
  const options = ways
    .map((notes) =>
      notes.reduce((script, note) => {
        const next = reviseOn(segment, script, note);
        return keepsActs(base, next) ? next : script;
      }, base),
    )
    .filter((script) => lookOf(script) !== lookOf(base));
  const pick = options.find((script) => !seen.some((old) => lookOf(old) === lookOf(script))) ?? options.find((script) => !now || lookOf(script) !== lookOf(now)) ?? base;
  const change = tellChange(base, pick, (script) => linesOf(book, script));
  return { ...pick, note: change && `这一版${change}。你说的动作，一个都没动。` };
}

/* ---------- 出新的一版 ---------- */

const takeNumber = ({ versions }: FilmProject) => 1 + Math.max(0, ...versions.map(({ take = 0 }) => take));

/** 彩排时给一段换一种准备好的演法；学生说过话的段不换，返回 null */
export function withNextTake(project: FilmProject, segment: FilmBookSegment): FilmProject | null {
  const take = isMine(segment, project.ideas[segment.segmentId]) ? undefined : nextTake(project, segment);
  return take ? withTake(project, segment, take) : null;
}

/** 重新生成前先定好每一段演什么：没说过话的，换一种准备好的演法。彩排时已经换过、还没生成的，就用换好的那种 */
export function withNextTakes(project: FilmProject): FilmProject {
  const pending = pendingOf(project);
  return project.book.segments.reduce((film, segment) => (pending.includes(segment.segmentId) ? film : withNextTake(film, segment) ?? film), project);
}

const stamped = (project: FilmProject, take: number): FilmProject => ({ ...project, versions: project.versions.map((version, index): FilmVersion => (index === project.current ? { ...version, take } : version)) });

/** 整片再拍一版。film 先过一遍 withNextTakes；written 是小蓝新写的几段，没有就按固定办法排。刚说的、还没演过的，先照原话演，演过的才换拍法 */
export function retake(film: FilmProject, written: readonly FilmScriptSegment[] = []): FilmProject {
  const take = takeNumber(film);
  const pending = pendingOf(film);
  const segments = film.book.segments.map((segment) => {
    const said = film.ideas[segment.segmentId];
    const fresh = written.find((item) => item.segmentId === segment.segmentId && comesAlive(film.book, segment, item));
    return isMine(segment, said) && !pending.includes(segment.segmentId) ? restage(film, segment, take, fresh) : (fresh ?? rehearse(segment, said));
  });
  return stamped(withVersion(film, assembleScript(film.book, film.ideas, segments)), take);
}

export const RETAKE_NOTE = '换个演法';

/** 只给这一段换个演法，别的段一个字都不动 */
export function retakeOne(project: FilmProject, segmentId: string): FilmProject | null {
  const base = versionOf(project);
  const segment = project.book.segments.find((item) => item.segmentId === segmentId);
  if (!base || !segment) return null;
  const here: FilmProject = { ...project, ideas: base.ideas };
  const mine = isMine(segment, base.ideas[segmentId]);
  const film = mine ? here : withNextTake(here, segment);
  if (!film) return null;
  const take = takeNumber(project);
  const script = mine ? restage(film, segment, take) : rehearse(segment, film.ideas[segmentId]);
  const own = base.script.segments.find((item) => item.segmentId === segmentId) as FilmScriptSegment;
  const placed = { ...script, order: own.order, transition: segment.order === 1 ? own.transition : script.transition };
  /* 这一段说了还没生成的话留着，下次生成再演；没有，就记下新换的这种 */
  const kept = pendingOf(project).includes(segmentId) ? project : withIdea(project, segmentId, film.ideas[segmentId] ?? null);
  return stamped(withVersion(kept, mergeRevisedSegment(base.script, placed), { segmentId, note: RETAKE_NOTE, from: project.current }, film.ideas), take);
}

/** 说的话和正在看的这一版一样的段：再生成时原样留着。还没生成过，就是改书之前那部接过来的几段 */
export function unchangedOf(project: FilmProject): FilmScriptSegment[] {
  const base = versionOf(project);
  return base ? base.script.segments.filter(({ segmentId }) => sameWords(base.ideas[segmentId], project.ideas[segmentId])) : (project.carried ?? []);
}

/** 说了、换了，正在看的这一版还没演的几段。还没生成过，就一段都不算 */
export function pendingOf(project: FilmProject): string[] {
  const base = versionOf(project);
  return base ? project.book.segments.map(({ segmentId }) => segmentId).filter((segmentId) => !sameWords(base.ideas[segmentId], project.ideas[segmentId])) : [];
}

/** 换一版看：每一段说过的话跟着换回那一版的，接着改才对得上；说了还没生成的留着 */
export function atVersion(project: FilmProject, index: number): FilmProject {
  const pending = pendingOf(project);
  const { ideas } = project.versions[index];
  const words = project.book.segments.flatMap(({ segmentId }) => {
    const said = (pending.includes(segmentId) ? project.ideas : ideas)[segmentId];
    return said ? [[segmentId, said] as const] : [];
  });
  return touch(project, { current: index, ideas: Object.fromEntries(words) });
}

/* ---------- 快捷按钮 ---------- */

export interface Tweak {
  label: string;
  /** 替学生说的那句话 */
  note: string;
  /** 他已经在做这个动作；再点一下就是不做了 */
  on?: true;
}

interface Act {
  /** 剧本里的动作；同一类的都算 */
  is: readonly FilmScriptSegment['beats'][number]['action'][];
  say: string;
  label: string;
  not: string;
  off: string;
}

const JUMP: Act = { is: ['jump', 'hop', 'bounce'], say: '跳起来', label: '跳起来', not: '不要跳', off: '不跳了' };
const SPIN: Act = { is: ['spin', 'roll'], say: '转个圈', label: '转个圈', not: '不要转圈', off: '不转了' };
const LOOK: Act = { is: ['look'], say: '左右看看', label: '左右看看', not: '不要张望', off: '不看了' };
const GROW: Act = { is: ['grow'], say: '变大', label: '变大', not: '不要变大', off: '不变大' };
const ACTS: Record<FilmCast['kind'], readonly Act[]> = {
  character: [JUMP, SPIN, { is: ['wave'], say: '挥挥手', label: '挥挥手', not: '不要挥手', off: '不挥手' }],
  flyer: [JUMP, SPIN, { is: ['flap'], say: '拍拍翅膀', label: '拍翅膀', not: '不要拍翅膀', off: '不拍翅膀' }],
  vehicle: [JUMP, SPIN, { is: ['talk'], say: '按喇叭', label: '按喇叭', not: '不要按喇叭', off: '不按喇叭' }],
  thing: [JUMP, SPIN, GROW],
  place: [],
};
const TOGETHER: readonly Act[] = [
  { ...JUMP, label: '一起跳', off: '都不跳了' },
  { ...SPIN, label: '一起转圈', off: '都不转了' },
  { is: ['cheer'], say: '欢呼', label: '一起欢呼', not: '不要欢呼', off: '都不欢呼' },
  { is: ['wave'], say: '挥挥手', label: '一起挥手', not: '不要挥手', off: '都不挥手' },
];

/** 点了真的看得出变化的，才给学生点 */
function onlyReal(book: FilmBook, segment: FilmBookSegment, script: FilmScriptSegment, tweaks: readonly Tweak[]): Tweak[] {
  return tweaks.filter(({ note }) => !['', ONLY_SHIFTED].includes(tellChange(script, reviseOn(segment, script, note), (item) => linesOf(book, item))));
}

/** 点一个角色，他能做什么；who 为 null 是大家一起。crowd 是远处的一群，只会原地动 */
export function actTweaks(book: FilmBook, segment: FilmBookSegment, script: FilmScriptSegment, who: FilmCast | null, crowd = false): Tweak[] {
  const id = who?.id ?? 'all';
  const beats = script.beats.filter((beat) => !beat.extra && beat.actor === id);
  const living = segment.cast.filter(isLiving).map((actor) => actor.id);
  const early = leaves(script, who ? [id] : living) ? '一开始' : '';
  const name = who?.name ?? '大家一起';
  const stuck = who ? isStuck(segment, who) : segment.cast.some((actor) => isStuck(segment, actor));
  const choices = (who ? ACTS[who.kind] : TOGETHER).flatMap((act) => (stuck && act.is.includes('spin') ? (who ? [LOOK] : []) : [act]));
  const acts = choices.map(({ is, say, label, not, off }): Tweak =>
    beats.some(({ action }) => is.includes(action)) ? { label: off, note: `${who?.name ?? '大家'}${not}`, on: true } : { label, note: `${early}${name}${say}` },
  );
  if (!who) return onlyReal(book, segment, script, acts);

  const box = segment.cut?.actors.find((actor) => actor.id === id)?.box;
  const last = beats.filter(({ to }) => to === 'left' || to === 'right').at(-1)?.to ?? (box && box[0] + box[2] / 2 > 560 ? 'right' : 'left');
  const side = last === 'right' ? '左边' : '右边';
  const go = GAIT[who.kind][1];
  return onlyReal(book, segment, script, [
    ...acts,
    ...(crowd || stuck ? [] : [{ label: `${go}到${side}`, note: `${early}${name}${go}到${side}` }]),
    { label: '镜头推近', note: `镜头推近${name}` },
    ...(crowd ? [] : [{ label: '镜头跟着', note: `镜头跟着${name}` }]),
  ]);
}

/** 整段的快慢和镜头。没有能点的角色时，镜头推近也放在这里 */
export function paceTweaks(book: FilmBook, segment: FilmBookSegment, script: FilmScriptSegment): Tweak[] {
  return onlyReal(book, segment, script, [
    { label: '慢一点', note: '慢一点' },
    { label: '快一点', note: '快一点' },
    ...(moversOf(book, segment).length === 0 ? [{ label: '镜头推近', note: '镜头推近' }] : []),
    { label: '镜头拉远', note: '镜头拉远' },
    { label: '结尾多停', note: '最后多停一会儿' },
  ]);
}

/** 学生在各段里说过的话，一共几段 */
export const mineCount = (book: FilmBook, ideas: FilmIdeas): number => book.segments.filter((segment) => isMine(segment, ideas[segment.segmentId])).length;
