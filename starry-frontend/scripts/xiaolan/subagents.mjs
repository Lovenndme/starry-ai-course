import { randomBytes } from 'node:crypto';
import { describeAction, displayFilter, planSteps, publicSummaryTitle, splitDeepSeekProgress, toolDetails } from './activity.mjs';

const token = () => randomBytes(20).toString('hex');
const working = new Set(['starting', 'running', 'waiting', 'stopping']);
const finalState = { completed: 'completed', interrupted: 'interrupted', errored: 'failed', failed: 'failed' };
const limit = (text, size) => text.length <= size ? text : text.slice(0, size) + '…';

// A child belongs to one live web request. Never take a native ID, path, or a
// parent selection from the browser. Only the public projection survives it.
export class Subagents {
  constructor({ client, root, signal, emit, config, cwd, model, requestId, onApproval, members = new Map() }) {
    this.client = client;
    this.root = root;
    this.signal = signal;
    this.emit = emit;
    this.cwd = cwd;
    this.model = model;
    this.requestId = requestId;
    this.clean = displayFilter(config, cwd);
    this.onApproval = onApproval;
    this.children = new Map();
    this.members = members;
    this.receipts = new Map();
    this.abort = () => this.cancel();
    signal.addEventListener('abort', this.abort, { once: true });
  }

  text(raw, size = 1200) {
    if (typeof raw !== 'string') return '';
    const safe = this.clean(raw.slice(0, 32768)).replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '[编号]');
    return limit(safe.trim(), size);
  }

  publish(child) {
    if (this.disposed) return;
    const row = child.row;
    this.emit('subagent', { ...row });
    this.wake?.();
  }

  log(child, entry) {
    const row = child.row;
    const activity = [...row.activity];
    const idx = entry.id ? activity.findIndex(step => step.id === entry.id) : -1;
    if (idx >= 0) activity[idx] = { ...activity[idx], ...entry };
    else activity.push({ at: Date.now(), ...entry });
    if (activity.length > 60) { activity.shift(); row.truncated = true; }
    row.activity = activity;
  }

  // A later turn can wake an existing native agent without a new spawn.
  // Bind only a verified member of this same live chat, never a history row.
  returning(tid, turnId) {
    const member = this.members.get(tid);
    if (!member || !turnId || member.lastTurn === turnId || this.cancelled || this.disposed) return;
    const child = this.attach(member.sender, tid, { agentPath: member.path, model: member.model });
    if (child && member.lastTurn) child.past = new Set([member.lastTurn]);
    return child;
  }

  attach(sender, tid, item) {
    if (!tid || typeof tid !== 'string' || tid === this.root || this.disposed) return;
    const parent = this.children.get(sender);
    if (sender !== this.root && !parent) return;
    let child = this.children.get(tid);
    if (child) return child.sender === sender ? child : undefined;
    if (this.client.subagents.has(tid) || this.client.threads.has(tid)) return;
    const path = typeof item.agentPath === 'string' ? item.agentPath : undefined;
    const name = this.text(path?.split('/').at(-1), 56);
    // v2 assignment messages are private. Use its public task name, plan
    // and updates, never the raw function call or an encrypted argument.
    const task = item.type === 'collabAgentToolCall' ? this.text(item.prompt, 4000) : '';
    const row = {
      id: token(), name: name || '子智能体 ' + (this.children.size + 1), task,
      ...(name && { taskName: name.replaceAll('_', ' ') }),
      model: this.text(item.model || this.model, 90), status: 'starting', startedAt: Date.now(), activity: [],
      ...(parent && { parentId: parent.row.id }),
    };
    child = { tid, sender, path, row, team: this, signal: this.signal, calls: new Map(), requests: new Set() };
    this.children.set(tid, child);
    this.client.subagents.set(tid, child);
    this.publish(child);
    // No polling of the user's history. The native thread supplies the
    // nickname and whether this particular agent accepts direct input.
    this.client.rpc('thread/read', { threadId: tid, includeTurns: false }, 5000).then(({ thread }) => {
      const origin = thread?.source?.subAgent?.thread_spawn;
      if (this.disposed || thread?.id !== tid || (thread.parentThreadId || origin?.parent_thread_id) !== sender) return;
      child.verified = true;
      child.path ||= origin?.agent_path;
      child.direct = thread.canAcceptDirectInput === true;
      row.name = this.text(thread.agentNickname || origin?.agent_nickname, 56) || row.name;
      row.role = this.text(thread.agentRole, 60) || undefined;
      row.model = this.text(thread.model, 90) || row.model;
      if (!row.task && !child.path && item.tool === 'spawnAgent') row.task = this.text(thread.preview, 4000);
      this.members.set(tid, { sender, path: child.path, model: row.model, lastTurn: child.turnId });
      this.controls(child);
      this.publish(child);
    }).catch(() => {});
    return child;
  }

  controls(child) {
    const row = child.row;
    delete row.channel;
    delete row.canStop;
    if (!working.has(row.status) || row.status === 'stopping' || !child.turnId || this.cancelled) return;
    row.canStop = true;
    if (row.status === 'waiting' || !child.verified) return;
    if (child.direct) row.channel = 'direct';
    else if (!this.ended && /^\/root(?:\/[a-z0-9_]+)+$/i.test(child.path)) row.channel = 'relay';
  }

  // v1 returns collabAgentToolCall and v2 returns subAgentActivity. A tool
  // finishing successfully only means it was dispatched, not that work ended.
  notice(sender, method, item) {
    if (!item || this.disposed) return;
    if (item.type === 'subAgentActivity') {
      if (method !== 'item/started' && method !== 'item/completed') return;
      const child = item.kind === 'started' ? this.attach(sender, item.agentThreadId, item)
        : this.children.get(item.agentThreadId);
      if (!child || sender !== child.sender) return;
      if (item.kind === 'interrupted') this.finish(child, 'interrupted');
      if (item.kind === 'completed' && working.has(child.row.status)) this.reconcile(child);
      return;
    }
    if (item.type !== 'collabAgentToolCall' || item.senderThreadId !== sender) return;
    for (const tid of item.receiverThreadIds || []) {
      const child = item.tool === 'spawnAgent' && item.status === 'completed'
        ? this.attach(sender, tid, item) : this.children.get(tid);
      if (!child || child.sender !== sender) continue;
      const state = item.agentsStates?.[tid];
      if (!state || method !== 'item/completed') continue;
      const status = finalState[state.status];
      if (status) this.finish(child, status, state.message);
      else if (state.status === 'shutdown' && working.has(child.row.status)) this.finish(child, 'interrupted');
      else if (state.status === 'notFound' && working.has(child.row.status)) this.finish(child, 'unknown');
    }
  }

  event(child, method, params) {
    const { row } = child;
    const { item, turn, status } = params;
    const turnId = params.turnId || turn?.id;
    if (this.disposed) return;
    if (method === 'turn/started' && turnId) {
      if (child.turnId === turnId || child.past?.has(turnId)) return;
      if (child.turnId) (child.past ??= new Set()).add(child.turnId);
      clearTimeout(child.timer);
      child.timer = undefined;
      delete child.stopRequested;
      delete child.hidden;
      if (row.result) this.log(child, { kind: 'update', text: row.result });
      delete row.endedAt;
      delete row.retrying;
      delete row.result;
      delete row.reason;
      delete row.steps;
      child.turnId = turnId;
      const member = this.members.get(child.tid);
      if (member) member.lastTurn = turnId;
      row.status = 'running';
      this.controls(child);
      this.publish(child);
      if (this.cancelled) void this.stop(child).catch(() => {});
      if (this.ended) this.reconcile(child);
      return;
    }
    if (turnId && child.turnId && child.turnId !== turnId) return;
    if (method === 'serverRequest/resolved') {
      if (child.requests.delete(params.requestId)) this.emit('resolved', params.requestId);
      return;
    }
    if (method === 'turn/completed') {
      this.finish(child, finalState[turn.status] || 'failed', turn.error?.message);
      return;
    }
    if (!working.has(row.status)) return;
    if (method === 'error') {
      if (!params.willRetry) return this.finish(child, 'failed', params.error?.message);
      // A transient provider error is not a task failure. Do not expose its
      // diagnostic body or start a second job while Codex is reconnecting.
      if (!row.retrying && row.status === 'running') {
        row.retrying = true;
        this.publish(child);
      }
      return;
    }
    if (row.retrying && (method === 'turn/plan/updated' || method.startsWith('item/'))) {
      delete row.retrying;
      this.publish(child);
    }
    if (method === 'thread/status/changed') {
      if (status?.type === 'systemError') return this.finish(child, 'failed');
      if (status?.type === 'notLoaded') this.reconcile(child);
      return;
    }
    if (method === 'turn/plan/updated') {
      const steps = planSteps(params.plan, value => this.text(value));
      if ((!steps.length && params.plan?.length !== 0) || (steps.length === row.steps?.length &&
          steps.every((s, i) => s.step === row.steps[i].step && s.status === row.steps[i].status))) return;
      row.steps = steps;
      this.publish(child);
      return;
    }
    if (!item || !['item/started', 'item/completed'].includes(method)) return;
    if (item.type === 'collabAgentToolCall' || item.type === 'subAgentActivity') {
      return this.notice(child.tid, method, item);
    }
    const done = method === 'item/completed';
    if (item.type === 'reasoning') {
      const caption = done && publicSummaryTitle(item.summary?.at(-1), this.clean);
      if (caption) { row.caption = caption; this.publish(child); }
      return;
    }
    if (item.type === 'agentMessage') {
      if (!done || !item.text || item.delivery === 'async') return;
      if (item.display && item.display.mode !== 'show') {
        child.hidden = true;
        return;
      }
      const { body, heading, tagged } = splitDeepSeekProgress(this.text(item.text, 8000));
      if (item.phase === 'commentary' || tagged) {
        if (heading) row.caption = heading;
        if (body) this.log(child, { kind: 'update', text: limit(body, 1200) });
      } else row.result = this.text(item.text, 8000);
      this.publish(child);
      return;
    }
    if (item.type === 'userMessage' && done && !row.task && !child.path) {
      row.task = this.text(item.content?.filter(p => p.type === 'text').map(p => p.text).join('\n'), 4000);
      this.publish(child);
      return;
    }
    const action = describeAction(item);
    if (!action) return;
    if (row.result) { this.log(child, { kind: 'update', text: limit(row.result, 1200) }); delete row.result; }
    const key = child.calls.get(item.id) || token();
    if (done) child.calls.delete(item.id);
    else child.calls.set(item.id, key);
    const details = toolDetails(item, { cwd: this.cwd, media: [], clean: this.clean, running: !done, limit: 1200 });
    this.log(child, { kind: 'tool', id: key, label: action.label, detail: this.text(details.detail || action.detail, 150),
      failed: !!(action.failed || details.failed), running: !done, reason: this.text(details.reason, 180),
      command: this.text(details.command, 500), exitCode: details.exitCode });
    delete row.caption;
    this.publish(child);
  }

  finish(child, status, message) {
    const { row } = child;
    if (this.disposed) return;
    if (!working.has(row.status) && row.status !== 'unknown' &&
        !(status === 'completed' && row.status === status && !row.result && message)) return;
    if (status === 'completed' && !row.result && !child.hidden && message) row.result = this.text(message, 8000);
    if (status === 'failed' && message) row.reason = this.text(message, 360);
    // A later closeAgent/shutdown must not erase an already delivered result.
    if (working.has(row.status) || row.status === 'unknown') {
      clearTimeout(child.timer);
      child.timer = undefined;
      if (status === 'interrupted' && child.stopRequested && child.stopRequested === child.turnId) this.notifyStop(child);
      row.status = status;
      row.endedAt = Date.now();
      delete row.retrying;
      delete row.caption;
      this.controls(child);
      row.activity = row.activity.map(step => step.running ? { ...step, running: false, stopped: true } : step);
      for (const key of child.requests) this.emit('resolved', key);
      child.requests.clear();
      child.calls.clear();
    }
    this.publish(child);
  }

  async approval(child, request) {
    if (!this.onApproval || !child.turnId || this.cancelled || child.row.status === 'stopping') return 'decline';
    child.requests.add(request.requestId);
    child.row.status = 'waiting';
    this.controls(child);
    this.publish(child);
    child.waiting = (child.waiting || 0) + 1;
    try { return await this.onApproval({ ...request, agentName: child.row.name }); }
    finally {
      child.waiting--;
      if (!child.waiting && child.row.status === 'waiting') {
        child.row.status = 'running';
        this.controls(child);
        this.publish(child);
      }
    }
  }

  // A native turn/interrupt stops exactly one child. It need not deliver
  // anything to a parent blocked in wait_agent. Notify the same live parent
  // after confirmation, so it can finish without re-spawning a cancelled task.
  notifyStop(child) {
    if (this.cancelled || this.disposed || this.ended || !this.client.threads.has(this.root)) return;
    const label = child.path && /^\/root(?:\/[a-z0-9_]+)+$/i.test(child.path) ? child.path : child.row.name;
    (this.stopped ??= new Set()).add(label);
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = undefined;
      if (this.cancelled || this.disposed || this.ended) return;
      const names = JSON.stringify([...this.stopped]);
      this.stopped.clear();
      this.client.steer(this.root, token(), '我已在侧栏停止了子任务 ' + names +
        '。无需再等待、重启或代做这些任务。其余任务照常，结束后请汇总。').catch(() => {});
    }, 60);
  }

  async stop(child) {
    const turnId = child.turnId;
    if (!turnId || !working.has(child.row.status) || child.row.status === 'stopping') throw Error('too_late');
    const previous = child.row.status;
    child.stopRequested = turnId;
    child.row.status = 'stopping';
    this.controls(child);
    this.publish(child);
    try {
      await this.client.rpc('turn/interrupt', { threadId: child.tid, turnId }, 6000);
      if (child.turnId === turnId && child.row.status === 'stopping') this.reconcile(child, 1500);
    } catch (error) {
      if (child.turnId === turnId && child.row.status === 'stopping') {
        delete child.stopRequested;
        child.row.status = previous;
        this.controls(child);
        this.publish(child);
      }
      throw error;
    }
  }

  async manage({ action, agentId, text, id }) {
    if (this.disposed || this.cancelled || this.signal.aborted) throw Error('too_late');
    const children = [...this.children.values()];
    if (action === 'stopAll') {
      const active = children.filter(c => c.row.canStop);
      if (!active.length) throw Error('too_late');
      const outcomes = await Promise.allSettled(active.map(c => this.stop(c)));
      return { stopped: outcomes.filter(v => v.status === 'fulfilled').length, requested: active.length };
    }
    const child = children.find(c => c.row.id === agentId);
    if (!child) throw Error('too_late');
    if (action === 'stop') { await this.stop(child); return {}; }
    if (action !== 'message') throw Error('invalid');
    const receipt = this.receipts.get(id);
    if (receipt) {
      if (receipt.agentId !== agentId || receipt.text !== text) throw Error('too_late');
      return receipt.sent;
    }
    const { row, turnId } = child;
    const channel = row.channel;
    if (!channel) throw Error('too_late');
    const sent = (async () => {
      if (channel === 'direct') {
        const accepted = await this.client.rpc('turn/steer', { threadId: child.tid, expectedTurnId: turnId,
          clientUserMessageId: id, input: [{ type: 'text', text }] }, 8000);
        if (accepted.turnId !== turnId) throw Error('too_late');
      } else {
        await this.client.steer(this.root, id, '请仅向仍在执行的子智能体 ' + child.path +
          ' 用 send_message 转达这条补充。若它已结束，请勿重启，告诉我即可。\n' + text);
      }
      this.log(child, { kind: channel, text: this.text(text) });
      this.publish(child);
      return { channel };
    })();
    this.receipts.set(id, { agentId, text, sent });
    return sent;
  }

  // Native turn/completed is authoritative. A lifecycle item can precede it,
  // or the primary turn may already have closed. Query only that known child.
  reconcile(child, delay = 180) {
    if (child.timer || this.disposed || !working.has(child.row.status)) return;
    const tid = child.turnId;
    child.timer = setTimeout(async () => {
      child.timer = null;
      const current = () => !this.disposed && working.has(child.row.status) && tid === child.turnId;
      if (!current()) return;
      try {
        const { data } = await this.client.rpc('thread/turns/list', { threadId: child.tid, sortDirection: 'desc',
          itemsView: 'summary', deferImages: true, limit: 1 }, 5000);
        const last = data[0];
        if (!current()) return;
        if (tid && last?.id !== tid) return this.finish(child, 'unknown');
        if (finalState[last?.status]) {
          const answer = last.items?.findLast(i => i.type === 'agentMessage' && i.phase !== 'commentary' &&
            (!i.display || i.display.mode === 'show') && i.delivery !== 'async');
          this.finish(child, finalState[last.status], last.error?.message || answer?.text);
        } else if (last?.status === 'inProgress') {
          if (!tid) this.event(child, 'turn/started', { turn: last });
          if (this.ended || child.row.status === 'stopping') this.reconcile(child, 2500);
        } else this.finish(child, 'unknown');
      } catch { if (current()) this.finish(child, 'unknown'); }
    }, delay);
  }

  cancel() {
    if (this.cancelled) return;
    this.cancelled = true;
    for (const child of this.children.values()) {
      if (child.row.canStop) void this.stop(child).catch(() => {});
    }
    this.wake?.();
  }

  async cancelAndWait() {
    this.cancel();
    // Main turn cancellation returns before the child terminal events. Give
    // them a short opportunity to arrive, then preserve an unconfirmed state.
    const until = Date.now() + 2200;
    while ([...this.children.values()].some(c => working.has(c.row.status)) && Date.now() < until) {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, until - Date.now());
        this.wake = () => { clearTimeout(timer); resolve(); };
      });
    }
    this.wake = undefined;
  }

  // Only a normally finished, confirmed team can request a missing digest.
  // Bound the input independently of the size of a child's public history.
  outcomes() {
    const rows = [...this.children.values()].map(c => c.row);
    if (!rows.length || this.cancelled || rows.some(row =>
      !['completed', 'interrupted', 'failed'].includes(row.status))) return;
    const budget = Math.min(2400, Math.floor(12000 / rows.length));
    return rows.map(row => ({
      name: row.name, task: row.taskName, status: row.status,
      result: limit(row.result || row.reason || '', budget),
    }));
  }

  async settle() {
    this.ended = true;
    const active = () => [...this.children.values()].filter(c => working.has(c.row.status));
    for (const child of active()) {
      this.controls(child);
      this.publish(child);
      this.reconcile(child);
    }
    while (!this.cancelled && active().length) {
      await new Promise(resolve => { this.wake = resolve; });
    }
    this.wake = undefined;
  }

  dispose() {
    this.signal.removeEventListener('abort', this.abort);
    for (const child of this.children.values()) {
      clearTimeout(child.timer);
      if (working.has(child.row.status)) this.finish(child, 'unknown');
      if (this.client.subagents.get(child.tid) === child) this.client.subagents.delete(child.tid);
    }
    clearTimeout(this.notifyTimer);
    this.disposed = true;
    this.receipts.clear();
    this.wake?.();
  }
}
