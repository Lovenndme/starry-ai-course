import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { coursewareUrl } from '../lib/animation/engine';
import type { DemoFilm } from '../lib/animation/films';

export interface DemoFilmHandle {
  play(): void;
  pause(): void;
  toggle(): void;
  seek(time: number): void;
}

export interface DemoFilmVideoProps {
  film: DemoFilm;
  /** 只放这部片最值得学的那几秒；不写就从头放整部 */
  clip?: boolean;
  muted?: boolean;
  autoPlay?: boolean;
  onTime?: (time: number) => void;
  onPlaying?: (playing: boolean) => void;
  onEnd?: () => void;
}

export const posterOf = (film: DemoFilm) => coursewareUrl(`lesson3/films/${film.id}.webp`);
export const beatPictureOf = (film: DemoFilm, index: number) => coursewareUrl(`lesson3/films/${film.id}-${index + 1}.webp`);

/** 演示成片：一个真的视频文件。 */
export const DemoFilmVideo = forwardRef<DemoFilmHandle, DemoFilmVideoProps>(function DemoFilmVideo(props, ref) {
  const { film, clip, muted, autoPlay } = props;
  const video = useRef<HTMLVideoElement | null>(null);
  const latest = useRef(props);
  latest.current = props;

  const play = () => void video.current?.play().catch(() => latest.current.onPlaying?.(false));
  useImperativeHandle(ref, () => ({
    play,
    pause: () => video.current?.pause(),
    toggle: () => (video.current?.paused ? play() : video.current?.pause()),
    seek: (time) => {
      if (video.current) video.current.currentTime = time;
    },
  }));

  useEffect(() => {
    let id = 0;
    const tick = () => {
      id = requestAnimationFrame(tick);
      const player = video.current;
      if (!player || player.seeking || player.readyState < 2) return;
      latest.current.onTime?.(player.currentTime);
      if (latest.current.clip && !player.paused && player.currentTime >= latest.current.film.to) {
        player.pause();
        latest.current.onEnd?.();
      }
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    if (!video.current) return;
    video.current.currentTime = clip ? film.from : 0;
    if (autoPlay && (!clip || !window.matchMedia('(prefers-reduced-motion: reduce)').matches)) play();
  }, [film, clip, autoPlay]);

  return (
    <video
      ref={video}
      src={coursewareUrl(`lesson3/films/${film.id}.mp4`)}
      poster={posterOf(film)}
      muted={muted}
      playsInline
      preload="metadata"
      aria-label={`《${film.title}》`}
      onPlay={() => props.onPlaying?.(true)}
      onPause={() => props.onPlaying?.(false)}
      onEnded={() => props.onEnd?.()}
    />
  );
});
