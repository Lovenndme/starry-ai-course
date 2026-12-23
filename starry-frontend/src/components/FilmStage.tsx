import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { loadStage, type FilmStagePlayer, type StageFilm } from '../lib/animation/engine';

export interface FilmStageHandle {
  play(): void;
  pause(): void;
  toggle(): void;
  seek(time: number): void;
  readonly player: FilmStagePlayer | null;
}

export interface FilmStageProps {
  /** 换一个对象就重新装片；null 表示还没有片子 */
  film: StageFilm | null;
  label: string;
  /** 装好片子后自动放；不放时停在 startAt 这一刻 */
  autoPlay?: boolean;
  startAt?: number;
  loop?: boolean;
  sound?: boolean;
  captions?: boolean;
  rate?: number;
  /** 所在页面切走时传 false，先停下来 */
  active?: boolean;
  className?: string;
  onTime?: (time: number, player: FilmStagePlayer) => void;
  onPlaying?: (playing: boolean) => void;
  onEnd?: () => void;
  onReady?: (player: FilmStagePlayer) => void;
}

const settings = ({ loop = false, sound = false, captions = true, rate = 1 }: FilmStageProps) => ({ loop, sound, captions, rate });
const still = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 一块 16:9 的放映画布：把放映引擎接进 React。 */
export const FilmStage = forwardRef<FilmStageHandle, FilmStageProps>(function FilmStage(props, ref) {
  const { film, label, active = true, className } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<FilmStagePlayer | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const wasPlaying = useRef(false);
  const [failed, setFailed] = useState(false);

  useImperativeHandle(ref, () => ({
    play: () => playerRef.current?.play(),
    pause: () => playerRef.current?.pause(),
    toggle: () => {
      const player = playerRef.current;
      if (player?.playing) player.pause();
      else player?.play();
    },
    seek: (time) => playerRef.current?.seek(time),
    get player() {
      return playerRef.current;
    },
  }));

  useEffect(() => {
    if (!film) return undefined;
    let gone = false;
    setFailed(false);
    void loadStage()
      .then((engine) => {
        if (gone || !canvasRef.current) return undefined;
        let playing = false;
        playerRef.current ??= new engine.Stage(canvasRef.current, {
          ...settings(latest.current),
          onTime: (time, player) => {
            latest.current.onTime?.(time, player);
            if (player.playing !== playing) {
              playing = player.playing;
              latest.current.onPlaying?.(playing);
            }
          },
          onEnd: () => latest.current.onEnd?.(),
        });
        const player = playerRef.current;
        player.pause();
        return player.load(film).then(() => {
          if (gone) return;
          const { autoPlay, startAt = 0, onReady, active: shown = true } = latest.current;
          player.seek(startAt);
          onReady?.(player);
          if (autoPlay && !still()) {
            if (shown) player.play();
            else wasPlaying.current = true;
          }
        });
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      playerRef.current?.pause();
    };
  }, [film]);

  useEffect(() => {
    if (playerRef.current) Object.assign(playerRef.current.opt, settings(props));
  });

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (!active) {
      wasPlaying.current = player.playing;
      player.pause();
    } else if (wasPlaying.current) {
      wasPlaying.current = false;
      player.play();
    }
  }, [active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const watch = new ResizeObserver(() => {
      if (playerRef.current && !playerRef.current.playing) playerRef.current.draw();
    });
    watch.observe(canvas);
    return () => {
      watch.disconnect();
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, []);

  return (
    <div className={`film-stage${className ? ` ${className}` : ''}`}>
      <canvas ref={canvasRef} role="img" aria-label={label} />
      {failed && <p className="film-stage-failed">画面没有加载出来，刷新页面再试一次吧。</p>}
    </div>
  );
});
