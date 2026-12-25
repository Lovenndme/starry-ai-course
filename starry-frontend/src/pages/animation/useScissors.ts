import { useCallback, useEffect, useRef, useState } from 'react';
import { autoCut } from '../../lib/animation/cutter';
import { withCut } from '../../lib/animation/project';
import type { FilmProject, SegmentCut } from '../../lib/animation/types';

export interface CutReport {
  /** 这台电脑用不了剪刀，就是 false */
  able: boolean;
  /** 剪好的都换上以后的片子 */
  film: FilmProject;
  /** 还没有角色剪下来的几段，从 1 数 */
  missing: number[];
  /** 看过了，一个角色都没认出来的几段 */
  looked: string[];
}

interface ScissorsOptions {
  film: () => FilmProject | null;
  /** 学生正看着哪一段，先剪哪一段 */
  looking: () => string | undefined;
  /** 先别换上：正在放映，或者学生自己正在剪 */
  hold: () => boolean;
  /** 换上了几段 */
  onPlace: (film: FilmProject, segmentIds: string[]) => void;
  onDone: (report: CutReport) => void;
}

/** 整张画还没动过的段。学生自己剪过、贴回去过的，一律不动 */
const untouched = (film: FilmProject) => film.book.segments.filter(({ image, cut, whole }) => image && !cut && !whole);

/** 换上剪好的几段 */
function dress(film: FilmProject, ready: ReadonlyMap<string, SegmentCut>): { film: FilmProject; placed: string[] } {
  const placed = untouched(film).map(({ segmentId }) => segmentId).filter((segmentId) => ready.has(segmentId));
  return { film: placed.reduce((next, segmentId) => withCut(next, segmentId, ready.get(segmentId)), film), placed };
}

/** 小蓝自动剪角色。学生照常说、照常看，剪好一段换上一段。 */
export function useScissors(options: ScissorsOptions) {
  const latest = useRef(options);
  latest.current = options;
  const job = useRef<{ stop: AbortController; ready: Map<string, SegmentCut>; done: Promise<void> | null } | null>(null);
  /** 剪好了几段、一共几段；没在剪就是 null */
  const [cutting, setCutting] = useState<{ done: number; total: number } | null>(null);

  const stop = useCallback(() => {
    job.current?.stop.abort();
    job.current = null;
    setCutting(null);
  }, []);
  useEffect(() => stop, [stop]);

  /** 把手上剪好的都换上 */
  const place = useCallback(() => {
    const film = latest.current.film();
    const ready = job.current?.ready;
    if (!film || !ready || ready.size === 0) return;
    const next = dress(film, ready);
    ready.clear();
    if (next.placed.length > 0) latest.current.onPlace(next.film, next.placed);
  }, []);

  const start = useCallback(
    (film: FilmProject) => {
      stop();
      const waiting = film.book.art === 'page' ? untouched(film).filter(({ segmentId }) => !film.looked?.includes(segmentId)) : [];
      if (waiting.length === 0) return;
      const control = new AbortController();
      const ready = new Map<string, SegmentCut>();
      const looked: string[] = [];
      let done = 0;
      const mine: NonNullable<typeof job.current> = { stop: control, ready, done: null };
      job.current = mine;
      setCutting({ done, total: waiting.length });
      mine.done = autoCut(film.book, {
        signal: control.signal,
        only: waiting.map(({ segmentId }) => segmentId),
        first: () => latest.current.looking(),
        onCut: (segmentId, cut) => {
          if (control.signal.aborted) return;
          if (cut) ready.set(segmentId, cut);
          else looked.push(segmentId);
          done += 1;
          setCutting({ done, total: waiting.length });
          if (!latest.current.hold()) place();
        },
      })
        .catch(() => false)
        .then((able) => {
          const now = latest.current.film();
          if (control.signal.aborted || !now) return;
          mine.done = null;
          setCutting(null);
          const { film: dressed } = dress(now, ready);
          const missing = untouched(dressed).filter(({ order }) => waiting.some((segment) => segment.order === order));
          latest.current.onDone({ able, film: dressed, missing: missing.map(({ order }) => order), looked });
        });
    },
    [place, stop],
  );

  return {
    cutting,
    start,
    stop,
    place,
    /** 剪好了、还没换上的这一段 */
    ready: (segmentId: string) => job.current?.ready.get(segmentId),
    /** 还在剪，就给出剪完的那一刻；没在剪就是 null */
    finished: () => job.current?.done ?? null,
  };
}
