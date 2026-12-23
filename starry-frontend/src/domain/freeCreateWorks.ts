/**
 * 07 自由创作 · 本地预设作品逻辑（纯函数，不碰 DOM）。
 * 负责：创意分类、作品命名、执行步骤文案、多轮微调规则与快捷建议。
 */

export type WorkKind = 'pizza' | 'dino' | 'dessert' | 'generic';
export type WorkTheme = 'default' | 'strawberry' | 'mint' | 'night' | 'day' | 'volcano';

export interface WorkOptions {
  theme: WorkTheme;
  stars: boolean;
  extra: boolean;
  fast?: boolean;
  title?: string;
}

export interface WorkVersion {
  options: WorkOptions;
  note: string;
}

export const MAX_PROMPT = 240;
export const MAX_TITLE = 10;

export const INSPIRATIONS: { icon: string; text: string }[] = [
  { icon: '🦕', text: '帮我做个恐龙大冒险小游戏' },
  { icon: '🚀', text: '讲个会动的太空甜品店故事' },
  { icon: '🍕', text: '画一只会烤披萨的太空猫网页' },
];

export function classifyPrompt(prompt: string): WorkKind {
  const p = prompt.replace(/\s+/g, '');
  if (/披萨|比萨|pizza|烤炉/i.test(p)) return 'pizza';
  if (/恐龙|跑酷|跳跃|dino/i.test(p)) return 'dino';
  if (/甜品|甜点|蛋糕|冰淇淋|糖果|奶茶/.test(p)) return 'dessert';
  return 'generic';
}

const KIND_TITLE: Record<Exclude<WorkKind, 'generic'>, string> = {
  pizza: '太空猫披萨店',
  dino: '恐龙大冒险',
  dessert: '太空甜品店',
};

/** 通用创意：去掉口头前缀，截取前 10 个字作为作品名。 */
export function deriveTitle(kind: WorkKind, prompt: string): string {
  if (kind !== 'generic') return KIND_TITLE[kind];
  const cleaned = prompt
    .replace(/[\s，。！？、,.!?…:：;；"'“”‘’]/g, '')
    .replace(/^(请|帮我|给我|我想|我要|想要|能不能|可以)+/, '')
    .replace(/^(做|画|讲|写|编|搭|生成|设计|创造)+/, '')
    .replace(/^(一个|一只|一座|一张|一份|一款|个|只|座|张)+/, '');
  const title = Array.from(cleaned).slice(0, MAX_TITLE).join('');
  return title || '我的奇思妙想';
}

export function workTitle(kind: WorkKind, prompt: string, options: WorkOptions): string {
  return options.title || deriveTitle(kind, prompt);
}

export const BUILD_STEPS: Record<WorkKind, string[]> = {
  pizza: ['已画出太空猫主角', '已编好烤披萨互动规则', '已生成可玩小网页'],
  dino: ['已画出小恐龙主角', '已编好跳跃躲石头规则', '已生成可玩小游戏'],
  dessert: ['已画出太空甜品店', '已编好 4 幕会动的故事', '已生成翻页动画故事'],
  generic: ['已读懂你的创意', '已画出作品主角', '已生成互动小网页'],
};

export function buildReply(kind: WorkKind, title: string): string {
  switch (kind) {
    case 'pizza':
      return '太空猫披萨店做好啦！点右边的烤炉试试看，还想加什么？';
    case 'dino':
      return '恐龙大冒险做好啦！点一下画面或按空格让小恐龙起跳，还想加什么？';
    case 'dessert':
      return '太空甜品店的故事做好啦！点右边的「下一幕」看看，还想加什么？';
    default:
      return `「${title}」做好啦！点点画面里的星星试试，还想加什么？`;
  }
}

export function defaultOptions(kind: WorkKind): WorkOptions {
  return { theme: kind === 'dino' ? 'day' : 'default', stars: false, extra: false, fast: false };
}

const EXTRA_LABEL: Record<WorkKind, string> = {
  pizza: '外卖计时器',
  dino: '星星金币',
  dessert: '机器人服务员',
  generic: '小蓝伙伴',
};

const EXTRA_PATTERN: Record<WorkKind, RegExp> = {
  pizza: /计时|倒计时|外卖|限时/,
  dino: /金币|星星币|收集|宝石|奖励/,
  dessert: /机器人|服务员|店员|小帮手/,
  generic: /小蓝|伙伴|狐狸/,
};

const THEME_RULES: { pattern: RegExp; theme: WorkTheme; label: string; kinds?: WorkKind[] }[] = [
  { pattern: /草莓/, theme: 'strawberry', label: '草莓星球背景' },
  { pattern: /火山|熔岩/, theme: 'volcano', label: '火山背景', kinds: ['dino'] },
  { pattern: /粉/, theme: 'strawberry', label: '粉色天空' },
  { pattern: /绿|薄荷|森林|草地/, theme: 'mint', label: '薄荷绿色' },
  { pattern: /白天|阳光|早上|蓝天/, theme: 'day', label: '白天场景' },
  { pattern: /夜|晚上|星空|黑/, theme: 'night', label: '夜晚星空' },
];

const SUGGESTION_POOL: Record<WorkKind, string[]> = {
  pizza: ['换成草莓星球背景', '加个外卖计时器', '加几颗流星', '标题改成喵喵披萨屋'],
  dino: ['换成火山背景', '加一些星星金币', '让小恐龙跑快一点', '换成夜晚星空'],
  dessert: ['换成粉色天空', '加个机器人服务员', '加几颗流星', '换成薄荷绿色'],
  generic: ['加几颗流星', '换成粉色天空', '请小蓝伙伴出场', '换成薄荷绿色'],
};

export interface TweakResult {
  options: WorkOptions;
  /** 是否识别出至少一条可执行的修改 */
  recognized: boolean;
  /** 识别后是否真的产生了变化（否则提示「已经是这个样子啦」） */
  changed: boolean;
  /** 本轮修改的人话摘要，用于执行标签 */
  notes: string[];
  reply: string;
  error?: string;
}

const sameOptions = (a: WorkOptions, b: WorkOptions): boolean =>
  a.theme === b.theme &&
  a.stars === b.stars &&
  a.extra === b.extra &&
  Boolean(a.fast) === Boolean(b.fast) &&
  (a.title || '') === (b.title || '');

/** 按一句话微调作品；输入不变，返回新对象。 */
export function applyTweak(kind: WorkKind, current: WorkOptions, raw: string): TweakResult {
  const text = raw.trim();
  const next: WorkOptions = { ...current };
  const notes: string[] = [];

  const titleMatch = text.match(/(?:标题|名字|作品名)(?:改成|换成|叫做|叫|改为)[「“"']?([^」”"'，。！？!?]+)/);
  if (titleMatch) {
    const title = titleMatch[1].trim();
    if (Array.from(title).length > MAX_TITLE) {
      return {
        options: current,
        recognized: true,
        changed: false,
        notes: [],
        reply: `标题最多 ${MAX_TITLE} 个字哦，现在是 ${Array.from(title).length} 个字，再短一点试试？`,
        error: 'title-too-long',
      };
    }
    if (title) {
      next.title = title;
      notes.push(`已把标题改成「${title}」`);
    }
  }

  for (const rule of THEME_RULES) {
    if (rule.kinds && !rule.kinds.includes(kind)) continue;
    if (rule.pattern.test(text)) {
      next.theme = rule.theme;
      notes.push(`已换成${rule.label}`);
      break;
    }
  }

  if (/流星|星星|闪光|闪闪/.test(text) && !(kind === 'dino' && EXTRA_PATTERN.dino.test(text))) {
    next.stars = true;
    notes.push('已加上闪亮流星');
  }

  if (EXTRA_PATTERN[kind].test(text)) {
    next.extra = true;
    notes.push(`已加入${EXTRA_LABEL[kind]}`);
  }

  if (kind === 'dino') {
    if (/快|加速|难一点|更难/.test(text)) {
      next.fast = true;
      notes.push('已把速度调快');
    } else if (/慢|简单/.test(text)) {
      next.fast = false;
      notes.push('已把速度调慢');
    }
  }

  if (/去掉流星|不要流星|删掉流星/.test(text)) {
    next.stars = false;
  }

  if (notes.length === 0) {
    const tips = SUGGESTION_POOL[kind].slice(0, 2).join('」或「');
    return {
      options: current,
      recognized: false,
      changed: false,
      notes: [],
      reply: `这个本地演示版的小蓝还在学习中～试试「${tips}」吧！`,
    };
  }

  if (sameOptions(current, next)) {
    return { options: current, recognized: true, changed: false, notes: [], reply: '已经是这个样子啦，换个新想法试试？' };
  }

  return {
    options: next,
    recognized: true,
    changed: true,
    notes,
    reply: '改好啦！右边已经是新版本，还想再调整什么？',
  };
}

/** 当前作品可用的两条快捷建议：跳过已生效的。 */
export function suggestionsFor(kind: WorkKind, options: WorkOptions): string[] {
  const pool = SUGGESTION_POOL[kind].filter((s) => {
    const r = applyTweak(kind, options, s);
    return r.changed;
  });
  return pool.slice(0, 2);
}

export function normalizePrompt(raw: string): string {
  return Array.from(raw.replace(/\s+/g, ' ').trim()).slice(0, MAX_PROMPT).join('');
}
