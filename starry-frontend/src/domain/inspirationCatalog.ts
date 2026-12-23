/**
 * 「灵感启航」模板目录逻辑（纯数据转换，不依赖 DOM / 样式 / 页面组件）。
 *
 * 数据真源：src/data/inspiration/catalog.json（4 个主题架构 × 每架构 4 张模板 = 16 张）
 * 与 references.json（16 条参考案例，供提示词生成使用）。
 */
import catalogJson from '../data/inspiration/catalog.json' with { type: 'json' };
import referencesJson from '../data/inspiration/references.json' with { type: 'json' };
import { buildPrompt } from '../lib/inspiration/prompt-builder.origin.mjs';
import type { PromptInput, PromptReference } from '../lib/inspiration/prompt-builder.origin.mjs';

export const INSPIRATION_ARCH_IDS = ['A01', 'A02', 'A03', 'A04'] as const;
export type ArchId = (typeof INSPIRATION_ARCH_IDS)[number];

export interface InspirationArch {
  id: ArchId;
  title: string;
  sub: string;
  tint: string;
  color: string;
  description: string;
}

export interface InspirationRuntime {
  hasOriginalDownload: boolean;
  originalDownloadName: string | null;
  cpuFallback: boolean;
  webgl2Precheck: boolean;
  requiresWebGL2: boolean;
}

export interface InspirationTemplate {
  id: string;
  arch: ArchId;
  archTitle: string;
  no: string;
  name: string;
  desc: string;
  tags: string[];
  style: string;
  ref: string;
  help: string;
  coverTitle: string;
  coverSub: string;
  coverColor: string;
  runtime: InspirationRuntime;
  bytes: number;
  sha256: string;
  dir: string;
  template: string;
  meta: string;
  cover: string;
}

export interface InspirationReference {
  id: string;
  name: string;
  arch: ArchId;
  ref: string;
}

export interface InspirationArchGroup extends InspirationArch {
  templates: InspirationTemplate[];
}

interface RawCatalog {
  schema: string;
  architectures: InspirationArch[];
  templates: Array<Omit<InspirationTemplate, 'arch'> & { arch: string }>;
}

interface RawReferences {
  schema: string;
  references: Array<Omit<InspirationReference, 'arch'> & { arch: string }>;
}

const rawCatalog = catalogJson as unknown as RawCatalog;
const rawReferences = referencesJson as unknown as RawReferences;

function isArchId(value: unknown): value is ArchId {
  return typeof value === 'string' && (INSPIRATION_ARCH_IDS as readonly string[]).includes(value);
}

function normalizeArchId(value: unknown): ArchId | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  return isArchId(upper) ? upper : null;
}

function freezeTemplate(template: InspirationTemplate): InspirationTemplate {
  Object.freeze(template.tags);
  Object.freeze(template.runtime);
  return Object.freeze(template);
}

/** 4 个主题架构（A01 / A02 / A03 / A04），保持 catalog.json 顺序。 */
export const INSPIRATION_ARCHS: readonly InspirationArch[] = Object.freeze(
  rawCatalog.architectures
    .filter((arch) => isArchId(arch.id))
    .map((arch) => Object.freeze({ ...arch })),
);

/** 16 张模板卡（保持 catalog.json 顺序）。 */
export const INSPIRATION_TEMPLATES: readonly InspirationTemplate[] = Object.freeze(
  rawCatalog.templates
    .filter((template) => isArchId(template.arch))
    .map((template) =>
      freezeTemplate({
        ...template,
        arch: template.arch as ArchId,
      }),
    ),
);

/** 16 条参考案例映射（保持 references.json 顺序）。 */
export const INSPIRATION_REFERENCES: readonly InspirationReference[] = Object.freeze(
  rawReferences.references
    .filter((reference) => isArchId(reference.arch))
    .map((reference) =>
      Object.freeze({
        ...reference,
        arch: reference.arch as ArchId,
      }),
    ),
);

/** 4 大主题分组：每组精确 4 张卡，共 16 模板。 */
export const INSPIRATION_ARCH_GROUPS: readonly InspirationArchGroup[] = Object.freeze(
  INSPIRATION_ARCH_IDS.map((archId) => {
    const arch =
      INSPIRATION_ARCHS.find((item) => item.id === archId) ??
      Object.freeze({
        id: archId,
        title: '',
        sub: '',
        tint: '',
        color: '',
        description: '',
      });
    return Object.freeze({
      ...arch,
      templates: Object.freeze(
        INSPIRATION_TEMPLATES.filter((template) => template.arch === archId),
      ) as InspirationTemplate[],
    });
  }),
);

const TEMPLATE_BY_ID: ReadonlyMap<string, InspirationTemplate> = new Map(
  INSPIRATION_TEMPLATES.map((template) => [template.id, template]),
);

const REFERENCE_BY_ID: ReadonlyMap<string, InspirationReference> = new Map(
  INSPIRATION_REFERENCES.map((reference) => [reference.id, reference]),
);

/** 旧 4 主题 id → 新模板 id 兼容映射。 */
export const LEGACY_INSPIRATION_ID_MAP: Readonly<Record<string, string>> = Object.freeze({
  'space-gallery': 'galaxy',
  'dream-city': 'city',
  'star-farm': 'farm',
  'fantasy-forest': 'magic',
});

/** 未知 / 非法旧 id 的默认模板。 */
export const DEFAULT_INSPIRATION_ID = 'hand';

/** 课堂首句灵感提示词最大字数（按 Unicode 字符数计）。 */
export const STARTER_PROMPT_MAX_LENGTH = 220;

/** 取主题架构在 4 组中的序号（0..3）；非法输入返回 -1。 */
export function getArchIndex(archId: unknown): number {
  const normalized = normalizeArchId(archId);
  if (!normalized) return -1;
  return INSPIRATION_ARCH_IDS.indexOf(normalized);
}

/**
 * 分组循环切换：在 A01 → A02 → A03 → A04 → A01 之间循环。
 * - step 默认 1（下一组），负数表示上一组，支持跨多组循环；
 * - 非有限数字的 step 按 1 处理；
 * - 当前架构非法时兜底返回 A01。
 */
export function getAdjacentArchId(currentArchId: unknown, step: number = 1): ArchId {
  const currentIndex = getArchIndex(currentArchId);
  if (currentIndex < 0) return INSPIRATION_ARCH_IDS[0];
  const total = INSPIRATION_ARCH_IDS.length;
  const offset =
    typeof step === 'number' && Number.isFinite(step) ? Math.trunc(step) : 1;
  const nextIndex = (((currentIndex + offset) % total) + total) % total;
  return INSPIRATION_ARCH_IDS[nextIndex];
}

/** 取某主题架构下的 4 张模板卡（返回新数组）；非法架构返回空数组。 */
export function getTemplatesByArch(archId: unknown): InspirationTemplate[] {
  const normalized = normalizeArchId(archId);
  if (!normalized) return [];
  return INSPIRATION_TEMPLATES.filter((template) => template.arch === normalized);
}

/** 按模板 id 查找模板；不存在或非法输入返回 null。 */
export function getTemplateById(templateId: unknown): InspirationTemplate | null {
  if (typeof templateId !== 'string') return null;
  const normalized = templateId.trim().toLowerCase();
  if (!normalized) return null;
  return TEMPLATE_BY_ID.get(normalized) ?? null;
}

/**
 * 把旧 4 主题 id 或当前模板 id 解析为当前模板 id。
 * 旧映射：space-gallery→galaxy、dream-city→city、star-farm→farm、fantasy-forest→magic；
 * 当前模板 id 原样通过；其余一律回退 hand。
 */
export function resolveInspirationId(id: unknown): string {
  if (typeof id !== 'string') return DEFAULT_INSPIRATION_ID;
  const normalized = id.trim().toLowerCase();
  if (!normalized) return DEFAULT_INSPIRATION_ID;
  const legacyMapped = LEGACY_INSPIRATION_ID_MAP[normalized];
  if (legacyMapped) return legacyMapped;
  if (TEMPLATE_BY_ID.has(normalized)) return normalized;
  return DEFAULT_INSPIRATION_ID;
}

/** 取模板对应的参考案例（references.json）；模板不存在返回 null。 */
export function getTemplateReference(templateId: unknown): InspirationReference | null {
  const resolvedId = resolveInspirationId(templateId);
  const reference = REFERENCE_BY_ID.get(resolvedId);
  if (reference) return reference;
  const template = TEMPLATE_BY_ID.get(resolvedId);
  if (!template) return null;
  return {
    id: template.id,
    name: template.name,
    arch: template.arch,
    ref: template.ref,
  };
}

function safeDecodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function normalizeBaseUrl(baseUrl: unknown): string | null {
  if (baseUrl === undefined || baseUrl === null || baseUrl === '') return '/';
  if (typeof baseUrl !== 'string') return null;
  const raw = baseUrl.trim();
  if (raw === '') return '/';
  if (raw.includes('\\') || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  if (raw.includes('?') || raw.includes('#')) return null;

  const isHttp = /^https?:\/\//i.test(raw);
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) && !isHttp) return null;
  if (!isHttp && raw.startsWith('//')) return null;

  const segments = raw.split('/');
  for (const segment of segments) {
    const decoded = safeDecodeSegment(segment);
    if (decoded === null) return null;
    if (decoded === '..') return null;
    if (/[\u0000-\u001f\u007f]/.test(decoded)) return null;
  }

  if (raw === '.' || raw === './') return './';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

function sanitizeRelativePath(relPath: unknown): string | null {
  if (typeof relPath !== 'string') return null;
  const raw = relPath.trim();
  if (raw === '') return null;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  if (raw.includes('\\') || raw.includes('?') || raw.includes('#')) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) return null;
  if (raw.startsWith('/')) return null;

  const segments: string[] = [];
  for (const segment of raw.split('/')) {
    if (segment === '' || segment === '.') continue;
    const decoded = safeDecodeSegment(segment);
    if (decoded === null) return null;
    if (decoded === '' || decoded === '.' || decoded === '..') return null;
    if (decoded.includes('/') || decoded.includes('\\')) return null;
    if (/[\u0000-\u001f\u007f]/.test(decoded)) return null;
    segments.push(encodeURIComponent(decoded));
  }
  if (segments.length === 0) return null;
  return segments.join('/');
}

/**
 * 安全拼接模板资源相对路径与基址（如 import.meta.env.BASE_URL）。
 * 拒绝绝对路径、协议地址、协议相对地址、反斜杠、query/hash、控制字符与
 * `..`（含百分号编码绕过）路径穿越；非法输入返回空串。
 */
export function resolveTemplateAssetUrl(relPath: unknown, baseUrl: unknown = '/'): string {
  const safePath = sanitizeRelativePath(relPath);
  if (safePath === null) return '';
  const safeBase = normalizeBaseUrl(baseUrl);
  if (safeBase === null) return '';
  return safeBase + safePath;
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function truncateChars(text: string, maxChars: number): string {
  if (maxChars <= 0) return '';
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  return `${chars.slice(0, maxChars - 1).join('')}…`;
}

function ensureSentenceEnd(text: string): string {
  if (!text) return '';
  return /[。！？!?….，、；：]$/.test(text) ? text : `${text}。`;
}

export interface StarterPromptOptions {
  /** 学生昵称（可选，最多 24 字）。 */
  nickname?: string;
  /** 学生自己的想法（可选，超出上限时截断）。 */
  idea?: string;
  /** 最大字数；始终不超过 220，默认 220。 */
  maxLength?: number;
}

function resolveTemplate(templateOrId: unknown): InspirationTemplate {
  if (typeof templateOrId === 'string') {
    const resolvedId = resolveInspirationId(templateOrId);
    const template = TEMPLATE_BY_ID.get(resolvedId);
    if (template) return template;
  } else if (templateOrId && typeof templateOrId === 'object') {
    const candidate = templateOrId as Partial<InspirationTemplate>;
    if (typeof candidate.id === 'string') {
      const found = getTemplateById(candidate.id);
      if (found) return found;
    }
    const arch = normalizeArchId(candidate.arch);
    if (typeof candidate.name === 'string' && candidate.name.trim() !== '' && arch) {
      const fallback = TEMPLATE_BY_ID.get(DEFAULT_INSPIRATION_ID)!;
      return {
        ...fallback,
        ...candidate,
        id: typeof candidate.id === 'string' && candidate.id ? candidate.id : fallback.id,
        arch,
        archTitle: readText(candidate.archTitle) || fallback.archTitle,
        name: readText(candidate.name),
        desc: readText(candidate.desc) || fallback.desc,
        style: readText(candidate.style) || fallback.style,
        help: readText(candidate.help) || fallback.help,
      };
    }
  }
  return TEMPLATE_BY_ID.get(DEFAULT_INSPIRATION_ID)!;
}

/**
 * 生成课堂首句灵感提示词：用所选模板的中文主题描述、美术风格与互动玩法，
 * 给学生一句可直接对 AI 说的开场灵感。始终 ≤ 220 个字符。
 */
export function buildTemplateStarterPrompt(
  templateOrId: unknown,
  options: StarterPromptOptions = {},
): string {
  const template = resolveTemplate(templateOrId);
  const opts = options && typeof options === 'object' ? options : {};
  const nickname = Array.from(readText(opts.nickname)).slice(0, 24).join('');
  const idea = readText(opts.idea);

  const parts: string[] = [];
  if (nickname) parts.push(`我是${nickname}。`);
  parts.push(
    `我想做一个「${template.name}」这样的${template.archTitle}：${ensureSentenceEnd(template.desc)}` +
      `请用${template.style}的感觉，陪我做出能亲手操作的互动——${ensureSentenceEnd(template.help)}` +
      '再帮我自由补充世界观和角色吧！',
  );
  if (idea) parts.push(`我的想法：${ensureSentenceEnd(idea)}`);

  const requestedLimit =
    typeof opts.maxLength === 'number' && Number.isFinite(opts.maxLength)
      ? Math.trunc(opts.maxLength)
      : STARTER_PROMPT_MAX_LENGTH;
  const maxLength = Math.max(
    1,
    Math.min(STARTER_PROMPT_MAX_LENGTH, requestedLimit),
  );
  return truncateChars(parts.join(''), maxLength);
}

export type FullSkillPromptInput = Partial<Omit<PromptInput, 'architecture'>> & {
  architecture?: PromptInput['architecture'];
};

/**
 * 组装所选模板的完整 Skill 提示词：以模板的参考案例（references.json）、
 * 创作架构偏好与美术风格作为默认值，其余字段沿用学生填写内容，
 * 最终由 prompt-builder 生成与原页一致的完整提示词。
 * 不修改输入对象；缺少昵称时按原页规则抛出 PromptInputError。
 */
export function buildFullSkillPrompt(
  templateOrId: unknown,
  input: FullSkillPromptInput = {},
): string {
  const template = resolveTemplate(templateOrId);
  const source: FullSkillPromptInput =
    input && typeof input === 'object' ? input : {};
  const reference = getTemplateReference(template.id) ?? {
    id: template.id,
    name: template.name,
    arch: template.arch,
    ref: template.ref,
  };
  const promptInput: PromptInput = {
    nickname: source.nickname,
    grade: source.grade,
    hobbies: source.hobbies,
    hobbiesExtra: source.hobbiesExtra,
    dream: source.dream,
    pet: source.pet,
    world: source.world,
    idea: source.idea,
    architecture: source.architecture ?? template.arch,
    style: source.style || template.style,
    colors: source.colors,
    colorsExtra: source.colorsExtra,
    plays: source.plays,
    extra: source.extra,
  };
  const promptReference: PromptReference = {
    name: reference.name,
    arch: reference.arch,
    ref: reference.ref,
  };
  return buildPrompt(promptInput, promptReference);
}
