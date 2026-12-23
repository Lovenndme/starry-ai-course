// 运行：node --test starry-frontend/tests/prompt-trace.test.mjs
// 覆盖：14 字段映射与 5 轮问答、buildPrompt 逐字对齐、自由原创、缺昵称校验、
// 未选玩法干净输出、refinements 不可变追加、storage 异常降级、MockAdapter 闭环。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  PROMPT_TRACE_SCHEMA,
  PROMPT_TRACE_STORAGE_KEY,
  PROMPT_TRACE_FIELDS,
  PROMPT_QA_STEPS,
  normalizePromptFields,
  createPromptTraceRecord,
  appendRefinementToTrace,
  createTraceStore,
} from '../src/lib/inspiration/prompt-trace.mjs';
import {
  buildPrompt,
  PromptInputError,
  PROMPT_VERSION,
  PROMPT_ENGINE,
  PROMPT_LIMITS,
} from '../src/lib/inspiration/prompt-builder.origin.mjs';
import {
  DEFAULT_AGENT_ADAPTER_ID,
  createStaticMockAgentAdapter,
  registerAgentAdapter,
  getAgentAdapter,
} from '../src/lib/inspiration/agent-adapter.ts';

const here = dirname(fileURLToPath(import.meta.url));
const optionsJson = JSON.parse(
  readFileSync(join(here, '../src/data/inspiration/options.json'), 'utf8'),
);
const referencesJson = JSON.parse(
  readFileSync(join(here, '../src/data/inspiration/references.json'), 'utf8'),
);
const HAND_REFERENCE = referencesJson.references.find((item) => item.id === 'hand');
const GALAXY_REFERENCE = referencesJson.references.find((item) => item.id === 'galaxy');

const FIXED_NOW = '2026-12-18T08:00:00.000Z';
const FIXED_NOW_2 = '2026-12-18T08:05:00.000Z';

const FULL_INPUT = Object.freeze({
  nickname: ' 小星 ',
  grade: '小学三年级',
  hobbies: Object.freeze(['画画', '看星星']),
  hobbiesExtra: '研究恐龙',
  dream: '成为宇宙探险家',
  pet: '一只叫布丁的橙色小兔子',
  world: '糖果星球',
  idea: '会飞的糖果城堡\n还有热气球',
  architecture: 'A02',
  style: '水彩',
  colors: Object.freeze(['蓝色', '金色']),
  colorsExtra: '银色',
  plays: Object.freeze(['自由探索', '趣味小游戏']),
  extra: '加一段音乐会\n和星空背景',
});

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function createThrowingStorage({ throwOnGet = false, throwOnSet = false } = {}) {
  const map = new Map();
  return {
    map,
    getItem(key) {
      if (throwOnGet) throw new Error('storage getItem blocked');
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (throwOnSet) throw new Error('storage setItem blocked');
      map.set(key, String(value));
    },
  };
}

test('14 字段与 5 轮问答常量：与 options.json 对齐，标准化不修改入参', () => {
  const optionKeys = optionsJson.fields.map((field) => field.key);
  const traceKeys = PROMPT_TRACE_FIELDS.map((field) => field.key);

  assert.equal(optionKeys.length, 14);
  assert.equal(PROMPT_TRACE_FIELDS.length, 14);
  assert.deepEqual(traceKeys, optionKeys);
  assert.equal(new Set(traceKeys).size, 14);
  assert.equal(Object.isFrozen(PROMPT_TRACE_FIELDS), true);
  for (const field of PROMPT_TRACE_FIELDS) {
    assert.equal(Object.isFrozen(field), true);
    const option = optionsJson.fields.find((item) => item.key === field.key);
    assert.ok(option, `${field.key} 应存在于 options.json`);
    assert.equal(field.group, option.group);
    assert.equal(field.required, option.key === 'nickname');
  }

  assert.equal(PROMPT_TRACE_FIELDS.find((f) => f.key === 'nickname').maxLength, 24);
  assert.equal(PROMPT_TRACE_FIELDS.find((f) => f.key === 'hobbiesExtra').maxLength, 160);
  assert.equal(PROMPT_TRACE_FIELDS.find((f) => f.key === 'dream').maxLength, 300);
  assert.equal(PROMPT_TRACE_FIELDS.find((f) => f.key === 'pet').maxLength, 120);
  assert.equal(PROMPT_TRACE_FIELDS.find((f) => f.key === 'world').maxLength, 45);
  assert.equal(PROMPT_TRACE_FIELDS.find((f) => f.key === 'idea').maxLength, 900);
  assert.equal(
    PROMPT_TRACE_FIELDS.find((f) => f.key === 'colorsExtra').maxLength,
    PROMPT_LIMITS.colorsExtra,
  );
  assert.equal(PROMPT_TRACE_FIELDS.find((f) => f.key === 'extra').maxLength, 500);

  assert.equal(PROMPT_QA_STEPS.length, 5);
  assert.equal(Object.isFrozen(PROMPT_QA_STEPS), true);
  assert.deepEqual(
    PROMPT_QA_STEPS.map((step) => step.round),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    PROMPT_QA_STEPS.map((step) => step.id),
    ['me', 'interests', 'world', 'visual', 'play'],
  );
  const flattenedKeys = PROMPT_QA_STEPS.flatMap((step) => [...step.fieldKeys]);
  assert.deepEqual(flattenedKeys, optionKeys);
  assert.equal(new Set(flattenedKeys).size, 14);
  for (const step of PROMPT_QA_STEPS) {
    assert.equal(Object.isFrozen(step), true);
    assert.equal(Object.isFrozen(step.fieldKeys), true);
    assert.ok(step.title.length > 0);
    assert.ok(step.question.length > 0);
    for (const key of step.fieldKeys) {
      const field = PROMPT_TRACE_FIELDS.find((item) => item.key === key);
      assert.equal(field.stepId, step.id);
    }
  }

  const input = deepFreeze({
    nickname: `  ${'小星'.repeat(20)}  `,
    grade: '小学三年级',
    hobbies: ['画画', '', '看星星'],
    hobbiesExtra: `喜欢${'恐龙'.repeat(100)}`,
    dream: '成为宇宙探险家',
    pet: '布丁兔',
    world: '糖果星球',
    idea: '会飞的糖\n还有热气球',
    architecture: null,
    style: '水彩',
    colors: ['蓝色', '', '金色'],
    colorsExtra: `银色${'闪粉'.repeat(120)}`,
    plays: ['自由探索', 0, null, '', '趣味小游戏'],
    extra: '加一段音乐会',
  });
  const snapshot = JSON.stringify(input);
  const fields = normalizePromptFields(input);

  assert.equal(JSON.stringify(input), snapshot, '标准化不得修改调用方入参');
  assert.deepEqual(Object.keys(fields), optionKeys);
  assert.equal(fields.nickname, '小星'.repeat(12));
  assert.equal(fields.nickname.length, 24);
  assert.equal(fields.grade, '小学三年级');
  assert.deepEqual(fields.hobbies, ['画画', '看星星']);
  assert.equal(fields.hobbiesExtra.length, 160);
  assert.equal(fields.hobbiesExtra, `喜欢${'恐龙'.repeat(100)}`.slice(0, 160));
  assert.equal(fields.architecture, 'auto');
  assert.equal(fields.style, '水彩');
  assert.deepEqual(fields.colors, ['蓝色', '金色']);
  assert.equal(fields.colorsExtra.length, 160, 'colorsExtra 按提示词生成器 160 截断');
  assert.deepEqual(fields.plays, ['自由探索', '趣味小游戏']);
  assert.notEqual(fields.hobbies, input.hobbies);
  assert.notEqual(fields.colors, input.colors);
  assert.notEqual(fields.plays, input.plays);

  const defaults = normalizePromptFields(null);
  assert.equal(defaults.nickname, '');
  assert.equal(defaults.grade, '');
  assert.equal(defaults.architecture, 'auto');
  assert.equal(defaults.style, '');
  assert.deepEqual(defaults.hobbies, []);
  assert.deepEqual(defaults.colors, []);
  assert.deepEqual(defaults.plays, []);
  assert.deepEqual(Object.keys(defaults), optionKeys);
  assert.deepEqual(normalizePromptFields(undefined), defaults);
});

test('buildPrompt 逐字对齐：提示词、参考案例与 5 轮问答快照完整留痕', () => {
  const snapshot = JSON.stringify(FULL_INPUT);
  const trace = createPromptTraceRecord(FULL_INPUT, {
    reference: HAND_REFERENCE,
    now: FIXED_NOW,
  });

  assert.equal(JSON.stringify(FULL_INPUT), snapshot, '创建轨迹不得修改调用方入参');
  assert.equal(trace.schema, PROMPT_TRACE_SCHEMA);
  assert.equal(typeof trace.id, 'string');
  assert.ok(trace.id.length > 0);
  assert.equal(trace.createdAt, FIXED_NOW);
  assert.equal(trace.updatedAt, FIXED_NOW);
  assert.equal(trace.templateId, 'hand');
  assert.equal(trace.adapterId, null);
  assert.deepEqual(trace.reference, {
    id: 'hand',
    name: '手绘奇妙世界',
    arch: 'A01',
    ref: '手绘手账布局、创作贴纸和个人作品展示',
  });
  assert.deepEqual(trace.fields, normalizePromptFields(FULL_INPUT));
  assert.equal(trace.fields.nickname, '小星');
  assert.equal(trace.prompt, buildPrompt(FULL_INPUT, HAND_REFERENCE));
  assert.equal(trace.prompt, buildPrompt(trace.fields, trace.reference));
  assert.equal(
    trace.prompt,
    buildPrompt(trace.fields, {
      id: trace.reference.id,
      name: trace.reference.name,
      arch: trace.reference.arch,
      ref: trace.reference.ref,
    }),
  );
  assert.ok(trace.prompt.includes('- 参考案例：手绘奇妙世界（A01）。参考它的体验方向：手绘手账布局、创作贴纸和个人作品展示。'));
  assert.ok(trace.prompt.includes('- 创作架构偏好：A02 3D 沉浸式空间。'));
  assert.ok(trace.prompt.includes('- 兴趣：画画、看星星、研究恐龙'));
  assert.ok(trace.prompt.includes('- 喜欢的颜色：蓝色、金色、银色'));
  assert.ok(trace.prompt.includes('- 我想体验的玩法：自由探索、趣味小游戏'));
  assert.ok(trace.prompt.includes('- 其他创意与修改：\n加一段音乐会\n和星空背景'));
  assert.equal(trace.promptVersion, PROMPT_VERSION);
  assert.deepEqual(trace.promptEngine, {
    name: PROMPT_ENGINE.name,
    id: PROMPT_ENGINE.id,
    revision: PROMPT_ENGINE.revision,
  });
  assert.notEqual(trace.promptEngine, PROMPT_ENGINE);
  assert.deepEqual(trace.refinements, []);
  assert.equal(trace.qaSteps.length, 5);
  assert.deepEqual(
    trace.qaSteps.map((step) => step.round),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(trace.qaSteps[0].filledKeys, ['nickname', 'grade']);
  assert.deepEqual(trace.qaSteps[0].isComplete, true);
  assert.deepEqual(trace.qaSteps[1].filledKeys, [
    'hobbies',
    'hobbiesExtra',
    'dream',
    'pet',
  ]);
  assert.deepEqual(trace.qaSteps[1].answers.hobbies, ['画画', '看星星']);
  assert.notEqual(trace.qaSteps[1].answers.hobbies, trace.fields.hobbies);
  assert.equal(trace.qaSteps[2].answers.world, '糖果星球');
  assert.deepEqual(trace.qaSteps[3].filledKeys, [
    'architecture',
    'style',
    'colors',
    'colorsExtra',
  ]);
  assert.deepEqual(trace.qaSteps[4].filledKeys, ['plays', 'extra']);
  assert.equal(trace.qaSteps[4].answers.plays.join('、'), '自由探索、趣味小游戏');
  assert.notEqual(trace.qaSteps[4].answers.plays, trace.fields.plays);

  // 仅填昵称也可建轨迹；其余轮次标记未填。
  const minimal = createPromptTraceRecord(
    { nickname: '糖糖' },
    { now: FIXED_NOW, reference: GALAXY_REFERENCE },
  );
  assert.equal(minimal.prompt, buildPrompt({ nickname: '糖糖' }, GALAXY_REFERENCE));
  assert.equal(minimal.templateId, 'galaxy');
  assert.equal(minimal.reference.arch, 'A03');
  assert.deepEqual(minimal.qaSteps[0].filledKeys, ['nickname']);
  assert.equal(minimal.qaSteps[0].isComplete, true);
  assert.deepEqual(minimal.qaSteps[1].filledKeys, []);
  assert.deepEqual(minimal.qaSteps[4].filledKeys, []);
  assert.equal(minimal.qaSteps[1].isComplete, true, '第 2 轮没有必填项');

  // 独立生成的 id 不与显式 id 冲突，后续追加结果不改原轨迹。
  const withId = createPromptTraceRecord(FULL_INPUT, {
    id: 'trace-fixed-1',
    templateId: 'custom-template',
    adapterId: 'adapter-x',
    now: FIXED_NOW_2,
    reference: HAND_REFERENCE,
  });
  assert.equal(withId.id, 'trace-fixed-1');
  assert.equal(withId.templateId, 'custom-template');
  assert.equal(withId.adapterId, 'adapter-x');
  assert.equal(withId.createdAt, FIXED_NOW_2);
});

test('无参考案例：走自由原创，不出现参考案例行', () => {
  const input = { nickname: '小星', world: '糖果星球', idea: '会飞的糖' };
  const expected = buildPrompt(input, null);
  for (const options of [undefined, {}, { reference: null }, { reference: undefined }]) {
    const trace = createPromptTraceRecord(input, { ...(options || {}), now: FIXED_NOW });
    assert.equal(trace.reference, null);
    assert.equal(trace.templateId, null);
    assert.equal(trace.prompt, expected);
    assert.ok(trace.prompt.includes('- 不选固定案例，根据我的想象进行自由原创。'));
    assert.equal(trace.prompt.includes('- 参考案例：'), false);
  }

  const templateOnly = createPromptTraceRecord(input, {
    templateId: 'hand',
    reference: null,
    now: FIXED_NOW,
  });
  assert.equal(templateOnly.reference, null);
  assert.equal(templateOnly.templateId, 'hand');
  assert.equal(templateOnly.prompt.includes('- 参考案例：'), false);
});

test('缺 nickname 或非法输入：沿用 PromptInputError 校验错误且不创建记录', () => {
  for (const badInput of [{}, { nickname: '   ' }, { grade: '小学三年级' }, null, undefined]) {
    assert.throws(
      () => createPromptTraceRecord(badInput, { now: FIXED_NOW }),
      (error) => {
        assert.ok(error instanceof PromptInputError);
        assert.equal(error.name, 'PromptInputError');
        assert.equal(error.field, 'nickname');
        assert.equal(error.code, 'NICKNAME_REQUIRED');
        assert.equal(error.message, '先给自己取一个昵称吧！');
        return true;
      },
    );
  }

  assert.throws(
    () => createPromptTraceRecord({ nickname: '小星', architecture: 'A99' }),
    (error) => error instanceof PromptInputError && error.code === 'INVALID_ARCHITECTURE',
  );
  assert.throws(
    () =>
      createPromptTraceRecord(
        { nickname: '小星' },
        { reference: { name: '缺字段的案例', arch: 'A01' } },
      ),
    (error) => error instanceof PromptInputError && error.code === 'INVALID_REFERENCE',
  );
});

test('未选玩法：不输出独立 0 行或玩法行，提示词与 buildPrompt 一致', () => {
  const base = {
    nickname: '小星',
    grade: '小学三年级',
    world: '糖果星球',
    idea: '会飞的糖',
    style: '水彩',
    extra: '加音乐',
  };
  const expected = buildPrompt({ ...base, plays: [] }, null);
  const variants = [undefined, [], null, '', '   ', [null, ''], {}, 0];
  for (const plays of variants) {
    const input = { ...base, plays };
    const trace = createPromptTraceRecord(input, { now: FIXED_NOW });
    assert.equal(trace.prompt, expected, `plays=${JSON.stringify(plays)} 提示词应保持一致`);
    assert.equal(trace.prompt, buildPrompt(input, null));
    assert.equal(trace.prompt.split('\n').includes('0'), false);
    assert.equal(trace.prompt.includes('我想体验的玩法'), false);
    assert.equal(trace.prompt.includes('undefined'), false);
    assert.deepEqual(trace.fields.plays, []);
    assert.deepEqual(trace.qaSteps[4].answers.plays, []);
    assert.deepEqual(trace.qaSteps[4].emptyKeys, ['plays']);
  }

  const withPlays = createPromptTraceRecord(
    { ...base, plays: ['自由探索', '趣味小游戏'] },
    { now: FIXED_NOW },
  );
  assert.ok(withPlays.prompt.includes('- 我想体验的玩法：自由探索、趣味小游戏'));
  assert.equal(withPlays.prompt, buildPrompt({ ...base, plays: ['自由探索', '趣味小游戏'] }, null));
  assert.deepEqual(withPlays.qaSteps[4].filledKeys, ['plays', 'extra']);
});

test('refinements 追加不可变：返回新轨迹，原轨迹与入参保持原样', () => {
  const original = deepFreeze(
    createPromptTraceRecord(FULL_INPUT, {
      reference: HAND_REFERENCE,
      adapterId: 'adapter-base',
      now: FIXED_NOW,
    }),
  );
  const originalSnapshot = JSON.stringify(original);
  const refinementInput = deepFreeze({
    id: 'refine-fixed-1',
    instruction: '  加一个会唱歌的小机器人  ',
    prompt: '本轮提交的提示词快照',
    adapterId: 'mock-x',
    result: {
      adapterId: 'mock-x',
      version: 2,
      html: '<main>v2</main>',
      summary: '已更新',
      nested: { tags: ['音乐', '机器人'] },
    },
    createdAt: FIXED_NOW_2,
  });
  const refinementSnapshot = JSON.stringify(refinementInput);

  const next = appendRefinementToTrace(original, refinementInput);
  assert.notEqual(next, original);
  assert.equal(JSON.stringify(original), originalSnapshot, '原轨迹不得被修改');
  assert.equal(JSON.stringify(refinementInput), refinementSnapshot, '微调入参不得被修改');
  assert.equal(next.id, original.id);
  assert.equal(next.createdAt, original.createdAt);
  assert.equal(next.updatedAt, FIXED_NOW_2);
  assert.equal(next.prompt, original.prompt);
  assert.equal(next.fields.nickname, original.fields.nickname);
  assert.equal(original.refinements.length, 0);
  assert.equal(next.refinements.length, 1);
  assert.equal(next.refinements[0].id, 'refine-fixed-1');
  assert.equal(next.refinements[0].index, 1);
  assert.equal(next.refinements[0].instruction, '加一个会唱歌的小机器人');
  assert.equal(next.refinements[0].prompt, '本轮提交的提示词快照');
  assert.equal(next.refinements[0].adapterId, 'mock-x');
  assert.equal(next.refinements[0].createdAt, FIXED_NOW_2);
  assert.deepEqual(next.refinements[0].result, refinementInput.result);
  assert.notEqual(next.refinements[0].result, refinementInput.result);

  const second = appendRefinementToTrace(next, {
    instruction: '再加一段星空音乐',
    result: { adapterId: 'mock-y', version: 3 },
    createdAt: '2026-12-18T08:10:00.000Z',
  });
  assert.notEqual(second, next);
  assert.equal(next.refinements.length, 1, '再次追加不得修改上一版轨迹');
  assert.equal(second.refinements.length, 2);
  assert.equal(second.refinements[0].index, 1);
  assert.equal(second.refinements[1].index, 2);
  assert.equal(second.refinements[1].instruction, '再加一段星空音乐');
  assert.equal(second.refinements[1].prompt, original.prompt, '缺省沿用原轨迹提示词');
  assert.equal(second.refinements[1].adapterId, 'mock-y', '缺省从 result 取适配器 id');
  assert.equal(second.updatedAt, '2026-12-18T08:10:00.000Z');
  assert.ok(second.refinements[1].id.startsWith('refine-'));
  assert.notEqual(second.refinements[1].id, second.refinements[0].id);

  const fallbackAdapter = appendRefinementToTrace(original, { instruction: '换一种颜色' });
  assert.equal(fallbackAdapter.refinements[0].prompt, original.prompt);
  assert.equal(fallbackAdapter.refinements[0].adapterId, 'adapter-base');
  assert.equal(fallbackAdapter.refinements[0].result, null);

  const mutableResult = { nested: { tags: ['原始'] } };
  const withMutable = appendRefinementToTrace(original, {
    instruction: '保护深拷贝',
    result: mutableResult,
  });
  mutableResult.nested.tags.push('调用方后续修改');
  assert.deepEqual(withMutable.refinements[0].result.nested.tags, ['原始']);

  for (const badRefinement of [null, {}, { instruction: '   ' }, '直接传字符串']) {
    assert.throws(
      () => appendRefinementToTrace(original, badRefinement),
      TypeError,
    );
  }
  assert.throws(() => appendRefinementToTrace(null, { instruction: '改一下' }), TypeError);
  assert.equal(JSON.stringify(original), originalSnapshot);
});

test('createTraceStore：读写 starry_prompt_traces_v1，覆盖更新与深拷贝隔离', () => {
  const storage = createMemoryStorage();
  const store = createTraceStore(storage);
  const first = createPromptTraceRecord(
    { nickname: '小星', world: '糖果星球' },
    { now: FIXED_NOW, reference: HAND_REFERENCE },
  );
  const second = createPromptTraceRecord(
    { nickname: '糖糖', world: '彩虹花园' },
    { now: FIXED_NOW_2 },
  );

  assert.equal(PROMPT_TRACE_STORAGE_KEY, 'starry_prompt_traces_v1');
  assert.equal(store.storageKey, 'starry_prompt_traces_v1');
  assert.equal(store.mode, 'persistent');
  assert.equal(store.isPersistent, true);
  assert.deepEqual(store.list(), []);
  assert.equal(store.get(first.id), null);

  const saved = store.save(first);
  assert.deepEqual(saved, first);
  assert.notEqual(saved, first);
  assert.ok(storage.map.has('starry_prompt_traces_v1'));
  assert.deepEqual(JSON.parse(storage.getItem('starry_prompt_traces_v1')), [first]);

  store.save(second);
  assert.deepEqual(store.list().map((item) => item.id), [first.id, second.id]);
  assert.deepEqual(store.get(second.id), second);

  const firstUpdated = appendRefinementToTrace(first, {
    instruction: '加一个会唱歌的小机器人',
    createdAt: '2026-12-18T08:15:00.000Z',
  });
  store.save(firstUpdated);
  assert.equal(store.list().length, 2, '同 id 保存应覆盖而非追加');
  assert.deepEqual(store.list().map((item) => item.id), [first.id, second.id]);
  assert.deepEqual(store.get(first.id), firstUpdated);
  assert.equal(store.get(first.id).refinements.length, 1);

  // 深拷贝隔离：修改 store 返回值不影响内部与存储。
  const got = store.get(first.id);
  got.fields.nickname = '被改坏';
  got.refinements.push({ id: 'bad' });
  assert.equal(store.get(first.id).fields.nickname, '小星');
  const listed = store.list();
  listed[1].id = 'mutated';
  assert.deepEqual(store.list().map((item) => item.id), [first.id, second.id]);

  // 新 store 从同一 storage 重新加载。
  const reloaded = createTraceStore(storage);
  assert.equal(reloaded.mode, 'persistent');
  assert.deepEqual(reloaded.list(), [firstUpdated, second]);
  assert.equal(reloaded.remove(first.id), true);
  assert.equal(reloaded.remove('not-exist'), false);
  assert.deepEqual(reloaded.list().map((item) => item.id), [second.id]);
  assert.deepEqual(JSON.parse(storage.getItem('starry_prompt_traces_v1')), [second]);
  assert.equal(reloaded.clear(), 1);
  assert.deepEqual(reloaded.list(), []);
  assert.deepEqual(JSON.parse(storage.getItem('starry_prompt_traces_v1')), []);

  assert.throws(() => store.save({}), TypeError);
  assert.throws(() => store.save(null), TypeError);
});

test('createTraceStore：storage 抛错自动降级内存态，不向外抛错', () => {
  const trace = createPromptTraceRecord({ nickname: '小星', world: '糖果星球' }, { now: FIXED_NOW });
  const other = createPromptTraceRecord({ nickname: '糖糖', world: '彩虹花园' }, { now: FIXED_NOW_2 });

  // getItem 直接抛错：构造与后续读写均可用内存态。
  const blockedGet = createThrowingStorage({ throwOnGet: true });
  let getStore;
  assert.doesNotThrow(() => {
    getStore = createTraceStore(blockedGet);
  });
  assert.equal(getStore.mode, 'memory');
  assert.equal(getStore.isPersistent, false);
  assert.doesNotThrow(() => getStore.save(trace));
  assert.deepEqual(getStore.list(), [trace]);
  assert.deepEqual(getStore.get(trace.id), trace);
  assert.equal(getStore.remove(trace.id), true);
  assert.deepEqual(getStore.list(), []);

  // setItem 抛错：首次持久化失败后自动转内存态，数据仍保留在本次会话。
  const blockedSet = createThrowingStorage({ throwOnSet: true });
  const setStore = createTraceStore(blockedSet);
  assert.equal(setStore.mode, 'persistent');
  assert.doesNotThrow(() => setStore.save(trace));
  assert.equal(setStore.mode, 'memory');
  assert.equal(setStore.isPersistent, false);
  assert.deepEqual(setStore.list(), [trace]);
  assert.doesNotThrow(() => setStore.save(other));
  assert.deepEqual(setStore.list(), [trace, other]);
  assert.equal(setStore.remove(trace.id), true);
  assert.deepEqual(setStore.list(), [other]);
  assert.equal(setStore.clear(), 1);
  assert.deepEqual(setStore.list(), []);

  // 未提供 storage 或 storage 结构不完整：内存态，不抛错。
  const noStorage = createTraceStore();
  assert.equal(noStorage.mode, 'memory');
  assert.equal(noStorage.isPersistent, false);
  noStorage.save(trace);
  assert.deepEqual(noStorage.list(), [trace]);
  assert.equal(createTraceStore(null).mode, 'memory');
  assert.equal(createTraceStore({}).mode, 'memory');
  assert.equal(createTraceStore({ getItem: () => null }).mode, 'memory');

  // 损坏的 JSON 不崩：视为空列表，后续写入可覆盖为合法数据。
  const corrupted = createMemoryStorage({ starry_prompt_traces_v1: '{broken' });
  const corruptedStore = createTraceStore(corrupted);
  assert.equal(corruptedStore.mode, 'persistent');
  assert.deepEqual(corruptedStore.list(), []);
  corruptedStore.save(trace);
  assert.deepEqual(createTraceStore(corrupted).list(), [trace]);

  // 非数组或非法条目被安全过滤。
  const invalid = createMemoryStorage({
    starry_prompt_traces_v1: JSON.stringify([null, {}, { id: '' }, { id: 'ok', value: 1 }]),
  });
  assert.deepEqual(createTraceStore(invalid).list(), [{ id: 'ok', value: 1 }]);
});

test('MockAdapter 闭环：初稿 → 微调 → 追加轨迹 → 落盘回读，并支持可插拔注册', async () => {
  const trace = createPromptTraceRecord(FULL_INPUT, {
    reference: HAND_REFERENCE,
    adapterId: DEFAULT_AGENT_ADAPTER_ID,
    now: FIXED_NOW,
  });
  const traceSnapshot = JSON.stringify(trace);

  const defaultAdapter = getAgentAdapter();
  assert.equal(DEFAULT_AGENT_ADAPTER_ID, 'static-mock');
  assert.equal(defaultAdapter.id, DEFAULT_AGENT_ADAPTER_ID);
  assert.equal(defaultAdapter.kind, 'mock');
  assert.equal(getAgentAdapter('static-mock'), defaultAdapter);
  assert.equal(getAgentAdapter(null), defaultAdapter);
  assert.equal(typeof defaultAdapter.generateInitial, 'function');
  assert.equal(typeof defaultAdapter.refineWithAgent, 'function');

  const initial = await defaultAdapter.generateInitial(trace);
  assert.equal(initial.adapterId, 'static-mock');
  assert.equal(initial.version, 1);
  assert.equal(initial.prompt, trace.prompt);
  assert.equal(initial.instruction, null);
  assert.equal(initial.title, '糖果星球');
  assert.ok(initial.summary.includes('第 1 版初稿'));
  assert.ok(initial.createdAt.length > 0);
  assert.ok(initial.html.startsWith('<!doctype html>'));
  assert.ok(initial.html.includes('糖果星球'));
  assert.ok(initial.html.includes('自由探索、趣味小游戏'));
  assert.equal(initial.html.includes('<script'), false);
  assert.deepEqual(initial.meta, { mock: true });
  assert.equal(JSON.stringify(trace), traceSnapshot, '生成初稿不得修改轨迹');

  const refined = await defaultAdapter.refineWithAgent(trace, '  加一个会唱歌的小机器人  ');
  assert.equal(refined.adapterId, 'static-mock');
  assert.equal(refined.version, 2);
  assert.equal(refined.prompt, trace.prompt);
  assert.equal(refined.instruction, '加一个会唱歌的小机器人');
  assert.ok(refined.summary.includes('第 2 版'));
  assert.ok(refined.html.includes('加一个会唱歌的小机器人'));
  assert.equal(JSON.stringify(trace), traceSnapshot, '微调不得修改轨迹');

  let loopTrace = createPromptTraceRecord(FULL_INPUT, {
    reference: HAND_REFERENCE,
    adapterId: initial.adapterId,
    now: FIXED_NOW,
  });
  loopTrace = appendRefinementToTrace(loopTrace, {
    instruction: refined.instruction,
    prompt: refined.prompt,
    adapterId: refined.adapterId,
    result: refined,
    createdAt: refined.createdAt,
  });
  assert.equal(loopTrace.refinements.length, 1);
  assert.equal(loopTrace.refinements[0].instruction, '加一个会唱歌的小机器人');
  assert.equal(loopTrace.refinements[0].adapterId, 'static-mock');
  assert.deepEqual(loopTrace.refinements[0].result, refined);

  const refinedAgain = await defaultAdapter.refineWithAgent(loopTrace, '再加一段星空音乐');
  assert.equal(refinedAgain.version, 3);
  assert.equal(refinedAgain.instruction, '再加一段星空音乐');
  assert.ok(refinedAgain.html.includes('再加一段星空音乐'));

  const storage = createMemoryStorage();
  const store = createTraceStore(storage);
  store.save(loopTrace);
  assert.deepEqual(createTraceStore(storage).get(loopTrace.id), loopTrace);
  assert.deepEqual(createTraceStore(storage).get(loopTrace.id).refinements[0].result, refined);

  // 注入固定时钟的 Mock 完全确定，且输出对 HTML 特殊字符转义。
  const deterministicA = createStaticMockAgentAdapter({
    id: 'static-mock-deterministic',
    now: () => FIXED_NOW,
  });
  const deterministicB = createStaticMockAgentAdapter({
    id: 'static-mock-deterministic',
    now: () => FIXED_NOW,
  });
  assert.deepEqual(
    await deterministicA.generateInitial(trace),
    await deterministicB.generateInitial(trace),
  );
  const trickyTrace = createPromptTraceRecord(
    {
      nickname: '<b>小星</b>',
      world: '<img src=x onerror=1>',
      idea: '</p><script>alert(1)</script>',
    },
    { now: FIXED_NOW },
  );
  const trickyResult = await defaultAdapter.generateInitial(trickyTrace);
  assert.equal(trickyResult.html.includes('<img'), false);
  assert.equal(trickyResult.html.includes('<script'), false);
  assert.ok(trickyResult.html.includes('&lt;img src=x onerror=1&gt;'));
  assert.ok(trickyResult.html.includes('&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;'));

  await assert.rejects(() => defaultAdapter.generateInitial({}), TypeError);
  await assert.rejects(() => defaultAdapter.refineWithAgent(trace, '   '), TypeError);
  await assert.rejects(() => defaultAdapter.refineWithAgent(null, '改一下'), TypeError);

  // 注册表：唯一 id 注册、重复拒绝、replace 显式替换、未知 id 明确报错。
  const customAdapter = createStaticMockAgentAdapter({
    id: 'test-remote-adapter',
    label: '测试适配器占位',
    now: () => FIXED_NOW_2,
  });
  assert.equal(registerAgentAdapter(customAdapter), customAdapter);
  assert.equal(getAgentAdapter('test-remote-adapter'), customAdapter);
  assert.throws(() => registerAgentAdapter(customAdapter), /已注册/);
  const replacement = createStaticMockAgentAdapter({
    id: 'test-remote-adapter',
    label: '测试适配器替换',
    now: () => FIXED_NOW,
  });
  assert.equal(registerAgentAdapter(replacement, { replace: true }), replacement);
  assert.equal(getAgentAdapter('test-remote-adapter'), replacement);
  assert.throws(() => getAgentAdapter('missing-adapter'), /未注册/);
  assert.throws(
    () => registerAgentAdapter({ id: '', generateInitial() {}, refineWithAgent() {} }),
    TypeError,
  );
  assert.throws(
    () => registerAgentAdapter({ id: 'broken-adapter', generateInitial() {} }),
    TypeError,
  );
});
