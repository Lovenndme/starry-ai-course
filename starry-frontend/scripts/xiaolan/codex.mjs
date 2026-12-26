import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';

const allowedEnvironment = /^(userprofile|localappdata|appdata|home|homedrive|homepath|path|pathext|systemroot|windir|comspec|temp|tmp|https?_proxy|no_proxy|all_proxy|programfiles|programdata|username|lang|lc_all|ssl_cert_file)$/i;
const config = [
  // Native Codex tools remain enabled. The selected permission mode is the
  // boundary for file, command, browser and network operations.
  'check_for_update_on_startup=false', 'analytics.enabled=false', 'notify=[]', 'feedback.enabled=false',
];
const permissionModes = {
  ask: { sandbox: 'workspace-write', approvalPolicy: 'on-request', reviewer: 'user' },
  approve: { sandbox: 'workspace-write', approvalPolicy: 'on-request', reviewer: 'auto_review' },
  full: { sandbox: 'danger-full-access', approvalPolicy: 'never', reviewer: 'user' },
};
export function permissionConfig(value) {
  if (!Object.hasOwn(permissionModes, value)) throw Error('invalid_permission');
  return permissionModes[value];
}

const approvalMethods = new Set(['item/commandExecution/requestApproval', 'item/fileChange/requestApproval',
  'item/permissions/requestApproval', 'item/tool/requestUserInput', 'mcpServer/elicitation/request']);

// Only return the exact permission set requested by this turn. Auto-review
// runs inside Codex. A request it forwards to the UI still needs a decision.
function approvalResponse(method, params, choice) {
  const accepted = choice === 'accept' || choice?.decision === 'accept';
  if (method === 'item/permissions/requestApproval') {
    return { permissions: accepted ? params.permissions : {}, scope: 'turn' };
  }
  if (method === 'item/tool/requestUserInput') {
    const questions = params.questions || [];
    const answers = accepted ? Object.fromEntries(questions.map((q, index) =>
      [q.id, { answers: [String(choice.answers?.[index] || '')] }])) : {};
    return { answers };
  }
  if (method === 'mcpServer/elicitation/request') {
    if (!accepted || params.mode !== 'form') return { action: 'decline', content: null };
    const fields = Object.entries(params.requestedSchema?.properties || {});
    const content = Object.fromEntries(fields.flatMap(([key, field], index) => {
      const value = choice.answers?.[index];
      if (!value) return [];
      if (field.type === 'boolean') return [[key, value === 'true']];
      if (['integer','number'].includes(field.type)) return [[key, Number(value)]];
      return [[key, value]];
    }));
    return { action: 'accept', content };
  }
  return { decision: accepted ? 'accept' : 'decline' };
}

// Never load the developer's environment into the web agent. No personal auth in project mode.
export async function launchOptions({ cli, dir, mode, key, reasoning = 'max', workspace, permission = 'full' }) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => allowedEnvironment.test(k)));
  env.RUST_LOG = 'error';
  const cwd = path.resolve(workspace || path.join(dir, 'work'));
  await mkdir(cwd, { recursive: true, mode: 0o700 });
  const args = ['app-server', '--listen', 'stdio://', '--log-dir', path.join(dir, 'runtime')];
  const access = permissionConfig(permission);
  const flags = [...config, 'model_reasoning_effort="' + reasoning + '"',
    'sandbox_mode="' + access.sandbox + '"', 'approval_policy="' + access.approvalPolicy + '"',
    'approvals_reviewer="' + access.reviewer + '"'];
  if (mode === 'api') {
    if (!key) throw Error('missing_project_key');
    env.CODEX_HOME = path.join(dir, 'codex-home');
    await mkdir(env.CODEX_HOME, { recursive: true, mode: 0o700 });
    env.OPENAI_API_KEY = key;
    // An environment-backed Responses provider. No desktop sign-in or copy of auth.json.
    flags.push('model_provider="starry_openai"', 'model_providers.starry_openai.name="OpenAI"',
      'model_providers.starry_openai.base_url="https://api.openai.com/v1"',
      'model_providers.starry_openai.env_key="OPENAI_API_KEY"', 'model_providers.starry_openai.wire_api="responses"',
      'model_providers.starry_openai.supports_websockets=false',
      'shell_environment_policy.exclude=["OPENAI_API_KEY","XIAOLAN_*"]');
  } else {
    args.push('--forced-login-method', 'chatgpt');
    flags.push('model_provider="openai"');
  }
  return { args: [...args, ...flags.flatMap(value => ['-c', value])], env, cwd };
}

export class CodexClient {
  constructor(options) {
    this.options = options;
    this.pending = new Map();
    this.threads = new Map();
    this.serial = 0;
    this.epoch = 0;
  }

  async ready() {
    if (!this.starting) {
      this.starting = this.connect().catch(error => {
        this.close();
        throw error;
      });
    }
    return this.starting;
  }

  async connect(launch = launchOptions(this.options)) {
    const { cli, mode } = this.options;
    const { args, env, cwd } = await launch;
    this.cwd = cwd;
    const child = this.child = spawn(cli, args, { cwd, env, windowsHide: true, stdio: 'pipe' });
    child.stderr.resume(); // Never forward provider diagnostics (may contain user data).
    const close = () => { if (this.child === child) this.close(); };
    child.once('error', close);
    child.once('exit', close);
    child.stdin.on('error', close);
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on('line', line => {
      if (child !== this.child || !line.trim()) return;
      try { this.receive(JSON.parse(line)); } catch { close(); }
    });
    await this.rpc('initialize', {
      clientInfo: { name: 'starry_xiaolan', title: '星启 · 小蓝', version: '1.0.0' },
      capabilities: { experimentalApi: true },
    });
    this.send({ method: 'initialized', params: {} });
    if (mode === 'chatgpt') {
      const { account } = await this.rpc('account/read', { refreshToken: false });
      if (account?.type !== 'chatgpt') throw Error('local_login');
    }
    this.epoch++;
  }

  close() {
    const child = this.child;
    this.child = null;
    this.starting = null;
    if (child) {
      child.stdin.end();
      setTimeout(() => { if (child.exitCode === null) child.kill(); }, 900).unref();
    }
    const error = Error('disconnected');
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
    for (const active of this.threads.values()) active.finish(error);
    this.threads.clear();
  }

  send(message) {
    if (!this.child || this.child.stdin.destroyed) throw Error('disconnected');
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }

  rpc(method, params = {}, timeout = 25000) {
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error('rpc_timeout'));
      }, timeout);
      const clean = fn => value => { clearTimeout(timer); this.pending.delete(id); fn(value); };
      const request = { resolve: clean(resolve), reject: clean(reject) };
      this.pending.set(id, request);
      try { this.send({ id, method, params }); } catch (error) { request.reject(error); }
    });
  }

  receive({ id, method, params, result, error }) {
    if (!method) {
      const request = this.pending.get(id);
      if (error) request?.reject(Error(error.message || 'rpc_error'));
      else request?.resolve(result);
      return;
    }
    const active = this.threads.get(params?.threadId);
    if (id != null) {
      const child = this.child;
      const respond = body => {
        if (this.child && child === this.child) this.send({ id, ...body });
      };
      const valid = () => active && active === this.threads.get(params.threadId) && !active.signal.aborted &&
        (!active.turnId || !params.turnId || active.turnId === params.turnId);
      if (approvalMethods.has(method)) {
        Promise.resolve().then(() => valid() && active.onApproval?.({ kind: method, params, requestId: id }))
          .catch(() => 'decline')
          .then(choice => respond({ result: approvalResponse(method, params, valid() && choice) }))
          .catch(() => {});
        return;
      }
      if (method !== 'item/tool/call' || !valid() || !active.tool) {
        respond({ error: { code: -32601, message: 'Not allowed' } });
        return;
      }
      const answer = (success, text) => respond({ result: { success, contentItems: [{ type: 'inputText', text }] } });
      Promise.resolve().then(() => active.tool(params.tool, params.arguments))
        .then(text => answer(true, text), () => answer(false, '处理失败，本次未生成作品。'))
        .catch(() => {});
      return;
    }
    if (!active) return;
    const turnId = params.turnId || params.turn?.id;
    if (active.turnId && turnId && active.turnId !== turnId) return;
    if (method === 'turn/started') active.started(turnId);
    else if (method === 'turn/completed') {
      const turn = params.turn;
      if (turn.status === 'completed') active.finish();
      else active.finish(Error(turn.status === 'interrupted' ? 'interrupted' : (turn.error?.message || 'turn_failed')));
    } else if (method === 'error' && !params.willRetry) {
      active.finish(Error(params.error?.message || 'turn_failed'));
    } else if (method === 'item/started' || method === 'item/completed' || method === 'item/agentMessage/delta' ||
        method === 'model/rerouted' || method === 'serverRequest/resolved' ||
        method === 'item/autoApprovalReview/started' || method === 'item/autoApprovalReview/completed') {
      try { active.onEvent(method, params); } catch (e) { active.finish(e); }
    }
  }

  async startThread({ instructions, tools, nativeImage = false, permission = this.options.permission || 'full', cwd = this.cwd, onReady }) {
    await this.ready();
    if (nativeImage && this.options.mode !== 'chatgpt') throw Error('local_only');
    const access = permissionConfig(permission);
    // Keep Codex's built-in instructions, execution environment and tool set.
    // Code Mode exposes the additional tools inside functions.exec.
    const result = await this.rpc('thread/start', {
      model: this.options.model, modelProvider: this.options.mode === 'api' ? 'starry_openai' : 'openai',
      ephemeral: true, cwd: cwd || this.cwd, approvalPolicy: access.approvalPolicy, approvalsReviewer: access.reviewer,
      sandbox: access.sandbox,
      developerInstructions: instructions,
      ...(tools?.length ? { dynamicTools: tools } : {}),
    });
    const { thread, model, reasoningEffort, sandbox, approvalPolicy, approvalsReviewer } = result;
    if (!thread?.id) throw Error('thread_unavailable');
    if (model !== this.options.model || (reasoningEffort && reasoningEffort !== (this.options.reasoning || 'max'))) {
      this.release(thread.id);
      throw Error('model_mismatch');
    }
    if (sandbox?.type !== (permission === 'full' ? 'dangerFullAccess' : 'workspaceWrite') ||
        approvalPolicy !== access.approvalPolicy || approvalsReviewer !== access.reviewer) {
      this.release(thread.id);
      throw Error('permission_mismatch');
    }
    onReady?.({ model, effort: reasoningEffort, sandbox: sandbox.type, reviewer: approvalsReviewer });
    return thread.id;
  }

  release(threadId) {
    if (threadId && this.child) this.rpc('thread/unsubscribe', { threadId }, 8000).catch(() => {});
  }

  async steer(threadId, messageId, text) {
    const active = this.threads.get(threadId);
    if (!active?.turnId || active.signal.aborted) throw Error('too_late');
    const { turnId } = await this.rpc('turn/steer', {
      threadId, expectedTurnId: active.turnId, clientUserMessageId: messageId, input: [{ type: 'text', text }],
    }, 8000);
    if (turnId !== active.turnId) throw Error('too_late');
  }

  async run(threadId, input, { signal, tool, onEvent, onStart, onApproval, effort = this.options.reasoning || 'max', permission = this.options.permission || 'full', cwd = this.cwd }) {
    signal.throwIfAborted();
    const access = permissionConfig(permission);
    if (this.threads.has(threadId)) throw Error('busy');
    // Notifications, including interruptions, may be delivered before the RPC result.
    const { promise, resolve, reject } = Promise.withResolvers();
    let cancelSent = false;
    const interrupt = () => {
      if (cancelSent || !active.turnId) return;
      cancelSent = true;
      this.rpc('turn/interrupt', { threadId, turnId: active.turnId }, 6000).catch(() => {});
    };
    const aborted = () => {
      interrupt();
      active.finish(signal.reason || Error('interrupted'));
    };
    const active = {
      signal, tool, onEvent, onApproval,
      started: id => {
        const first = !active.turnId;
        active.turnId = id;
        if (signal.aborted) interrupt();
        else if (first && this.threads.get(threadId) === active) onStart?.();
      },
      finish: error => {
        if (this.threads.get(threadId) !== active) return;
        this.threads.delete(threadId);
        signal.removeEventListener('abort', aborted);
        if (error) reject(error);
        else resolve();
      },
    };
    this.threads.set(threadId, active);
    signal.addEventListener('abort', aborted, { once: true });
    const sandboxPolicy = access.sandbox === 'workspace-write'
      ? { type: 'workspaceWrite', writableRoots: [cwd], networkAccess: false }
      : { type: 'dangerFullAccess' };
    this.rpc('turn/start', { threadId, input, effort, approvalPolicy: access.approvalPolicy,
      approvalsReviewer: access.reviewer, sandboxPolicy })
      .then(({ turn }) => active.started(turn.id)).catch(active.finish);
    return promise;
  }
}
