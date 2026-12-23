import test from 'node:test';
import assert from 'node:assert/strict';

import {
  adaptPromptForDirectApi,
  applyRefinePatchOrExtractHtml,
  buildGenerateMessages,
  buildRefineMessages,
  buildRefinePatchMessages,
  extractSingleFileHtml,
  parseEnvFile,
} from '../scripts/deepseek-html-utils.mjs';
import { createPromptTraceRecord } from '../src/lib/inspiration/prompt-trace.mjs';

const SAMPLE_INPUT = Object.freeze({
  nickname: '小星',
  grade: '四年级',
  hobbies: ['画画', '搭积木'],
  hobbiesExtra: '折纸',
  dream: '设计会飞的环保屋',
  pet: '小橘猫阿团',
  world: '云朵糖果星球',
  idea: '走进会变色的糖果森林。\n和小动物一起收集星星。',
  architecture: 'A01',
  style: '温暖手绘风',
  colors: ['星空蓝', '柠檬黄'],
  colorsExtra: '薄荷绿',
  plays: ['点击互动', '收集星星'],
  extra: '加上会唱歌的星星灯。',
});

const SAMPLE_REFERENCE = Object.freeze({
  id: 'ref-candy-express',
  name: '糖果星球快递站',
  arch: 'A02',
  ref: '点击星球上的快递盒，观察路线变化。',
});

const SAMPLE_VALUES = [
  '小星',
  '四年级',
  '画画',
  '搭积木',
  '折纸',
  '设计会飞的环保屋',
  '小橘猫阿团',
  '云朵糖果星球',
  '走进会变色的糖果森林。',
  '和小动物一起收集星星。',
  '温暖手绘风',
  '星空蓝',
  '柠檬黄',
  '薄荷绿',
  '点击互动',
  '收集星星',
  '加上会唱歌的星星灯。',
  '糖果星球快递站',
  '点击星球上的快递盒，观察路线变化。',
];

const SAMPLE_HTML = [
  '<!doctype html>',
  '<html lang="zh-CN">',
  '<head><meta charset="utf-8"><title>云朵糖果星球</title></head>',
  '<body><div id="app">欢迎来到云朵糖果星球</div><script>window.__count = 0;</script></body>',
  '</html>',
].join('\n');

function sampleTrace() {
  return createPromptTraceRecord(SAMPLE_INPUT, {
    reference: SAMPLE_REFERENCE,
    id: 'trace-test-sample',
  });
}

test('adaptPromptForDirectApi 改写 Skill 首段并完整保留三段正文与学生字段', () => {
  const trace = sampleTrace();
  const originPrompt = trace.prompt;
  assert.ok(originPrompt.includes('请使用已安装'));
  assert.ok(originPrompt.includes('若 Skill 不可用'));
  assert.ok(originPrompt.includes('不要假装调用'));

  const adapted = adaptPromptForDirectApi(originPrompt);
  assert.equal(typeof adapted, 'string');
  assert.ok(adapted.startsWith('# 云朵糖果星球\n'));
  assert.ok(adapted.includes('直接'));
  assert.ok(adapted.includes('单文件'));
  assert.ok(adapted.includes('HTML'));
  assert.ok(adapted.includes('离线'));
  assert.ok(adapted.includes('全部学生创意与交付要求'));

  // Skill 拒答/假装调用触发句必须消失。
  assert.ok(!adapted.includes('请使用已安装'));
  assert.ok(!adapted.includes('若 Skill 不可用'));
  assert.ok(!adapted.includes('不要假装调用'));
  assert.ok(!adapted.includes('星启-第一课个人AI空间Skill-V1.0'));

  // 三段正文逐字保留，所有字段值都不丢失。
  const infoStart = originPrompt.indexOf('## 一、我的信息');
  assert.ok(infoStart > 0);
  assert.ok(adapted.endsWith(originPrompt.slice(infoStart)));
  for (const value of SAMPLE_VALUES) {
    assert.ok(adapted.includes(value), `改写后的提示词应保留字段值：${value}`);
  }
  assert.ok(adapted.includes('## 一、我的信息'));
  assert.ok(adapted.includes('## 二、我的世界与灵感'));
  assert.ok(adapted.includes('## 三、创作和交付要求'));
});

test('adaptPromptForDirectApi 容错：无触发句原样返回，仅含后半句也能改写', () => {
  const plain = '# 我的小天地\n\n## 一、我的信息\n- 昵称：小星';
  assert.equal(adaptPromptForDirectApi(plain), plain);

  const triggerOnly = '# 我的小天地\n若 Skill 不可用，请如实说明，不要假装调用。\n## 一、我的信息\n- 昵称：小星';
  const adapted = adaptPromptForDirectApi(triggerOnly);
  assert.ok(!adapted.includes('若 Skill 不可用'));
  assert.ok(!adapted.includes('不要假装调用'));
  assert.ok(adapted.includes('单文件'));
  assert.ok(adapted.includes('## 一、我的信息'));
  assert.ok(adapted.includes('- 昵称：小星'));

  assert.equal(adaptPromptForDirectApi(''), '');
  assert.equal(adaptPromptForDirectApi(null), '');
  assert.equal(adaptPromptForDirectApi(undefined), '');
});

test('extractSingleFileHtml 支持 ```html 围栏并忽略代码块外的说明文字', () => {
  const raw =
    '好的，这是为你生成的完整网页：\n\n```html\n' +
    SAMPLE_HTML +
    '\n```\n\n希望你喜欢，点击页面里的按钮试试看！';
  const result = extractSingleFileHtml(raw);
  assert.equal(result.ok, true);
  assert.equal(result.error, null);
  assert.equal(result.html, SAMPLE_HTML);
  assert.ok(result.html.startsWith('<!doctype html>'));
  assert.ok(result.html.endsWith('</html>'));
  assert.ok(!result.html.includes('```'));
  assert.ok(!result.html.includes('希望你喜欢'));
});

test('extractSingleFileHtml 剥离 think 思考块与残留闭合 think 标签', () => {
  const thinkOpen = ['<', 'think', '>'].join('');
  const thinkClose = ['</', 'think', '>'].join('');
  const raw =
    `${thinkOpen}\n先想一想：\n\`\`\`html\n<!doctype html><html><body>假页面</body></html>\n\`\`\`\n不能泄露思考过程。\n${thinkClose}\n` +
    '```html\n' +
    SAMPLE_HTML +
    '\n```';
  const result = extractSingleFileHtml(raw);
  assert.equal(result.ok, true);
  assert.equal(result.html, SAMPLE_HTML);
  assert.ok(!result.html.includes('假页面'));
  assert.ok(!result.html.includes('先想一想'));

  const strayClose = `思考片段...\n${thinkClose}\n\`\`\`html\n${SAMPLE_HTML}\n\`\`\``;
  const second = extractSingleFileHtml(strayClose);
  assert.equal(second.ok, true);
  assert.equal(second.html, SAMPLE_HTML);

  const onlyThink = `${thinkOpen}只有思考过程，没有最终网页。${thinkClose}`;
  const third = extractSingleFileHtml(onlyThink);
  assert.equal(third.ok, false);
  assert.equal(third.html, null);
  assert.ok(third.error.length > 0);
});

test('extractSingleFileHtml 支持裸 HTML、通用代码围栏与不带 doctype 的完整 html', () => {
  const bare = extractSingleFileHtml(`这是网页：\n${SAMPLE_HTML}\n完成后请自己打开看看。`);
  assert.equal(bare.ok, true);
  assert.equal(bare.html, SAMPLE_HTML);

  const genericFence = extractSingleFileHtml(`\`\`\`\n${SAMPLE_HTML}\n\`\`\``);
  assert.equal(genericFence.ok, true);
  assert.equal(genericFence.html, SAMPLE_HTML);

  const labeledFence = extractSingleFileHtml(`\`\`\`text\n${SAMPLE_HTML}\n\`\`\``);
  assert.equal(labeledFence.ok, true);
  assert.equal(labeledFence.html, SAMPLE_HTML);

  const noDoctype = '<html lang="zh-CN"><body><h1>无 doctype 的完整页面</h1></body></html>';
  const withoutDoctype = extractSingleFileHtml(`\`\`\`html\n${noDoctype}\n\`\`\``);
  assert.equal(withoutDoctype.ok, true);
  assert.equal(withoutDoctype.html, noDoctype);

  const upper = '<!DOCTYPE HTML><HTML><BODY>大写标签</BODY></HTML>';
  const upperResult = extractSingleFileHtml(`\`\`\`html\n${upper}\n\`\`\``);
  assert.equal(upperResult.ok, true);
  assert.equal(upperResult.html, upper);
});

test('extractSingleFileHtml 拒绝纯解释、空回答与无 HTML 代码块', () => {
  for (const raw of [
    '',
    '   ',
    '抱歉，我无法生成这个网页，不过可以给你一些创意建议。',
    '我可以帮你写一个网页，但我现在只能输出文字说明。',
    '```js\nconsole.log("这不是 HTML 页面");\n```',
    '```html\n抱歉，这次没有内容。\n```',
  ]) {
    const result = extractSingleFileHtml(raw);
    assert.equal(result.ok, false, `应拒绝：${raw}`);
    assert.equal(result.html, null);
    assert.equal(typeof result.error, 'string');
    assert.ok(result.error.length > 0);
    assert.match(result.error, /[\u4e00-\u9fff]/);
  }
  const nonString = extractSingleFileHtml(null);
  assert.equal(nonString.ok, false);
  assert.equal(nonString.html, null);
  assert.equal(typeof nonString.error, 'string');
});

test('extractSingleFileHtml 拒绝缺少 </html> 的残缺网页，不返回半成品', () => {
  const truncatedFence = `\`\`\`html\n<!doctype html><html><body><h1>半成品</h1><p>还没写完\n\`\`\``;
  const fenced = extractSingleFileHtml(truncatedFence);
  assert.equal(fenced.ok, false);
  assert.equal(fenced.html, null);
  assert.match(fenced.error, /不完整/);

  const bareTruncated = '<!doctype html><html><body><h1>只有一半';
  const bare = extractSingleFileHtml(bareTruncated);
  assert.equal(bare.ok, false);
  assert.equal(bare.html, null);
  assert.match(bare.error, /不完整/);

  const htmlTagTruncated = '<html><body>缺了结尾';
  const noHtmlTag = extractSingleFileHtml(`\`\`\`html\n${htmlTagTruncated}\n\`\`\``);
  assert.equal(noHtmlTag.ok, false);
  assert.equal(noHtmlTag.html, null);
});

test('buildGenerateMessages 组装 system/user 角色并包含全部学生创意与交付要求', () => {
  const trace = sampleTrace();
  const messages = buildGenerateMessages(trace);
  assert.ok(Array.isArray(messages));
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[1].role, 'user');
  assert.equal(typeof messages[0].content, 'string');
  assert.equal(typeof messages[1].content, 'string');
  assert.ok(messages[0].content.length > 0);
  assert.ok(messages[1].content.length > 0);

  const all = messages.map((message) => message.content).join('\n');
  assert.ok(all.includes('```html'));
  assert.ok(messages[0].content.includes('```html'));
  assert.ok(messages[1].content.includes('```html'));
  assert.ok(all.includes('单文件'));
  assert.ok(all.includes('内联'));
  assert.ok(all.includes('CDN'));
  assert.ok(all.includes('外链'));
  assert.ok(all.includes('可点击'));
  assert.ok(all.includes('至少包含 2 个真实可点击互动'));
  assert.ok(all.includes('作品展示区'));
  assert.ok(all.includes('不索取'));
  assert.ok(all.includes('真实姓名'));
  assert.ok(all.includes('联系方式'));
  assert.ok(!all.includes('请使用已安装'));
  assert.ok(!all.includes('若 Skill 不可用'));
  assert.ok(!all.includes('不要假装调用'));
  for (const value of SAMPLE_VALUES) {
    assert.ok(all.includes(value), `generate messages 应保留字段值：${value}`);
  }

  assert.throws(() => buildGenerateMessages(null), TypeError);
  assert.throws(() => buildGenerateMessages({}), TypeError);
  assert.throws(() => buildGenerateMessages({ prompt: '   ' }), TypeError);
});

test('buildRefineMessages 注入 previousHtml 与修改要求并要求增量优化', () => {
  const trace = sampleTrace();
  const instruction = '  把背景换成星空，再加一个点击会发光的星星按钮。  ';
  const messages = buildRefineMessages(trace, SAMPLE_HTML, instruction);
  assert.ok(Array.isArray(messages));
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[1].role, 'user');

  const all = messages.map((message) => message.content).join('\n');
  assert.ok(messages[1].content.includes(instruction.trim()));
  assert.ok(all.includes(SAMPLE_HTML));
  assert.ok(all.includes('```html'));
  assert.ok(messages[0].content.includes('```html'));
  assert.ok(all.includes('核心结构'));
  assert.ok(all.includes('整体视觉风格'));
  assert.ok(all.includes('局部升级'));
  assert.ok(all.includes('上一版完整 HTML'));
  assert.ok(all.includes('学生本次修改要求'));
  assert.ok(all.includes('保留至少 2 个真实可点击互动'));
  assert.ok(all.includes('作品展示区'));
  assert.ok(all.includes('不索取'));
  assert.ok(all.includes('真实姓名'));
  assert.ok(all.includes('CDN'));
  assert.ok(all.includes('外链'));
  assert.ok(!all.includes('请使用已安装'));
  assert.ok(!all.includes('若 Skill 不可用'));
  assert.ok(!all.includes('不要假装调用'));
  for (const value of SAMPLE_VALUES) {
    assert.ok(all.includes(value), `refine messages 应保留字段值：${value}`);
  }

  assert.throws(() => buildRefineMessages(trace, SAMPLE_HTML, '   '), TypeError);
  assert.throws(() => buildRefineMessages(trace, SAMPLE_HTML, ''), TypeError);
  assert.throws(() => buildRefineMessages(trace, '', instruction), TypeError);
  assert.throws(() => buildRefineMessages(trace, null, instruction), TypeError);
  assert.throws(() => buildRefineMessages(null, SAMPLE_HTML, instruction), TypeError);
  assert.throws(
    () => buildRefineMessages({ prompt: ' ' }, SAMPLE_HTML, instruction),
    TypeError,
  );
});

test('parseEnvFile 解析注释、空行、引号、等号与重复键', () => {
  const text = [
    '\uFEFF# 本地测试配置注释',
    '',
    '   # 缩进的注释',
    'DEEPSEEK_BASE_URL=https://api.example.test/v1/',
    '  DEEPSEEK_MODEL = deepseek-v4.1-flash-1214  ',
    'QUOTED_DOUBLE="value with spaces"',
    "QUOTED_SINGLE='another value'",
    'WITH_EQUALS=abc=def==',
    'URL_HASH=https://example.test/path#section',
    'INLINE_COMMENT=hello # 这是行内注释',
    'QUOTED_COMMENT="hello world" # 引号后的注释',
    'export EXPORTED=exported-value',
    'EMPTY_VALUE=',
    'EMPTY_QUOTES=""',
    'DUPLICATE=first',
    'DUPLICATE=second',
    'NO_EQUALS_LINE',
    '=missing-key',
    'NO_NEWLINE=tail-value',
  ].join('\r\n');

  const env = parseEnvFile(text);
  assert.equal(env.DEEPSEEK_BASE_URL, 'https://api.example.test/v1/');
  assert.equal(env.DEEPSEEK_MODEL, 'deepseek-v4.1-flash-1214');
  assert.equal(env.QUOTED_DOUBLE, 'value with spaces');
  assert.equal(env.QUOTED_SINGLE, 'another value');
  assert.equal(env.WITH_EQUALS, 'abc=def==');
  assert.equal(env.URL_HASH, 'https://example.test/path#section');
  assert.equal(env.INLINE_COMMENT, 'hello');
  assert.equal(env.QUOTED_COMMENT, 'hello world');
  assert.equal(env.EXPORTED, 'exported-value');
  assert.equal(env.EMPTY_VALUE, '');
  assert.equal(env.EMPTY_QUOTES, '');
  assert.equal(env.DUPLICATE, 'second');
  assert.equal(env.NO_NEWLINE, 'tail-value');
  assert.equal(Object.getPrototypeOf(env), Object.prototype);
  assert.ok(!Object.prototype.hasOwnProperty.call(env, 'NO_EQUALS_LINE'));
  assert.ok(!Object.prototype.hasOwnProperty.call(env, 'missing-key'));
});

test('parseEnvFile 空文本返回空对象且防止原型污染', () => {
  assert.deepEqual(parseEnvFile(''), {});
  assert.deepEqual(parseEnvFile(null), {});
  assert.deepEqual(parseEnvFile('  \n # 只有注释 \n'), {});

  const env = parseEnvFile(
    '__proto__=polluted\nconstructor=bad\nprototype=bad\nSAFE=ok\n',
  );
  assert.equal(env.SAFE, 'ok');
  assert.equal(Object.prototype.polluted, undefined);
  assert.ok(!Object.prototype.hasOwnProperty.call(env, '__proto__'));
  assert.ok(!Object.prototype.hasOwnProperty.call(env, 'constructor'));
  assert.ok(!Object.prototype.hasOwnProperty.call(env, 'prototype'));
  assert.deepEqual(Object.keys(env), ['SAFE']);
});

test('buildGenerateMessages 保持正向引导与紧凑输出要求，不含任何禁止性条款', () => {
  const trace = sampleTrace();
  const messages = buildGenerateMessages(trace);
  const sys = messages[0].content;
  const patchMsgs = buildRefinePatchMessages(trace, SAMPLE_HTML, '加一颗星星');
  const refineMsgs = buildRefineMessages(trace, SAMPLE_HTML, '加一颗星星');
  assert.ok(sys.includes('互动场景'));
  assert.ok(sys.includes('简洁紧凑'));
  for (const text of [sys, patchMsgs[0].content, patchMsgs[1].content, refineMsgs[0].content]) {
    assert.ok(!/(禁止|严禁|不允许|不要|避免|不得)/.test(text), `不应出现禁止性措辞：${text}`);
  }
});

test('buildRefinePatchMessages 与 applyRefinePatchOrExtractHtml 支持局部补丁及全量回退', () => {
  const trace = sampleTrace();
  const patchMsgs = buildRefinePatchMessages(trace, SAMPLE_HTML, '改标题为超级糖果');
  assert.equal(patchMsgs.length, 2);
  assert.ok(patchMsgs[0].content.includes('<<<SEARCH'));
  assert.ok(patchMsgs[1].content.includes('改标题为超级糖果'));

  const thinkOpen = ['<', 'think', '>'].join('');
  const thinkClose = ['</', 'think', '>'].join('');
  const patchOutput = [
    `${thinkOpen}分析一下要改哪里${thinkClose}`,
    '<<<SEARCH',
    '<title>云朵糖果星球</title>',
    '===',
    '<title>超级糖果</title>',
    '>>>',
    '<<<SEARCH',
    '<div id="app">欢迎来到云朵糖果星球</div>',
    '===',
    '<div id="app">超级糖果欢迎你</div>',
    '>>>',
  ].join('\n');
  const patched = applyRefinePatchOrExtractHtml(patchOutput, SAMPLE_HTML);
  assert.equal(patched.ok, true);
  assert.equal(patched.mode, 'patch');
  assert.equal(patched.appliedBlocks, 2);
  assert.ok(patched.html.includes('<title>超级糖果</title>'));
  assert.ok(patched.html.includes('超级糖果欢迎你'));
  assert.ok(patched.html.includes('window.__count = 0;'));

  const miss = applyRefinePatchOrExtractHtml(
    '<<<SEARCH\n不存在的代码\n===\n新代码\n>>>',
    SAMPLE_HTML,
  );
  assert.equal(miss.ok, false);
  assert.equal(miss.mode, 'none');

  const fullFallback = applyRefinePatchOrExtractHtml(`\`\`\`html\n${SAMPLE_HTML}\n\`\`\``, SAMPLE_HTML);
  assert.equal(fullFallback.ok, true);
  assert.equal(fullFallback.mode, 'full');
});
