import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { FilmStage, type FilmStageHandle } from '../../components/FilmStage';
import { FilmStrip } from '../../components/FilmStrip';
import { ShotPicture } from '../../components/ShotPicture';
import { SoundButton } from '../../components/SoundButton';
import { creditsOf, filmOf } from '../../lib/animation/books';
import type { FilmStagePlayer } from '../../lib/animation/engine';
import type { FilmScript } from '../../lib/animation/film-script.mjs';
import type { FilmProject } from '../../lib/animation/types';
import type { Studio } from './useStudio';

interface TheaterProps {
  studio: Studio;
  script: FilmScript;
  changed?: string;
  shown: boolean;
  muted: boolean;
  onMuted: (muted: boolean) => void;
  /** 正演到哪一段的第几秒；片头片尾时是 null */
  onSpot: (spot: FilmStagePlayer['spot']) => void;
  onEnd: () => void;
  captions: boolean;
  onCaptions: (on: boolean) => void;
  /** 放完以后盖在画面上的卡片 */
  after: ReactNode;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** 放映厅：拉开幕布放整片，下面的胶片就是进度条。 */
export function Theater({ studio, script, changed, shown, muted, onMuted, onSpot, onEnd, captions, onCaptions, after }: TheaterProps) {
  const { book, director } = studio.project as FilmProject;
  const room = useRef<HTMLDivElement | null>(null);
  const stage = useRef<FilmStageHandle | null>(null);
  const bar = useRef<HTMLInputElement | null>(null);
  const label = useRef<HTMLSpanElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [slow, setSlow] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);

  const film = useMemo(() => filmOf(book, script, creditsOf(book, director)), [book, script, director]);
  const frames = useMemo(
    () =>
      script.segments.map((segment) => {
        const { title } = book.segments.find((item) => item.segmentId === segment.segmentId) ?? { title: '' };
        const fixed = segment.segmentId === changed;
        return {
          id: segment.segmentId,
          title: `${segment.order} ${title}`,
          picture: <ShotPicture film={filmOf(book, segment)} at={0.62} label={title} />,
          badge: fixed ? '刚改过' : undefined,
          tone: fixed ? ('changed' as const) : undefined,
        };
      }),
    [book, script, changed],
  );

  const startOf = (segmentId: string | null, time = 0) => {
    if (!segmentId) return 0;
    const before = script.segments.slice(0, script.segments.findIndex((segment) => segment.segmentId === segmentId));
    return (window.StarryStage?.PRE ?? 0) + before.reduce((sum, segment) => sum + segment.seconds, 0) + Math.max(time, before.length > 0 ? 0.3 : 0);
  };
  const playFrom = (time: number) => {
    setEnded(false);
    stage.current?.seek(time);
    stage.current?.play();
  };

  const loaded = useRef(film);
  useEffect(() => {
    if (loaded.current === film) playFrom(startOf(studio.cue.segmentId, studio.cue.time));
    loaded.current = film; // 换了新片：装好以后它自己会从 startAt 开始放
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio.cue, film]);

  const onTime = (time: number, player: FilmStagePlayer) => {
    if (bar.current) {
      bar.current.max = String(player.duration);
      bar.current.value = String(time);
      bar.current.style.setProperty('--at', String(player.duration ? time / player.duration : 0));
    }
    if (label.current) label.current.textContent = `${clock(time)} / ${clock(player.duration)}`;
    const { spot } = player;
    if (spot) {
      const segment = script.segments.find((item) => item.segmentId === spot.segmentId);
      room.current?.style.setProperty('--part', String(segment ? Math.min(1, spot.time / segment.seconds) : 0));
    }
    setCurrent(spot?.segmentId ?? null);
    onSpot(spot);
  };

  return (
    <div className="film-theater" ref={room} data-playing={playing || undefined}>
      <div className="film-theater-screen">
        <FilmStage
          ref={stage}
          film={film}
          label={`动画《${book.title}》`}
          autoPlay
          startAt={startOf(studio.cue.segmentId, studio.cue.time)}
          sound
          captions={captions}
          rate={slow ? 0.5 : 1}
          active={shown}
          onTime={onTime}
          onPlaying={(on) => {
            setPlaying(on);
            if (on) setEnded(false);
          }}
          onEnd={() => {
            setEnded(true);
            onEnd();
          }}
        />
        <button type="button" className="film-theater-hit" aria-label={playing ? '停一下' : '接着放'} onClick={() => stage.current?.toggle()}>
          {!playing && !ended && (
            <span className="film-play" aria-hidden="true">
              <PlayIcon size={26} />
            </span>
          )}
        </button>
        {ended && <div className="film-theater-after">{after}</div>}
      </div>

      <div className="film-theater-bar">
        <button type="button" className="film-icon-button" aria-label={playing ? '停一下' : '接着放'} onClick={() => stage.current?.toggle()}>
          {playing ? <PauseIcon /> : <PlayIcon size={18} />}
        </button>
        <input ref={bar} type="range" min={0} step={0.05} defaultValue={0} aria-label="放到哪里了" style={{ '--at': 0 } as CSSProperties} onChange={(event) => stage.current?.seek(Number(event.target.value))} />
        <span className="film-theater-time" ref={label} />
        <button type="button" className="film-theater-switch" aria-pressed={slow} onClick={() => setSlow(!slow)}>
          慢放
        </button>
        <button type="button" className="film-theater-switch" aria-pressed={captions} onClick={() => onCaptions(!captions)}>
          字幕
        </button>
        <SoundButton muted={muted} onChange={onMuted} />
        <button type="button" className="film-icon-button" aria-label="全屏看" title="全屏看" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : room.current?.requestFullscreen())}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </svg>
        </button>
      </div>

      <FilmStrip label="点一格，从那一段放起" frames={frames} current={current} onPick={(id) => playFrom(startOf(id))} />
    </div>
  );
}

function PlayIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M6 4.2a.8.8 0 0 1 1.2-.7l9 5.8a.8.8 0 0 1 0 1.4l-9 5.8A.8.8 0 0 1 6 15.8V4.2Z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <rect x="4.5" y="3.5" width="4" height="13" rx="1.2" />
      <rect x="11.5" y="3.5" width="4" height="13" rx="1.2" />
    </svg>
  );
}
