import { use, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { foxUrl } from '../assets/icons';
import { newsKey, useAway, useCalls, useTabTitle, useXiaolanNews } from '../lib/useXiaolanNews';
import { enter, leave, marked } from '../lib/xiaolanStep';
import { headline, type News } from '../lib/xiaolanTopics';
import { TimeRing, workOf, XiaolanNews } from './XiaolanNews';
import '../styles/xiaolan-entry.css';

const positionKey = 'starry.xiaolan.position.v1';
const dragThreshold = 6;
type Position = { x: number; y: number };
const clamp = (value: number) => Math.min(1, Math.max(0, value));

function readPosition(): Position | null {
  try {
    const point = JSON.parse(localStorage.getItem(positionKey) || 'null');
    if (Number.isFinite(point?.x) && Number.isFinite(point?.y)) {
      return { x: clamp(point.x), y: clamp(point.y) };
    }
  } catch { /* Storage may be unavailable in a private or offline preview. */ }
  return null;
}

// The track already excludes the button diameter and safe edges. Fractions
// keep a dragged button on screen as CSS resizes the track on rotation.
function movementFrom(button: HTMLButtonElement) {
  const spot = button.parentElement!, track = spot.parentElement!;
  const { offsetLeft, offsetTop } = spot;
  const width = Math.max(1, track.clientWidth);
  const height = Math.max(1, track.clientHeight);
  return (dx: number, dy: number): Position => ({
    x: clamp((offsetLeft + dx) / width),
    y: clamp((offsetTop + dy) / height),
  });
}

type Drag = {
  id: number;
  startX: number;
  startY: number;
  moved: boolean;
  original: Position | null;
  move: ReturnType<typeof movementFrom>;
};
type Page = typeof import('../pages/XiaolanHomeChat');
const fetchPage = () => import('../pages/XiaolanHomeChat');
/** A refresh finds the window open: it is there in the first picture of the page, which waits for its code, but not for long. */
const early = marked() && Promise.race([fetchPage().catch(() => undefined), new Promise<undefined>(done => { setTimeout(done, 500); })]);

export function FloatingXiaolan({ onNotice }: { onNotice: (message: string) => void }) {
  const [position, setPosition] = useState(readPosition);
  const drag = useRef<Drag | null>(null);
  /** The code of the window. Null when it could not be fetched ahead. */
  const [page, setPage] = useState<Page | null | undefined>(early && use(early));
  const [open, setOpen] = useState<{ id?: string; still?: boolean } | undefined>(() => marked() && { still: !!page });
  const opening = !!open && !page;
  const [inside, setInside] = useState<News>();
  const away = useAway();
  const heard = useXiaolanNews(!!open, away, inside);
  const change = useRef<(id: string) => void>(null);
  useCalls(open && inside ? [inside, ...heard] : heard, away, id => open ? change.current?.(id) : openChat(id));
  const news = open ? [] : heard;
  const item: News | undefined = news[0];
  const hidden = useTabTitle(open ? inside : item);
  const wanted = news.filter(chat => chat.state !== 'running').length;
  const label = opening ? '正在打开…' : item ? headline(item) : '和小蓝聊聊';
  const x = position?.x ?? 1;
  const load = () => fetchPage().then(module => { setPage(module); });
  useEffect(() => {
    // It has the picture of the work, and will be there when the student clicks.
    if (item && page === undefined) void load().catch(() => setPage(null));
  }, [item, page]);
  useEffect(() => {
    // Back and Forward, and whatever else changes the address.
    const follow = () => setOpen(now => marked() && (now || {}));
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);
  useEffect(() => {
    if (opening) void load().catch(() => {
      onNotice('小蓝没有加载成功，请检查网络后刷新页面。');
      closeChat();
    });
  }, [opening]);

  function save(next: Position | null) {
    setPosition(next);
    try {
      if (next) localStorage.setItem(positionKey, JSON.stringify(next));
      else localStorage.removeItem(positionKey);
    } catch { /* Keep the position for this page session. */ }
  }

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      moved: false, original: position, move: movementFrom(event.currentTarget),
    };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (Math.hypot(dx, dy) >= dragThreshold) current.moved = true;
    if (event.type === 'pointerup') {
      drag.current = null;
      if (current.moved) save(current.move(dx, dy));
      // A touch tap just after dragging may not produce a compatibility click.
      else openChat(wanted ? item?.id : undefined);
    } else if (current.moved) setPosition(current.move(dx, dy));
  }

  function cancel(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    setPosition(drag.current.original);
    drag.current = null;
  }

  function reposition(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey || drag.current) return;
    const step = 24;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    };
    if (event.key === ' ') event.stopPropagation();
    if (event.key !== 'Home' && !delta[event.key]) return;
    event.preventDefault();
    event.stopPropagation();
    save(event.key === 'Home' ? null : movementFrom(event.currentTarget)(...delta[event.key]));
  }

  function openChat(id?: string) {
    if (open) return;
    setOpen({ id });
    enter();
  }
  function closeChat() {
    setOpen(undefined);
    leave();
  }

  return <>
    <div className="xl-track">
      <div className="xl-spot" data-side={x < .5 ? 'left' : 'right'} style={{ '--room': Math.max(x, 1 - x),
        ...(position && { left: position.x * 100 + '%', top: position.y * 100 + '%' }) } as CSSProperties}>
        <button type="button" className="xl-launch" aria-haspopup="dialog" aria-expanded={!!open}
          aria-label={item && !opening ? '和小蓝聊聊，' + label : label} data-label={label} aria-busy={opening}
          aria-description="拖动或用方向键移动，按 Home 键复位" data-waiting={item?.state === 'answer' || item?.state === 'approval' || undefined}
          onPointerDown={start} onPointerMove={move} onPointerUp={move}
          onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={reposition}
          onClick={event => { if (event.detail === 0) openChat(wanted ? item?.id : undefined); }}>
          <img src={foxUrl} alt="" draggable={false} />
          <svg className="xl-ring" viewBox="0 0 66 66" aria-hidden="true" data-on={news.some(chat => chat.state === 'running') && !item?.until || undefined}>
            <circle cx="33" cy="33" r="31.5" pathLength="100" />
          </svg>
          {item?.until && item.timeoutMs && <TimeRing until={item.until} timeoutMs={item.timeoutMs} />}
          <svg className="xl-badge" viewBox="0 0 28 28" aria-hidden="true">
            <path d="M14 2C6 2 1 6.5 1 13c0 3.7 2 6.8 5.3 8.8L5 26l6.6-2.2L14 24c7.5 0 13-4.4 13-11S21.5 2 14 2Z"
              stroke="white" strokeWidth="2" strokeLinejoin="round" />
            {wanted ? <text x="14" y="18" textAnchor="middle">{wanted}</text>
              : <path d="M8.5 13h.1m5.4 0h.1m5.4 0h.1" stroke="white" strokeWidth="3.2" strokeLinecap="round" />}
          </svg>
        </button>
        {item && <XiaolanNews key={newsKey(item)} item={item} Cover={page?.FileCover} open={() => openChat(item.id)}
          ready={!hidden && (page !== undefined || !workOf(item))} />}
        <span className="xl-said" role="status">{item && headline(item) + '：' + item.title}</span>
      </div>
    </div>
    {open && page && <page.default first={open.id} still={open.still} tell={setInside} change={change} onClose={closeChat} />}
  </>;
}
