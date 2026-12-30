import { describeAction, displayFilter, planSteps, publicProgressTitle, publicSummaryTitle, publicTitle, splitDeepSeekProgress, toolDetails } from './activity.mjs';
import { deepSeekTitle } from './deepseek-title.mjs';

// A turn owns one ordered log. App Server IDs are only correlation keys and are
// never exposed to the browser. Interleaved calls retain their original slots.
export function turnProgress({ emit, config, provider, cwd, media, task, signal }) {
  const clean = displayFilter(config, cwd);
  const tools = new Map();
  const finished = new Set();
  const waiting = provider === 'deepseek' ? '等待 DeepSeek 回复' : '等待模型回复';
  let serial = 0, remaining = 128 * 1024;
  let lastMessage, disposed = false;
  let needsAnswer = false, blocked = false, awaitingProgress = false;
  let checklist, checkpoint, successfulAction = false;
  const next = () => String(++serial);
  // Keep just one ephemeral heading. Consecutive sections can arrive in the
  // same item, with or without summaryPartAdded for index zero.
  let section, title = '';
  let captionRequest;
  function fillMissingTitle(action) {
    if (provider !== 'deepseek' || !config.deepseek?.baseUrl || !task || !signal || signal.aborted ||
        title || captionRequest || blocked || action.failed) return;
    // One optional request per *web* turn, including any continuation.
    // Never wait for it or let a late result replace the main stream.
    captionRequest = new AbortController();
    const pending = AbortSignal.any([signal, captionRequest.signal, AbortSignal.timeout(5000)]);
    deepSeekTitle(config.deepseek, task, action.label, clean, pending).then(value => {
      if (value && !pending.aborted && !disposed && !title && !blocked) showTitle(value);
    }).catch(() => {}); // The normal live tool receipt remains available.
  }
  function showTitle(value) {
    captionRequest?.abort();
    if (title === value) return;
    title = value;
    emit('liveTitle', value);
  }
  function clearTitle(hold = false) {
    if (section) finished.add(section.id);
    section = undefined;
    if (hold) captionRequest?.abort();
    else showTitle('');
  }
  function summary(method, { item, itemId, summaryIndex, delta }) {
    const id = item?.id || itemId;
    if (disposed || !id || finished.has(id)) return;
    if (method === 'item/started') {
      if (section?.id === id) return;
      if (!tools.size && !title) emit('status', '正在思考');
      if (section) finished.add(section.id);
      section = { id, index: -1 };
      return;
    }
    // Some compatible gateways put long free-form text into summary fields.
    // DeepSeek is allowed through the same bounded public-heading filter.
    if (!['openai', 'deepseek'].includes(provider) || tools.size || (section && section.id !== id)) return;
    if (method === 'item/completed') {
      const parts = item.summary;
      if (Array.isArray(parts) && parts.length > (section?.index ?? -1)) {
        const caption = publicSummaryTitle(parts.at(-1), clean);
        if (caption) showTitle(caption);
      }
      finished.add(id);
      section = undefined;
      return;
    }
    if (!Number.isSafeInteger(summaryIndex) || summaryIndex < 0 || summaryIndex < (section?.index ?? -1)) return;
    if (!section || summaryIndex > section.index) section = { id, index: summaryIndex, prefix: '' };
    if (method !== 'item/reasoning/summaryTextDelta' || typeof delta !== 'string' || section.prefix == null) return;
    const prefix = section.prefix + delta.slice(0, 160 - section.prefix.length);
    const caption = publicSummaryTitle(prefix, clean);
    if (caption) showTitle(caption);
    // Stop buffering as soon as the heading closes or the prefix is not a heading.
    section.prefix = caption || prefix.length >= 160 || /[\r\n]/.test(prefix) ||
      !/^[ \t]*(?:\*?$|\*\*)/.test(prefix) ? null : prefix;
  }
  // DeepSeek may omit phase, so the next tool (or turn end) decides whether
  // this message is progress or the answer. Only the answer uses the original.
  function setText(part, text, streaming = false) {
    part.text = text;
    if (provider !== 'deepseek') {
      part.body = text;
      return;
    }
    const { heading, body, tagged } = splitDeepSeekProgress(text, streaming);
    part.tagged = tagged;
    part.body = body;
    if (heading !== part.heading || (!heading && title && body)) {
      part.heading = heading;
      // A standalone Markdown strong span can be the entire final answer.
      // Only a tag or a known commentary phase is unambiguous while streaming.
      if (tagged || part.kind === 'update') showTitle(publicTitle(heading, clean));
      else if (body) showTitle('');
    }
  }
  function update(part) {
    if (!part.body) return;
    emit('progress', { id: part.id, kind: 'update', text: part.body.slice(0, 4096), updatedAt: Date.now(),
      ...(part.heading && { titleSeparated: true }) });
  }
  function progressTitle(part) {
    if (provider !== 'deepseek') return;
    if (part.heading) return showTitle(publicTitle(part.heading, clean));
    if (title || !part.body) return;
    const caption = publicProgressTitle(part.body, clean);
    if (caption) showTitle(caption);
  }
  function commit(final = false, followedByTool = false) {
    const part = lastMessage;
    lastMessage = undefined;
    if (!part?.text || part.kind === 'answer') return;
    if (final && part.kind === 'pending' && !part.tagged) emit('delta', part.text);
    else {
      if (followedByTool) progressTitle(part);
      update(part);
    }
  }
  function message(method, { item, itemId, delta }) {
    if (disposed) return;
    if (method === 'item/agentMessage/delta') {
      const part = lastMessage;
      if (!part || (itemId && itemId !== part.key) || !delta) return;
      if (part.kind === 'answer') {
        part.streamed = true;
        emit('delta', delta);
      } else {
        const sent = part.body.length;
        // Once body text starts, later chunks cannot change the first line.
        if (sent) {
          part.text += delta;
          part.body = part.heading ? part.body + delta : part.text;
        } else setText(part, part.text + delta, true);
        if (part.kind === 'pending') {
          const visible = sent ? delta : part.body;
          if (visible) emit('previewDelta', visible);
        } else if (part.body && Date.now() - part.sentAt >= 90) {
          update(part);
          part.sentAt = Date.now();
        }
      }
      return;
    }
    if (item?.type !== 'agentMessage' || (item.id && finished.has(item.id))) return;
    // Only public agent messages can create narrative entries. Tool events
    // supply their own status and never speak on behalf of the model.
    if (method === 'item/completed' && item.id) finished.add(item.id);
    const commentary = item.phase === 'commentary' || item.delivery === 'async';
    if (item.delivery === 'async' || item.questions?.length) blocked = true;
    if (method === 'item/started' || !lastMessage || lastMessage.key !== item.id) {
      commit();
      // Wait for a complete prefix before swapping titles. An empty start
      // event should not flash the generic waiting label between two steps.
      clearTitle(provider === 'deepseek');
      // A compatible provider may omit phase or label every message final.
      // Stream those immediately, then classify by the next action boundary.
      const kind = commentary ? 'update' :
        item.phase === 'final_answer' && provider === 'openai' ? 'answer' : 'pending';
      lastMessage = { key: item.id, id: next(), kind, text: '', body: '', sentAt: 0 };
    }
    if (method !== 'item/completed') return;
    const part = lastMessage;
    if (part.kind === 'answer') {
      if (!part.streamed && item.text) emit('delta', item.text);
      lastMessage = undefined;
      return;
    }
    const hadPreview = !!part.body;
    setText(part, item.text || part.text);
    // Only explicit progress can prove that the last message isn't a final
    // answer. Unmarked prose and ordinary Markdown answers are never replayed.
    if (/[?？]\s*$/u.test(part.body)) blocked = true;
    // Empty trailing frames don't satisfy an earlier successful tool.
    if (part.text.trim()) {
      needsAnswer = !!(part.tagged || commentary || part.kind === 'update');
      if (needsAnswer && part.body.trim()) awaitingProgress = false;
    }
    if (commentary || part.kind === 'update') {
      if (item.delivery !== 'async' && !item.questions?.length) progressTitle(part);
      update(part);
      lastMessage = undefined;
      const questions = item.questions?.slice(0, 5).map(q => ({
        title: q.title.slice(0, 500), options: (q.options || []).slice(0, 8).map(o => o.slice(0, 240)),
      }));
      if (questions?.length) emit('questions', questions);
    } else if (!hadPreview && part.body) emit('previewDelta', part.body);
  }
  // Native update_plan has no normal tool item. It still closes the preceding
  // progress message and does not, by itself, deliver a final answer.
  function steps(plan) {
    if (disposed || !Array.isArray(plan)) return;
    const rows = planSteps(plan, clean);
    // Malformed updates must not erase a previously saved plan.
    if (plan.length && !rows.length) return;
    checklist = rows;
    if (provider !== 'deepseek') clearTitle();
    commit(false, true);
    needsAnswer = true;
    emit('steps', rows);
  }
  function publish(state, running, action = describeAction(state.item)) {
    const extra = toolDetails(state.item, { cwd, media, clean, running, output: state.output, limit: remaining });
    const entry = { ...action, ...extra, id: state.id, running, updatedAt: Date.now() };
    entry.detail = clean(entry.detail);
    if (!running) {
      remaining -= (entry.command?.length || 0) + (entry.output?.length || 0);
      if (!entry.duration && state.started) entry.duration = Math.max(0, Date.now() - state.started);
    }
    emit('progress', entry);
    if (!running && (entry.failed || action.failed || state.item.error)) {
      // A nonzero exit alone never starts a new turn. A later explicit
      // progress message may still show that DeepSeek has more work to do.
      const item = state.item;
      if (item.type === 'commandExecution' && Number.isInteger(item.exitCode) && item.exitCode > 0 &&
          (!item.status || item.status === 'failed' || item.status === 'completed') && !item.error && !item.failure) {
        awaitingProgress = true;
      } else blocked = true;
      captionRequest?.abort();
    } else if (!running && state.item.type !== 'contextCompaction') {
      successfulAction = true;
    }
  }
  function tool(method, { item, itemId, delta, changes, message: status }) {
    if (disposed) return;
    if (!item) {
      const state = tools.get(itemId);
      if (!state) return;
      if (method === 'item/commandExecution/outputDelta' && state.item.type === 'commandExecution') {
        if (typeof delta !== 'string' || state.output.length >= 32768) return;
        state.output = (state.output + delta).slice(0, 32768);
        if (!delta.includes('\n')) return;
      } else if (method === 'item/fileChange/patchUpdated' && state.item.type === 'fileChange') {
        state.item = { ...state.item, changes };
      } else if (method === 'item/mcpToolCall/progress' && state.item.type === 'mcpToolCall') {
        state.output = status;
      } else return;
      const send = () => {
        state.flush = undefined;
        state.sentAt = Date.now();
        publish(state, true);
      };
      // Send the last chunk in a burst even if the command then waits for input.
      if (state.flush) return;
      const wait = 100 - (Date.now() - state.sentAt);
      if (wait > 0) state.flush = setTimeout(send, wait);
      else send();
      return;
    }
    const start = method === 'item/started';
    if ((!start && method !== 'item/completed') || (item.id && finished.has(item.id))) return;
    const previous = tools.get(item.id);
    const merged = { ...previous?.item, ...item };
    if (merged.type === 'commandExecution' && !item.command && previous?.item.command) {
      merged.command = previous.item.command;
    }
    // A completion may omit fields already sent at start or in output deltas.
    if (!start && !item.status && merged.status === 'inProgress') delete merged.status;
    if (!start && merged.type === 'commandExecution' && !merged.aggregatedOutput && previous?.output) {
      merged.aggregatedOutput = previous.output;
    }
    const action = describeAction(merged);
    if (!action) return;
    if (merged.type === 'contextCompaction') {
      if (start) clearTitle();
      if (merged.error || (!start && merged.status && merged.status !== 'completed')) action.failed = true;
      emit('canSteer', !start);
    }
    if (!previous && merged.type !== 'contextCompaction') {
      if (provider !== 'deepseek') clearTitle();
      commit(false, true);
      needsAnswer = true;
    }
    const state = previous || { id: next(), output: '', sentAt: 0, started: start ? Date.now() : 0 };
    state.item = merged;
    if (start) {
      tools.set(item.id, state);
      emit('status', '正在' + action.label);
    } else {
      clearTimeout(state.flush);
      tools.delete(item.id);
      if (item.id) finished.add(item.id);
    }
    publish(state, start, action);
    if (!previous && merged.type !== 'contextCompaction') fillMissingTitle(action);
    if (!start) emit('status', tools.size ? '正在执行工具' : waiting);
  }
  function dispose() {
    if (disposed) return;
    clearTitle();
    disposed = true;
    for (const state of tools.values()) clearTimeout(state.flush);
    tools.clear();
    finished.clear();
    lastMessage = undefined;
  }
  function finish() {
    commit(true);
    dispose();
  }
  const hasActiveStep = () => !!checklist?.some(row => row.status === 'inProgress');
  return { message, summary, steps, tool, finish, dispose, hasActiveStep,
    boundary() { blocked = true; clearTitle(); commit(); },
    // Delegation closes the progress paragraph, but unlike a proposal it
    // still needs an answer after the children have reported their results.
    delegated() { clearTitle(); commit(); needsAnswer = true; },
    continueIfNeeded() {
      if (provider !== 'deepseek' || disposed || blocked || awaitingProgress || tools.size || !needsAnswer) return false;
      if (lastMessage?.kind === 'pending' && !lastMessage.tagged && lastMessage.text.trim()) return false;
      if (checkpoint) {
        // At most one additional handoff. Require a successful action and a
        // new check on the same list, with no previously checked item lost.
        if (!successfulAction || checklist?.length !== checkpoint.length ||
            !checkpoint.every((row, i) => row.step === checklist[i].step &&
              (row.status !== 'completed' || checklist[i].status === 'completed')) ||
            !checkpoint.some((row, i) => row.status !== 'completed' && checklist[i].status === 'completed')) return false;
        blocked = true;
      } else if (hasActiveStep()) {
        checkpoint = checklist;
      } else blocked = true;
      successfulAction = needsAnswer = false;
      commit();
      // Item IDs are scoped to each native turn. Keep the public sequence
      // and heading, but allow the new turn to start numbering items at 1.
      finished.clear();
      section = undefined;
      return true;
    },
  };
}
