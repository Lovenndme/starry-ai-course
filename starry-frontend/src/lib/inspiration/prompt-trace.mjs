/**
 * 灵感启航「提示词问答轨迹」纯逻辑层。
 *
 * 约定：
 *  - 纯 ESM，零外部依赖；唯一依赖是 ./prompt-builder.origin.mjs。
 *  - 不依赖 DOM、localStorage、网络，不触碰页面组件与样式。
 *  - 所有函数都不修改调用方入参；返回值与入参之间不共享可变引用。
 *  - 提示词正文始终由 buildPrompt 生成，记录里的 prompt 与 buildPrompt 逐字一致。
 */
import {
  buildPrompt,
  PROMPT_VERSION,
  PROMPT_ENGINE,
  PROMPT_LIMITS,
} from './prompt-builder.origin.mjs';

export const PROMPT_TRACE_SCHEMA = 'starry-prompt-trace/v1';
export const PROMPT_TRACE_STORAGE_KEY = 'starry_prompt_traces_v1';

/**
 * 14 个提示词表单字段的标准化说明（顺序与 options.json 的 fields 一致）。
 * maxLength 记录归一化截断上限；与 prompt-builder 的 PROMPT_LIMITS 保持一致。
 */
export const PROMPT_TRACE_FIELDS = Object.freeze([
  Object.freeze({
    key: 'nickname',
    group: 'aboutMe',
    label: '我的昵称',
    type: 'text',
    required: true,
    multiple: false,
    maxLength: PROMPT_LIMITS.nickname,
    stepId: 'me',
  }),
  Object.freeze({
    key: 'grade',
    group: 'aboutMe',
    label: '我的年级',
    type: 'select',
    required: false,
    multiple: false,
    maxLength: null,
    stepId: 'me',
  }),
  Object.freeze({
    key: 'hobbies',
    group: 'aboutMe',
    label: '我喜欢做什么？',
    type: 'chips',
    required: false,
    multiple: true,
    maxLength: null,
    stepId: 'interests',
  }),
  Object.freeze({
    key: 'hobbiesExtra',
    group: 'aboutMe',
    label: '还喜欢什么？',
    type: 'text',
    required: false,
    multiple: false,
    maxLength: PROMPT_LIMITS.hobbiesExtra,
    stepId: 'interests',
  }),
  Object.freeze({
    key: 'dream',
    group: 'aboutMe',
    label: '我的梦想',
    type: 'textarea',
    required: false,
    multiple: false,
    maxLength: PROMPT_LIMITS.dream,
    stepId: 'interests',
  }),
  Object.freeze({
    key: 'pet',
    group: 'aboutMe',
    label: '我的好伙伴',
    type: 'text',
    required: false,
    multiple: false,
    maxLength: PROMPT_LIMITS.pet,
    stepId: 'interests',
  }),
  Object.freeze({
    key: 'world',
    group: 'myWorld',
    label: '世界叫什么名字？',
    type: 'text',
    required: false,
    multiple: false,
    maxLength: PROMPT_LIMITS.world,
    stepId: 'world',
  }),
  Object.freeze({
    key: 'idea',
    group: 'myWorld',
    label: '我想要的世界',
    type: 'textarea',
    required: false,
    multiple: false,
    maxLength: PROMPT_LIMITS.idea,
    stepId: 'world',
  }),
  Object.freeze({
    key: 'architecture',
    group: 'myWorld',
    label: '创意空间形式',
    type: 'select',
    required: false,
    multiple: false,
    maxLength: null,
    defaultValue: 'auto',
    stepId: 'visual',
  }),
  Object.freeze({
    key: 'style',
    group: 'myWorld',
    label: '我喜欢的画风',
    type: 'select',
    required: false,
    multiple: false,
    maxLength: null,
    stepId: 'visual',
  }),
  Object.freeze({
    key: 'colors',
    group: 'myWorld',
    label: '我喜欢的颜色',
    type: 'chips',
    required: false,
    multiple: true,
    maxLength: null,
    stepId: 'visual',
  }),
  Object.freeze({
    key: 'colorsExtra',
    group: 'myWorld',
    label: '其他喜欢的颜色',
    type: 'text',
    required: false,
    multiple: false,
    maxLength: PROMPT_LIMITS.colorsExtra,
    stepId: 'visual',
  }),
  Object.freeze({
    key: 'plays',
    group: 'myWorld',
    label: '我想在世界里做什么？',
    type: 'chips',
    required: false,
    multiple: true,
    maxLength: null,
    stepId: 'play',
  }),
  Object.freeze({
    key: 'extra',
    group: 'myWorld',
    label: '其他玩法或修改',
    type: 'textarea',
    required: false,
    multiple: false,
    maxLength: PROMPT_LIMITS.extra,
    stepId: 'play',
  }),
]);

/**
 * 5 轮问答常量：把 14 个字段分成 5 轮自然的儿童对话，顺序不可变。
 * 每轮 fieldKeys 合起来恰好覆盖全部 14 个字段，不重不漏。
 */
export const PROMPT_QA_STEPS = Object.freeze([
  Object.freeze({
    round: 1,
    id: 'me',
    title: '认识你',
    question: '你好呀！先告诉我你的昵称和年级吧。',
    fieldKeys: Object.freeze(['nickname', 'grade']),
  }),
  Object.freeze({
    round: 2,
    id: 'interests',
    title: '兴趣与梦想',
    question: '你平时喜欢做什么？有什么梦想，想带哪位好伙伴一起冒险？',
    fieldKeys: Object.freeze(['hobbies', 'hobbiesExtra', 'dream', 'pet']),
  }),
  Object.freeze({
    round: 3,
    id: 'world',
    title: '想象世界',
    question: '你想创造一个怎样的世界？里面有什么地方、角色和故事？',
    fieldKeys: Object.freeze(['world', 'idea']),
  }),
  Object.freeze({
    round: 4,
    id: 'visual',
    title: '世界的样子',
    question: '你希望这个世界是什么形式、什么画风、有哪些颜色？',
    fieldKeys: Object.freeze(['architecture', 'style', 'colors', 'colorsExtra']),
  }),
  Object.freeze({
    round: 5,
    id: 'play',
    title: '玩法与修改',
    question: '你想在里面体验什么玩法？还有什么其他创意或修改？',
    fieldKeys: Object.freeze(['plays', 'extra']),
  }),
]);

let idSequence = 0;

function safeLine(value, max) {
  return String(value || '').trim().slice(0, max);
}

function normalizeTextValue(value) {
  return value ? String(value) : '';
}

function normalizeTextList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item)).filter((item) => item !== '');
  }
  if (value === undefined || value === null || value === '') return [];
  return [String(value)].filter((item) => item !== '');
}

function normalizePlays(value) {
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === 'string' && item.trim() !== '');
  }
  if (typeof value === 'string' && value.trim() !== '') return [value];
  return [];
}

function normalizeArchitecture(value) {
  if (value === undefined || value === null || value === '') return 'auto';
  return String(value);
}

function normalizeNullableId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function toIsoTimestamp(value) {
  if (typeof value === 'string' && value.trim() !== '') return value;
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return new Date().toISOString();
}

function nextId(prefix) {
  idSequence += 1;
  const random = Math.floor(Math.random() * 0x100000000)
    .toString(36)
    .padStart(6, '0');
  return `${prefix}-${Date.now().toString(36)}-${idSequence.toString(36)}-${random}`;
}

function cloneValue(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return new Date(value.getTime());
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    seen.set(value, out);
    for (let index = 0; index < value.length; index += 1) {
      out[index] = cloneValue(value[index], seen);
    }
    return out;
  }
  const out = {};
  seen.set(value, out);
  for (const key of Object.keys(value)) {
    out[key] = cloneValue(value[key], seen);
  }
  return out;
}

function isFieldValueFilled(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'string') return value.trim() !== '';
  return value !== undefined && value !== null;
}

function buildQaSteps(fields) {
  return PROMPT_QA_STEPS.map((step) => {
    const answers = {};
    const filledKeys = [];
    for (const key of step.fieldKeys) {
      const value = fields[key];
      answers[key] = Array.isArray(value) ? value.slice() : value;
      if (isFieldValueFilled(value)) filledKeys.push(key);
    }
    const requiredKeys = PROMPT_TRACE_FIELDS.filter(
      (item) => item.required && step.fieldKeys.includes(item.key),
    ).map((item) => item.key);
    return {
      round: step.round,
      id: step.id,
      title: step.title,
      question: step.question,
      fieldKeys: step.fieldKeys.slice(),
      answers,
      filledKeys,
      emptyKeys: step.fieldKeys.filter((key) => !filledKeys.includes(key)),
      isComplete: requiredKeys.every((key) => filledKeys.includes(key)),
    };
  });
}

/**
 * 把任意表单输入标准化成固定 14 个字段的新对象。
 * 不校验必填项、不抛错（缺省值：字符串 ''、数组 []、architecture 'auto'）。
 * 不做输入修改；数组全部返回新数组。
 */
export function normalizePromptFields(input) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  return {
    nickname: safeLine(src.nickname, PROMPT_LIMITS.nickname),
    grade: normalizeTextValue(src.grade),
    hobbies: normalizeTextList(src.hobbies),
    hobbiesExtra: safeLine(src.hobbiesExtra, PROMPT_LIMITS.hobbiesExtra),
    dream: safeLine(src.dream, PROMPT_LIMITS.dream),
    pet: safeLine(src.pet, PROMPT_LIMITS.pet),
    world: safeLine(src.world, PROMPT_LIMITS.world),
    idea: safeLine(src.idea, PROMPT_LIMITS.idea),
    architecture: normalizeArchitecture(src.architecture),
    style: normalizeTextValue(src.style),
    colors: normalizeTextList(src.colors),
    colorsExtra: safeLine(src.colorsExtra, PROMPT_LIMITS.colorsExtra),
    plays: normalizePlays(src.plays),
    extra: safeLine(src.extra, PROMPT_LIMITS.extra),
  };
}

/**
 * 创建一条提示词问答轨迹记录。
 *
 * @param {object} input 表单输入（14 字段均可省略，nickname 必填）
 * @param {object} [options]
 * @param {{id?:string,name:string,arch:string,ref:string}|null} [options.reference]
 *   参考案例；省略或 null 表示自由原创
 * @param {string|null} [options.templateId] 灵感模板 id，缺省取 reference.id
 * @param {string|null} [options.adapterId] 生成适配器标识，缺省 null
 * @param {string} [options.id] 轨迹 id，缺省自动生成
 * @param {string|number|Date} [options.now] 创建时间，缺省当前时间
 * @returns {object} PromptTraceRecord
 */
export function createPromptTraceRecord(input, options = {}) {
  const opts = options && typeof options === 'object' && !Array.isArray(options) ? options : {};
  const fields = normalizePromptFields(input);
  const referenceInput = opts.reference === undefined ? null : opts.reference;

  // 校验（缺 nickname / 非法 architecture / 非法 reference）沿用 PromptInputError。
  // 提示词由标准化后的 14 字段生成，与 buildPrompt 原输入结果逐字一致。
  const prompt = buildPrompt(fields, referenceInput);

  let reference = null;
  if (referenceInput !== null) {
    reference = {
      id: normalizeNullableId(referenceInput.id),
      name: referenceInput.name,
      arch: referenceInput.arch,
      ref: referenceInput.ref,
    };
  }

  const createdAt = toIsoTimestamp(opts.now);
  const traceId = normalizeNullableId(opts.id) || nextId('trace');
  const templateId =
    opts.templateId === undefined ? (reference ? reference.id : null) : normalizeNullableId(opts.templateId);

  return {
    schema: PROMPT_TRACE_SCHEMA,
    id: traceId,
    createdAt,
    updatedAt: createdAt,
    templateId,
    reference,
    fields,
    qaSteps: buildQaSteps(fields),
    promptVersion: PROMPT_VERSION,
    promptEngine: {
      name: PROMPT_ENGINE.name,
      id: PROMPT_ENGINE.id,
      revision: PROMPT_ENGINE.revision,
    },
    prompt,
    refinements: [],
    adapterId: normalizeNullableId(opts.adapterId),
  };
}

/**
 * 向轨迹追加一次自由微调记录，返回新轨迹，原轨迹与入参对象均不被修改。
 *
 * @param {object} trace 原 PromptTraceRecord
 * @param {object} refinement
 * @param {string} refinement.instruction 学生本轮修改要求（去首尾空白后必填）
 * @param {string} [refinement.prompt] 本次提交的基础提示词快照，缺省取 trace.prompt
 * @param {string|null} [refinement.adapterId] 生成适配器标识
 * @param {object|null} [refinement.result] 适配器返回结果快照（深拷贝保存）
 * @param {string} [refinement.id] 记录 id，缺省自动生成
 * @param {string|number|Date} [refinement.createdAt] 追加时间，缺省当前时间
 * @returns {object} 新的 PromptTraceRecord
 */
export function appendRefinementToTrace(trace, refinement) {
  if (!trace || typeof trace !== 'object' || Array.isArray(trace)) {
    throw new TypeError('appendRefinementToTrace 需要有效的提示词轨迹对象。');
  }
  if (!refinement || typeof refinement !== 'object' || Array.isArray(refinement)) {
    throw new TypeError('appendRefinementToTrace 需要有效的微调记录对象。');
  }
  if (typeof refinement.instruction !== 'string' || refinement.instruction.trim() === '') {
    throw new TypeError('微调要求 instruction 不能为空。');
  }

  const clonedTrace = cloneValue(trace);
  const existing = Array.isArray(clonedTrace.refinements) ? clonedTrace.refinements : [];
  const instruction = refinement.instruction.trim();
  const createdAt = toIsoTimestamp(refinement.createdAt);
  const prompt =
    refinement.prompt !== undefined
      ? String(refinement.prompt)
      : typeof clonedTrace.prompt === 'string'
        ? clonedTrace.prompt
        : '';
  const result = refinement.result === undefined ? null : cloneValue(refinement.result);
  const adapterId =
    normalizeNullableId(refinement.adapterId) ??
    (result && typeof result === 'object' ? normalizeNullableId(result.adapterId) : null) ??
    normalizeNullableId(clonedTrace.adapterId);
  const refinementId = normalizeNullableId(refinement.id) || nextId('refine');

  const entry = {
    id: refinementId,
    index: existing.length + 1,
    instruction,
    prompt,
    adapterId,
    result,
    createdAt,
  };

  clonedTrace.refinements = [...existing, entry];
  clonedTrace.updatedAt = createdAt;
  return clonedTrace;
}

function parseStoredRecords(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          typeof item.id === 'string' &&
          item.id.trim() !== '',
      )
      .map((item) => cloneValue(item));
  } catch {
    return [];
  }
}

function assertStoredTrace(trace) {
  if (
    !trace ||
    typeof trace !== 'object' ||
    Array.isArray(trace) ||
    typeof trace.id !== 'string' ||
    trace.id.trim() === ''
  ) {
    throw new TypeError('保存轨迹需要带非空字符串 id 的 PromptTraceRecord 对象。');
  }
}

/**
 * 创建提示词轨迹存储。优先读写 storage（如 window.localStorage）的
 * starry_prompt_traces_v1 键；未提供 storage 或任一读写抛错时，自动降级为
 * 仅本次运行有效的内存态，不向调用方抛错。
 *
 * storage 只需提供 getItem(key) / setItem(key, value) 两个方法。
 */
export function createTraceStore(storage) {
  let mode = 'memory';
  let target = null;
  let records = [];

  if (
    storage &&
    typeof storage === 'object' &&
    typeof storage.getItem === 'function' &&
    typeof storage.setItem === 'function'
  ) {
    try {
      const raw = storage.getItem(PROMPT_TRACE_STORAGE_KEY);
      target = storage;
      mode = 'persistent';
      records = parseStoredRecords(raw);
    } catch {
      target = null;
      mode = 'memory';
      records = [];
    }
  }

  function persist() {
    if (mode !== 'persistent' || !target) return;
    try {
      target.setItem(PROMPT_TRACE_STORAGE_KEY, JSON.stringify(records));
    } catch {
      mode = 'memory';
      target = null;
    }
  }

  return {
    storageKey: PROMPT_TRACE_STORAGE_KEY,

    get mode() {
      return mode;
    },

    get isPersistent() {
      return mode === 'persistent';
    },

    /** 返回全部轨迹的深拷贝，按保存/插入顺序排列。 */
    list() {
      return records.map((record) => cloneValue(record));
    },

    /** 按 id 读取轨迹深拷贝；未找到返回 null。 */
    get(id) {
      if (typeof id !== 'string' || id === '') return null;
      const found = records.find((record) => record.id === id);
      return found ? cloneValue(found) : null;
    },

    /** 以 id 为准新增或覆盖轨迹；返回实际保存内容的深拷贝。 */
    save(trace) {
      assertStoredTrace(trace);
      const snapshot = cloneValue(trace);
      const index = records.findIndex((record) => record.id === snapshot.id);
      if (index >= 0) {
        records = records.map((record, i) => (i === index ? snapshot : record));
      } else {
        records = [...records, snapshot];
      }
      persist();
      return cloneValue(snapshot);
    },

    /** 删除指定轨迹，返回是否存在并已删除。 */
    remove(id) {
      if (typeof id !== 'string' || id === '') return false;
      const next = records.filter((record) => record.id !== id);
      if (next.length === records.length) return false;
      records = next;
      persist();
      return true;
    },

    /** 清空全部轨迹，返回被清掉的条数。 */
    clear() {
      const count = records.length;
      records = [];
      persist();
      return count;
    },
  };
}

export default {
  PROMPT_TRACE_SCHEMA,
  PROMPT_TRACE_STORAGE_KEY,
  PROMPT_TRACE_FIELDS,
  PROMPT_QA_STEPS,
  normalizePromptFields,
  createPromptTraceRecord,
  appendRefinementToTrace,
  createTraceStore,
};
