import { describeAction, displayFilter, toolDetails } from './activity.mjs';

const intent = {
  执行命令: '运行命令并查看结果', 查看目录: '查看目录结构', 读取文件: '读取相关文件',
  搜索文件: '查找需要的文件', 修改文件: '修改相关文件', 查看图片: '查看图片',
  调用工具: '调用工具处理这一步', 协作处理: '分配协作任务', 压缩上下文: '整理上下文',
};

// A turn owns one ordered log. App Server IDs are only correlation keys and are
// never exposed to the browser. Interleaved calls retain their original slots.
export function turnProgress({ emit, config, provider, cwd, media }) {
  const clean = displayFilter(config, cwd);
  const tools = new Map();
  let serial = 0, remaining = 128 * 1024;
  let lastMessage, completed = 0, narrated = false, failed = false;
  const next = () => String(++serial);
  function update(id, text) {
    if (!text) return;
    emit('progress', { id, kind: 'update', text: text.slice(0, 4096) });
    narrated = true;
    completed = 0;
    failed = false;
  }
  function commit(final = false) {
    const part = lastMessage;
    lastMessage = undefined;
    if (!part?.text || part.kind === 'answer') return;
    if (final && part.kind === 'pending') emit('delta', part.text);
    else update(part.id, part.text);
  }
  function message(method, { item, itemId, delta }) {
    if (method === 'item/agentMessage/delta') {
      const part = lastMessage;
      if (!part || (itemId && itemId !== part.key) || !delta) return;
      if (part.kind === 'answer') {
        part.streamed = true;
        emit('delta', delta);
      } else {
        part.text = (part.text + delta).slice(0, 100001);
        if (part.kind === 'pending') emit('previewDelta', delta);
        else if (Date.now() - part.sentAt >= 90) {
          update(part.id, part.text);
          part.sentAt = Date.now();
        }
      }
      return;
    }
    if (item.type !== 'agentMessage') return;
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
      update(part.id, item.text || part.text);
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
  function publish(state, running) {
    const action = describeAction(state.item);
    const extra = toolDetails(state.item, { cwd, media, clean, running, output: state.output, limit: remaining });
    const entry = { ...action, ...extra, id: state.id, running };
    entry.detail = clean(entry.detail);
    if (!running) {
      remaining -= (entry.command?.length || 0) + (entry.output?.length || 0);
      if (!entry.duration && state.started) entry.duration = Math.max(0, Date.now() - state.started);
      completed++;
      failed ||= entry.failed;
    }
    emit('progress', entry);
  }
  function tool(method, { item, itemId, delta, changes, message: status }) {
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
    const action = describeAction(item);
    if (!action) return;
    const start = method === 'item/started';
    const previous = tools.get(item.id);
    if (start || !previous) {
      commit();
      // When no public update was sent, use only observable work to bridge
      // a silent run. No reasoning summaries, invented results or extra model calls.
      if (!narrated || completed >= 4 || failed) {
        const prefix = failed ? '刚才有操作未成功，我接下来会' :
          completed ? '已完成 ' + completed + ' 项操作，接下来我会' : '我先';
        update(next(), prefix + (intent[action.label] || action.label) + '。');
      }
    }
    const state = previous || { id: next(), output: '', sentAt: 0, started: start ? Date.now() : 0 };
    state.item = { ...state.item, ...item };
    if (start) {
      tools.set(item.id, state);
      emit('status', '正在' + action.label);
    } else {
      clearTimeout(state.flush);
      tools.delete(item.id);
    }
    publish(state, start);
    if (!start) emit('status', tools.size ? '正在执行工具' : '正在处理');
  }
  function dispose() {
    for (const state of tools.values()) clearTimeout(state.flush);
    tools.clear();
  }
  return { message, tool, finish: () => commit(true), boundary: () => commit(), dispose };
}
