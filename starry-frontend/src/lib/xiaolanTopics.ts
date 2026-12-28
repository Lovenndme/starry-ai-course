import type { Chat, HistoryItem } from './xiaolan';

/** What a chat has to say in the sidebar besides its time. The one on screen is being read, and knows itself better than the list does. */
export function topicState(item: HistoryItem, chat: Chat) {
  const open = item.id === chat.sessionId;
  const asked = chat.approvals?.[0];
  const waiting = open && !chat.pending ? asked && (asked.questions?.length ? 'answer' : 'approval') : item.waiting;
  if (waiting) return waiting;
  if (item.running) return 'running';
  if (open || !item.unread) return;
  return item.unread === 'completed' ? 'done' : 'unfinished';
}
