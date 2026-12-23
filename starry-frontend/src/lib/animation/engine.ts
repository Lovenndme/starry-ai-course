/**
 * 放映引擎的加载与类型。
 *
 * 引擎、声音、纸偶和素材包都是 public/courseware 下的普通脚本（课件双击就要能放），
 * 这里按需加载，加载过的不再加载。
 */
import type { PicturebookCharacter } from '../picturebook/types.ts';
import type { FilmCast, FilmScriptSegment } from './film-script.mjs';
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
}

export interface FilmShot extends FilmScriptSegment {
  scene?: string;
  sceneData?: StageScene;
  captions?: FilmCaption[];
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
  captionsFrom(text: string, seconds: number, names: string[]): FilmCaption[];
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

export interface StarryPuppetsEngine {
  castOf(book: PuppetBook, text: string): FilmCast[];
  /** 这个角色的纸偶长什么样 */
  portrait(book: PuppetBook, id: string): HTMLCanvasElement;
  places(segments: { sourceText: string; visualText?: string }[]): unknown[];
  scene(book: PuppetBook, segment: { segmentId: string; sourceText: string; visualText?: string }, place?: unknown): StageScene;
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
