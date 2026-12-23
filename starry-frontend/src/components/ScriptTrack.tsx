import { forwardRef, useImperativeHandle, useRef, type CSSProperties } from 'react';
import type { FilmCast, ScriptLine } from '../lib/animation/film-script.mjs';
import '../styles/animation.css';

export interface ScriptTrackHandle {
  /** 演到这一段的第几秒 */
  at(time: number): void;
}

export interface ScriptTrackProps {
  lines: readonly ScriptLine[];
  seconds: number;
  cast: readonly FilmCast[];
  onPick?: (time: number) => void;
}

const COLORS = ['#7E5BE0', '#F0803C', '#17A08A', '#E0609A', '#3E8FE0', '#B58A1E'];

function colorOf(line: ScriptLine, cast: readonly FilmCast[]): string {
  if (line.kind === 'camera') return '#2F80DD';
  if (line.kind === 'effect') return '#E3A21A';
  const index = cast.findIndex((actor) => actor.id === line.actor);
  return index < 0 ? '#5B6C86' : COLORS[index % COLORS.length];
}

/** 剧本条：每行一个动作，右边的色条是它从第几秒演到第几秒；竖线走到哪，就演到哪。 */
export const ScriptTrack = forwardRef<ScriptTrackHandle, ScriptTrackProps>(function ScriptTrack({ lines, seconds, cast, onPick }, ref) {
  const box = useRef<HTMLOListElement | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      at(time) {
        const list = box.current;
        if (!list) return;
        list.style.setProperty('--now', String(Math.min(1, Math.max(0, time / seconds))));
        list.dataset.on = time > 0.02 && time < seconds - 0.02 ? 'yes' : 'no';
        lines.forEach((line, index) => {
          const row = list.children[index] as HTMLElement | undefined;
          if (row) row.dataset.state = time >= line.end ? 'done' : time >= line.start ? 'now' : 'wait';
        });
      },
    }),
    [lines, seconds],
  );

  return (
    <ol className="script-track" ref={box} aria-label="这一段的剧本">
      {lines.map((line, index) => (
        <li
          key={`${line.kind}-${index}-${line.text}`}
          data-extra={line.extra}
          style={{ '--ink': colorOf(line, cast), '--from': line.start / seconds, '--to': Math.min(1, line.end / seconds) } as CSSProperties}
        >
          <button type="button" disabled={!onPick} title={`从第 ${line.start} 秒演到第 ${line.end} 秒`} onClick={() => onPick?.(line.start)}>
            <span className="script-track-text">
              {line.text}
              {line.extra && <em>小蓝加的</em>}
            </span>
            <span className="script-track-lane" aria-hidden="true">
              <i />
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
});
