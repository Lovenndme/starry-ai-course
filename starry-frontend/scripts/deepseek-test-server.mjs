/**
 * DeepSeek 本地测试代理服务（纯 ESM，仅使用 Node 内置 http/fs/path/crypto/fetch）。
 *
 * 启动：
 *   node starry-frontend/scripts/deepseek-test-server.mjs
 *
 * 配置来源：
 *   环境变量，或未跟踪的 starry-frontend/.env.local（不覆盖已有 process.env）：
 *   DEEPSEEK_BASE_URL / DEEPSEEK_API_KEY / DEEPSEEK_MODEL / PORT
 *
 * 接口：
 *   GET  /api/agent/health
 *   POST /api/agent/generate  { trace }
 *   POST /api/agent/refine    { trace, previousHtml, instruction, version }
 *   GET  /api/picturebook/health
 *   POST /api/picturebook/generate { input, draftId?, sourceArtifactId? }
 *   POST /api/picturebook/revise   { draft, scope }
 *   GET  /api/picturebook/image/status
 *   GET  /api/picturebook/image/progress?bookId=...
 *   POST /api/picturebook/image/generate-book { draft, retryMissingOnly? }
 *   POST /api/picturebook/image/redraw-page { draft, target, instruction? }
 *   GET  /api/animation/health
 *   POST /api/animation/film-jobs { job }
 *        （job 带 change 与 baseScript 时只改点名的一段；不带时新做整份剧本）
 *
 * 安全约定：API Key 只在服务端读取并用于 Authorization 请求头，
 * 绝不写回响应、错误消息或日志；日志只记录脱敏后的请求提示词、耗时、usage 与提取状态。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  parseEnvFile,
  buildGenerateMessages,
  buildRefineMessages,
  buildRefinePatchMessages,
  applyRefinePatchOrExtractHtml,
  extractSingleFileHtml,
} from './deepseek-html-utils.mjs';
import {
  buildPicturebookGenerateMessages,
  buildPicturebookReviseMessages,
  parsePicturebookJson,
  normalizeGeneratedFields,
  buildPicturebookDraft,
  applyScopedRevision,
  buildGenerateSummary,
  buildReviseSummary,
} from './deepseek-picturebook-utils.mjs';
import {
  buildFilmMessages,
  buildFilmReviseMessages,
  parseFilmJson,
} from './deepseek-film-utils.mjs';
import {
  normalizeFilmJob,
  normalizeFilmScript,
  mergeRevisedSegment,
} from '../src/lib/animation/film-script.mjs';
import { imageMcpEnabled } from './mcp-picturebook-client.mjs';
import {
  createPicturebookImagePipeline, disabledResult, PicturebookImageInputError,
} from './picturebook-image-pipeline.mjs';

export const ADAPTER_ID = 'deepseek-local-proxy';
export const DEFAULT_MODEL = 'deepseek-v4.1-flash-1214';
export const DEFAULT_PORT = 4180;
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_MAX_TOKENS = 14000;
export const DEFAULT_TIMEOUT_MS = 180000;

const MAX_BODY_BYTES = 10 * 1024 * 1024;
// A saved draft can carry 20 pages plus two covers in base64.
const MAX_ILLUSTRATED_BYTES = MAX_BODY_BYTES + 22 * 4 * Math.ceil(MAX_BODY_BYTES / 3);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(SCRIPT_DIR, '..');
export const DEFAULT_ENV_FILE = path.join(FRONTEND_DIR, '.env.local');
export const DEFAULT_LOG_DIR = path.join(FRONTEND_DIR, '.deepseek-test-logs');

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * 读取当前配置；每次请求时读取，便于测试注入环境变量。
 * @param {Record<string, string | undefined>} [env]
 */
export function getConfig(env = process.env) {
  const baseUrl = String(env.DEEPSEEK_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const apiKey = String(env.DEEPSEEK_API_KEY ?? '').trim();
  const model = String(env.DEEPSEEK_MODEL ?? '').trim() || DEFAULT_MODEL;
  const port = positiveInt(env.PORT, DEFAULT_PORT);
  const maxTokens = positiveInt(env.DEEPSEEK_MAX_TOKENS, DEFAULT_MAX_TOKENS);
  const timeoutMs = positiveInt(env.DEEPSEEK_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
  let baseUrlHost = '';
  if (baseUrl) {
    try {
      baseUrlHost = new URL(baseUrl).host;
    } catch {
      baseUrlHost = '';
    }
  }
  return { baseUrl, apiKey, model, port, maxTokens, timeoutMs, baseUrlHost };
}

/**
 * 自动加载 starry-frontend/.env.local，不覆盖已有的环境变量。
 * 例外：网址和 Key 是一套。电脑上只设了 Key、没设网址，多半是别的程序在用，和文件里的网址配不上，就用文件里的那一套。
 * @returns {number} 写入的新键数量
 */
export function loadEnvLocal(envFile = DEFAULT_ENV_FILE, env = process.env) {
  let content = '';
  try {
    content = fs.readFileSync(envFile, 'utf8');
  } catch {
    return 0;
  }
  const parsed = parseEnvFile(content);
  const stray = env.DEEPSEEK_API_KEY && !env.DEEPSEEK_BASE_URL && parsed.DEEPSEEK_BASE_URL && parsed.DEEPSEEK_API_KEY;
  if (stray && env.DEEPSEEK_API_KEY !== parsed.DEEPSEEK_API_KEY) {
    console.log('[deepseek-test-server] 系统环境变量里另有一个 DEEPSEEK_API_KEY，没有用它；用的是 .env.local 里的网址和 Key。');
    delete env.DEEPSEEK_API_KEY;
  }
  let loaded = 0;
  for (const [key, value] of Object.entries(parsed)) {
    if (!(key in env)) {
      env[key] = value;
      loaded += 1;
    }
  }
  return loaded;
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
}

function sendJson(res, status, payload) {
  if (res.headersSent) {
    if (!res.writableEnded) {
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }
    return;
  }
  setCorsHeaders(res);
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

function sendPreflight(res) {
  setCorsHeaders(res);
  res.statusCode = 204;
  res.setHeader('Content-Length', '0');
  res.end();
}

function redactText(value, secrets = []) {
  let text = typeof value === 'string' ? value : String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      text = text.split(secret).join('[REDACTED]');
    }
  }
  text = text.replace(/sk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]');
  text = text.replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]');
  return text;
}

function sanitizeUsage(value, depth = 0) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 4 || typeof value !== 'object' || Array.isArray(value)) return null;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'number' || typeof item === 'boolean') {
      output[key] = item;
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const nested = sanitizeUsage(item, depth + 1);
      if (nested && Object.keys(nested).length > 0) output[key] = nested;
    }
  }
  return Object.keys(output).length > 0 ? output : null;
}

function appendCallLog(options, params) {
  try {
    const config = params.config || {};
    const secrets = config.apiKey ? [config.apiKey] : [];
    const userMessage = Array.isArray(params.messages)
      ? (params.messages.find((item) => item && item.role === 'user') || {}).content ?? ''
      : '';
    const prompt =
      params.trace && typeof params.trace.prompt === 'string' ? params.trace.prompt : '';
    const extraction =
      params.extraction && typeof params.extraction === 'object' ? params.extraction : null;
    const entry = {
      ts: new Date().toISOString(),
      requestId: crypto.randomUUID(),
      mode: params.mode,
      status: params.status,
      httpStatus: params.httpStatus,
      model: config.model ?? null,
      elapsedMs: Math.max(0, Math.round(Number(params.elapsedMs) || 0)),
      prompt: redactText(prompt, secrets),
      requestPrompt: redactText(
        params.requestPrompt !== undefined ? params.requestPrompt : userMessage,
        secrets,
      ),
      instruction:
        typeof params.instruction === 'string' ? redactText(params.instruction, secrets) : null,
      extraction: {
        attempted: Boolean(extraction),
        ok: Boolean(extraction && extraction.ok),
        htmlLength:
          extraction && extraction.ok && typeof extraction.html === 'string'
            ? extraction.html.length
            : 0,
        error:
          extraction && !extraction.ok
            ? redactText(extraction.error || '', secrets)
            : null,
      },
      usage: sanitizeUsage(params.usage),
      finishReason: typeof params.finishReason === 'string' ? params.finishReason : null,
      hadReasoningContent: Boolean(params.hadReasoningContent),
      upstreamStatus: Number.isInteger(params.upstreamStatus) ? params.upstreamStatus : null,
      error: params.error ? redactText(params.error, secrets) : null,
    };
    fs.mkdirSync(options.logDir, { recursive: true });
    const date = new Date().toISOString().slice(0, 10);
    fs.appendFileSync(
      path.join(options.logDir, `${date}.jsonl`),
      `${JSON.stringify(entry)}\n`,
      'utf8',
    );
  } catch {
    // 日志写入失败不影响业务响应。
  }
}

function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(Object.assign(new Error('too_large'), { code: 'TOO_LARGE' }));
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw.trim() === '') {
        reject(Object.assign(new Error('empty_body'), { code: 'BAD_JSON' }));
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('bad_json'), { code: 'BAD_JSON' }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('bad_json'), { code: 'BAD_JSON' }));
      }
    });
    req.on('error', () => {
      reject(Object.assign(new Error('request_error'), { code: 'BAD_JSON' }));
    });
  });
}

function isValidTrace(trace) {
  return (
    Boolean(trace) &&
    typeof trace === 'object' &&
    !Array.isArray(trace) &&
    typeof trace.prompt === 'string' &&
    trace.prompt.trim() !== ''
  );
}

function resolveTraceTitle(trace) {
  const fields =
    trace && trace.fields && typeof trace.fields === 'object' && !Array.isArray(trace.fields)
      ? trace.fields
      : {};
  const world = typeof fields.world === 'string' ? fields.world.trim() : '';
  if (world) return world;
  const nickname = typeof fields.nickname === 'string' ? fields.nickname.trim() : '';
  return `${nickname || '小小创作者'}的个人 AI 空间`;
}

export const USED_UP_MESSAGE = '小蓝的用量用完啦，现在写不了新的。请告诉老师：要等用量恢复，或者换一份还有用量的，再来试一次。';

/**
 * 用量到头了没有。有的网址回 402，有的回 403、429，和「Key 不对」「太忙」是同一个数，要看它说的原因才分得清。
 * 「一分钟问得太多」（rate limit）不算，那个等一会儿就好。
 */
const USED_UP = /insufficient[ _](?:\w+[ _])?(?:quota|balance|credit)|exceeded your current quota|quota (?:is )?(?:not enough|exhausted|exceeded)|(?:daily|weekly|monthly)\w*(?:limit|quota)\w*exceeded|(?:额度|限额|余额)[^,，。]{0,4}(?:用完|用尽|耗尽|不足)/i;

function isUsedUp(status, data) {
  return status === 402 || USED_UP.test(JSON.stringify(data?.error ?? data ?? ''));
}

function describeCallFailure(result) {
  if (result.kind === 'timeout') return '小蓝这次想得有点久，请稍后再试一次。';
  if (result.kind === 'network') return '暂时连不上小蓝，请稍后再试一次。';
  if (result.kind === 'used_up') return USED_UP_MESSAGE;
  if (result.kind === 'upstream' || result.kind === 'bad_response') {
    if (result.upstreamStatus === 429) return '小蓝现在有点忙，请稍等一会儿再试一次。';
    if (result.upstreamStatus === 401 || result.upstreamStatus === 403) {
      return '小蓝的连接验证没有通过，请让老师检查一下服务配置。';
    }
  }
  return '小蓝暂时没有完成这次创作，请稍后再试一次。';
}

async function requestChatCompletion(config, messages, requestOpts = {}) {
  const thinkingMode =
    String(process.env.DEEPSEEK_THINKING || 'disabled').trim().toLowerCase() === 'enabled'
      ? 'enabled'
      : 'disabled';
  const maxTokens =
    typeof requestOpts.maxTokens === 'number' && requestOpts.maxTokens > 0
      ? requestOpts.maxTokens
      : config.maxTokens;
  const temperature =
    typeof requestOpts.temperature === 'number' ? requestOpts.temperature : 0.55;
  const bodyObj = {
    model: config.model,
    messages,
    max_tokens: maxTokens,
    temperature,
    stream: false,
  };
  if (thinkingMode === 'disabled') {
    bodyObj.thinking = { type: 'disabled' };
  }
  const payload = JSON.stringify(bodyObj);
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(config.timeoutMs)
      : undefined;
  let response = null;
  let body = '';
  // 连接半路断了（多半是闲久了的旧连接）就再试一次；等太久和被取消的不重试。
  for (let retries = 1; response === null; retries -= 1) {
    try {
      const reply = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: payload,
        signal: requestOpts.signal ? AbortSignal.any([signal, requestOpts.signal].filter(Boolean)) : signal,
      });
      body = await reply.text();
      response = reply;
    } catch (error) {
      const name = error && typeof error === 'object' ? String(error.name || '') : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        return { ok: false, kind: 'timeout', upstreamStatus: null };
      }
      if (retries === 0) return { ok: false, kind: 'network', upstreamStatus: null };
    }
  }

  let data = null;
  try {
    data = JSON.parse(body);
  } catch {
    data = null;
  }
  const upstreamStatus = Number(response.status) || 0;
  if (!response.ok) {
    return { ok: false, kind: isUsedUp(upstreamStatus, data) ? 'used_up' : 'upstream', upstreamStatus };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, kind: 'bad_response', upstreamStatus };
  }

  const choice =
    Array.isArray(data.choices) &&
    data.choices.length > 0 &&
    data.choices[0] &&
    typeof data.choices[0] === 'object'
      ? data.choices[0]
      : null;
  const message =
    choice && choice.message && typeof choice.message === 'object' ? choice.message : {};
  // 只读取最终 content，绝不读取或回传 reasoning_content 思考内容。
  const content = typeof message.content === 'string' ? message.content : '';
  const usage = sanitizeUsage(data.usage);
  const finishReason =
    choice && typeof choice.finish_reason === 'string' ? choice.finish_reason : null;
  const hadReasoningContent =
    typeof message.reasoning_content === 'string' && message.reasoning_content.length > 0;
  return { ok: true, content, usage, finishReason, hadReasoningContent, upstreamStatus };
}

function handleHealth(res) {
  const config = getConfig();
  sendJson(res, 200, {
    ok: true,
    configured: Boolean(config.apiKey),
    model: config.model,
    baseUrlHost: config.baseUrlHost,
    adapterId: ADAPTER_ID,
  });
}

function handlePicturebookHealth(res) {
  const config = getConfig();
  sendJson(res, 200, {
    ok: true,
    configured: Boolean(config.apiKey),
    model: config.model,
    baseUrlHost: config.baseUrlHost,
    adapterId: ADAPTER_ID,
  });
}

async function handleGenerate(req, res, options) {
  const startedAt = Date.now();
  const config = getConfig();
  let trace = null;
  let messages = null;
  const elapsed = () => Date.now() - startedAt;

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    const tooLarge = error && error.code === 'TOO_LARGE';
    const message = tooLarge
      ? '这次提交的内容太多了，请精简后再试一次。'
      : '提交的内容格式不正确，请再试一次。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'generate',
      status: 'error',
      httpStatus: 400,
      config,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  trace = body.trace;
  if (!isValidTrace(trace)) {
    const message = '还没有可用的提示词，请先完成灵感问答再生成作品。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'generate',
      status: 'error',
      httpStatus: 400,
      config,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  try {
    messages = buildGenerateMessages(trace);
  } catch {
    const message = '还没有可用的提示词，请先完成灵感问答再生成作品。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'generate',
      status: 'error',
      httpStatus: 400,
      config,
      trace,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  if (!config.apiKey || !config.baseUrl) {
    const message = '小蓝还没有准备好，请让老师来看一下。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'generate',
      status: 'error',
      httpStatus: 502,
      config,
      trace,
      messages,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  const result = await requestChatCompletion(config, messages);
  if (!result.ok) {
    const message = describeCallFailure(result);
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'generate',
      status: 'error',
      httpStatus: 502,
      config,
      trace,
      messages,
      elapsedMs: elapsed(),
      upstreamStatus: result.upstreamStatus,
      error: message,
    });
    return;
  }

  const extraction = extractSingleFileHtml(result.content);
  if (!extraction.ok) {
    const message = extraction.error || '小蓝没有交回完整的网页，请再试一次。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'generate',
      status: 'error',
      httpStatus: 502,
      config,
      trace,
      messages,
      extraction,
      usage: result.usage,
      finishReason: result.finishReason,
      hadReasoningContent: result.hadReasoningContent,
      upstreamStatus: result.upstreamStatus,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  const elapsedMs = elapsed();
  const title = resolveTraceTitle(trace);
  const payload = {
    ok: true,
    adapterId: ADAPTER_ID,
    version: 1,
    prompt: trace.prompt,
    instruction: null,
    title,
    html: extraction.html,
    summary: `已由 DeepSeek 为《${title}》生成第 1 版专属网页！`,
    createdAt: new Date().toISOString(),
    meta: {
      model: config.model,
      elapsedMs,
      usage: result.usage,
    },
  };
  appendCallLog(options, {
    mode: 'generate',
    status: 'ok',
    httpStatus: 200,
    config,
    trace,
    messages,
    extraction,
    usage: result.usage,
    finishReason: result.finishReason,
    hadReasoningContent: result.hadReasoningContent,
    upstreamStatus: result.upstreamStatus,
    elapsedMs,
  });
  sendJson(res, 200, payload);
}

async function handleRefine(req, res, options) {
  const startedAt = Date.now();
  const config = getConfig();
  let trace = null;
  let previousHtml = '';
  let instruction = '';
  let messages = null;
  const elapsed = () => Date.now() - startedAt;

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    const tooLarge = error && error.code === 'TOO_LARGE';
    const message = tooLarge
      ? '这次提交的内容太多了，请精简后再试一次。'
      : '提交的内容格式不正确，请再试一次。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'refine',
      status: 'error',
      httpStatus: 400,
      config,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  trace = body.trace;
  previousHtml = typeof body.previousHtml === 'string' ? body.previousHtml : '';
  instruction = typeof body.instruction === 'string' ? body.instruction.trim() : '';
  if (!isValidTrace(trace)) {
    const message = '还没有可用的提示词，请先完成灵感问答再继续创作。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'refine',
      status: 'error',
      httpStatus: 400,
      config,
      trace,
      instruction,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }
  if (previousHtml.trim() === '') {
    const message = '还没有上一版作品可以继续修改，请先生成第 1 版作品。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'refine',
      status: 'error',
      httpStatus: 400,
      config,
      trace,
      instruction,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }
  if (instruction === '') {
    const message = '请先告诉我想怎么修改这件作品。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'refine',
      status: 'error',
      httpStatus: 400,
      config,
      trace,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  let patchMessages;
  try {
    patchMessages = buildRefinePatchMessages(trace, previousHtml, instruction);
    messages = patchMessages;
  } catch {
    const message = '这次修改要求还不完整，请检查后再试一次。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'refine',
      status: 'error',
      httpStatus: 400,
      config,
      trace,
      instruction,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  if (!config.apiKey || !config.baseUrl) {
    const message = '小蓝还没有准备好，请让老师来看一下。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'refine',
      status: 'error',
      httpStatus: 502,
      config,
      trace,
      messages,
      instruction,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  let result = await requestChatCompletion(config, patchMessages, {
    maxTokens: Math.min(config.maxTokens, 4500),
    temperature: 0.25,
  });
  if (!result.ok) {
    const message = describeCallFailure(result);
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'refine',
      status: 'error',
      httpStatus: 502,
      config,
      trace,
      messages,
      instruction,
      upstreamStatus: result.upstreamStatus,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  let extraction = applyRefinePatchOrExtractHtml(result.content, previousHtml);
  let refineStrategy = extraction.ok ? extraction.mode : 'patch-failed';

  // 若局部补丁未命中，自动兜底回退一次整页增量重写，确保不中断体验
  if (!extraction.ok) {
    messages = buildRefineMessages(trace, previousHtml, instruction);
    const fallbackResult = await requestChatCompletion(config, messages, {
      maxTokens: config.maxTokens,
      temperature: 0.45,
    });
    if (!fallbackResult.ok) {
      const message = describeCallFailure(fallbackResult);
      sendJson(res, 502, { ok: false, error: message });
      appendCallLog(options, {
        mode: 'refine',
        status: 'error',
        httpStatus: 502,
        config,
        trace,
        messages,
        instruction,
        upstreamStatus: fallbackResult.upstreamStatus,
        elapsedMs: elapsed(),
        error: message,
      });
      return;
    }
    result = fallbackResult;
    extraction = extractSingleFileHtml(result.content);
    refineStrategy = extraction.ok ? 'full-fallback' : 'failed';
  }

  if (!extraction.ok) {
    const message = extraction.error || '小蓝没有交回完整的网页，请再试一次。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      mode: 'refine',
      status: 'error',
      httpStatus: 502,
      config,
      trace,
      messages,
      instruction,
      extraction,
      usage: result.usage,
      finishReason: result.finishReason,
      hadReasoningContent: result.hadReasoningContent,
      upstreamStatus: result.upstreamStatus,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  const parsedVersion = Number(body.version);
  const previousVersion =
    Number.isInteger(parsedVersion) && parsedVersion >= 1 ? parsedVersion : null;
  const refinementCount =
    Array.isArray(trace.refinements) && trace.refinements.length >= 0
      ? trace.refinements.length
      : 0;
  const nextVersion =
    previousVersion !== null ? previousVersion + 1 : refinementCount + 2;
  const elapsedMs = elapsed();
  const title = resolveTraceTitle(trace);
  const payload = {
    ok: true,
    adapterId: ADAPTER_ID,
    version: nextVersion,
    prompt: trace.prompt,
    instruction,
    title,
    html: extraction.html,
    summary: `已由 DeepSeek 按你的修改要求把《${title}》升级为第 ${nextVersion} 版专属网页！`,
    createdAt: new Date().toISOString(),
    meta: {
      model: config.model,
      elapsedMs,
      usage: result.usage,
      refineStrategy,
      appliedBlocks: extraction.appliedBlocks ?? 0,
    },
  };
  appendCallLog(options, {
    mode: 'refine',
    status: 'ok',
    httpStatus: 200,
    config,
    trace,
    messages,
    instruction,
    extraction,
    usage: result.usage,
    finishReason: result.finishReason,
    hadReasoningContent: result.hadReasoningContent,
    upstreamStatus: result.upstreamStatus,
    elapsedMs,
  });
  sendJson(res, 200, payload);
}

function sanitizeClientId(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  return /^[A-Za-z0-9_-]{1,96}$/.test(raw) ? raw : undefined;
}

function friendlyPromptError(error, fallback) {
  if (error && typeof error === 'object' && error.name === 'PromptInputError') {
    const message = typeof error.message === 'string' ? error.message.trim() : '';
    if (message) return message.slice(0, 200);
  }
  return fallback;
}

async function handlePicturebookGenerate(req, res, options) {
  const startedAt = Date.now();
  const config = getConfig();
  const elapsed = () => Date.now() - startedAt;
  const logBase = { mode: 'picturebook-generate', config };

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    const tooLarge = error && error.code === 'TOO_LARGE';
    const message = tooLarge
      ? '这次提交的内容太多了，请精简后再试一次。'
      : '提交的内容格式不正确，请再试一次。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 400,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  let built;
  try {
    built = buildPicturebookGenerateMessages(body.input);
  } catch (error) {
    const message = friendlyPromptError(
      error,
      '绘本创作信息还没有填写完整，请检查后再试一次。',
    );
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 400,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  if (!config.apiKey || !config.baseUrl) {
    const message = '小蓝还没有准备好，请让老师来看一下。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 502,
      trace: { prompt: built.basePrompt },
      requestPrompt: built.basePrompt,
      messages: built.messages,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  const draftId = sanitizeClientId(body.draftId);
  const sourceArtifactId = sanitizeClientId(body.sourceArtifactId);

  let lastCall = null;
  let fields = null;
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const result = await requestChatCompletion(config, built.messages, {
      maxTokens: config.maxTokens,
      temperature: attempt === 1 ? 0.7 : 0.4,
    });
    lastCall = result;
    if (!result.ok) {
      const message = describeCallFailure(result);
      sendJson(res, 502, { ok: false, error: message });
      appendCallLog(options, {
        ...logBase,
        status: 'error',
        httpStatus: 502,
        trace: { prompt: built.basePrompt },
        requestPrompt: built.basePrompt,
        messages: built.messages,
        upstreamStatus: result.upstreamStatus,
        elapsedMs: elapsed(),
        error: message,
      });
      return;
    }
    const parsed = parsePicturebookJson(result.content);
    if (!parsed.ok) {
      lastError = parsed.error;
      continue;
    }
    const normalized = normalizeGeneratedFields(parsed.data, built.normalizedInput);
    if (!normalized.ok) {
      lastError = normalized.error;
      continue;
    }
    fields = normalized.fields;
    break;
  }

  if (!fields) {
    const message = lastError || '小蓝这次没有整理出完整的绘本，请再试一次。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 502,
      trace: { prompt: built.basePrompt },
      requestPrompt: built.basePrompt,
      messages: built.messages,
      usage: lastCall && lastCall.usage,
      finishReason: lastCall && lastCall.finishReason,
      hadReasoningContent: Boolean(lastCall && lastCall.hadReasoningContent),
      upstreamStatus: lastCall && lastCall.upstreamStatus,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  const draft = buildPicturebookDraft(fields, built.normalizedInput, {
    draftId,
    sourceArtifactId,
    prompt: built.basePrompt,
  });
  const summary = buildGenerateSummary(draft);
  const elapsedMs = elapsed();
  const payload = {
    ok: true,
    adapterId: ADAPTER_ID,
    draft,
    summary,
    model: config.model,
  };
  appendCallLog(options, {
    ...logBase,
    status: 'ok',
    httpStatus: 200,
    trace: { prompt: built.basePrompt },
    requestPrompt: built.basePrompt,
    messages: built.messages,
    usage: lastCall && lastCall.usage,
    finishReason: lastCall && lastCall.finishReason,
    hadReasoningContent: Boolean(lastCall && lastCall.hadReasoningContent),
    upstreamStatus: lastCall && lastCall.upstreamStatus,
    elapsedMs,
  });
  sendJson(res, 200, payload);
}

async function handlePicturebookRevise(req, res, options) {
  const startedAt = Date.now();
  const config = getConfig();
  const elapsed = () => Date.now() - startedAt;
  const logBase = { mode: 'picturebook-revise', config };

  let body;
  try {
    body = await readJsonBody(req, MAX_ILLUSTRATED_BYTES);
  } catch (error) {
    const tooLarge = error && error.code === 'TOO_LARGE';
    const message = tooLarge
      ? '这次提交的内容太多了，请精简后再试一次。'
      : '提交的内容格式不正确，请再试一次。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 400,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  let built;
  try {
    built = buildPicturebookReviseMessages(body.draft, body.scope);
  } catch (error) {
    const message = friendlyPromptError(
      error,
      '这次修改要求还不完整，请检查后再试一次。',
    );
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 400,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  if (!config.apiKey || !config.baseUrl) {
    const message = '小蓝还没有准备好，请让老师来看一下。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 502,
      trace: { prompt: built.basePrompt },
      requestPrompt: built.basePrompt,
      messages: built.messages,
      instruction: built.normalizedScope.instruction,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  let lastCall = null;
  let applied = null;
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const result = await requestChatCompletion(config, built.messages, {
      maxTokens: Math.min(config.maxTokens, 6000),
      temperature: attempt === 1 ? 0.35 : 0.2,
    });
    lastCall = result;
    if (!result.ok) {
      const message = describeCallFailure(result);
      sendJson(res, 502, { ok: false, error: message });
      appendCallLog(options, {
        ...logBase,
        status: 'error',
        httpStatus: 502,
        trace: { prompt: built.basePrompt },
        requestPrompt: built.basePrompt,
        messages: built.messages,
        instruction: built.normalizedScope.instruction,
        upstreamStatus: result.upstreamStatus,
        elapsedMs: elapsed(),
        error: message,
      });
      return;
    }
    const parsed = parsePicturebookJson(result.content);
    if (!parsed.ok) {
      lastError = parsed.error;
      continue;
    }
    let candidate;
    try {
      candidate = applyScopedRevision(body.draft, parsed.data, built.normalizedScope);
    } catch {
      lastError = '原绘本内容不完整，暂时无法局部修改，请重新生成绘本后再试。';
      continue;
    }
    if (candidate.changedParts.length === 0) {
      lastError = '这次没有可以保存的修改，请把想改的地方说得更具体一些再试一次。';
      continue;
    }
    applied = candidate;
    break;
  }

  if (!applied) {
    const message =
      lastError || '这次没有可以保存的修改，请把想改的地方说得更具体一些再试一次。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 502,
      trace: { prompt: built.basePrompt },
      requestPrompt: built.basePrompt,
      messages: built.messages,
      instruction: built.normalizedScope.instruction,
      usage: lastCall && lastCall.usage,
      finishReason: lastCall && lastCall.finishReason,
      hadReasoningContent: Boolean(lastCall && lastCall.hadReasoningContent),
      upstreamStatus: lastCall && lastCall.upstreamStatus,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  const payload = {
    ok: true,
    adapterId: ADAPTER_ID,
    draft: applied.draft,
    changedParts: applied.changedParts,
    summary: buildReviseSummary(applied.draft, applied.changedParts),
    model: config.model,
  };
  appendCallLog(options, {
    ...logBase,
    status: 'ok',
    httpStatus: 200,
    trace: { prompt: built.basePrompt },
    requestPrompt: built.basePrompt,
    messages: built.messages,
    instruction: built.normalizedScope.instruction,
    usage: lastCall && lastCall.usage,
    finishReason: lastCall && lastCall.finishReason,
    hadReasoningContent: Boolean(lastCall && lastCall.hadReasoningContent),
    upstreamStatus: lastCall && lastCall.upstreamStatus,
    elapsedMs: elapsed(),
  });
  sendJson(res, 200, payload);
}

function extractRevisedSegment(data, targetId) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const matches = (item) =>
    Boolean(item) &&
    typeof item === 'object' &&
    !Array.isArray(item) &&
    item.segmentId === targetId;
  if (Array.isArray(data.segments)) return data.segments.find(matches) || null;
  if (matches(data.segment)) return data.segment;
  return matches(data) ? data : null;
}

const FILM_UNREADABLE_MESSAGE = '这次没有读懂模型写回来的剧本，请再试一次。';
const FILM_EMPTY_MESSAGE = '这次模型没有写出可用的剧本，请稍后再试一次。';

async function handleFilmJobs(req, res, options) {
  const startedAt = Date.now();
  const config = getConfig();
  const elapsed = () => Date.now() - startedAt;
  const logBase = { mode: 'animation-film-jobs', config };
  if (!fromThisComputer(req)) return sendJson(res, 403, { ok: false, error: '请从本机的片场页面打开。' });

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    const tooLarge = error && error.code === 'TOO_LARGE';
    const message = tooLarge
      ? '这次提交的内容太多了，请精简后再试一次。'
      : '提交的内容格式不正确，请再试一次。';
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 400,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  let job;
  let built;
  try {
    job = normalizeFilmJob(body.job);
    built = job.change ? buildFilmReviseMessages(job) : buildFilmMessages(job);
  } catch (error) {
    const message = friendlyPromptError(
      error,
      '这次的动画想法还不完整，请检查后再试一次。',
    );
    sendJson(res, 400, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 400,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  if (!config.apiKey || !config.baseUrl) {
    const message = '小蓝还没有准备好写剧本，请让老师来看一下。';
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 502,
      trace: { prompt: built.basePrompt },
      requestPrompt: built.basePrompt,
      messages: built.messages,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  const isChange = Boolean(job.change);
  const targetId = isChange ? job.change.segmentId : null;
  // 改一处只校验点名的那段；否则“其他段没让模型返回”会被误当成缺段，导致每次都白重试。
  const targetJob = isChange
    ? { ...job, segments: job.segments.filter((item) => item.segmentId === targetId) }
    : null;
  let lastCall = null;
  let lastError = FILM_UNREADABLE_MESSAGE;
  let best = null;
  // 孩子点了「不等了」或关掉页面：别再替他花模型额度
  const left = new AbortController();
  res.on('close', () => left.abort());

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const result = await requestChatCompletion(config, built.messages, {
      maxTokens: Math.min(config.maxTokens, 8000),
      temperature: attempt === 1 ? 0.6 : 0.3,
      signal: left.signal,
    });
    if (left.signal.aborted) return;
    lastCall = result;
    if (!result.ok) {
      if (best) break;
      const message = describeCallFailure(result);
      sendJson(res, 502, { ok: false, error: message });
      appendCallLog(options, {
        ...logBase,
        status: 'error',
        httpStatus: 502,
        trace: { prompt: built.basePrompt },
        requestPrompt: built.basePrompt,
        messages: built.messages,
        upstreamStatus: result.upstreamStatus,
        elapsedMs: elapsed(),
        error: message,
      });
      return;
    }

    const parsed = parseFilmJson(result.content);
    if (!parsed.ok) {
      lastError = FILM_UNREADABLE_MESSAGE;
      continue;
    }

    if (isChange) {
      const rawSegment = extractRevisedSegment(parsed.data, targetId);
      if (!rawSegment) {
        lastError = FILM_UNREADABLE_MESSAGE;
        continue;
      }
      const checked = normalizeFilmScript({ segments: [rawSegment] }, targetJob, {
        fillMissing: false,
      });
      const segment =
        checked.ok && checked.script
          ? checked.script.segments.find((item) => item.segmentId === targetId)
          : null;
      if (!segment) {
        lastError = FILM_UNREADABLE_MESSAGE;
        continue;
      }
      if (!best || checked.issues.length < best.issueCount) {
        best = { segment, score: 1, issueCount: checked.issues.length };
      }
      if (checked.issues.length === 0) break;
      lastError = FILM_UNREADABLE_MESSAGE;
      continue;
    }

    // 只请它写一段时（改完绘本再拍就是这样），十次里有两次光回那一段，外面不套 segments
    const answer = Array.isArray(parsed.data.segments) ? parsed.data : { segments: [parsed.data] };
    const checked = normalizeFilmScript(answer, job, { fillMissing: false });
    const score =
      checked.ok && checked.script
        ? checked.script.segments.filter((item) => item.by === 'ai').length
        : 0;
    if (score === 0) {
      lastError = FILM_UNREADABLE_MESSAGE;
      continue;
    }
    if (
      !best ||
      score > best.score ||
      (score === best.score && checked.issues.length < best.issueCount)
    ) {
      best = { data: answer, score, issueCount: checked.issues.length };
    }
    if (checked.issues.length === 0 && score === job.segments.length) break;
  }

  if (!best) {
    const message = lastError || FILM_EMPTY_MESSAGE;
    sendJson(res, 502, { ok: false, error: message });
    appendCallLog(options, {
      ...logBase,
      status: 'error',
      httpStatus: 502,
      trace: { prompt: built.basePrompt },
      requestPrompt: built.basePrompt,
      messages: built.messages,
      usage: lastCall && lastCall.usage,
      finishReason: lastCall && lastCall.finishReason,
      hadReasoningContent: Boolean(lastCall && lastCall.hadReasoningContent),
      upstreamStatus: lastCall && lastCall.upstreamStatus,
      elapsedMs: elapsed(),
      error: message,
    });
    return;
  }

  let script;
  let changedSegmentIds;
  if (isChange) {
    script = mergeRevisedSegment(job.baseScript, best.segment);
    changedSegmentIds = [targetId];
  } else {
    const checked = normalizeFilmScript(best.data, job, { fillMissing: true });
    if (!checked.ok || !checked.script) {
      const message = FILM_EMPTY_MESSAGE;
      sendJson(res, 502, { ok: false, error: message });
      appendCallLog(options, {
        ...logBase,
        status: 'error',
        httpStatus: 502,
        trace: { prompt: built.basePrompt },
        requestPrompt: built.basePrompt,
        messages: built.messages,
        usage: lastCall && lastCall.usage,
        elapsedMs: elapsed(),
        error: message,
      });
      return;
    }
    script = checked.script;
    changedSegmentIds = [];
  }

  const payload = {
    ok: true,
    script,
    changedSegmentIds,
    model: config.model,
    adapterId: ADAPTER_ID,
  };
  appendCallLog(options, {
    ...logBase,
    status: 'ok',
    httpStatus: 200,
    trace: { prompt: built.basePrompt },
    requestPrompt: built.basePrompt,
    messages: built.messages,
    usage: lastCall && lastCall.usage,
    finishReason: lastCall && lastCall.finishReason,
    hadReasoningContent: Boolean(lastCall && lastCall.hadReasoningContent),
    upstreamStatus: lastCall && lastCall.upstreamStatus,
    elapsedMs: elapsed(),
  });
  sendJson(res, 200, payload);
}

// Local classroom preview and file:// only. Never allow arbitrary websites
// to spend generation quota through the proxy's legacy wildcard CORS.
function fromThisComputer({ headers: { origin, host } }) {
  return /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host) &&
    (!origin || origin === 'null' || /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin));
}

async function handlePicturebookImage(req, res, route, pipeline) {
  const readOnly = route === 'status' || route === 'progress';
  if (!readOnly && route !== 'generate-book' && route !== 'redraw-page') {
    return sendJson(res, 404, { ok: false, error: '没有找到这个服务接口。' });
  }
  if (req.method !== (readOnly ? 'GET' : 'POST')) {
    return sendJson(res, 405, { ok: false, error: '这个接口不支持当前的请求方式。' });
  }
  if (!readOnly && !imageMcpEnabled()) return sendJson(res, 503, disabledResult);
  if (!fromThisComputer(req)) return sendJson(res, 403, { ok: false, error: '请从本机绘本页面打开。' });
  if (route === 'status') return sendJson(res, 200, await pipeline.status());
  try {
    if (route === 'progress') {
      const ids = new URL(req.url, `http://${DEFAULT_HOST}`).searchParams.getAll('bookId');
      if (ids.length !== 1) throw new PicturebookImageInputError();
      const result = await pipeline.getBookProgress(ids[0]);
      if (!result) return sendJson(res, 404, { ok: false, error: '还没有找到这本绘本的绘制进度。' });
      return sendJson(res, 200, result);
    }
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
      return sendJson(res, 400, { ok: false, error: '请检查绘本内容后再试。' });
    }
    const body = await readJsonBody(req, MAX_ILLUSTRATED_BYTES);
    const result = route === 'generate-book' ? await pipeline.generateBook(body) : await pipeline.redrawSinglePage(body);
    return sendJson(res, result.ok || result.status === 'partial' ? 200 : result === disabledResult ? 503 : 502, result);
  } catch (error) {
    if (error instanceof PicturebookImageInputError) return sendJson(res, 400, { ok: false, error: error.message });
    if (error.code === 'BAD_JSON' || error.code === 'TOO_LARGE') {
      return sendJson(res, 400, { ok: false, error: '请检查绘本内容和图片大小后再试。' });
    }
    return sendJson(res, 502, { ok: false, error: '暂时无法绘制插画，原来的图片已保留。' });
  }
}

async function handleRequest(req, res, options) {
  const method = String(req.method || 'GET').toUpperCase();
  let pathname = '/';
  try {
    pathname = new URL(req.url || '/', `http://${DEFAULT_HOST}`).pathname;
  } catch {
    pathname = '/';
  }

  if (method === 'OPTIONS') {
    sendPreflight(res);
    return;
  }
  if ((pathname === '/' || pathname === '/index.html') && method === 'GET') {
    const singleHtmlPath = path.join(FRONTEND_DIR, 'docs', 'pipeline', 'preview', 'Starry-01至09-完整组合版.html');
    if (fs.existsSync(singleHtmlPath)) {
      const content = fs.readFileSync(singleHtmlPath);
      setCorsHeaders(res);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': content.length,
        'Cache-Control': 'no-store',
      });
      res.end(content);
      return;
    }
  }
  if (pathname === '/api/agent/health' && method === 'GET') {
    handleHealth(res);
    return;
  }
  if (pathname === '/api/agent/generate' && method === 'POST') {
    await handleGenerate(req, res, options);
    return;
  }
  if (pathname === '/api/agent/refine' && method === 'POST') {
    await handleRefine(req, res, options);
    return;
  }
  const imagePrefix = '/api/picturebook/image/';
  if (pathname.startsWith(imagePrefix)) {
    return handlePicturebookImage(req, res, pathname.slice(imagePrefix.length), options.imagePipeline);
  }
  if (pathname === '/api/picturebook/health' && method === 'GET') {
    handlePicturebookHealth(res);
    return;
  }
  if (pathname === '/api/picturebook/generate' && method === 'POST') {
    await handlePicturebookGenerate(req, res, options);
    return;
  }
  if (pathname === '/api/picturebook/revise' && method === 'POST') {
    await handlePicturebookRevise(req, res, options);
    return;
  }
  if (pathname === '/api/animation/health' && method === 'GET') {
    handlePicturebookHealth(res);
    return;
  }
  if (pathname === '/api/animation/film-jobs' && method === 'POST') {
    await handleFilmJobs(req, res, options);
    return;
  }
  if (
    pathname === '/api/agent/health' ||
    pathname === '/api/agent/generate' ||
    pathname === '/api/agent/refine'
  ) {
    sendJson(res, 405, { ok: false, error: '这个接口不支持当前的请求方式。' });
    return;
  }
  if (
    pathname === '/api/picturebook/health' ||
    pathname === '/api/picturebook/generate' ||
    pathname === '/api/picturebook/revise'
  ) {
    sendJson(res, 405, { ok: false, error: '这个接口不支持当前的请求方式。' });
    return;
  }
  if (
    pathname === '/api/animation/health' ||
    pathname === '/api/animation/film-jobs'
  ) {
    sendJson(res, 405, { ok: false, error: '这个接口不支持当前的请求方式。' });
    return;
  }
  sendJson(res, 404, { ok: false, error: '没有找到这个服务接口。' });
}

export function createDeepSeekTestServer(options = {}) {
  const resolvedOptions = {
    logDir: DEFAULT_LOG_DIR,
    ...options,
    imagePipeline: options.imagePipeline ?? createPicturebookImagePipeline(),
  };
  const server = http.createServer((req, res) => {
    handleRequest(req, res, resolvedOptions).catch(() => {
      const message = '服务器遇到了一点小问题，请稍后再试一次。';
      if (!res.headersSent) {
        sendJson(res, 502, { ok: false, error: message });
      } else if (!res.writableEnded) {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
    });
  });
  server.once('close', () => resolvedOptions.imagePipeline.close());
  return server;
}

export const createServer = createDeepSeekTestServer;

/**
 * 启动服务（默认 127.0.0.1:4180，可用 PORT 覆盖）。
 * @param {{ port?: number, envFile?: string, logDir?: string, loadEnv?: boolean }} [options]
 * @returns {Promise<import('node:http').Server>}
 */
export function startServer(options = {}) {
  if (options.loadEnv !== false) {
    loadEnvLocal(options.envFile || DEFAULT_ENV_FILE);
  }
  const config = getConfig();
  const port = options.port ?? config.port;
  const server = createDeepSeekTestServer(options);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, DEFAULT_HOST, () => {
      const address = server.address();
      const actualPort = address && typeof address === 'object' ? address.port : port;
      console.log(
        `[deepseek-test-server] http://${DEFAULT_HOST}:${actualPort} model=${config.model} configured=${Boolean(config.apiKey)} baseUrlHost=${config.baseUrlHost || '(unset)'}`,
      );
      resolve(server);
    });
  });
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && invokedPath === fileURLToPath(import.meta.url)) {
  startServer().catch((error) => {
    const code =
      error && typeof error === 'object' && 'code' in error ? ` (${error.code})` : '';
    console.error(`[deepseek-test-server] 启动失败${code}`);
    process.exitCode = 1;
  });
}
