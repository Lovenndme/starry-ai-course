import type { Chat, HistoryItem, Message, Upload } from './xiaolan';

// What the window shows before the gateway answers. Only a session or a snapshot
// from the gateway settles whether a message arrived.

export type Draft = {
  draft: string; uploads: Upload[]; plan: boolean;
  /** What the message is about, picked out of the conversation. */
  quote?: string;
  /** Already shown in the chat, not confirmed by the gateway. */
  sent?: { id: string } & Omit<Draft, 'sent'>;
};
export type Drafts = Map<string, Draft>;
export const blank: Draft = { draft: '', uploads: [], plan: false };

export function saveDraft(drafts: Drafts, id: string, patch: Partial<Draft>) {
  const next = { ...(drafts.get(id) || blank), ...patch };
  if (next.draft || next.quote || next.uploads.length || next.plan || next.sent) drafts.set(id, next);
  else drafts.delete(id);
}

export const join = (...parts: Omit<Draft, 'sent'>[]) => {
  const quote = parts.map(p => p.quote).filter(Boolean).join('\n\n');
  return { draft: parts.map(p => p.draft).filter(Boolean).join('\n'), uploads: parts.flatMap(p => p.uploads), plan: parts.some(p => p.plan),
    ...(quote && { quote }) };
};

/** Call with what the gateway says the chat holds. A message that is not there goes back into the composer. */
export function settle(drafts: Drafts, { sessionId, messages }: Pick<Chat, 'sessionId' | 'messages'>) {
  const draft = drafts.get(sessionId);
  if (!draft?.sent) return;
  const { sent } = draft;
  saveDraft(drafts, sessionId, { ...(!messages.some(m => m.id === sent.id) && join(sent, draft)), sent: undefined });
}

/** A new chat only gets its id from the gateway, and a deleted one is replaced. The text follows. */
export function moveDraft(drafts: Drafts, from: string, to: string) {
  if (from === to) return;
  settle(drafts, { sessionId: from, messages: [] });
  const typed = drafts.get(from);
  if (!typed) return;
  const there = drafts.get(to) || blank;
  drafts.delete(from);
  // A work belongs to the chat it was made in. Another one cannot send it.
  saveDraft(drafts, to, join(there, { ...typed, uploads: typed.uploads.filter(file => !file.mediaName) }));
}

/** What to show the moment a chat is picked. */
export function standIn(shown: Chat, id: string | undefined, fresh: boolean,
  seen: { chats: Map<string, Chat>; history: HistoryItem[] }): Chat {
  const copy = fresh ? undefined : (id || '') === shown.sessionId ? shown : seen.chats.get(id || '');
  // Stop, steer, approve and queue only make sense against a live turn.
  if (copy) return { ...copy, pending: copy.pending === 'new' || copy.pending === 'unknown' ? copy.pending : 'copy',
    requestId: undefined, canSteer: undefined, status: undefined, liveTitle: undefined, approvals: undefined, queue: undefined,
    // Their addresses may be gone by now.
    live: copy.live?.map(work => ({ ...work, url: '' })) };
  const row = fresh ? undefined : seen.history.find(item => item.id === id);
  return { sessionId: (!fresh && id) || '', title: fresh ? '新对话' : row?.title || '', pinned: row?.pinned, archived: row?.archived,
    messages: [], permission: shown.permission, profile: shown.profile, pending: fresh ? 'new' : 'unknown' };
}

/** Shows a message as soon as it is sent. The snapshot that confirms it carries the same id. */
export function addSent(chat: Chat, id: string, text: string, uploads: Upload[]): Chat {
  const question: Message = { id, role: 'user', text, pending: true, media: uploads.map(file => ({
    kind: file.document ? 'attachment' : 'upload', name: file.mediaName || file.name, title: file.name,
    url: file.dataUrl, size: file.size, mime: '', width: 0, height: 0,
  })) };
  return { ...chat, messages: [...chat.messages, question,
    { id: id + ':reply', role: 'assistant', text: '', media: [], status: 'running', pending: true }] };
}
export const dropSent = (chat: Chat): Chat => ({ ...chat, messages: chat.messages.filter(m => !m.pending) });
