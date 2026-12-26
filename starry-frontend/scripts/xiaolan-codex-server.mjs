/**
 * 首页小蓝专用网关。只绑定回环地址。正式环境由站点反向代理鉴权，
 * 课程的教学脚本、模型、进度和作品库都不经过这里。
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, timingSafeEqual } from 'node:crypto';
import { HomeAgent, userError } from './xiaolan/agent.mjs';
import { Chats, Problem, id, normalizeUpload, validId } from './xiaolan/storage.mjs';
import { hasEncoder } from './xiaolan/scene.mjs';
import { decodeDocument, placeUpload, removeWorkspace, trackWorkspace, workspaceFor } from './xiaolan/workspace.mjs';
import { decide, waitForDecision } from './xiaolan/approvals.mjs';

const localOrigins = ['127.0.0.1', 'localhost'].flatMap(host =>
  [5173, 4173].map(port => 'http://' + host + ':' + port));
const allowedRoutes = new Set(['sessions', 'turns', 'interrupt', 'steer', 'watch', 'remove', 'approve']);
const prefix = '/api/xiaolan/';
const sha = value => createHash('sha256').update(value).digest();
const cookieName = 'starry_home_v1';
const MAX_BODY = 12 * 1024 * 1024;
// Codex can spend several minutes using browser, shell and file tools on one
// request. Keep the gateway alive long enough for a real task to finish.
const MAX_TURN_MS = 45 * 60 * 1000;
const permissions = new Set(['ask', 'approve', 'full']);

export function configuration(env = process.env, local = false) {
  const mode = local ? 'chatgpt' : 'api';
  const production = env.NODE_ENV === 'production';
  const key = local ? undefined : env.XIAOLAN_API_KEY || env.OPENAI_API_KEY;
  if (production && local) throw Error('生产环境禁止桌面登录。');
  if (!local && !key) throw Error('请在服务端配置 XIAOLAN_API_KEY。本机个人验收可运行 npm run xiaolan:local。');
  const model = env.XIAOLAN_CODEX_MODEL || 'gpt-6.3-astra';
  const reasoning = env.XIAOLAN_CODEX_REASONING || 'max';
  const imageModel = env.XIAOLAN_IMAGE_MODEL || 'gpt-image-2.6-sunburst';
  if (!/^gpt-\d[\w.-]*$/.test(model) || !['low', 'medium', 'high', 'max'].includes(reasoning) ||
      !/^gpt-image-\d[\w.-]*$/.test(imageModel)) throw Error('仅支持 GPT 模型和 low、medium、high、max 推理强度。');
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
  const root = env.XIAOLAN_DATA_DIR || path.join(env.LOCALAPPDATA || os.homedir(), '.starry', 'xiaolan');
  const dir = path.resolve(root, mode);
  const workspace = path.resolve(env.XIAOLAN_WORKSPACE || path.join(dir, 'work'));
  const encoder = env.XIAOLAN_FFMPEG || 'ffmpeg';
  return {
    cli: env.XIAOLAN_CODEX_PATH || 'codex', dir, workspace, sharedWorkspace: local && Boolean(env.XIAOLAN_WORKSPACE),
    key, mode, model, reasoning, imageModel, secret, workerUser,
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
  const tooBig = new Problem(413, '内容过大，请缩小图片后再试。');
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
function snapshot(chat, active) {
  return { sessionId: chat.id, title: chat.title, messages: chat.messages, requestId: active?.requestId,
    approvals: active ? [...active.approvals.values()].map(a => a.view) : [],
    status: active?.status, canSteer: Boolean(active?.canSteer), permission: chat.permission || 'full' };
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

async function execute(active, agent, chats, pending) {
  const { controller, chat, listeners, cwd, shared } = active;
  const reply = chat.messages.at(-1);
  const started = reply.startedAt || Date.now();
  const timeout = setTimeout(() => controller.abort(Error('timeout')), MAX_TURN_MS);
  const broadcast = (type, data) => {
    for (const res of listeners) sse(res, type, data);
  };
  let lastFlush = Date.now();
  const emit = (type, value) => {
    if (controller.signal.aborted) return;
    if (type === 'delta') {
      if (reply.text.length + value.length > 100000) return controller.abort(Error('output_limit'));
      reply.text += value;
      if (Date.now() - lastFlush > 3000) { chats.put(chat); lastFlush = Date.now(); }
    } else if (type === 'status') active.status = value;
    else if (type === 'canSteer') active.canSteer = value;
    else if (type === 'runtime') {
      reply.runtime = value;
      chats.put(chat);
      lastFlush = Date.now();
    }
    else if (type === 'progress') {
      (reply.progress ??= []).push(value);
      if (reply.progress.length > 60) reply.progress.shift();
      if (Date.now() - lastFlush > 3000) { chats.put(chat); lastFlush = Date.now(); }
    } else if (type === 'resolved') {
      for (const item of active.approvals.values()) if (item.requestId === value) item.finish('decline');
      return;
    }
    broadcast(type, value);
  };
  const publish = async (bytes, kind, title, dimensions, signal, draft) => {
    signal.throwIfAborted();
    const file = await chats.save(chat.id, bytes, kind, title, dimensions);
    if (signal.aborted || pending.get(chat.id) !== active) {
      await chats.discard(chat.id, file);
      throw signal.reason || Error('interrupted');
    }
    if (draft) file.draft = true;
    reply.media.push(file);
    chats.put(chat);
    broadcast('media', file);
  };
  const save = (bytes, kind, title, dimensions) => publish(bytes, kind, title, dimensions, controller.signal, false);
  let collect;
  try {
    collect = await trackWorkspace(cwd, shared);
    await agent.run({
      id: chat.id, messages: chat.messages.slice(0, -1), permission: chat.permission || 'full', cwd, emit, signal: controller.signal,
      onApproval: request => waitForDecision(active, request, broadcast),
      load: file => chats.load(chat.id, file),
      save,
    });
    controller.signal.throwIfAborted();
    const finishFiles = collect;
    collect = null;
    if (await finishFiles(save, controller.signal)) reply.note = '部分文件未附上，请检查工作区。';
    controller.signal.throwIfAborted();
    if (!reply.text.trim() && !reply.media.length) throw Error('empty');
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
    if (collect && reply.status === 'failed') {
      const snapshotSignal = AbortSignal.timeout(5000);
      try {
        const omitted = await collect((bytes, kind, title, dimensions) =>
          publish(bytes, kind, title, dimensions, snapshotSignal, true), snapshotSignal);
        if (omitted) reply.note += ' 部分草稿仍在工作区。';
      } catch { reply.note += ' 请在工作区检查未完成的文件。'; }
    }
  } finally {
    clearTimeout(timeout);
    reply.durationMs = Date.now() - started;
    for (const item of active.approvals.values()) item.finish('decline');
    active.approvals.clear();
    pending.delete(chat.id);
    try { chats.put(chat); } catch { reply.note = '本地保存失败，刷新前请先复制内容或下载作品。'; }
    broadcast('done', snapshot(chat));
    for (const res of listeners) res.end();
  }
}

export function createXiaolanServer(config = configuration(), agent = new HomeAgent(config)) {
  const chats = new Chats(config.dir);
  const pending = new Map();
  const preparing = new Set();
  const starts = new Map();
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', config.secret ? 'same-origin' : 'same-site');
    try {
      const owner = authorize(req, res, config);
      if (!owner) { res.writeHead(204); return res.end(); }
      const url = new URL(req.url, 'http://127.0.0.1');
      const route = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : '';
      const media = /^media\/([^/]+)\/([^/]+)$/.exec(route);
      if (media && ['HEAD', 'GET'].includes(req.method)) {
        return await chats.serve(req, res, owner, media[1], media[2], url.searchParams.has('download'));
      }
      if (route === 'health' && req.method === 'GET') {
        try { await (agent.ready ? agent.ready() : agent.client.ready()); } catch (e) { throw new Problem(503, userError(e)); }
        return json(res, 200, { ok: true, model: config.model, reasoning: config.reasoning, mode: config.mode,
          workspace: config.mode === 'chatgpt' ? config.workspace : undefined, permissions: [...permissions], video: Boolean(config.ffmpeg) });
      }
      if (req.method !== 'POST' || !allowedRoutes.has(route)) throw new Problem(404, '接口不存在。');
      const body = await readBody(req, route === 'turns' ? MAX_BODY : route === 'steer' || route === 'approve' ? 32000 : 1024);
      if (route === 'sessions') {
        if (body.permission !== undefined && !permissions.has(body.permission)) throw new Problem(400, '权限模式无效。');
        const history = chats.list(owner);
        const sessionId = body.new ? null : body.sessionId || history[0]?.id;
        const existing = sessionId ? chats.get(owner, sessionId) : null;
        if (body.permission !== undefined && sessionId && (pending.has(sessionId) || preparing.has(sessionId))) {
          throw new Problem(409, '生成期间不能切换权限模式。');
        }
        // Wait for the requested permission profile, without starting a
        // full-access process for a workspace-write session.
        const selected = body.permission || existing?.permission || 'full';
        try { await (agent.ready ? agent.ready(selected) : agent.client.ready()); }
        catch (error) { throw new Problem(503, userError(error)); }
        // A running turn may have ended while the child was starting.
        const chat = sessionId ? chats.get(owner, sessionId) : chats.create(owner);
        const active = pending.get(chat.id);
        if (body.permission !== undefined) {
          if (active || preparing.has(chat.id)) throw new Problem(409, '生成期间不能切换权限模式。');
          chat.permission = body.permission;
          chats.put(chat);
        }
        return json(res, 200, { ...snapshot(active?.chat || chat, active), history: history.filter(r => !r.running || pending.has(r.id)), video: Boolean(config.ffmpeg) });
      }
      const chat = chats.get(owner, body.sessionId);
      const active = pending.get(chat.id);
      if (route === 'remove') {
        if (preparing.has(chat.id) || active || chat.running) throw new Problem(409, '请先停止生成。');
        preparing.add(chat.id);
        try {
          agent.release(chat.id);
          await removeWorkspace(config, chat.id);
          chats.remove(owner, chat.id);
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
        if (active?.requestId === requestId) active.controller.abort(Error('interrupted'));
        return json(res, 200, { ok: true, stopped: active?.requestId === requestId });
      }
      if (route === 'steer') {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!validId(body.id) || !text || text.length > 8000) throw new Problem(400, '请补充 1 到 8000 字。');
        const original = chat.messages.find(m => m.id === requestId && m.role === 'user');
        if (original?.additions?.some(a => a.id === body.id)) return json(res, 200, { ok: true });
        const late = new Problem(409, '本轮已经开始制作或结束，请把补充内容作为下一条消息发送。');
        if (!active?.canSteer || active.requestId !== requestId || active.steering || active.controller.signal.aborted) throw late;
        const target = active.chat.messages.at(-2);
        if ((target.additions?.length || 0) >= 5) throw new Problem(429, '请等这次回复结束后继续。');
        active.steering = true;
        try {
          await agent.steer(chat.id, body.id, text);
          if (pending.get(chat.id) !== active) throw late;
          (target.additions ??= []).push({ id: body.id, text });
          chats.put(active.chat);
          for (const stream of active.listeners) sse(stream, 'snapshot', snapshot(active.chat, active));
          return json(res, 200, { ok: true });
        } catch { throw late; }
        finally { active.steering = false; }
      }
      if (active?.requestId === requestId) return watch(res, active);
      if (chat.messages.some(m => m.id === requestId)) return terminal(res, chat);
      if (route === 'watch') throw new Problem(404, '这条消息尚未送达。');
      if (active || preparing.has(chat.id)) throw new Problem(409, '小蓝正在回复上一条消息。');
      if (chat.messages.length >= 160) throw new Problem(409, '这段对话已满，请开启新对话。');
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const attachments = body.attachments || [];
      if (!Array.isArray(attachments) || attachments.length > 1) throw new Problem(400, '每次可以添加一个附件。');
      if (!text && !attachments.length) throw new Problem(400, '请先输入消息或添加附件。');
      if (text.length > 8000) throw new Problem(400, '消息请控制在 8000 字内。');
      const now = Date.now();
      for (const [key, times] of starts) if (times.at(-1) < now - 60000) starts.delete(key);
      const recent = (starts.get(owner) || []).filter(ts => ts > now - 60000);
      if (recent.length >= 16 || pending.size + preparing.size >= 4) throw new Problem(429, '小蓝有点忙，请稍后再试。');
      preparing.add(chat.id);
      try {
        const cwd = workspaceFor(config, chat.id);
        const files = [];
        if (attachments[0]?.mediaName !== undefined) {
          // Reusing a work must preserve its original pixels without a browser
          // round trip. Only accept existing stills from this exact conversation.
          const file = chat.messages.flatMap(message => message.media).find(m => m.name === attachments[0].mediaName);
          if (!file || !['upload', 'image', 'vector','attachment'].includes(file.kind) || attachments[0].dataUrl !== undefined) {
            throw new Problem(400, '请从本次对话中选择一张图片。');
          }
          if (file.kind === 'attachment') {
            const { bytes } = await chats.load(chat.id, file);
            files.push({ ...file, relativePath: await placeUpload(cwd, file.title, bytes) });
          } else files.push({ ...file, kind: 'upload' });
        } else if (attachments[0]?.filename !== undefined) {
          const { filename, dataUrl } = attachments[0];
          let bytes;
          try { bytes = decodeDocument(filename, dataUrl); }
          catch { throw new Problem(400, '请上传受支持的文件，大小不超过 8 MB。'); }
          const relativePath = await placeUpload(cwd, filename, bytes);
          files.push(await chats.save(chat.id, bytes, 'attachment', filename, { relativePath }));
        } else if (attachments.length) {
          const bytes = await normalizeUpload(attachments[0]?.dataUrl);
          files.push(await chats.save(chat.id, bytes, 'upload', '上传的图片'));
        }
        if (!chat.messages.length) chat.title = [...(text || attachments[0]?.filename || '看图聊聊').replace(/\s+/g, ' ')].slice(0, 32).join('');
        chat.messages.push({ id: requestId, role: 'user', text, media: files },
          { id: id(), role: 'assistant', text: '', media: [], status: 'running', startedAt: Date.now() });
        chats.put(chat);
        starts.set(owner, [...recent, now]);
        const run = { requestId, chat, cwd, shared: config.sharedWorkspace, status: '正在连接小蓝',
          listeners: new Set(), approvals: new Map(), controller: new AbortController() };
        pending.set(chat.id, run);
        watch(res, run);
        run.done = execute(run, agent, chats, pending);
      } finally { preparing.delete(chat.id); }
    } catch (e) {
      if (res.headersSent) return res.end();
      json(res, e instanceof Problem ? e.status : 500, { error: e instanceof Problem ? e.message : '小蓝服务暂时不可用，请稍后再试。' });
    }
  });
  server.requestTimeout = 30000;
  server.on('close', () => {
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = configuration(process.env, process.argv.includes('--local'));
  const server = createXiaolanServer(config);
  server.listen(config.port, '127.0.0.1', () => console.log('首页小蓝 http://127.0.0.1:' + config.port + ' · ' + config.model + ' · ' + config.mode));
  process.once('SIGINT', server.shutdown);
  process.once('SIGTERM', server.shutdown);
}
