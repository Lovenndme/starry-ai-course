/** 第 3 课《造梦片场》：前端数据类型。剧本本身的格式在 film-script.d.mts。 */
import type { PicturebookCharacter } from '../picturebook/types.ts';
import type { FilmCast, FilmScript, FilmScriptSegment } from './film-script.mjs';
import type { Shape } from './scissors.ts';

/** 画面怎么动：cutout 原画里的角色单独演；page 整页一起动；puppet 请纸偶来演。 */
export type FilmArt = 'cutout' | 'page' | 'puppet';

export interface FilmCaption {
  text: string;
  start: number;
  seconds: number;
}

/** 学生剪的角色是一整片，没有关节；脸朝前面（front）的，往哪边走都不转身。 */
export type FilmFaces = 'left' | 'front' | 'right';

/** 从这一段的原画里剪下来的一个角色。位置按画面宽 1000 算；shape 是剪的形状，回到剪纸台时照原样摆出来。 */
export interface CutActor {
  id: string;
  name: string;
  kind: 'character' | 'vehicle' | 'flyer' | 'prop';
  aliases: string[];
  hang: boolean;
  z: number;
  faces: FilmFaces;
  flat: true;
  box: [number, number, number, number];
  foot: [number, number];
  img: string;
  shape: Shape;
}

/** 学生自己画的演员，顶替同一个角色的纸偶。paper 是画的那张纸，回去还能接着画；照片剪的没有。 */
export interface OwnActor {
  uri: string;
  /** 高 ÷ 宽 */
  ratio: number;
  faces: FilmFaces;
  paper?: string;
}

export interface FilmBookSegment {
  segmentId: string;
  order: number;
  title: string;
  pageNumbers: number[];
  approxSec: number;
  sourceText: string;
  cast: FilmCast[];
  defaultIdea: string;
  hint: string;
  /** 样书：素材包里的哪一幕、对好时间的字幕、默认想法对应的剧本 */
  scene?: string;
  captions?: FilmCaption[];
  script?: FilmScriptSegment;
  /** 学生的书：这一段用的插画，或者搭纸偶布景用的画面描述 */
  image?: { uri: string; ratio: number };
  visualText?: string;
  /** 学生把角色从插画里剪下来以后：补好洞的背景和剪下来的角色。image 里的原画一直不动 */
  cut?: { bg: string; actors: CutActor[] };
}

/** 一本已经分好段、可以开拍的绘本。原书只读，这里是拍片用的副本。 */
export interface FilmBook {
  id: string;
  sourceArtifactId: string;
  version: number;
  title: string;
  author: string;
  styleLabel: string;
  pageCount: number;
  synopsis: string;
  art: FilmArt;
  pack?: string;
  cover?: string;
  characters?: PicturebookCharacter[];
  /** 学生自己画的演员，按角色 id 记 */
  own?: Record<string, OwnActor>;
  segments: FilmBookSegment[];
}

/** 每一段说过的话，一句一条；没有这一段就是用默认想法。 */
export type FilmIdeas = Record<string, string[]>;

export interface FilmVersion {
  script: FilmScript;
  /** 写这一版时每一段说过的话：下次生成只重写改过的段 */
  ideas: FilmIdeas;
  /** 只改一处时：改的是哪一段、学生怎么说的、照着哪一版改的（versions 里的位置） */
  changed?: { segmentId: string; note: string; from: number };
  createdAt: string;
}

export interface FilmProject {
  id: string;
  title: string;
  director: string;
  book: FilmBook;
  ideas: FilmIdeas;
  versions: FilmVersion[];
  current: number;
  createdAt: string;
  updatedAt: string;
}

export interface FilmCatalogEntry {
  id: string;
  lesson: 3;
  title: string;
  director: string;
  bookId: string;
  art: FilmArt;
  seconds: number;
  segmentCount: number;
  version: number;
  status: 'draft' | 'saved';
  /** 个人中心卡片上的小图：片子里最热闹的一幕 */
  cover?: string;
  createdAt: string;
  updatedAt: string;
}
