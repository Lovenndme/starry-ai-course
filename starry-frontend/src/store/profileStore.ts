import type { WorkKind, WorkOptions } from '../domain/freeCreateWorks';
import { listFilmCatalog } from '../lib/animation/storage.ts';
import { readProgress, readWorks, type SavedWork } from './freeCreateStore.ts';

/**
 * 09 个人中心 · 本地数据读取（纯函数为主，不碰 DOM）。
 *   - 课程进度：复用 07 的 starry_course_progress。
 *   - 已生效伙伴：06「设定好了，去搭空间」提交后写入 starry_partner_applied（与草稿分离）。
 *   - 课程档案：各课课堂写入 starry_lesson_archive（草稿与已保存作品）。
 *   - 第 3 课的动画：读动画目录（src/lib/animation/storage.ts）。
 *   - 自由创作作品：复用 07 的 starry_free_create_works。
 * 读不到或格式不对时回落到 V7 定稿的默认内容。
 */
export const PROFILE_KEYS = {
  partnerApplied: 'starry_partner_applied',
  lessonArchive: 'starry_lesson_archive',
  picturebookCatalog: 'starry_picturebook_catalog_v1',
} as const;

export interface AppliedPartner {
  name: string;
  personality: string;
  speakingStyle: string;
}

export const DEFAULT_PARTNER: AppliedPartner = { name: '小蓝', personality: '好奇', speakingStyle: '爱说短句' };

export type LessonNo = 1 | 2 | 3 | 4 | 5;

export const LESSON_NAMES: Record<LessonNo, string> = {
  1: '灵感启航',
  2: '创想画室',
  3: '造梦片场',
  4: '逻辑工坊',
  5: '未来创客',
};

export interface LessonArchiveEntry {
  lesson: LessonNo;
  status: 'draft' | 'saved';
  title: string;
  /** 草稿：做到第几步 */
  step?: number;
  /** 草稿：最近保存的内容说明 */
  note?: string;
  /** 已保存：第几版 */
  version?: number;
  /** 已保存：作品形态，如「个人太空网页」 */
  form?: string;
  /** 第 2 课原创绘本 IndexedDB 主键与稳定资产引用 ID（供第 3 课只读引用） */
  picturebookId?: string;
  sourceArtifactId?: string;
  /** 第 3 课存过的动画：编号和存的时候截下的一幕 */
  filmId?: string;
  picture?: string;
  kind: WorkKind;
  options: WorkOptions;
  prompt: string;
  savedAt: number;
}

const BASE_OPTIONS: WorkOptions = { theme: 'default', stars: false, extra: false };

/** 首次使用时的课程档案（2026-12-13 第 3 课已对调为「造梦片场」）。 */
export const SEED_LESSON_ARCHIVE: LessonArchiveEntry[] = [
  {
    lesson: 3,
    status: 'draft',
    title: '会飞的小蓝动画',
    step: 2,
    note: '已保存分镜脚本',
    kind: 'generic',
    options: BASE_OPTIONS,
    prompt: '会飞的小蓝动画',
    savedAt: 3,
  },
  {
    lesson: 1,
    status: 'saved',
    title: '喵喵的太空画廊',
    version: 2,
    form: '个人太空网页',
    kind: 'generic',
    options: BASE_OPTIONS,
    prompt: '喵喵的太空画廊',
    savedAt: 1,
  },
  {
    lesson: 2,
    status: 'saved',
    title: '月球甜品屋',
    version: 1,
    form: '太空绘本网页',
    kind: 'dessert',
    options: BASE_OPTIONS,
    prompt: '讲个会动的太空甜品店故事',
    savedAt: 2,
  },
];

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' ? Array.from(v.trim()).slice(0, max).join('') : '';
}

export function parsePartner(raw: string | null): AppliedPartner {
  if (raw === null) return DEFAULT_PARTNER;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const name = cleanText(v?.name, 6);
    const personality = cleanText(v?.personality, 10);
    const speakingStyle = cleanText(v?.speakingStyle, 12);
    if (!name || !personality || !speakingStyle) return DEFAULT_PARTNER;
    return { name, personality, speakingStyle };
  } catch {
    return DEFAULT_PARTNER;
  }
}

export function readAppliedPartner(): AppliedPartner {
  return parsePartner(safeGet(PROFILE_KEYS.partnerApplied));
}

const KINDS: WorkKind[] = ['pizza', 'dino', 'dessert', 'generic'];

function isLessonEntry(v: unknown): v is LessonArchiveEntry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.lesson === 'number' &&
    e.lesson >= 1 &&
    e.lesson <= 5 &&
    (e.status === 'draft' || e.status === 'saved') &&
    typeof e.title === 'string' &&
    e.title.trim() !== '' &&
    KINDS.includes(e.kind as WorkKind) &&
    typeof e.options === 'object' &&
    e.options !== null &&
    typeof e.savedAt === 'number'
  );
}

export function parseLessonArchive(raw: string | null): LessonArchiveEntry[] {
  if (raw === null) return SEED_LESSON_ARCHIVE;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return SEED_LESSON_ARCHIVE;
    return parsed.filter(isLessonEntry).map((e) => ({ ...e, prompt: typeof e.prompt === 'string' ? e.prompt : e.title }));
  } catch {
    return SEED_LESSON_ARCHIVE;
  }
}

/* ---------- 档案卡片视图模型 ---------- */

export type ChipTone = 'violet' | 'sky' | 'amber' | 'mint' | 'coral' | 'free';

export interface ArchiveCard {
  id: string;
  source: 'lesson' | 'free';
  status: 'draft' | 'saved';
  chip: string;
  chipTone: ChipTone;
  title: string;
  meta: string;
  kind: WorkKind;
  options: WorkOptions;
  prompt: string;
  cover: CoverName;
  lesson?: LessonNo;
  picturebookId?: string;
  sourceArtifactId?: string;
  filmId?: string;
  picture?: string;
}

export type CoverName = 'film' | 'rocket' | 'gallery' | 'dessert' | 'pizza' | 'dino' | 'generic';

const LESSON_TONE: Record<LessonNo, ChipTone> = { 1: 'sky', 2: 'amber', 3: 'violet', 4: 'coral', 5: 'mint' };

const KIND_FORM: Record<WorkKind, string> = {
  pizza: '互动网页',
  dino: '小游戏',
  dessert: '动画故事',
  generic: '创意网页',
};

function lessonCover(e: LessonArchiveEntry): CoverName {
  if (e.lesson === 3) return 'film';
  if (e.lesson === 4) return 'rocket';
  if (e.lesson === 1) return 'gallery';
  if (e.kind === 'generic') return e.lesson === 2 ? 'dessert' : 'generic';
  return e.kind;
}

function titleKey(t: string): string {
  return t.replace(/[\s《》]/g, '');
}

/**
 * 合并课程档案与自由创作作品：
 *   先列进行中的草稿（按保存时间倒序），再列各课已保存作品（按课次），最后列自由创作作品（按保存时间倒序）。
 *   自由创作列表里与课程作品同名的条目（07 示例作品）只显示一次，以课程档案为准。
 */
export function buildArchiveCards(lessons: LessonArchiveEntry[], freeWorks: SavedWork[]): ArchiveCard[] {
  const drafts = lessons.filter((e) => e.status === 'draft').sort((a, b) => b.savedAt - a.savedAt);
  const saved = lessons.filter((e) => e.status === 'saved').sort((a, b) => a.lesson - b.lesson || b.savedAt - a.savedAt);
  const lessonTitles = new Set(lessons.map((e) => titleKey(e.title)));

  const toCard = (e: LessonArchiveEntry, i: number): ArchiveCard => ({
    id: e.picturebookId ? `pb-${e.picturebookId}` : (e.filmId ?? `lesson-${e.lesson}-${e.status}-${i}`),
    source: 'lesson',
    status: e.status,
    chip: `第 ${e.lesson} 课 · ${LESSON_NAMES[e.lesson]}`,
    chipTone: LESSON_TONE[e.lesson],
    title: e.title,
    meta:
      e.status === 'draft'
        ? [`做到第 ${Math.max(1, Math.round(e.step ?? 1))} 步`, e.note].filter(Boolean).join(' · ')
        : [`第 ${Math.max(1, Math.round(e.version ?? 1))} 版`, e.form || KIND_FORM[e.kind]].join(' · '),
    kind: e.kind,
    options: e.options,
    prompt: e.prompt,
    cover: lessonCover(e),
    lesson: e.lesson,
    picturebookId: e.picturebookId,
    sourceArtifactId: e.sourceArtifactId,
    filmId: e.filmId,
    picture: e.picture,
  });

  const free: ArchiveCard[] = freeWorks
    .filter((w) => !lessonTitles.has(titleKey(w.title)))
    .sort((a, b) => b.savedAt - a.savedAt)
    .map((w) => ({
      id: `free-${w.id}`,
      source: 'free',
      status: 'saved',
      chip: '自由创作',
      chipTone: 'free',
      title: w.title,
      meta: `最新版 · ${KIND_FORM[w.kind]}`,
      kind: w.kind,
      options: w.options,
      prompt: w.prompt,
      cover: w.kind,
    }));

  return [...drafts.map(toCard), ...saved.map((e, i) => toCard(e, i + drafts.length)), ...free];
}

export interface ProfileSnapshot {
  progress: number;
  partner: AppliedPartner;
  cards: ArchiveCard[];
}

interface RawPicturebookCatalogItem {
  id: string;
  sourceArtifactId: string;
  title: string;
  authorNickname?: string;
  styleLabel?: string;
  pageCount?: number;
  version?: number;
  status?: 'draft' | 'saved';
  synopsis?: string;
  updatedAt?: string;
}

function readPicturebookEntriesFromCatalog(raw: string | null): LessonArchiveEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: LessonArchiveEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const e = item as Partial<RawPicturebookCatalogItem>;
      if (typeof e.id !== 'string' || !e.id.trim()) continue;
      if (typeof e.title !== 'string' || !e.title.trim()) continue;
      const ts = typeof e.updatedAt === 'string' ? Date.parse(e.updatedAt) : Date.now();
      const pages = typeof e.pageCount === 'number' && e.pageCount > 0 ? e.pageCount : 8;
      out.push({
        lesson: 2,
        status: e.status === 'draft' ? 'draft' : 'saved',
        title: e.title.trim(),
        version: typeof e.version === 'number' && e.version >= 1 ? Math.round(e.version) : 1,
        form: `原创绘本 · ${pages}页`,
        note: e.styleLabel ? `${e.styleLabel} · ${pages}页` : `${pages}页绘本`,
        picturebookId: e.id.trim(),
        sourceArtifactId: typeof e.sourceArtifactId === 'string' ? e.sourceArtifactId : undefined,
        kind: 'dessert',
        options: BASE_OPTIONS,
        prompt: typeof e.synopsis === 'string' && e.synopsis.trim() ? e.synopsis.trim() : e.title.trim(),
        savedAt: Number.isFinite(ts) ? ts : Date.now(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function readFilmEntries(): LessonArchiveEntry[] {
  return listFilmCatalog().map((film) => ({
    lesson: 3,
    status: 'saved',
    title: film.title,
    version: film.version,
    form: `动画 · ${Math.round(film.seconds)} 秒`,
    filmId: film.id,
    picture: film.cover,
    kind: 'generic',
    options: BASE_OPTIONS,
    prompt: film.title,
    savedAt: Date.parse(film.updatedAt) || 0,
  }));
}

export function readProfileSnapshot(): ProfileSnapshot {
  const baseLessons = parseLessonArchive(safeGet(PROFILE_KEYS.lessonArchive));
  const pbLessons = readPicturebookEntriesFromCatalog(safeGet(PROFILE_KEYS.picturebookCatalog));
  const existingPbIds = new Set(baseLessons.map((e) => e.picturebookId).filter(Boolean));
  const films = readFilmEntries();
  const merged = [
    // 有了自己拍的动画，第 3 课的示例草稿就让位
    ...baseLessons.filter((e) => films.length === 0 || e.lesson !== 3 || e.status !== 'draft'),
    ...pbLessons.filter((e) => !e.picturebookId || !existingPbIds.has(e.picturebookId)),
    ...films,
  ];
  return {
    progress: readProgress(),
    partner: readAppliedPartner(),
    cards: buildArchiveCards(merged, readWorks()),
  };
}

/** 继续创作：按课次跳回对应课堂。 */
export function continueRoute(lesson: LessonNo | undefined, picturebookId?: string): string {
  if (lesson === 3) return '#lesson3-studio';
  if (lesson === 2) {
    return picturebookId
      ? `#lesson2-studio?draft=${encodeURIComponent(picturebookId)}`
      : '#lesson2-studio';
  }
  if (lesson === 1) return '#4';
  return '#2';
}

/** 重置全部本地演示状态（并入 09 个人中心）。 */
export function resetAllExperience(): void {
  const keys = [
    'starry_course_progress',
    'starry_free_create_intro_played',
    'starry_free_create_works',
    PROFILE_KEYS.partnerApplied,
    PROFILE_KEYS.lessonArchive,
  ];
  for (const k of keys) {
    try {
      window.localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
  window.dispatchEvent(new CustomEvent('starry:sync'));
}
