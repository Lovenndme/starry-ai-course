/**
 * 第二课原创绘本提示词生成器（prompt-builder.origin.mjs）类型声明。
 * 实现真源来自只读参考包 prompt/prompt-builder.mjs，复制为纯 ESM，零 DOM / 零网络依赖。
 */

export type PicturebookPromptModeKey = 'quick' | 'premium' | 'custom';
export type PicturebookPromptStyleKey =
  | 'warm-handpainted'
  | 'fresh-geometric'
  | 'layered-paper'
  | 'cinematic-3d'
  | 'custom';
export type PicturebookReviseTargetKey =
  | 'interior'
  | 'cover'
  | 'backcover'
  | 'title'
  | 'text'
  | 'other';

export interface PicturebookPromptInput {
  nickname?: string;
  age?: string;
  storyIdea?: string;
  mode?: PicturebookPromptModeKey | string;
  pageCount?: number | string;
  style?: PicturebookPromptStyleKey | string;
  customStyle?: string;
  referenceBookId?: string;
  referenceBookTitle?: string;
}

export interface PicturebookRevisePromptInput {
  nickname?: string;
  age?: string;
  reviseTargets?: Array<PicturebookReviseTargetKey | string> | string;
  revisePages?: string;
  reviseNotes?: string;
  keepNotes?: string;
  style?: PicturebookPromptStyleKey | string;
}

export interface PicturebookValidationError {
  field: string;
  code: string;
  message: string;
}

export interface PicturebookValidationResult {
  ok: boolean;
  errors: PicturebookValidationError[];
}

export interface PicturebookPromptModeRule {
  readonly value: string;
  readonly label: string;
  readonly defaultPages: number | null;
  readonly minPages: number;
  readonly maxPages: number;
  readonly guidance: string;
}

export interface PicturebookPromptStyleRule {
  readonly value: string;
  readonly label: string;
  readonly styleId: string | null;
  readonly caseIds: readonly string[];
  readonly summary: string;
}

export interface PicturebookPromptEngine {
  readonly name: string;
  readonly revision: string;
}

export const PROMPT_VERSION: string;
export const PROMPT_ENGINE: Readonly<PicturebookPromptEngine>;
export const PROMPT_MODES: Readonly<Record<PicturebookPromptModeKey, PicturebookPromptModeRule>>;
export const PROMPT_STYLES: Readonly<Record<PicturebookPromptStyleKey, PicturebookPromptStyleRule>>;
export const REVISE_TARGETS: Readonly<Record<PicturebookReviseTargetKey, string>>;
export const PROMPT_LIMITS: Readonly<{
  nickname: number;
  age: number;
  storyIdea: number;
  customStyle: number;
  revisePages: number;
  reviseNotes: number;
  keepNotes: number;
}>;
export const FORM_MAX_LENGTHS: Readonly<{
  nickname: number;
  age: number;
  storyIdea: number;
  customStyle: number;
  revisePages: number;
  reviseNotes: number;
  keepNotes: number;
}>;

export class PromptInputError extends Error {
  constructor(message: string, field: string, code: string);
  field: string;
  code: string;
}

export function validateInput(input?: PicturebookPromptInput | null): PicturebookValidationResult;
export function validateReviseInput(
  input?: PicturebookRevisePromptInput | null,
): PicturebookValidationResult;
export function buildPrompt(input: PicturebookPromptInput): string;
export function buildRevisePrompt(input: PicturebookRevisePromptInput): string;

declare const _default: {
  PROMPT_VERSION: typeof PROMPT_VERSION;
  PROMPT_ENGINE: typeof PROMPT_ENGINE;
  PROMPT_MODES: typeof PROMPT_MODES;
  PROMPT_STYLES: typeof PROMPT_STYLES;
  REVISE_TARGETS: typeof REVISE_TARGETS;
  PROMPT_LIMITS: typeof PROMPT_LIMITS;
  FORM_MAX_LENGTHS: typeof FORM_MAX_LENGTHS;
  PromptInputError: typeof PromptInputError;
  validateInput: typeof validateInput;
  validateReviseInput: typeof validateReviseInput;
  buildPrompt: typeof buildPrompt;
  buildRevisePrompt: typeof buildRevisePrompt;
};

export default _default;
