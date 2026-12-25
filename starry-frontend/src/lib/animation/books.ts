/**
 * 可以开拍的绘本：三本拆好角色的样书，加上学生第 2 课做的书。
 *
 * 原书始终只读：这里只读取内容、另做一份拍片用的副本。
 */
import sampleSeeds from '../../data/animation/sample-films.json' with { type: 'json' };
import type { PicturebookDraft, PicturebookPage } from '../picturebook/types.ts';
import type { StageActor } from './backdrop.ts';
import { loadPack, loadStage, type FilmCard, type StageFilm, type StageScene, type StarryPuppetsEngine } from './engine.ts';
import {
  ACTIONS,
  actedSpots,
  halvesOf,
  turnOf,
  turnOver,
  describeBeat,
  directSegment,
  mergeRevisedSegment,
  reviseSegmentLocally,
  scriptLines,
  splitBookIntoSegments,
  storyActions,
  type ActedSpot,
  type FilmCast,
  type FilmScript,
  type FilmScriptSegment,
  type ScriptLine,
} from './film-script.mjs';
import type { CutActor, FilmBook, FilmBookSegment, FilmCaption, FilmIdeas, SegmentCut } from './types.ts';

/** 三本样书：角色已经从原画里剪下来，每一段都有写好的默认剧本。 */
export const SAMPLE_FILM_BOOKS: readonly FilmBook[] = (sampleSeeds as unknown as FilmBook[]).map((seed) => ({
  ...seed,
  sourceArtifactId: `pb_sample_${seed.id}`,
  version: 1,
  art: 'cutout',
}));

/* ---------- 学生自己的书 ---------- */

const OPENERS = ['慢慢走到中间，抬头张望一下', '先凑近看看，再吓一跳', '跑到右边，停一下再跑回来', '高高跳起来，再落回原地', '开心地跳起来欢呼'];
/** 画的左右两边只画了半截的角色，走开就露出那道直边，所以在原地演 */
const STAYING = ['左右看看，再挥挥手', OPENERS[1], '先点点头，再高高跳起来', OPENERS[3], OPENERS[4]];
const LENSES = ['镜头慢慢推近', '镜头跟着', '镜头跟着', '镜头慢慢推近', '镜头慢慢拉远'];

/** 这一段谁来演：有剪下来的角色就是他们，全身都在画里的排前面；没剪就是演员表上的头一个 */
function starsOf({ cast, cut }: Pick<FilmBookSegment, 'cast' | 'cut'>): FilmCast[] {
  if (!cut) return cast.slice(0, 1);
  const rank = (actor: FilmCast) => {
    const own = cut.actors.find(({ id }) => id === actor.id) as CutActor;
    return Number(own.kind === 'prop') * 2 + Number(isHalf(own));
  };
  return cast.filter(({ id }) => cut.actors.some((actor) => actor.id === id)).sort((a, b) => rank(a) - rank(b));
}

/** 角色嘴里说的话：引号里的，和「小熊说：」后面到句号为止的 */
const SPEECH = /“[^”]*”?|「[^」]*」?|『[^』]*』?|"[^"]*"?|(?<=[说问想喊叫答道][：:]\s*)[^“「『"\s][^。！？!?\n]*/g;

/**
 * 用「我」讲的书里，「我」是哪个角色：写了「我是小龙」「我叫小明」的就是他；没写，就是从头到尾没被点到名字的头一个角色。
 * 不是用「我」讲的，或者认不出来，返回 undefined。
 */
export function narratorOf(pages: readonly Pick<PicturebookPage, 'text'>[], characters: readonly { name: string }[]): string | undefined {
  const told = pages.map(({ text }) => text.replace(SPEECH, '　')).join('\n');
  if (!told.includes('我')) return undefined;
  const names = characters.map(({ name }) => name).filter(Boolean);
  const says = [...told.matchAll(/我(?:的名字)?(?:是|叫)([^，。！？\n]*)/g)].map(([, who]) => who);
  return names.find((name) => says.some((who) => who.includes(name))) ?? names.find((name) => !told.includes(name));
}

/** 把讲故事的「我」换成他的名字；角色嘴里说的「我」不动 */
export function inThirdPerson(text: string, name: string): string {
  const swap = (part: string) => part.replaceAll('我们', '大家').replaceAll('我', name);
  let at = 0;
  let out = '';
  for (const { 0: speech, index } of text.matchAll(SPEECH)) {
    out += swap(text.slice(at, index)) + speech;
    at = index + speech.length;
  }
  return out + swap(text.slice(at));
}

/** 从哪里看出谁做了什么 */
export const plotOf = ({ plot, sourceText }: Pick<FilmBookSegment, 'plot' | 'sourceText'>): string => plot ?? sourceText;

/** 书里正下着雨、下着雪的，准备的演法里也说一声，排练时才看得见 */
const WEATHER: readonly (readonly [RegExp, string])[] = [
  [/(?:下起|下着|下了|飘起|飘着)[^，。；！？…“”「」\s]{0,8}雨(?![伞衣靴鞋帽棚披])|雨(?:越?下|哗|点[^，。；！？]{0,6}[落打砸滴敲])/, '下起了雨'],
  [/(?:下起|下着|下了|飘起|飘着)[^，。；！？…“”「」\s]{0,8}雪(?![人球糕橇])|雪(?:越?下|花[^，。；！？]{0,6}[飘落])/, '下起了雪'],
];
/** 已经停了的、没下的、要是下的，都不算；人名里的「雨」也不算 */
function weatherIn({ sourceText, cast }: Pick<FilmBookSegment, 'cast' | 'sourceText'>): string[] {
  const told = cast.reduce((text, { name }) => (name ? text.replaceAll(name, '　') : text), sourceText);
  const now = told.split(/(?<=[。！？!?\n])/).filter((words) => !/(?<!不)停|[没不别]有?[在会要再]?下|[雨雪][过后]|要是|如果|等到?下/.test(words));
  return WEATHER.filter(([sign]) => now.some((words) => sign.test(words))).map(([, say]) => say);
}

/** 从这一段原文里找出能演的动作，写成一句话；一个动作都找不到，就给一个常用的演法。有剪下来的角色，就只让他们演。 */
export function inventIdea(segment: Pick<FilmBookSegment, 'cast' | 'sourceText' | 'plot' | 'approxSec' | 'order' | 'cut'>, count: number): string {
  const stars = starsOf(segment);
  const half = (id: string) => segment.cut?.actors.some((actor) => actor.id === id && isHalf(actor)) ?? false;
  const beats = storyActions(plotOf(segment), segment.cast).filter(({ actor, action }) => !segment.cut || actor === 'all' || (stars.some(({ id }) => id === actor) && !(half(actor) && ACTIONS[action].group === 'travel')));
  const at = segment.order >= count ? OPENERS.length - 1 : (segment.order - 1) % (OPENERS.length - 1);
  const nameOf = (id?: string) => segment.cast.find((item) => item.id === id)?.name ?? '';
  const who = nameOf(beats[0]?.actor) || stars[0]?.name || '主角';
  const lines: { names: string[]; does: string }[] = [];
  for (const beat of beats) {
    const name = beat.actor === 'all' ? '大家一起' : nameOf(beat.actor);
    const does = describeBeat(beat, segment).replace(name, '');
    if (lines.at(-1)?.does === does) lines.at(-1)?.names.push(name); // 「胖橘和可可来到了动物法庭」
    else lines.push({ names: [name], does });
  }
  // 还是同一个角色在做，就不再说一遍名字
  const found = lines.map(({ names, does }, index) => `${lines[index - 1]?.names.join() === names.join() ? '' : names.join('和')}${does}`);
  const acts = found.length > 0 ? found : [`${who}${(stars[0] && half(stars[0].id) ? STAYING : OPENERS)[at]}`];
  return `${[...acts, ...weatherIn(segment)].join('，')}，${LENSES[at]}${LENSES[at] === '镜头跟着' ? who : ''}`;
}

/** 输入框里的示范，名字用能动的那一个 */
export function hintOf(segment: Pick<FilmBookSegment, 'cast' | 'cut'>): string {
  return `比如：${starsOf(segment)[0]?.name ?? '主角'}先停一下，再跳起来，镜头慢慢推近`;
}

function measure(uri: string): Promise<number> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0 ? image.naturalHeight / image.naturalWidth : 0.75);
    image.onerror = () => resolve(0);
    image.src = uri;
  });
}

const bareLength = (text: string) => text.replace(/\s+/g, '').length;

/** 一页的画面描述。小蓝交代过谁在画面里、在哪儿、什么时候的，跟在后面，纸偶剧场认得（starry-puppets.js 的 NOTE） */
export const seenOn = ({ visualDescription, stage }: PicturebookPage) =>
  stage ? `${visualDescription}〔${stage.who?.join('、') ?? '?'}|${stage.place ?? ''}|${stage.time ?? ''}〕` : visualDescription;

/**
 * 把第 2 课做的一本书分成几段。每一段都有插画就用原画，否则请纸偶来演。
 * 一段有两页画，用动作多的那一页；last 是改书之前拍的那一本，那时用的画还在这一段里，就还用它，剪好的角色才接得上。
 */
export async function bookFromDraft(draft: PicturebookDraft, last?: FilmBook): Promise<FilmBook> {
  await loadStage();
  const puppets = window.StarryPuppets as StarryPuppetsEngine;
  const pages = [...draft.pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const parts = splitBookIntoSegments(pages);
  const pageOf = (n: number) => pages.find((page) => page.pageNumber === n) as PicturebookPage;
  const pictures = await Promise.all(
    parts.map(async (part, index) => {
      const used = last?.segments[index]?.image?.uri;
      const drawn = part.pageNumbers.map(pageOf).find((page) => used && page.imageDataUri === used) ?? [part.heroPage, ...part.pageNumbers].map(pageOf).find((page) => page.imageDataUri);
      const ratio = drawn?.imageDataUri ? await measure(drawn.imageDataUri) : 0;
      return drawn?.imageDataUri && ratio > 0 ? { uri: drawn.imageDataUri, ratio } : undefined;
    }),
  );
  const drawn = pictures.every(Boolean);
  const me = narratorOf(pages, draft.characters);
  const segments = parts.map((part, index): FilmBookSegment => {
    const plot = me && part.sourceText.includes('我') ? inThirdPerson(part.sourceText, me) : undefined;
    /* 有插画的书看画就行，不带画面描述 */
    const visualText = drawn ? undefined : part.pageNumbers.map((n) => seenOn(pageOf(n))).join('\n');
    const cast = puppets.castOf(draft, plot ?? part.sourceText, visualText).map(({ id, name, kind, aliases }) => ({ id, name, kind, aliases }));
    const base = { ...part, plot, cast };
    return {
      segmentId: part.segmentId,
      order: part.order,
      title: part.title,
      pageNumbers: part.pageNumbers,
      approxSec: part.approxSec,
      sourceText: part.sourceText,
      ...(plot ? { plot } : {}),
      cast,
      defaultIdea: inventIdea(base, parts.length),
      hint: hintOf(base),
      ...(drawn ? { image: pictures[index] } : { visualText, pageStarts: part.pageNumbers.map((_, at) => bareLength(part.pageNumbers.slice(0, at).map((n) => pageOf(n).text).join(''))) }),
    };
  });
  return {
    id: draft.id,
    sourceArtifactId: draft.sourceArtifactId,
    version: draft.version,
    title: draft.title,
    author: draft.authorNickname,
    styleLabel: draft.styleLabel,
    pageCount: draft.pages.length,
    synopsis: draft.synopsis,
    art: drawn ? 'page' : 'puppet',
    ...(draft.coverImage?.dataUri ? { cover: draft.coverImage.dataUri } : {}),
    characters: draft.characters,
    segments,
  };
}

/* ---------- 想法 → 剧本 ---------- */

export function ideaText(ideas: FilmIdeas, segment: FilmBookSegment): string {
  const said = ideas[segment.segmentId];
  return said && said.length > 0 ? said.join('；') : segment.defaultIdea;
}

export function isStudentIdea(ideas: FilmIdeas, segmentId: string): boolean {
  return (ideas[segmentId]?.length ?? 0) > 0;
}

/** 按固定规则把一段话排成剧本：右侧「比划一遍」和没有 AI 时都用它。第一句是默认想法，就从写好的默认剧本改起。 */
export function rehearse(segment: FilmBookSegment, said: string[] = []): FilmScriptSegment {
  const [first = segment.defaultIdea, ...more] = said;
  const start = (first === segment.defaultIdea && segment.script) || directSegment({ ...segment, studentIdea: first });
  return more.reduce((base, note) => reviseSegmentLocally({ ...segment, approxSec: base.seconds }, base, note), start);
}

/** 样书的默认剧本上改了几句，固定办法句句都听懂了：照着改好的演，不用请小蓝重写。 */
export function isPolished(segment: FilmBookSegment, said: string[] = []): boolean {
  if (!segment.script || said[0] !== segment.defaultIdea) return false;
  const upTo = (count: number) => JSON.stringify(rehearse(segment, said.slice(0, count)));
  return said.slice(1).every((_, index) => upTo(index + 1) !== upTo(index + 2));
}

/** 把各段拼成整片：每段用手上最好的那份，段序和开场转场由这里统一。 */
export function assembleScript(book: FilmBook, ideas: FilmIdeas, written: readonly FilmScriptSegment[] = [], version = 1): FilmScript {
  const segments = book.segments.map((segment, index) => {
    const own = written.find((item) => item.segmentId === segment.segmentId) ?? rehearse(segment, ideas[segment.segmentId]);
    const transition = index === 0 ? 'curtain' : own.transition === 'curtain' ? 'fade' : own.transition;
    return { ...own, segmentId: segment.segmentId, order: index + 1, transition } as FilmScriptSegment;
  });
  const ai = segments.filter((segment) => segment.by === 'ai').length;
  return {
    schema: 'starry-film-script/v1',
    version,
    by: ai === 0 ? 'local' : ai === segments.length ? 'ai' : 'mixed',
    totalSeconds: Math.round(segments.reduce((sum, segment) => sum + segment.seconds, 0) * 100) / 100,
    segments,
  };
}

export function reviseLocally(book: FilmBook, base: FilmScript, segmentId: string, note: string): FilmScript {
  const segment = book.segments.find((item) => item.segmentId === segmentId);
  const old = base.segments.find((item) => item.segmentId === segmentId);
  if (!segment || !old) return base;
  return mergeRevisedSegment(base, reviseSegmentLocally({ ...segment, approxSec: old.seconds }, old, note));
}

export function linesOf(book: FilmBook, script: FilmScriptSegment): ScriptLine[] {
  return scriptLines(script, { ...book.segments.find((segment) => segment.segmentId === script.segmentId), approxSec: script.seconds });
}

/* ---------- 剧本 → 放映 ---------- */

/** 画好插画的跟着这一段走：剪了别的段，这一段的图不用再读一遍。纸偶的布景五段一起搭，跟着整本书走。 */
const painted = new WeakMap<FilmBookSegment, StageScene>();
const puppetry = new WeakMap<FilmBook, Map<string, StageScene>>();

function sceneOf(book: FilmBook, segment: FilmBookSegment): StageScene | undefined {
  if (book.art === 'cutout') return undefined;
  if (segment.image) {
    const scene = painted.get(segment) ?? paintedScene(segment, segment.image);
    painted.set(segment, scene);
    return scene;
  }
  let scenes = puppetry.get(book);
  if (!scenes) {
    const puppets = window.StarryPuppets as StarryPuppetsEngine;
    const places = puppets.places(book.segments);
    scenes = new Map(book.segments.map((item, index) => [item.segmentId, puppets.scene(book, item, places[index])]));
    puppetry.set(book, scenes);
  }
  return scenes.get(segment.segmentId);
}

/** 方方的插画放进宽银幕要裁掉一截：中线放在这个高度，19 张样图里的角色平均露出 98%，放在正中间只有 81%。 */
const EYE_LINE = 0.62;

/** 画好插画的一段：剪下来的角色单独站在补好的背景上，取景框对着他们；一个都没剪就是整张画。 */
function paintedScene({ segmentId, cut }: FilmBookSegment, { uri, ratio }: { uri: string; ratio: number }): StageScene {
  const scene: StageScene = { id: segmentId, w: 1000, h: 1000 * ratio, bg: uri, view: [500, 1000 * ratio * EYE_LINE, 1000], actors: [], soft: [] };
  if (cut?.wide) return wideScene(segmentId, cut, ratio);
  if (!cut) return scene;
  const top = Math.min(...cut.actors.map(({ box }) => box[1]));
  const bottom = Math.max(...cut.actors.map(({ box }) => box[1] + box[3]));
  return { ...scene, bg: cut.bg, view: [500, (top + bottom) / 2, 1000], actors: cut.actors.map(({ shape: _shape, ...actor }) => actor) };
}

const SCREEN = 16 / 9;
/** 取景框最窄这么宽（整个布景宽 1000）：再近，画就糊了，角色也没有地方走 */
const CLOSEST = 640;

const between = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** 画的左边、右边切掉了他一截 */
export const isHalf = ({ edge }: StageActor) => Boolean(edge?.left || edge?.right);

/**
 * 布景接宽了：整张画都在，原画在正中间。取景框把演员从头到脚框进来，头上留出跳起来的地方；框得小一点，两边接出来的就少露一点。
 * 画的边上只画了半截的角色，往外挪到银幕边上，像从外面探进来，那道直边就看不见；他在原地演的时候，引擎也按住那道边不动。
 */
function wideScene(segmentId: string, cut: SegmentCut, ratio: number): StageScene {
  const h = 1000 / SCREEN;
  const k = h / (1000 * ratio);
  const side = 500 - 500 * k;
  const down = (range?: [number, number]) => range && [range[0] * k, range[1] * k];
  const across = (range?: [number, number]) => range && [side + range[0] * k, side + range[1] * k];
  const actors = cut.actors.map(({ shape: _shape, box: [x, y, wide, tall], foot, edge, ...actor }: StageActor) => ({
    ...actor,
    ...(edge ? { edge: { left: down(edge.left), right: down(edge.right), bottom: across(edge.bottom) } } : {}),
    box: [side + x * k, y * k, wide * k, tall * k] as CutActor['box'],
    foot: [side + foot[0] * k, foot[1] * k] as CutActor['foot'],
    aloft: foot[1] < 760 * ratio, // 脚离画的下边还远，多半不是站在地上：脚下不画影子
  }));
  const headroom = cut.actors.some(isHalf) ? 0.12 : 0.24;
  const top = Math.max(0, Math.min(...actors.map(({ box }) => box[1] - between(box[3] * headroom, 20, 90))));
  const bottom = Math.min(h, Math.max(...actors.map(({ box }) => box[1] + box[3] * 1.05 + 8)));
  const left = Math.min(...actors.map(({ box }) => box[0] - box[2] * 0.15));
  const right = Math.max(...actors.map(({ box }) => box[0] + box[2] * 1.15));
  const w = between(Math.max((bottom - top) * SCREEN, right - left), CLOSEST, 1000);
  const x = between(between(500, right - w / 2, left + w / 2), w / 2, 1000 - w / 2);
  const y = between(top - (w / SCREEN - (bottom - top)) * 0.5, 0, h - w / SCREEN) + w / SCREEN / 2;
  for (const { edge, box, foot } of actors) {
    if (!edge || !edge.left === !edge.right) continue;
    const out = edge.left ? Math.min(0, x - w / 2 - 3 - box[0]) : Math.max(0, x + w / 2 + 3 - box[0] - box[2]);
    box[0] += out;
    foot[0] += out;
    edge.bottom = edge.bottom?.map((v) => v + out);
  }
  return { id: segmentId, w: 1000, h, bg: cut.bg, view: [x, y, w], actors, soft: [] };
}

/** 准备这本书要用的画面素材。 */
export async function prepareBook(book: FilmBook): Promise<void> {
  if (book.pack) await loadPack(book.pack);
  else await loadStage();
}

export interface FilmOptions {
  /** 只放这几段；不写就是整片 */
  only?: string[];
  opening?: FilmCard;
  ending?: FilmCard;
}

/** 学生的书放映时出哪几句字幕。中途换了地方的，换景以前说前一页的话，换了再说后一页的 */
function captionsOf({ sourceText, cast }: FilmBookSegment, { beats, seconds }: FilmScriptSegment, from?: number, turnAt?: number): FilmCaption[] {
  const stage = window.StarryStage;
  if (!stage) return [];
  const names = cast.map(({ name }) => name);
  const text = sourceText.replace(/\s+/g, '');
  const spots = actedSpots(text, beats, names);
  const say = (start: number, end: number, first: number, last: number): FilmCaption[] => {
    const lines = stage.captionsFrom(text.slice(first, last), end - start, names, spots.filter(([a, b]) => a >= first && b <= last).map(([a, b, act]): ActedSpot => [a - first, b - first, act]));
    return stage.timeCaptions(lines, end - start).map(({ text, t0, t1 }) => ({ text, start: start + t0, seconds: t1 - t0 }));
  };
  return from && turnAt ? [...say(0, turnAt + 0.3, 0, from), ...say(turnAt + 0.1, seconds, from, text.length)] : say(0, seconds, 0, text.length); // 换景要大半秒，前一句留到换了一半，后一句再出来
}

/** 一段里两页不在一处：后一页从第几个字开始，谁只在前半段、谁只在后半段。没有这回事就是 undefined */
function apart(segment: FilmBookSegment, next: StageScene['next']) {
  const from = next && segment.pageStarts?.[next.page];
  return from ? { from, ...halvesOf(segment.sourceText, from, next, segment.cast) } : undefined;
}

/** 请小蓝写剧本的时候，告诉他谁只在哪半段。只有纸偶戏会在一段里换地方 */
export const whenOf = (book: FilmBook, segment: FilmBookSegment) => (book.art === 'puppet' && segment.pageStarts ? apart(segment, sceneOf(book, segment)?.next) : undefined);

/** 拼出放映引擎要的整片（调用前先 prepareBook）。 */
export function filmOf(book: FilmBook, script: FilmScript | FilmScriptSegment, options: FilmOptions = {}): StageFilm {
  const list = 'segments' in script ? script.segments : [script];
  const shots = list
    .filter((item) => !options.only || options.only.includes(item.segmentId))
    .map((item) => {
      const segment = book.segments.find((entry) => entry.segmentId === item.segmentId) as FilmBookSegment;
      if (book.art === 'cutout') {
        const stretch = item.seconds / segment.approxSec;
        return { ...item, captions: segment.captions?.map((line) => ({ ...line, start: line.start * stretch, seconds: line.seconds * stretch })) ?? [], scene: segment.scene };
      }
      const sceneData = sceneOf(book, segment);
      const next = sceneData?.next;
      const { from, first } = apart(segment, next) ?? {};
      const turnAt = from ? turnOf(segment.sourceText, from, item, segment.cast, next?.who, first) : undefined;
      return { ...item, captions: captionsOf(segment, item, from, turnAt), sceneData, ...(from && turnAt ? { turnAt, ...turnOver(segment.sourceText, from, turnAt, item, next, segment.cast) } : {}) };
    });
  return { shots, opening: options.opening, ending: options.ending, bookends: Boolean(options.opening) };
}

/** 原画：谁都还没动，只会眨眨眼、轻轻呼吸。 */
export function stillOf(script: FilmScriptSegment): FilmScriptSegment {
  return { ...script, beats: [], effects: [], camera: [{ move: 'still', start: 0, seconds: script.seconds }] };
}

/** 片头和片尾的字。演员是学生自己画的、自己动手剪的，片尾就多一行美术；小蓝剪的不算。 */
export function creditsOf(book: FilmBook, director: string): Required<Pick<FilmOptions, 'opening' | 'ending'>> {
  const cast = [...new Set(book.segments.flatMap((segment) => segment.cast.filter((actor) => actor.kind !== 'thing' && actor.kind !== 'place').map((actor) => actor.name)))];
  return {
    opening: { over: '造梦片场 出品', title: book.title, lines: [`原作　${book.author || '小作者'}`, `导演　${director}`] },
    ending: { over: '谢谢观看', title: '演完啦', lines: [`演员　${cast.slice(0, 4).join('　')}`, ...(book.own || book.segments.some(({ cut }) => cut && !cut.auto) ? [`美术　${director}`] : []), `导演　${director}`] },
  };
}
