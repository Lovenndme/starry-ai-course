import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { Loop, Piece } from '../../lib/animation/scissors';
import type { Point } from '../../lib/animation/snips';

interface SnipSheetProps {
  /** 画的那张纸，剪下来时从这里飞出去 */
  sheet: RefObject<HTMLDivElement | null>;
  picture: ImageData;
  /** 已经剪走的：这些地方是洞，看得见底下的垫板 */
  gone: readonly Piece[];
  /** 拿在手里的一片：在原来的地方抬起来一点，旁边的画变淡，漏了哪里一眼就看得出 */
  hand?: Piece;
  /** 正在剪 */
  busy: boolean;
  /** 这会儿不能剪：还没选好剪谁 */
  locked: boolean;
  label: string;
  /** 点了一下 */
  onTap: (point: Point) => void;
  /** 按住画了一圈 */
  onLoop: (loop: Loop) => void;
  /** 键盘上按退格，撤回上一下 */
  onUndo?: () => void;
}

/** 点下去手难免动一动：在屏幕上只挪了这么几个像素，还算点，不算画 */
const STILL: Record<string, number> = { mouse: 7, pen: 10, touch: 16 };
const UP = -Math.PI / 2;
const ARROWS: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** 摊在剪纸台上的一张画：点一下，剪下点到的；按住画一圈，剪刀跟着走。角色贴着画边时，可以从画外面起笔。 */
export function SnipSheet({ sheet: paper, picture, gone, hand, busy, locked, label, onTap, onLoop, onUndo }: SnipSheetProps) {
  const { width, height } = picture;
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const line = useRef<SVGGElement | null>(null);
  const tool = useRef<SVGGElement | null>(null);
  const loop = useRef<[number, number][] | null>(null);
  /** 从哪里点下去的（屏幕上），挪开了没有 */
  const press = useRef({ x: 0, y: 0, still: 0, drawing: false });
  const last = useRef({ x: 0, y: 0, angle: UP, cut: 0 });
  /** 用键盘时，剪刀尖在哪里 */
  const aim = useRef<Point>([width / 2, height / 2]);
  /** 刚才点的地方，剪好之前一圈圈地亮 */
  const [dot, setDot] = useState<{ x: number; y: number; k: number } | null>(null);

  useEffect(() => {
    const sheet = new ImageData(new Uint8ClampedArray(picture.data), width, height);
    for (const piece of gone) {
      for (let i = 0; i < piece.cover.length; i++) {
        const at = ((piece.y + Math.floor(i / piece.width)) * width + piece.x + (i % piece.width)) * 4 + 3;
        if (piece.cover[i]) sheet.data[at] *= 1 - piece.cover[i];
      }
    }
    canvas.current?.getContext('2d')?.putImageData(sheet, 0, 0);
  }, [picture, gone, width, height]);

  const trace = (points: [number, number][] | null, closed = false) => {
    const d = points ? `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}${closed ? 'Z' : ''}` : '';
    line.current?.querySelectorAll('path').forEach((path) => path.setAttribute('d', d));
  };
  useEffect(() => {
    if (!busy) trace(null);
  }, [busy, gone]);
  useEffect(() => {
    if (busy || !dot) return undefined;
    const wait = window.setTimeout(() => setDot(null), 320);
    return () => window.clearTimeout(wait);
  }, [busy, dot]);

  const boxOf = () => (paper.current as HTMLDivElement).getBoundingClientRect();
  const spot = (event: { clientX: number; clientY: number }, box: DOMRect): [number, number] => [((event.clientX - box.left) * width) / box.width, ((event.clientY - box.top) * height) / box.height];

  /** 剪刀尖放到这里，朝着走的方向 */
  const steer = ([x, y]: Point, box: DOMRect) => {
    const scale = width / box.width;
    const was = last.current;
    const far = Math.hypot(x - was.x, y - was.y) / scale;
    if (far > 7) {
      const turn = Math.atan2(y - was.y, x - was.x) - was.angle;
      was.angle += Math.atan2(Math.sin(turn), Math.cos(turn)) * (press.current.drawing ? 0.55 : 0);
      was.x = x;
      was.y = y;
      was.cut += press.current.drawing ? far : 0;
    }
    if (was.cut > 44) {
      was.cut = 0;
      window.StarrySound?.sfx('snip');
    }
    tool.current?.setAttribute('transform', `translate(${x} ${y}) scale(${scale}) rotate(${(was.angle * 180) / Math.PI}) translate(-46 0)`);
  };

  const tap = ([x, y]: Point) => {
    const point: Point = [Math.min(width - 1, Math.max(0, x)), Math.min(height - 1, Math.max(0, y))];
    window.StarrySound?.sfx('snip');
    setDot({ x: point[0], y: point[1], k: width / boxOf().width });
    onTap(point);
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (busy || locked || event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = boxOf();
    const start = spot(event, box);
    loop.current = [start];
    press.current = { x: event.clientX, y: event.clientY, still: STILL[event.pointerType] ?? STILL.mouse, drawing: false };
    last.current = { x: start[0], y: start[1], angle: UP, cut: 0 };
    delete event.currentTarget.dataset.keys;
    event.currentTarget.dataset.press = '';
    steer(start, box);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) return;
    const box = boxOf();
    const { x: x0, y: y0, still } = press.current;
    if (loop.current) {
      const steps = event.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const step of steps.length > 0 ? steps : [event]) {
        const next = spot(step, box);
        const [x, y] = loop.current[loop.current.length - 1];
        if (Math.hypot(next[0] - x, next[1] - y) > 1.5) loop.current.push(next);
      }
      if (!press.current.drawing && Math.hypot(event.clientX - x0, event.clientY - y0) > still) {
        press.current.drawing = true;
        event.currentTarget.dataset.cutting = '';
      }
      if (press.current.drawing) trace(loop.current);
    }
    aim.current = spot(event, box);
    steer(aim.current, box);
  };
  const lift = (node: HTMLDivElement) => {
    loop.current = null;
    press.current.drawing = false;
    delete node.dataset.press;
    delete node.dataset.cutting;
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const points = loop.current;
    const { drawing, still } = press.current;
    if (!points || !event.isPrimary) return;
    lift(event.currentTarget);
    const [xs, ys] = [0, 1].map((q) => points.map((point) => point[q]));
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // 按着抖了一小团，也是想点一下
    if (!drawing || (Math.max(right - left, bottom - top) * boxOf().width) / width < still * 1.8) {
      trace(null);
      tap(drawing ? [(left + right) / 2, (top + bottom) / 2] : points[0]);
      return;
    }
    trace(points, true);
    onLoop(points);
  };

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const way = ARROWS[event.key];
    const back = event.key === 'Backspace' || (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey));
    if (way && !locked) {
      const step = (width / 60) * (event.shiftKey ? 4 : 1);
      const [x, y] = aim.current;
      aim.current = [Math.min(width - 1, Math.max(0, x + way[0] * step)), Math.min(height - 1, Math.max(0, y + way[1] * step))];
      last.current.angle = UP;
      event.currentTarget.dataset.keys = '';
      steer(aim.current, boxOf());
    } else if ((event.key === 'Enter' || event.key === ' ') && !locked) {
      if (!busy && !event.repeat) tap(aim.current);
    } else if (back && onUndo) {
      if (!busy) onUndo();
    } else return;
    event.preventDefault();
  };

  return (
    <div
      className="cut-reach"
      role="application"
      aria-label={`${label}。按方向键挪剪刀，按回车剪下来${onUndo ? '，按退格撤回' : ''}`}
      tabIndex={locked ? -1 : 0}
      data-busy={busy || undefined}
      data-locked={locked || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={(event) => {
        lift(event.currentTarget);
        trace(null);
      }}
      onKeyDown={keys}
      onFocus={(event) => {
        if (!event.currentTarget.matches(':focus-visible')) return;
        event.currentTarget.dataset.keys = '';
        steer(aim.current, boxOf());
      }}
      onBlur={(event) => delete event.currentTarget.dataset.keys}
    >
      <div ref={paper} className="cut-paper" data-hand={hand ? '' : undefined} style={{ '--r': width / height } as React.CSSProperties}>
        <canvas ref={canvas} width={width} height={height} role="img" aria-label={label} />
        {hand && <InHand piece={hand} width={width} height={height} />}
        <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          <g ref={line} className="cut-line">
            <path />
            <path />
          </g>
          {dot && (
            <g className="cut-dot" transform={`translate(${dot.x} ${dot.y}) scale(${dot.k})`}>
              <circle r="22" />
              <circle r="4.5" />
            </g>
          )}
          <g ref={tool} className="cut-scissors">
            {[1, -1].map((side) => (
              <g key={side} transform={`scale(1 ${side})`}>
                <g className="cut-blade">
                  <path d="M46 1C31 9 12 8-1 4L-13-7-8-11C3-5 27-2 46 1Z" />
                  <ellipse cx="-22" cy="-15" rx="13" ry="9.5" transform="rotate(32 -22 -15)" />
                </g>
              </g>
            ))}
            <circle r="2.6" />
          </g>
        </svg>
      </div>
    </div>
  );
}

function InHand({ piece, width, height }: { piece: Piece; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(piece.data, piece.width, piece.height), 0, 0);
  }, [piece]);
  const part = (v: number, all: number) => `${(v / all) * 100}%`;
  const style = { left: part(piece.x, width), top: part(piece.y, height), width: part(piece.width, width), height: part(piece.height, height) };
  return <canvas ref={canvas} className="cut-hand" width={piece.width} height={piece.height} style={style} aria-hidden="true" />;
}
