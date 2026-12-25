import { useMemo, useRef, useState, type HTMLAttributes } from 'react';
import type { FilmCast, FilmScriptSegment } from '../../lib/animation/film-script.mjs';
import { versionOf } from '../../lib/animation/project';
import { RETAKE_NOTE, actTweaks, isMine, moversOf, nextTake, paceTweaks, type Tweak } from '../../lib/animation/takes';
import type { FilmBookSegment, FilmProject } from '../../lib/animation/types';
import type { Studio } from './useStudio';

interface QuickPanelProps extends HTMLAttributes<HTMLElement> {
  studio: Studio;
  /** 改第几段，从 0 数 */
  index: number;
  /** 这一段现在的剧本 */
  script: FilmScriptSegment;
}

/** 样书里远处的那一群：画面上没有单独的人，只会一起在原地动 */
const isCrowd = ({ scene }: FilmBookSegment, { id }: FilmCast) => {
  const actors = scene ? window.StarryStage?.scenes[scene]?.actors : undefined;
  return actors ? !(actors as { id: string }[]).some((actor) => actor.id === id) : false;
};

/** 去剪纸台的按钮上写什么；样书不用剪 */
const deskLabel = (project: FilmProject, segment: FilmBookSegment) => ({ cutout: '', puppet: '自己画演员', page: segment.cut ? '剪得不对？去剪纸台改' : '剪下角色' })[project.book.art];

/** 「改一改」：先点谁，再点他做什么。点一下只改这一段，画面马上从这一段重演。放映和彩排都用它。 */
export function QuickPanel({ studio, index, script, ...rest }: QuickPanelProps) {
  const project = studio.project as FilmProject;
  const { book } = project;
  const segment = book.segments[index];
  const filming = studio.phase === 'film';
  const [picked, setPicked] = useState<string | null>(null);
  const panel = useRef<HTMLElement | null>(null);
  /** 点过的按钮可能跟着不见了（换回去、不能再快了）：焦点留在这张卡片上，用键盘的接着按就行 */
  const stay = () => {
    window.setTimeout(() => {
      if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
    });
  };

  const movers = useMemo(() => moversOf(book, segment), [book, segment]);
  const together = picked === 'all' && movers.length > 1;
  const who = together ? null : (movers.find(({ id }) => id === picked) ?? movers[0]);
  const acts = useMemo(() => (who === undefined ? [] : actTweaks(book, segment, script, who, who !== null && isCrowd(segment, who))), [book, segment, script, who]);
  const pace = useMemo(() => {
    const ideas = (filming && versionOf(project)?.ideas) || project.ideas;
    const more = (filming && isMine(segment, ideas[segment.segmentId])) || (!isMine(segment, ideas[segment.segmentId]) && nextTake({ ...project, ideas }, segment) !== undefined);
    return [...paceTweaks(book, segment, script), ...(more ? [{ label: RETAKE_NOTE, note: RETAKE_NOTE }] : [])];
  }, [book, filming, project, script, segment]);

  const busy = Boolean(studio.busy);
  const label = deskLabel(project, segment);
  const told = studio.tweaked?.index === index ? studio.tweaked.text : '';
  /* 点完以后按钮会换字（跳起来 → 不跳了），按位置认，键盘焦点才不会丢 */
  const buttons = (tweaks: readonly Tweak[]) =>
    tweaks.map(({ label: text, note, on }, at) => (
      <button key={at} type="button" data-on={on} data-again={note === RETAKE_NOTE || undefined} disabled={busy} onClick={() => studio.tweak(index, note)}>
        {text}
      </button>
    ));

  return (
    <section {...rest} ref={panel} tabIndex={-1} className="film-quick" aria-label={`改一改第 ${index + 1} 段`} onClick={stay}>
      <div className="film-quick-head">
        <h3>改一改第 {index + 1} 段</h3>
        {told ? (
          <p data-told>
            {told}。
            <button type="button" disabled={busy} onClick={studio.undo}>
              换回去
            </button>
          </p>
        ) : (
          <p>点一下只改这一段，马上{filming ? '从这里重放' : '再演一遍'}。</p>
        )}
      </div>

      {movers.length > 0 ? (
        <>
          <div className="film-quick-who" role="group" aria-label="先点谁">
            {movers.map((actor) => (
              <button key={actor.id} type="button" aria-pressed={actor === who} onClick={() => setPicked(actor.id)}>
                {actor.name}
              </button>
            ))}
            {movers.length > 1 && (
              <button type="button" aria-pressed={together} onClick={() => setPicked('all')}>
                大家
              </button>
            )}
          </div>
          {acts.length > 0 && (
            <div className="film-quick-acts" role="group" aria-label={who ? `让${who.name}做什么` : '让大家一起做什么'}>
              {buttons(acts)}
            </div>
          )}
        </>
      ) : (
        <p className="film-quick-stuck">{studio.cutting ? '小蓝正在剪角色。剪好这一段，就能点着他们动。' : '这一段的角色还粘在画上，剪下来才能自己动。'}</p>
      )}

      <div className="film-quick-pace" role="group" aria-label="整段怎么拍">
        <span aria-hidden="true">整段</span>
        {buttons(pace)}
      </div>

      {label && (
        <button type="button" className="film-set-cut" disabled={busy} onClick={() => studio.openDesk(index)}>
          <DeskIcon pen={book.art === 'puppet'} />
          {label}
        </button>
      )}
    </section>
  );
}

/** 剪纸台的小图标：剪刀，或者画演员的笔 */
export function DeskIcon({ pen = false }: { pen?: boolean }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {pen ? (
        <path d="M4 20l1.2-4.6L16.6 4a2.1 2.1 0 0 1 3 0l.4.4a2.1 2.1 0 0 1 0 3L8.6 18.8zM14.4 6.2l3.4 3.4" />
      ) : (
        <>
          <path d="M20 4 8.6 15.4M14.5 14.5 20 20M8.6 8.6 12 12" />
          <circle cx="6" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
        </>
      )}
    </svg>
  );
}

/** 小蓝正在后台剪角色：画面角上的小提示，不挡操作 */
export function CutProgress({ cutting }: { cutting: Studio['cutting'] }) {
  if (!cutting) return null;
  return (
    <p className="film-cutting" role="status">
      <DeskIcon />
      {cutting.done === 0 ? '小蓝拿起剪刀，先把整本书看一遍…' : `小蓝正在剪角色：剪好 ${cutting.done} / ${cutting.total} 段`}
    </p>
  );
}
