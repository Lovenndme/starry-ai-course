/**
 * 第 3 课动画剧本的词汇表：动作、镜头、效果、气氛、转场，以及它们的中文说法。
 * 浏览器和本机代理共用；零依赖、零 DOM、零 Node 内置模块。
 */

export const FILM_JOB_SCHEMA = 'starry-animation-film-job/v1';
export const FILM_SCRIPT_SCHEMA = 'starry-film-script/v1';

export function frozenMap(value) {
  for (const key of Object.keys(value)) Object.freeze(value[key]);
  return Object.freeze(value);
}

export const ACTIONS = frozenMap({
  walk: { label: '走', group: 'travel', seconds: 2.5 },
  run: { label: '跑', group: 'travel', seconds: 1.6 },
  hop: { label: '蹦着走', group: 'travel', seconds: 2 },
  drive: { label: '开', group: 'travel', seconds: 2 },
  fly: { label: '飞', group: 'travel', seconds: 2.4 },
  slide: { label: '滑', group: 'travel', seconds: 1.6 },
  roll: { label: '滚', group: 'travel', seconds: 1.6 },
  swim: { label: '游', group: 'travel', seconds: 2.4 },
  enter: { label: '进场', group: 'travel', seconds: 1.4 },
  exit: { label: '离场', group: 'travel', seconds: 1.4 },
  jump: { label: '跳', group: 'act', seconds: 0.9 },
  spin: { label: '转圈', group: 'act', seconds: 1.2 },
  sway: { label: '摇晃', group: 'act', seconds: 1.6 },
  shake: { label: '发抖', group: 'act', seconds: 0.9 },
  nod: { label: '点头', group: 'act', seconds: 1 },
  refuse: { label: '摇头', group: 'act', seconds: 1 },
  wave: { label: '挥手', group: 'act', seconds: 1.5 },
  look: { label: '张望', group: 'act', seconds: 1.4 },
  lean: { label: '凑近', group: 'act', seconds: 1.2 },
  bounce: { label: '连着蹦', group: 'act', seconds: 1.4 },
  dance: { label: '跳舞', group: 'act', seconds: 2.6 },
  talk: { label: '说话', group: 'act', seconds: 1.6 },
  sit: { label: '坐下', group: 'act', seconds: 0.9 },
  float: { label: '飘浮', group: 'act', seconds: 2.5 },
  flap: { label: '拍翅膀', group: 'act', seconds: 1.6 },
  stretch: { label: '伸懒腰', group: 'act', seconds: 1.6 },
  eat: { label: '吃', group: 'act', seconds: 1.3 },
  blow: { label: '吹气', group: 'act', seconds: 1.3 },
  sneeze: { label: '打喷嚏', group: 'act', seconds: 1.8 },
  laugh: { label: '哈哈笑', group: 'act', seconds: 1.4 },
  sad: { label: '垂头丧气', group: 'act', seconds: 2 },
  startle: { label: '吓一跳', group: 'act', seconds: 0.9 },
  cheer: { label: '欢呼', group: 'act', seconds: 1.6 },
  sleep: { label: '睡着', group: 'act', seconds: 3 },
  hold: { label: '停住', group: 'act', seconds: 0.6 },
  fall: { label: '摔倒', group: 'act', seconds: 1 },
  grow: { label: '变大', group: 'change', seconds: 1.2 },
  shrink: { label: '变小', group: 'change', seconds: 1.2 },
  appear: { label: '出现', group: 'change', seconds: 0.8 },
  vanish: { label: '消失', group: 'change', seconds: 0.8 },
  glow: { label: '发光', group: 'change', seconds: 1.8 },
  melt: { label: '融化', group: 'change', seconds: 1.8 },
  gray: { label: '褪成灰色', group: 'change', seconds: 1.4 },
  color: { label: '变回彩色', group: 'change', seconds: 1.4 },
});

export const CAMERA_MOVES = frozenMap({
  still: { label: '不动' },
  push: { label: '推近' },
  pull: { label: '拉远' },
  left: { label: '向左平移' },
  right: { label: '向右平移' },
  up: { label: '向上平移' },
  down: { label: '向下平移' },
  follow: { label: '跟着' },
  shake: { label: '震一下' },
});

export const TRANSITIONS = frozenMap({
  cut: { label: '直接切换' },
  fade: { label: '淡出淡入' },
  dissolve: { label: '慢慢叠过去' },
  page: { label: '翻页' },
  curtain: { label: '拉幕布' },
  iris: { label: '圆圈打开' },
});

export const EFFECTS = frozenMap({
  sparkle: { label: '闪闪发光' },
  stars: { label: '星星' },
  hearts: { label: '爱心' },
  petals: { label: '花瓣' },
  leaves: { label: '落叶' },
  snow: { label: '雪花' },
  rain: { label: '下雨' },
  wind: { label: '大风' },
  dust: { label: '灰尘' },
  fire: { label: '火苗' },
  rainbow: { label: '彩虹' },
  steam: { label: '热气' },
  notes: { label: '音符' },
  confetti: { label: '彩纸' },
  bubbles: { label: '泡泡' },
  light: { label: '光亮' },
  zzz: { label: '呼呼睡觉' },
  surprise: { label: '惊喜' },
  drops: { label: '水滴' },
  fireflies: { label: '萤火虫' },
  fireworks: { label: '烟花' },
  lightning: { label: '闪电' },
});

export const MOODS = frozenMap({
  sunny: { label: '明快' },
  calm: { label: '安静' },
  night: { label: '夜晚' },
  tense: { label: '紧张' },
  funny: { label: '搞笑' },
  warm: { label: '温馨' },
  magic: { label: '神奇' },
  sad: { label: '难过' },
});

export const PLACES = frozenMap({
  left: { label: '左边' },
  center: { label: '中间' },
  right: { label: '右边' },
  up: { label: '上面' },
  down: { label: '下面' },
  home: { label: '原来的位置' },
  back: { label: '身后' },
  'out-left': { label: '左边画面外' },
  'out-right': { label: '右边画面外' },
  'out-up': { label: '上面画面外' },
});

export const CAST_KINDS = frozenMap({
  character: { label: '角色' },
  vehicle: { label: '车' },
  flyer: { label: '会飞的' },
  thing: { label: '东西' },
  place: { label: '景物' },
});

/** 儿童能懂的任务错误；name 固定为 PromptInputError。 */
export class PromptInputError extends Error {
  constructor(message, field = '', code = 'INVALID_FILM_INPUT') {
    super(message);
    this.name = 'PromptInputError';
    this.field = field;
    this.code = code;
  }
}

export const hasOwn = (obj, key) => Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);
export const isReservedKey = (key) => key === '__proto__' || key === 'constructor' || key === 'prototype';
export const isPlainObject = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export const CHINESE_RE = /[\u3400-\u9fff]/;
export const ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
export const AMOUNTS = new Set(['small', 'medium', 'big']);
export const PACES = new Set(['slow', 'normal', 'fast']);
export const TO_TARGETS = new Set([
  'left',
  'center',
  'right',
  'up',
  'down',
  'home',
  'back',
  'out-left',
  'out-right',
  'out-up',
]);
export const FROM_TARGETS = new Set(['left', 'right', 'up', 'down']);

export function fail(message, field = '', code = 'INVALID_FILM_INPUT') {
  throw new PromptInputError(message, field, code);
}

export function round2(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  const result = Math.round((number + Number.EPSILON) * 100) / 100;
  return result === 0 ? 0 : result;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  }
  return NaN;
}

export function toInt(value, fallback) {
  const number = toNumber(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

/** 模型什么都可能写进来：只认文字和数字，别的当作没写。 */
const asText = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

export function cleanLine(value, max = Infinity) {
  const text = asText(value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Number.isFinite(max) ? text.slice(0, max) : text;
}

export function cleanMultiline(value, max = Infinity) {
  const text = asText(value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return Number.isFinite(max) ? text.slice(0, max) : text;
}

/** 孩子的原词（「蹲下来」「抱住小兔」）：短短的中文才收，写在剧本上代替标准说法。 */
export function coerceSay(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^[\u3400-\u9fff]{1,8}$/.test(text) ? text : '';
}

export function cloneJsonSafe(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

export function chineseNumber(value) {
  const text = String(value ?? '').trim();
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
  const digits = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (text === '十') return 10;
  if (text.length === 2 && text[0] === '十' && hasOwn(digits, text[1])) return 10 + digits[text[1]];
  if (text.length === 2 && text[1] === '十' && hasOwn(digits, text[0])) return digits[text[0]] * 10;
  if (hasOwn(digits, text)) return digits[text];
  return NaN;
}

/* -------------------------------------------------------------------------- */
/* 3.4 角色能做什么                                                           */
/* -------------------------------------------------------------------------- */

const THING_ACTION_MAP = {
  walk: 'slide',
  run: 'slide',
  hop: 'slide',
  drive: 'slide',
  swim: 'slide',
  dance: 'bounce',
  talk: 'bounce',
  sit: 'sway',
  wave: 'bounce',
  nod: 'bounce',
  cheer: 'bounce',
  laugh: 'bounce',
  sneeze: 'shake',
  startle: 'shake',
  flap: 'float',
  sad: 'sway',
  sleep: 'sway',
  lean: 'sway',
  look: 'sway',
  refuse: 'sway',
  blow: 'sway',
  eat: 'sway',
  stretch: 'sway',
};
const PLACE_ACTIONS = new Set(['glow', 'shake', 'sway', 'gray', 'color', 'hold']);

/**
 * 把不适合这个角色种类的动作换成最接近的动作；不认识的动作返回 null。
 * @param {string} kind
 * @param {string} action
 * @returns {string | null}
 */
export function resolveAction(kind, action) {
  if (typeof action !== 'string' || !hasOwn(ACTIONS, action)) return null;
  if (kind === 'character') return action === 'drive' ? 'run' : action;
  if (kind === 'vehicle') {
    if (action === 'walk') return 'drive';
    if (action === 'flap') return 'bounce';
    if (action === 'melt') return 'shrink';
    return action;
  }
  if (kind === 'flyer') {
    if (action === 'walk') return 'hop';
    if (action === 'drive') return 'fly';
    return action;
  }
  if (kind === 'thing') return THING_ACTION_MAP[action] || action;
  if (kind === 'place') return PLACE_ACTIONS.has(action) ? action : 'sway';
  return action;
}

/** 孩子说「跳」时，蹦也算；说「跑快点」时，开、飞也算 */
const FAMILIES = [['jump', 'hop', 'bounce'], ['spin', 'roll'], Object.keys(ACTIONS).filter((id) => ACTIONS[id].group === 'travel')];
export const familyOf = (action) => FAMILIES.find((family) => family.includes(action)) ?? [action];

/** 这个动作做完，他就在画面外面了 */
export const goesOff = ({ action, to }) => action === 'exit' || Boolean(to?.startsWith('out-'));
const comesBack = ({ action, to }) => action === 'enter' || action === 'appear' || (ACTIONS[action]?.group === 'travel' && Boolean(to) && !to.startsWith('out-'));
const RUNS = { vehicle: 'drive', flyer: 'fly', thing: 'slide', place: 'slide' };

/**
 * 演了也看不见的，改成看得见的。
 * 出了画面，后面又给他安排了动作，却没写他回来：那就是还要他在场，停在画面边上。
 * 一直站在自己的位置上，忽然「走回家」：等于没动。让他走起来，往哪边都行。
 */
export function keepInSight(beats, cast) {
  const kindOf = (id) => cast.find((item) => item.id === id)?.kind;
  const strayed = ({ actor, start }) => actor === 'all' || beats.some((item) => item.start < start && [actor, 'all'].includes(item.actor) && item.action !== 'enter' && item.to !== 'home' && ACTIONS[item.action]?.group === 'travel');
  return beats.map((beat) => {
    if (beat.to === 'home' && /^(?:walk|run|hop|drive|roll|slide)$/.test(beat.action) && kindOf(beat.actor) !== 'flyer' && !strayed(beat)) {
      const { to: _home, ...rest } = beat;
      return rest;
    }
    if (!goesOff(beat)) return beat;
    const [next] = beats.filter((item) => item !== beat && !item.extra && item.actor === beat.actor && item.start >= beat.start + beat.seconds - 0.05).sort((a, b) => a.start - b.start);
    if (!next || comesBack(next) || goesOff(next)) return beat;
    const { say: _say, to = '', ...rest } = beat;
    const side = to.replace('out-', '');
    return { ...rest, action: beat.action === 'exit' ? RUNS[kindOf(beat.actor)] ?? 'run' : beat.action, to: ['left', 'up'].includes(side) ? side : 'right' };
  });
}

/* -------------------------------------------------------------------------- */
/* 3.3 词汇表中文写法与动作同义词（模型或学生写中文时也能认出来）             */
/* -------------------------------------------------------------------------- */

export const ACTION_LOOKUP = new Map();
for (const [id, info] of Object.entries(ACTIONS)) {
  ACTION_LOOKUP.set(id, id);
  ACTION_LOOKUP.set(info.label, id);
}
export const EXTRA_ACTION_WORDS = {
  walk: ['走路', '走到', '走向', '走去', '往前走', '向前走', '漫步', '散步', '迈步', '走回来', '走回去', '走远', '走'],
  run: ['冲上去', '冲过去', '冲上来', '冲过来', '冲向前', '冲进', '冲向', '冲到', '冲过', '冲上', '冲', '追赶', '追上去', '追过去', '追上', '追着', '追到', '追向', '追', '奔跑', '飞奔', '奔向', '跑过去', '跑过来', '跑到', '跑向', '跑步', '跑回来', '跑回去', '跑远', '扑过去', '扑向', '扑到', '找找', '找到', '寻找', '找', '冲回来', '冲回去', '奔过去', '跑掉', '逃跑', '逃走', '逃掉', '逃', '扑过来', '扑上去', '扑上来', '跑'],
  swim: ['游泳', '游来游去', '游过去', '游过来', '游到', '游向', '游走', '游着', '游啊游', '游了游'],
  dance: ['跳起舞来', '跳起舞', '跳着舞', '跳舞'],
  talk: ['说话', '说着', '说完', '说了', '说', '讲话'],
  hop: ['蹦着走', '蹦到', '蹦向', '蹦跳', '蹦'],
  drive: ['开车', '开到', '开向', '开往', '开过去', '开过来', '开回来', '开回去', '开出去', '开远', '开出', '驶向', '驶到', '行驶', '驶'],
  fly: ['飞过去', '飞过来', '飞到', '飞向', '飞往', '飞翔', '飞舞', '飞起', '飞', '飞回来', '飞回去', '飞回来原地', '落下来', '降下来', '飘落', '飘回来', '飞远', '回来', '回到原地', '回到原处', '返回', '飞上天'],
  slide: ['滑过去', '滑下来', '滑到', '滑向', '滑下', '滑'],
  roll: ['翻跟斗', '翻个跟斗', '翻了个跟斗', '翻了一个跟斗', '空翻', '翻了一个跟头', '翻了个跟头', '翻个跟头', '翻跟头', '翻筋斗', '滚过去', '滚到', '滚向', '滚动', '翻滚', '滚'],
  enter: ['进场', '入场', '上场', '登场', '进来', '走进来', '跑进来', '开进来', '飞进来', '跳进来', '走出来', '跑出来', '冲出来', '跳出来', '飞出来', '开出来', '滚出来'],
  exit: ['离场', '退场', '下场', '出去', '退出', '离开', '走开'],
  jump: ['高高跃起', '跳起来', '跳下去', '跳过去', '跳过来', '跳高', '跳起', '跳跃', '跃起', '蹦起来', '蹦起', '跳一下', '跳'],
  spin: ['转圈圈', '转圈', '旋转', '打转', '转动', '转起来', '转一转', '绕圈圈', '绕一圈', '绕三圈', '绕圈', '绕着', '绕一绕', '绕', '转'],
  sway: ['摇摇晃晃', '晃来晃去', '摇来摇去', '晃动', '摇晃', '摇摆', '轻晃', '摆动', '摇', '晃'],
  shake: ['抖动', '发抖', '哆嗦', '颤动', '震颤', '颤', '抖'],
  nod: ['点点头', '点头', '点一点头'],
  refuse: ['摇摇头', '摇头', '摇一摇头'],
  wave: ['挥挥手', '挥手', '招手', '挥动', '指着', '指向', '挥'],
  look: ['偷偷看了一眼', '偷偷看一眼', '看一眼', '瞄了一眼', '瞧了瞧', '挠挠头', '挠头', '打量', '偷偷瞄', '瞄着', '瞄', '张望', '环顾', '四处看', '到处看', '看着', '看向', '望向', '盯着', '注视', '望过去', '望了望', '看了看', '看一看', '偷看'],
  lean: ['凑近', '靠近', '探身', '俯身', '弯下腰', '倾斜', '靠过去', '靠过来'],
  bounce: ['连着蹦', '蹦蹦跳跳', '弹跳', '弹起', '一蹦一跳'],
  float: ['飘浮', '漂浮', '悬浮', '飘来飘去', '飘', '浮'],
  flap: ['拍拍翅膀', '拍了拍翅膀', '扑翅膀', '拍翅膀', '扇翅膀', '扑扑翅膀', '扑腾', '振翅', '扇动翅膀'],
  stretch: ['打了一个哈欠', '打了个哈欠', '打哈欠', '伸懒腰', '伸伸腰', '伸展', '耸肩', '伸个懒腰', '伸腰'],
  eat: ['吃起来', '吃着', '吃', '咬', '啃'],
  blow: ['吹气', '吹口气', '吹一吹', '吹起来', '吹出', '吹泡泡', '吹向'],
  sneeze: ['打喷嚏', '喷嚏'],
  laugh: ['哈哈大笑', '哈哈笑', '大笑', '笑起来', '笑', '发笑'],
  sad: ['垂头丧气', '低头叹气', '低着头', '低头', '叹气', '难过', '伤心', '沮丧', '委屈', '失落'],
  startle: ['吓了一跳', '吓了一大跳', '吓一跳', '吃一惊', '吓到', '惊住'],
  cheer: ['鼓掌', '拍一拍手', '拍拍手', '拍手', '欢呼', '庆祝', '欢庆', '喝彩', '高兴', '开心'],
  sleep: ['睡着', '睡觉', '打盹', '打瞌睡', '睡'],
  hold: ['停住', '停半拍', '停一下', '停一停', '停顿', '定格', '愣住', '愣一下', '愣', '僵住', '静止', '不动', '别动', '不要动', '停了下来', '停下来', '忍住'],
  fall: ['摔倒', '滑倒', '滑了一跤', '晕倒', '跌倒', '摔了一跤', '栽倒', '倒下', '摔', '跌'],
  grow: ['越来越大', '越变越大', '越变越圆', '越来越圆', '越来越鼓', '变大', '长大', '膨胀', '长高', '大起来'],
  shrink: ['变小', '缩小', '缩水', '塌下来', '瘪了'],
  appear: ['出现', '冒出来', '冒出头', '冒出', '喷出来', '喷出', '现身', '闪现'],
  vanish: ['消失', '不见了', '不见', '隐去', '没了'],
  glow: ['闪闪发光', '发光', '发亮', '亮起来', '亮起', '一亮', '闪耀', '闪亮'],
  melt: ['融化', '化塌', '化掉', '熔化', '化了', '融掉'],
  gray: ['变成黑白色', '变成黑白', '变黑白色', '变黑白', '黑白了', '黑白', '褪成灰色', '变成灰色', '变灰', '褪色', '灰掉', '失去颜色'],
  color: ['变成彩色', '变回彩色', '恢复彩色', '变彩色', '恢复颜色'],
};
for (const [id, words] of Object.entries(EXTRA_ACTION_WORDS)) {
  for (const word of words) if (!ACTION_LOOKUP.has(word)) ACTION_LOOKUP.set(word, id);
}
export const ACTION_PHRASES = Array.from(ACTION_LOOKUP.entries())
  .filter(([phrase, id]) => phrase !== id)
  .sort((a, b) => b[0].length - a[0].length || a[0].localeCompare(b[0]));

export function coerceAction(rawAction) {
  if (typeof rawAction !== 'string') return null;
  const text = rawAction.trim();
  if (!text) return null;
  if (hasOwn(ACTIONS, text)) return text;
  return ACTION_LOOKUP.get(text) || null;
}

export function coercePace(value) {
  if (typeof value !== 'string') return 'normal';
  const text = value.trim();
  if (PACES.has(text)) return text;
  if (/飞快|快速|迅速|赶紧|赶快|急忙|连忙|急速|快/.test(text)) return 'fast';
  if (/慢慢|缓缓|轻轻|慢悠悠|慢吞吞|轻缓|慢/.test(text)) return 'slow';
  return 'normal';
}

export function coerceAmount(value) {
  if (typeof value !== 'string') return 'medium';
  const text = value.trim();
  if (AMOUNTS.has(text)) return text;
  if (/巨大|很大|非常大|高高|大大|用力|使劲|重重|big|large/i.test(text)) return 'big';
  if (/稍微|稍微|轻轻|小小|微微|small|little/i.test(text)) return 'small';
  return 'medium';
}

export function scanActionMatches(text) {
  const matches = [];
  let index = 0;
  while (index < text.length) {
    let hit = null;
    for (const [phrase, action] of ACTION_PHRASES) {
      if (phrase && text.startsWith(phrase, index)) {
        hit = { phrase, action, index };
        break;
      }
    }
    if (hit) {
      matches.push(hit);
      index += hit.phrase.length;
    } else {
      index += 1;
    }
  }
  return matches;
}

export const CAMERA_PHRASES = {
  push: ['慢慢推近', '缓缓推近', '推近', '拉近', '靠近', '放大', '推进', '凑近'],
  pull: ['慢慢拉远', '缓缓拉远', '拉远', '退后', '后退', '缩小', '退远'],
  follow: ['跟着', '跟拍', '跟住', '跟随'],
  shake: ['震动', '晃动一下', '抖一下', '摇一下', '晃一下'],
  left: ['向左平移', '往左平移', '向左移', '往左移', '左移', '向左', '往左'],
  right: ['向右平移', '往右平移', '向右移', '往右移', '右移', '向右', '往右'],
  up: ['向上平移', '往上平移', '向上移', '往上移', '上移', '向上', '往上'],
  down: ['向下平移', '往下平移', '向下移', '往下移', '下移', '向下', '往下'],
  still: ['静止', '不动', '停住'],
};
export const CAMERA_LOOKUP = new Map();
for (const [id, phrases] of Object.entries(CAMERA_PHRASES)) {
  for (const phrase of phrases) if (!CAMERA_LOOKUP.has(phrase)) CAMERA_LOOKUP.set(phrase, id);
}
export const EFFECT_LOOKUP = new Map();
for (const [id, info] of Object.entries(EFFECTS)) EFFECT_LOOKUP.set(info.label, id);
export const MOOD_LOOKUP = new Map();
for (const [id, info] of Object.entries(MOODS)) MOOD_LOOKUP.set(info.label, id);
export const TRANSITION_LOOKUP = new Map();
for (const [id, info] of Object.entries(TRANSITIONS)) TRANSITION_LOOKUP.set(info.label, id);

export function coerceCameraMove(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (hasOwn(CAMERA_MOVES, text)) return text;
  return CAMERA_LOOKUP.get(text) || null;
}

export function coerceEffectType(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (hasOwn(EFFECTS, text)) return text;
  return EFFECT_LOOKUP.get(text) || null;
}

export function coerceMood(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (hasOwn(MOODS, text)) return text;
  return MOOD_LOOKUP.get(text) || null;
}

export function coerceTransition(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (hasOwn(TRANSITIONS, text)) return text;
  return TRANSITION_LOOKUP.get(text) || null;
}

export function maskRange(text, start, end) {
  if (start < 0 || end <= start) return text;
  return text.slice(0, start) + ' '.repeat(Math.min(text.length, end) - start) + text.slice(Math.min(text.length, end));
}

export function maskRanges(text, ranges) {
  let out = text;
  for (const [start, end] of ranges) out = maskRange(out, start, end);
  return out;
}

// 修饰词里偶尔藏着动作字（“飞快”的“飞”、“开心”的“开”）。扫描动作前把这些描述语气、
// 速度、情绪的常见词整段遮住，索引不变；保留“起飞”“打开”等真正动作。
export const ACTION_NOISE_RE = /开开心心|高高兴兴|快快乐乐|欢欢喜喜|兴高采烈|飞快地?|飞速地?|快速|迅速|急速|赶快|赶紧|急忙|连忙|慢慢|缓缓|轻轻|轻缓|慢悠悠|慢吞吞|徐徐|偷偷|悄悄|静静|开心|高兴|兴奋|快乐|突然|忽然|猛地|猛然|一下子|立刻|马上|差点|非常|特别|用力|使劲|狠狠|重重|大大|高高|稍微|微微|渐渐|重新|并排|大声|小声|轻声|远远|久久|不停|不断|一直|终于|然后|接着|一边|同时|一起|首先|接着/g;
export function maskActionNoise(text) {
  const ranges = [];
  for (const m of text.matchAll(ACTION_NOISE_RE)) ranges.push([m.index, m.index + m[0].length]);
  return ranges.length > 0 ? maskRanges(text, ranges) : text;
}

