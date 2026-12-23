import catalogData from '../data/inspiration/catalog.json';

export type RealTemplateId =
  | 'hand'
  | 'pets'
  | 'dino'
  | 'academy'
  | 'room-st07'
  | 'room-ocean'
  | 'room-tree'
  | 'room-invention'
  | 'sail'
  | 'galaxy'
  | 'car'
  | 'sky'
  | 'coast'
  | 'magic'
  | 'city'
  | 'farm';

export type LegacyThemeId = 'space-gallery' | 'dream-city' | 'star-farm' | 'fantasy-forest';
export type CourseThemeId = RealTemplateId | LegacyThemeId;

export type ArchId = 'A01' | 'A02' | 'A03' | 'A04';

export interface TemplateRuntimeMeta {
  hasOriginalDownload: boolean;
  originalDownloadName: string | null;
  cpuFallback: boolean;
  webgl2Precheck: boolean;
  requiresWebGL2: boolean;
}

export interface CourseTheme {
  id: RealTemplateId;
  arch: ArchId;
  archTitle: string;
  no: string;
  name: string;
  isDemo: true;
  demoTitle: string;
  description: string;
  help: string;
  tags: string[];
  style: string;
  ref: string;
  cover: string;
  template: string;
  coverColor: string;
  runtime: TemplateRuntimeMeta;
  prompt: string;
  accent: string;
  deep: string;
  tintBg: string;
  tintBorder: string;
}

export const COURSE_THEME_KEYS = {
  selected: 'starry_selected_theme_v1',
  tried: 'starry_tried_themes_v1',
} as const;

export const LEGACY_THEME_MIGRATION: Record<LegacyThemeId, RealTemplateId> = {
  'space-gallery': 'galaxy',
  'dream-city': 'city',
  'star-farm': 'farm',
  'fantasy-forest': 'magic',
};

const ARCH_PALETTE: Record<ArchId, { accent: string; deep: string; tintBg: string; tintBorder: string }> = {
  A01: { accent: '#C48A1D', deep: '#88651E', tintBg: '#FFF4D6', tintBorder: '#F2D58C' },
  A02: { accent: '#28765A', deep: '#1D5B44', tintBg: '#DEF0E9', tintBorder: '#9FD4C0' },
  A03: { accent: '#2878AA', deep: '#1C5B84', tintBg: '#DFF4FC', tintBorder: '#97D4EE' },
  A04: { accent: '#745AA3', deep: '#574182', tintBg: '#EFE8FC', tintBorder: '#C7B6EC' },
};

export const DEFAULT_COURSE_THEME_ID: RealTemplateId = 'hand';

function makeStarterPrompt(name: string, archTitle: string, desc: string): string {
  const cleanDesc = desc.replace(/。+$/, '');
  const base = `我想参考「${name}」（${archTitle}）做一个属于我的个人 AI 空间：${cleanDesc}，保留有趣互动并加入我的名字和作品展示。`;
  return Array.from(base).slice(0, 220).join('');
}

export const COURSE_THEMES: CourseTheme[] = catalogData.templates.map((t) => {
  const arch = t.arch as ArchId;
  const palette = ARCH_PALETTE[arch] ?? ARCH_PALETTE.A01;
  return {
    id: t.id as RealTemplateId,
    arch,
    archTitle: t.archTitle,
    no: t.no,
    name: t.name,
    isDemo: true,
    demoTitle: `${t.no} · ${t.archTitle}`,
    description: t.desc,
    help: t.help,
    tags: [...t.tags],
    style: t.style,
    ref: t.ref,
    cover: t.cover,
    template: t.template,
    coverColor: t.coverColor,
    runtime: { ...t.runtime },
    prompt: makeStarterPrompt(t.name, t.archTitle, t.desc),
    ...palette,
  };
});

const THEME_MAP = new Map<RealTemplateId, CourseTheme>(COURSE_THEMES.map((t) => [t.id, t]));

export function normalizeCourseThemeId(value: unknown): RealTemplateId | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (THEME_MAP.has(trimmed as RealTemplateId)) {
    return trimmed as RealTemplateId;
  }
  if (trimmed in LEGACY_THEME_MIGRATION) {
    return LEGACY_THEME_MIGRATION[trimmed as LegacyThemeId];
  }
  return null;
}

export function isCourseThemeId(value: unknown): value is CourseThemeId {
  return normalizeCourseThemeId(value) !== null;
}

export function getCourseThemeById(id: unknown): CourseTheme {
  const normalized = normalizeCourseThemeId(id);
  if (normalized) {
    return THEME_MAP.get(normalized)!;
  }
  return THEME_MAP.get(DEFAULT_COURSE_THEME_ID)!;
}

function safeGetItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore storage failures */
  }
}

export function readSelectedThemeId(): RealTemplateId {
  const raw = safeGetItem(COURSE_THEME_KEYS.selected);
  if (!raw) return DEFAULT_COURSE_THEME_ID;
  const trimmed = raw.trim();
  const direct = normalizeCourseThemeId(trimmed);
  if (direct) return direct;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const fromParsed = normalizeCourseThemeId(parsed);
    if (fromParsed) return fromParsed;
    if (parsed && typeof parsed === 'object') {
      const fromObj = normalizeCourseThemeId((parsed as { id?: unknown; themeId?: unknown }).id ?? (parsed as { themeId?: unknown }).themeId);
      if (fromObj) return fromObj;
    }
  } catch {
    /* fallback to default */
  }
  return DEFAULT_COURSE_THEME_ID;
}

export function readSelectedTheme(): CourseTheme {
  return getCourseThemeById(readSelectedThemeId());
}

export function saveSelectedThemeId(id: CourseThemeId): CourseTheme {
  const theme = getCourseThemeById(id);
  safeSetItem(COURSE_THEME_KEYS.selected, theme.id);
  try {
    window.dispatchEvent(new CustomEvent('starry:theme-change', { detail: { theme } }));
    window.dispatchEvent(new CustomEvent('starry:sync'));
  } catch {
    /* ignore */
  }
  return theme;
}

export function readTriedThemeIds(): RealTemplateId[] {
  const raw = safeGetItem(COURSE_THEME_KEYS.tried);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<RealTemplateId>();
    const list: RealTemplateId[] = [];
    for (const item of parsed) {
      const normalized = normalizeCourseThemeId(item);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        list.push(normalized);
      }
    }
    return list;
  } catch {
    return [];
  }
}

export function markThemeTried(id: CourseThemeId): RealTemplateId[] {
  const valid = getCourseThemeById(id).id;
  const current = readTriedThemeIds();
  if (current.includes(valid)) return current;
  const next = [...current, valid];
  safeSetItem(COURSE_THEME_KEYS.tried, JSON.stringify(next));
  try {
    window.dispatchEvent(new CustomEvent('starry:sync'));
  } catch {
    /* ignore */
  }
  return next;
}
