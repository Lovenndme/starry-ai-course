import type { Chat, HistoryItem, Media, Message } from './xiaolan';

/** The list by day, going by the student's own clock. Pinned chats stay on top whatever their age. */
export function topicDays(rows: HistoryItem[], now = Date.now()): [string, HistoryItem[]][] {
  const today = new Date(now).setHours(0, 0, 0, 0);
  const yesterday = new Date(today).setDate(new Date(today).getDate() - 1);
  const day = (row: HistoryItem) => row.pinned ? '置顶' : row.updated >= today ? '今天' : row.updated >= yesterday ? '昨天' : '更早';
  return ['置顶', '今天', '昨天', '更早'].map(name => [name, rows.filter(row => !row.archived && day(row) === name)]);
}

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
  timeoutMs?: number;
  media: Media[];
}

/** How the chat on screen is doing. Whoever stopped it knows, so that is nothing to speak of. */
export function openState(chat: Chat, status: Message['status']): News['state'] | undefined {
  const asked = chat.approvals?.[0];
  if (asked) return asked.questions?.length ? 'answer' : 'approval';
  return status === 'completed' ? 'done' : status === 'failed' ? 'unfinished' : status === 'running' ? 'running' : undefined;
}

export const headline = (item: News) => ({ answer: '小蓝在等你回答', approval: '小蓝在等你确认', running: '小蓝接着做，好了叫你',
  done: item.media.length ? '做好了' : '小蓝回复了', unfinished: '没做完' })[item.state];

const order = ['answer', 'approval', 'done', 'unfinished', 'running'];
/** The most pressing one first. A finished work goes before one still being made: it is what the student waits for. */
export const newsOf = (rows: (HistoryItem & { media: Media[] })[]) => rows.map((row): News => ({
  id: row.id, title: row.title, media: row.media, state: topicState(row)!,
  until: row.left === undefined ? undefined : Date.now() + row.left,
  timeoutMs: row.timeoutMs,
})).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
