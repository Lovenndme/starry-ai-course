/**
 * 星启灵感页「提示词生成器」——从原页 generate() 抽出的纯函数版。
 *
 * 约定：
 *  - 提示词正文（三段 Markdown、Skill 名称/内部标识、五条交付要求）逐字保留原页内容，不改一个字。
 *  - 不依赖 DOM / localStorage / 网络；输入是普通对象，输出是字符串。
 *  - 输入字段名与 ../options.json 的 fields[].key 一一对应。
 *
 * 输入对象（均可省略，nickname 必填）：
 * {
 *   nickname: string,              // ≤24，trim 后必填
 *   grade: string,                 // 空串或六个年级之一
 *   hobbies: string[],             // 已选兴趣标签（保持选择顺序）
 *   hobbiesExtra: string,          // 补充兴趣（原始生成器按 160 截断）
 *   dream: string,                 // ≤300
 *   pet: string,                   // ≤120
 *   world: string,                 // ≤45
 *   idea: string,                  // ≤900（保留换行）
 *   architecture: 'auto'|'A01'|'A02'|'A03'|'A04', // 缺省 auto
 *   style: string,                 // 空串或画风名称
 *   colors: string[],              // 已选颜色（保持选择顺序）
 *   colorsExtra: string,           // 其他颜色（原始生成器按 160 截断；原表单 maxlength=100）
 *   plays: string[],               // 已选玩法（保持选择顺序）
 *   extra: string,                 // 其他创意与修改 ≤500（保留换行）
 * }
 *
 * reference（可选）：
 *   传 null/undefined = 不选固定案例，自由原创；
 *   传对象 = 取 prompt/references.json 中被选中的那条：{ name, arch, ref }。
 */

export const PROMPT_VERSION = '第一课个人AI空间Skill-V1.0';
export const PROMPT_ENGINE = Object.freeze({
  name: '星启-第一课个人AI空间Skill-V1.0',
  id: 'starry-creator-studio',
  revision: 'RC5',
});

/** 提示词里 `${arch} ${title}` 用的架构名称（原页 types[].title，不是表单选项文案）。 */
export const ARCHITECTURE_TITLES = Object.freeze({
  A01: '创意个人网页',
  A02: '3D 沉浸式空间',
  A03: '载具地图探索',
  A04: '2D 像素探索',
});

/** 原页 generate() 的截断上限（safeLine / combine）。 */
export const PROMPT_LIMITS = Object.freeze({
  nickname: 24,
  world: 45,
  idea: 900,
  hobbiesExtra: 160,
  dream: 300,
  pet: 120,
  colorsExtra: 160,
  extra: 500,
});

/** 原页表单的 DOM maxlength（options.json 记录的是这套；colorsExtra 与上面 160 的差异来自原码 combine()）。 */
export const FORM_MAX_LENGTHS = Object.freeze({
  nickname: 24,
  hobbiesExtra: 160,
  dream: 300,
  pet: 120,
  world: 45,
  idea: 900,
  colorsExtra: 100,
  extra: 500,
});

export class PromptInputError extends Error {
  constructor(message, field, code) {
    super(message);
    this.name = 'PromptInputError';
    this.field = field;
    this.code = code;
  }
}

function safeLine(v, max) {
  return String(v || '').trim().slice(0, max);
}

function safeList(v) {
  if (Array.isArray(v)) return v.map((x) => String(x));
  if (v === undefined || v === null || v === '') return [];
  return [String(v)];
}

function combine(selected, extra, max) {
  return [...safeList(selected), safeLine(extra, max)].filter(Boolean).join('、');
}

function normalizeArchitecture(architecture) {
  if (architecture === undefined || architecture === null || architecture === '') return 'auto';
  return String(architecture);
}

/**
 * 校验输入；返回 { ok, errors }。当前只校验原页会阻断提交的昵称，以及未知架构。
 * @param {object} input
 */
export function validateInput(input) {
  const errors = [];
  const src = input || {};
  if (!safeLine(src.nickname, PROMPT_LIMITS.nickname)) {
    errors.push({ field: 'nickname', code: 'NICKNAME_REQUIRED', message: '先给自己取一个昵称吧！' });
  }
  const arch = normalizeArchitecture(src.architecture);
  if (arch !== 'auto' && !ARCHITECTURE_TITLES[arch]) {
    errors.push({ field: 'architecture', code: 'INVALID_ARCHITECTURE', message: '请选择有效的创意空间形式。' });
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 生成与原页 generate() 逐字一致的提示词。
 * @param {object} input 见文件头
 * @param {{name:string, arch:string, ref:string}|null} [reference]
 * @returns {string}
 */
export function buildPrompt(input, reference = null) {
  const validation = validateInput(input);
  if (!validation.ok) {
    const e = validation.errors[0];
    throw new PromptInputError(e.message, e.field, e.code);
  }
  if (reference !== null && reference !== undefined) {
    const ok =
      typeof reference === 'object' &&
      typeof reference.name === 'string' &&
      reference.name &&
      typeof reference.arch === 'string' &&
      reference.arch &&
      typeof reference.ref === 'string' &&
      reference.ref;
    if (!ok) {
      throw new PromptInputError('参考案例需包含 name / arch / ref。', 'referenceId', 'INVALID_REFERENCE');
    }
  }

  const src = input || {};
  const name = safeLine(src.nickname, PROMPT_LIMITS.nickname);
  const grade = src.grade || '';
  const world = safeLine(src.world, PROMPT_LIMITS.world);
  const idea = safeLine(src.idea, PROMPT_LIMITS.idea);
  const hobbies = combine(src.hobbies, src.hobbiesExtra, PROMPT_LIMITS.hobbiesExtra);
  const colors = combine(src.colors, src.colorsExtra, PROMPT_LIMITS.colorsExtra);
  const dream = safeLine(src.dream, PROMPT_LIMITS.dream);
  const pet = safeLine(src.pet, PROMPT_LIMITS.pet);
  const extra = safeLine(src.extra, PROMPT_LIMITS.extra);
  const arch = normalizeArchitecture(src.architecture);
  const style = src.style || '';
  const plays = Array.isArray(src.plays)
    ? src.plays.filter((x) => typeof x === 'string' && x.trim() !== '')
    : typeof src.plays === 'string' && src.plays.trim() !== ''
      ? [src.plays]
      : [];
  const d = reference;

  const parts = [
    `# ${world || name + '的个人 AI 空间'}`,
    `请使用已安装的「星启-第一课个人AI空间Skill-V1.0」（内部标识 starry-creator-studio，RC5），根据以下学生创意原创开发一个可探索、可互动、可持续修改的个人 AI 空间。若 Skill 不可用，请如实说明，不要假装调用。`,
    `## 一、我的信息`,
    `- 昵称：${name}`,
    grade && `- 年级：${grade}`,
    hobbies && `- 兴趣：${hobbies}`,
    dream && `- 梦想：${dream}`,
    pet && `- 伙伴：${pet}`,
    ``,
    `## 二、我的世界与灵感`,
    world && `- 世界名称：${world}`,
    d
      ? `- 参考案例：${d.name}（${d.arch}）。参考它的体验方向：${d.ref}。案例仅作为灵感，不复制原有角色、完整地图、个人信息或专属美术；如果没有案例源码，就以文字描述作为参考。`
      : '- 不选固定案例，根据我的想象进行自由原创。',
    arch === 'auto'
      ? '- 创作架构：根据实际需求自主选择 A01/A02/A03/A04。'
      : `- 创作架构偏好：${arch} ${ARCHITECTURE_TITLES[arch]}。`,
    style && `- 美术偏好：${style}`,
    colors && `- 喜欢的颜色：${colors}`,
    idea && `- 我想象的世界：\n${idea}`,
    plays.length > 0 && `- 我想体验的玩法：${plays.join('、')}`,
    extra && `- 其他创意与修改：\n${extra}`,
    ``,
    `## 三、创作和交付要求`,
    `1. 以孩子的明确创意为主，AI 自主补充合理的世界观、独特主视觉、角色和互动。优先复用 Skill 的成熟美术与运行组件，不套固定模板；缺失能力原创开发。`,
    `2. 包含个人介绍、可达的作品馆及至少一个真正可操作的互动。作品馆预留个人IP、原创绘本、原创代码动画、原创小游戏和其他创意作品，不虚构已完成作品。`,
    `3. 适合小学生，保持清晰文字、协调配色、精致美术、电脑与手机适配；不索取或展示真实姓名、地址、学校、联系方式等敏感信息。`,
    `4. 优先课堂快速创作路径，建议总预算约5分钟并预留验收时间，不静默删除明确需求。如需真实3D，先检查 WebGL2，失败时如实说明并征得同意再选替代方案。`,
    `5. 输出可离线运行的单文件 HTML；使用真实浏览器检查画面、核心互动和保存反馈，避免空白画布。简要说明实际生成耗时、测试结果与未验证项，不假称上线。`,
  ];
  return parts.filter((v) => typeof v === 'string' && v !== '').join('\n');
}

export default { buildPrompt, validateInput, PROMPT_VERSION, PROMPT_ENGINE, ARCHITECTURE_TITLES, PROMPT_LIMITS, FORM_MAX_LENGTHS, PromptInputError };
