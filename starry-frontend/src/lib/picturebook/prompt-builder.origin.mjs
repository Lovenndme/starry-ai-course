/**
 * 星启 Starry「第二课原创绘本」提示词生成器（纯 ESM）。
 *
 * 约定：
 *  - 零 DOM / 零网络 / 零文件系统依赖，可在 Node 18+ 与浏览器原生 ESM 中使用。
 *  - 输入是普通对象，输出是字符串；所有函数都是纯函数，不修改输入对象或其中的数组。
 *  - 两条分支：
 *      buildPrompt(input)       新建创作（故事创意或已有文字 → 分镜、插画与单文件 HTML）
 *      buildRevisePrompt(input) 局部修稿（只改指定页 / 封面封底 / 书名，保留原书其余内容）
 *  - 生成给小朋友与助手的引导词、提示词全部使用正向表达，传达成品目标与保留范围。
 *  - 学生可见文案与报错信息只使用友好中文，内部风格编号仅留在后端映射常量中。
 *
 * 新建创作输入字段（字段均可省略，昵称必填）：
 * {
 *   nickname: string,       // ≤24，trim 后必填
 *   age: string,            // ≤12，选填，例如「8 岁」
 *   storyIdea: string,      // ≤2000，故事创意或已有文字，保留换行
 *   mode: 'quick'|'premium'|'custom', // 缺省 quick
 *   pageCount: number|string,         // quick 6–8（默认 8）、premium 10、custom 4–20（必填）
 *   style: string,          // 缺省 warm-handpainted，取值见 PROMPT_STYLES（含 custom）
 *   customStyle: string,    // ≤300，style === 'custom' 时必填
 * }
 *
 * 局部修稿输入字段（昵称必填，其余按修稿要求）：
 * {
 *   nickname: string,       // ≤24，trim 后必填
 *   age: string,            // ≤12，选填
 *   reviseTargets: string[], // 取值见 REVISE_TARGETS，例如 ['interior','cover']
 *   revisePages: string,    // ≤120，例如「第 3 页、封面、书名」
 *   reviseNotes: string,    // ≤600，必填，说明想改成的样子
 *   keepNotes: string,      // ≤400，选填，说明希望保持原样的部分
 * }
 */

export const PROMPT_VERSION = '星启原创绘本Prompt-V1.0';

export const PROMPT_ENGINE = Object.freeze({
  name: '星启原创绘本制作',
  revision: 'V2.4',
});

/** 创作模式与默认 / 允许的正文页数；封面与封底独立计数。 */
export const PROMPT_MODES = Object.freeze({
  quick: Object.freeze({
    value: 'quick',
    label: '课堂快速（6–8 页）',
    defaultPages: 8,
    minPages: 6,
    maxPages: 8,
    guidance: '课堂快速模式优先保证故事完整与画面清晰',
  }),
  premium: Object.freeze({
    value: 'premium',
    label: '精品（10 页）',
    defaultPages: 10,
    minPages: 10,
    maxPages: 10,
    guidance: '精品模式精细打磨每一页的角色、场景与光影层次',
  }),
  custom: Object.freeze({
    value: 'custom',
    label: '自定',
    defaultPages: null,
    minPages: 4,
    maxPages: 20,
    guidance: '自定模式按指定正文页数完成',
  }),
});

/**
 * 四大主风格 + 自定画风。
 * styleId 属于后端映射字段，只用于对接 references.json / 归档资源，
 * 生成提示词时只使用 label 与画风说明，不把内部编号带给学生。
 */
export const PROMPT_STYLES = Object.freeze({
  'warm-handpainted': Object.freeze({
    value: 'warm-handpainted',
    label: '温暖手绘童话风',
    styleId: 'ST-P01',
    caseIds: Object.freeze(['dino', 'color']),
    summary: '水彩与水粉纸感，柔和温暖',
  }),
  'fresh-geometric': Object.freeze({
    value: 'fresh-geometric',
    label: '清新几何版画风',
    styleId: 'ST-P06',
    caseIds: Object.freeze(['race', 'sun']),
    summary: '清透几何色块与轻印刷颗粒',
  }),
  'layered-paper': Object.freeze({
    value: 'layered-paper',
    label: '精品立体剪纸风',
    styleId: 'ST-P07',
    caseIds: Object.freeze(['wind', 'alien']),
    summary: '多层纸雕、折痕与柔和纸影',
  }),
  'cinematic-3d': Object.freeze({
    value: 'cinematic-3d',
    label: '精品3D动画电影风',
    styleId: 'ST-P05',
    caseIds: Object.freeze(['court', 'idiom']),
    summary: '电影光影、细腻材质与自然表演',
  }),
  custom: Object.freeze({
    value: 'custom',
    label: '自定画风',
    styleId: null,
    caseIds: Object.freeze([]),
    summary: '写下想要的画风气质',
  }),
});

/** 局部修稿可选的部分（顺序与 options.json 一致）。 */
export const REVISE_TARGETS = Object.freeze({
  interior: '内页插画',
  cover: '封面',
  backcover: '封底',
  title: '书名',
  text: '文字与排版',
  other: '其他',
});

/** 提示词生成时实际使用的截断上限（安全截断，保留正文换行）。 */
export const PROMPT_LIMITS = Object.freeze({
  nickname: 24,
  age: 12,
  storyIdea: 2000,
  customStyle: 300,
  revisePages: 120,
  reviseNotes: 600,
  keepNotes: 400,
});

/** 对应表单输入框的 maxlength 上限（与 options.json 的 maxLength 一致）。 */
export const FORM_MAX_LENGTHS = Object.freeze({
  nickname: 24,
  age: 12,
  storyIdea: 2000,
  customStyle: 300,
  revisePages: 120,
  reviseNotes: 600,
  keepNotes: 400,
});

const STYLE_USE_LINE = '旧书仅作美术画风参考，新书全部使用原创角色、原创剧情与原创页面。';
const DEFAULT_KEEP_LINE = '保持原有画风与未改页面，保留原版文件。';

export class PromptInputError extends Error {
  constructor(message, field, code) {
    super(message);
    this.name = 'PromptInputError';
    this.field = field;
    this.code = code;
  }
}

function asSource(input) {
  return input && typeof input === 'object' ? input : {};
}

function safeText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function safeList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '').trim()).filter(Boolean);
  }
  if (value === undefined || value === null || value === '') return [];
  const single = String(value).trim();
  return single ? [single] : [];
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function normalizeMode(mode) {
  if (mode === undefined || mode === null || mode === '') return 'quick';
  return String(mode).trim();
}

function normalizeStyle(style) {
  if (style === undefined || style === null || style === '') return 'warm-handpainted';
  return String(style).trim();
}

function resolvePageCount(modeKey, raw) {
  const rule = PROMPT_MODES[modeKey];
  if (raw === undefined || raw === null || raw === '') {
    if (rule.defaultPages !== null) {
      return { ok: true, value: rule.defaultPages };
    }
    return {
      ok: false,
      code: 'PAGE_COUNT_REQUIRED',
      message: `自定模式请填写正文页数（${rule.minPages} 到 ${rule.maxPages} 页）。`,
    };
  }
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isInteger(value) || value < rule.minPages || value > rule.maxPages) {
    if (rule.minPages === rule.maxPages) {
      return {
        ok: false,
        code: 'INVALID_PAGE_COUNT',
        message: `精品模式请选择 ${rule.maxPages} 页正文。`,
      };
    }
    const modeName = modeKey === 'quick' ? '课堂快速模式' : '自定模式';
    return {
      ok: false,
      code: 'INVALID_PAGE_COUNT',
      message: `${modeName}请选择 ${rule.minPages} 到 ${rule.maxPages} 页之间的正文页数。`,
    };
  }
  return { ok: true, value };
}

function normalizeTargets(value) {
  return safeList(value);
}

/**
 * 校验新建创作输入。
 * @param {object} input
 * @returns {{ok: boolean, errors: Array<{field:string, code:string, message:string}>}}
 */
export function validateInput(input) {
  const errors = [];
  const src = asSource(input);

  if (!safeText(src.nickname, PROMPT_LIMITS.nickname)) {
    errors.push({ field: 'nickname', code: 'NICKNAME_REQUIRED', message: '先给自己取一个昵称吧！' });
  }

  const modeKey = normalizeMode(src.mode);
  if (!hasOwn(PROMPT_MODES, modeKey)) {
    errors.push({ field: 'mode', code: 'INVALID_MODE', message: '请选择创作模式：课堂快速、精品或自定。' });
  }

  const styleKey = normalizeStyle(src.style);
  if (!hasOwn(PROMPT_STYLES, styleKey)) {
    errors.push({
      field: 'style',
      code: 'INVALID_STYLE',
      message: '请选择一个喜欢的画风：温暖手绘童话风、清新几何版画风、精品立体剪纸风、精品3D动画电影风或自定画风。',
    });
  } else if (styleKey === 'custom' && !safeText(src.customStyle, PROMPT_LIMITS.customStyle)) {
    errors.push({ field: 'customStyle', code: 'CUSTOM_STYLE_REQUIRED', message: '请写一写你想要的画风。' });
  }

  if (hasOwn(PROMPT_MODES, modeKey)) {
    const pages = resolvePageCount(modeKey, src.pageCount);
    if (!pages.ok) {
      errors.push({ field: 'pageCount', code: pages.code, message: pages.message });
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * 校验局部修稿输入。
 * @param {object} input
 * @returns {{ok: boolean, errors: Array<{field:string, code:string, message:string}>}}
 */
export function validateReviseInput(input) {
  const errors = [];
  const src = asSource(input);

  if (!safeText(src.nickname, PROMPT_LIMITS.nickname)) {
    errors.push({ field: 'nickname', code: 'NICKNAME_REQUIRED', message: '先给自己取一个昵称吧！' });
  }

  const targets = normalizeTargets(src.reviseTargets);
  const pages = safeText(src.revisePages, PROMPT_LIMITS.revisePages);
  if (targets.length === 0 && !pages) {
    errors.push({ field: 'reviseTargets', code: 'REVISE_TARGET_REQUIRED', message: '请告诉我们要修改哪一页或哪个部分。' });
  }
  const badTarget = targets.find((key) => !hasOwn(REVISE_TARGETS, key));
  if (badTarget !== undefined) {
    errors.push({ field: 'reviseTargets', code: 'INVALID_REVISION_TARGET', message: '请选择有效的修订部分。' });
  }
  if (!safeText(src.reviseNotes, PROMPT_LIMITS.reviseNotes)) {
    errors.push({ field: 'reviseNotes', code: 'REVISE_NOTES_REQUIRED', message: '请写清想修改成什么样子。' });
  }

  if (src.style !== undefined && src.style !== null && src.style !== '') {
    const styleKey = String(src.style).trim();
    if (!hasOwn(PROMPT_STYLES, styleKey)) {
      errors.push({
        field: 'style',
        code: 'INVALID_STYLE',
        message: '请选择一个喜欢的画风：温暖手绘童话风、清新几何版画风、精品立体剪纸风、精品3D动画电影风或自定画风。',
      });
    }
  }

  return { ok: errors.length === 0, errors };
}

function throwFirst(errors) {
  const first = errors[0];
  throw new PromptInputError(first.message, first.field, first.code);
}

/**
 * 生成「新建创作」提示词（正向表达，零禁用词）。
 * @param {object} input
 * @returns {string}
 */
export function buildPrompt(input) {
  const validation = validateInput(input);
  if (!validation.ok) throwFirst(validation.errors);

  const src = asSource(input);
  const nickname = safeText(src.nickname, PROMPT_LIMITS.nickname);
  const age = safeText(src.age, PROMPT_LIMITS.age);
  const storyIdea = safeText(src.storyIdea, PROMPT_LIMITS.storyIdea);
  const modeKey = normalizeMode(src.mode);
  const mode = PROMPT_MODES[modeKey];
  const pages = resolvePageCount(modeKey, src.pageCount).value;
  const styleKey = normalizeStyle(src.style);
  const style = PROMPT_STYLES[styleKey];
  const customStyle = safeText(src.customStyle, PROMPT_LIMITS.customStyle);

  const storyText = storyIdea || '请围绕小作者构思一个温暖、完整、富有想象力的原创故事。';

  const lines = [
    '# 星启原创绘本创作任务',
    '',
    `请使用已安装的星启原创绘本制作能力（${PROMPT_ENGINE.revision}），根据以下信息创作一本原创绘本，并交付可离线翻页阅读的单文件 HTML。`,
    '',
    '## 一、小朋友信息',
    `- 昵称：${nickname}`,
    age ? `- 年龄：${age}` : null,
    '',
    '## 二、故事与创作方案',
    '- 故事创意或已有文字：',
    storyText,
    `- 创作模式：${mode.label}`,
    `- 正文页数：${pages} 页`,
    `- 美术风格：${style.label}`,
    styleKey === 'custom' ? `- 画风说明：${customStyle}` : null,
    `- 画风参考：${STYLE_USE_LINE}`,
    '',
    '## 三、创作与交付指引',
    `1. ${mode.guidance}，按 ${pages} 页正文完成，封面与封底独立计数。`,
    '2. 直接描绘看得见的画面：写清角色外形、服饰、动作、表情、场景、光线与画风。',
    '3. 先确定主角与场景参考，再逐页绘制，保持全书角色、服饰、道具与画风一致。',
    '4. 全部使用原创角色与原创故事，旧案例仅作美术画风与配色气质参考。',
    '5. 插画保留无字原图，正文由排版文字层呈现，文字布局在画面留白处，确保清晰易读。',
    '6. 逐页检查画面、文字、服饰、动作与剧情衔接，发现问题时修订对应页面并保留其他已通过页面。',
    '7. 交付可离线运行的单文件 HTML，并如实说明完成内容与检查结果。',
  ];

  return lines.filter((line) => line !== null && line !== undefined).join('\n');
}

/**
 * 生成「局部修稿」提示词（正向表达，零禁用词）。
 * @param {object} input
 * @returns {string}
 */
export function buildRevisePrompt(input) {
  const validation = validateReviseInput(input);
  if (!validation.ok) throwFirst(validation.errors);

  const src = asSource(input);
  const nickname = safeText(src.nickname, PROMPT_LIMITS.nickname);
  const age = safeText(src.age, PROMPT_LIMITS.age);
  const targets = normalizeTargets(src.reviseTargets)
    .filter((key) => hasOwn(REVISE_TARGETS, key))
    .map((key) => REVISE_TARGETS[key]);
  const uniqueTargets = targets.filter((label, index) => targets.indexOf(label) === index);
  const revisePages = safeText(src.revisePages, PROMPT_LIMITS.revisePages);
  const reviseNotes = safeText(src.reviseNotes, PROMPT_LIMITS.reviseNotes);
  const keepNotes = safeText(src.keepNotes, PROMPT_LIMITS.keepNotes) || DEFAULT_KEEP_LINE;

  const lines = [
    '# 星启原创绘本局部修稿任务',
    '',
    `请使用已安装的星启原创绘本制作能力（${PROMPT_ENGINE.revision}），对小朋友现有的原创绘本做局部修订，并输出修订后的新版本。`,
    '',
    '## 一、小朋友信息',
    `- 昵称：${nickname}`,
    age ? `- 年龄：${age}` : null,
    '',
    '## 二、修订范围',
    uniqueTargets.length ? `- 要修订的部分：${uniqueTargets.join('、')}` : null,
    revisePages ? `- 修订目标页或位置：${revisePages}` : null,
    '- 修订说明：',
    reviseNotes,
    '',
    '## 三、原书保留说明',
    `- 原书保留说明：${keepNotes}`,
    '',
    '## 四、修订与交付指引',
    '1. 保持原有画风、角色设定、故事文字与未改页面原样，将修改集中到指定目标。',
    '2. 先核对目标页的现有画面、角色参考与风格参考，再按修订说明做定向修改。',
    '3. 统一使用原书的角色参考与风格参考，让修改后的页面与全书画风自然衔接。',
    '4. 文字相关修改直接调整排版文字层；插画相关修改输出新的无字原图。',
    '5. 保留原版文件，在新版本中呈现修订结果，并逐页核对目标页与相邻页面。',
    '6. 交付可离线运行的单文件 HTML，并如实说明本次修改内容与检查结果。',
  ];

  return lines.filter((line) => line !== null && line !== undefined).join('\n');
}

export default {
  PROMPT_VERSION,
  PROMPT_ENGINE,
  PROMPT_MODES,
  PROMPT_STYLES,
  REVISE_TARGETS,
  PROMPT_LIMITS,
  FORM_MAX_LENGTHS,
  PromptInputError,
  validateInput,
  validateReviseInput,
  buildPrompt,
  buildRevisePrompt,
};
