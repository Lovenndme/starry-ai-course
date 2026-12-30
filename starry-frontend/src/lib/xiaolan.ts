export interface Media {
  kind: 'upload' | 'image' | 'vector' | 'video' | 'gif' | 'file' | 'attachment';
  size?: number;
  draft?: boolean;
  /** Still being made. Only the gateway's memory has it, and `url` is empty until there is something to see. */
  live?: boolean;
  /** Made the newest again: the name of the older version it is a copy of, and when. */
  from?: string;
  at?: number;
  relativePath?: string;
  name: string;
  url: string;
  mime: string;
  title: string;
  width: number;
  height: number;
}

export type Profile = { model: string; effort: string; provider?: 'openai' | 'deepseek' };
export type ModelChoice = { model: string; efforts: string[]; provider?: 'openai' | 'deepseek' };
export type Change = { title?: string; pinned?: boolean; archived?: boolean };
export type Queued = { id: string; text: string; plan?: boolean };
export type Progress = string | { kind: 'update'; id?: string; text: string; updatedAt?: number } |
  { kind: 'tool'; id?: string; label: string; detail: string; failed: boolean; duration: number;
    updatedAt?: number; reason?: string; empty?: boolean; part?: number; bytes?: number;
    running?: boolean; command?: string; output?: string; exitCode?: number; truncated?: boolean; image?: Media; count?: number };
export type PlanStep = { step: string; status: 'pending' | 'inProgress' | 'completed' };
export type AgentEvent = { at: number } & (
  { kind: 'tool'; id: string; label: string; detail?: string; running?: boolean; failed?: boolean; stopped?: boolean;
    command?: string; reason?: string; exitCode?: number } |
  { kind: 'direct' | 'relay' | 'update'; text: string }
);
export type Subagent = {
  id: string; parentId?: string; name: string; role?: string; model: string; task: string; taskName?: string;
  status: 'starting' | 'running' | 'waiting' | 'stopping' | 'interrupted' | 'failed' | 'completed' | 'unknown';
  startedAt: number; endedAt?: number; steps?: PlanStep[]; activity: AgentEvent[]; truncated?: boolean;
  caption?: string; result?: string; reason?: string; retrying?: boolean; canStop?: boolean; channel?: 'relay' | 'direct';
};
export type AgentAction = { action: 'stopAll' } | { action: 'stop'; agentId: string } |
  { action: 'message'; agentId: string; id: string; text: string };
export type Usage = { used: number; window: number };
export type Followup = { title: string; options: string[] };

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  media: Media[];
  status?: 'running' | 'interrupted' | 'completed' | 'failed';
  note?: string;
  memorySaved?: boolean;
  /** Live text from providers that don't classify commentary until their next action. */
  preview?: string;
  progress?: Progress[];
  steps?: PlanStep[];
  agents?: Subagent[];
  proposal?: string;
  draftFrom?: string;
  usage?: Usage;
  compaction?: { requestId: string; status: 'running' | 'completed' | 'interrupted' | 'failed'; note?: string };
  questions?: Followup[];
  startedAt?: number;
  durationMs?: number;
  runtime?: { model: string; effort?: string; sandbox: string; reviewer: string; rerouted?: boolean; plan?: boolean };
  additions?: { id: string; text: string }[];
  /** Sent from this window, not confirmed by the gateway yet. */
  pending?: boolean;
}

export interface Chat {
  sessionId: string;
  branch?: { sessionId: string; messageId: string; limited?: boolean };
  title: string;
  messages: Message[];
  requestId?: string;
  activePlan?: boolean;
  canSteer?: boolean;
  canCompact?: boolean;
  compacting?: boolean;
  status?: string;
  liveTitle?: string;
  permission?: PermissionMode;
  approvals?: Approval[];
  /** What Xiaolan is making in this turn. */
  live?: Media[];
  profile?: Profile;
  pinned?: number;
  archived?: number;
  queue?: Queued[];
  /** The gateway has not answered: an earlier copy, a chat being made, one whose content is unknown, or a setting being saved. */
  pending?: 'copy' | 'new' | 'unknown' | 'saving';
}

export interface Approval {
  approvalId: string;
  kind: string;
  detail: string;
  /** Milliseconds until Xiaolan goes on without an answer, when this was sent. */
  left?: number;
  timeoutMs?: number;
  questions?: Array<{ label: string; options?: string[]; hints?: string[]; type?: string; required?: boolean; free?: boolean }>;
}

export type PermissionMode = 'ask' | 'approve' | 'full';

export interface HistoryItem {
  id: string;
  hasBranches?: boolean;
  title: string;
  updated: number;
  running: number;
  pinned?: number;
  archived?: number;
  /** How the last reply ended, if nobody had the chat open. Opening it clears this. */
  unread?: '' | 'completed' | 'failed' | 'interrupted';
  /** Held up until the student answers or allows something. */
  waiting?: 'answer' | 'approval';
  left?: number;
  timeoutMs?: number;
}

export interface Session extends Chat {
  history: HistoryItem[];
  video: boolean;
  models: ModelChoice[];
  sharing?: boolean;
}

/** Something installed in Codex. `note` says that only a part of it reaches DeepSeek, `blocked` that nothing does. */
export type Extension = { id: string; type: 'skill' | 'plugin' | 'mcp'; label: string; about?: string; icon?: string;
  note?: string; blocked?: string };
export type ExtensionCatalog = {
  warning?: string;
  selected: { deepseek: string[] };
  items: Extension[];
  /** What was asked for just now and could not be turned on. */
  failed?: { id: string; reason: string }[];
};

/** Something Xiaolan made: every version of it, the last one last, and the chat it was made in, whose title is `title`. */
export type Work = { chat: string; title: string; name: string; updated: number; versions: Media[] };

export type Upload = { name: string; dataUrl: string; mediaName?: string; document?: boolean; size?: number };
type Attachment = { dataUrl: string; filename?: string; imageName?: string } | { mediaName: string };
export type Turn = { sessionId: string; requestId: string; text?: string; attachments?: Attachment[]; plan?: boolean;
  profile?: Profile; permission?: PermissionMode; resume?: boolean; continueDraft?: string; after?: string };
export type ChatEvent =
  | { type: 'snapshot' | 'done'; data: Chat }
  | { type: 'status' | 'liveTitle' | 'delta' | 'previewDelta' | 'approvalClosed' | 'proposalDelta' | 'proposal'; data: string }
  | { type: 'progress'; data: Progress }
  | { type: 'usage'; data: Usage }
  | { type: 'questions'; data: Followup[] }
  | { type: 'steps'; data: PlanStep[] }
  | { type: 'subagent'; data: Subagent }
  | { type: 'queue'; data: Queued[] }
  | { type: 'metadata'; data: HistoryItem }
  | { type: 'runtime'; data: NonNullable<Message['runtime']> }
  | { type: 'canSteer'; data: boolean }
  | { type: 'media'; data: Media }
  | { type: 'live'; data: Media[] }
  | { type: 'approval'; data: Approval };

const configured = import.meta.env.VITE_XIAOLAN_API_URL?.trim().replace(/\/$/, '');
const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const origin = configured || (local ? 'http://' + location.hostname + ':4181' : '');
// A message still on its way shows the picture the browser already has.
export const mediaUrl = (file: Media) => file.url.startsWith('/') ? origin + file.url : file.url;
export const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => b.toString(16).padStart(2, '0')).join('');

export class ChatError extends Error {
  constructor(message: string, public status?: number) { super(message); }
}

async function post(route: string, data: unknown, signal?: AbortSignal) {
  if (location.protocol === 'file:') throw new ChatError('离线文件无法连接小蓝，请从星启网页打开对话。');
  let result;
  try {
    result = await fetch(origin + '/api/xiaolan/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      credentials: 'include', cache: 'no-store', signal: signal ?? AbortSignal.timeout(15000),
    });
  } catch {
    throw new ChatError('暂时连不上小蓝，请检查网络或小蓝对话服务。');
  }
  if (!result.ok) {
    const payload = await result.json().catch(() => ({}));
    if (route === 'fork' && result.status === 404 && payload?.error === '接口不存在。') {
      throw new ChatError(local ? '当前小蓝服务还不支持分叉，请重启本机小蓝网关后再试。' : '请将小蓝服务更新到支持对话分叉的版本。', 404);
    }
    throw new ChatError(payload?.error || '小蓝暂时无法回复，请稍后再试。', result.status);
  }
  return result;
}

export async function manageSubagent(sessionId: string, requestId: string, action: AgentAction):
Promise<{ channel?: Subagent['channel']; stopped?: number; requested?: number }> {
  return (await post('subagents', { sessionId, requestId, ...action })).json();
}

export async function openSession(sessionId?: string, fresh = false, permission?: PermissionMode, profile?: Profile,
  signal?: AbortSignal): Promise<Session> {
  const response = await post('sessions', { sessionId, new: fresh, permission, profile },
    signal && AbortSignal.any([signal, AbortSignal.timeout(15000)]));
  const session = await response.json().catch(() => null);
  if (!session?.sessionId) throw new ChatError('小蓝对话服务尚未连接。');
  return session;
}

export const extensionCatalog = async (sessionId: string): Promise<ExtensionCatalog> =>
  (await post('sharing', { sessionId }, AbortSignal.timeout(15000))).json();

export type MemoryEntry = { id: string; text: string; source: 'openai' | 'deepseek' | 'manual'; updated: number };
export type MemoryList = { revision: string; entries: MemoryEntry[] };
type MemoryAction = { action: 'list' } | { action: 'add' | 'edit' | 'delete'; revision: string; entryId?: string; text?: string };
export async function memories(sessionId: string, change: MemoryAction = { action: 'list' }): Promise<MemoryList> {
  const response = await post('memories', { sessionId, ...change });
  const data = await response.json().catch(() => null);
  if (!Array.isArray(data?.entries) || typeof data.revision !== 'string') throw new ChatError('小蓝的记忆服务尚未连接。');
  return data;
}

export const saveExtensions = async (sessionId: string, moved: ReadonlyMap<string, boolean>): Promise<ExtensionCatalog> =>
  (await post('sharing', { sessionId, moved: Object.fromEntries(moved) }, AbortSignal.timeout(60000))).json();

export const removeSession = async (sessionId: string) => { await post('remove', { sessionId }); };
export const forkSession = async (sessionId: string, messageId: string): Promise<{ sessionId: string; title: string }> =>
  (await post('fork', { sessionId, messageId }, AbortSignal.timeout(90000))).json();
export const reviseSession = async (sessionId: string, change: Change): Promise<HistoryItem> =>
  (await post('organize', { sessionId, change })).json();
export const findSessions = async (query: string, signal: AbortSignal): Promise<HistoryItem[]> =>
  (await post('history', { query: query.trim().slice(0, 100) }, signal)).json();
/** Chats at work, and works nobody has seen. Answered at once, or as soon as that is no longer what was `seen`. */
export const readNews = async (seen: string, signal: AbortSignal): Promise<{ seen: string; chats: (HistoryItem & { media: Media[] })[] }> =>
  (await post('news', { seen }, AbortSignal.any([signal, AbortSignal.timeout(40000)]))).json();
export const readWorks = async (): Promise<Work[]> => (await (await post('works', {})).json()).works;
export const changeQueue = async (sessionId: string, id: string, requestId?: string, text?: string): Promise<Queued[]> =>
  (await post('queue', { sessionId, id, requestId, text })).json();
/** Makes an older version the newest again. Answers with what that added to the last reply, that version last. */
export const restoreVersion = async (sessionId: string, name: string): Promise<Media[]> =>
  (await post('restore', { sessionId, name })).json();
export const interrupt = async (turn: Turn) => { await post('interrupt', { sessionId: turn.sessionId, requestId: turn.requestId }); };
export const steerTurn = async (turn: Turn, text: string) => { await post('steer', { ...turn, text, id: requestId() }); };
export const approve = async (sessionId: string, approvalId: string, decision: 'accept' | 'decline', answers?: string[]) =>
  { await post('approve', { sessionId, approvalId, decision, answers }); };

export async function receiveTurn(turn: Turn, watch: boolean, signal: AbortSignal, update: (event: ChatEvent) => void) {
  // A live stream can span long tool runs and queued turns. Only the caller
  // controls its lifetime. Stopping the task is a separate interrupt request.
  const response = await post(watch ? 'watch' : turn.after ? 'compact' : 'turns', turn, signal);
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
    throw new ChatError('小蓝没有返回对话内容。');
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
