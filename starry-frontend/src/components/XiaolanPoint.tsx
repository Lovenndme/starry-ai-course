import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom';
import { Icon } from '../assets/icons';
import type { Media } from '../lib/xiaolan';
import { lastOf, readArea, readPart, readPoints, says, writePoints, type Box, type Part } from '../lib/xiaolanPoint';
import { ChatIcon } from './XiaolanReply';
import { Linger } from './XiaolanTransitions';

type Spot = { x: number; y: number };
type Mark = { id: number; part: Part; /** As deep as the click went, so a wider choice can be narrowed again. */ deep: Part['levels'];
  note: string; /** Where in the part, from 0 to 1. */ at: Spot; state: 'held' | 'sent' | 'done' };
type Now = { marks: Mark[]; /** Being written. */ open?: Mark };

export interface Pointing {
  /** The version that is picked. One that was made the newest again shows the page of an older one. */
  file: Media;
  /** Turned on by the student. */
  on: boolean;
  leave: () => void;
  /** Sends what was said. Answers whether it got through. */
  say: (message: string) => Promise<boolean>;
  /** Nothing is being made and nothing waits. */
  idle: boolean;
  latest: Media;
  follow: () => void;
  /** The message that led to the version on show. */
  asked?: string;
  /** Back to the version before this one. */
  undo?: () => void;
  /** Where the work covers the chat: how that is doing, and the way to it. */
  chat?: { status: string; show: () => void };
}

let serial = 0;
/** As many as fit into one message. */
const most = 8;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const unnamed = (part: Part) => lastOf(part).name === '这一块';

/** Outer names stay quiet, the thing itself is in ink. */
function Where({ names }: { names: string[] }) {
  return <span className="xl-point-where">{names.slice(0, -1).map((name, i) => <i key={i}>{name}</i>)}{names.at(-1)}</span>;
}

/** A message that was said at a work. A part lights up there while the pointer is on its name here. */
export function Pointed({ file, points }: NonNullable<ReturnType<typeof readPoints>>) {
  const light = (path?: string) => window.dispatchEvent(new CustomEvent('xl-point', { detail: { file, path } }));
  return <div className="xl-plain xl-pointed">{points.map(({ names, note, path }, i) => <p key={i}>
    <span className="xl-point-chip" onPointerEnter={path ? () => light(path) : undefined} onPointerLeave={path ? () => light() : undefined}>
      <ChatIcon name="point"/><Where names={names}/></span>{note}</p>)}</div>;
}

function Bubble({ mark, layer, others, full, write, widen, keep, send, close }: {
  mark: Mark; layer: HTMLElement; others: number; full: boolean; write: (note: string) => void; widen: (path: string) => void; keep: () => void; send: () => void; close: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const { rect, big, kind, levels } = mark.part;
  const { refs, floatingStyles, isPositioned, placement } = useFloating({ strategy: 'absolute', placement: 'top',
    middleware: [offset(14), flip({ boundary: layer, padding: 12, crossAxis: false, fallbackPlacements: ['bottom', 'right', 'left'] }), shift({ boundary: layer, padding: 12, crossAxis: true })],
    whileElementsMounted: autoUpdate });
  useLayoutEffect(() => {
    refs.setReference({ contextElement: layer, getBoundingClientRect() {
      const { left, top } = layer.getBoundingClientRect();
      // Something as large as the whole scene has no edge to sit at. Then it is the place that was clicked.
      const { x, y, w, h } = big ? { x: rect.x + rect.w * mark.at.x, y: rect.y + rect.h * mark.at.y, w: 0, h: 0 } : rect;
      return { x: left + x, y: top + y, left: left + x, top: top + y, right: left + x + w, bottom: top + y + h, width: w, height: h };
    } });
  }, [refs, layer, rect, big, mark.at]);
  const focus = () => field.current?.focus({ preventScroll: true });
  useEffect(() => { if (isPositioned) focus(); }, [isPositioned]);
  const ready = !!mark.note.trim(), { path, name } = lastOf(mark.part);
  return <form className="xl-point-bubble" ref={refs.setFloating} data-side={placement.split('-')[0]} style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}
    onSubmit={e => { e.preventDefault(); if (ready) send(); }}>
    <div className="xl-point-head">
      {kind === 'area' ? <span>{name}</span> : mark.deep.map((level, i) => <button type="button" key={i} aria-current={level.path === path}
        data-xl-tip={i < levels.length - 1 ? '改整个' + level.name : undefined} onClick={() => { widen(level.path); focus(); }}>{level.name}</button>)}
      <button type="button" className="xl-tool" aria-label="不改这里了" onClick={close}><Icon name="close"/></button>
    </div>
    <textarea ref={field} rows={1} value={mark.note} maxLength={500} aria-label={'想怎么改' + name} placeholder={kind === 'text' ? '想改成什么字？' : '想怎么改？'}
      onChange={e => write(e.target.value)} onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || e.key !== 'Enter' || e.shiftKey) return;
        e.preventDefault();
        if (ready) send();
      }}/>
    <div className="xl-point-foot">
      <button type="button" className="xl-action" disabled={!ready || full} onClick={keep}><ChatIcon name="plus"/>再指一处</button>
      <button type="submit" className="xl-send" disabled={!ready} aria-label="让小蓝改" data-xl-tip={others ? '把 ' + (others + 1) + ' 处一起改' : '让小蓝改 (Enter)'}><Icon name="up"/></button>
    </div>
  </form>;
}

/** Lies over the page of a work. It catches the pointer, asks the page what is there, and never passes on what is written. */
export function XiaolanPoint({ file, page, shown, ready, on: wanted, leave, say, idle, latest, follow, asked, undo, chat }: Pointing & {
  page: RefObject<HTMLIFrameElement | null>; /** The page on show, and whether that is the one of `file`. */ shown?: string; ready: boolean;
}) {
  const [{ marks, open }, setNow] = useState<Now>({ marks: [] });
  // What is asked of the page is answered later, and then these must be the last ones.
  const now = useRef<Now>({ marks, open });
  const change = (patch: Partial<Now>) => { now.current = { ...now.current, ...patch }; setNow(now.current); };
  // Only the newest can be pointed at. Another one just arrived, or an older one was picked to look at.
  const newest = useRef(latest.name), arriving = file.name === newest.current, away = file.name !== latest.name && !arriving, on = wanted && !away;
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const [over, setOver] = useState<Part>();
  const [drawn, setDrawn] = useState<Box>();
  /** The hint is given once each time this is turned on. */
  const [told, setTold] = useState(false);
  /** Answered, but the work is as it was. */
  const [same, setSame] = useState(false);
  const spots = useRef(new Map<number, HTMLElement>());
  /** What the page has not answered yet. A click is `sure`: moving on or lifting the finger does not take it back. */
  const question = useRef<{ n: number; then: (part: unknown) => void; sure?: boolean }>({ n: 0, then: () => {} });
  const start = useRef<Spot>(undefined);
  /** Where the hand rests after sending. The work plays on until it moves away from there. */
  const rest = useRef<Spot>(undefined), hand = useRef<Spot>({ x: 0, y: 0 });
  const view = (): Box => ({ x: 0, y: 0, w: layer!.clientWidth, h: layer!.clientHeight });
  const spotAt = ({ x, y, w, h }: Box, at: Spot, width: number) =>
    clamp(x + w * at.x - 13, 6, layer!.clientWidth - width - 6) + 'px ' + clamp(y + h * at.y - 13, 6, layer!.clientHeight - 32) + 'px';
  const tell = (data: object) => page.current?.contentWindow?.postMessage({ type: 'starry:point', ...data }, '*');
  const ask = (data: object, then: (part: unknown) => void, sure = false) => { question.current = { n: question.current.n + 1, then, sure }; tell({ ...data, n: question.current.n }); };
  const rid = (...states: Mark['state'][]) => now.current.marks.filter(mark => !states.includes(mark.state));
  const isFull = () => now.current.marks.filter(mark => mark.state === 'held').length >= most;
  const look = (at: Spot) => ask({ do: 'over', ...at }, part => setOver(readPart(part, view())));

  useEffect(() => {
    if (!layer) return;
    const listen = ({ source, data }: MessageEvent) => {
      if (data?.type !== 'starry:point' || source !== page.current?.contentWindow) return;
      if (data.n && data.n === question.current.n) { question.current.sure = false; question.current.then(data.part); }
      const { open, marks } = now.current;
      for (const [path, x, y, w, h] of Array.isArray(data.moved) ? data.moved : []) {
        for (const { id, part, at } of marks) if (lastOf(part).path === path) {
          const spot = spots.current.get(id);
          if (!spot) continue;
          // Scrolled out of sight, it takes its mark along. But what was to go away and is gone leaves the tick where it was.
          spot.hidden = w === 0 || h === 0;
          if (w && h) spot.style.translate = spotAt({ x, y, w, h }, at, spot.offsetWidth);
        }
        if (open && lastOf(open.part).path === path && w && h && (['x', 'y', 'w', 'h'] as const).some((name, i) => Math.abs(open.part.rect[name] - [x, y, w, h][i]) > 1))
          change({ open: { ...open, part: { ...open.part, rect: { x, y, w, h } } } });
      }
    };
    /** From the chat: something said there is to light up here. */
    const light = ({ detail }: Event & { detail?: any }) => {
      if (now.current.open || detail.file !== (file.relativePath || file.title)) return;
      if (detail.path) ask({ do: 'over', path: detail.path, run: true }, part => setOver(readPart(part, view())));
      else rested();
    };
    window.addEventListener('message', listen);
    window.addEventListener('xl-point', light);
    return () => { window.removeEventListener('message', listen); window.removeEventListener('xl-point', light); };
  }, [layer, file.relativePath, file.title]);
  const path = open && lastOf(open.part).path;
  const watched = [...new Set([...marks, ...(open ? [open] : [])].map(mark => lastOf(mark.part).path).filter(Boolean))].join('\n');
  const done = marks.some(mark => mark.state === 'done');
  useEffect(() => { tell({ do: 'watch', paths: watched ? watched.split('\n') : [] }); }, [watched, shown, done]);
  // While something is written about it, it stays lit and the page holds still.
  useEffect(() => { if (path) tell({ do: 'over', path }); }, [path, shown]);
  const quiet = !open;
  useEffect(() => { if (quiet) tell({ do: 'go' }); }, [quiet, on]);
  useEffect(() => { question.current.sure = false; setOver(undefined); }, [shown]);
  useEffect(() => { setTold(told => on && (told || !!over || !!open || !!marks.length)); }, [on, over, open, marks]);
  useEffect(() => {
    if (!on) { put(); rested(); setDrawn(undefined); start.current = undefined; return; }
    // First what is being written, then all of it.
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || (e.target as Element).closest?.('.xl-menu')) return;
      e.preventDefault();
      e.stopPropagation();
      if (now.current.open) change({ open: undefined }); else leave();
    };
    document.addEventListener('keydown', keys, true);
    return () => document.removeEventListener('keydown', keys, true);
  }, [on]);

  const waiting = marks.some(mark => mark.state === 'sent');
  // The change shows up where it was asked for. What is marked goes along, and so does what is being written.
  useLayoutEffect(() => {
    newest.current = latest.name;
    if (arriving && (on || marks.length)) follow();
  }, [latest.name]);
  useEffect(() => {
    if (!ready || file.live) return;
    const isDone = (mark: Mark) => mark.state === 'sent' && says(asked, mark);
    const first = now.current.marks.find(isDone);
    if (!first) return;
    // It moves to the corner. The change is not to be looked for under a tick.
    change({ marks: now.current.marks.map(mark => isDone(mark) ? { ...mark, state: 'done', at: { x: 1, y: 0 } } : mark) });
    if (now.current.open || !lastOf(first.part).path) return;
    ask({ do: 'over', path: lastOf(first.part).path, run: true }, part => setOver(readPart(part, view())));
    const timer = window.setTimeout(() => { if (!now.current.open) rested(); }, 900);
    return () => clearTimeout(timer);
  }, [ready, file.name, file.live, asked]);
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => change({ marks: rid('done') }), 7000);
    return () => clearTimeout(timer);
  }, [done, file.name]);
  useEffect(() => {
    if (!waiting) return;
    setSame(false);
    // The answer may have brought another version, and its page is still on the way.
    if (!idle || !ready || away) return;
    const timer = window.setTimeout(() => { change({ marks: rid('sent') }); setSame(true); }, 1200);
    return () => clearTimeout(timer);
  }, [idle, waiting, ready, away]);

  const local = (e: { clientX: number; clientY: number }) => { const { left, top } = layer!.getBoundingClientRect(); return { x: e.clientX - left, y: e.clientY - top }; };
  const held = marks.filter(mark => mark.state === 'held'), lastDone = marks.filter(mark => mark.state === 'done').at(-1);
  function rested() { setOver(undefined); question.current.then = () => {}; tell({ do: 'go' }); }
  /** Words that are written already are kept when something else is clicked. */
  function put() {
    const { open, marks } = now.current;
    if (open) change({ open: undefined, marks: open.note.trim() ? [...marks, open] : marks });
  }
  function pick(part: Part, at: Spot) {
    const { x, y, w, h } = part.rect;
    setOver(undefined);
    setSame(false);
    change({ marks: rid('done'), open: { id: ++serial, part, deep: part.levels, note: '', at: { x: (at.x - x) / w, y: (at.y - y) / h }, state: 'held' } });
  }
  function around(rect: Box, at: Spot) { ask({ do: 'area', rect }, raw => pick(readArea(raw, rect, view()), at), true); }
  function drop(e: PointerEvent) {
    if (!start.current) return;
    start.current = undefined;
    const at = local(e), { w, h } = view();
    setDrawn(undefined);
    put();
    if (isFull()) return;
    if (drawn && drawn.w > 8 && drawn.h > 8) return around(drawn, at);
    ask({ do: 'over', ...at }, raw => {
      const part = readPart(raw, view());
      if (part) return pick(part, at);
      // On a canvas nothing has an edge. Then it is the place.
      const half = Math.min(w, h) / 16, x = clamp(at.x - half, 0, w - 2 * half), y = clamp(at.y - half, 0, h - 2 * half);
      around({ x, y, w: 2 * half, h: 2 * half }, at);
    }, true);
  }
  async function send(said: Mark[]) {
    const ids = said.map(mark => mark.id), turn = (state: Mark['state']) => change({ marks: now.current.marks.map(mark => ids.includes(mark.id) ? { ...mark, state } : mark) });
    rest.current = hand.current;
    change({ open: undefined, marks: [...rid('done').filter(mark => !ids.includes(mark.id)), ...said] });
    turn('sent');
    if (!await say(writePoints(file, view(), said))) turn('held');
  }
  const lit = over || open?.part, named = over && !open && !unnamed(over) ? over : undefined;
  const status = same ? '小蓝回复了' : chat?.status;
  const dock = held.length && !open ? <>
      <span>指了 {held.length} 处{isFull() && '，先改这些'}</span>
      <button type="button" className="xl-action" onClick={() => change({ marks: rid('held') })}>清空</button>
      <button type="button" className="xl-primary" onClick={() => void send(held)}>一起改</button></>
    : chat && !open && (waiting || same) ? <><span>{status}</span><button type="button" className="xl-action" onClick={chat.show}>看对话</button></>
    : on && !told ? <span>想改哪里，就点哪里</span> : undefined;
  return <div className="xl-point" data-on={on || undefined} hidden={away}>
    <div className="xl-point-layer" ref={setLayer} aria-hidden="true"
      onPointerMove={e => {
        const at = hand.current = local(e);
        if (start.current) {
          const { x, y } = start.current, { w, h } = view();
          at.x = clamp(at.x, 0, w);
          at.y = clamp(at.y, 0, h);
          if (drawn || Math.hypot(at.x - x, at.y - y) > 6) { setOver(undefined); setDrawn({ x: Math.min(x, at.x), y: Math.min(y, at.y), w: Math.abs(at.x - x), h: Math.abs(at.y - y) }); }
          return;
        }
        if (open || isFull() || question.current.sure || e.pointerType === 'touch' || (rest.current && Math.hypot(at.x - rest.current.x, at.y - rest.current.y) < 14)) return;
        rest.current = undefined;
        look(at);
      }}
      onPointerDown={e => {
        if (e.button || isFull()) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = local(e);
        // A finger does not hover first. The page stands still from here on, or what is drawn around would move away.
        if (e.pointerType === 'touch' && !open) look(start.current);
      }}
      onPointerUp={drop} onPointerCancel={() => { start.current = undefined; setDrawn(undefined); }}
      onPointerLeave={() => { if (open || start.current || question.current.sure) return; rest.current = undefined; rested(); }}
      onWheel={e => { const line = e.deltaMode ? 16 : 1; tell({ do: 'scroll', ...local(e), dx: e.deltaX * line, dy: e.deltaY * line }); }}/>
    {(drawn || (lit && !lit.ring)) && <div className={'xl-point-box' + (drawn ? ' is-drawn' : '')}
      style={(({ x, y, w, h }) => ({ translate: x + 'px ' + y + 'px', width: w, height: h, borderRadius: drawn ? undefined : lit!.round }))(drawn || lit!.rect)}/>}
    {named && layer && <div className="xl-point-name" style={{ translate: clamp(named.big ? hand.current.x + 14 : named.rect.x, 8, layer.clientWidth - 90) + 'px ' +
      clamp(named.big ? hand.current.y - 34 : named.rect.y - 32, 8, layer.clientHeight - 32) + 'px' }}>{lastOf(named).name}</div>}
    {marks.map(mark => {
      const { id, part, at, state, note } = mark, { name } = lastOf(part), back = mark === lastDone && undo;
      return <button type="button" key={id} className={'xl-point-mark is-' + state + (back ? ' has-undo' : '')} disabled={state === 'sent' || (state === 'done' && !back)}
        ref={el => { if (el) spots.current.set(id, el); else spots.current.delete(id); }} data-xl-tip={note}
        style={{ translate: spotAt(part.rect, at, back ? 60 : 26) }}
        aria-label={state === 'done' ? name + '改好了，退回上一版' : state === 'sent' ? '正在改' + name : '再看看第 ' + (held.indexOf(mark) + 1) + ' 处'}
        onClick={() => {
          if (back) { change({ marks: rid('done') }); back(); return; }
          put();
          change({ open: mark, marks: now.current.marks.filter(other => other.id !== id) });
        }}>
        {state === 'held' ? held.indexOf(mark) + 1 : state === 'sent' ? <i className="xl-spinner"/> : <><Icon name="tick"/>{back && '退回'}</>}</button>;
    })}
    {open && layer && <Bubble key={open.id} mark={open} layer={layer} others={held.length} full={held.length >= most - 1}
      write={note => change({ open: { ...now.current.open!, note } })}
      widen={path => ask({ do: 'over', path }, raw => { const part = readPart(raw, view()); if (part && now.current.open) change({ open: { ...now.current.open, part } }); })}
      keep={put} send={() => void send([...held, open])} close={() => change({ open: undefined })}/>}
    <Linger>{dock && <div className="xl-point-dock" role="status">{dock}</div>}</Linger>
  </div>;
}
