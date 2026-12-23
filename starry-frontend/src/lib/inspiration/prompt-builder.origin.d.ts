export type ArchitectureId = 'A01' | 'A02' | 'A03' | 'A04';
export type ArchitecturePreference = 'auto' | ArchitectureId | (string & {});

export interface PromptReference {
  name: string;
  arch: string;
  ref: string;
}

export interface PromptInput {
  nickname?: string;
  grade?: string;
  hobbies?: string[];
  hobbiesExtra?: string;
  dream?: string;
  pet?: string;
  world?: string;
  idea?: string;
  architecture?: ArchitecturePreference;
  style?: string;
  colors?: string[];
  colorsExtra?: string;
  plays?: string[];
  extra?: string;
}

export interface ValidationError {
  field: string;
  code: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationError[];
}

export interface PromptEngine {
  readonly name: string;
  readonly id: string;
  readonly revision: string;
}

export const PROMPT_VERSION: string;
export const PROMPT_ENGINE: Readonly<PromptEngine>;
export const ARCHITECTURE_TITLES: Readonly<Record<ArchitectureId, string>>;
export const PROMPT_LIMITS: Readonly<{
  nickname: number;
  world: number;
  idea: number;
  hobbiesExtra: number;
  dream: number;
  pet: number;
  colorsExtra: number;
  extra: number;
}>;
export const FORM_MAX_LENGTHS: Readonly<{
  nickname: number;
  hobbiesExtra: number;
  dream: number;
  pet: number;
  world: number;
  idea: number;
  colorsExtra: number;
  extra: number;
}>;

export class PromptInputError extends Error {
  constructor(message?: string, field?: string, code?: string);
  field: string;
  code: string;
}

export function validateInput(input?: Partial<PromptInput> | null): ValidationResult;
export function buildPrompt(input: PromptInput, reference?: PromptReference | null): string;

declare const _default: {
  buildPrompt: typeof buildPrompt;
  validateInput: typeof validateInput;
  PROMPT_VERSION: typeof PROMPT_VERSION;
  PROMPT_ENGINE: typeof PROMPT_ENGINE;
  ARCHITECTURE_TITLES: typeof ARCHITECTURE_TITLES;
  PROMPT_LIMITS: typeof PROMPT_LIMITS;
  FORM_MAX_LENGTHS: typeof FORM_MAX_LENGTHS;
  PromptInputError: typeof PromptInputError;
};

export default _default;
