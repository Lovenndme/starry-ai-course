import type { ReactNode } from 'react';
import '../styles/animation.css';

export interface FilmStripFrame {
  id: string;
  title: string;
  picture: ReactNode;
  note?: string;
  badge?: string;
  tone?: 'mine' | 'plain' | 'changed';
}

export interface FilmStripProps {
  frames: readonly FilmStripFrame[];
  current: string | null;
  label: string;
  onPick: (id: string) => void;
}

/** 一条胶片：每格一幕，点哪格看哪格。 */
export function FilmStrip({ frames, current, label, onPick }: FilmStripProps) {
  return (
    <div className="film-strip" role="group" aria-label={label}>
      <div className="film-strip-row">
        {frames.map((frame) => (
          <button key={frame.id} type="button" className="film-frame" aria-pressed={frame.id === current} data-tone={frame.tone} onClick={() => onPick(frame.id)}>
            <span className="film-frame-picture">
              {frame.picture}
              {frame.badge && <em>{frame.badge}</em>}
            </span>
            <strong>{frame.title}</strong>
            {frame.note && <small>{frame.note}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}
