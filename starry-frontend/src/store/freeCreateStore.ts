import type { WorkKind, WorkOptions } from '../domain/freeCreateWorks';

/** 本地持久化键：课程进度、07B 首播标记、自由创作作品列表。 */
export const STORAGE_KEYS = {
  progress: 'starry_course_progress',
  introPlayed: 'starry_free_create_intro_played',
  works: 'starry_free_create_works',
} as const;

export const TOTAL_BASE_LESSONS = 4;
export const DEFAULT_PROGRESS = 2;

export interface SavedWork {
  id: string;
  title: string;
  kind: WorkKind;
  options: WorkOptions;
  prompt: string;
  savedAt: number;
}

/** 首次使用时「最近作品」的示例条目（与 07C 定稿文案一致）。 */
export const SEED_WORKS: SavedWork[] = [
  {
    id: 'seed-dessert',
    title: '月球甜品屋',
    kind: 'dessert',
    options: { theme: 'default', stars: false, extra: false },
    prompt: '讲个会动的太空甜品店故事',
    savedAt: 0,
  },
  {
    id: 'seed-gallery',
    title: '喵喵的太空画廊',
    kind: 'generic',
    options: { theme: 'default', stars: false, extra: false },
    prompt: '喵喵的太空画廊',
    savedAt: 1,
  },
];

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* 隐私模式等不可写场景：静默降级为仅本次会话 */
  }
}

export function clampProgress(value: unknown): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_PROGRESS;
  return Math.min(TOTAL_BASE_LESSONS, Math.max(0, n));
}

export function readProgress(): number {
  const raw = safeGet(STORAGE_KEYS.progress);
  return raw === null ? DEFAULT_PROGRESS : clampProgress(raw);
}

export function writeProgress(value: number): void {
  safeSet(STORAGE_KEYS.progress, String(clampProgress(value)));
}

export function readIntroPlayed(): boolean {
  return safeGet(STORAGE_KEYS.introPlayed) === '1';
}

export function writeIntroPlayed(): void {
  safeSet(STORAGE_KEYS.introPlayed, '1');
}

function isSavedWork(v: unknown): v is SavedWork {
  if (!v || typeof v !== 'object') return false;
  const w = v as Record<string, unknown>;
  return (
    typeof w.id === 'string' &&
    typeof w.title === 'string' &&
    (w.kind === 'pizza' || w.kind === 'dino' || w.kind === 'dessert' || w.kind === 'generic') &&
    typeof w.options === 'object' &&
    w.options !== null &&
    typeof w.savedAt === 'number'
  );
}

export function readWorks(): SavedWork[] {
  const raw = safeGet(STORAGE_KEYS.works);
  if (raw === null) return SEED_WORKS.slice().sort((a, b) => b.savedAt - a.savedAt);
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return SEED_WORKS.slice().sort((a, b) => b.savedAt - a.savedAt);
    return parsed.filter(isSavedWork).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return SEED_WORKS.slice().sort((a, b) => b.savedAt - a.savedAt);
  }
}

/** 保存作品：同 id 覆盖，按时间倒序，最多保留 30 件。返回新列表。 */
export function saveWork(work: SavedWork): SavedWork[] {
  const list = readWorks().filter((w) => w.id !== work.id);
  const next = [work, ...list].sort((a, b) => b.savedAt - a.savedAt).slice(0, 30);
  safeSet(STORAGE_KEYS.works, JSON.stringify(next));
  return next;
}

/** 重置演示：清空进度、首播标记与作品列表。 */
export function resetDemo(): void {
  safeSet(STORAGE_KEYS.progress, null);
  safeSet(STORAGE_KEYS.introPlayed, null);
  safeSet(STORAGE_KEYS.works, null);
}

export type FreeCreateView = 'locked' | 'awaken' | 'hub' | 'studio';

export function initialView(progress: number, introPlayed: boolean): FreeCreateView {
  if (progress < TOTAL_BASE_LESSONS) return 'locked';
  return introPlayed ? 'hub' : 'awaken';
}

/**
 * 演示入口（页面不露出任何控件）：
 *   URL 查询 ?progress=0..4 设置课程进度；?demo=reset 清空全部本地记录。
 *   控制台 window.starryDemo.setProgress(4) / .reset()
 */
export function applyDemoQuery(): void {
  const params = new URLSearchParams(window.location.search);
  if (params.get('demo') === 'reset') resetDemo();
  if (params.has('progress')) writeProgress(clampProgress(params.get('progress')));
}

export function installDemoHandle(onChange: () => void): void {
  (window as unknown as { starryDemo: unknown }).starryDemo = {
    setProgress(n: number) {
      writeProgress(n);
      onChange();
    },
    reset() {
      resetDemo();
      onChange();
    },
  };
}
