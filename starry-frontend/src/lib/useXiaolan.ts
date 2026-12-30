import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChatError, approve, changeQueue, findSessions, forkSession, interrupt, openSession, receiveTurn, removeSession, requestId, restoreVersion, reviseSession, steerTurn,
  type Change, type Chat, type ChatEvent, type HistoryItem, type ModelChoice, type PermissionMode, type Profile, type Progress, type Turn, type Upload,
} from './xiaolan';
import { keepWhileAway, takeBack } from './xiaolanAway';
import { withAdded } from './xiaolanFiles';
import { addSent, dropSent, moveDraft, settle, standIn } from './xiaolanPending';

function updateProgress(previous: Progress[] = [], item: Progress) {
  const index = typeof item !== 'string' && item.id
    ? previous.findIndex(entry => typeof entry !== 'string' && entry.id === item.id) : -1;
  if (index < 0) return [...previous, item].slice(-256);
  const next = previous.slice();
  next[index] = item;
  return next;
}

const KEY = 'starry.home.chat.v1';
function remember(id?: string) {
  try { if (id) sessionStorage.setItem(KEY, id); return sessionStorage.getItem(KEY) || undefined; }
  catch { return undefined; }
}
function failure(e: unknown) {
  return e instanceof ChatError ? e.message : '暂时没有连接到小蓝，请重新连接。';
}

// Outlives the window. Reopening it, or going back to a chat, shows the last copy while the gateway answers.
const seen = {
  shown: { sessionId: '', title: '', messages: [], pending: 'unknown' } as Chat,
  chats: new Map<string, Chat>(), history: [] as HistoryItem[], video: false, sharing: false, models: [] as ModelChoice[],
};
// So does what a refresh left behind.
const back = takeBack();
Object.assign(seen, back.copy);
/** What is typed and not sent, by chat. */
export const { drafts } = back;
keepWhileAway(() => [drafts, { ...seen, chats: undefined }]);

export function useXiaolan(first?: string) {
  const [chat, setChat] = useState(() => standIn(seen.shown, first || remember(), false, seen));
  /** Counts chats picked in this window. A new chat keeps its number when it gets its id. */
  const [visit, setVisit] = useState(0);
  const [history, setHistory] = useState(seen.history);
  const [video, setVideo] = useState(seen.video);
  const [sharing, setSharing] = useState(seen.sharing);
  const [models, setModels] = useState(seen.models);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // One stream can carry multiple queued turns. A delayed interrupt response
  // for the previous turn must not disable the new turn's Stop control.
  const [stoppingId, setStoppingId] = useState<string>();
  const stopping = !!stoppingId && stoppingId === chat?.requestId;
  const [steering, setSteering] = useState(false);
  const [lost, setLost] = useState(false);
  const [forking, setForking] = useState<string>();
  const forkLock = useRef(false);
  const connecting = (!!chat.pending || !!forking) && !lost;
  const approval = chat?.approvals?.[0];
  const connection = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const queuing = useRef(false);
  useLayoutEffect(() => {
    Object.assign(seen, { shown: chat, history, video, sharing, models });
    if (chat.pending) return;
    seen.chats.delete(chat.sessionId);
    seen.chats.set(chat.sessionId, chat);
    if (seen.chats.size > 12) seen.chats.delete(seen.chats.keys().next().value!);
  }, [chat, history, video, sharing, models]);
  const watchingOther = history.some(row => row.running && row.id !== chat?.sessionId);
  useEffect(() => {
    if (!watchingOther) return;
    const controller = new AbortController();
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const rows = await findSessions('', controller.signal);
        if (controller.signal.aborted) return;
        const byId = new Map(rows.map(row => [row.id, row]));
        setHistory(prev => prev.map(row => row.id === chat?.sessionId ? row : byId.get(row.id) ?? row));
      } catch { /* A failed background refresh must not interrupt the foreground stream. */ }
    };
    const timer = window.setInterval(refresh, 6000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [watchingOther, chat?.sessionId]);

  const stream = useCallback(async (turn: Turn, controller: AbortController, watch: boolean) => {
    const { signal } = controller;
    let buffered = '';
    let preview = '';
    let proposal = '';
    let timer: number | undefined;
    const flush = () => {
      timer = undefined;
      if ((!buffered && !preview && !proposal) || signal.aborted) return;
      const text = buffered, plan = proposal, partial = preview;
      buffered = '';
      preview = '';
      proposal = '';
      setChat(c => {
        if (!c?.requestId) return c;
        const messages = [...c.messages];
        const last = messages[messages.length - 1];
        messages[messages.length - 1] = { ...last, text: last.text + text,
          preview: text ? undefined : partial ? (last.preview || '') + partial : last.preview,
          ...(plan && { proposal: (last.proposal || '') + plan }) };
        return { ...c, messages, status: '' };
      });
    };
    const update = (event: ChatEvent) => {
      if (signal.aborted) return;
      if (event.type === 'snapshot' || event.type === 'done') {
        buffered = '';
        preview = '';
        proposal = '';
        const item = event.data;
        settle(drafts, item);
        setChat(item);
        setHistory(items => [{ id: item.sessionId, title: item.title, updated: Date.now(), running: Number(!!item.requestId),
          pinned: item.pinned, archived: item.archived },
          ...items.filter(h => h.id !== item.sessionId)]);
      } else if (event.type === 'delta' || event.type === 'proposalDelta' || event.type === 'previewDelta') {
        if (event.type === 'delta') { preview = ''; buffered += event.data; }
        else if (event.type === 'previewDelta') preview += event.data;
        else proposal += event.data;
        timer ??= window.setTimeout(flush, 45);
      } else if (event.type === 'queue') {
        setChat(c => c && ({ ...c, queue: event.data }));
      } else if (event.type === 'metadata') {
        setChat(c => c && ({ ...c, title: event.data.title, pinned: event.data.pinned, archived: event.data.archived }));
        setHistory(items => items.map(row => row.id === event.data.id ? event.data : row));
      } else if (event.type === 'status' || event.type === 'liveTitle' || event.type === 'live') {
        setChat(c => c && ({ ...c, [event.type]: event.data }));
      } else if (event.type === 'canSteer') {
        setChat(c => c && ({ ...c, canSteer: event.data }));
      } else if (event.type === 'media' || event.type === 'runtime' || event.type === 'progress' || event.type === 'usage' ||
        event.type === 'questions' || event.type === 'steps' || event.type === 'subagent' || event.type === 'proposal') {
        if (event.type === 'proposal') proposal = '';
        const committed = event.type === 'progress' && typeof event.data !== 'string' && event.data.kind === 'update';
        if (committed) preview = '';
        setChat(c => {
          if (!c) return c;
          const messages = c.messages.slice();
          const last = messages[messages.length - 1];
          if (event.type === 'subagent') {
            if (last?.role !== 'assistant' || last.status !== 'running') return c;
            const agents = last.agents?.slice() ?? [];
            const index = agents.findIndex(a => a.id === event.data.id);
            agents[index < 0 ? agents.length : index] = event.data;
            messages[messages.length - 1] = { ...last, agents };
            return { ...c, messages };
          }
          messages[messages.length - 1] = event.type === 'media' ? { ...last, media: [...last.media, event.data] }
            : event.type === 'progress' ? { ...last, preview: committed ? undefined : last.preview,
                progress: updateProgress(last.progress, event.data) }
            : { ...last, [event.type]: event.data };
          return { ...c, messages };
        });
      } else if (event.type === 'approval') {
        setChat(c => c && ({ ...c, approvals: [...(c.approvals || []), event.data] }));
      } else if (event.type === 'approvalClosed') {
        setChat(c => c && ({ ...c, approvals: c.approvals?.filter(a => a.approvalId !== event.data) }));
      }
    };
    setBusy(true);
    try {
      await receiveTurn(turn, watch, signal, update);
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof ChatError && e.status && e.status < 500) {
        if (!watch && !turn.after) {
          // Turned down before it began. The text goes back into the composer.
          settle(drafts, { sessionId: turn.sessionId, messages: [] });
          setChat(dropSent);
        }
        setError(e.message);
        if (e.status === 404 || e.status === 409) setLost(true);
        return;
      }
      // Only reattach to an existing turn. A broken network connection must never
      // submit a second paid generation or silently drop the original input.
      setChat(c => c && ({ ...c, status: '正在恢复连接' }));
      try {
        await receiveTurn({ requestId: turn.requestId, sessionId: turn.sessionId }, true, signal, update);
      } catch {
        if (signal.aborted) return;
        setChat(c => ({ ...c, status: '连接已断开' }));
        setError(failure(e));
        setLost(true);
      }
    } finally {
      window.clearTimeout(timer);
      if (!signal.aborted) {
        flush();
        setBusy(false);
        setStoppingId(undefined);
        locked.current = false;
      }
    }
  }, []);

  const select = useCallback(async (id?: string, fresh = false, permission?: PermissionMode, profile?: Profile) => {
    connection.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    connection.current = controller;
    const { shown } = seen;
    const next = standIn(shown, id, fresh, seen);
    setForking(undefined);
    const changed = fresh ? undefined : permission ? { permission } : profile && { profile };
    if (fresh || next.sessionId !== shown.sessionId) setVisit(n => n + 1);
    setChat(changed ? { ...next, ...changed, pending: 'saving' } : next);
    setError('');
    setLost(false);
    setBusy(false);
    setStoppingId(undefined);
    setSteering(false);
    locked.current = true;
    try {
      let session;
      // Give up on a chat nobody waits for any more, but never on a changed setting.
      try { session = await openSession(id, fresh, permission, profile, changed ? undefined : signal); }
      catch (e) {
        if (!(e instanceof ChatError) || e.status !== 404 || !id) throw e;
        seen.chats.delete(id);
        session = await openSession(undefined, false, undefined, undefined, signal);
      }
      if (signal.aborted) return;
      remember(session.sessionId);
      moveDraft(drafts, next.sessionId, session.sessionId);
      settle(drafts, session);
      setChat(session);
      setHistory(session.history);
      setVideo(session.video);
      setSharing(!!session.sharing);
      setModels(session.models || []);
      if (session.requestId) {
        void stream({ requestId: session.requestId, sessionId: session.sessionId }, controller, true);
      } else locked.current = false;
    } catch (e) {
      if (signal.aborted) return;
      if (changed) setChat(next);
      setError(failure(e));
      setLost(true);
      locked.current = false;
    }
  }, [stream]);

  useEffect(() => {
    // Schedule after StrictMode's mount check, avoiding a second empty conversation.
    const tick = window.setTimeout(() => {
      void select(first || remember());
      if (back.dropped) setError('附件太大，刷新以后没能留住，请再添加一次。');
      back.dropped = false;
    }, 0);
    return () => {
      window.clearTimeout(tick);
      connection.current?.abort();
    };
  }, [select, first]);

  /** Shows the message at once and returns its id, or nothing if it cannot be sent now. */
  function send(text: string, files: Upload[] = [], plan = false, continueDraft?: string) {
    if (locked.current || !chat || lost || (!text.trim() && !files.length)) return;
    if (chat.archived) { setError('请先恢复这段对话。'); return; }
    if (chat.queue?.length) { setError('请先继续或移除暂停的排队消息。'); return; }
    locked.current = true;
    setError('');
    connection.current?.abort();
    const ctrl = connection.current = new AbortController();
    const attachments = files.map(file => file.mediaName ? { mediaName: file.mediaName }
      : file.document ? { dataUrl: file.dataUrl, filename: file.name }
        : { dataUrl: file.dataUrl, imageName: file.name });
    const id = requestId();
    setChat(c => addSent(c, id, text.trim(), files, plan));
    void stream({ sessionId: chat.sessionId, requestId: id, text: text.trim(), attachments, plan, continueDraft,
      profile: chat.profile, permission: chat.permission }, ctrl, false);
    return id;
  }
  function compact(plan: boolean) {
    if (locked.current || !chat || lost || chat.archived || chat.queue?.length || chat.requestId) return false;
    const tail = chat.messages.at(-1);
    const after = tail?.compaction?.requestId || tail?.id;
    if (!chat.canCompact || !after) {
      setError('请先用当前模型完成一轮对话，再压缩上下文。');
      return false;
    }
    locked.current = true;
    setError('');
    connection.current?.abort();
    const ctrl = connection.current = new AbortController();
    void stream({ sessionId: chat.sessionId, requestId: requestId(), after, plan,
      profile: chat.profile, permission: chat.permission }, ctrl, false);
    return true;
  }
  function resumeQueue() {
    const item = chat?.queue?.[0];
    if (locked.current || !chat || !item || chat.archived || lost) return;
    locked.current = true;
    setError('');
    connection.current?.abort();
    const ctrl = connection.current = new AbortController();
    void stream({ sessionId: chat.sessionId, requestId: item.id, resume: true,
      profile: chat.profile, permission: chat.permission }, ctrl, false);
  }
  async function queue(text: string, accepted: () => void) {
    if (!chat?.requestId || chat.compacting || !text.trim() || stopping || lost || queuing.current) return;
    const signal = connection.current?.signal;
    queuing.current = true;
    try {
      await changeQueue(chat.sessionId, requestId(), chat.requestId, text.trim());
      if (!signal?.aborted) { setError(''); accepted(); }
    } catch (e) { if (!signal?.aborted) setError(failure(e)); }
    finally { queuing.current = false; }
  }
  async function unqueue(id: string) {
    if (!chat || lost) return false;
    const signal = connection.current?.signal;
    try {
      const remaining = await changeQueue(chat.sessionId, id);
      if (signal?.aborted) return false;
      // While streaming the server's ordered SSE events are authoritative.
      setChat(c => c && !c.requestId ? { ...c, queue: remaining } : c);
      setError('');
      return true;
    } catch (e) { if (!signal?.aborted) setError(failure(e)); return false; }
  }
  async function organize(id: string, change: Change) {
    const signal = connection.current?.signal;
    try {
      const item = await reviseSession(id, change);
      if (signal?.aborted) return true;
      setHistory(rows => rows.map(row => row.id === id ? item : row));
      if (chat?.sessionId === id && change.archived) await select();
      else setChat(c => c?.sessionId === id ? { ...c, title: item.title, pinned: item.pinned, archived: item.archived } : c);
      return true;
    } catch (e) { if (!signal?.aborted) setError(failure(e)); return false; }
  }
  async function fork(messageId: string) {
    const signal = connection.current?.signal;
    if (!signal || signal.aborted || forkLock.current || connecting || lost || chat.archived ||
        (locked.current && !chat.requestId)) return;
    forkLock.current = true;
    setForking(messageId);
    setError('');
    try {
      const result = await forkSession(chat.sessionId, messageId);
      // The user may have picked a different conversation during the copy.
      if (!signal.aborted) return result.sessionId;
    } catch (e) { if (!signal.aborted) setError(failure(e)); }
    finally {
      forkLock.current = false;
      if (!signal.aborted) setForking(undefined);
    }
  }
  /** Makes an older version of a work the newest again and returns it. Until that is done nothing can be sent. */
  async function restore(name: string, id = chat.sessionId) {
    // The student may have gone elsewhere while the chat it belongs to was opened.
    if (locked.current || (lost && id === chat.sessionId) || seen.shown.sessionId !== id) return;
    const signal = connection.current?.signal;
    locked.current = true;
    setError('');
    try {
      const added = await restoreVersion(id, name);
      if (signal?.aborted) return;
      setChat(c => ({ ...c, messages: withAdded(c.messages, added) }));
      setHistory(rows => rows.map(row => row.id === id ? { ...row, updated: Date.now() } : row)
        .sort((a, b) => b.updated - a.updated));
      return added.at(-1);
    } catch (e) { if (!signal?.aborted) setError(failure(e)); }
    finally { if (!signal?.aborted) locked.current = false; }
  }
  async function stop() {
    if (!chat?.requestId || stopping) return;
    const signal = connection.current?.signal;
    setStoppingId(chat.requestId);
    try { await interrupt({ sessionId: chat.sessionId, requestId: chat.requestId }); }
    catch (e) {
      if (!signal?.aborted) {
        setStoppingId(value => value === chat.requestId ? undefined : value);
        setError(failure(e));
      }
    }
  }
  async function steer(text: string, accepted: () => void) {
    if (!text.trim() || !chat?.canSteer || !chat.requestId || steering || stopping) return;
    const signal = connection.current?.signal;
    setSteering(true);
    setError('');
    try {
      await steerTurn({ sessionId: chat.sessionId, requestId: chat.requestId }, text);
      if (!signal?.aborted) accepted();
    } catch (e) { if (!signal?.aborted) setError(failure(e)); }
    finally { if (!signal?.aborted) setSteering(false); }
  }
  async function decideApproval(decision: 'accept' | 'decline', answers?: string[]) {
    if (!chat?.sessionId || !approval) return;
    const signal = connection.current?.signal;
    try {
      await approve(chat.sessionId, approval.approvalId, decision, answers);
      if (!signal?.aborted) setChat(c => c && ({ ...c, approvals: c.approvals?.filter(a => a.approvalId !== approval.approvalId) }));
    } catch (e) {
      if (signal?.aborted) return;
      if (e instanceof ChatError && e.status === 409) void select(chat.sessionId);
      else setError(failure(e));
    }
  }
  async function remove(id: string) {
    try {
      await removeSession(id);
      seen.chats.delete(id);
      setHistory(rows => rows.filter(h => h.id !== id));
      if (chat?.sessionId === id) await select();
      return true;
    } catch (e) { setError(failure(e)); return false; }
  }

  return { chat, visit, history, video, sharing, models, error, setError, busy, connecting, stopping, steering, lost, approval,
    decideApproval, select, send, compact, fork, forking, stop, steer, remove, queue, unqueue, resumeQueue, organize, restore, search: findSessions };
}
