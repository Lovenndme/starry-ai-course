/**
 * 第二课原创绘本：前端核心数据类型契约。
 *
 * 约定：字段名与取值范围供前端 UI、本地存储、渲染器与 DeepSeek 代理共用，
 * 任何模块不得擅自改名或删减字段。
 */

export type PicturebookStyleKey =
  | 'warm-handpainted'
  | 'fresh-geometric'
  | 'layered-paper'
  | 'cinematic-3d'
  | 'custom';

export type PicturebookMode = 'quick' | 'premium' | 'custom';

export interface PicturebookSample {
  id: string;
  title: string;
  styleId: string;
  styleName: string;
  coverUrl: string;
  htmlUrl: string;
}

export interface PicturebookCharacter {
  name: string;
  role: string;
  appearance: string;
  outfit: string;
  traits?: string;
}

export interface PicturebookImageAsset {
  dataUri: string;
  hash: string;
  mimeType: string;
}

export type PicturebookImageGenerationState =
  | 'idle'
  | 'partial'
  | 'complete'
  | 'error'
  | 'disabled';

export interface PicturebookPage {
  pageNumber: number;
  sceneTitle: string;
  text: string;
  visualDescription: string;
  mood?: string;
  camera?: string;
  placeholderColor?: string;
  imageDataUri?: string;
  imageHash?: string;
  imageStatus?: 'pending' | 'ready' | 'error';
}

export interface PicturebookFormInput {
  nickname: string;
  age?: string;
  storyIdea: string;
  mode: PicturebookMode;
  pageCount: number;
  style: PicturebookStyleKey;
  customStyle?: string;
  referenceBookId?: string;
  referenceBookTitle?: string;
}

export interface PicturebookDraft {
  id: string;
  sourceArtifactId: string;
  version: number;
  title: string;
  subtitle?: string;
  authorNickname: string;
  authorAge?: string;
  style: PicturebookStyleKey;
  styleLabel: string;
  customStyle?: string;
  mode: PicturebookMode;
  synopsis: string;
  backCoverNote: string;
  characters: PicturebookCharacter[];
  pages: PicturebookPage[];
  input: PicturebookFormInput;
  prompt: string;
  createdAt: string;
  updatedAt: string;
  isPlaceholderArt: boolean;
  coverImage?: PicturebookImageAsset;
  backCoverImage?: PicturebookImageAsset;
  imageGenerationState?: PicturebookImageGenerationState;
  missingImageTargets?: string[];
}

export type PicturebookReviseTarget =
  | 'title'
  | 'backcover'
  | 'text'
  | 'interior'
  | 'cover'
  | 'other';

export interface PicturebookReviseScope {
  targets: PicturebookReviseTarget[];
  pageNumbers: number[];
  instruction: string;
  keepNotes?: string;
}

export interface PicturebookCatalogEntry {
  id: string;
  sourceArtifactId: string;
  title: string;
  authorNickname: string;
  style: PicturebookStyleKey;
  styleLabel: string;
  pageCount: number;
  version: number;
  status: 'draft' | 'saved';
  synopsis: string;
  createdAt: string;
  updatedAt: string;
  lesson: 2;
}

export interface PicturebookHealth {
  ok: boolean;
  configured: boolean;
  model?: string;
  adapterId?: string;
}

export interface PicturebookImageStatus {
  ok: boolean;
  enabled: boolean;
  configured: boolean;
  ready: boolean;
  message: string;
}
