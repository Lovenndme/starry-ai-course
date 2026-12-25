import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ScriptTrack, type ScriptTrackHandle } from '../../components/ScriptTrack';
import { ideaText, linesOf } from '../../lib/animation/books';
import type { FilmStagePlayer } from '../../lib/animation/engine';
import type { FilmScript } from '../../lib/animation/film-script.mjs';
import { isMine, mineCount, preparedCount } from '../../lib/animation/takes';
import type { FilmProject } from '../../lib/animation/types';
import type { Studio } from './useStudio';

/** 让聊天栏滚到这一行。只滚这一栏：手机上整页也能滚，别把画面推走 */
function reveal(row: Element | null | undefined) {
  const box = row?.closest('.pb-chat');
  if (!row || !box) return;
  const [at, view] = [row.getBoundingClientRect(), box.getBoundingClientRect()];
  const by = at.top < view.top ? at.top - view.top : Math.max(0, Math.min(at.bottom - view.bottom, at.top - view.top));
  if (by !== 0) box.scrollBy({ top: by, behavior: 'smooth' });
}

/** 开拍前：5 段想法排成一张整片脚本，哪段都能改。 */
export function ScriptSheet({ studio }: { studio: Studio }) {
  const project = studio.project as FilmProject;
  const { book, ideas, director } = project;
  const mine = mineCount(book, ideas);

  return (
    <div className="pb-qa-card film-sheet">
      <div className="pb-qa-sec-title">
        <span>30 秒整片脚本</span>
        <span className="pb-qa-sec-sub">
          你写了 {mine} 段 · 小蓝备了 {book.segments.length - mine} 段
        </span>
      </div>
      <ol>
        {book.segments.map((segment, index) => (
          <li key={segment.segmentId} data-on={index === studio.active || undefined}>
            <button type="button" className="film-sheet-pick" onClick={() => studio.setActive(index)}>
              <b>{segment.order}</b>
              <span>
                <strong>
                  {segment.title}
                  {isMine(segment, ideas[segment.segmentId]) && <em>{preparedCount(segment, ideas[segment.segmentId]) > 0 ? '你改的' : '你写的'}</em>}
                </strong>
                {ideaText(ideas, segment)}
              </span>
            </button>
            <button type="button" className="pb-qa-edit-btn" aria-label={`改第 ${segment.order} 段`} onClick={() => studio.enter(index)}>
              改
            </button>
          </li>
        ))}
      </ol>
      <label className="film-director">
        片头写的导演
        <input value={director} maxLength={8} onChange={(event) => studio.rename(event.target.value)} />
      </label>
      <div className="pb-qa-actions">
        <button type="button" className="pb-qa-btn-ghost film-go" onClick={studio.generate}>
          都满意了，生成动画
        </button>
      </div>
    </div>
  );
}

export interface LiveScriptHandle {
  at(spot: FilmStagePlayer['spot']): void;
}

/** 放映时：剧本跟着画面一行一行亮，点哪一行就从哪一行放起。 */
export const LiveScript = forwardRef<LiveScriptHandle, { project: FilmProject; script: FilmScript; changed?: string; onPick: (segmentId: string, time: number) => void }>(function LiveScript(
  { project, script, changed, onPick },
  ref,
) {
  const { book } = project;
  const [open, setOpen] = useState(script.segments[0].segmentId);
  const track = useRef<ScriptTrackHandle | null>(null);
  const list = useRef<HTMLOListElement | null>(null);
  const segment = script.segments.find((item) => item.segmentId === open) ?? script.segments[0];
  const cast = book.segments.find((item) => item.segmentId === segment.segmentId)?.cast ?? [];
  const lines = useMemo(() => linesOf(book, segment), [book, segment]);

  useImperativeHandle(
    ref,
    () => ({
      at(spot) {
        if (!spot) {
          track.current?.at(-1); // 片头片尾：没有哪一行在演
          return;
        }
        setOpen(spot.segmentId);
        if (spot.segmentId === segment.segmentId) track.current?.at(spot.time);
      },
    }),
    [segment],
  );

  useEffect(() => {
    reveal(list.current?.querySelector('[data-on]'));
  }, [segment]);

  return (
    <div className="pb-qa-card film-live">
      <div className="pb-qa-sec-title">
        <span>第 {script.version} 版剧本</span>
        <span className="pb-qa-sec-sub">点哪行，从哪行放</span>
      </div>
      <ol ref={list}>
        {script.segments.map((item) => {
          const on = item.segmentId === segment.segmentId;
          const title = book.segments.find((entry) => entry.segmentId === item.segmentId)?.title;
          return (
            <li key={item.segmentId} data-on={on || undefined}>
              <button type="button" className="film-live-head" onClick={() => onPick(item.segmentId, 0)}>
                <b>{item.order}</b>
                <strong>{title}</strong>
                {item.segmentId === changed && <em>刚改过</em>}
                <small>{item.seconds} 秒</small>
              </button>
              {on && (
                <>
                  <ScriptTrack ref={track} lines={lines} seconds={item.seconds} cast={cast} onPick={(time) => onPick(item.segmentId, time)} />
                  {item.note && (
                    <p className="film-live-note">
                      <b>小蓝的心思</b>
                      {item.note}
                    </p>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
});
