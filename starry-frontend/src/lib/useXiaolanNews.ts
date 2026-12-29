import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChatError, readNews } from './xiaolan';
import { caller, inSight } from './xiaolanNotify';
import { newsOf, type News } from './xiaolanTopics';

const atWork = (item: News) => item.state !== 'done' && item.state !== 'unfinished';
export const newsKey = (item?: News) => item && item.id + item.state;

const KEY = 'starry.xiaolan.news.v1';
function remember(some: boolean) {
  try { if (some) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* A reload then starts without news. */ }
}
function remembered() {
  try { return !!localStorage.getItem(KEY); } catch { return false; }
}
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Follows the chats while their window is shut, the most pressing one first. Asks nothing of the gateway
 * before the student has used Xiaolan, and nothing more once no chat is at work. An open window tells of its
 * chats itself. Once nobody can see it, those besides the one `inside` are followed here too.
 */
export function useXiaolanNews(open: boolean, away: boolean, inside?: News) {
  const [news, setNews] = useState<News[]>([]);
  const latest = useRef(inside);
  useLayoutEffect(() => { latest.current = inside; });
  const follow = !open || away;
  useEffect(() => {
    // What is started in the window may outlive the page.
    if (open) { remember(true); setNews([]); }
    if (!follow || !remembered()) return;
    const controller = new AbortController();
    const { signal } = controller;
    // Until the gateway answers, what the window knew when it was shut.
    const left = !open && latest.current && atWork(latest.current) ? latest.current : undefined;
    let known = left ? [left] : [];
    setNews(known);
    void (async () => {
      let seen = '', delay = 1000;
      for (let early = left ? 4 : 0; !signal.aborted;) {
        try {
          const answer = await readNews(seen, signal);
          if (signal.aborted) return;
          // A message sent just before the window was shut may not have begun yet.
          if (early-- > 0 && !answer.chats.some(row => row.id === left!.id)) { await pause(500); continue; }
          early = 0;
          known = newsOf(answer.chats).filter(item => !open || item.id !== latest.current?.id);
          setNews(known);
          if (!open) remember(known.length > 0);
          if (!known.some(atWork)) return;
          seen = answer.seen;
          delay = 1000;
        } catch (error) {
          if (signal.aborted) return;
          // The gateway may be restarting. With nothing to follow, or turned away, there is no point in asking again.
          if (!known.some(atWork) || (error instanceof ChatError && error.status && error.status < 500)) { setNews([]); return; }
          await pause(delay);
          delay = Math.min(delay * 2, 60000);
        }
      }
    })();
    return () => controller.abort();
  }, [open, follow]);
  return news;
}

function watchSight(change: () => void) {
  document.addEventListener('visibilitychange', change);
  window.addEventListener('focus', change);
  window.addEventListener('blur', change);
  return () => {
    document.removeEventListener('visibilitychange', change);
    window.removeEventListener('focus', change);
    window.removeEventListener('blur', change);
  };
}
export const useAway = () => useSyncExternalStore(watchSight, () => !inSight());

/** Has Windows or macOS call the student back when one of the chats needs a look. */
export function useCalls(chats: News[], away: boolean, go: (id: string) => void) {
  const latest = useRef(go);
  useLayoutEffect(() => { latest.current = go; });
  const [calls] = useState(() => caller(id => latest.current(id)));
  useEffect(() => { calls.hear(chats); });
  useEffect(() => { if (!away) calls.clear(); }, [calls, away]);
  useEffect(() => {
    // Nobody would answer a click on them any more.
    window.addEventListener('pagehide', calls.clear);
    return () => window.removeEventListener('pagehide', calls.clear);
  }, [calls]);
}

const words = { answer: '小蓝在等你回答', approval: '小蓝在等你确认', running: '小蓝正在做', done: '做好了', unfinished: '没做完' };

/** Has the tab title say what Xiaolan is at while the page is out of sight, and tells whether it is. */
export function useTabTitle(item?: News) {
  const [away, setAway] = useState<{ title: string; key?: string }>();
  const key = newsKey(item);
  const latest = useRef(key);
  useLayoutEffect(() => { latest.current = key; });
  useEffect(() => {
    const turn = () => setAway(document.hidden ? { title: document.title, key: latest.current } : undefined);
    if (document.hidden) turn();
    document.addEventListener('visibilitychange', turn);
    return () => document.removeEventListener('visibilitychange', turn);
  }, []);
  // A result that was there before the student left is no news.
  const text = away && item && (atWork(item) || key !== away.key) ? words[item.state] : undefined;
  useEffect(() => {
    if (!away || !text) return;
    document.title = text + ' · ' + away.title;
    return () => { document.title = away.title; };
  }, [away, text]);
  return !!away;
}
