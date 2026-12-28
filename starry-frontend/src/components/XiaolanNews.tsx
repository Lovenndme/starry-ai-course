import { useEffect, useReducer, useState } from 'react';
import { Icon } from '../assets/icons';
import { isHtml, isPicture } from '../lib/xiaolanFiles';
import type { News } from '../lib/xiaolanTopics';
import type { FileCover } from './XiaolanCover';

/** The time until then, brought up to date every second. */
function useTimeLeft(until?: number) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, (until || 0) - Date.now());
}

/** 「4 分钟」, and seconds for the last minute. */
export function TimeLeft({ until }: { until: number }) {
  const seconds = Math.round(useTimeLeft(until) / 1000);
  return <time>{seconds < 60 ? seconds + ' 秒' : Math.round(seconds / 60) + ' 分钟'}</time>;
}

/** As long as the gateway waits for an answer. */
const patience = 5 * 60000;
/** Empties round the ball as the time to answer runs out. */
export function TimeRing({ until }: { until: number }) {
  return <svg className="xl-ring is-time" viewBox="0 0 66 66" aria-hidden="true">
    <circle cx="33" cy="33" r="31.5" pathLength="100" style={{ strokeDasharray: useTimeLeft(until) / patience * 100 + ' 100' }}/>
  </svg>;
}

/** The work a finished chat is known by. */
export const workOf = ({ media }: News) => media.filter(isHtml).at(-1) || media.filter(isPicture).at(-1) || media.at(-1);
export const headline = (item: News) => ({ answer: '小蓝在等你回答', approval: '小蓝在等你确认', running: '小蓝接着做，好了叫你',
  done: item.media.length ? '做好了' : '小蓝回复了', unfinished: '没做完' })[item.state];

/** How long a call stays beside the ball, which keeps the mark. A question stays until it is answered. */
const stay: Partial<Record<News['state'], number>> = { running: 4000, done: 15000, unfinished: 15000 };

/** What Xiaolan calls out from the ball. */
export function XiaolanNews({ item, Cover, ready, open }: { item: News; Cover?: typeof FileCover; ready: boolean; open: () => void }) {
  const [folded, setFolded] = useState(false);
  const [held, setHeld] = useState(false);
  const work = Cover && workOf(item);
  useEffect(() => {
    const time = stay[item.state];
    if (!time || !ready || held) return;
    const timer = setTimeout(setFolded, time, true);
    return () => clearTimeout(timer);
  }, [item.state, ready, held]);
  return <div className="xl-news" data-shown={(ready && !folded) || undefined} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
    <button type="button" className="xl-news-open" onClick={open}>
      {work && <Cover file={work}/>}
      <span>
        <b>{headline(item)}</b>
        <small>{item.until && <><TimeLeft until={item.until}/>后自动{item.state === 'answer' ? '跳过' : '拒绝'} · </>}{item.title}</small>
      </span>
    </button>
    <button type="button" className="xl-news-fold" aria-label="收起提示" onClick={() => setFolded(true)}><Icon name="close"/></button>
  </div>;
}
