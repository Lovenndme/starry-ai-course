import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatError, approve, interrupt, openSession, receiveTurn, removeSession, requestId, steerTurn,
  type Chat, type ChatEvent, type HistoryItem, type PermissionMode, type Turn, type Upload,
} from './xiaolan';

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
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState(true);
  const [stopping, setStopping] = useState(false);
  const [steering, setSteering] = useState(false);
  const [lost, setLost] = useState(false);
  const approval = chat?.approvals?.[0];
  const connection = useRef<AbortController | null>(null);
  const locked = useRef(false);

  const stream = useCallback(async (turn: Turn, controller: AbortController, watch: boolean, accepted?: () => void) => {
    const { signal } = controller;
    let acknowledged = watch;
    let buffered = '';
    let timer: number | undefined;
    const flush = () => {
      timer = undefined;
      if (!buffered || signal.aborted) return;
      const text = buffered;
      buffered = '';
      setChat(c => {
        if (!c?.requestId) return c;
        const messages = [...c.messages];
        const last = messages[messages.length - 1];
        messages[messages.length - 1] = { ...last, text: last.text + text };
        return { ...c, messages, status: '' };
      });
    };
    const update = (event: ChatEvent) => {
      if (signal.aborted) return;
      if (event.type === 'snapshot' || event.type === 'done') {
        buffered = '';
        if (!acknowledged) accepted?.();
        acknowledged = true;
        const item = event.data;
        setChat(item);
        setHistory(items => [{ id: item.sessionId, title: item.title, updated: Date.now(), running: Number(!!item.requestId) },
          ...items.filter(h => h.id !== item.sessionId)]);
      } else if (event.type === 'delta') {
        buffered += event.data;
        timer ??= window.setTimeout(flush, 45);
      } else if (event.type === 'status') {
        setChat(c => c && ({ ...c, status: event.data }));
      } else if (event.type === 'canSteer') {
        setChat(c => c && ({ ...c, canSteer: event.data }));
      } else if (event.type === 'media' || event.type === 'runtime' || event.type === 'progress') {
        setChat(c => {
          if (!c) return c;
          const messages = c.messages.slice();
          const last = messages[messages.length - 1];
          messages[messages.length - 1] = event.type === 'media' ? { ...last, media: [...last.media, event.data] }
            : event.type === 'progress' ? { ...last, progress: [...(last.progress || []), event.data].slice(-60) }
            : { ...last, runtime: event.data };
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
        setStopping(false);
        locked.current = false;
      }
    }
  }, []);

  const select = useCallback(async (id?: string, fresh = false, permission?: PermissionMode) => {
    connection.current?.abort();
    const controller = new AbortController();
    connection.current = controller;
    setConnecting(true);
    setError('');
    setLost(false);
    setBusy(false);
    setStopping(false);
    setSteering(false);
    locked.current = true;
    try {
      let session;
      try { session = await openSession(id, fresh, permission); }
      catch (e) {
        if (!(e instanceof ChatError) || e.status !== 404 || !id) throw e;
        session = await openSession();
      }
      if (controller.signal.aborted) return;
      remember(session.sessionId);
      setChat(session);
      setHistory(session.history);
      setVideo(session.video);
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

  function send(text: string, file?: Upload, accepted?: () => void) {
    if (locked.current || !chat || lost || (!text.trim() && !file)) return;
    locked.current = true;
    setError('');
    connection.current?.abort();
    const ctrl = connection.current = new AbortController();
    const attachments = file ? [file.mediaName ? { mediaName: file.mediaName }
      : { dataUrl: file.dataUrl, filename: file.document ? file.name : undefined }] : [];
    void stream({ sessionId: chat.sessionId, requestId: requestId(), text: text.trim(), attachments }, ctrl, false, accepted);
  }
  async function stop() {
    if (!chat?.requestId || stopping) return;
    const signal = connection.current?.signal;
    setStopping(true);
    try { await interrupt({ sessionId: chat.sessionId, requestId: chat.requestId }); }
    catch (e) { if (!signal?.aborted) { setStopping(false); setError(failure(e)); } }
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

  return { chat, history, video, error, setError, busy, connecting, stopping, steering, lost, approval, decideApproval, select, send, stop, steer, remove };
}
