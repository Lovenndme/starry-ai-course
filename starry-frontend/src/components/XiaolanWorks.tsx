import { Component, createRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../assets/icons';
import { readWorks, type Work } from '../lib/xiaolan';
import { sortOut } from '../lib/xiaolanWorks';
import { FileCover } from './XiaolanCover';
import { ChatIcon } from './XiaolanReply';
import { topicTime } from './XiaolanSidebar';
import { Waiting } from './XiaolanTransitions';
import '../styles/xiaolan-works.css';

// Outlives the page. Coming back shows what was there, where it was, while the gateway is asked again.
const kept: { works?: Work[]; top: number } = { top: 0 };
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The same work after a new version. */
const same = (a: Work, b?: Work) => a.versions[0].name === b?.versions[0].name;

/** Makes room for a panel in one step, and every card slides to its new place. Laid out again in each frame of the
 *  panel's way in, the wall would wrap anew several times. */
class Wall extends Component<{ on: string; query: string; scrolled: () => void; children: ReactNode }> {
  list = createRef<HTMLDivElement>();
  timer = 0;
  moves: Animation[] = [];
  open = () => this.list.current!.querySelector<HTMLElement>('[aria-current]');

  places() {
    const list = this.list.current!, { left, top } = list.getBoundingClientRect();
    return new Map(Array.from(list.querySelectorAll<HTMLElement>('.xl-work, h3'), (item): [HTMLElement, DOMRect] => {
      const { x, y, width, height } = item.getBoundingClientRect();
      return [item, new DOMRect(x - left, y - top, width, height)];
    }));
  }
  /** The width the page is going to have, until the columns beside it have come to rest. */
  settle() {
    const list = this.list.current!, dialog = list.closest('dialog')!, width = (el: Element) => el.getBoundingClientRect().width;
    const beside = Array.from(dialog.querySelectorAll('.xl-linger:not(.is-leaving) > :is(.xl-sidebar, .xlf-pane)'))
      .filter(panel => getComputedStyle(panel).position !== 'absolute');
    list.style.setProperty('--xl-room', beside.reduce((room, panel) => room - width(panel), width(dialog)) + 'px');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => list.style.removeProperty('--xl-room'), 500);
  }
  componentDidMount() {
    this.settle();
    this.list.current!.scrollTop = kept.top;
    // So the keys that scroll do so from the start.
    this.list.current!.focus({ preventScroll: true });
  }
  componentWillUnmount() { kept.top = this.list.current!.scrollTop; }

  getSnapshotBeforeUpdate(previous: this['props']) {
    return { open: this.open(), places: previous.on === this.props.on ? undefined : this.places() };
  }
  componentDidUpdate(previous: this['props'], _state: unknown, before: { open: HTMLElement | null; places?: Map<HTMLElement, DOMRect> }) {
    const list = this.list.current!, open = this.open();
    if (before.open && !open) before.open.focus({ preventScroll: true });
    if (!before.places) {
      if (open && open !== before.open) open.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
      return;
    }
    this.settle();
    for (const move of this.moves) move.cancel();
    const from = before.places, to = this.places();
    // What was pressed, or else the first card in view, stays at its height. At the very top it makes way for what is new.
    const top = list.scrollTop, anchor = open || before.open || (top ? [...from].find(([item, { y, height }]) => to.has(item) && y + height > 0)?.[0] : undefined);
    const was = from.get(anchor!), now = to.get(anchor!);
    if (previous.query !== this.props.query) list.scrollTop = 0;
    else if (was && now) list.scrollTop += now.y - Math.max(8, Math.min(was.y, list.clientHeight - anchor!.offsetHeight - 8));
    if (still()) return;
    const scrolled = list.scrollTop - top, height = list.clientHeight;
    const move = (item: Element, start: Keyframe) => this.moves.push(item.animate([start, {}], { duration: 300, easing: 'cubic-bezier(.3,.5,.1,1)' }));
    this.moves = [];
    for (const [item, now] of to) {
      const was = from.get(item), y = now.y - scrolled;
      if (Math.min(was?.y ?? y, y) > height || Math.max(was ? was.y + was.height : 0, y + now.height) < 0) continue;
      // Nobody follows a card across the whole page. It appears where it belongs.
      if (!was || Math.abs(was.y - y) > height) { move(item, { opacity: 0 }); continue; }
      move(item, { transform: `translate(${was.x - now.x}px, ${was.y - y}px)` });
      const [cover, label] = item.children;
      if (was.width === now.width || !cover?.matches(':not(.is-icon)')) continue;
      move(cover, { transform: `scale(${was.width / now.width})` });
      move(label, { transform: `translateY(${was.height - now.height}px)` });
    }
  }
  render() { return <div className="xl-page-list xl-works" ref={this.list} tabIndex={-1} onScroll={this.props.scrolled}>{this.props.children}</div>; }
}

function Piece({ work, open, moving, held, select }: { work: Work; open: boolean; moving: boolean; held: boolean; select: () => void }) {
  const [over, setOver] = useState(false);
  const { name, title, updated, versions } = work;
  return <button type="button" className="xl-work" aria-current={open || undefined} onClick={select}
    onPointerEnter={e => setOver(e.pointerType === 'mouse' && !still())} onPointerLeave={() => setOver(false)}>
    <FileCover file={versions.at(-1)!} playing={(moving || over) && !held}/>
    <span>
      <strong data-xl-tip={name}>{name}</strong>
      <small>{title !== name && <span>{title}</span>}<time dateTime={new Date(updated).toISOString()}>{topicTime(updated).replace(/[钟时天]$/, '$&前')}</time>
        {versions.length > 1 && <span>{versions.length} 个版本</span>}</small>
    </span>
  </button>;
}

/** Everything Xiaolan made for the student, out of all chats. */
export function XiaolanWorks({ open, select, changes, room, start }: {
  /** The work in the panel beside the wall. */ open?: Work; select: (work?: Work) => void;
  /** Differs once a chat was finished, renamed or deleted. */ changes: string;
  /** Differs once a column beside the page comes or goes. */ room: string;
  start: () => void;
}) {
  const [works, setWorks] = useState(kept.works);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [query, setQuery] = useState('');
  // Meanwhile the covers hold still. Moving, they cost the wall almost half its frames.
  const [scrolling, setScrolling] = useState(false);
  const rest = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  function scrolled() {
    setScrolling(true);
    clearTimeout(rest.current);
    rest.current = window.setTimeout(() => setScrolling(false), 150);
  }
  useEffect(() => {
    let late = false;
    setFailed(false);
    readWorks().then(list => { if (!late) setWorks(kept.works = list); }, () => { if (!late) setFailed(true); });
    return () => { late = true; };
  }, [changes, again]);
  useEffect(() => {
    // It has another version by now, or went with its chat.
    if (open && works && !works.includes(open)) select(works.find(work => same(work, open)));
  }, [works]);
  const { wall, rest: files } = sortOut(works || [], query), found = [...wall, ...files];
  useEffect(() => {
    if (!open) return;
    const turn = (event: KeyboardEvent) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      // The game, the film, the list of versions and the edge of the panel have their own use for the arrows.
      if (!step || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        !(event.target as Element).matches('.xlf-pane, .xl-work, .xl-works')) return;
      const next = found[found.findIndex(work => same(work, open)) + step];
      if (next) select(next);
    };
    document.addEventListener('keydown', turn);
    return () => document.removeEventListener('keydown', turn);
  });
  const moving = !open && !still();
  const piece = (work: Work) => <Piece key={work.versions.at(-1)!.name} work={work} open={same(work, open)} moving={moving} held={scrolling} select={() => select(work)}/>;
  return <>
    <header className="xl-page-head">
      <div><h2>作品</h2></div>
      <div className="xl-search">
        <ChatIcon name="search"/>
        <input ref={field} value={query} placeholder="搜索作品" aria-label="搜索作品" autoComplete="off" maxLength={60}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => {
            if (e.key !== 'Escape' || !query || e.nativeEvent.isComposing) return;
            e.preventDefault(); e.stopPropagation(); setQuery('');
          }}/>
        {query && <button type="button" className="xl-tool" aria-label="清空搜索" onClick={() => { setQuery(''); field.current?.focus(); }}><Icon name="close"/></button>}
      </div>
    </header>
    <Wall on={room + '\n' + found.map(work => work.versions.at(-1)!.name).join()} query={query} scrolled={scrolled}>
      {!works && (failed ? <p role="alert" className="xl-page-note">暂时看不到作品。
        <button type="button" className="xl-action" onClick={() => setAgain(n => n + 1)}><ChatIcon name="retry"/>重试</button></p>
        : <Waiting label="正在读取作品" lines={8}/>)}
      {wall.length > 0 && <div className="xl-wall">{wall.map(piece)}</div>}
      {files.length > 0 && <div className="xl-wall is-files"><h3>其他文件</h3>{files.map(piece)}</div>}
      {works && !found.length && (query.trim() ? <p className="xl-page-note" role="status">没有找到「{query.trim()}」</p>
        : <div className="xl-works-empty" role="status"><p>你和小蓝做的作品会挂在这里。</p>
            <button type="button" className="xl-primary" onClick={start}>去做第一个</button></div>)}
    </Wall>
  </>;
}
