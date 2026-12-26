export interface Media {
  kind: 'upload' | 'image' | 'vector' | 'video' | 'gif' | 'file' | 'attachment';
  size?: number;
  draft?: boolean;
  relativePath?: string;
  name: string;
  url: string;
  mime: string;
  title: string;
  width: number;
  height: number;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  media: Media[];
  status?: 'running' | 'interrupted' | 'completed' | 'failed';
  note?: string;
  progress?: string[];
  startedAt?: number;
  durationMs?: number;
  runtime?: { model: string; effort?: string; sandbox: string; reviewer: string; rerouted?: boolean };
  additions?: { id: string; text: string }[];
}

export interface Chat {
  sessionId: string;
  title: string;
  messages: Message[];
  requestId?: string;
  canSteer?: boolean;
  status?: string;
  permission?: PermissionMode;
  approvals?: Approval[];
}

export interface Approval {
  approvalId: string;
  kind: string;
  detail: string;
  questions?: Array<{ label: string; options?: string[]; required?: boolean; free?: boolean }>;
}

export type PermissionMode = 'ask' | 'approve' | 'full';

export interface HistoryItem {
  id: string;
  title: string;
  updated: number;
  running: number;
}

export interface Session extends Chat {
  history: HistoryItem[];
  video: boolean;
}

export type Upload = { name: string; dataUrl: string; mediaName?: string; document?: boolean };
type Attachment = { dataUrl: string; filename?: string } | { mediaName: string };
export type Turn = { sessionId: string; requestId: string; text?: string; attachments?: Attachment[] };
export type ChatEvent =
  | { type: 'snapshot' | 'done'; data: Chat }
  | { type: 'status' | 'delta' | 'approvalClosed'; data: string }
  | { type: 'progress'; data: string }
  | { type: 'runtime'; data: NonNullable<Message['runtime']> }
  | { type: 'canSteer'; data: boolean }
  | { type: 'media'; data: Media }
  | { type: 'approval'; data: Approval };

const configured = import.meta.env.VITE_XIAOLAN_API_URL?.trim().replace(/\/$/, '');
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const origin = configured || (local ? 'http://' + location.hostname + ':4181' : '');
export const mediaUrl = (file: Media) => origin + file.url;
export const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => b.toString(16).padStart(2, '0')).join('');

export class ChatError extends Error {
  constructor(message: string, public status?: number) { super(message); }
}

async function post(route: string, data: unknown, signal?: AbortSignal) {
  if (location.protocol === 'file:') throw new ChatError('请从星启网页打开首页。离线文件无法连接小蓝。');
  let result;
  try {
    result = await fetch(origin + '/api/xiaolan/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      credentials: 'include', cache: 'no-store', signal: signal ?? AbortSignal.timeout(15000),
    });
  } catch {
    throw new ChatError('暂时连不上小蓝，请检查网络或首页小蓝服务。');
  }
  if (!result.ok) {
    const payload = await result.json().catch(() => ({}));
    throw new ChatError(payload?.error || '小蓝暂时无法回复，请稍后再试。', result.status);
  }
  return result;
}

export async function openSession(sessionId?: string, fresh = false, permission?: PermissionMode): Promise<Session> {
  const response = await post('sessions', { sessionId, new: fresh, ...(permission ? { permission } : {}) });
  const session = await response.json().catch(() => null);
  if (!session?.sessionId) throw new ChatError('首页小蓝服务尚未连接。');
  return session;
}

export const removeSession = async (sessionId: string) => { await post('remove', { sessionId }); };
export const interrupt = async (turn: Turn) => { await post('interrupt', { sessionId: turn.sessionId, requestId: turn.requestId }); };
export const steerTurn = async (turn: Turn, text: string) => { await post('steer', { ...turn, text, id: requestId() }); };
export const approve = async (sessionId: string, approvalId: string, decision: 'accept' | 'decline', answers?: string[]) =>
  { await post('approve', { sessionId, approvalId, decision, answers }); };

export async function receiveTurn(turn: Turn, watch: boolean, signal: AbortSignal, update: (event: ChatEvent) => void) {
  const response = await post(watch ? 'watch' : 'turns', turn, AbortSignal.any([signal, AbortSignal.timeout(46 * 60000)]));
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
    throw new ChatError('首页小蓝服务未返回对话。');
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const blocks = (buffer + value).split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) {
        const type = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];
        if (!type || !data) continue;
        update({ type, data: JSON.parse(data) } as ChatEvent);
        if (type === 'done') complete = true;
      }
    }
  } finally { reader.releaseLock(); }
  if (!complete) throw new ChatError('连接已中断，正在恢复对话。');
}
