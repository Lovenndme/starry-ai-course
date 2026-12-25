/**
 * 放映引擎的加载与类型。
 *
 * 引擎、声音、纸偶和素材包都是 public/courseware 下的普通脚本（课件双击就要能放），
 * 这里按需加载，加载过的不再加载。
 */
import type { PicturebookCharacter } from '../picturebook/types.ts';
import type { Looks } from './casting.ts';
import type { ActedSpot, FilmCast, FilmScriptSegment } from './film-script.mjs';
import type { NetPack } from './nets.ts';
import type { FilmCaption, OwnActor } from './types.ts';

export interface StageScene {
  id: string;
  w: number;
  h: number;
  /** 取景框：中心和宽。不写就取正中间 */
  view?: [number, number, number];
  bg: string | HTMLCanvasElement;
  actors: unknown[];
  soft: unknown[];
  puppet?: boolean;
  /** 这一段后来换了地方：从第几页起、那里的景。who 是换之前、换之后画里各有谁；same 是还在原处，只换了时辰；what 是只该在换之前、换之后的东西 */
  next?: Pick<StageScene, 'w' | 'h' | 'bg' | 'soft'> & { page: number; who?: [string[], string[]]; same?: boolean; what?: [string[], string[]] };
}

export interface FilmShot extends FilmScriptSegment {
  scene?: string;
  sceneData?: StageScene;
  captions?: FilmCaption[];
  /** 演到第几秒换成 sceneData.next 的景 */
  turnAt?: number;
  /** 换景的时候：谁没跟来，谁才露面 */
  gone?: string[];
  came?: string[];
}

/** 定格小图画哪一刻：正在换景的那一下，两处叠在一起，就往后挪一点。at 是 0～1 */
export function stillAt({ seconds, turnAt }: FilmShot, at: number): number {
  return turnAt !== undefined && Math.abs(seconds * at - turnAt) < 0.5 ? turnAt + 0.5 : seconds * at;
}

export interface FilmCard {
  over?: string;
  title: string;
  lines?: string[];
}

export interface StageFilm {
  shots: FilmShot[];
  opening?: FilmCard;
  ending?: FilmCard;
  bookends?: boolean;
}

export interface StageOptions {
  loop?: boolean;
  sound?: boolean;
  captions?: boolean;
  rate?: number;
  fixed?: boolean;
  maxWidth?: number;
  onTime?: (time: number, stage: FilmStagePlayer) => void;
  onEnd?: () => void;
}

export interface CompiledShot {
  id: string;
  /** 在整片里从第几秒开始 */
  t0: number;
  seconds: number;
}

export interface FilmStagePlayer {
  readonly film: { shots: CompiledShot[]; total: number } | null;
  readonly duration: number;
  readonly spot: { segmentId: string; time: number } | null;
  time: number;
  playing: boolean;
  opt: StageOptions;
  load(film: StageFilm): Promise<FilmStagePlayer>;
  play(): void;
  pause(): void;
  seek(time: number): void;
  draw(): void;
  destroy(): void;
}

export interface RecordOptions {
  width?: number;
  height?: number;
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}

export interface StarryStageEngine {
  Stage: new (canvas: HTMLCanvasElement, options?: StageOptions) => FilmStagePlayer;
  loadScene(scene: string | StageScene): Promise<StageScene>;
  compileShot(shot: FilmShot, scene?: StageScene): CompiledShot;
  paintShot(canvas: HTMLCanvasElement, shot: CompiledShot, time: number, options?: { captions?: boolean }): void;
  record(film: StageFilm, options?: RecordOptions): Promise<{ blob: Blob; ext: string }>;
  /** acts 是原文里从第几个字到第几个字、写着台上正演的哪一件事：装不下整段时，先留有它们的句子 */
  captionsFrom(text: string, seconds: number, names: string[], acts?: ActedSpot[]): string[];
  /** 给挑好的几句字幕分时间 */
  timeCaptions(lines: readonly string[], seconds: number): { text: string; t0: number; t1: number }[];
  scenes: Record<string, StageScene>;
  PRE: number;
  POST: number;
}

export interface StarrySoundEngine {
  muted: boolean;
  sfx(name: string, seconds?: number): void;
}

export interface PuppetBook {
  characters?: PicturebookCharacter[];
  own?: Record<string, OwnActor>;
}

/** 照着哪些字搭景、请谁上台。plot：用「我」讲的书，换成名字以后的字；cast：片子里已经记着这一段有谁，就请他们 */
export interface PuppetText {
  sourceText: string;
  plot?: string;
  visualText?: string;
  cast?: FilmCast[];
}

export interface StarryPuppetsEngine {
  /** 这一段有谁。seen：书里写的画面描述，谁在画面上听它的 */
  castOf(book: PuppetBook, text: string, seen?: string): FilmCast[];
  /** 从书里写的长相、穿着读出来：是什么、什么颜色、身上有什么 */
  look(character: PicturebookCharacter): Looks;
  /** 这个角色的纸偶长什么样 */
  portrait(book: PuppetBook, id: string): HTMLCanvasElement;
  places(segments: PuppetText[]): unknown[];
  scene(book: PuppetBook, segment: PuppetText & { segmentId: string }, place?: unknown): StageScene;
}

/** 三个脚本各自登记的源码，带走网页时整段写进去 */
export interface StarryModule {
  name: string;
  make: (root: unknown) => unknown;
}

declare global {
  interface Window {
    StarryStage?: StarryStageEngine;
    StarrySound?: StarrySoundEngine;
    StarryPuppets?: StarryPuppetsEngine;
    StarryCutter?: NetPack;
    StarryModules?: StarryModule[];
  }
}

const LOAD_ERROR = '放映机还没准备好，请刷新页面再试一次。';
const loading = new Map<string, Promise<void>>();

export function coursewareUrl(path: string): string {
  const base = import.meta.env.BASE_URL || './';
  return `${base.endsWith('/') ? base : `${base}/`}courseware/${path}`;
}

function loadScript(path: string): Promise<void> {
  const known = loading.get(path);
  if (known) return known;
  const job = new Promise<void>((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = coursewareUrl(path);
    tag.async = false;
    tag.onload = () => resolve();
    tag.onerror = () => {
      loading.delete(path);
      tag.remove();
      reject(new Error(LOAD_ERROR));
    };
    document.head.appendChild(tag);
  });
  loading.set(path, job);
  return job;
}

export async function loadStage(): Promise<StarryStageEngine> {
  await Promise.all(['starry-stage', 'starry-sound', 'starry-puppets'].map((name) => loadScript(`shared/${name}.js`)));
  if (!window.StarryStage) throw new Error(LOAD_ERROR);
  return window.StarryStage;
}

/** 样书的画面素材，用到哪本才加载哪本。 */
export async function loadPack(name: string): Promise<StarryStageEngine> {
  const stage = await loadStage();
  await loadScript(`lesson3/pack-${name}.js`);
  return stage;
}

/** 自动剪刀的素材包：开了学生自己的、有插画的书才加载。 */
export async function loadCutterPack(): Promise<NetPack> {
  await loadScript('lesson3/cutter-pack.js');
  if (!window.StarryCutter) throw new Error(LOAD_ERROR);
  return window.StarryCutter;
}
