/**
 * 听懂小导演说的话：纯逻辑，不碰页面。
 *
 * 同一句话在不同阶段意思不同：想动作时是「这一段怎么演」，看完成片后是「改哪一处」。
 */
import { MOODS, TRANSITIONS, hear, type FilmCameraCue, type FilmCast, type FilmScript, type FilmScriptSegment, type ScriptLine } from './film-script.mjs';
import type { FilmBook, FilmBookSegment } from './types.ts';

export type StudioPhase = 'pick' | 'ideas' | 'script' | 'making' | 'film';

export type DirectorIntent =
  | { kind: 'noop' }
  /** 整句话就是一个口令，见 ORDERS */
  | { kind: Order }
  /** 看哪一版，从 0 数；-1 是上一版 */
  | { kind: 'version'; index: number }
  | { kind: 'goto'; index: number }
  | { kind: 'idea'; index: number; text: string }
  | { kind: 'unclear'; index: number; text: string }
  | { kind: 'which'; text: string }
  | { kind: 'wait' }
  | { kind: 'question' }
  /** 这一段换个演法，没说怎么换 */
  | { kind: 'retake'; index: number }
  | { kind: 'revise'; index: number; text: string };

const NUMBERS: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8 };
const SEGMENT_RE = /(?:把|让|给|在|到|去|回到?|改)?\s*第\s*([一二两三四五六七八1-8])\s*(?:段|幕|场|个画面)\s*(?:的|里|中|那里|那边)?/;
const LAST_RE = /(?:把|让|给|在|到|去)?\s*(?:最后(?:一|那)?(?:段|幕|场)|结尾(?:那)?(?:段|幕|场)?)\s*(?:的|里)?/;

const NEAR_RE = /^(?:把|让|给|在|到|去|回到?|看)?\s*([上前下])一[段幕场个]\s*(?:的|里)?/;

/** 找出话里说的是第几段（从 0 数），并把「第几段」去掉，剩下的才是要求。正在拍某一段时，也听得懂「上一段」「下一段」。 */
export function parseSegmentRef(text: string, count: number, active?: number): { index: number; rest: string } | null {
  const near = active === undefined ? null : NEAR_RE.exec(text);
  if (near && active !== undefined) return { index: Math.min(count - 1, Math.max(0, active + (near[1] === '下' ? 1 : -1))), rest: trimEdges(text.replace(near[0], '')) };
  const hit = SEGMENT_RE.exec(text);
  if (hit) {
    const number = NUMBERS[hit[1]] ?? Number(hit[1]);
    if (number >= 1 && number <= count) return { index: number - 1, rest: trimEdges(text.replace(hit[0], '')) };
  }
  const last = LAST_RE.exec(text);
  if (last) return { index: count - 1, rest: trimEdges(text.replace(last[0], '')) };
  return null;
}

function trimEdges(text: string): string {
  return text.replace(/^[\s，,。：:、的]+|[\s，,、]+$/g, '');
}

function bare(text: string): string {
  return text.replace(/[\s，,。.！!~～、]+/g, '');
}

/** generate 生成动画；again 整片再拍一版；next 拍下一段；default 这段用准备好的；rest 剩下的都用准备好的；stuck 想不出来；wrong 演得不对；forget 这段重说；script 回去改整片；leave 换一本；tools 字幕、下载这些按钮；desk 去剪纸台剪角色、画演员 */
type Order = 'desk' | 'next' | 'default' | 'rest' | 'stuck' | 'wrong' | 'forget' | 'replay' | 'generate' | 'again' | 'save' | 'script' | 'compare' | 'tools' | 'leave' | 'praise';

const REPLAY = /^(?:再(?:放|演|看|来)一?[遍次下]|重放|重新[放演]|从头(?:再)?[放看演])(?:一[遍次])?$/;
const PRAISE = /^(?:哇|耶|真|太|好|很|非常|谢谢|这个|小蓝|你|我)*(?:好看|好玩|好棒|真棒|太棒|棒|厉害|喜欢|开心|谢谢)$/;
const LEAVE = /^(?:再?[拍做换]|再来)(?:一?[部本个]|别的|新的)(?:书|绘本|动画|片子|来拍)?$/;
const DESK = /^(?:拿出?剪刀|把?.{0,4}剪(?:下来|出来|一?下)|再剪(?:一?个)?|再?剪(?:一?个)?(?:角色|演员|纸)|我?(?:自己|来)+画(?:.{0,3}(?:演员|角色))?|换成我画的)$/;
const GENERATE = /^(?:确认|开始|一键|重新|现在)?生成(?:动画|整片|片子)?$/;
const READY = '(?:用|按|照|由|交给|给)?(?:小蓝|你)(?:准备|来|写|定|想|帮).*';

/** 去掉「好了、那就、我想」和句尾的「吧、啦」以后，整句正好是这些说法，才算口令；带着角色和动作的不算。 */
const ORDERS: Record<'ideas' | 'script' | 'film', readonly (readonly [Order, RegExp])[]> = {
  ideas: [
    ['desk', DESK],
    ['generate', GENERATE],
    ['next', /^(?:这样)?(?:满意|没问题|继续拍?|[拍说]?[完好]|完成|没有?|这么多)?(?:[去拍来到看]?下一[段个场])?$/],
    ['rest', new RegExp(`^(?:(?:剩下|后面|其他|其余)的?|全部?|[五5]段)(?:几?段)?[都全]?${READY}$|^看整[部个]?片子?(?:脚本|剧本)?$|^看(?:脚本|剧本)$|^开始?拍$`)],
    ['default', /^(?:跳过|随便|都行|听你的|交给你|不想[说写想]|用?默认的?|你(?:来|帮)?我?[定想写说]呢?|用(?:小蓝|你)准备好?的(?:演法)?(?:拍下一段)?)$/],
    ['stuck', /^还?(?:不知道|没想好|想不[出到]来?|不会|不懂)(?:怎么)?说?$|^帮我想(?:一?[个下想])?$|^(?:给我)?(?:出个主意|一句参考|举个例子)$|^有什么(?:招|办法)$|^教教?我$/],
    ['wrong', /^(?:不对|不像|不是(?:这样|这个)?|不好|不好看)$/],
    ['forget', /^(?:这一?段)?(?:重新[说来想拍]|重[说来])(?:这一?段|一[遍次])?$|^刚才说?的都?(?:不要|不算)$|^(?:删掉|清空)$/],
    ['replay', REPLAY],
    ['leave', LEAVE],
    ['praise', PRAISE],
  ],
  script: [
    ['desk', DESK],
    ['generate', GENERATE],
    ['generate', /^(?:开始拍|开拍|开工|开演|确认拍这一版)$/],
    ['replay', REPLAY],
    ['leave', LEAVE],
    ['praise', PRAISE],
  ],
  film: [
    ['desk', DESK],
    ['replay', REPLAY],
    ['again', /^(?:重新?|再)(?:生成|拍|做)(?:一?[版次遍])?(?:动画|整片|片子)?$|^(?:再来|换)一?个?新?版本?$/],
    ['save', /^(?:保存|存起来|存好|存下来)(?:作品|动画|片子|这一版)?$/],
    ['script', /^(?:回去)?(?:改|看)(?:整片(?:脚本|剧本)?|脚本|剧本)$/],
    ['compare', /^(?:和?[上前]一版)?(?:并排|对比|比一?[比下])(?:看|看看|一下)?(?:两版)?$/],
    ['tools', /^.{0,4}(?:字幕|慢放|声音|静音|全屏|下载|录像|录视频|视频|分享|带走|发给).{0,5}$/],
    ['leave', LEAVE],
    ['praise', PRAISE],
  ],
};

/** 去掉开头的客气话和句尾的语气词 */
const coreOf = (text: string) =>
  bare(text)
    .replace(/^(?:好[的了]|好(?![看玩棒])|可以了?|行了?|那|就|请|我想(?!不)|我要|我们?(?=[不没想])|直接|都?满意了?|小蓝(?=[你帮]))+/, '')
    .replace(/(?:吧|啦|了|呀|哦|嘛)+$/, '');

function orderOf(text: string, phase: StudioPhase): Order | null {
  const core = coreOf(text);
  return ORDERS[phase as 'film']?.find(([, pattern]) => pattern.test(core))?.[0] ?? null;
}

const OTHER_WAY = /^(?:再?换|再?来)(?:一?[个种]|别的|其他的?|另一?种)?新?的?(?:演法|拍法|方式)$/;

export function isRefusal(text: string): boolean {
  return /先别|别生成|别拍|不要生成|不要开始|等一下|等一等|等等|暂停|取消|我再(?:想想|看看)/.test(text);
}

export function isQuestion(text: string): boolean {
  return /[?？]\s*$|吗[。！!]?$|怎么(?:说|写|弄|办)|能不能|可不可以|多久|是什么|^为什么|^为啥/.test(text);
}

const TWEAK_RE = /[慢快高低大小近远晚早久]一?点|太[慢快高低大小]|多停|不要|(?<![特告分区])别|去掉|换成|改成|^[再加多]/;

/** 这句话是新说「谁做什么」（scene），还是在原来的演法上改一改（tweak）；都听不出来就是 null。 */
export function kindOf(segment: FilmBookSegment, text: string): 'scene' | 'tweak' | null {
  const { beats, cues, effects, mood, transition } = hear(text, segment.cast);
  if (TWEAK_RE.test(text)) return 'tweak';
  if (beats.some((beat) => beat.action !== 'hold')) return 'scene';
  return beats.length + cues.length + effects.length > 0 || mood || transition ? 'tweak' : null;
}

const isThing = ({ kind }: FilmCast) => kind === 'thing' || kind === 'place';
/** 说的是在场的所有人，不是哪一个角色的名字 */
const EVERYONE = /^(?:大家|所有.*|[他她它]们)$/;

/**
 * 要他动、要拍他，可这一段里没有他：返回他的名字。书里别的段有，或者写在角色表里的才认得。
 * 把别的段的角色也当成在场再听一遍，听出来是他在动才算；「横横朝白白挥挥手」动的是横横，不算。
 */
export function awayIn({ segments, characters = [] }: Pick<FilmBook, 'segments' | 'characters'>, index: number, text: string): string | undefined {
  const { cast } = segments[index];
  const taken = new Set(cast.flatMap(({ name, aliases = [] }) => [name, ...aliases]));
  const away: FilmCast[] = [];
  for (const actor of [...segments.flatMap((segment) => segment.cast), ...characters.map(({ name }): FilmCast => ({ id: '', name, kind: 'character', aliases: [] }))]) {
    if (!actor.name || taken.has(actor.name)) continue;
    away.push({ ...actor, id: `away${away.length}`, aliases: (actor.aliases ?? []).filter((alias) => alias.length > 1 && !taken.has(alias) && !EVERYONE.test(alias)) });
    taken.add(actor.name);
  }
  if (!away.some(({ name, aliases }) => [name, ...aliases].some((word) => text.includes(word)))) return undefined;
  const { named, beats, cues, effects } = hear(text, [...cast, ...away]);
  const asked: (string | undefined)[] = [...beats.map(({ actor }) => actor), ...cues.map(({ target }) => target)];
  if (asked.length + effects.length === 0) asked.push(...named); // 「白白慢一点」：没说动作，也是在说他
  /* 「星星闪一闪」「横横跳一下，一阵风吹过」不用谁来演，有现成的效果；「月亮发光」会错算到别人头上，才要说 */
  const isTakenOver = !named.some((id) => cast.some((actor) => actor.id === id)) && beats.length <= hear(text, cast).beats.length;
  return away.find((actor) => asked.includes(actor.id) && (!isThing(actor) || (isTakenOver && beats.some((beat) => beat.actor === actor.id))))?.name;
}

/** 告诉学生这一段没有他：可以换谁来演，要找的他在哪几段。都在场就是空字符串 */
export function tellAway(book: Pick<FilmBook, 'segments' | 'characters'>, index: number, text: string): string {
  const who = awayIn(book, index, text);
  if (!who) return '';
  const { order, cast, cut } = book.segments[index];
  const here = cast.filter((actor) => !isThing(actor) && (!cut || cut.actors.some(({ id }) => id === actor.id))).map(({ name }) => name);
  const orders = book.segments.filter((segment) => segment.cast.some(({ name }) => name === who)).map((segment) => segment.order);
  const ways = [...(here.length > 0 ? [`换${here.join('、')}来演`] : []), ...(orders.length > 0 ? [`去第 ${orders.join('、')} 段找${who}`] : [])];
  return `第 ${order} 段里没有${who}。${ways.length > 0 ? `可以${ways.join('，也可以')}。` : ''}`;
}

export function readDirector(raw: string, context: { phase: StudioPhase; active: number; segments: readonly FilmBookSegment[] }): DirectorIntent {
  const text = raw.trim();
  if (!text) return { kind: 'noop' };
  const { phase, active, segments } = context;
  const ref = parseSegmentRef(text, segments.length, phase === 'ideas' ? active : undefined);
  const index = ref ? ref.index : active;
  const said = ref ? ref.rest : text;
  const clear = Boolean(said) && kindOf(segments[index], said) !== null;

  const order = orderOf(text, phase);
  if (order) return { kind: order };
  if (/^为(?:什么|啥)/.test(text)) return { kind: 'question' };
  if (OTHER_WAY.test(coreOf(said))) return ref || phase === 'ideas' ? { kind: 'retake', index } : { kind: 'which', text: said };

  if (phase === 'ideas') {
    if (ref && !said) return { kind: 'goto', index };
    if (clear) return { kind: 'idea', index, text: said };
    return isQuestion(text) ? { kind: 'question' } : { kind: 'unclear', index, text: said };
  }

  if (phase === 'script') {
    if (isRefusal(text)) return { kind: 'wait' };
    if (ref && !said) return { kind: 'goto', index };
    if (ref) return { kind: 'idea', index, text: said };
    return clear ? { kind: 'which', text } : isQuestion(text) ? { kind: 'question' } : { kind: 'wait' };
  }

  const version = /第([一二两三四五六七八1-9])版/.exec(bare(text));
  if (!clear && version) return { kind: 'version', index: (NUMBERS[version[1]] ?? Number(version[1])) - 1 };
  if (!clear && /[上前]一版/.test(text)) return { kind: 'version', index: -1 };
  if (isRefusal(text)) return { kind: 'wait' };
  if (ref && !said) return { kind: 'goto', index };
  if (ref) return { kind: 'revise', index, text: said };
  return clear ? { kind: 'which', text } : isQuestion(text) ? { kind: 'question' } : { kind: 'wait' };
}

/** 小蓝复述听到的动作：「橘橘跳一下 → 橘橘开到右边 → 镜头慢慢推近」。自己补的收尾小动作不念。 */
export function retell(lines: readonly ScriptLine[], limit = 4): string {
  const all = lines.filter((line) => line.kind !== 'effect' && !line.extra).map((line) => line.text);
  return all.slice(0, limit).join(' → ') + (all.length > limit ? ' → ……' : '');
}

/** 认是不是同一行。一段变长以后，「镜头慢慢推近」会念成「镜头推近」，还是那个镜头 */
const nameOf = ({ kind, text }: ScriptLine) => (kind === 'camera' ? text.replace('慢慢', '') : text);

/** list 比 other 多出来的几行。同一个动作演两次，就是两行 */
function beyond(list: readonly ScriptLine[], other: readonly ScriptLine[]): string[] {
  const rest = other.map(nameOf);
  return list
    .filter((line) => {
      const at = rest.indexOf(nameOf(line));
      if (at >= 0) rest.splice(at, 1);
      return at < 0;
    })
    .map((line) => line.text);
}

const FARTHER: Partial<Record<FilmCameraCue['move'], string>> = { push: '推得更近了', pull: '拉得更远了' };
const SIZES = ['small', 'medium', 'big'];
/** 只挪了时间，说不出加了什么、去掉了什么 */
export const ONLY_SHIFTED = '动作的先后挪了一挪';

/** 接着说了一句以后，这一段改了什么；什么都没变就是空字符串。 */
export function tellChange(before: FilmScriptSegment, after: FilmScriptSegment, linesFor: (segment: FilmScriptSegment) => readonly ScriptLine[]): string {
  const [was, now] = [before, after].map((segment) => linesFor(segment).filter((line) => !line.extra));
  const gone = beyond(was, now);
  const fresh = beyond(now, was);
  const told: string[] = [];
  const list = (texts: string[]) => `「${texts.slice(0, 3).join('」「')}」${texts.length > 3 ? `……一共 ${texts.length} 处` : ''}`;
  if (gone.length === 1 && fresh.length === 1) told.push(`「${gone[0]}」改成了「${fresh[0]}」`);
  else if (gone.length > 1 && gone.length === fresh.length) told.push(`现在是${list(fresh)}`);
  else {
    if (gone.length > 0) told.push(`去掉了${list(gone)}`);
    if (fresh.length > 0) told.push(`加上了${list(fresh)}`);
  }
  if (before.mood !== after.mood) told.push(`气氛变成${MOODS[after.mood].label}`);
  if (before.transition !== after.transition) told.push(`开场换成${TRANSITIONS[after.transition].label}`);
  if (told.length === 0 && before.seconds !== after.seconds) told.push(`整段${after.seconds > before.seconds ? '放慢' : '加快'}了，从 ${before.seconds} 秒变成 ${after.seconds} 秒`);
  const more = after.camera.find(({ move, target, amount = 'medium' }, index) => {
    const old = before.camera[index];
    return FARTHER[move] && old?.move === move && old.target === target && SIZES.indexOf(amount) > SIZES.indexOf(old.amount ?? 'medium');
  });
  if (told.length === 0 && more) told.push(`镜头${FARTHER[more.move]}`);
  if (told.length === 0 && JSON.stringify([was, before.camera, before.effects]) !== JSON.stringify([now, after.camera, after.effects])) told.push(ONLY_SHIFTED);
  return told.join('，');
}

/** 剧本里的一行：两版都有、只有上一版有、只有这一版有 */
export interface ChangedLine {
  text: string;
  state: 'same' | 'gone' | 'new';
  was?: ScriptLine;
  now?: ScriptLine;
}

export interface SegmentChange {
  segmentId: string;
  lines: ChangedLine[];
  seconds: [number, number];
}

/** 两版剧本差在哪：只列真的变了的段。 */
export function compareScripts(before: FilmScript, after: FilmScript, linesFor: (segment: FilmScriptSegment) => readonly ScriptLine[]): SegmentChange[] {
  return after.segments.flatMap((segment) => {
    const old = before.segments.find((item) => item.segmentId === segment.segmentId);
    if (!old || JSON.stringify(old) === JSON.stringify(segment)) return [];
    const rest = [...linesFor(old)];
    const lines: ChangedLine[] = linesFor(segment).map((now) => {
      const index = rest.findIndex((line) => nameOf(line) === nameOf(now));
      return index < 0 ? { text: now.text, state: 'new', now } : { text: now.text, state: 'same', was: rest.splice(index, 1)[0], now };
    });
    return [
      {
        segmentId: segment.segmentId,
        seconds: [old.seconds, segment.seconds] as [number, number],
        lines: [...lines, ...rest.map((was): ChangedLine => ({ text: was.text, state: 'gone', was }))],
      },
    ];
  });
}
