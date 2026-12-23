import { useEffect, useMemo, useRef, useState } from 'react';
import { FilmStage, type FilmStageHandle } from '../../components/FilmStage';
import { FilmStrip } from '../../components/FilmStrip';
import { ScriptTrack, type ScriptTrackHandle } from '../../components/ScriptTrack';
import { ShotPicture } from '../../components/ShotPicture';
import { filmOf, isStudentIdea, linesOf, rehearse, stillOf } from '../../lib/animation/books';
import type { FilmProject } from '../../lib/animation/types';
import type { Studio } from './useStudio';

/** 拍摄现场：说一句，角色照着演一遍，剧本多一行。整片脚本出来后，下面多一条五格胶片。 */
export function SetBoard({ studio, shown }: { studio: Studio; shown: boolean }) {
  const project = studio.project as FilmProject;
  const { book, ideas } = project;
  const segment = book.segments[studio.active];
  const said = ideas[segment.segmentId];
  const overview = studio.phase === 'script';

  const stage = useRef<FilmStageHandle | null>(null);
  const track = useRef<ScriptTrackHandle | null>(null);
  const [playing, setPlaying] = useState(false);
  /** 还没说话时，先看看小蓝准备的演法 */
  const [peek, setPeek] = useState<string | null>(null);

  const acting = Boolean(said?.length) || overview || peek === segment.segmentId;
  const script = useMemo(() => rehearse(segment, said), [segment, said]);
  const film = useMemo(() => filmOf(book, acting ? script : stillOf(script)), [book, script, acting]);
  const lines = useMemo(() => linesOf(book, script), [book, script]);
  const frames = useMemo(
    () =>
      overview
        ? book.segments.map((item) => {
            const mine = isStudentIdea(ideas, item.segmentId);
            return {
              id: item.segmentId,
              title: `${item.order} ${item.title}`,
              picture: <ShotPicture film={filmOf(book, rehearse(item, ideas[item.segmentId]))} label={item.title} />,
              badge: mine ? '你写的' : undefined,
              tone: mine ? ('mine' as const) : ('plain' as const),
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

  return (
    <div className="film-set" data-overview={overview || undefined}>
      <div className="film-set-main">
        <div className="film-set-stage">
          <div className="film-clapper" key={`${segment.segmentId}-${said?.length ?? 0}`}>
            <i aria-hidden="true" />
            <strong>第 {segment.order} 场</strong>
            {said && <em>第 {said.length} 次</em>}
            <span>{segment.title}</span>
            <small>
              第 {segment.pageNumbers.join('、')} 页 · 约 {Math.round(script.seconds)} 秒
            </small>
          </div>
          <div className="film-set-screen">
            <FilmStage
              ref={stage}
              film={film}
              label={`第 ${segment.order} 段：${segment.title}`}
              autoPlay
              loop={!acting}
              sound={acting}
              captions={acting}
              active={shown}
              onTime={(time) => track.current?.at(time)}
              onPlaying={setPlaying}
            />
            {!acting && <span className="film-set-wait">演员就位，等你喊动作</span>}
            {acting && (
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
            )}
            {book.art !== 'cutout' && (
              <button type="button" className="film-set-cut" onClick={studio.openDesk}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {book.art === 'page' ? (
                    <>
                      <path d="M20 4 8.6 15.4M14.5 14.5 20 20M8.6 8.6 12 12" />
                      <circle cx="6" cy="6" r="3" />
                      <circle cx="6" cy="18" r="3" />
                    </>
                  ) : (
                    <path d="M4 20l1.2-4.6L16.6 4a2.1 2.1 0 0 1 3 0l.4.4a2.1 2.1 0 0 1 0 3L8.6 18.8zM14.4 6.2l3.4 3.4" />
                  )}
                </svg>
                {book.art === 'page' ? '剪下角色' : '自己画演员'}
              </button>
            )}
          </div>
        </div>
        <div className="film-set-notes">
          <section className="film-story">
            <h3>书里写的</h3>
            <p>{segment.sourceText}</p>
          </section>
          <section className="film-paper">
            <h3>
              剧本
              {acting && !said && <small>小蓝准备的演法</small>}
            </h3>
            {acting ? (
              <>
                <ScriptTrack key={`${segment.segmentId}-${said?.length ?? 0}`} ref={track} lines={lines} seconds={script.seconds} cast={segment.cast} onPick={playFrom} />
                {script.note && (
                  <p className="film-live-note">
                    <b>小蓝的心思</b>
                    {script.note}
                  </p>
                )}
              </>
            ) : (
              <p className="film-paper-empty">
                你说一句，我写一行。
                <button type="button" onClick={() => setPeek(segment.segmentId)}>
                  先看看小蓝准备的演法
                </button>
              </p>
            )}
          </section>
        </div>
      </div>
      {overview && <FilmStrip label="整片的五段" frames={frames} current={segment.segmentId} onPick={(id) => studio.setActive(book.segments.findIndex((item) => item.segmentId === id))} />}
    </div>
  );
}
