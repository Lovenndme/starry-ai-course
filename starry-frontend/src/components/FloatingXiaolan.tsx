import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { foxUrl } from '../assets/icons';
import type ChatWindow from '../pages/XiaolanHomeChat';
import type { XiaolanDraft } from '../pages/XiaolanHomeChat';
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
  const track = button.parentElement!;
  const { offsetLeft, offsetTop } = button;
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

export function FloatingXiaolan({ onNotice }: { onNotice: (message: string) => void }) {
  const [position, setPosition] = useState(readPosition);
  const drag = useRef<Drag | null>(null);
  const [Chat, setChat] = useState<typeof ChatWindow | null>(null);
  const [opening, setOpening] = useState(false);
  const [drafts] = useState(() => new Map<string, XiaolanDraft>());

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
      else void openChat();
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

  async function openChat() {
    if (opening || Chat) return;
    setOpening(true);
    try {
      const chat = await import('../pages/XiaolanHomeChat');
      setChat(() => chat.default);
    } catch {
      onNotice('小蓝没有加载成功，请检查网络后刷新页面。');
    } finally { setOpening(false); }
  }

  return <>
    <div className="xl-track">
      <button type="button" className="xl-launch" aria-haspopup="dialog" aria-expanded={!!Chat}
        aria-label={opening ? '正在打开…' : '和小蓝聊聊'} aria-busy={opening}
        aria-description="拖动或用方向键移动，按 Home 键复位"
        style={position ? { left: position.x * 100 + '%', top: position.y * 100 + '%' } : undefined}
        data-side={(position?.x ?? 1) < .5 ? 'left' : 'right'}
        onPointerDown={start} onPointerMove={move} onPointerUp={move}
        onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={reposition}
        onClick={event => { if (event.detail === 0) void openChat(); }}>
        <img src={foxUrl} alt="" draggable={false} />
        <svg viewBox="0 0 28 28" aria-hidden="true">
          <path d="M14 2C6 2 1 6.5 1 13c0 3.7 2 6.8 5.3 8.8L5 26l6.6-2.2L14 24c7.5 0 13-4.4 13-11S21.5 2 14 2Z"
            fill="#287de2" stroke="white" strokeWidth="2" strokeLinejoin="round" />
          <path d="M8.5 13h.1m5.4 0h.1m5.4 0h.1" stroke="white" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      </button>
    </div>
    {Chat && <Chat drafts={drafts} onClose={() => setChat(null)} />}
  </>;
}
