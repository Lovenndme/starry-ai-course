import { useMemo, useRef, type CSSProperties } from 'react';
import { FilmStage, type FilmStageHandle } from '../../components/FilmStage';
import { filmOf, linesOf } from '../../lib/animation/books';
import { compareScripts, type ChangedLine, type SegmentChange } from '../../lib/animation/director';
import type { FilmProject, FilmVersion } from '../../lib/animation/types';

/** 并排看两版：只放改过的那一段，两边一起开始。 */
export function CompareView({ project, before, after, shown, onClose }: { project: FilmProject; before: FilmVersion; after: FilmVersion; shown: boolean; onClose: () => void }) {
  const { book } = project;
  const segmentId = after.changed?.segmentId ?? '';
  const segment = book.segments.find((item) => item.segmentId === segmentId);
  const stages = useRef<(FilmStageHandle | null)[]>([]);
  const waiting = useRef(0);

  const sides = useMemo(
    () =>
      [before, after].map(({ script }) => {
        const own = script.segments.find((item) => item.segmentId === segmentId);
        return own ? { version: script.version, seconds: own.seconds, film: filmOf(book, own) } : null;
      }),
    [book, before, after, segmentId],
  );
  const change = useMemo(() => compareScripts(before.script, after.script, (item) => linesOf(book, item)).find((item) => item.segmentId === segmentId), [book, before, after, segmentId]);

  /* 两边都演完，歇一下再一起重来 */
  const onEnd = () => {
    waiting.current += 1;
    if (waiting.current < sides.length) return;
    waiting.current = 0;
    window.setTimeout(() => stages.current.forEach((stage) => (stage?.seek(0), stage?.play())), 900);
  };

  return (
    <div className="film-compare">
      <header>
        <h3>
          第 {segment?.order} 段 · {segment?.title}
        </h3>
        <p>你说：{after.changed?.note}</p>
      </header>
      <div className="film-compare-sides">
        {sides.map(
          (side, index) =>
            side && (
              <figure key={side.version}>
                <FilmStage ref={(handle) => void (stages.current[index] = handle)} film={side.film} label={`第 ${side.version} 版`} autoPlay captions={false} active={shown} onEnd={onEnd} />
                <figcaption>
                  <strong>第 {side.version} 版</strong>
                  {side.seconds} 秒
                </figcaption>
              </figure>
            ),
        )}
      </div>
      {change && <TwoTracks change={change} versions={[before.script.version, after.script.version]} />}
      <button type="button" className="pb-qa-btn-primary" onClick={onClose}>
        看好了
      </button>
    </div>
  );
}

/** 同一行剧本，两版各画一根时间条：哪行换了、哪行慢了，对着看就知道。 */
function TwoTracks({ change, versions }: { change: SegmentChange; versions: [number, number] }) {
  const all = Math.max(...change.seconds);
  return (
    <div className="film-two" style={{ '--was': change.seconds[0] / all, '--now': change.seconds[1] / all } as CSSProperties}>
      <p aria-hidden="true">
        <i data-side="was" />第 {versions[0]} 版
        <i data-side="now" />第 {versions[1]} 版
      </p>
      <ol>
        {change.lines.map((line, index) => (
          <li key={`${index}-${line.text}`} data-state={line.state}>
            <Words line={line} />
            <span className="film-two-lane" aria-hidden="true">
              {(['was', 'now'] as const).map((side) => {
                const bar = line[side];
                return <i key={side} data-side={side} style={bar && ({ '--from': bar.start / all, '--to': bar.end / all } as CSSProperties)} data-empty={!bar} />;
              })}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const Words = ({ line }: { line: ChangedLine }) => (line.state === 'gone' ? <del>{line.text}</del> : line.state === 'new' ? <ins>{line.text}</ins> : <span>{line.text}</span>);

/** 剧本改了哪几行：划掉的是上一版的，亮起来的是新的。 */
export function ChangeLines({ lines }: { lines: readonly ChangedLine[] }) {
  return (
    <ul className="film-change">
      {lines.map((line, index) => (
        <li key={`${index}-${line.text}`} data-state={line.state}>
          <Words line={line} />
        </li>
      ))}
    </ul>
  );
}
