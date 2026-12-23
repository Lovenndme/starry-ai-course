// 运行：node --test tests/inspiration-logic.test.mjs
// 覆盖：提示词生成器 0 行缺陷修复、隔离壳封装、4×4 灵感目录与课堂首句灵感。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  buildPrompt,
  validateInput,
  PromptInputError,
  PROMPT_ENGINE,
  PROMPT_VERSION,
  ARCHITECTURE_TITLES,
  PROMPT_LIMITS,
  FORM_MAX_LENGTHS,
} from '../src/lib/inspiration/prompt-builder.origin.mjs';
import * as isolationOrigin from '../src/lib/inspiration/isolation.origin.mjs';
import {
  CSP_META,
  STORAGE_SHIM_SOURCE,
  isolateTemplateHtml,
  checkWebGL2Support,
} from '../src/lib/inspiration/isolation.ts';
import {
  INSPIRATION_ARCH_IDS,
  INSPIRATION_ARCHS,
  INSPIRATION_ARCH_GROUPS,
  INSPIRATION_TEMPLATES,
  INSPIRATION_REFERENCES,
  LEGACY_INSPIRATION_ID_MAP,
  DEFAULT_INSPIRATION_ID,
  STARTER_PROMPT_MAX_LENGTH,
  getArchIndex,
  getAdjacentArchId,
  getTemplatesByArch,
  getTemplateById,
  resolveInspirationId,
  getTemplateReference,
  resolveTemplateAssetUrl,
  buildTemplateStarterPrompt,
  buildFullSkillPrompt,
} from '../src/domain/inspirationCatalog.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '..');
const catalogRaw = JSON.parse(
  readFileSync(join(pkgRoot, 'src/data/inspiration/catalog.json'), 'utf8'),
);
const referencesRaw = JSON.parse(
  readFileSync(join(pkgRoot, 'src/data/inspiration/references.json'), 'utf8'),
);

const charCount = (text) => Array.from(text).length;

const GOLDEN_REFERENCE = {
  name: '手绘奇妙世界',
  arch: 'A01',
  ref: '手绘手账布局、创作贴纸和个人作品展示',
};

const GOLDEN_BASE_INPUT = {
  nickname: '小星',
  grade: '小学三年级',
  world: '糖果星球',
  idea: '会飞的糖',
  style: '水彩',
  plays: ['拼图', '探索'],
  extra: '加音乐',
};

const GOLDEN_WITH_PLAYS =
  '# 糖果星球\n' +
  '请使用已安装的「星启-第一课个人AI空间Skill-V1.0」（内部标识 starry-creator-studio，RC5），根据以下学生创意原创开发一个可探索、可互动、可持续修改的个人 AI 空间。若 Skill 不可用，请如实说明，不要假装调用。\n' +
  '## 一、我的信息\n' +
  '- 昵称：小星\n' +
  '- 年级：小学三年级\n' +
  '## 二、我的世界与灵感\n' +
  '- 世界名称：糖果星球\n' +
  '- 参考案例：手绘奇妙世界（A01）。参考它的体验方向：手绘手账布局、创作贴纸和个人作品展示。案例仅作为灵感，不复制原有角色、完整地图、个人信息或专属美术；如果没有案例源码，就以文字描述作为参考。\n' +
  '- 创作架构：根据实际需求自主选择 A01/A02/A03/A04。\n' +
  '- 美术偏好：水彩\n' +
  '- 我想象的世界：\n会飞的糖\n' +
  '- 我想体验的玩法：拼图、探索\n' +
  '- 其他创意与修改：\n加音乐\n' +
  '## 三、创作和交付要求\n' +
  '1. 以孩子的明确创意为主，AI 自主补充合理的世界观、独特主视觉、角色和互动。优先复用 Skill 的成熟美术与运行组件，不套固定模板；缺失能力原创开发。\n' +
  '2. 包含个人介绍、可达的作品馆及至少一个真正可操作的互动。作品馆预留个人IP、原创绘本、原创代码动画、原创小游戏和其他创意作品，不虚构已完成作品。\n' +
  '3. 适合小学生，保持清晰文字、协调配色、精致美术、电脑与手机适配；不索取或展示真实姓名、地址、学校、联系方式等敏感信息。\n' +
  '4. 优先课堂快速创作路径，建议总预算约5分钟并预留验收时间，不静默删除明确需求。如需真实3D，先检查 WebGL2，失败时如实说明并征得同意再选替代方案。\n' +
  '5. 输出可离线运行的单文件 HTML；使用真实浏览器检查画面、核心互动和保存反馈，避免空白画布。简要说明实际生成耗时、测试结果与未验证项，不假称上线。';

const GOLDEN_WITHOUT_PLAYS = GOLDEN_WITH_PLAYS.replace(
  '- 我想体验的玩法：拼图、探索\n',
  '',
);

test('提示词生成器：未选玩法（plays 为空/null/省略）不再输出独立 0 行，正文逐字保持', () => {
  assert.equal(buildPrompt(GOLDEN_BASE_INPUT, GOLDEN_REFERENCE), GOLDEN_WITH_PLAYS);

  for (const plays of [[], undefined, null, '', '   ', 0, {}, [null, '']]) {
    const input = { ...GOLDEN_BASE_INPUT, plays };
    const prompt = buildPrompt(input, GOLDEN_REFERENCE);
    assert.equal(prompt, GOLDEN_WITHOUT_PLAYS, `plays=${JSON.stringify(plays)} 应与无玩法正文一致`);
    assert.equal(/^0$/m.test(prompt), false, '不得出现独立 0 行');
    assert.equal(prompt.split('\n').includes('0'), false);
    assert.equal(prompt.includes('我想体验的玩法'), false);
    assert.equal(prompt.includes('undefined'), false);
    assert.equal(prompt.includes('false'), false);
  }

  // 仅必填昵称时的最小输入：不出现伪行，其余正文结构完整。
  const minimal = buildPrompt({ nickname: '小星' });
  assert.equal(/^0$/m.test(minimal), false);
  assert.ok(minimal.includes('- 昵称：小星'));
  assert.ok(minimal.includes('## 三、创作和交付要求'));
  assert.equal(minimal.includes('- 我想体验的玩法'), false);
});

test('提示词生成器：plays 仅保留非空字符串，输入对象与数组不被修改', () => {
  const mixed = {
    ...GOLDEN_BASE_INPUT,
    plays: [null, '', '   ', 123, {}, ['嵌套'], '拼图', '  ', '探索'],
  };
  const frozen = structuredClone(mixed);
  const prompt = buildPrompt(mixed, GOLDEN_REFERENCE);
  assert.ok(prompt.includes('- 我想体验的玩法：拼图、探索'));
  assert.equal(prompt.includes('[object Object]'), false);
  assert.equal(prompt.includes('123'), false);
  assert.deepEqual(mixed, frozen);

  assert.ok(
    buildPrompt({ ...GOLDEN_BASE_INPUT, plays: '自由画画' }, GOLDEN_REFERENCE).includes(
      '- 我想体验的玩法：自由画画',
    ),
  );

  // 深冻结的输入（含嵌套数组）也必须可安全生成且保持原样。
  const deepFrozen = Object.freeze({
    ...GOLDEN_BASE_INPUT,
    plays: Object.freeze(['拼图', '探索']),
    hobbies: Object.freeze(['画画']),
    colors: Object.freeze(['蓝色']),
  });
  const frozenReference = Object.freeze({ ...GOLDEN_REFERENCE });
  const before = JSON.stringify(deepFrozen);
  assert.equal(
    buildPrompt(deepFrozen, frozenReference),
    buildPrompt(
      { ...GOLDEN_BASE_INPUT, hobbies: ['画画'], colors: ['蓝色'] },
      GOLDEN_REFERENCE,
    ),
  );
  assert.equal(JSON.stringify(deepFrozen), before);
  assert.deepEqual(deepFrozen.plays, ['拼图', '探索']);

  const emptyPlaysFrozen = Object.freeze({
    ...GOLDEN_BASE_INPUT,
    plays: Object.freeze([]),
  });
  const beforeEmpty = JSON.stringify(emptyPlaysFrozen);
  assert.equal(buildPrompt(emptyPlaysFrozen, frozenReference), GOLDEN_WITHOUT_PLAYS);
  assert.equal(JSON.stringify(emptyPlaysFrozen), beforeEmpty);
  assert.equal(GOLDEN_REFERENCE.name, '手绘奇妙世界');
});

test('提示词生成器：校验边界、非法输入与既有常量保持', () => {
  assert.equal(PROMPT_VERSION, '第一课个人AI空间Skill-V1.0');
  assert.deepEqual(PROMPT_ENGINE, {
    name: '星启-第一课个人AI空间Skill-V1.0',
    id: 'starry-creator-studio',
    revision: 'RC5',
  });
  assert.equal(ARCHITECTURE_TITLES.A01, '创意个人网页');
  assert.equal(ARCHITECTURE_TITLES.A04, '2D 像素探索');
  assert.equal(PROMPT_LIMITS.nickname, 24);
  assert.equal(FORM_MAX_LENGTHS.colorsExtra, 100);

  assert.deepEqual(validateInput(null), {
    ok: false,
    errors: [
      { field: 'nickname', code: 'NICKNAME_REQUIRED', message: '先给自己取一个昵称吧！' },
    ],
  });
  assert.equal(validateInput({ nickname: '   ' }).ok, false);
  assert.equal(validateInput({ nickname: '小星' }).ok, true);
  assert.equal(validateInput({ nickname: '小星', architecture: 'A01' }).ok, true);
  assert.equal(validateInput({ nickname: '小星', architecture: 'auto' }).ok, true);
  assert.equal(validateInput({ nickname: '小星', architecture: 'A99' }).errors[0].code, 'INVALID_ARCHITECTURE');

  assert.throws(
    () => buildPrompt({}),
    (error) =>
      error instanceof PromptInputError &&
      error.field === 'nickname' &&
      error.code === 'NICKNAME_REQUIRED',
  );
  assert.throws(
    () => buildPrompt({ nickname: '小星', architecture: 'A99' }),
    (error) => error instanceof PromptInputError && error.code === 'INVALID_ARCHITECTURE',
  );
  assert.throws(
    () => buildPrompt({ nickname: '小星' }, {}),
    (error) => error instanceof PromptInputError && error.code === 'INVALID_REFERENCE',
  );
  assert.throws(
    () => buildPrompt({ nickname: '小星' }, { name: '手绘奇妙世界', arch: 'A01' }),
    (error) => error instanceof PromptInputError && error.code === 'INVALID_REFERENCE',
  );

  const auto = buildPrompt({ nickname: '小星', architecture: 'A03' });
  assert.ok(auto.includes('- 创作架构偏好：A03 载具地图探索。'));
  assert.ok(
    buildPrompt({ nickname: '小星', reference: undefined }).includes(
      '- 不选固定案例，根据我的想象进行自由原创。',
    ),
  );
  const free = buildPrompt({ nickname: '小星' }, null);
  assert.ok(free.includes('- 不选固定案例，根据我的想象进行自由原创。'));
  // 超长字段按原上限截断，行为保持不变。
  const long = buildPrompt({ nickname: '星'.repeat(30), idea: '梦'.repeat(1000), world: '界'.repeat(60) });
  assert.ok(long.includes(`- 昵称：${'星'.repeat(24)}`));
  assert.ok(long.includes(`- 世界名称：${'界'.repeat(45)}`));
  assert.ok(long.includes(`- 我想象的世界：\n${'梦'.repeat(900)}`));
});

test('隔离封装：常量与原页逐字一致，isolateTemplateHtml 注入/剥离位置正确', () => {
  assert.equal(CSP_META, isolationOrigin.CSP_META);
  assert.equal(STORAGE_SHIM_SOURCE, isolationOrigin.STORAGE_SHIM_SOURCE);
  for (const directive of [
    "default-src 'none'",
    "script-src 'unsafe-inline' 'unsafe-eval' blob:",
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'connect-src \'none\'',
    "base-uri 'none'",
    "form-action 'none'",
  ]) {
    assert.ok(CSP_META.includes(directive), `CSP 缺指令 ${directive}`);
  }
  assert.ok(STORAGE_SHIM_SOURCE.startsWith('<script>'));
  assert.ok(STORAGE_SHIM_SOURCE.endsWith('</script>'));
  assert.ok(STORAGE_SHIM_SOURCE.includes('localStorage'));
  assert.ok(STORAGE_SHIM_SOURCE.includes('sessionStorage'));

  const sample =
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<link rel="stylesheet" href="https://fonts.example.com/a.css">' +
    '<link rel="icon" href="data:image/png;base64,AA">' +
    '<link rel="stylesheet" href="local.css"></head><body><h1 data-play="hand">你好</h1></body></html>';
  const isolated = isolateTemplateHtml(sample);
  const tag = CSP_META + STORAGE_SHIM_SOURCE;

  assert.ok(isolated.includes(tag));
  assert.equal(isolated.split(tag).length - 1, 1);
  assert.ok(isolated.startsWith(`<!doctype html><html><head>${tag}<meta charset="utf-8">`));
  assert.equal(isolated.includes('fonts.example.com'), false);
  assert.ok(isolated.includes('href="data:image/png;base64,AA"'));
  assert.ok(isolated.includes('href="local.css"'));
  assert.ok(isolated.includes('<body><h1 data-play="hand">你好</h1></body></html>'));
  assert.equal(
    isolated.replace(tag, ''),
    sample.replace(/<link\b[^>]*(?:href\s*=\s*["']https?:\/\/)[^>]*>/gi, ''),
  );

  const headWithAttrs = '<html><head lang="zh" data-x="1"><meta charset="utf-8"></head><body>x</body></html>';
  const isolatedAttrs = isolateTemplateHtml(headWithAttrs);
  assert.ok(isolatedAttrs.includes(`<head lang="zh" data-x="1">${CSP_META}${STORAGE_SHIM_SOURCE}<meta`));

  const doctypeOnly = '<!DOCTYPE html><html><body>无 head</body></html>';
  assert.equal(
    isolateTemplateHtml(doctypeOnly),
    `<!DOCTYPE html><head>${CSP_META}${STORAGE_SHIM_SOURCE}</head><html><body>无 head</body></html>`,
  );

  const noDoctypeNoHead = '<div>纯片段</div>';
  assert.equal(isolateTemplateHtml(noDoctypeNoHead), noDoctypeNoHead);

  assert.equal(isolateTemplateHtml(''), '');
  assert.equal(isolateTemplateHtml(null), '');
  assert.equal(isolateTemplateHtml(undefined), '');
  assert.equal(isolateTemplateHtml(123), '');
});

test('隔离封装：纯函数版 checkWebGL2Support 覆盖成功、失败与异常兜底', () => {
  // 无 DOM 的 Node 环境默认返回 false；显式禁用返回 false。
  assert.equal(checkWebGL2Support(), false);
  assert.equal(checkWebGL2Support(null), false);
  assert.equal(checkWebGL2Support('bad'), false);
  assert.equal(checkWebGL2Support(42), false);
  assert.equal(checkWebGL2Support({}), false);

  const calls = [];
  let lost = 0;
  const okProbe = () => ({
    getContext(type) {
      calls.push(type);
      return {
        getExtension(name) {
          calls.push(`ext:${name}`);
          return name === 'WEBGL_lose_context' ? { loseContext: () => { lost += 1; } } : null;
        },
      };
    },
  });
  assert.equal(checkWebGL2Support(okProbe), true);
  assert.deepEqual(calls, ['webgl2', 'ext:WEBGL_lose_context']);
  assert.equal(lost, 1);
  assert.equal(checkWebGL2Support(okProbe), true);

  assert.equal(
    checkWebGL2Support({ createCanvas: okProbe }),
    true,
    '支持 { createCanvas } 注入形式',
  );
  assert.equal(checkWebGL2Support({ createCanvas: () => ({ getContext: () => ({}) }) }), true);
  assert.equal(
    checkWebGL2Support(() => undefined),
    false,
    'createCanvas 返回空值应判为不支持',
  );
  assert.equal(checkWebGL2Support({ createCanvas: () => null }), false);
  assert.equal(checkWebGL2Support(() => ({ getContext: () => null })), false);
  assert.equal(checkWebGL2Support(() => ({ getContext: () => 0 })), false);
  assert.equal(checkWebGL2Support(() => ({ getContext: undefined })), false);
  assert.equal(checkWebGL2Support(() => ({})), false);
  assert.equal(checkWebGL2Support(() => true), false);
  assert.equal(
    checkWebGL2Support(() => {
      throw new Error('canvas creation failed');
    }),
    false,
  );
  assert.equal(
    checkWebGL2Support(() => ({
      getContext() {
        throw new Error('webgl blocked');
      },
    })),
    false,
  );
  // 无 loseContext 扩展也不应报错。
  assert.equal(checkWebGL2Support(() => ({ getContext: () => ({}) })), true);
  assert.equal(
    checkWebGL2Support(() => ({
      getContext: () => ({
        getExtension: () => null,
      }),
    })),
    true,
  );
  assert.equal(
    checkWebGL2Support(() => ({
      getContext: () => ({
        getExtension() {
          throw new Error('extension blocked');
        },
      }),
    })),
    false,
  );
});

test('隔离封装：全部 16 份 public/templates/*/template.html 均正确注入隔离壳', () => {
  assert.equal(INSPIRATION_TEMPLATES.length, 16);
  const catalogIds = INSPIRATION_TEMPLATES.map((template) => template.id).sort();
  assert.deepEqual(
    catalogIds,
    catalogRaw.templates.map((template) => template.id).sort(),
  );

  const tag = CSP_META + STORAGE_SHIM_SOURCE;
  const linkPattern = /<link\b[^>]*(?:href\s*=\s*["']https?:\/\/)[^>]*>/gi;
  const seen = new Set();

  for (const template of INSPIRATION_TEMPLATES) {
    const file = join(pkgRoot, 'public', template.dir, 'template.html');
    const raw = readFileSync(file, 'utf8');
    assert.ok(raw.length > 0, `${template.id} 模板不应为空`);
    assert.ok(/<head\b[^>]*>/i.test(raw), `${template.id} 模板应含 <head>`);

    const isolated = isolateTemplateHtml(raw);
    assert.ok(isolated.length > raw.length, `${template.id} 应完成注入`);
    assert.equal(isolated.split(tag).length - 1, 1, `${template.id} 隔离壳应恰好注入一次`);
    assert.equal(isolated.split(STORAGE_SHIM_SOURCE).length - 1, 1);
    assert.equal(isolated.includes('fonts.googleapis.com'), false, `${template.id} 外链样式应被剥离`);
    assert.equal(linkPattern.test(isolated), false, `${template.id} 不应残留外链 <link>`);
    assert.ok(
      /<head\b[^>]*>/.test(isolated) &&
        new RegExp(`<head\\b[^>]*>${escapeRegExp(tag)}`).test(isolated),
      `${template.id} 隔离壳应紧随首个 <head> 开标签`,
    );
    // 移除注入壳后，应与"仅剥离外链 link"的原文完全一致：正文与内联脚本零改动。
    assert.equal(
      isolated.replace(tag, ''),
      raw.replace(linkPattern, ''),
      `${template.id} 除隔离壳与外链剥离外不得改动正文`,
    );
    assert.ok(raw.includes('</head>'));
    seen.add(template.id);
  }
  assert.equal(seen.size, 16);
  // dino / farm 自带不同文案的 CSP meta；隔离壳仍应追加原页 CSP，逐字保留既有行为。
  for (const id of ['dino', 'farm']) {
    const raw = readFileSync(join(pkgRoot, 'public/templates', id, 'template.html'), 'utf8');
    const isolated = isolateTemplateHtml(raw);
    const metas = isolated.match(/<meta http-equiv="Content-Security-Policy"/g) || [];
    assert.ok(metas.length >= 2, `${id} 应保留自身 CSP 并追加原页 CSP`);
    assert.equal(isolated.split(CSP_META).length - 1, 1);
  }
});

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('灵感目录：4 大主题分组每组精确 4 张卡共 16 模板，与 JSON 真源一致', () => {
  assert.deepEqual([...INSPIRATION_ARCH_IDS], ['A01', 'A02', 'A03', 'A04']);
  assert.equal(INSPIRATION_ARCHS.length, 4);
  assert.equal(INSPIRATION_ARCH_GROUPS.length, 4);
  assert.equal(INSPIRATION_TEMPLATES.length, 16);
  assert.equal(INSPIRATION_REFERENCES.length, 16);

  const rawArchById = new Map(catalogRaw.architectures.map((arch) => [arch.id, arch]));
  const rawTemplateById = new Map(catalogRaw.templates.map((template) => [template.id, template]));

  for (const [index, group] of INSPIRATION_ARCH_GROUPS.entries()) {
    const expectedId = INSPIRATION_ARCH_IDS[index];
    assert.equal(group.id, expectedId);
    assert.equal(group.templates.length, 4, `${expectedId} 分组应精确 4 张卡`);
    const rawArch = rawArchById.get(expectedId);
    assert.ok(rawArch);
    assert.equal(group.title, rawArch.title);
    assert.equal(group.sub, rawArch.sub);
    assert.equal(group.description, rawArch.description);
    assert.equal(group.tint, rawArch.tint);
    assert.equal(group.color, rawArch.color);
    for (const template of group.templates) {
      assert.equal(template.arch, expectedId);
      assert.ok(template.no.startsWith(`${expectedId}-`));
      const rawTemplate = rawTemplateById.get(template.id);
      assert.ok(rawTemplate, `${template.id} 应存在于 catalog.json`);
      assert.equal(template.name, rawTemplate.name);
      assert.equal(template.desc, rawTemplate.desc);
      assert.equal(template.archTitle, rawTemplate.archTitle);
      assert.equal(template.no, rawTemplate.no);
      assert.ok(Array.isArray(template.tags) && template.tags.length > 0);
      assert.ok(template.style.length > 0);
      assert.ok(template.help.length > 0);
      assert.ok(template.template.startsWith('templates/'));
      assert.ok(template.cover.startsWith('templates/'));
      assert.equal(typeof template.runtime.requiresWebGL2, 'boolean');
    }
  }

  const ids = INSPIRATION_TEMPLATES.map((template) => template.id);
  assert.equal(new Set(ids).size, 16);
  assert.deepEqual([...ids].sort(), [...rawTemplateById.keys()].sort());

  // 4 个架构按 catalog 顺序各出现 4 次。
  const counts = Object.fromEntries(INSPIRATION_ARCH_IDS.map((id) => [id, 0]));
  for (const template of INSPIRATION_TEMPLATES) counts[template.arch] += 1;
  assert.deepEqual(counts, { A01: 4, A02: 4, A03: 4, A04: 4 });

  // references.json 与 16 张模板一一对应。
  assert.equal(referencesRaw.references.length, 16);
  for (const reference of INSPIRATION_REFERENCES) {
    assert.ok(rawTemplateById.has(reference.id));
    assert.equal(reference.arch, rawTemplateById.get(reference.id).arch);
    assert.ok(reference.name.length > 0 && reference.ref.length > 0);
  }
});

test('灵感目录：分组循环切换与按架构取模板（含空值/边界/非法输入）', () => {
  for (const [index, id] of INSPIRATION_ARCH_IDS.entries()) {
    assert.equal(getArchIndex(id), index);
    assert.equal(getArchIndex(id.toLowerCase()), index);
    assert.equal(getArchIndex(` ${id} `), index);
  }
  for (const invalid of [undefined, null, '', '   ', 'A00', 'A05', 'A1', 'B01', 0, 2, {}, []]) {
    assert.equal(getArchIndex(invalid), -1, `getArchIndex(${JSON.stringify(invalid)}) 应为 -1`);
    assert.equal(getAdjacentArchId(invalid), 'A01');
  }

  assert.equal(getAdjacentArchId('A01'), 'A02');
  assert.equal(getAdjacentArchId('A02'), 'A03');
  assert.equal(getAdjacentArchId('A03'), 'A04');
  assert.equal(getAdjacentArchId('A04'), 'A01');
  assert.equal(getAdjacentArchId('A01', -1), 'A04');
  assert.equal(getAdjacentArchId('A02', -1), 'A01');
  assert.equal(getAdjacentArchId('A03', -2), 'A01');
  assert.equal(getAdjacentArchId('A02', 0), 'A02');
  assert.equal(getAdjacentArchId('A02', 4), 'A02');
  assert.equal(getAdjacentArchId('A02', -4), 'A02');
  assert.equal(getAdjacentArchId('A02', 5), 'A03');
  assert.equal(getAdjacentArchId('A02', -5), 'A01');
  assert.equal(getAdjacentArchId('A02', 1001), 'A03');
  assert.equal(getAdjacentArchId('A02', Number.NaN), 'A03');
  assert.equal(getAdjacentArchId('A02', Number.POSITIVE_INFINITY), 'A03');
  assert.equal(getAdjacentArchId('A02', 1.9), 'A03');
  assert.equal(getAdjacentArchId('a04', -1), 'A03');

  // 从任一架构连续走 4 步回到自身。
  for (const id of INSPIRATION_ARCH_IDS) {
    let current = id;
    for (let i = 0; i < 4; i += 1) current = getAdjacentArchId(current);
    assert.equal(current, id);
  }

  for (const id of INSPIRATION_ARCH_IDS) {
    const templates = getTemplatesByArch(id);
    assert.equal(templates.length, 4);
    assert.ok(templates.every((template) => template.arch === id));
    assert.deepEqual(
      templates.map((template) => template.id),
      INSPIRATION_TEMPLATES.filter((template) => template.arch === id).map((template) => template.id),
    );
    // 返回新数组：调用方修改不影响后续结果。
    templates.push(templates[0]);
    assert.equal(getTemplatesByArch(id).length, 4);
  }
  for (const invalid of [undefined, null, '', 'A05', 123, {}]) {
    assert.deepEqual(getTemplatesByArch(invalid), []);
  }
});

test('灵感目录：模板查找、旧 4 主题兼容映射与参考案例查找', () => {
  for (const template of INSPIRATION_TEMPLATES) {
    const found = getTemplateById(template.id);
    assert.equal(found?.id, template.id);
    assert.equal(found?.name, template.name);
    assert.equal(found?.arch, template.arch);
    const ref = getTemplateReference(template.id);
    assert.equal(ref?.id, template.id);
    assert.equal(ref?.arch, template.arch);
    assert.equal(ref?.name, referencesRaw.references.find((item) => item.id === template.id).name);
    assert.equal(ref?.ref, referencesRaw.references.find((item) => item.id === template.id).ref);
  }
  assert.equal(getTemplateById(' GALAXY ')?.id, 'galaxy');
  assert.equal(getTemplateById('HAND')?.id, 'hand');
  for (const invalid of [undefined, null, '', '   ', 'unknown', 'space-gallery', 123, {}]) {
    assert.equal(getTemplateById(invalid), null);
  }

  assert.deepEqual(LEGACY_INSPIRATION_ID_MAP, {
    'space-gallery': 'galaxy',
    'dream-city': 'city',
    'star-farm': 'farm',
    'fantasy-forest': 'magic',
  });
  assert.equal(DEFAULT_INSPIRATION_ID, 'hand');

  assert.equal(resolveInspirationId('space-gallery'), 'galaxy');
  assert.equal(resolveInspirationId('dream-city'), 'city');
  assert.equal(resolveInspirationId('star-farm'), 'farm');
  assert.equal(resolveInspirationId('fantasy-forest'), 'magic');
  assert.equal(resolveInspirationId(' space-gallery '), 'galaxy');
  assert.equal(resolveInspirationId('SPACE-GALLERY'), 'galaxy');

  // 当前 16 个模板 id 原样通过。
  for (const template of INSPIRATION_TEMPLATES) {
    assert.equal(resolveInspirationId(template.id), template.id);
    assert.equal(resolveInspirationId(` ${template.id.toUpperCase()} `), template.id);
  }

  // 未知/非法输入一律回退 hand。
  for (const invalid of [undefined, null, '', '   ', 'unknown', 'A01', 0, 12, {}, []]) {
    assert.equal(resolveInspirationId(invalid), 'hand');
  }

  assert.equal(getTemplateReference('space-gallery')?.id, 'galaxy');
  assert.equal(getTemplateReference('dream-city')?.id, 'city');
  assert.equal(getTemplateReference('star-farm')?.id, 'farm');
  assert.equal(getTemplateReference('fantasy-forest')?.id, 'magic');
  assert.equal(getTemplateReference('unknown')?.id, 'hand');
  assert.equal(getTemplateReference('galaxy')?.name, '银河探索基地');
});

test('灵感目录：安全资源路径拼接 resolveTemplateAssetUrl 正常与危险输入', () => {
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html', '/'),
    '/templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html', '/app/'),
    '/app/templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html', '/app'),
    '/app/templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html'),
    '/templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html', ''),
    '/templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html', null),
    '/templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html', './'),
    './templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html', 'starry'),
    'starry/templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/template.html', 'https://cdn.example.com/base/'),
    'https://cdn.example.com/base/templates/hand/template.html',
  );
  assert.equal(
    resolveTemplateAssetUrl('/templates//hand/./cover.webp'.slice(1), '/app'),
    '/app/templates/hand/cover.webp',
  );
  assert.equal(
    resolveTemplateAssetUrl('templates/hand/cover.webp', 'https://cdn.example.com'),
    'https://cdn.example.com/templates/hand/cover.webp',
  );
  assert.equal(resolveTemplateAssetUrl('模板/封面.webp', '/'), '/%E6%A8%A1%E6%9D%BF/%E5%B0%81%E9%9D%A2.webp');

  // 非法相对路径：空值/非字符串/绝对路径/协议/穿越/反斜杠/query/hash/控制字符/编码绕过。
  for (const bad of [
    undefined,
    null,
    '',
    '   ',
    123,
    {},
    '../secret',
    'templates/../../etc/passwd',
    'templates/..\\secret',
    '/etc/passwd',
    '//evil.example.com/x.js',
    'https://evil.example.com/x.js',
    'http://evil.example.com/x.js',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'templates\\hand\\template.html',
    'templates/hand/cover.webp?x=1',
    'templates/hand/cover.webp#frag',
    '%2e%2e/secret',
    'templates/%2e%2e/%2e%2e/secret',
    '..%2fsecret',
    'templates/%00x',
    '.',
    './',
  ]) {
    assert.equal(
      resolveTemplateAssetUrl(bad, '/'),
      '',
      `危险或非法路径 ${JSON.stringify(bad)} 应返回空串`,
    );
  }
  assert.equal(resolveTemplateAssetUrl('templates/./', '/'), '/templates');

  // 非法基址同样拒绝。
  for (const badBase of [
    'javascript:alert(1)',
    'data:text/html,x',
    '//evil.example.com/base/',
    '\\\\evil\\share',
    'https://cdn.example.com/../x',
    '/app/../secret',
    'https://cdn.example.com/base?x=1',
    'https://cdn.example.com/base#x',
    42,
    {},
  ]) {
    assert.equal(
      resolveTemplateAssetUrl('templates/hand/template.html', badBase),
      '',
      `非法基址 ${JSON.stringify(badBase)} 应返回空串`,
    );
  }
});

test('课堂首句灵感 buildTemplateStarterPrompt：中文可读、≤220 字、输入不可变', () => {
  assert.equal(STARTER_PROMPT_MAX_LENGTH, 220);

  for (const template of INSPIRATION_TEMPLATES) {
    const prompt = buildTemplateStarterPrompt(template.id);
    assert.equal(typeof prompt, 'string');
    assert.ok(prompt.length > 0);
    assert.ok(/[\u4e00-\u9fff]/.test(prompt), '应为中文可读文本');
    assert.ok(prompt.includes(template.name), `${template.id} 首句应包含模板名称`);
    assert.ok(prompt.includes(template.archTitle), `${template.id} 首句应包含架构名称`);
    assert.ok(prompt.includes(template.style), `${template.id} 首句应包含美术风格`);
    assert.ok(charCount(prompt) <= 220, `${template.id} 首句 ${charCount(prompt)} 字应 ≤220`);
    assert.equal(prompt.includes('undefined'), false);
    assert.equal(prompt.includes('null'), false);
    assert.equal(prompt.includes('[object Object]'), false);
    assert.equal(/<[^>]*>/.test(prompt), false, '不应输出原始 HTML 标签');
    assert.equal(buildTemplateStarterPrompt(template.id), prompt, '相同输入结果确定');
    assert.equal(buildTemplateStarterPrompt({ ...template }), prompt, '传模板对象与传 id 一致');
  }

  // 旧 id 映射、未知输入回退 hand。
  assert.equal(buildTemplateStarterPrompt('space-gallery'), buildTemplateStarterPrompt('galaxy'));
  assert.equal(buildTemplateStarterPrompt('dream-city'), buildTemplateStarterPrompt('city'));
  assert.equal(buildTemplateStarterPrompt('star-farm'), buildTemplateStarterPrompt('farm'));
  assert.equal(buildTemplateStarterPrompt('fantasy-forest'), buildTemplateStarterPrompt('magic'));
  const handPrompt = buildTemplateStarterPrompt('hand');
  for (const invalid of [undefined, null, '', 'unknown', 123, {}, []]) {
    assert.equal(buildTemplateStarterPrompt(invalid), handPrompt);
  }

  // 选项：昵称与想法纳入；长想法/长昵称截断后仍 ≤220 字。
  const options = Object.freeze({
    nickname: '小星',
    idea: '我想养一只会飞的小猫一起探险',
    maxLength: 220,
  });
  const optionsSnapshot = JSON.stringify(options);
  const withOptions = buildTemplateStarterPrompt('hand', options);
  assert.ok(withOptions.includes('我是小星。'));
  assert.ok(withOptions.includes('我的想法：我想养一只会飞的小猫一起探险'));
  assert.ok(charCount(withOptions) <= 220);
  assert.equal(JSON.stringify(options), optionsSnapshot);

  const veryLong = buildTemplateStarterPrompt('hand', {
    nickname: '星'.repeat(60),
    idea: '很长的想法'.repeat(120),
  });
  assert.ok(charCount(veryLong) <= 220);
  assert.equal(veryLong.endsWith('…'), true);
  // 昵称截断为 24 字。
  assert.equal(veryLong.includes(`我是${'星'.repeat(24)}。`), true);
  assert.equal(veryLong.includes('星'.repeat(25)), false);

  // maxLength 可缩小但不能突破 220 上限。
  const limited = buildTemplateStarterPrompt('hand', { maxLength: 20 });
  assert.equal(charCount(limited), 20);
  assert.equal(limited.endsWith('…'), true);
  const clamped = buildTemplateStarterPrompt('hand', {
    nickname: '小星',
    idea: '想法'.repeat(200),
    maxLength: 9999,
  });
  assert.ok(charCount(clamped) <= 220);
  const ignoredNonFinite = buildTemplateStarterPrompt('hand', { maxLength: Number.NaN });
  assert.ok(charCount(ignoredNonFinite) <= 220);
  assert.equal(buildTemplateStarterPrompt('hand', { maxLength: 0 }).length, 1);
  assert.equal(buildTemplateStarterPrompt('hand', { maxLength: -5 }).length, 1);
});

test('buildFullSkillPrompt：沿用完整 Skill 提示词并注入模板参考/架构/风格默认值', () => {
  const galaxyRef = referencesRaw.references.find((item) => item.id === 'galaxy');
  const prompt = buildFullSkillPrompt('galaxy', {
    nickname: '小星',
    grade: '小学四年级',
    idea: '想开着飞船去月球找朋友',
    plays: ['驾驶飞船', '星球探索'],
    extra: '加一个星空电台',
  });
  assert.ok(prompt.startsWith('# 小星的个人 AI 空间'));
  assert.ok(prompt.includes('请使用已安装的「星启-第一课个人AI空间Skill-V1.0」'));
  assert.ok(prompt.includes('- 昵称：小星'));
  assert.ok(prompt.includes('- 年级：小学四年级'));
  assert.equal(
    prompt.includes(
      `- 参考案例：${galaxyRef.name}（${galaxyRef.arch}）。参考它的体验方向：${galaxyRef.ref}。`,
    ),
    true,
  );
  assert.ok(prompt.includes('- 创作架构偏好：A03 载具地图探索。'));
  assert.ok(prompt.includes('- 美术偏好：梦幻科幻'));
  assert.ok(prompt.includes('- 我想象的世界：\n想开着飞船去月球找朋友'));
  assert.ok(prompt.includes('- 我想体验的玩法：驾驶飞船、星球探索'));
  assert.ok(prompt.includes('- 其他创意与修改：\n加一个星空电台'));
  assert.ok(prompt.includes('## 三、创作和交付要求'));
  assert.equal(/^0$/m.test(prompt), false);

  // 全部 16 个模板都能生成完整提示词，且包含各自参考案例与架构标题。
  for (const template of INSPIRATION_TEMPLATES) {
    const reference = referencesRaw.references.find((item) => item.id === template.id);
    const full = buildFullSkillPrompt(template.id, { nickname: '小星', plays: [] });
    assert.ok(full.includes(`- 参考案例：${reference.name}（${reference.arch}）`));
    assert.ok(full.includes(`- 创作架构偏好：${template.arch} ${template.archTitle}。`));
    assert.ok(full.includes(`- 美术偏好：${template.style}`));
    assert.equal(/^0$/m.test(full), false, `${template.id} 无玩法时不得输出 0 行`);
  }

  // 用户显式填写覆盖默认值。
  const overridden = buildFullSkillPrompt('hand', {
    nickname: '糖糖',
    style: '水彩',
    architecture: 'A02',
  });
  assert.ok(overridden.includes('- 美术偏好：水彩'));
  assert.equal(overridden.includes('- 美术偏好：手绘手账'), false);
  assert.ok(overridden.includes('- 创作架构偏好：A02 3D 沉浸式空间。'));
  assert.ok(overridden.includes('- 参考案例：手绘奇妙世界（A01）'));

  // 旧 id 映射、未知回退 hand、对象入参。
  assert.equal(
    buildFullSkillPrompt('space-gallery', { nickname: '小星' }),
    buildFullSkillPrompt('galaxy', { nickname: '小星' }),
  );
  assert.equal(
    buildFullSkillPrompt('unknown', { nickname: '小星' }),
    buildFullSkillPrompt('hand', { nickname: '小星' }),
  );
  assert.equal(
    buildFullSkillPrompt(INSPIRATION_TEMPLATES.find((item) => item.id === 'farm'), { nickname: '小星' }),
    buildFullSkillPrompt('farm', { nickname: '小星' }),
  );

  // 非法输入沿用原页校验错误。
  assert.throws(
    () => buildFullSkillPrompt('hand', {}),
    (error) =>
      error instanceof PromptInputError &&
      error.field === 'nickname' &&
      error.code === 'NICKNAME_REQUIRED',
  );
  assert.throws(
    () => buildFullSkillPrompt('hand'),
    (error) => error instanceof PromptInputError && error.code === 'NICKNAME_REQUIRED',
  );
  assert.throws(
    () => buildFullSkillPrompt('hand', { nickname: '小星', architecture: 'A99' }),
    (error) => error instanceof PromptInputError && error.code === 'INVALID_ARCHITECTURE',
  );

  // 输入不可变（深冻结对象 + 快照比对）。
  const frozenInput = Object.freeze({
    nickname: '小星',
    grade: '小学三年级',
    hobbies: Object.freeze(['画画', '拼图']),
    hobbiesExtra: '看星星',
    dream: '当宇航员',
    pet: '小猫',
    world: '月球基地',
    idea: '和猫咪一起建基地',
    style: '水彩',
    colors: Object.freeze(['蓝色']),
    colorsExtra: '金色',
    plays: Object.freeze(['种植', '探索']),
    extra: '加音乐',
  });
  const inputSnapshot = JSON.stringify(frozenInput);
  const before = buildFullSkillPrompt('farm', frozenInput);
  assert.equal(JSON.stringify(frozenInput), inputSnapshot);
  assert.ok(before.includes('- 兴趣：画画、拼图、看星星'));
  assert.ok(before.includes('- 喜欢的颜色：蓝色、金色'));
  assert.ok(before.includes('- 我想体验的玩法：种植、探索'));

  // 空玩法数组同样没有 0 行且不修改输入。
  const noPlaysInput = Object.freeze({ nickname: '小星', plays: Object.freeze([]) });
  const noPlaysSnapshot = JSON.stringify(noPlaysInput);
  const noPlays = buildFullSkillPrompt('hand', noPlaysInput);
  assert.equal(/^0$/m.test(noPlays), false);
  assert.equal(JSON.stringify(noPlaysInput), noPlaysSnapshot);
});
