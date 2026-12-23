import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import type { Loop, Piece } from '../../lib/animation/scissors';

interface SnipSheetProps {
  /** 画的那张纸，剪下来时从这里飞出去 */
  sheet: RefObject<HTMLDivElement | null>;
  picture: ImageData;
  /** 已经剪走的：这些地方是洞，看得见底下的垫板 */
  gone: readonly Piece[];
  /** 正沿着刚画的线剪 */
  busy: boolean;
  /** 这会儿不能画：还没选好剪谁，或者正等着回答脸朝哪边 */
  locked: boolean;
  label: string;
  onLoop: (loop: Loop) => void;
}

/** 摊在剪纸台上的一张画：按住画一圈，剪刀跟着走。角色贴着画边时，可以从画外面起笔。 */
export function SnipSheet({ sheet: paper, picture, gone, busy, locked, label, onLoop }: SnipSheetProps) {
  const { width, height } = picture;
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const line = useRef<SVGGElement | null>(null);
  const tool = useRef<SVGGElement | null>(null);
  const loop = useRef<[number, number][] | null>(null);
  const last = useRef({ x: 0, y: 0, angle: 0, cut: 0 });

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

  const spot = (event: { clientX: number; clientY: number }, box: DOMRect): [number, number] => [((event.clientX - box.left) * width) / box.width, ((event.clientY - box.top) * height) / box.height];

  /** 剪刀放到这里，尖头朝着走的方向 */
  const steer = ([x, y]: [number, number], box: DOMRect) => {
    const scale = width / box.width;
    const was = last.current;
    const far = Math.hypot(x - was.x, y - was.y) / scale;
    if (far > 7) {
      const turn = Math.atan2(y - was.y, x - was.x) - was.angle;
      was.angle += Math.atan2(Math.sin(turn), Math.cos(turn)) * (loop.current ? 0.55 : 0);
      was.x = x;
      was.y = y;
      was.cut += loop.current ? far : 0;
    }
    if (was.cut > 44) {
      was.cut = 0;
      window.StarrySound?.sfx('snip');
    }
    tool.current?.setAttribute('transform', `translate(${x} ${y}) scale(${scale}) rotate(${(was.angle * 180) / Math.PI})`);
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (busy || locked || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = (paper.current as HTMLDivElement).getBoundingClientRect();
    const start = spot(event, box);
    loop.current = [start];
    last.current = { x: start[0], y: start[1], angle: -Math.PI / 2, cut: 0 };
    event.currentTarget.dataset.cutting = '';
    steer(start, box);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = (paper.current as HTMLDivElement).getBoundingClientRect();
    if (loop.current) {
      const steps = event.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const step of steps.length > 0 ? steps : [event]) {
        const next = spot(step, box);
        const [x, y] = loop.current[loop.current.length - 1];
        if (Math.hypot(next[0] - x, next[1] - y) > 1.5) loop.current.push(next);
      }
      trace(loop.current);
    }
    steer(spot(event, box), box);
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const points = loop.current;
    loop.current = null;
    delete event.currentTarget.dataset.cutting;
    if (!points) return;
    trace(points, true);
    onLoop(points);
  };

  return (
    <div
      className="cut-reach"
      data-busy={busy || undefined}
      data-locked={locked || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={(event) => {
        loop.current = null;
        delete event.currentTarget.dataset.cutting;
        trace(null);
      }}
    >
      <div ref={paper} className="cut-paper" style={{ '--r': width / height } as React.CSSProperties}>
        <canvas ref={canvas} width={width} height={height} role="img" aria-label={label} />
        <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          <g ref={line} className="cut-line">
            <path />
            <path />
          </g>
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
