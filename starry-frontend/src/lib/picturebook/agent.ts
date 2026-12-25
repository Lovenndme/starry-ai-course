/**
 * 第二课原创绘本：前端 Agent 适配层（零 React / 零 DOM 硬依赖）。
 *
 * - 只与本地 DeepSeek 测试服务 /api/picturebook/* 通信；不直接接触 API Key。
 * - 所有对外错误均为儿童可读中文，不透出英文异常、堆栈、思考过程或内部密钥。
 * - parseReviseIntent 把学生的自然语言修改要求解析为受约束的局部修稿范围。
 */
import type {
  PicturebookDraft,
  PicturebookFormInput,
  PicturebookHealth,
  PicturebookImageAsset,
  PicturebookImageStatus,
  PicturebookReviseScope,
  PicturebookReviseTarget,
} from './types.ts';
import { agentAddress } from '../agentAddress.ts';

export const MIN_NEW_PICTUREBOOK_PAGES = 10;

export const DEFAULT_PICTUREBOOK_ENDPOINT = agentAddress();

const DEFAULT_REQUEST_TIMEOUT_MS = 195000;
const HEALTH_TIMEOUT_MS = 1500;

const TIMEOUT_MESSAGE = '等待绘本创作助手有点久，请稍后再试一次。';
const NETWORK_MESSAGE = '暂时连不上绘本创作助手，请让老师确认本地服务已经启动，再试一次。';
const GENERIC_GENERATE_FAILURE = '绘本创作助手暂时没有完成这次创作，请稍后再试一次。';
const GENERIC_REVISE_FAILURE = '绘本修改助手暂时没有完成这次修改，请稍后再试一次。';
const INVALID_RESULT_MESSAGE = '这次收到的绘本内容还不完整，请再试一次。';

const VALID_TARGETS: PicturebookReviseTarget[] = [
  'interior',
  'cover',
  'backcover',
  'title',
  'text',
  'other',
];

export interface PicturebookAgentSuccess {
  ok: true;
  draft: PicturebookDraft;
  summary: string;
  model?: string;
}

export interface PicturebookAgentFailure {
  ok: false;
  error: string;
}

export type PicturebookGenerateResult = PicturebookAgentSuccess | PicturebookAgentFailure;

export interface PicturebookReviseSuccess extends PicturebookAgentSuccess {
  changedParts: string[];
}

export type PicturebookReviseResult = PicturebookReviseSuccess | PicturebookAgentFailure;

export interface PicturebookEndpointOptions {
  endpoint?: string;
  timeoutMs?: number;
}

export interface PicturebookGenerateOptions extends PicturebookEndpointOptions {
  draftId?: string;
  sourceArtifactId?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function resolveEndpoint(endpoint?: string): string {
  const raw =
    typeof endpoint === 'string' && endpoint.trim()
      ? endpoint.trim().replace(/\/+$/, '')
      : DEFAULT_PICTUREBOOK_ENDPOINT;
  return /^https?:\/\/[^\s]+$/i.test(raw) ? raw : DEFAULT_PICTUREBOOK_ENDPOINT;
}

function resolveTimeout(timeoutMs: number | undefined, fallback: number): number {
  return typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
    ? Math.min(Math.floor(timeoutMs), 600000)
    : fallback;
}

function containsChinese(value: string): boolean {
  return /[\u3400-\u9fff]/.test(value);
}

/** 判断服务端返回的文案是否可作为儿童可读中文安全展示。 */
function isFriendlyChineseMessage(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (!text || text.length > 200) return false;
  if (/[\r\n]/.test(text)) return false;
  if (!containsChinese(text)) return false;
  if (/https?:\/\//i.test(text)) return false;
  if (/\b(?:TypeError|ReferenceError|SyntaxError|Error|stack)\b/i.test(text)) return false;
  if (/\bat\s+\S+[:(]/i.test(text)) return false;
  if (/Bearer\s+/i.test(text) || /\bsk-[A-Za-z0-9_-]{4,}/.test(text)) return false;
  if (/<\/?[a-z][^>]*>/i.test(text)) return false;
  if (/[{}]/.test(text)) return false;
  return true;
}

function friendlyMessage(value: unknown, fallback: string): string {
  return isFriendlyChineseMessage(value) ? value.trim() : fallback;
}

interface RawFetchOutcome {
  kind: 'response' | 'timeout' | 'network';
  status: number;
  data: Record<string, unknown> | null;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<RawFetchOutcome> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (controller) {
    timer = globalThis.setTimeout(() => {
      timedOut = true;
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    }, timeoutMs);
  }
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller ? controller.signal : undefined,
    });
    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
    return {
      kind: 'response',
      status: Number(response.status) || 0,
      data: isPlainObject(parsed) ? parsed : null,
    };
  } catch (error) {
    const name =
      error instanceof Error
        ? error.name
        : isPlainObject(error) && typeof error.name === 'string'
          ? error.name
          : '';
    const aborted = timedOut || name === 'AbortError' || name === 'TimeoutError';
    return { kind: aborted ? 'timeout' : 'network', status: 0, data: null };
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer);
  }
}

function errorFromOutcome(outcome: RawFetchOutcome, fallback: string): string {
  if (outcome.kind === 'timeout') return TIMEOUT_MESSAGE;
  if (outcome.kind === 'network') return NETWORK_MESSAGE;
  const data = outcome.data;
  if (data && typeof data.error === 'string' && isFriendlyChineseMessage(data.error)) {
    return data.error.trim();
  }
  if (outcome.status === 400) return '这次提交的内容还不完整，请检查后再试一次。';
  if (outcome.status === 404 || outcome.status === 405) {
    return '本地绘本服务还没有准备好，请让老师确认服务版本后再试一次。';
  }
  if (outcome.status >= 500) return fallback;
  return fallback;
}

function isUsableDraft(value: unknown): value is PicturebookDraft {
  if (!isPlainObject(value)) return false;
  if (typeof value.id !== 'string' || !value.id.trim()) return false;
  if (typeof value.title !== 'string' || !value.title.trim()) return false;
  if (typeof value.version !== 'number' || !Number.isInteger(value.version) || value.version < 1) {
    return false;
  }
  if (typeof value.sourceArtifactId !== 'string' || !value.sourceArtifactId.trim()) return false;
  if (!Array.isArray(value.characters)) return false;
  if (typeof value.isPlaceholderArt !== 'boolean') return false;
  if (!Array.isArray(value.pages) || value.pages.length === 0) return false;
  for (const page of value.pages) {
    if (!isPlainObject(page)) return false;
    if (
      typeof page.pageNumber !== 'number' ||
      !Number.isInteger(page.pageNumber) ||
      page.pageNumber < 1
    ) {
      return false;
    }
    if (typeof page.text !== 'string' || typeof page.visualDescription !== 'string') {
      return false;
    }
  }
  return true;
}

function safeTitleForSummary(draft: PicturebookDraft): string {
  return draft.title.trim().replace(/\s+/g, ' ').slice(0, 40);
}

/**
 * 查询本地绘本服务健康状态；服务未启动、超时或响应异常时返回 null（不抛错）。
 */
export async function probePicturebookHealth(
  endpoint?: string,
  timeoutMs: number = HEALTH_TIMEOUT_MS,
): Promise<PicturebookHealth | null> {
  const base = resolveEndpoint(endpoint);
  const outcome = await fetchJsonWithTimeout(
    `${base}/api/picturebook/health`,
    { method: 'GET', headers: { Accept: 'application/json' } },
    resolveTimeout(timeoutMs, HEALTH_TIMEOUT_MS),
  );
  if (outcome.kind !== 'response' || outcome.status < 200 || outcome.status >= 300) return null;
  const data = outcome.data;
  if (!data || data.ok !== true) return null;
  const health: PicturebookHealth = { ok: true, configured: Boolean(data.configured) };
  if (typeof data.model === 'string' && data.model.trim()) health.model = data.model.trim();
  if (typeof data.adapterId === 'string' && data.adapterId.trim()) {
    health.adapterId = data.adapterId.trim();
  }
  return health;
}

/**
 * 调用本地代理新建一本原创绘本（第 1 版占位插画草稿）。
 */
export async function generatePicturebookDraft(
  input: PicturebookFormInput,
  options: PicturebookGenerateOptions = {},
): Promise<PicturebookGenerateResult> {
  if (!isPlainObject(input)) {
    return { ok: false, error: '还没有填好创作信息，请先完成表单再开始创作。' };
  }
  if (typeof input.nickname !== 'string' || !input.nickname.trim()) {
    return { ok: false, error: '先给自己取一个昵称吧！' };
  }
  const requestedPages = Number(input.pageCount);
  if (
    !Number.isInteger(requestedPages) ||
    requestedPages < MIN_NEW_PICTUREBOOK_PAGES ||
    requestedPages > 20
  ) {
    return { ok: false, error: '每本新绘本至少需要 10 页正文（封面和封底另计）。' };
  }
  const base = resolveEndpoint(options.endpoint);
  const body: Record<string, unknown> = { input };
  if (typeof options.draftId === 'string' && options.draftId.trim()) {
    body.draftId = options.draftId.trim();
  }
  if (typeof options.sourceArtifactId === 'string' && options.sourceArtifactId.trim()) {
    body.sourceArtifactId = options.sourceArtifactId.trim();
  }
  const outcome = await fetchJsonWithTimeout(
    `${base}/api/picturebook/generate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    },
    resolveTimeout(options.timeoutMs, DEFAULT_REQUEST_TIMEOUT_MS),
  );
  if (outcome.kind !== 'response') return { ok: false, error: errorFromOutcome(outcome, GENERIC_GENERATE_FAILURE) };
  if (outcome.status < 200 || outcome.status >= 300) {
    return { ok: false, error: errorFromOutcome(outcome, GENERIC_GENERATE_FAILURE) };
  }
  const data = outcome.data;
  if (!data || data.ok !== true || !isUsableDraft(data.draft)) {
    return { ok: false, error: INVALID_RESULT_MESSAGE };
  }
  const draft = data.draft;
  const summary = friendlyMessage(
    data.summary,
    `已为《${safeTitleForSummary(draft)}》准备好故事和分镜！`,
  );
  const result: PicturebookAgentSuccess = { ok: true, draft, summary };
  if (typeof data.model === 'string' && data.model.trim()) result.model = data.model.trim();
  return result;
}

function normalizeScopeForRequest(scope: PicturebookReviseScope): PicturebookReviseScope | null {
  if (!isPlainObject(scope)) return null;
  const targets: PicturebookReviseTarget[] = [];
  if (Array.isArray(scope.targets)) {
    for (const item of scope.targets) {
      if (
        typeof item === 'string' &&
        (VALID_TARGETS as string[]).includes(item) &&
        !targets.includes(item as PicturebookReviseTarget)
      ) {
        targets.push(item as PicturebookReviseTarget);
      }
    }
  }
  const pageSet = new Set<number>();
  if (Array.isArray(scope.pageNumbers)) {
    for (const raw of scope.pageNumbers) {
      const n = Number(raw);
      if (Number.isInteger(n) && n >= 1) pageSet.add(n);
    }
  }
  const pageNumbers = Array.from(pageSet).sort((a, b) => a - b);
  const instruction =
    typeof scope.instruction === 'string' ? scope.instruction.trim().slice(0, 600) : '';
  if (!instruction) return null;
  if (targets.length === 0 && pageNumbers.length === 0) return null;
  const normalized: PicturebookReviseScope = { targets, pageNumbers, instruction };
  if (typeof scope.keepNotes === 'string' && scope.keepNotes.trim()) {
    normalized.keepNotes = scope.keepNotes.trim().slice(0, 400);
  }
  return normalized;
}

/**
 * 调用本地代理，按受约束的 scope 对绘本做局部修稿；只接受同 id、同源产物且版本号递增的结果。
 */
export async function revisePicturebookDraft(
  draft: PicturebookDraft,
  scope: PicturebookReviseScope,
  options: PicturebookEndpointOptions = {},
): Promise<PicturebookReviseResult> {
  if (!isUsableDraft(draft)) {
    return { ok: false, error: '绘本内容还不完整，请先完成故事再来修改。' };
  }
  if (!isPlainObject(scope) || typeof scope.instruction !== 'string' || !scope.instruction.trim()) {
    return { ok: false, error: '请先告诉我想怎么修改这本绘本。' };
  }
  const normalizedScope = normalizeScopeForRequest(scope);
  if (!normalizedScope) {
    return { ok: false, error: '请先选择想修改的部分或页码，再告诉我想怎么改。' };
  }
  const base = resolveEndpoint(options.endpoint);
  const outcome = await fetchJsonWithTimeout(
    `${base}/api/picturebook/revise`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ draft, scope: normalizedScope }),
    },
    resolveTimeout(options.timeoutMs, DEFAULT_REQUEST_TIMEOUT_MS),
  );
  const failure = (message: string): PicturebookAgentFailure => ({ ok: false, error: message });
  if (outcome.kind !== 'response') return failure(errorFromOutcome(outcome, GENERIC_REVISE_FAILURE));
  if (outcome.status < 200 || outcome.status >= 300) {
    return failure(errorFromOutcome(outcome, GENERIC_REVISE_FAILURE));
  }
  const data = outcome.data;
  if (!data || data.ok !== true || !isUsableDraft(data.draft)) {
    return failure(INVALID_RESULT_MESSAGE);
  }
  const nextDraft = data.draft;
  if (
    nextDraft.id !== draft.id ||
    nextDraft.sourceArtifactId !== draft.sourceArtifactId ||
    nextDraft.version <= draft.version
  ) {
    return failure('这次修改结果没有通过核对，请再试一次。');
  }
  if (
    !Array.isArray(data.changedParts) ||
    data.changedParts.length === 0 ||
    !data.changedParts.every((part) => typeof part === 'string' && part.trim() !== '')
  ) {
    return failure('这次没有可以保存的修改，请把想改的地方说得更具体一些再试一次。');
  }
  const changedParts = (data.changedParts as string[]).map((part) => part.trim()).slice(0, 60);
  const summary = friendlyMessage(
    data.summary,
    `已把《${safeTitleForSummary(nextDraft)}》更新为第 ${nextDraft.version} 版！`,
  );
  const result: PicturebookReviseSuccess = {
    ok: true,
    draft: nextDraft,
    summary,
    changedParts,
  };
  if (typeof data.model === 'string' && data.model.trim()) result.model = data.model.trim();
  return result;
}

const CN_DIGITS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parsePageToken(token: string): number {
  const cleaned = token.trim();
  if (/^[0-9]+$/.test(cleaned)) {
    const value = Number.parseInt(cleaned, 10);
    return Number.isFinite(value) ? value : Number.NaN;
  }
  if (!cleaned) return Number.NaN;
  let total = 0;
  let current = 0;
  for (const ch of cleaned) {
    if (ch in CN_DIGITS) {
      current = CN_DIGITS[ch];
    } else if (ch === '十') {
      total += (current || 1) * 10;
      current = 0;
    } else if (ch === '百') {
      total += (current || 1) * 100;
      current = 0;
    } else {
      return Number.NaN;
    }
  }
  return total + current;
}

const KEEP_CLAUSE_RE =
  /(?:其余|其他|其它|别的|剩余|原来|原有)[^，,。；;！!？?\n]{0,12}(?:保持|保留|不变|原样|不要动|不用改)|(?:保持|保留)[^，,。；;！!？?\n]{0,12}(?:不变|原样|不要动|不动)/;

function extractKeepNotes(text: string): string | undefined {
  if (!KEEP_CLAUSE_RE.test(text)) return undefined;
  const clauses = text
    .split(/[，,。；;！!？?\n]/)
    .map((item) => item.trim())
    .filter((item) => item && KEEP_CLAUSE_RE.test(item));
  const notes = clauses.join('；').trim().slice(0, 400);
  return notes || undefined;
}

/**
 * 把学生的一句自然语言修改要求解析成受约束的局部修稿范围。
 * 纯函数、确定性，不访问网络或存储。
 *
 * - 识别书名 / 封面 / 封底 / 文字与排版 / 内页插画；只提到页码时按「文字 + 插画」处理该页；
 * - 支持「第2到4页」「第二至四页」「第2、3页」「第2页和第3页」「所有页」「每页」等写法；
 * - 页码自动按 1..maxPages 过滤并升序去重；只提无效页码时不扩散到整本；
 * - 没有任何目标时返回 ['other']；「其余保持不变」等短句提取为 keepNotes。
 */
export function parseReviseIntent(
  text: string,
  maxPages: number = 20,
): PicturebookReviseScope {
  const raw = typeof text === 'string' ? text : '';
  const instruction = raw.trim().slice(0, 600);
  const limit =
    Number.isInteger(maxPages) && maxPages > 0 ? Math.min(maxPages, 200) : 20;
  if (!instruction) {
    return { targets: ['other'], pageNumbers: [], instruction: '' };
  }

  const numToken = '(?:[0-9]+|[零一二两三四五六七八九十百]+)';
  const rangeRe = new RegExp(
    `(?:第\\s*)?(${numToken})\\s*页?\\s*(?:到|至|~|～|-|—|–)\\s*(?:第\\s*)?(${numToken})\\s*页`,
    'g',
  );
  const listRe = new RegExp(
    `((?:第\\s*)?${numToken}(?:\\s*(?:、|,|，|和|及|与|跟)\\s*(?:第\\s*)?${numToken})*)\\s*页`,
    'g',
  );

  const pageSet = new Set<number>();
  let mentionedPageToken = false;

  let match: RegExpExecArray | null;
  while ((match = rangeRe.exec(instruction)) !== null) {
    mentionedPageToken = true;
    const startValue = parsePageToken(match[1]);
    const endValue = parsePageToken(match[2]);
    if (!Number.isFinite(startValue) || !Number.isFinite(endValue)) continue;
    const low = Math.min(startValue, endValue);
    const high = Math.max(startValue, endValue);
    for (let n = low; n <= high; n += 1) {
      if (n >= 1 && n <= limit) pageSet.add(n);
    }
  }
  while ((match = listRe.exec(instruction)) !== null) {
    mentionedPageToken = true;
    const parts = match[1].split(/\s*(?:、|,|，|和|及|与|跟)\s*/);
    for (const part of parts) {
      const cleaned = part.replace(/^第\s*/, '').replace(/\s+/g, '');
      const value = parsePageToken(cleaned);
      if (Number.isFinite(value) && value >= 1 && value <= limit) pageSet.add(value);
    }
  }

  const hasAllPagesKeyword =
    /所有(?:的)?(?:页|页面|文字|正文|台词|对话|句子|插画|插图|画面|内容)|全部(?:的)?(?:页|页面|文字|正文|台词|对话|句子|插画|插图|画面|内容)|每一?页|每页|整本|全书|通篇/.test(
      instruction,
    );
  const hasTitle = /书名|标题|题名/.test(instruction);
  const hasBackcover = /封底|封底寄语|结束语|后记/.test(instruction);
  const hasCover = /封面|书皮/.test(instruction);
  const hasText =
    /文字|正文|排版|句子|语句|措辞|错别字|字词|台词|对话|朗读|拼音|段落/.test(instruction);
  const hasInterior =
    /插画|插图|画面|配图|内页|绘画|构图|镜头|配色|场景/.test(instruction);

  let textWanted = hasText;
  let interiorWanted = hasInterior;
  if (pageSet.size > 0 && !textWanted && !interiorWanted) {
    textWanted = true;
    interiorWanted = true;
  }
  if (hasAllPagesKeyword && (textWanted || interiorWanted)) {
    for (let n = 1; n <= limit; n += 1) pageSet.add(n);
  }

  // 明确提到页码但全部越界时，不把文字/插画范围自动扩散到整本。
  if (mentionedPageToken && pageSet.size === 0 && !hasAllPagesKeyword) {
    textWanted = false;
    interiorWanted = false;
  }

  const flags: Record<PicturebookReviseTarget, boolean> = {
    interior: interiorWanted,
    cover: hasCover,
    backcover: hasBackcover,
    title: hasTitle,
    text: textWanted,
    other: false,
  };
  const targets: PicturebookReviseTarget[] = VALID_TARGETS.filter(
    (key) => key !== 'other' && flags[key],
  );
  if (targets.length === 0) targets.push('other');

  const scope: PicturebookReviseScope = {
    targets,
    pageNumbers: Array.from(pageSet).sort((a, b) => a - b),
    instruction,
  };
  const keepNotes = extractKeepNotes(instruction);
  if (keepNotes) scope.keepNotes = keepNotes;
  return scope;
}

const IMAGE_REQUEST_TIMEOUT_MS = 600000;
const GENERIC_IMAGE_FAILURE = '插画绘制遇到了小状况，已为你保留当前故事和已画好的图片。';

function isValidImageAsset(value: unknown): value is PicturebookImageAsset {
  if (!isPlainObject(value)) return false;
  if (typeof value.dataUri !== 'string' || !/^data:image\/(?:png|jpeg|webp);base64,/i.test(value.dataUri)) {
    return false;
  }
  if (typeof value.hash !== 'string' || !value.hash.trim()) return false;
  if (typeof value.mimeType !== 'string' || !value.mimeType.startsWith('image/')) return false;
  return true;
}

export async function probePicturebookImageStatus(
  endpoint?: string,
  timeoutMs: number = 3000,
): Promise<PicturebookImageStatus | null> {
  const base = resolveEndpoint(endpoint);
  const outcome = await fetchJsonWithTimeout(
    `${base}/api/picturebook/image/status`,
    { method: 'GET', headers: { Accept: 'application/json' } },
    resolveTimeout(timeoutMs, 3000),
  );
  if (outcome.kind !== 'response' || outcome.status < 200 || outcome.status >= 300) return null;
  const data = outcome.data;
  if (!data || data.ok !== true) return null;
  return {
    ok: true,
    enabled: Boolean(data.enabled),
    configured: Boolean(data.configured),
    ready: Boolean(data.ready),
    message: friendlyMessage(
      data.message,
      Boolean(data.enabled) ? '插画绘制服务已就绪。' : '生图功能尚未启用，当前可先生成文字分镜。',
    ),
  };
}

export type PicturebookGenerateImagesResult =
  | { ok: true; draft: PicturebookDraft; summary: string }
  | {
      ok: false;
      error: string;
      disabled?: boolean;
      draft?: PicturebookDraft;
      missingTargets?: string[];
    };

function normalizeMissingTargets(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
    } else if (typeof item === 'number' && Number.isInteger(item) && item >= 1) {
      out.push(String(item));
    }
  }
  return out;
}

function computeImageState(draft: {
  coverImage?: PicturebookImageAsset;
  backCoverImage?: PicturebookImageAsset;
  pages: Array<{ pageNumber: number; imageDataUri?: string }>;
}): {
  missingImageTargets: string[];
  isPlaceholderArt: boolean;
  imageGenerationState: 'idle' | 'partial' | 'complete';
} {
  const missing: string[] = [];
  if (!draft.coverImage?.dataUri) missing.push('cover');
  for (const p of draft.pages) {
    if (!p.imageDataUri) missing.push(String(p.pageNumber));
  }
  if (!draft.backCoverImage?.dataUri) missing.push('backcover');
  const total = draft.pages.length + 2;
  return {
    missingImageTargets: missing,
    isPlaceholderArt: missing.length > 0,
    imageGenerationState:
      missing.length === 0 ? 'complete' : missing.length < total ? 'partial' : 'idle',
  };
}

export interface PicturebookImageProgressSnapshot {
  coverImage?: PicturebookImageAsset;
  backCoverImage?: PicturebookImageAsset;
  pageImages: Record<string, PicturebookImageAsset>;
  missingTargets: string[];
  status?: string;
}

export function mergePicturebookImageProgress(
  draft: PicturebookDraft,
  progress: PicturebookImageProgressSnapshot,
): { draft: PicturebookDraft; addedCount: number; readyCount: number } {
  let addedCount = 0;
  const mergedPages = draft.pages.map((p) => {
    const asset = progress.pageImages[String(p.pageNumber)];
    if (asset && asset.dataUri !== p.imageDataUri) {
      addedCount += 1;
    }
    return asset
      ? { ...p, imageDataUri: asset.dataUri, imageHash: asset.hash, imageStatus: 'ready' as const }
      : p;
  });
  const coverImage = progress.coverImage ?? draft.coverImage;
  if (progress.coverImage && progress.coverImage.dataUri !== draft.coverImage?.dataUri) {
    addedCount += 1;
  }
  const backCoverImage = progress.backCoverImage ?? draft.backCoverImage;
  if (progress.backCoverImage && progress.backCoverImage.dataUri !== draft.backCoverImage?.dataUri) {
    addedCount += 1;
  }
  const state = computeImageState({ coverImage, backCoverImage, pages: mergedPages });
  const totalCount = mergedPages.length + 2;
  const readyCount = totalCount - state.missingImageTargets.length;
  const mergedDraft: PicturebookDraft = {
    ...draft,
    coverImage,
    backCoverImage,
    pages: mergedPages,
    isPlaceholderArt: state.isPlaceholderArt,
    imageGenerationState: state.imageGenerationState,
    missingImageTargets: state.missingImageTargets,
    updatedAt: new Date().toISOString(),
  };
  return { draft: mergedDraft, addedCount, readyCount };
}

export async function fetchPicturebookImageProgress(
  bookId: string,
  endpoint?: string,
  timeoutMs: number = 4000,
): Promise<PicturebookImageProgressSnapshot | null> {
  if (typeof bookId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(bookId.trim())) return null;
  const base = resolveEndpoint(endpoint);
  const outcome = await fetchJsonWithTimeout(
    `${base}/api/picturebook/image/progress?bookId=${encodeURIComponent(bookId.trim())}`,
    { method: 'GET', headers: { Accept: 'application/json' } },
    resolveTimeout(timeoutMs, 4000),
  );
  if (outcome.kind !== 'response' || outcome.status < 200 || outcome.status >= 300) return null;
  const data = outcome.data;
  if (!data || data.ok !== true) return null;
  const pageImages: Record<string, PicturebookImageAsset> = {};
  if (isPlainObject(data.pageImages)) {
    for (const [k, v] of Object.entries(data.pageImages)) {
      if (isValidImageAsset(v)) pageImages[k] = v;
    }
  }
  return {
    coverImage: isValidImageAsset(data.coverImage) ? data.coverImage : undefined,
    backCoverImage: isValidImageAsset(data.backCoverImage) ? data.backCoverImage : undefined,
    pageImages,
    missingTargets: normalizeMissingTargets(data.missingTargets),
    status: typeof data.status === 'string' ? data.status : undefined,
  };
}

export async function generatePicturebookImages(
  draft: PicturebookDraft,
  options: { retryMissingOnly?: boolean; endpoint?: string; timeoutMs?: number } = {},
): Promise<PicturebookGenerateImagesResult> {
  if (!isUsableDraft(draft)) {
    return { ok: false, error: '故事内容还不完整，请先生成故事再画插画。' };
  }
  const base = resolveEndpoint(options.endpoint);
  let baseDraft = draft;
  let effectiveRetryMissingOnly = Boolean(options.retryMissingOnly);

  // 若先前因断线/重启中断，服务端断点目录里可能已经存好前几张成图；
  // 先查一次已有进度并自动续画缺页，避免重复重画已完成的页面。
  if (!effectiveRetryMissingOnly) {
    const existing = await fetchPicturebookImageProgress(draft.id, base).catch(() => null);
    if (existing) {
      const merged = mergePicturebookImageProgress(draft, existing);
      if (merged.readyCount > 0) {
        baseDraft = merged.draft;
        if (merged.draft.imageGenerationState === 'complete') {
          return {
            ok: true,
            draft: merged.draft,
            summary: `已从刚才的创作中找回《${safeTitleForSummary(merged.draft)}》全部插画！`,
          };
        }
        effectiveRetryMissingOnly = true;
      }
    }
  }

  const outcome = await fetchJsonWithTimeout(
    `${base}/api/picturebook/image/generate-book`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        draft,
        retryMissingOnly: effectiveRetryMissingOnly,
      }),
    },
    resolveTimeout(options.timeoutMs, IMAGE_REQUEST_TIMEOUT_MS),
  );
  if (outcome.kind !== 'response') {
    // 超时或断线时优先从后端持久化进度取回已画好的页面，避免丢失或重复生图
    const recovered = await fetchPicturebookImageProgress(draft.id, base).catch(() => null);
    if (recovered) {
      const { draft: mergedDraft } = mergePicturebookImageProgress(baseDraft, recovered);
      const recoveredDraft: PicturebookDraft = {
        ...mergedDraft,
        imageGenerationState:
          mergedDraft.missingImageTargets && mergedDraft.missingImageTargets.length === 0
            ? 'complete'
            : mergedDraft.imageGenerationState === 'partial'
              ? 'partial'
              : 'error',
      };
      if (!recoveredDraft.missingImageTargets || recoveredDraft.missingImageTargets.length === 0) {
        return {
          ok: true,
          draft: recoveredDraft,
          summary: `已从刚才的创作中找回《${safeTitleForSummary(recoveredDraft)}》全部插画！`,
        };
      }
      return {
        ok: false,
        error: '刚才画画等待超时了，已帮你找回已经画好的图片，点「补齐缺页」只会补剩下的页面。',
        draft: recoveredDraft,
        missingTargets: recoveredDraft.missingImageTargets,
      };
    }
    return {
      ok: false,
      error: errorFromOutcome(outcome, GENERIC_IMAGE_FAILURE),
      ...(baseDraft !== draft ? { draft: baseDraft, missingTargets: baseDraft.missingImageTargets } : {}),
    };
  }
  const data = outcome.data;
  const disabled = data?.code === 'IMAGE_MCP_DISABLED' || outcome.status === 503;

  // 合并服务端已完成的图像，绝不丢弃任何已画好的页面
  const mergedPages = baseDraft.pages.map((p) => {
    const rawMap = isPlainObject(data?.pageImages) ? data!.pageImages : null;
    const item = rawMap ? rawMap[String(p.pageNumber)] : undefined;
    if (isValidImageAsset(item)) {
      return { ...p, imageDataUri: item.dataUri, imageHash: item.hash, imageStatus: 'ready' as const };
    }
    return p;
  });
  const coverImage = isValidImageAsset(data?.coverImage) ? data!.coverImage : baseDraft.coverImage;
  const backCoverImage = isValidImageAsset(data?.backCoverImage) ? data!.backCoverImage : baseDraft.backCoverImage;
  const computedAfter = computeImageState({ coverImage, backCoverImage, pages: mergedPages });
  const responseMissing = normalizeMissingTargets(data?.missingTargets);
  const missingTargets = responseMissing.length > 0 ? responseMissing : computedAfter.missingImageTargets;

  if (outcome.status < 200 || outcome.status >= 300 || !data || data.ok !== true || data.status !== 'complete') {
    const partialDraft: PicturebookDraft = {
      ...baseDraft,
      coverImage,
      backCoverImage,
      pages: mergedPages,
      isPlaceholderArt: !(coverImage && backCoverImage && mergedPages.every((p) => Boolean(p.imageDataUri))),
      imageGenerationState: disabled
        ? 'disabled'
        : missingTargets.length > 0 && missingTargets.length < baseDraft.pages.length + 2
          ? 'partial'
          : 'error',
      missingImageTargets: missingTargets,
      updatedAt: new Date().toISOString(),
    };
    return {
      ok: false,
      error: disabled
        ? '生图功能尚未启用，已为你保留当前故事和已生成的图片。'
        : errorFromOutcome(outcome, GENERIC_IMAGE_FAILURE),
      disabled,
      draft: partialDraft,
      missingTargets,
    };
  }

  const completeDraft: PicturebookDraft = {
    ...baseDraft,
    coverImage,
    backCoverImage,
    pages: mergedPages,
    isPlaceholderArt: false,
    imageGenerationState: 'complete',
    missingImageTargets: [],
    updatedAt: new Date().toISOString(),
  };
  return {
    ok: true,
    draft: completeDraft,
    summary: friendlyMessage(data.summary, `已为《${safeTitleForSummary(completeDraft)}》画好全部插画！`),
  };
}

export type PicturebookRedrawResult =
  | { ok: true; draft: PicturebookDraft; summary: string }
  | { ok: false; error: string; disabled?: boolean };

export async function redrawPicturebookImagePage(
  draft: PicturebookDraft,
  target: 'cover' | 'backcover' | number,
  instruction?: string,
  options: { endpoint?: string; timeoutMs?: number } = {},
): Promise<PicturebookRedrawResult> {
  if (!isUsableDraft(draft)) {
    return { ok: false, error: '故事内容还不完整，请先生成故事再重画插画。' };
  }
  const base = resolveEndpoint(options.endpoint);
  const outcome = await fetchJsonWithTimeout(
    `${base}/api/picturebook/image/redraw-page`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        draft,
        target,
        instruction: typeof instruction === 'string' && instruction.trim() ? instruction.trim().slice(0, 600) : undefined,
      }),
    },
    resolveTimeout(options.timeoutMs, IMAGE_REQUEST_TIMEOUT_MS),
  );
  if (outcome.kind !== 'response') {
    return { ok: false, error: errorFromOutcome(outcome, GENERIC_IMAGE_FAILURE) };
  }
  const data = outcome.data;
  const disabled = data?.code === 'IMAGE_MCP_DISABLED' || outcome.status === 503;
  if (outcome.status < 200 || outcome.status >= 300 || !data || data.ok !== true || !isValidImageAsset(data.image)) {
    return {
      ok: false,
      error: disabled
        ? '生图功能尚未启用，原图和文字都为你保留好了。'
        : errorFromOutcome(outcome, GENERIC_IMAGE_FAILURE),
      disabled,
    };
  }
  const asset = data.image;
  const nextCover = target === 'cover' ? asset : draft.coverImage;
  const nextBack = target === 'backcover' ? asset : draft.backCoverImage;
  const nextPages =
    typeof target === 'number'
      ? draft.pages.map((p) =>
          p.pageNumber === target
            ? { ...p, imageDataUri: asset.dataUri, imageHash: asset.hash, imageStatus: 'ready' as const }
            : p,
        )
      : draft.pages;
  const state = computeImageState({
    coverImage: nextCover,
    backCoverImage: nextBack,
    pages: nextPages,
  });
  const nextDraft: PicturebookDraft = {
    ...draft,
    coverImage: nextCover,
    backCoverImage: nextBack,
    pages: nextPages,
    isPlaceholderArt: state.isPlaceholderArt,
    imageGenerationState: state.imageGenerationState,
    missingImageTargets: state.missingImageTargets,
    updatedAt: new Date().toISOString(),
  };
  return {
    ok: true,
    draft: nextDraft,
    summary: friendlyMessage(
      data.summary,
      target === 'cover'
        ? '封面插画已经重新画好，其他页面保持原样！'
        : target === 'backcover'
          ? '封底插画已经重新画好，其他页面保持原样！'
          : `第 ${target} 页插画已经重新画好，其他页面保持原样！`,
    ),
  };
}
