import { describeAction, displayFilter, publicSummarySentence, publicSummaryTitle, toolDetails } from './activity.mjs';

// A turn owns one ordered log. App Server IDs are only correlation keys and are
// never exposed to the browser. Interleaved calls retain their original slots.
export function turnProgress({ emit, config, provider, cwd, media }) {
  const clean = displayFilter(config, cwd);
  const tools = new Map();
  const finished = new Set();
  const waiting = provider === 'deepseek' ? '等待 DeepSeek 回复' : '等待模型回复';
  let serial = 0, remaining = 128 * 1024;
  let lastMessage, disposed = false;
  const next = () => String(++serial);
  // Keep just one ephemeral heading. Consecutive sections can arrive in the
  // same item, with or without summaryPartAdded for index zero.
  let section, title = '';
  function showTitle(value) {
    if (title === value) return;
    title = value;
    emit('liveTitle', value);
  }
  function clearTitle() {
    if (section) finished.add(section.id);
    section = undefined;
    showTitle('');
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
        const caption = publicSummaryTitle(parts.at(-1), clean) ||
          (provider === 'deepseek' && publicSummarySentence(parts.at(-1), clean));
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
    const caption = publicSummaryTitle(prefix, clean) ||
      (provider === 'deepseek' && publicSummarySentence(prefix, clean));
    if (caption) showTitle(caption);
    // Stop buffering as soon as the heading closes or the prefix is not a heading.
    section.prefix = caption || prefix.length >= 160 || /[\r\n]/.test(prefix) ||
      !/^[ \t]*(?:\*?$|\*\*)/.test(prefix) ? null : prefix;
  }
  function update(id, text) {
    if (!text) return;
    emit('progress', { id, kind: 'update', text: text.slice(0, 4096), updatedAt: Date.now() });
  }
  function commit(final = false) {
    const part = lastMessage;
    lastMessage = undefined;
    if (!part?.text || part.kind === 'answer') return;
    if (final && part.kind === 'pending') emit('delta', part.text);
    else update(part.id, part.text);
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
        part.text = (part.text + delta).slice(0, 100001);
        if (provider === 'deepseek' && (part.kind === 'update' || part.kind === 'pending')) {
          const caption = publicSummaryTitle(part.text, clean);
          if (caption) showTitle(caption);
        }
        if (part.kind === 'pending') emit('previewDelta', delta);
        else if (Date.now() - part.sentAt >= 90) {
          update(part.id, part.text);
          part.sentAt = Date.now();
        }
      }
      return;
    }
    if (item?.type !== 'agentMessage' || (item.id && finished.has(item.id))) return;
    const carriedTitle = provider === 'deepseek' && title &&
      publicSummaryTitle(item.text || '', clean) === title;
    if (!carriedTitle) clearTitle();
    // Only public agent messages can create narrative entries. Tool events
    // supply their own status and never speak on behalf of the model.
    if (method === 'item/completed' && item.id) finished.add(item.id);
    const commentary = item.phase === 'commentary' || item.delivery === 'async';
    if (method === 'item/started' || !lastMessage || lastMessage.key !== item.id) {
      commit();
      // A compatible provider may omit phase or label every message final.
      // Stream those immediately, then classify by the next action boundary.
      const kind = commentary ? 'update' :
        item.phase === 'final_answer' && provider === 'openai' ? 'answer' : 'pending';
      lastMessage = { key: item.id, id: next(), kind, text: '', sentAt: 0 };
    }
    if (method !== 'item/completed') return;
    const part = lastMessage;
    if (part.kind === 'answer') {
      if (!part.streamed && item.text) emit('delta', item.text);
      lastMessage = undefined;
      return;
    }
    if (commentary || part.kind === 'update') {
      let visible = item.text || part.text;
      if (provider === 'deepseek') {
        const caption = publicSummaryTitle(visible, clean);
        if (caption) {
          showTitle(caption);
          visible = visible.replace(/^[ \t]*\*\*[^*\r\n]{1,120}\*\*[ \t]*(?:[:：—-][ \t]*)?/u, '').trim();
        }
      }
      update(part.id, visible);
      lastMessage = undefined;
      const questions = item.questions?.slice(0, 5).map(q => ({
        title: q.title.slice(0, 500), options: (q.options || []).slice(0, 8).map(o => o.slice(0, 240)),
      }));
      if (questions?.length) emit('questions', questions);
    } else {
      if (!part.text && item.text) emit('previewDelta', item.text);
      part.text = item.text || part.text;
    }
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
    // Completion can omit the command, status or aggregate. Keep all available
    // evidence for the guard, independently of the smaller public log budget.
    if (!start && !item.status && merged.status === 'inProgress') delete merged.status;
    if (!start && merged.type === 'commandExecution' && !merged.aggregatedOutput && previous?.output) {
      merged.aggregatedOutput = previous.output;
    }
    const action = describeAction(merged);
    if (!action) return;
    if (!previous) {
      if (provider !== 'deepseek') clearTitle();
      commit();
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
    if (!start) {
      emit('status', tools.size ? '正在执行工具' : waiting);
      return merged;
    }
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
  return { message, summary, tool, finish, boundary() { clearTitle(); commit(); }, dispose };
}
