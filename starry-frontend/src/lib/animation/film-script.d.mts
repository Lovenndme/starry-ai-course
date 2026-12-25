/**
 * 第 3 课《造梦片场》动画剧本共用纯函数类型声明（与 film-script.mjs 一一对应）。
 */
export const FILM_JOB_SCHEMA: 'starry-animation-film-job/v1';
export const FILM_SCRIPT_SCHEMA: 'starry-film-script/v1';

export type ActionId =
  | 'walk' | 'run' | 'hop' | 'drive' | 'fly' | 'slide' | 'roll' | 'swim' | 'enter' | 'exit'
  | 'jump' | 'spin' | 'sway' | 'shake' | 'nod' | 'refuse' | 'wave' | 'look' | 'lean'
  | 'bounce' | 'dance' | 'talk' | 'sit' | 'float' | 'flap' | 'stretch' | 'eat' | 'blow' | 'sneeze' | 'laugh' | 'sad'
  | 'startle' | 'cheer' | 'sleep' | 'hold' | 'fall'
  | 'grow' | 'shrink' | 'appear' | 'vanish' | 'glow' | 'melt' | 'gray' | 'color';
export type CameraMove = 'still' | 'push' | 'pull' | 'left' | 'right' | 'up' | 'down' | 'follow' | 'shake';
export type TransitionId = 'cut' | 'fade' | 'dissolve' | 'page' | 'curtain' | 'iris';
export type EffectType =
  | 'sparkle' | 'stars' | 'hearts' | 'petals' | 'leaves' | 'snow' | 'rain' | 'wind'
  | 'dust' | 'fire' | 'rainbow' | 'steam' | 'notes' | 'confetti' | 'bubbles' | 'light'
  | 'zzz' | 'surprise' | 'drops' | 'fireflies' | 'fireworks' | 'lightning';
export type MoodId = 'sunny' | 'calm' | 'night' | 'tense' | 'funny' | 'warm' | 'magic' | 'sad';
export type PlaceId =
  | 'left' | 'center' | 'right' | 'up' | 'down' | 'home' | 'back'
  | 'out-left' | 'out-right' | 'out-up';
export type CastKind = 'character' | 'vehicle' | 'flyer' | 'thing' | 'place';
export type ActionGroup = 'travel' | 'act' | 'change';
export type FilmAmount = 'small' | 'medium' | 'big';
export type FilmPace = 'slow' | 'normal' | 'fast';
export type FilmBy = 'ai' | 'local' | 'mixed';

export interface ActionInfo { readonly label: string; readonly group: ActionGroup; readonly seconds: number }
export interface LabelInfo { readonly label: string }
export interface FilmVocabulary<T extends string = string> { readonly [K in T]: ActionInfo | LabelInfo }

export const ACTIONS: Readonly<Record<ActionId, Readonly<ActionInfo>>>;
export const CAMERA_MOVES: Readonly<Record<CameraMove, Readonly<LabelInfo>>>;
export const TRANSITIONS: Readonly<Record<TransitionId, Readonly<LabelInfo>>>;
export const EFFECTS: Readonly<Record<EffectType, Readonly<LabelInfo>>>;
export const MOODS: Readonly<Record<MoodId, Readonly<LabelInfo>>>;
export const PLACES: Readonly<Record<PlaceId, Readonly<LabelInfo>>>;
export const CAST_KINDS: Readonly<Record<CastKind, Readonly<LabelInfo>>>;

export class PromptInputError extends Error {
  readonly field: string;
  readonly code: string;
  constructor(message: string, field?: string, code?: string);
}

export interface FilmCast {
  id: string;
  name: string;
  kind: CastKind;
  aliases: string[];
  /** 一段里讲了两个地方：他只在前半段，还是只在后半段。整段都在的不写 */
  when?: 'first' | 'last';
}

export interface FilmOriginalBook {
  sourceArtifactId: string;
  picturebookId: string;
  sourceVersion: number;
  title: string;
  authorNickname: string;
  styleLabel: string;
  pageCount: number;
  synopsis: string;
}

/** 任务里的一段（规格 3.1）。 */
export interface FilmSegment {
  order: number;
  segmentId: string;
  title: string;
  pageNumbers: number[];
  approxSec: number;
  source: 'student' | 'default';
  studentIdea: string;
  /** studentIdea 的开头：准备好的演法，不是孩子说的 */
  readyIdea?: string;
  sourceText: string;
  cast: FilmCast[];
}

export interface FilmChange {
  segmentId: string;
  note: string;
}

/** 校验并收拾后的动画剧本任务。 */
export interface FilmJob {
  schema: typeof FILM_JOB_SCHEMA;
  requestId: string;
  sessionId: string;
  targetVersion: number;
  baseJobId: string | null;
  voluntaryChangeNote: string | null;
  targetTotalSeconds: number;
  originalBook: FilmOriginalBook;
  segments: FilmSegment[];
  change?: FilmChange;
  baseScript?: FilmScript;
}

/** 前端发来的原始任务：字段可能缺失、类型不可信。 */
export interface FilmJobInput {
  schema?: unknown;
  requestId?: unknown;
  sessionId?: unknown;
  targetVersion?: unknown;
  baseJobId?: unknown;
  voluntaryChangeNote?: unknown;
  targetTotalSeconds?: unknown;
  originalBook?: Partial<Record<keyof FilmOriginalBook, unknown>>;
  segments?: unknown;
  change?: unknown;
  baseScript?: unknown;
}

export interface FilmBeat {
  actor: string;
  action: ActionId;
  start: number;
  seconds: number;
  times: number;
  amount: FilmAmount;
  pace: FilmPace;
  /** 孩子的原词（「蹲下来」「抱住小兔」），写在剧本上代替标准说法 */
  say?: string;
  to?: string;
  from?: string;
  /** 本地导演补的，不是孩子说的 */
  extra?: true;
}

export interface FilmCameraCue {
  move: CameraMove;
  target?: string;
  start: number;
  seconds: number;
  amount?: FilmAmount;
  pace?: FilmPace;
  /** 本地导演补的，不是孩子说的 */
  extra?: true;
}

export interface FilmEffect {
  type: EffectType;
  start: number;
  seconds: number;
  at?: string;
}

/** 剧本里的一段，可直接交给前端演出。 */
export interface FilmScriptSegment {
  segmentId: string;
  order: number;
  seconds: number;
  by: Exclude<FilmBy, 'mixed'>;
  mood: MoodId;
  transition: TransitionId;
  beats: FilmBeat[];
  camera: FilmCameraCue[];
  effects: FilmEffect[];
  /** 小蓝写的导演小提示；本地剧本为空 */
  note: string;
}

export interface FilmScript {
  schema: typeof FILM_SCRIPT_SCHEMA;
  version: number;
  by: FilmBy;
  totalSeconds: number;
  segments: FilmScriptSegment[];
}

export interface NormalizeFilmScriptOptions {
  /** 默认 true；为 false 时缺的段不补本地，用来判断模型给了多少可用内容。 */
  fillMissing?: boolean;
}

export interface NormalizeFilmScriptResult {
  ok: boolean;
  script: FilmScript | null;
  issues: string[];
}

export interface DirectSegmentOptions {
  seconds?: number;
  order?: number;
  segmentId?: string;
  transition?: TransitionId;
}

export interface ScriptLine {
  start: number;
  end: number;
  kind: 'beat' | 'camera' | 'effect';
  actor: string;
  text: string;
  extra?: true;
}

export interface BookPageInput {
  pageNumber?: unknown;
  sceneTitle?: unknown;
  text?: unknown;
  visualDescription?: unknown;
}

export interface SplitBookOptions {
  /** 保留选项位；分段总时长按规格固定为 30 秒。 */
}

export interface SplitBookSegment {
  order: number;
  segmentId: string;
  title: string;
  pageNumbers: number[];
  heroPage: number;
  approxSec: number;
  sourceText: string;
}

/** 从一句话里听出来的东西，还没排时间 */
export interface HeardIdea {
  /** 点到名字的角色；「大家」是 all */
  named: string[];
  beats: { actor: string; action: ActionId }[];
  cues: { move: CameraMove; target?: string }[];
  effects: { type: EffectType }[];
  mood: MoodId | null;
  transition: TransitionId | null;
}

export function hear(idea: string, cast: readonly FilmCast[]): HeardIdea;
/** 从书里的原文挑最多三个能演的动作；说不清是谁做的不要。 */
export function storyActions(text: string, cast: readonly FilmCast[]): FilmBeat[];
export function resolveAction(kind: CastKind | string, action: ActionId | string): ActionId | null;
export function normalizeFilmJob(input: unknown): FilmJob;
export function normalizeFilmScript(
  raw: unknown,
  job: FilmJobInput | FilmJob,
  options?: NormalizeFilmScriptOptions,
): NormalizeFilmScriptResult;
export function mergeRevisedSegment(baseScript: FilmScript, segment: FilmScriptSegment): FilmScript;
export function directSegment(segment: FilmSegment | FilmJobInput | Record<string, unknown>, options?: DirectSegmentOptions): FilmScriptSegment;
export function directLocally(job: FilmJobInput | FilmJob): FilmScript;
/** 只动这句话点到的地方；一句都没听懂时返回与上一版内容相同的段。 */
export function reviseSegmentLocally(
  segment: FilmSegment | FilmJobInput | Record<string, unknown>,
  baseSegment: FilmScriptSegment,
  note: string,
): FilmScriptSegment;
/** 小蓝改完再对一遍：一点没改的，换成照这句话直接改的；漏了孩子点名要的动作，补进去；都照做了就原样返回 answer。 */
export function keepPromise(
  segment: FilmSegment | FilmJobInput | Record<string, unknown>,
  baseSegment: FilmScriptSegment,
  note: string,
  answer: FilmScriptSegment,
): FilmScriptSegment;
export function describeBeat(beat: Partial<FilmBeat> | null | undefined, segment?: Partial<FilmSegment> | null): string;
export function describeCamera(cue: Partial<FilmCameraCue> | null | undefined, segment?: Partial<FilmSegment> | null): string;
export function describeEffect(effect: Partial<FilmEffect> | null | undefined, segment?: Partial<FilmSegment> | null): string;
/** 原文里从第几个字到第几个字，写着台上正演的哪一件事 */
export type ActedSpot = [from: number, to: number, action: string];
export function actedSpots(text: string, beats: readonly FilmBeat[], names?: readonly string[]): ActedSpot[];
/** 一段里两页在不同的地方：演到第几秒，该换成后一页的景。from 是后一页从第几个字开始 */
export function turnOf(
  text: string,
  from: number,
  script: Pick<FilmScriptSegment, 'beats' | 'effects' | 'seconds'>,
  cast?: readonly Pick<FilmCast, 'name' | 'kind'>[],
  who?: readonly [readonly string[], readonly string[]],
  first?: readonly string[],
): number;
/** 两页不在一处的一段：谁只在前半段、谁只在后半段。who 是前几页、后几页的画里各有谁；same 是还在原处，只换了时辰 */
export function halvesOf(
  text: string,
  from: number,
  next?: { who?: readonly [readonly string[], readonly string[]]; same?: boolean },
  cast?: readonly Pick<FilmCast, 'id' | 'name' | 'aliases'>[],
): { first: string[]; last: string[] };
/** 换景的时候，效果怎么跟着换、谁没跟来（gone）、谁才露面（came）；配给不在场的人的小反应挪了地方，beats 是挪好的。what 是只该在换景以前、以后的东西 */
export function turnOver(
  text: string,
  from: number,
  turnAt: number,
  script: Pick<FilmScriptSegment, 'beats' | 'effects' | 'seconds'>,
  next?: { who?: readonly [readonly string[], readonly string[]]; same?: boolean; what?: readonly [readonly string[], readonly string[]] },
  cast?: readonly (Pick<FilmCast, 'id' | 'name' | 'aliases'> & Partial<Pick<FilmCast, 'kind'>>)[],
): { effects: FilmEffect[]; gone?: string[]; came?: string[]; beats?: FilmBeat[] };
export function actedWords(text: string, beats: readonly FilmBeat[]): string[];
export function scriptLines(
  scriptSegment: Partial<FilmScriptSegment> | null | undefined,
  segment?: Partial<FilmSegment> | FilmScriptSegment | null,
): ScriptLine[];
export function splitBookIntoSegments(pages: readonly BookPageInput[], options?: SplitBookOptions): SplitBookSegment[];
