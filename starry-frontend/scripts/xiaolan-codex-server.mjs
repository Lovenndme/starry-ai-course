/**
 * 首页小蓝专用网关。只绑定回环地址。正式环境由站点反向代理鉴权，
 * 课程的教学脚本、模型、进度和作品库都不经过这里。
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { HomeAgent, nativeInputError, userError } from './xiaolan/agent.mjs';
import { publicActivity } from './xiaolan/activity.mjs';
import { Chats, Problem, id, validId, finishActivity } from './xiaolan/storage.mjs';
import { openingTitle } from './xiaolan/titles.mjs';
import { hasEncoder } from './xiaolan/scene.mjs';
import { liveWorks } from './xiaolan/live.mjs';
import { parseEnvFile } from './deepseek-html-utils.mjs';
import { finishEmptyDirectory, forBranch, linkedDrafts, removeWorkspace, trackWorkspace, workspaceFor } from './xiaolan/workspace.mjs';
import { forkChat } from './xiaolan/fork.mjs';
import { prepareAttachments } from './xiaolan/attachments.mjs';
import { decide, waitForDecision } from './xiaolan/approvals.mjs';
import { restoreVersion } from './xiaolan/versions.mjs';
import { DesktopSharing, sharingFlags } from './xiaolan/sharing.mjs';
import { Memories } from './xiaolan/memories.mjs';

const localOrigins = ['127.0.0.1', 'localhost'].flatMap(host =>
  [5173, 4173].map(port => 'http://' + host + ':' + port));
const allowedRoutes = new Set(['sessions', 'turns', 'compact', 'fork', 'interrupt', 'steer', 'subagents', 'watch', 'remove', 'approve', 'history', 'news', 'works', 'organize', 'queue', 'restore']);
const prefix = '/api/xiaolan/';
const sha = value => createHash('sha256').update(value).digest();
const cookieName = 'starry_home_v1';
const MAX_BODY = 12 * 1024 * 1024;
const permissions = new Set(['ask', 'approve', 'full']);
const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env.local');

function localDeepSeekEnv(local) {
  if (!local) return {};
  try { return parseEnvFile(readFileSync(envFile, 'utf8')); }
  catch { return {}; }
}

export function configuration(env = process.env, local = false, providerFileEnv = localDeepSeekEnv(local)) {
  const mode = local ? 'chatgpt' : 'api';
  const fileEnv = providerFileEnv || {};
  const production = env.NODE_ENV === 'production';
  const key = local ? undefined : env.XIAOLAN_API_KEY || env.OPENAI_API_KEY;
  if (production && local) throw Error('生产环境禁止桌面登录。');
  if (!local && !key) throw Error('请在服务端配置 XIAOLAN_API_KEY。本机个人验收可运行 npm run xiaolan:local。');
  const model = env.XIAOLAN_CODEX_MODEL || 'gpt-6.3-astra';
  const reasoning = env.XIAOLAN_CODEX_REASONING || 'max';
  const threshold = env.XIAOLAN_AUTO_COMPACT_TOKENS;
  if (threshold && (!/^[1-9]\d*$/.test(threshold) || !Number.isSafeInteger(Number(threshold)))) {
    throw Error('XIAOLAN_AUTO_COMPACT_TOKENS 必须为正整数。留空使用模型默认值。');
  }
  const imageModel = env.XIAOLAN_IMAGE_MODEL || 'gpt-image-2.6-sunburst';
  if (!/^gpt-\d[\w.-]*$/.test(model) || !['low', 'medium', 'high', 'max', 'ultra'].includes(reasoning) ||
      !/^gpt-image-\d[\w.-]*$/.test(imageModel)) throw Error('默认模型必须是 GPT，推理强度只能使用 low、medium、high、max、ultra。');
  // The explicit XIAOLAN_* variables win. In local mode the project file is
  // the provider bundle, so a stale generic DEEPSEEK_API_KEY from another
  // process cannot silently override its matching URL and model.
  const deepseekKey = env.XIAOLAN_DEEPSEEK_API_KEY || env.STARRY_API_KEY ||
    (local ? fileEnv.DEEPSEEK_API_KEY : undefined) || env.DEEPSEEK_API_KEY;
  const deepseekBaseUrl = env.XIAOLAN_DEEPSEEK_BASE_URL ||
    (local ? fileEnv.DEEPSEEK_BASE_URL : undefined) || env.DEEPSEEK_BASE_URL ||
    'https://wincode.winning.com.cn/ai/v1';
  const deepseekModel = env.XIAOLAN_DEEPSEEK_MODEL ||
    (local ? fileEnv.DEEPSEEK_MODEL : undefined) || env.DEEPSEEK_MODEL ||
    'deepseek-v4.1-flash-1214';
  const deepseekEnabled = Boolean(deepseekKey && deepseekBaseUrl);
  if (deepseekEnabled) {
    try {
      const parsed = new URL(deepseekBaseUrl);
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password ||
          parsed.search || parsed.hash || /["\r\n]/.test(deepseekBaseUrl)) throw Error('url');
    } catch { throw Error('DeepSeek 网关地址无效。'); }
  }
  const origin = env.XIAOLAN_ORIGIN;
  const secret = env.XIAOLAN_PROXY_SECRET;
  if ((production || origin || secret) && (local || !origin || new URL(origin).protocol !== 'https:' ||
      new URL(origin).origin !== origin || !secret || secret.length < 32)) {
    throw Error('站点访问需要 HTTPS 来源 XIAOLAN_ORIGIN、至少 32 位的 XIAOLAN_PROXY_SECRET 和项目授权。');
  }
  // Native tools can access the host of the Codex process. A browser cookie
  // and a per-chat cwd are not an OS isolation boundary for different students.
  const workerUser = env.XIAOLAN_WORKER_USER;
  if (secret && (!workerUser?.trim() || workerUser.length > 180)) {
    throw Error('完整工具模式需要独立的用户运行环境。请将 XIAOLAN_WORKER_USER 设为该环境唯一允许的站点用户标识。');
  }
  const root = env.XIAOLAN_DATA_DIR || path.join(os.homedir(), '.starry', 'xiaolan');
  const dir = path.resolve(root, mode);
  const sourceCodexHome = path.resolve(env.XIAOLAN_SOURCE_CODEX_HOME || path.join(os.homedir(), '.codex'));
  const workspace = path.resolve(env.XIAOLAN_WORKSPACE || path.join(dir, 'work'));
  const encoder = env.XIAOLAN_FFMPEG || 'ffmpeg';
  return {
    cli: env.XIAOLAN_CODEX_PATH || 'codex', dir, workspace, sourceCodexHome,
    ...(threshold && { autoCompactTokens: Number(threshold) }),
    ...(local && { sharingFlags }),
    sharedWorkspace: local && Boolean(env.XIAOLAN_WORKSPACE),
    key, mode, model, reasoning, imageModel, secret, workerUser,
    preferUltra: local && !env.XIAOLAN_CODEX_REASONING,
    deepseek: deepseekEnabled ? { key: deepseekKey, baseUrl: deepseekBaseUrl, model: deepseekModel,
      // Ultra is Codex orchestration. The upstream model catalog stays at Max.
      efforts: ['low', 'medium', 'high', 'max', ...(deepseekModel === 'deepseek-v4.1-flash-1214' ? ['ultra'] : [])] } : null,
    origins: origin ? [origin] : localOrigins,
    port: Number(env.XIAOLAN_PORT || 4181), ffmpeg: hasEncoder(encoder) ? encoder : null,
  };
}

function authorize(req, res, config) {
  const origin = req.headers.origin;
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) throw new Problem(403, '访问地址无效。');
  if (origin && !config.origins.includes(origin)) throw new Problem(403, '请从星启首页打开小蓝。');
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return null;
  if (config.secret) {
    const user = req.headers['x-starry-user'];
    if (!timingSafeEqual(sha(req.headers['x-starry-secret'] || ''), sha(config.secret)) ||
        typeof user !== 'string' || !user.trim() || user.length > 180) throw new Problem(401, '请登录星启后再试。');
    if (config.workerUser && config.workerUser !== user) throw new Problem(403, '请连接当前账号的独立小蓝服务。');
    return sha(user).toString('hex');
  }
  const cookies = (req.headers.cookie || '').split(';').map(v => v.trim());
  const value = cookies.find(c => c.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const token = validId(value) ? value : id();
  if (token !== value) res.setHeader('Set-Cookie', cookieName + '=' + token + '; HttpOnly; SameSite=Strict; Path=/api/xiaolan; Max-Age=2592000');
  return sha(token).toString('hex');
}

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function readBody(req, max) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new Problem(415, '仅接受 JSON 请求。');
  const tooBig = new Problem(413, '请求内容过大，请分开发送。');
  if (Number(req.headers['content-length']) > max) throw tooBig;
  const chunks = [];
  let length = 0;
  for await (const data of req) {
    length += data.length;
    if (length > max) throw tooBig;
    chunks.push(data);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* handled below */ }
  throw new Problem(400, '请求格式不正确。');
}

function sse(res, type, data) {
  if (res.writableEnded || res.destroyed) return;
  if (res.writableLength > 2 * 1024 * 1024) return res.destroy();
  res.write('event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n');
}
function stream(res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'private, no-store, no-transform', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
}
function hasCurrentThread(chat) {
  const ref = chat.native?.[chat.profile?.provider || 'openai'];
  return Boolean(ref?.id && chat.messages.length && ref.through === chat.messages.length);
}
function snapshot(chat, active) {
  return { sessionId: chat.id, title: chat.title, branch: chat.branch,
    messages: chat.messages.map(({ workDelta, workSaved, ...message }) => publicActivity(message)), requestId: active?.requestId,
    profile: chat.profile, pinned: chat.pinned || 0, archived: chat.archived || 0, queue: chat.queue || [],
    approvals: active ? [...active.approvals.values()].map(a => a.view) : [],
    live: active?.live?.list(), activePlan: active?.compact ? undefined : active?.plan,
    canCompact: hasCurrentThread(chat), compacting: active?.compact,
    status: active?.status, liveTitle: active?.liveTitle || undefined,
    canSteer: Boolean(active?.canSteer), permission: chat.permission || 'full' };
}

function appendTurn(chat, requestId, text, files = [], plan = false) {
  chat.messages.push({ id: requestId, role: 'user', text, media: files },
    { id: id(), role: 'assistant', text: '', media: [], status: 'running', startedAt: Date.now() });
  return { requestId, plan, status: '正在连接小蓝', liveTitle: '', canSteer: false, steering: false,
    approvals: new Map(), controller: new AbortController() };
}

function sendToListeners(active, type, value) {
  for (const res of active.listeners) sse(res, type, value);
}

function updateQueue(chats, chat, active, body) {
  if (active?.compact) throw new Problem(409, '请等上下文压缩结束后再发送。');
  if (!validId(body.id)) throw new Problem(400, '排队消息编号无效。');
  const index = chat.queue.findIndex(q => q.id === body.id);
  const previous = chat.queue;
  if (body.text !== undefined) {
    if (index >= 0 || chat.messages.some(m => m.id === body.id)) return;
    if (!active || active.controller.signal.aborted || active.requestId !== body.requestId) {
      throw new Problem(409, '本轮已结束，请直接发送。');
    }
    const text = typeof body.text === 'string' && body.text.trim();
    if (!text) throw new Problem(400, '请输入排队消息。');
    chat.queue = [...previous, { id: body.id, text, plan: active.plan }];
  } else {
    if (index < 0) throw new Problem(409, '这条消息已发送或已移除。');
    chat.queue = previous.toSpliced(index, 1);
  }
  // Only a committed edit authorizes a later turn. A progress retry must
  // never resurrect a rejected enqueue or drop a message we failed to remove.
  try { chats.put(chat); }
  catch (error) { chat.queue = previous; throw error; }
  if (active) sendToListeners(active, 'queue', chat.queue);
}
function terminal(res, chat) {
  stream(res);
  sse(res, 'done', snapshot(chat));
  res.end();
}
function watch(res, active) {
  if (res.destroyed) return;
  if (active.listeners.size >= 5) throw new Problem(429, '同时打开的窗口太多了。');
  stream(res);
  active.listeners.add(res);
  sse(res, 'snapshot', snapshot(active.chat, active));
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 12000);
  res.on('close', () => { clearInterval(heartbeat); active.listeners.delete(res); });
}

// A live turn already belongs to Codex. Throwing out of onStart/onEvent
// asks the App Server to interrupt it. Retry only this local snapshot, using
// the latest state so an older write can never undo a newer one.
function progressWriter(chats, chat) {
  let savedAt = Date.now(), retry, trailing, backoff = 1000, closed = false;
  function save(immediate = true) {
    if (closed || retry) return;
    // Several children can start in the same burst, followed by a long
    // quiet wait. Persist the last snapshot even if no new event arrives.
    const remaining = 3000 - (Date.now() - savedAt);
    if (!immediate && remaining > 0) {
      trailing ??= setTimeout(save, Math.min(remaining, 3000)).unref();
      return;
    }
    clearTimeout(trailing);
    trailing = undefined;
    try {
      chats.put(chat);
      savedAt = Date.now();
      backoff = 1000;
    } catch {
      if (backoff === 1000) console.warn('小蓝暂时无法保存进度，任务继续，稍后重试保存。');
      retry = setTimeout(() => { retry = undefined; save(); }, backoff).unref();
      backoff = Math.min(backoff * 2, 30000);
    }
  }
  return { save, close() { closed = true; clearTimeout(retry); clearTimeout(trailing); } };
}

// A manual compact uses the same live lock, watch and interrupt paths as a
// message. Its receipt belongs under the previous reply, outside model input.
async function executeCompact(active, agent, chats, pending, sharing) {
  const { chat, controller, cwd } = active;
  const reply = chat.messages.at(-1);
  const receipt = reply.compaction;
  let usage;
  try {
    if (chat.profile?.provider === 'deepseek') {
      if (!active.plan && sharing) await sharing.tidy().catch(() => {});
    } else await active.forGpt?.last;
    controller.signal.throwIfAborted();
    await agent.run({
      compact: true, id: chat.id, messages: chat.messages, native: chat.native, cwd, branch: chat.branch,
      memory: active.memories.turn(chat, active),
      profile: chat.profile, permission: chat.permission, plan: active.plan, signal: controller.signal,
      emit(type, value) { if (type === 'usage') usage = value; },
    });
    receipt.status = 'completed';
    // A short thread can even grow. Only display what Codex reports.
    reply.usage = usage;
  } catch (error) {
    receipt.status = error.message === 'interrupted' ? 'interrupted' : 'failed';
    if (receipt.status === 'failed') receipt.note = userError(error);
  } finally {
    pending.delete(chat.id);
    try { chats.put(chat); } catch {
      receipt.note = '压缩状态未能保存，刷新后请核对。';
    }
    sendToListeners(active, 'done', snapshot(chat));
    for (const res of active.listeners) res.end();
  }
}

async function execute(active, agent, chats, pending, sharing) {
  const { controller, chat, listeners, cwd, shared } = active;
  const reply = chat.messages.at(-1);
  const started = reply.startedAt || Date.now();
  const broadcast = (type, data) => sendToListeners(active, type, data);
  // Only the App Server can acknowledge a blocking answer. Card dismissal
  // happens earlier and also happens on decline, expiry and cancellation.
  const answers = new Map();
  const progress = active.progress = progressWriter(chats, chat);
  const emit = (type, value) => {
    if (controller.signal.aborted && type !== 'subagent') return;
    // The App Server owns the turn. Text size must not interrupt it or
    // change what a reconnect sees halfway through a streamed answer.
    if (type === 'delta' || type === 'previewDelta') {
      if (typeof value !== 'string') return;
      const field = type === 'delta' ? 'text' : 'preview';
      if (type === 'delta') delete reply.preview;
      reply[field] = (reply[field] || '') + value;
      progress.save(false);
    } else if (type === 'proposalDelta') {
      if (typeof value !== 'string') return;
      reply.proposal = (reply.proposal || '') + value;
    } else if (type === 'subagent') {
      if (active.plan || !validId(value?.id)) return;
      const agents = reply.agents ??= [];
      const index = agents.findIndex(entry => entry.id === value.id);
      if (index < 0) agents.push(value);
      else agents[index] = value;
      // Batch active tool events like the parent. Checkpoint terminal states.
      progress.save(!!value.endedAt);
    } else if (type === 'steps') {
      // update_plan publishes the whole checklist. A live reconnect reads
      // this copy even when the on-disk snapshot is temporarily behind.
      if (!Array.isArray(value) || (reply.steps?.length === value.length &&
          value.every(({ step, status }, i) => step === reply.steps[i].step && status === reply.steps[i].status))) return;
      reply.steps = value;
      progress.save();
    } else if (['proposal','usage','questions'].includes(type)) reply[type] = value;
    else if (type === 'status') active.status = value;
    // Only the live turn owns this caption. Reconnects see it, saved replies never do.
    else if (type === 'liveTitle') active.liveTitle = value;
    else if (type === 'canSteer') active.canSteer = value;
    else if (type === 'runtime') {
      reply.runtime = value;
      progress.save();
    }
    else if (type === 'progress') {
      if (value.kind === 'update') delete reply.preview;
      const items = reply.progress ??= [];
      const index = value.id ? items.findIndex(entry => entry.id === value.id) : -1;
      if (index < 0) items.push(value);
      else items[index] = value;
      if (items.length > 256) items.shift();
      progress.save(false);
    } else if (type === 'resolved') {
      if (answers.get(value) === 'submitted') answers.set(value, 'resolved');
      for (const item of active.approvals.values()) if (item.requestId === value) item.finish('decline');
      return;
    }
    broadcast(type, value);
  };
  const publish = async (bytes, kind, title, dimensions, signal, draft) => {
    signal.throwIfAborted();
    if (active.plan) throw Error('permission_mismatch');
    const file = await chats.save(chat.id, bytes, kind, title, dimensions, active.live?.nameOf(dimensions?.relativePath));
    if (signal.aborted || pending.get(chat.id) !== active) {
      await chats.discard(chat.id, file);
      throw signal.reason || Error('interrupted');
    }
    if (draft) file.draft = true;
    reply.media.push(file);
    progress.save();
    broadcast('media', file);
  };
  const save = (bytes, kind, title, dimensions) => publish(bytes, kind, title, dimensions, controller.signal, false);
  let collect, limited = !!shared;
  try {
    // A crash during generation cannot count as a finished checkpoint.
    reply.workSaved = false;
    collect = await trackWorkspace(cwd, shared, active.plan, {
      limited() { limited = true; },
      // Private project dependencies are never downloadable via /media.
      // Failing to save one must not interrupt a completed model response.
      async save(key, bytes) {
        let name = bytes === null ? null : '';
        if (bytes?.length) {
          try { name = (await chats.save(chat.id, bytes, 'file', path.basename(key))).name; }
          catch { limited = true; name = null; }
        }
        (reply.workDelta ??= []).push([key, name]);
      },
    });
    // Whatever was switched, installed or updated until now already counts.
    // Should that fail, the copies are still the ones from before.
    if (!active.plan && sharing && chat.profile?.provider === 'deepseek') await sharing.tidy().catch(() => {});
    // GPT never looks at the desktop here. It only lets a change finish first.
    if (chat.profile?.provider !== 'deepseek') await active.forGpt?.last;
    controller.signal.throwIfAborted();
    const live = active.live = collect && liveWorks(chat.id, collect, () => listeners.size && !controller.signal.aborted, works => broadcast('live', works));
    const memory = active.memories.turn(chat, active);
    await agent.run({
      id: chat.id, messages: chat.messages.slice(0, -1), permission: chat.permission || 'full', cwd, emit, signal: controller.signal,
      memory,
      profile: chat.profile, plan: active.plan,
      native: chat.native, branch: chat.branch,
      onNativeTurn(provider, turnId, parentTurnId, rootTurnId) {
        active.nativeTurn = { provider, turnId, parentTurnId, rootTurnId };
        // A displayed plan, a stopped turn or a reformatted answer may not
        // round-trip as plain text. Keep its tip separate from text bindings.
        const ref = chat.native[provider];
        if (ref) (ref.boundaries ??= {})[active.requestId] = turnId;
        progress.save();
      },
      async onApproval(request) {
        const choice = await waitForDecision(active, request, broadcast);
        if (!request.agentName && request.kind === 'item/tool/requestUserInput') {
          const submitted = request.requestId != null && choice?.decision === 'accept' && choice.answers?.length;
          answers.set(request.requestId, submitted ? 'submitted' : 'skipped');
        }
        return choice;
      },
      load: file => chats.load(chat.id, file),
      save,
    }).finally(live?.stop);
    controller.signal.throwIfAborted();
    const source = reply.draftFrom && chat.messages.find(m => m.id === reply.draftFrom);
    const linked = source && !reply.questions?.length && !reply.proposal
      ? await linkedDrafts(reply.text, source, file => chats.load(chat.id, file)) : undefined;
    const finishFiles = collect;
    collect = null;
    if (await finishFiles?.(save, controller.signal, linked)) reply.note = '部分文件未附上，请检查工作区。';
    reply.workSaved = !limited;
    controller.signal.throwIfAborted();
    const empty = !reply.text.trim() && !reply.proposal?.trim() && !reply.media.length && !reply.questions?.length;
    const answered = answers.size && !active.approvals.size && [...answers.values()].every(state => state === 'resolved');
    if (empty && !answered) throw Error('empty');
    let confirmed;
    if (active.nativeTurn) {
      // Retain the recovery text if Codex hasn't finished indexing the turn.
      // Never replay an already completed model request on a read failure.
      try { confirmed = await agent.confirmTurn(chat, active.nativeTurn, { recoverFinal: empty, signal: controller.signal }); }
      catch { /* keep the recovery copy */ }
      if (confirmed) delete chat.native[active.nativeTurn.provider].boundaries?.[active.requestId];
      controller.signal.throwIfAborted();
    }
    if (empty && !reply.text.trim()) {
      // Asking the question can itself be the entire task. A receipt is UI
      // metadata, never assistant prose or a substitute for failed work.
      if (!confirmed || reply.note || reply.progress?.some(item => item.failed || item.running)) throw Error('empty');
      reply.note = '已提交答案';
    }
    if (memory.unavailable) reply.note = [reply.note, '本次未能读取小蓝记忆。'].filter(Boolean).join(' ');
    try { if (memory.finish()) reply.memorySaved = true; }
    catch (error) {
      reply.note = [reply.note, error.publicToolError || '记忆未保存，请从侧栏「记忆」重试。'].filter(Boolean).join(' ');
    }
    reply.status = 'completed';
  } catch (error) {
    // A provider failure can race an in-flight image request or FFmpeg export.
    if (!controller.signal.aborted) controller.abort(error);
    agent.release(chat.id);
    const reason = controller.signal.reason || error;
    reply.status = reason.message === 'interrupted' ? 'interrupted' : 'failed';
    reply.note = userError(reason);
    if (reply.media.length) reply.note += ' 已保留生成的作品。';
    // A stopped model may already have written part of a file. Preserve the
    // exact bytes as an explicitly unfinished download, never a finished work.
    // Do not reopen the aborted generation or issue another model request.
    if (collect && ['failed','interrupted'].includes(reply.status)) {
      const snapshotSignal = AbortSignal.timeout(5000);
      try {
        const omitted = await collect((bytes, kind, title, dimensions) =>
          publish(bytes, kind, title, dimensions, snapshotSignal, true), snapshotSignal);
        reply.workSaved = !limited;
        if (omitted) reply.note += ' 部分草稿仍在工作区。';
      } catch { reply.note += ' 请在工作区检查未完成的文件。'; }
    }
  } finally {
    progress.close();
    reply.durationMs = Date.now() - started;
    finishActivity(reply);
    for (const item of active.approvals.values()) item.finish('decline');
    active.approvals.clear();
    // Before anyone is told of the end, so the new name arrives with the work.
    await chats.nameAfterWork(chat).catch(() => { /* It keeps its opening words. */ });
    // A queued message is explicit permission for a subsequent turn. Do not
    // consume it on stop/failure, on a reconnect, or after a process restart.
    // Commit the completed turn and the start of its successor atomically.
    const queued = reply.status === 'completed' && !controller.signal.aborted && chat.queue.length;
    if (queued && agent.canContinueQueue?.(chat) === false) {
      reply.note = [reply.note, 'Codex 登录状态已变化，排队消息已暂停，请确认账号后继续。'].filter(Boolean).join(' ');
    } else if (queued) {
      const next = chat.queue.shift();
      const state = appendTurn(chat, next.id, next.text, [], next.plan);
      try {
        chats.put(chat);
        Object.assign(active, state, { nativeTurn: undefined, live: undefined });
        broadcast('snapshot', snapshot(chat, active));
        active.done = execute(active, agent, chats, pending, sharing);
        return;
      } catch {
        chat.messages.splice(-2);
        chat.queue.unshift(next);
        reply.note = [reply.note, '排队消息已暂停，请确认后继续。'].filter(Boolean).join(' ');
      }
    }
    pending.delete(chat.id);
    // Whoever watched it end or stopped it by hand knows already.
    chat.unread = listeners.size || active.stopped ? '' : reply.status;
    try { chats.put(chat); } catch {
      reply.note = [reply.note, '本地保存失败，刷新前请先复制内容并检查工作区。'].filter(Boolean).join(' ');
    }
    broadcast('done', snapshot(chat));
    for (const res of listeners) res.end();
  }
}

export function createXiaolanServer(config = configuration(), agent = new HomeAgent(config)) {
  const chats = new Chats(config.dir);
  const memories = new Memories(chats.db, config);
  const sharing = config.mode === 'chatgpt' && !config.secret && config.deepseek && config.sharingFlags &&
    new DesktopSharing(config, () => agent.retire?.('deepseek'));
  const forGpt = config.mode === 'chatgpt' && !config.secret && config.sharingFlags &&
    new DesktopSharing(config, () => agent.retire?.('openai'), 'openai');
  const pending = new Map();
  const preparing = new Set();
  async function hydrate(chat) {
    if (!chat.messages.some(m => m.text == null)) return chat;
    try { await agent.hydrate(chat); }
    catch { throw new Problem(409, '无法读取原 Codex 会话，请检查原账号和会话目录。'); }
    return chat;
  }

  const named = new Set();
  // The allowlist comes from the authenticated web user, never from request
  // parameters. Use native metadata and per-thread search, not a home scan.
  async function historyFor(owner, query = '') {
    const bindings = chats.bindings(owner);
    const groups = new Map(), openings = new Map();
    for (const row of bindings) {
      const [provider, ref] = Object.entries(row.native).sort((a,b) => b[1].through - a[1].through)[0];
      const key = provider + ':' + row.archived;
      if (!groups.has(key)) groups.set(key, { provider, rows: new Map(), archived: Boolean(row.archived) });
      groups.get(key).rows.set(ref.id, row);
    }
    for (const { provider, rows, archived } of groups.values()) {
      try {
        const client = agent.historyClient(provider, rows.values().next().value.permission);
        const threads = await client.savedThreads([...rows.keys()], archived);
        for (const thread of threads) {
          const row = rows.get(thread.id);
          if (row && !preparing.has(row.id)) chats.refreshTitle(owner, row, thread.name);
          if (row) openings.set(row.id, thread.preview);
        }
      } catch { /* A provider may be offline. The web index still lists the user's own sessions. */ }
    }
    // Later chats get their name as their turn ends, so one look back per run is enough.
    if (!named.has(owner)) {
      named.add(owner);
      await chats.nameOlder(owner, openings).catch(() => { /* They keep their opening words. */ });
    }
    if (!query || !bindings.length) return chats.list(owner, query);
    const matches = new Set(chats.list(owner, query).map(row => row.id));
    const work = bindings.filter(row => !matches.has(row.id));
    async function search() {
      while (work.length) {
        const row = work.pop();
        for (const [provider, ref] of Object.entries(row.native)) {
          const client = agent.historyClient(provider, row.permission);
          if (await client.matches(ref.id, query)) { matches.add(row.id); break; }
        }
      }
    }
    try { await Promise.all(Array.from({ length: Math.min(work.length, 4) }, search)); }
    catch { throw new Problem(503, '暂时无法搜索 Codex 会话，请重试。'); }
    return chats.list(owner).filter(row => matches.has(row.id));
  }
  // Only a live turn can wait for the user, so this is never stored.
  const withWaiting = rows => rows.map(row => {
    const [first] = pending.get(row.id)?.approvals.values() || [];
    return first ? { ...row, waiting: first.view.questions?.length ? 'answer' : 'approval',
      left: first.view.left, timeoutMs: first.view.timeoutMs } : row;
  });
  const atWork = owner => sha(JSON.stringify([...pending.values()].filter(run => run.chat.owner === owner)
    .map(run => [run.chat.id, ...run.approvals.keys()]))).toString('hex');
  // Held while nothing changes. A page out of sight may use its timers only once a minute, but it hears an answer at once.
  async function news(owner, seen, res) {
    for (let i = 0; i < 50 && seen === atWork(owner) && !res.destroyed; i++) await sleep(500);
    return { seen: atWork(owner), chats: withWaiting(chats.news(owner)) };
  }
  // A shared Codex process may still be serving other conversations. Never
  // stop it to unlock a folder. Retry only previously verified empty folders.
  const cleanups = new Set();
  let closing = false;
  function finishRemoval(id, identity, delay = 0) {
    const timer = setTimeout(async () => {
      cleanups.delete(timer);
      try {
        await finishEmptyDirectory(forBranch(config, true), id, identity);
        if (!closing) chats.forgetEmptyWorkspace(id);
      } catch (error) {
        if (!closing && error.code === 'EBUSY') finishRemoval(id, identity, delay < 1500 ? 1500 : 60000);
      }
    }, delay);
    cleanups.add(timer);
    timer.unref();
  }
  for (const row of chats.emptyWorkspaces()) finishRemoval(row.id, row.identity);
  // A fork can outlive its parent and itself have forks. Delete from the
  // leaves up, serializing concurrent removals and retrying after a restart.
  let cleaning = Promise.resolve();
  function releaseHistory() {
    cleaning = cleaning.then(async () => {
      const tried = new Set();
      while (!closing) {
        const rows = chats.releasedHistory().filter(row => !tried.has(row.thread));
        if (!rows.length) return;
        for (const row of rows) {
          if (closing) return;
          tried.add(row.thread);
          try {
            await agent.organize({ permission: row.permission, native: { [row.provider]: { id: row.thread } } }, 'delete');
            if (!closing) chats.forgetHistory(row);
          } catch { /* Still referenced or provider offline. Retain the cleanup record. */ }
        }
      }
    }).catch(() => {});
    return cleaning;
  }
  void releaseHistory();
  const defaultProfile = { model: config.model, effort: config.reasoning || 'max', provider: 'openai' };
  const availableProfiles = () => [
    { model: config.model, efforts: [config.reasoning || 'max'], provider: 'openai' },
    ...(config.deepseek ? [{ model: config.deepseek.model, efforts: config.deepseek.efforts, provider: 'deepseek' }] : []),
  ];
  const availableModels = async (permission, provider) => {
    let models = availableProfiles();
    if (config.mode === 'chatgpt' && agent.models) {
      try {
        const native = await agent.models(permission, provider === 'deepseek');
        if (native.length) models = [
          ...native.map(item => ({ ...item, provider: 'openai' })),
          ...(config.deepseek ? [{ model: config.deepseek.model, efforts: config.deepseek.efforts, provider: 'deepseek' }] : []),
        ];
      } catch { /* Boot with the configured model if listing is offline. */ }
    }
    return models.length ? models : [defaultProfile];
  };
  // GPT follows the desktop when Xiaolan opens, so no message has to wait. An
  // answer and the messages queued behind it keep the process they started with.
  function follow(permission) {
    if (!forGpt || pending.size) return;
    forGpt.tidy().then(() => permission && !closing &&
      agent.ready?.(permission, { localOnly: true })).catch(() => {});
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', config.secret ? 'same-origin' : 'same-site');
    try {
      const owner = authorize(req, res, config);
      if (!owner) { res.writeHead(204); return res.end(); }
      const url = new URL(req.url, 'http://127.0.0.1');
      const route = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '';
      const work = /^live\/([^/]+)\/([^/]+)$/.exec(route);
      if (work && ['HEAD', 'GET'].includes(req.method)) {
        if (pending.get(chats.get(owner, work[1]).id)?.live?.serve(req, res, work[2], url.searchParams)) return;
        throw new Problem(404, '找不到这段对话或作品。');
      }
      const media = /^media\/([^/]+)\/([^/]+)$/.exec(route);
      if (media && ['HEAD', 'GET'].includes(req.method)) {
        return await chats.serve(req, res, owner, media[1], media[2], url.searchParams);
      }
      if (route === 'memories' && req.method === 'POST') {
        const data = await readBody(req, 4096);
        chats.requireSession(owner, data.sessionId);
        return json(res, 200, data.action === 'list' ? memories.list(owner) : memories.change(owner, data));
      }
      if (sharing && route === 'sharing' && req.method === 'POST') {
        if (!req.headers.origin) throw new Problem(403, '请从本机星启首页管理共享。');
        const data = await readBody(req, 32768);
        chats.get(owner, data.sessionId);
        return json(res, 200, data.moved === undefined ? (await sharing.catalog()).view : await sharing.save(data));
      }
      if (route === 'health' && req.method === 'GET') {
        try { await (agent.ready ? agent.ready() : agent.client.ready()); } catch (e) { throw new Problem(503, userError(e)); }
        return json(res, 200, { ok: true, model: config.model, reasoning: config.reasoning, mode: config.mode,
          workspace: config.mode === 'chatgpt' ? config.workspace : undefined, permissions: [...permissions], video: Boolean(config.ffmpeg) });
      }
      if (req.method !== 'POST' || !allowedRoutes.has(route)) throw new Problem(404, '接口不存在。');
      // All three message paths accept the same payload, including when a
      // long draft is moved between the composer and the queue.
      const body = await readBody(req, ['turns','steer','queue'].includes(route) ? MAX_BODY : ['approve','subagents'].includes(route) ? 32000 : 1024);
      if (route === 'history') {
        if (typeof body.query !== 'string' || body.query.length > 100) throw new Problem(400, '搜索词请控制在 100 字内。');
        return json(res, 200, withWaiting(await historyFor(owner, body.query.trim())));
      }
      if (route === 'news') return json(res, 200, await news(owner, body.seen, res));
      if (route === 'works') return json(res, 200, { works: chats.works(owner) });
      if (route === 'sessions') {
        if (body.permission !== undefined && !permissions.has(body.permission)) throw new Problem(400, '权限模式无效。');
        const history = await historyFor(owner);
        const sessionId = body.new ? null : body.sessionId || history.find(row => !row.archived)?.id;
        const existing = sessionId ? chats.get(owner, sessionId) : chats.emptyDraft(owner);
        const editing = body.permission !== undefined || body.profile !== undefined;
        if (editing && sessionId && (pending.has(sessionId) || preparing.has(sessionId) || existing?.queue.length)) {
          throw new Problem(409, '请先结束生成和排队消息再切换设置。');
        }
        // DeepSeek starts after its extensions are ready on the first turn.
        // Neither provider needs remote account discovery to read history.
        const selected = body.permission || existing?.permission || 'full';
        const requested = body.profile === undefined ? existing?.profile : body.profile;
        const provider = requested?.provider === 'deepseek' && config.deepseek ? 'deepseek' : 'openai';
        if (provider === 'openai') {
          try { await (agent.ready ? agent.ready(selected, { localOnly: true }) : agent.client.ready({ localOnly: true })); }
          catch (error) { throw new Problem(503, userError(error)); }
        }
        const models = await availableModels(selected, provider);
        if (body.profile !== undefined && !models.some(m =>
          m.model === body.profile?.model && m.provider === (body.profile?.provider || 'openai') &&
          m.efforts.includes(body.profile.effort))) {
          throw new Problem(400, '所选模型或推理强度不可用。');
        }
        // A running turn may have ended while the child was starting.
        const chat = sessionId ? chats.get(owner, sessionId) : chats.create(owner);
        const active = pending.get(chat.id);
        // Only choose an advertised effort on a fresh local draft. Respect
        // saved profiles and explicit operator/user choices, including Max.
        const auto = !sessionId && !chat.profile && !body.profile && config.preferUltra &&
          models.some(m => m.provider === 'openai' && m.model === config.model && m.efforts.includes('ultra'));
        if (editing || auto) {
          if (active || preparing.has(chat.id) || chat.queue.length) throw new Problem(409, '请先结束生成和排队消息再切换设置。');
          if (auto) chat.profile = { ...defaultProfile, effort: 'ultra' };
          if (body.permission) chat.permission = body.permission;
          if (body.profile) chat.profile = { model: body.profile.model, effort: body.profile.effort,
            provider: body.profile.provider || 'openai' };
          chats.put(chat);
        }
        if (!active) await hydrate(chat);
        chats.read(chat);
        if (provider === 'openai') follow(selected);
        return json(res, 200, { ...snapshot(active?.chat || chat, active), profile: chat.profile || defaultProfile,
          models, history: withWaiting(chats.list(owner)), video: Boolean(config.ffmpeg), deepseek: Boolean(config.deepseek),
          ...(sharing && { sharing: true }) });
      }
      const chat = chats.get(owner, body.sessionId);
      const active = pending.get(chat.id);
      const workspace = forBranch(config, chat.branch);
      if (route === 'fork') {
        if (preparing.has(chat.id)) throw new Problem(409, '正在处理这段对话，请稍后再试。');
        if (chat.archived) throw new Problem(409, '请先恢复这段对话。');
        preparing.add(chat.id);
        try {
          return json(res, 200, await forkChat({ chats, agent, config, source: chat, messageId: body.messageId, finishRemoval }));
        } finally { preparing.delete(chat.id); }
      }
      if (route === 'organize' || route === 'queue') {
        if (preparing.has(chat.id)) throw new Problem(409, '正在处理文件，请稍后再试。');
        const current = active?.chat || chat;
        if (route === 'organize') {
          preparing.add(chat.id);
          try {
            await chats.organize(current, body.change, async (key, value) => {
              if (Object.keys(current.native).length) await agent.organize(current, key, value);
            });
          } catch (e) {
            if (e instanceof Problem) throw e;
            throw new Problem(409, 'Codex 没有完成此操作，请稍后重试。');
          } finally { preparing.delete(chat.id); }
          const { id, title, pinned, archived, updated, running, unread } = current;
          const [row] = withWaiting([{ id, title, pinned, archived, updated, running, unread }]);
          if (active) sendToListeners(active, 'metadata', row);
          return json(res, 200, row);
        }
        updateQueue(chats, current, active, body);
        return json(res, 200, current.queue);
      }
      if (route === 'restore') {
        if (active || preparing.has(chat.id)) throw new Problem(409, '小蓝正忙着，等它做完再试一次。');
        if (chat.archived) throw new Problem(409, '请先恢复这段对话。');
        if (workspace.sharedWorkspace && (pending.size || preparing.size)) {
          throw new Problem(429, '另一个对话正在使用这个文件夹，请等它完成后再试。');
        }
        preparing.add(chat.id);
        try { return json(res, 200, await restoreVersion(chats, chat, workspaceFor(workspace, chat.id), body.name, workspace.sharedWorkspace)); }
        finally { preparing.delete(chat.id); }
      }
      if (route === 'remove') {
        if (preparing.has(chat.id) || active || chat.running) throw new Problem(409, '请先停止生成。');
        preparing.add(chat.id);
        try {
          const retained = {}, native = {};
          for (const [provider, ref] of Object.entries(chat.native)) {
            (chats.hasFork(owner, provider, ref.id) ? retained : native)[provider] = ref;
          }
          if (Object.keys(native).length) {
            try { await agent.organize({ ...chat, native }, 'delete'); }
            catch { throw new Problem(409, '无法删除原 Codex 会话，请关闭占用它的窗口后重试。'); }
          } else await agent.release(chat.id);
          const emptyDirectory = await removeWorkspace(workspace, chat.id);
          chats.remove(owner, chat.id, emptyDirectory, retained);
          if (emptyDirectory) finishRemoval(chat.id, emptyDirectory);
          if (chat.branch || Object.keys(retained).length) await releaseHistory();
        } catch (error) {
          if (['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) {
            throw new Problem(409, '有文件正在使用或无法删除。请关闭相关文件后重试。');
          }
          throw error;
        } finally { preparing.delete(chat.id); }
        return json(res, 200, { ok: true });
      }
      if (route === 'approve') {
        decide(active, body);
        return json(res, 200, { ok: true });
      }
      const { requestId } = body;
      if (!validId(requestId)) throw new Problem(400, '消息编号无效。');
      if (route === 'interrupt') {
        if (active?.requestId === requestId) {
          active.stopped = true;
          active.controller.abort(Error('interrupted'));
        }
        return json(res, 200, { ok: true, stopped: active?.requestId === requestId });
      }
      if (route === 'subagents') {
        const { action, agentId, id: messageId } = body;
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!['message', 'stop', 'stopAll'].includes(action) || (action !== 'stopAll' && !validId(agentId))) {
          throw new Problem(400, '子智能体操作无效。');
        }
        if (action === 'message' && (!validId(messageId) || !text || text.length > 4000)) {
          throw new Problem(400, '请输入 1 至 4000 字的补充内容。');
        }
        const late = new Problem(409, '子任务状态已变化，请确认进度后重试。');
        if (!active || active.requestId !== requestId || active.plan || active.compact || active.controller.signal.aborted ||
            (action !== 'stopAll' && !active.chat.messages.at(-1)?.agents?.some(row => row.id === agentId))) throw late;
        try {
          const result = await agent.manageSubagent(chat.id, requestId, { action, agentId, id: messageId, text });
          return json(res, 200, { ok: true, ...result });
        } catch (error) {
          if (error.message === 'too_late') throw late;
          throw new Problem(409, '未能确认这次操作，请查看子任务的最新状态。');
        }
      }
      if (route === 'steer') {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!validId(body.id) || !text) throw new Problem(400, '请输入补充内容。');
        const original = (active?.chat || chat).messages.find(m => m.id === requestId && m.role === 'user');
        if (original?.additions?.some(a => a.id === body.id)) return json(res, 200, { ok: true });
        const late = new Problem(409, '本轮已经开始制作或结束，请把补充内容作为下一条消息发送。');
        if (!active?.canSteer || active.requestId !== requestId || active.steering || active.controller.signal.aborted) throw late;
        const target = active.chat.messages.at(-2);
        active.steering = true;
        try {
          await agent.steer(chat.id, body.id, text);
          if (pending.get(chat.id) !== active || active.requestId !== requestId) throw late;
          (target.additions ??= []).push({ id: body.id, text });
          delete active.chat.messages.at(-1).questions;
          // The native turn already accepted the addition. Don't invite
          // the browser to send it a second time on a local write failure.
          active.progress.save();
          for (const stream of active.listeners) sse(stream, 'snapshot', snapshot(active.chat, active));
          return json(res, 200, { ok: true });
        } catch (error) {
          const tooLong = nativeInputError(error);
          if (tooLong) throw new Problem(400, tooLong);
          throw late;
        }
        finally { active.steering = false; }
      }
      if (active?.requestId === requestId) return watch(res, active);
      if (route === 'watch' && active && chat.messages.some(m => m.id === requestId && m.role === 'user')) return watch(res, active);
      if (chat.messages.some(m => m.id === requestId || m.compaction?.requestId === requestId)) {
        chats.read(chat);
        return terminal(res, active?.chat || await hydrate(chat));
      }
      if (route === 'watch') throw new Problem(404, '这条消息尚未送达。');
      if (active || preparing.has(chat.id)) throw new Problem(409, '小蓝正在回复上一条消息。');
      if (chat.archived) throw new Problem(409, '请先恢复这段对话。');
      const profile = chat.profile || defaultProfile;
      // A saved conversation may outlive a provider configuration change.
      // Reject it before saving attachments or dispatching to another provider.
      if (profile.provider === 'deepseek' && (config.deepseek?.model !== profile.model ||
          !config.deepseek?.efforts.includes(profile.effort))) {
        throw new Problem(400, '这段对话的 DeepSeek 配置已失效，请重新选择模型。');
      }
      if ((body.profile !== undefined && (profile.model !== body.profile?.model ||
          profile.effort !== body.profile?.effort ||
          (profile.provider || 'openai') !== (body.profile?.provider || 'openai'))) ||
          (body.permission !== undefined && chat.permission !== body.permission)) throw new Problem(409, '对话设置已变化，请重新连接后确认。');
      if (body.plan !== undefined && typeof body.plan !== 'boolean') throw new Problem(400, '无效的计划模式。');
      if (route === 'compact') {
        if (chat.queue.length) throw new Problem(409, '请先处理排队消息。');
        if (!hasCurrentThread(chat)) throw new Problem(400, '请先用当前模型完成一轮对话。');
        const tail = chat.messages.at(-1);
        // A second click from another tab or an old retry must not pay for
        // a second compaction. Each accepted receipt advances this cursor.
        if (body.after !== (tail.compaction?.requestId || tail.id)) throw new Problem(409, '对话已有更新，请重新连接后确认。');
        preparing.add(chat.id);
        try {
          await hydrate(chat);
          const run = { chat, requestId, compact: true, cwd: workspaceFor(workspace, chat.id), forGpt, memories,
            plan: !!(body.plan || tail.runtime?.plan), status: '正在压缩上下文', canSteer: false,
            approvals: new Map(), controller: new AbortController(), listeners: new Set() };
          tail.compaction = { requestId, status: 'running' };
          chats.put(chat);
          pending.set(chat.id, run);
          watch(res, run);
          run.done = executeCompact(run, agent, chats, pending, sharing);
        } finally { preparing.delete(chat.id); }
        return;
      }
      const next = chat.queue[0];
      if (body.resume ? !next || next.id !== requestId : next) throw new Problem(409, '请先检查暂停的排队消息。');
      const text = next?.text || (typeof body.text === 'string' ? body.text.trim() : '');
      const attachments = body.attachments ?? [];
      if (!Array.isArray(attachments)) throw new Problem(400, '附件格式不正确。');
      if (next && attachments.length) throw new Problem(400, '继续排队消息时不能添加附件。');
      if (!text && !attachments.length) throw new Problem(400, '请先输入消息或添加附件。');
      let draftFrom;
      if (body.continueDraft !== undefined) {
        const tail = chat.messages.at(-1);
        if (next || body.plan || attachments.length || !tail || tail.id !== body.continueDraft ||
            tail.role !== 'assistant' || !['failed','interrupted'].includes(tail.status)) {
          throw new Problem(409, '这段对话已有更新，请检查最新回复。');
        }
        draftFrom = tail.media.some(f => f.draft) ? tail.id : tail.draftFrom;
        if (!draftFrom) throw new Problem(409, '没有可继续的草稿。');
      }
      // In an explicitly shared local folder both turns would compare the
      // same outputs/ snapshot and could deliver each other's files.
      if (workspace.sharedWorkspace && (pending.size || preparing.size)) {
        throw new Problem(429, '另一个对话正在使用这个文件夹，请等它完成后再发送。');
      }
      preparing.add(chat.id);
      try {
        await hydrate(chat);
        const cwd = workspaceFor(workspace, chat.id);
        const { files, rollback } = await prepareAttachments(chats, chat, cwd, attachments);
        if (!chat.messages.length) chat.title = openingTitle(text, files);
        if (next) chat.queue.shift();
        chat.profile = profile;
        const run = { chat, cwd, shared: workspace.sharedWorkspace, forGpt, memories, listeners: new Set(),
          ...appendTurn(chat, requestId, text, files, next ? next.plan : body.plan === true) };
        if (draftFrom) chat.messages.at(-1).draftFrom = draftFrom;
        try { chats.put(chat); }
        catch (error) { await rollback(); throw error; }
        pending.set(chat.id, run);
        watch(res, run);
        run.done = execute(run, agent, chats, pending, sharing);
      } finally { preparing.delete(chat.id); }
    } catch (e) {
      if (res.headersSent) return res.end();
      json(res, e instanceof Problem ? e.status : 500, { error: e instanceof Problem ? e.message : '小蓝服务暂时不可用，请稍后再试。' });
    }
  });
  server.requestTimeout = 30000;
  server.once('listening', () => follow());
  server.on('close', () => {
    closing = true;
    for (const timer of cleanups) clearTimeout(timer);
    cleanups.clear();
    const tasks = [...pending.values()];
    for (const run of tasks) run.controller.abort(Error('interrupted'));
    agent.close();
    Promise.allSettled(tasks.map(run => run.done)).then(() => chats.close());
  });
  server.shutdown = () => {
    for (const run of pending.values()) run.controller.abort(Error('interrupted'));
    server.close();
  };
  return server;
}

// Desktop-launched terminals can have a different PATH from a normal shell.
// Locate the installed Windows package once at local startup. Never search a
// conversation directory for a binary, or replace an explicitly selected CLI.
export function localWindowsCli(env, installed = () => execFileSync(
  path.win32.join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  ['-NoProfile', '-NonInteractive', '-Command',
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-AppxPackage -Name 'OpenAI.Codex' | Where-Object PackageFamilyName -eq 'OpenAI.Codex_2p2nqsd0c76g0' | Select-Object -First 1 -ExpandProperty InstallLocation"],
  { windowsHide: true, timeout: 6000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
), isFile = file => statSync(file, { throwIfNoEntry: false })?.isFile()) {
  if (env.XIAOLAN_CODEX_PATH) return env.XIAOLAN_CODEX_PATH;
  const win = path.win32;
  for (const part of (env.PATH || '').split(';')) {
    const dir = part.trim().replace(/^"|"$/g, '');
    if (!win.isAbsolute(dir)) continue;
    const file = win.join(dir, 'codex.exe');
    try { if (isFile(file)) return file; } catch { /* inaccessible PATH entry */ }
  }
  try {
    const root = installed().trim();
    const file = win.join(root, 'app', 'resources', 'codex.exe');
    if (win.isAbsolute(root) && isFile(file)) return file;
  } catch { /* Desktop app is optional. */ }
  throw Error('未找到 Codex CLI，请安装 Codex 或用 XIAOLAN_CODEX_PATH 指定 codex.exe 的绝对路径。');
}

// The project can be opened through a Windows junction. argv may use the
// alias even though the module URL always points at the resolved directory.
if (import.meta.main ?? (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  const config = configuration(process.env, process.argv.includes('--local'));
  if (config.mode === 'chatgpt' && process.platform === 'win32') config.cli = localWindowsCli(process.env);
  const server = createXiaolanServer(config);
  server.listen(config.port, '127.0.0.1', () => console.log('首页小蓝 http://127.0.0.1:' + config.port + ' · ' + config.model + ' · ' + config.mode));
  process.once('SIGINT', server.shutdown);
  process.once('SIGTERM', server.shutdown);
}
