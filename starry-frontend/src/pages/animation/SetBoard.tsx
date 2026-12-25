import { useEffect, useMemo, useRef, useState } from 'react';
import { FilmStage, type FilmStageHandle } from '../../components/FilmStage';
import { FilmStrip } from '../../components/FilmStrip';
import { ScriptTrack, type ScriptTrackHandle } from '../../components/ScriptTrack';
import { ShotPicture } from '../../components/ShotPicture';
import { filmOf, linesOf, rehearse } from '../../lib/animation/books';
import { isMine, preparedCount } from '../../lib/animation/takes';
import type { FilmProject } from '../../lib/animation/types';
import { CutProgress, QuickPanel } from './QuickPanel';
import type { Studio } from './useStudio';

/** 拍摄现场：小蓝先照准备好的演法演着，学生说一句就换成他的，剧本多一行。整片脚本出来后，下面多一条五格胶片。 */
export function SetBoard({ studio, shown }: { studio: Studio; shown: boolean }) {
  const project = studio.project as FilmProject;
  const { book, ideas } = project;
  const segment = book.segments[studio.active];
  const said = ideas[segment.segmentId];
  const mine = isMine(segment, said);
  const overview = studio.phase === 'script';
  /** 还没轮到学生说话：一遍遍轻声演着，看得出在排练、没卡住 */
  const looping = !mine && !overview;

  const stage = useRef<FilmStageHandle | null>(null);
  const track = useRef<ScriptTrackHandle | null>(null);
  const [playing, setPlaying] = useState(false);

  const script = useMemo(() => rehearse(segment, said), [segment, said]);
  /* 插画书只看这一段的画：别的段剪好了角色，这一段不用从头再演 */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const film = useMemo(() => filmOf(book, script), [book.art === 'page' ? segment : book, script]);
  const lines = useMemo(() => linesOf(book, script), [book, script]);
  const frames = useMemo(
    () =>
      overview
        ? book.segments.map((item) => {
            const words = ideas[item.segmentId];
            const own = isMine(item, words);
            return {
              id: item.segmentId,
              title: `${item.order} ${item.title}`,
              picture: <ShotPicture film={filmOf(book, rehearse(item, words))} label={item.title} />,
              badge: own ? (preparedCount(item, words) > 0 ? '你改的' : '你写的') : undefined,
              tone: own ? ('mine' as const) : ('plain' as const),
            };
          })
        : [],
    [book, ideas, overview],
  );

  const playFrom = (time: number) => {
    stage.current?.seek(time);
    stage.current?.play();
  };

  /* 说了「再演一遍」 */
  const seen = useRef(studio.cue);
  useEffect(() => {
    if (seen.current !== studio.cue) playFrom(0);
    seen.current = studio.cue;
  }, [studio.cue]);

  const take = `${segment.segmentId}-${said?.join('；') ?? ''}`;

  return (
    <div className="film-set" data-overview={overview || undefined}>
      <div className="film-set-stage">
        <div className="film-clapper" key={take}>
          <i aria-hidden="true" />
          <em>彩排</em>
          <strong>第 {segment.order} 场</strong>
          <span>{segment.title}</span>
          <small>
            {mine ? '照你说的演' : '小蓝准备的演法'} · 约 {Math.round(script.seconds)} 秒
          </small>
        </div>
        <div className="film-set-screen">
          <FilmStage
            ref={stage}
            film={film}
            label={`彩排第 ${segment.order} 段：${segment.title}`}
            autoPlay
            loop={looping}
            sound={!looping}
            active={shown}
            onTime={(time) => track.current?.at(time)}
            onPlaying={setPlaying}
          />
          <button type="button" className="film-set-hit" aria-label={playing ? '停一下' : '再演一遍'} onClick={() => stage.current?.toggle()}>
            {!playing && (
              <span className="film-set-again">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" />
                </svg>
                再演一遍
              </span>
            )}
          </button>
          <CutProgress cutting={studio.cutting} />
        </div>
      </div>

      <p className="film-set-tip">
        这是彩排。想改就跟小蓝说，或者点「改一改」；都满意了，点<b>「生成动画」</b>看整部片子。
      </p>

      {overview && <FilmStrip label="整片的五段" frames={frames} current={segment.segmentId} onPick={(id) => studio.setActive(book.segments.findIndex((item) => item.segmentId === id))} />}

      <QuickPanel studio={studio} index={studio.active} script={script} />

      <div className="film-set-notes">
        <section className="film-story">
          <h3>
            书里写的<small>第 {segment.pageNumbers.join('、')} 页</small>
          </h3>
          <p>{segment.sourceText}</p>
        </section>
        <section className="film-paper">
          <h3>
            剧本
            <small>{mine ? '你说一句，我写一行' : '小蓝先写的，你说一句就换成你的'}</small>
          </h3>
          <ScriptTrack key={take} ref={track} lines={lines} seconds={script.seconds} cast={segment.cast} onPick={playFrom} />
          {script.note && (
            <p className="film-live-note">
              <b>小蓝的心思</b>
              {script.note}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
