import type { Chat, HistoryItem, Media } from './xiaolan';

/** What a chat has to say besides its time. The one on screen is being read, and knows itself better than the list does. */
export function topicState(item: HistoryItem, chat?: Chat) {
  const open = item.id === chat?.sessionId;
  const asked = chat?.approvals?.[0];
  const waiting = open && !chat?.pending ? asked && (asked.questions?.length ? 'answer' : 'approval') : item.waiting;
  if (waiting) return waiting;
  if (item.running) return 'running';
  if (open || !item.unread) return;
  return item.unread === 'completed' ? 'done' : 'unfinished';
}

/** A chat to speak of while its window is shut or the page is out of sight. */
export interface News {
  id: string;
  title: string;
  state: NonNullable<ReturnType<typeof topicState>>;
  /** When Xiaolan goes on without an answer. */
  until?: number;
  media: Media[];
}

const order = ['answer', 'approval', 'done', 'unfinished', 'running'];
/** The most pressing one first. A finished work goes before one still being made: it is what the student waits for. */
export const newsOf = (rows: (HistoryItem & { media: Media[] })[]) => rows.map((row): News => ({
  id: row.id, title: row.title, media: row.media, state: topicState(row)!,
  until: row.left === undefined ? undefined : Date.now() + row.left,
})).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
