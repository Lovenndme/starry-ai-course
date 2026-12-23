/** 08 · 学习成就：第 1 课演示数据（纯前端本地，不接后端）。 */

export type BadgeArt = 'partner' | 'web' | 'paint' | 'film' | 'game' | 'rocket';

export interface Badge {
  id: BadgeArt;
  name: string;
  desc: string;
  earned: boolean;
}

export interface FootprintEntry {
  title: string;
  detail: string;
}

export interface AchievementStat {
  icon: 'star' | 'lesson' | 'work';
  prefix: string;
  value: string;
  suffix: string;
}

export const ACHIEVEMENT_STATS: AchievementStat[] = [
  { icon: 'star', prefix: '已获得', value: '6 / 15', suffix: '颗星' },
  { icon: 'lesson', prefix: '已完成', value: '2 / 5', suffix: '课' },
  { icon: 'work', prefix: '创作了', value: '2', suffix: '件作品' },
];

export const BADGES: Badge[] = [
  { id: 'partner', name: '小蓝好伙伴', desc: '完成伙伴性格设定', earned: true },
  { id: 'web', name: '网页小创客', desc: '完成第 1 课 · 灵感启航', earned: true },
  { id: 'paint', name: '绘本小画家', desc: '完成第 2 课 · 创想画室', earned: true },
  { id: 'film', name: '动画小导演', desc: '完成第 3 课解锁', earned: false },
  { id: 'game', name: '游戏魔法师', desc: '完成第 4 课解锁', earned: false },
  { id: 'rocket', name: '未来小创客', desc: '完成第 5 课解锁', earned: false },
];

export const FOOTPRINTS: FootprintEntry[] = [
  { title: '完成第 2 课 · 创想画室', detail: '获得 3 颗金星 · 创作《月球甜品屋》' },
  { title: '解锁小蓝好伙伴', detail: '设定伙伴性格并完成对话' },
  { title: '完成第 1 课 · 灵感启航', detail: '获得 3 颗金星 · 保存《喵喵的太空画廊》' },
];

export const ENCOURAGE_TEXT = '还差 3 枚徽章就集齐啦，去第 3 课试试吧！';
