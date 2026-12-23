/**
 * 全站 5 门课程唯一真源（2026-12-13 已按主人要求对调第 3 课「造梦片场」与第 4 课「逻辑工坊」）。
 */
export type CourseGlyphKind = 'idcard' | 'canvas' | 'clapper' | 'gamepad' | 'rocket';

export interface CourseItem {
  lesson: 1 | 2 | 3 | 4 | 5;
  name: string;
  subtitle: string;
  ability: string;
  shortAbility: string;
  glyph: CourseGlyphKind;
  color: string;
  deep: string;
  light: string;
  chipBg: string;
  chipInk: string;
  chipBorder: string;
}

export const COURSES: CourseItem[] = [
  {
    lesson: 1,
    name: '灵感启航',
    subtitle: '做一个介绍自己的网页',
    ability: '网页能力',
    shortAbility: '网页',
    glyph: 'idcard',
    color: '#5EB6F5',
    deep: '#2F80DD',
    light: '#DDF1FF',
    chipBg: '#EAF6FF',
    chipInk: '#1F6CA6',
    chipBorder: '#B7DDF8',
  },
  {
    lesson: 2,
    name: '创想画室',
    subtitle: '做一本自己的原创绘本',
    ability: '绘本能力',
    shortAbility: '绘本',
    glyph: 'canvas',
    color: '#F9CA53',
    deep: '#D9931B',
    light: '#FFF2C9',
    chipBg: '#FFF6DC',
    chipInk: '#996410',
    chipBorder: '#F2D283',
  },
  {
    lesson: 3,
    name: '造梦片场',
    subtitle: '用 AI 导演你的小动画与视频故事',
    ability: '动画能力',
    shortAbility: '动画',
    glyph: 'clapper',
    color: '#B393FA',
    deep: '#7E5BE0',
    light: '#EFE8FF',
    chipBg: '#F2ECFF',
    chipInk: '#6B48C4',
    chipBorder: '#D2C0FA',
  },
  {
    lesson: 4,
    name: '逻辑工坊',
    subtitle: '编排规则，做出好玩的小游戏',
    ability: '游戏能力',
    shortAbility: '游戏',
    glyph: 'gamepad',
    color: '#D8B9B3',
    deep: '#B68E87',
    light: '#F6EAE7',
    chipBg: '#F9EFEA',
    chipInk: '#8C625B',
    chipBorder: '#E5CFC9',
  },
  {
    lesson: 5,
    name: '未来创客',
    subtitle: '综合运用能力打造未来作品',
    ability: '综合创客',
    shortAbility: '创客',
    glyph: 'rocket',
    color: '#B7D1C6',
    deep: '#8CAE9F',
    light: '#EBF4F0',
    chipBg: '#EDF5F1',
    chipInk: '#597C6D',
    chipBorder: '#CBE0D6',
  },
];

export function islandPreviewUrl(): string {
  const inline = (typeof window !== 'undefined' && (window as unknown as { __STARRY_ISLAND_DATA_URI__?: string }).__STARRY_ISLAND_DATA_URI__) || '';
  return inline || `${import.meta.env.BASE_URL}assets/喵喵的个人AI空间-小卡片-1920x1080.png`;
}
