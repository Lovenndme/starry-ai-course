/**
 * DeepSeek 本地测试服务专用的纯函数工具（ESM，零外部依赖、零 DOM 依赖）。
 *
 * 职责：
 *  - 把原版「星启个人 AI 空间 Skill」提示词改写成直接输出单文件 HTML 的提示词；
 *  - 组装 OpenAI 兼容 chat/completions 的初稿 / 微调 messages；
 *  - 从模型原始回答中提取完整、自包含的单文件 HTML；
 *  - 轻量解析未跟踪的 .env.local。
 *
 * 本文件不读取环境变量、不发网络请求、不读写磁盘，便于单测。
 */

/** 直接输出单文件 HTML 的指令，用于替换原版提示词里的 Skill 调用首段。 */
export const DIRECT_API_INSTRUCTION =
  '请直接按照以下全部学生创意与交付要求，原创输出一个可离线运行的单文件 HTML 网页（所有 CSS、JavaScript 与画面资源全部内联在同一个文件里）。';

const THINK_BLOCK_RE = /<think\b[^>]*>[\s\S]*?<\/think\s*>/gi;
const THINK_TAG_RE = /<\/?think\b[^>]*>/gi;
const HTML_START_RE = /<!doctype\s+html\b|<html\b/i;
const HTML_END_RE = /<\/html\s*>/i;

const GENERATE_SYSTEM_PROMPT = [
  '你是一位擅长为小学生制作创意互动网页的资深前端设计师与工程师。',
  '你的任务是把学生的创意直接做成一个可以离线打开的单文件 HTML 互动网页。',
  '请按以下目标完成作品：',
  '1. 输出一个完整、自包含的单文件 HTML：所有 CSS、JavaScript 与画面素材均内联在同一个 HTML 文件内，独立于外部 CDN 与外链即可离线运行。',
  '2. 页面适合小学生：文字清晰易读、配色协调、视觉精致有趣，电脑和手机都能良好显示。',
  '3. 至少包含 2 个真正可点击操作的互动（点击后画面或状态会真实变化），并包含一个个人作品展示区。',
  '4. 保护学生隐私：仅使用昵称和给出的创意内容来塑造角色与世界。',
  '5. 只输出一个 ```html 代码块，代码块内从 <!doctype html> 开始到 </html> 结束。',
  '6. 贴合学生选定的主题、画风与配色，优先用直观有趣的互动场景或视觉画面来呈现，代码结构保持简洁紧凑，以便快速完整生成。',
].join('\n');

const REFINE_SYSTEM_PROMPT = [
  GENERATE_SYSTEM_PROMPT,
  '7. 微调时完整保留原作品的核心结构、整体视觉风格和已有互动，聚焦按学生的一句中文修改要求做局部升级。',
].join('\n');

const REFINE_PATCH_SYSTEM_PROMPT = [
  '你是精准前端微调专家。请根据学生的一句中文修改要求，对已有单文件 HTML 输出最小精确局部替换块：',
  '<<<SEARCH',
  '（原 HTML 中连续、唯一存在的原文片段）',
  '===',
  '（修改后的新代码片段）',
  '>>>',
  '请按以下方式处理：',
  '1. SEARCH 内容与原 HTML 完全逐字匹配（包含换行和缩进），且在原文件中具有唯一性。',
  '2. 仅更新与学生要求相关的代码片段，完整保留其余页面结构、风格与内联自包含特性（独立于外部 CDN 与外链），仅使用学生昵称与创意内容。',
].join('\n');

/**
 * 把原版提示词首段的「请使用已安装的星启 Skill...若 Skill 不可用请如实说明」
 * 改写为直接按学生创意与交付要求输出单文件离线 HTML 的指令；
 * 「一、我的信息」「二、我的世界与灵感」「三、创作和交付要求」全部正文逐字保留。
 *
 * @param {string} originPrompt 原版 buildPrompt(...) 生成的提示词
 * @returns {string}
 */
export function adaptPromptForDirectApi(originPrompt) {
  const text =
    typeof originPrompt === 'string'
      ? originPrompt
      : originPrompt === null || originPrompt === undefined
        ? ''
        : String(originPrompt);
  if (text.trim() === '') return '';

  const lines = text.split('\n');
  let replaced = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!replaced && /请使用已安装/.test(line)) {
      lines[i] = line.replace(/请使用已安装[\s\S]*$/, DIRECT_API_INSTRUCTION);
      replaced = true;
      continue;
    }
    if (!replaced && /若\s*skill\s*不可用/i.test(line)) {
      lines[i] = line.replace(/若\s*skill\s*不可用[\s\S]*$/i, DIRECT_API_INSTRUCTION);
      replaced = true;
    }
  }
  if (replaced) return lines.join('\n');

  // 容错：提示词句子顺序或措辞略有变化时，仍移除触发 Skill 拒答的整句。
  return text
    .replace(/请使用已安装[^\n]*/gi, DIRECT_API_INSTRUCTION)
    .replace(/若\s*skill\s*不可用[^\n]*/gi, DIRECT_API_INSTRUCTION);
}

function assertTraceWithPrompt(trace) {
  if (!trace || typeof trace !== 'object' || Array.isArray(trace)) {
    throw new TypeError('需要有效的 PromptTraceRecord 轨迹对象。');
  }
  if (typeof trace.prompt !== 'string' || trace.prompt.trim() === '') {
    throw new TypeError('PromptTraceRecord.prompt 不能为空。');
  }
}

/**
 * 组装生成第 1 版初稿的 chat/completions messages（system + user）。
 *
 * @param {{ prompt: string }} trace 提示词轨迹
 * @returns {Array<{ role: 'system' | 'user', content: string }>}
 */
export function buildGenerateMessages(trace) {
  assertTraceWithPrompt(trace);
  const adaptedPrompt = adaptPromptForDirectApi(trace.prompt);
  const userContent = [
    adaptedPrompt,
    '',
    '【本次网页交付要求】',
    '1. 只输出一个完整、自包含的单文件 HTML（含内联 CSS 与 JavaScript，独立于外部 CDN 与外链即可离线运行）；页面适合小学生、视觉精致有趣，至少包含 2 个真实可点击互动和一个个人作品展示区。',
    '2. 只输出一个 ```html 代码块，代码块内从 <!doctype html> 开始到 </html> 结束。',
    '3. 保护学生隐私，只使用提示词中给出的昵称与创意来展示作品。',
    '4. 完整落实上面「一、我的信息」「二、我的世界与灵感」「三、创作和交付要求」中的全部学生创意。',
  ].join('\n');

  return [
    { role: 'system', content: GENERATE_SYSTEM_PROMPT },
    { role: 'user', content: userContent },
  ];
}

/**
 * 组装按学生一句中文指令做增量微调的 chat/completions messages。
 *
 * @param {{ prompt: string }} trace 提示词轨迹
 * @param {string} previousHtml 上一版完整单文件 HTML
 * @param {string} instruction 学生本轮修改要求
 * @returns {Array<{ role: 'system' | 'user', content: string }>}
 */
export function buildRefineMessages(trace, previousHtml, instruction) {
  assertTraceWithPrompt(trace);
  if (typeof previousHtml !== 'string' || previousHtml.trim() === '') {
    throw new TypeError('previousHtml 不能为空。');
  }
  if (typeof instruction !== 'string' || instruction.trim() === '') {
    throw new TypeError('instruction 修改要求不能为空。');
  }
  const trimmedInstruction = instruction.trim();
  const adaptedPrompt = adaptPromptForDirectApi(trace.prompt);
  const userContent = [
    adaptedPrompt,
    '',
    '【上一版完整 HTML】',
    '```html',
    previousHtml,
    '```',
    '',
    '【学生本次修改要求】',
    trimmedInstruction,
    '',
    '【本次增量修改要求】',
    '1. 在保留原作品核心结构、整体视觉风格和已有互动的前提下，按学生的一句中文要求做局部升级，完整留住原有创意和内容。',
    '2. 仍然只输出一个完整、自包含的单文件 HTML（含内联 CSS 与 JavaScript，独立于外部 CDN 与外链），适合小学生，保留至少 2 个真实可点击互动和个人作品展示区。',
    '3. 只输出一个 ```html 代码块，从 <!doctype html> 开始到 </html> 结束。',
    '4. 保护学生隐私，只展示昵称与创意。',
  ].join('\n');

  return [
    { role: 'system', content: REFINE_SYSTEM_PROMPT },
    { role: 'user', content: userContent },
  ];
}

/**
 * 组装局部 SEARCH/REPLACE 补丁微调的 messages，显著降低输出 token 与延迟。
 *
 * @param {{ prompt: string }} trace
 * @param {string} previousHtml
 * @param {string} instruction
 * @returns {Array<{ role: 'system' | 'user', content: string }>}
 */
export function buildRefinePatchMessages(trace, previousHtml, instruction) {
  assertTraceWithPrompt(trace);
  if (typeof previousHtml !== 'string' || previousHtml.trim() === '') {
    throw new TypeError('previousHtml 不能为空。');
  }
  if (typeof instruction !== 'string' || instruction.trim() === '') {
    throw new TypeError('instruction 修改要求不能为空。');
  }
  const trimmedInstruction = instruction.trim();
  const userContent = [
    '【当前单文件 HTML】',
    '```html',
    previousHtml,
    '```',
    '',
    '【学生本次修改要求】',
    trimmedInstruction,
    '',
    '请仅用 <<<SEARCH ... === ... >>> 块输出最小精确替换内容来完成本次局部修改。',
  ].join('\n');

  return [
    { role: 'system', content: REFINE_PATCH_SYSTEM_PROMPT },
    { role: 'user', content: userContent },
  ];
}

/**
 * 解析并应用 SEARCH/REPLACE 局部补丁；若模型直接返回完整 HTML 则自动识别采纳。
 * 任一 SEARCH 块未匹配或结果不完整时返回 ok: false，供服务端触发全量回退。
 *
 * @param {string} rawContent
 * @param {string} previousHtml
 * @returns {{ ok: boolean, mode: 'patch' | 'full' | 'none', appliedBlocks: number, html: string | null, error: string | null }}
 */
export function applyRefinePatchOrExtractHtml(rawContent, previousHtml) {
  const baseHtml = typeof previousHtml === 'string' ? previousHtml : '';
  const rawText =
    typeof rawContent === 'string'
      ? rawContent.replace(/^\uFEFF/, '')
      : rawContent === null || rawContent === undefined
        ? ''
        : String(rawContent);
  if (rawText.trim() === '') {
    return { ok: false, mode: 'none', appliedBlocks: 0, html: null, error: '模型没有返回修改补丁。' };
  }

  const cleaned = stripThinkContent(rawText);
  const blockRe = /<<<SEARCH\r?\n([\s\S]*?)\r?\n===\r?\n([\s\S]*?)\r?\n>>>/g;
  const blocks = [...cleaned.matchAll(blockRe)];
  if (blocks.length > 0) {
    let nextHtml = baseHtml;
    let applied = 0;
    for (const [, search, replace] of blocks) {
      if (!search || !nextHtml.includes(search)) {
        return {
          ok: false,
          mode: 'none',
          appliedBlocks: applied,
          html: null,
          error: '局部修改补丁未精确匹配原文。',
        };
      }
      nextHtml = nextHtml.replace(search, () => replace);
      applied += 1;
    }
    if (!HTML_START_RE.test(nextHtml) || !HTML_END_RE.test(nextHtml)) {
      return {
        ok: false,
        mode: 'none',
        appliedBlocks: applied,
        html: null,
        error: '补丁应用后网页结构不完整。',
      };
    }
    return { ok: true, mode: 'patch', appliedBlocks: applied, html: nextHtml, error: null };
  }

  const full = extractSingleFileHtml(cleaned);
  if (full.ok && full.html) {
    return { ok: true, mode: 'full', appliedBlocks: 0, html: full.html, error: null };
  }
  return {
    ok: false,
    mode: 'none',
    appliedBlocks: 0,
    html: null,
    error: full.error || '未能解析有效的局部补丁或完整网页。',
  };
}

function stripThinkContent(raw) {
  let text = raw.replace(THINK_BLOCK_RE, '');
  const unclosedIndex = text.search(/<think\b/i);
  if (unclosedIndex !== -1) {
    text = text.slice(0, unclosedIndex);
  }
  return text.replace(THINK_TAG_RE, '');
}

function collectFences(text) {
  const blocks = [];
  const fenceRe = /```([\s\S]*?)```/g;
  let match;
  while ((match = fenceRe.exec(text)) !== null) {
    let content = match[1];
    let lang = '';
    const firstLine = content.match(/^[ \t]*([A-Za-z0-9_+-]*)[ \t]*\r?\n/);
    if (firstLine) {
      const label = firstLine[1].toLowerCase();
      if (label === '' || /^[a-z0-9_+-]{1,24}$/.test(label)) {
        lang = label;
        content = content.slice(firstLine[0].length);
      }
    } else {
      const inlineHtml = content.match(/^[ \t]*(html|htm)(?=[<\s])/i);
      if (inlineHtml) {
        lang = inlineHtml[1].toLowerCase();
        content = content.slice(inlineHtml[0].length);
      } else {
        const inlineLang = content.match(/^[ \t]*([A-Za-z0-9_+-]{1,24})[ \t]+/);
        if (inlineLang) {
          lang = inlineLang[1].toLowerCase();
          content = content.slice(inlineLang[0].length);
        }
      }
    }
    blocks.push({ lang, content });
  }
  return blocks;
}

function inspectHtmlCandidate(source) {
  const text = String(source ?? '');
  const startMatch = HTML_START_RE.exec(text);
  if (!startMatch) return { ok: false, kind: 'none' };
  const rest = text.slice(startMatch.index);
  const endMatch = HTML_END_RE.exec(rest);
  if (!endMatch) return { ok: false, kind: 'truncated' };
  const html = rest.slice(0, endMatch.index + endMatch[0].length).trim();
  if (!html || !HTML_START_RE.test(html) || !HTML_END_RE.test(html)) {
    return { ok: false, kind: 'none' };
  }
  return { ok: true, html };
}

function extractionFailure(error) {
  return { ok: false, html: null, error };
}

/**
 * 从模型原始回答中提取完整单文件 HTML。
 *
 * 处理顺序：
 *  1. 剥离  thinking... 思考块；
 *  2. 优先取 ```html ... ```（其次取通用 ```...``` 且内容含 HTML 的代码块）；
 *  3. 回退匹配裸的 <!doctype html>...</html> 或 <html...>...</html>；
 *  4. 无 HTML、只有解释文字或缺少闭合 </html> 的残缺内容一律报错，绝不返回残缺 HTML。
 *
 * @param {string} rawContent 模型返回的 content 文本
 * @returns {{ ok: boolean, html: string | null, error: string | null }}
 */
export function extractSingleFileHtml(rawContent) {
  const rawText =
    typeof rawContent === 'string'
      ? rawContent.replace(/^\uFEFF/, '')
      : rawContent === null || rawContent === undefined
        ? ''
        : String(rawContent);
  if (rawText.trim() === '') {
    return extractionFailure('模型没有返回内容，请稍后再试一次。');
  }

  const cleaned = stripThinkContent(rawText);
  if (cleaned.trim() === '') {
    return extractionFailure('模型只返回了思考过程，没有给出完整的网页，请再试一次。');
  }

  const fences = collectFences(cleaned);
  const prioritized = fences
    .map((block, index) => ({
      ...block,
      index,
      rank: /^(html|htm)$/i.test(block.lang)
        ? 0
        : HTML_START_RE.test(block.content)
          ? 1
          : 2,
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index);

  let sawTruncatedFence = false;
  for (const block of prioritized) {
    const candidate = inspectHtmlCandidate(block.content);
    if (candidate.ok) {
      return { ok: true, html: candidate.html, error: null };
    }
    if (candidate.kind === 'truncated') {
      sawTruncatedFence = true;
    }
  }
  if (sawTruncatedFence) {
    return extractionFailure('模型返回的网页不完整（缺少 </html>），请再试一次。');
  }

  const direct = inspectHtmlCandidate(cleaned);
  if (direct.ok) {
    return { ok: true, html: direct.html, error: null };
  }
  if (direct.kind === 'truncated') {
    return extractionFailure('模型返回的网页不完整（缺少 </html>），请再试一次。');
  }
  return extractionFailure('模型没有返回完整的 HTML 网页，请再试一次。');
}

/**
 * 轻量解析 .env.local：忽略空行与 # 注释，去掉键值首尾空白与值两端成对引号。
 * 不处理变量展开，不修改 process.env。
 *
 * @param {string} text .env 文件文本
 * @returns {Record<string, string>}
 */
export function parseEnvFile(text) {
  const result = {};
  const content = String(text ?? '').replace(/^\uFEFF/, '');
  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^export\s+/i.test(line)) {
      line = line.replace(/^export\s+/i, '').trim();
      if (!line) continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)) continue;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;

    let value = line.slice(eqIndex + 1).trim();
    const quote = value[0];
    if (quote === '"' || quote === "'") {
      const closeIndex = value.indexOf(quote, 1);
      if (closeIndex !== -1) {
        const after = value.slice(closeIndex + 1).trim();
        if (after === '' || after.startsWith('#')) {
          value = value.slice(1, closeIndex);
        }
      }
    } else {
      const commentIndex = value.search(/\s#/);
      if (commentIndex !== -1) {
        value = value.slice(0, commentIndex).trim();
      }
    }
    result[key] = value;
  }
  return result;
}
