import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatError, approve, changeQueue, findSessions, interrupt, openSession, receiveTurn, removeSession, requestId, reviseSession, steerTurn,
  type Change, type Chat, type ChatEvent, type HistoryItem, type ModelChoice, type PermissionMode, type Profile, type Progress, type Turn, type Upload,
} from './xiaolan';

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

export function useXiaolan() {
  const [chat, setChat] = useState<Chat>();
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [video, setVideo] = useState(false);
  const [models, setModels] = useState<ModelChoice[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState(true);
  // One stream can carry multiple queued turns. A delayed interrupt response
  // for the previous turn must not disable the new turn's Stop control.
  const [stoppingId, setStoppingId] = useState<string>();
  const stopping = !!stoppingId && stoppingId === chat?.requestId;
  const [steering, setSteering] = useState(false);
  const [lost, setLost] = useState(false);
  const approval = chat?.approvals?.[0];
  const connection = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const queuing = useRef(false);
  const watchingOther = history.some(row => row.running && row.id !== chat?.sessionId);
  useEffect(() => {
    if (!watchingOther) return;
    const controller = new AbortController();
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const rows = await findSessions('', controller.signal);
        if (!controller.signal.aborted) setHistory(prev => prev.map(row =>
          row.id === chat?.sessionId ? row : rows.find(item => item.id === row.id) || row));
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

  const stream = useCallback(async (turn: Turn, controller: AbortController, watch: boolean, accepted?: () => void) => {
    const { signal } = controller;
    let acknowledged = watch;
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
        if (!acknowledged) accepted?.();
        acknowledged = true;
        const item = event.data;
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
      } else if (event.type === 'status' || event.type === 'liveTitle') {
        setChat(c => c && ({ ...c, [event.type]: event.data }));
      } else if (event.type === 'canSteer') {
        setChat(c => c && ({ ...c, canSteer: event.data }));
      } else if (event.type === 'media' || event.type === 'runtime' || event.type === 'progress' || event.type === 'usage' ||
        event.type === 'questions' || event.type === 'steps' || event.type === 'proposal') {
        if (event.type === 'proposal') proposal = '';
        const committed = event.type === 'progress' && typeof event.data !== 'string' && event.data.kind === 'update';
        if (committed) preview = '';
        setChat(c => {
          if (!c) return c;
          const messages = c.messages.slice();
          const last = messages[messages.length - 1];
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
        if (!signal.aborted) { setError(failure(e)); setLost(true); }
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
    connection.current = controller;
    setConnecting(true);
    setError('');
    setLost(false);
    setBusy(false);
    setStoppingId(undefined);
    setSteering(false);
    locked.current = true;
    try {
      let session;
      try { session = await openSession(id, fresh, permission, profile); }
      catch (e) {
        if (!(e instanceof ChatError) || e.status !== 404 || !id) throw e;
        session = await openSession();
      }
      if (controller.signal.aborted) return;
      remember(session.sessionId);
      setChat(session);
      setHistory(session.history);
      setVideo(session.video);
      setModels(session.models || []);
      if (session.requestId) {
        void stream({ requestId: session.requestId, sessionId: session.sessionId }, controller, true);
      } else locked.current = false;
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(failure(e));
      setLost(true);
      locked.current = false;
    } finally {
      if (!controller.signal.aborted) setConnecting(false);
    }
  }, [stream]);

  useEffect(() => {
    // Schedule after StrictMode's mount check, avoiding a second empty conversation.
    const tick = window.setTimeout(() => void select(remember()), 0);
    return () => {
      window.clearTimeout(tick);
      connection.current?.abort();
    };
  }, [select]);

  function send(text: string, files: Upload[] = [], accepted?: () => void, plan = false, continueDraft?: string) {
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
    void stream({ sessionId: chat.sessionId, requestId: requestId(), text: text.trim(), attachments, plan, continueDraft,
      profile: chat.profile, permission: chat.permission }, ctrl, false, accepted);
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
    if (!chat?.requestId || !text.trim() || stopping || lost || queuing.current) return;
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
      if (chat?.sessionId === id) await select();
      else setHistory(rows => rows.filter(h => h.id !== id));
      return true;
    } catch (e) { setError(failure(e)); return false; }
  }

  return { chat, history, video, models, error, setError, busy, connecting, stopping, steering, lost, approval,
    decideApproval, select, send, stop, steer, remove, queue, unqueue, resumeQueue, organize, search: findSessions };
}
