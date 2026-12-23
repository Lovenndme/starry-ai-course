/**
 * 灵感启航「提示词问答轨迹」类型定义。
 * 对应运行实现：./prompt-trace.mjs（纯逻辑层，零外部依赖）。
 */

export const PROMPT_TRACE_SCHEMA: 'starry-prompt-trace/v1';
export const PROMPT_TRACE_STORAGE_KEY: 'starry_prompt_traces_v1';

export type PromptTraceFieldKey =
  | 'nickname'
  | 'grade'
  | 'hobbies'
  | 'hobbiesExtra'
  | 'dream'
  | 'pet'
  | 'world'
  | 'idea'
  | 'architecture'
  | 'style'
  | 'colors'
  | 'colorsExtra'
  | 'plays'
  | 'extra';

export type PromptTraceGroup = 'aboutMe' | 'myWorld';
export type PromptTraceFieldType = 'text' | 'textarea' | 'select' | 'chips';
export type PromptTraceStepId = 'me' | 'interests' | 'world' | 'visual' | 'play';
export type PromptTraceArchitecture = 'auto' | 'A01' | 'A02' | 'A03' | 'A04';

/** 14 字段标准化后的固定结构。 */
export interface PromptTraceFields {
  nickname: string;
  grade: string;
  hobbies: string[];
  hobbiesExtra: string;
  dream: string;
  pet: string;
  world: string;
  idea: string;
  architecture: string;
  style: string;
  colors: string[];
  colorsExtra: string;
  plays: string[];
  extra: string;
}

/** 表单输入（14 字段均可省略；nickname 必填，由 buildPrompt 校验）。 */
export interface PromptTraceInput {
  nickname?: string;
  grade?: string;
  hobbies?: readonly string[] | string;
  hobbiesExtra?: string;
  dream?: string;
  pet?: string;
  world?: string;
  idea?: string;
  architecture?: PromptTraceArchitecture | (string & {}) | null;
  style?: string;
  colors?: readonly string[] | string;
  colorsExtra?: string;
  plays?: readonly string[] | string;
  extra?: string;
}

export interface PromptTraceFieldDefinition {
  readonly key: PromptTraceFieldKey;
  readonly group: PromptTraceGroup;
  readonly label: string;
  readonly type: PromptTraceFieldType;
  readonly required: boolean;
  readonly multiple: boolean;
  readonly maxLength: number | null;
  readonly defaultValue?: string;
  readonly stepId: PromptTraceStepId;
}

export interface PromptQaStepDefinition {
  readonly round: 1 | 2 | 3 | 4 | 5;
  readonly id: PromptTraceStepId;
  readonly title: string;
  readonly question: string;
  readonly fieldKeys: readonly PromptTraceFieldKey[];
}

/** 5 轮问答常量（14 字段按轮次分组，不重不漏）。 */
export const PROMPT_TRACE_FIELDS: readonly PromptTraceFieldDefinition[];
export const PROMPT_QA_STEPS: readonly PromptQaStepDefinition[];

export interface PromptTraceReferenceInput {
  id?: string | null;
  name: string;
  arch: string;
  ref: string;
}

export interface PromptTraceReference {
  id: string | null;
  name: string;
  arch: string;
  ref: string;
}

export type PromptTraceStepAnswers = Partial<PromptTraceFields>;

/** 某一轮问答的留痕：标准答案快照、已填/未填字段与必填完成态。 */
export interface PromptTraceStep {
  round: 1 | 2 | 3 | 4 | 5;
  id: PromptTraceStepId;
  title: string;
  question: string;
  fieldKeys: PromptTraceFieldKey[];
  answers: PromptTraceStepAnswers;
  filledKeys: PromptTraceFieldKey[];
  emptyKeys: PromptTraceFieldKey[];
  isComplete: boolean;
}

export interface PromptTracePromptEngine {
  name: string;
  id: string;
  revision: string;
}

/** 一次自由微调的留痕记录（不可变追加）。 */
export interface PromptTraceRefinement {
  id: string;
  index: number;
  instruction: string;
  prompt: string;
  adapterId: string | null;
  result: unknown;
  createdAt: string;
}

export interface PromptTraceRefinementInput {
  instruction: string;
  prompt?: string;
  adapterId?: string | null;
  result?: unknown;
  id?: string;
  createdAt?: string | number | Date;
}

/** 提示词问答轨迹记录（本模块与本地存储的唯一记录结构）。 */
export interface PromptTraceRecord {
  schema: typeof PROMPT_TRACE_SCHEMA;
  id: string;
  createdAt: string;
  updatedAt: string;
  templateId: string | null;
  reference: PromptTraceReference | null;
  fields: PromptTraceFields;
  qaSteps: PromptTraceStep[];
  promptVersion: string;
  promptEngine: PromptTracePromptEngine;
  /** 由 buildPrompt 生成的完整提示词，与 buildPrompt(input, reference) 逐字一致。 */
  prompt: string;
  refinements: PromptTraceRefinement[];
  adapterId: string | null;
}

export interface CreatePromptTraceOptions {
  reference?: PromptTraceReferenceInput | null;
  templateId?: string | null;
  adapterId?: string | null;
  id?: string;
  now?: string | number | Date;
}

/** 把任意输入标准化成固定 14 字段；不校验必填、不修改入参。 */
export function normalizePromptFields(input?: PromptTraceInput | null): PromptTraceFields;

/** 创建轨迹记录；缺 nickname 等校验错误沿用 prompt-builder 的 PromptInputError。 */
export function createPromptTraceRecord(
  input: PromptTraceInput | null | undefined,
  options?: CreatePromptTraceOptions,
): PromptTraceRecord;

/** 追加一条微调记录，返回新轨迹；不修改 trace 与 refinement 入参。 */
export function appendRefinementToTrace(
  trace: PromptTraceRecord,
  refinement: PromptTraceRefinementInput,
): PromptTraceRecord;

/** 可注入的 storage 最小接口（与浏览器 Storage 结构兼容）。 */
export interface PromptTraceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type TraceStoreMode = 'persistent' | 'memory';

/** starry_prompt_traces_v1 的读写封装；storage 异常时自动降级为内存态。 */
export interface TraceStore {
  readonly storageKey: typeof PROMPT_TRACE_STORAGE_KEY;
  readonly mode: TraceStoreMode;
  readonly isPersistent: boolean;
  list(): PromptTraceRecord[];
  get(id: string): PromptTraceRecord | null;
  save(trace: PromptTraceRecord): PromptTraceRecord;
  remove(id: string): boolean;
  clear(): number;
}

export function createTraceStore(storage?: PromptTraceStorage | null): TraceStore;

declare const _default: {
  PROMPT_TRACE_SCHEMA: typeof PROMPT_TRACE_SCHEMA;
  PROMPT_TRACE_STORAGE_KEY: typeof PROMPT_TRACE_STORAGE_KEY;
  PROMPT_TRACE_FIELDS: typeof PROMPT_TRACE_FIELDS;
  PROMPT_QA_STEPS: typeof PROMPT_QA_STEPS;
  normalizePromptFields: typeof normalizePromptFields;
  createPromptTraceRecord: typeof createPromptTraceRecord;
  appendRefinementToTrace: typeof appendRefinementToTrace;
  createTraceStore: typeof createTraceStore;
};

export default _default;
