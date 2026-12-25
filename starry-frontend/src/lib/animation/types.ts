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
  /** 没有白纸边：小蓝剪的、点一下剪的；画圈剪的有一圈白纸边。旧片子没有这一项，都有白边 */
  bare?: true;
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
  /** 用「我」讲的书才有：「我」都换成了讲故事的那个角色，好认出谁在场、谁做了什么。学生看到的还是原文 */
  plot?: string;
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
  /** 每一页的字，在 sourceText 里从第几个开始（空白不算字）。两页在不同的地方，靠它知道演到哪儿该换景 */
  pageStarts?: number[];
  /** 从插画里剪下来的角色，和补好洞的背景。image 里的原画一直不动 */
  cut?: SegmentCut;
  /** 学生把角色都贴回去了：这一段就让整张画一起动，别再自动剪 */
  whole?: true;
}

export interface SegmentCut {
  /** 补好洞的背景。wide 为真时，两边照着画接宽成了 16:9，原画在正中间；没有 wide 就和原画一样大 */
  bg: string;
  wide?: true;
  /** 位置都按原画宽 1000 算，和背景接没接宽无关 */
  actors: CutActor[];
  /** 小蓝自动剪的，学生还没动过手 */
  auto?: true;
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

/** 改书以前对旧故事说的话，先收在一边。onto 是接在小蓝准备的演法后面说的 */
export interface OldWords {
  words: string[];
  onto?: true;
}

export interface FilmVersion {
  script: FilmScript;
  /** 写这一版时每一段说过的话：下次生成只重写改过的段 */
  ideas: FilmIdeas;
  /** 只改一处时：改的是哪一段、学生怎么说的、照着哪一版改的（versions 里的位置） */
  changed?: { segmentId: string; note: string; from: number };
  /** 点「重新生成」「换个演法」出来的一版：这部片子第几次换着拍 */
  take?: number;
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
  /** 小蓝看过、一个角色都没认出来的几段：再打开时不用从头看一遍 */
  looked?: string[];
  /** 绘本改过以后接着拍的：没变的几段，上一部写好的剧本。头一次生成照搬，只写变了的段 */
  carried?: FilmScriptSegment[];
  /** 绘本改过以后接着拍的：故事变了的几段，学生以前说的话。不照着演，点一下能要回来 */
  aside?: Record<string, OldWords>;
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
