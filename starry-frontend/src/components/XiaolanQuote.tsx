import { Component, createRef, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '../assets/icons';
import { besideQuote, clipQuote, overlap, selectedMath, splitQuote, wasClipped, type Box } from '../lib/xiaolanQuote';
import { readPoints } from '../lib/xiaolanPoint';
import { Pointed } from './XiaolanPoint';
import { ChatIcon } from './XiaolanReply';

type Ends = [Node | null, number, Node | null, number];
const ends = (): Ends => { const s = getSelection()!; return [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset]; };
const same = (a: Ends | undefined, b: Ends) => !!a && a.every((end, i) => end === b[i]);

/** Whether words in the conversation are picked, or being picked. */
export function picking(scroll: Element | null) {
  const s = getSelection();
  return !!s && !s.isCollapsed && !!scroll?.contains(s.anchorNode);
}

type Props = {
  scroll: RefObject<HTMLDivElement | null>; field: RefObject<HTMLTextAreaElement | null>; take: (text: string) => void;
};

/** Pick words in the conversation, and a button beside them takes them along into the composer.
    It is there for as long as they are picked, and lies in the conversation, so it scrolls with them. */
export class XiaolanQuote extends Component<Props, { text?: string }> {
  state: { text?: string } = {};
  button = createRef<HTMLButtonElement>();
  watch = new ResizeObserver(() => this.place());
  gone?: AbortController;
  timer = 0;
  /** The mouse is down, so nothing shows yet. */
  held = false;
  /** The press is on the button. A phone may let go of the words before the click arrives. */
  on = false;
  touch = false;
  from = { x: 0, y: 0 };
  /** Where the mouse let go. */
  x?: number;
  /** The ends of the selection as last looked at, and where it was when the button was put beside it. */
  seen?: Ends;
  spot = '';

  componentDidMount() {
    const { signal } = this.gone = new AbortController();
    const early = { capture: true, signal };
    document.addEventListener('pointerdown', this.press, early);
    document.addEventListener('pointerup', this.release, early);
    document.addEventListener('pointercancel', this.release, early);
    // Ctrl and a click is a right click on a Mac. The menu opens, and nothing tells when the mouse is let go.
    document.addEventListener('contextmenu', this.release, early);
    document.addEventListener('selectionchange', this.change, early);
    document.addEventListener('keydown', this.keys, early);
    document.addEventListener('scroll', this.place, early);
  }
  componentWillUnmount() {
    this.gone!.abort();
    clearTimeout(this.timer);
    this.watch.disconnect();
  }
  getSnapshotBeforeUpdate() { return picking(this.props.scroll.current) ? ends() : null; }
  componentDidUpdate(_props: Props, was: { text?: string }, picked: Ends | null) {
    // A paragraph still being written is written anew each time, and that lets go of what is picked in it.
    if (picked && !same(picked, ends()) && picked[0]!.isConnected && picked[2]!.isConnected) {
      try { getSelection()!.setBaseAndExtent(picked[0]!, picked[1], picked[2]!, picked[3]); } catch { /* It got shorter. */ }
    }
    if (this.state.text === was.text) return;
    this.watch.disconnect();
    if (!this.state.text) return;
    const node = this.props.scroll.current!;
    this.spot = '';
    this.place();
    this.watch.observe(node);
    this.watch.observe(node.firstElementChild!);
  }

  press = (e: PointerEvent) => {
    const node = this.props.scroll.current, at = e.target as Node;
    // The right button is for the system's own menu.
    if (!node || e.button) return;
    this.touch = e.pointerType === 'touch';
    this.on = !!this.button.current?.contains(at);
    // Fingers pick with the system's handles. The page only hears what comes of it.
    this.held = !this.touch || this.on;
    if (this.held) clearTimeout(this.timer);
    this.from = { x: e.clientX, y: e.clientY };
    if (!node.contains(at)) { if (picking(node)) getSelection()!.removeAllRanges(); }
    else if (!this.touch && !this.on) this.window().dataset.picking = '';
  };
  release = (e: MouseEvent) => {
    if (!this.held) return;
    delete this.window().dataset.picking;
    // A double click may be about to turn into a triple one.
    const still = this.on || Math.hypot(e.clientX - this.from.x, e.clientY - this.from.y) < 4;
    this.settle(still ? 260 : 0, e.type === 'pointerup' ? e.clientX : undefined);
  };
  change = () => {
    const now = ends();
    if (this.on || same(this.seen, now)) return;
    this.seen = now;
    this.hide();
    if (!this.held && picking(this.props.scroll.current)) this.settle(260);
  };
  keys = (e: KeyboardEvent) => {
    if (!this.state.text || e.isComposing) return;
    if (e.key === 'Escape') getSelection()!.removeAllRanges();
    else if (e.key === 'Tab' && !e.shiftKey && document.activeElement !== this.button.current) this.button.current!.focus({ preventScroll: true });
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  window = () => this.props.scroll.current!.closest<HTMLElement>('.xl-chat')!;
  hide() {
    clearTimeout(this.timer);
    if (this.state.text) this.setState({ text: undefined });
  }
  settle(wait: number, x?: number) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      const node = this.props.scroll.current, form = this.props.field.current?.form, s = getSelection()!;
      this.held = this.on = false;
      this.seen = ends();
      if (!picking(node)) return this.hide();
      // Nowhere to take them: the chat is archived, or a question stands in for the composer.
      if (this.state.text || !form || form.hidden) return;
      // A triple click on the last line ends in whatever comes after the conversation.
      if (!node!.contains(s.focusNode)) s.extend(node!,
        s.anchorNode!.compareDocumentPosition(s.focusNode!) & Node.DOCUMENT_POSITION_PRECEDING ? 0 : node!.childNodes.length);
      // In a window like this one, Firefox has no words for what the mouse picks after the composer had the focus,
      // until it is told the same ends again.
      if (!s.toString()) s.setBaseAndExtent(s.anchorNode!, s.anchorOffset, s.focusNode!, s.focusOffset);
      this.x = x;
      const text = clipQuote(selectedMath(s) ?? s.toString());
      if (text) this.setState({ text });
    }, wait);
  }
  place = () => {
    const el = this.button.current, node = this.props.scroll.current, s = getSelection();
    if (!el || !s || !picking(node)) return;
    const box = node!.getBoundingClientRect();
    const rows = Array.from({ length: s.rangeCount }, (_, i) => [...s.getRangeAt(i).getClientRects()]).flat().filter(r => r.width);
    // Only the words moving within the conversation moves the button. Scrolling takes both along.
    const spot = [rows[0], rows.at(-1)].map(r => r && [r.left - box.left, r.right - box.left, r.top - box.top + node!.scrollTop].map(Math.round)).join();
    if (spot === this.spot) return;
    this.spot = spot;
    // Code and tables scroll on their own, so some of it may be out of sight.
    let shown: Box = box;
    for (let at = s.anchorNode; at && at !== node; at = at.parentNode)
      if (at instanceof Element && at.contains(s.focusNode) && getComputedStyle(at).overflow !== 'visible') shown = overlap(shown, at.getBoundingClientRect());
    const lines = rows.map(r => overlap(r, shown)).filter(r => r.right > r.left && r.bottom > r.top);
    el.style.visibility = lines.length ? '' : 'hidden';
    if (!lines.length) return;
    const start = s.getRangeAt(0);
    const { x, y } = besideQuote(lines, { left: box.left + 8, top: box.top + 12, right: box.right - 8, bottom: box.bottom - 12 },
      { width: el.offsetWidth, height: el.offsetHeight },
      { back: start.startContainer === s.focusNode && start.startOffset === s.focusOffset, touch: this.touch, x: this.x });
    el.style.left = x - box.left - node!.clientLeft + node!.scrollLeft + 'px';
    el.style.top = y - box.top - node!.clientTop + node!.scrollTop + 'px';
  };
  take = () => {
    const { text } = this.state;
    this.held = this.on = false;
    getSelection()!.removeAllRanges();
    this.hide();
    if (text) this.props.take(text);
  };

  render() {
    return this.state.text && <button ref={this.button} type="button" className="xl-pick" onMouseDown={e => e.preventDefault()} onClick={this.take}>
      <ChatIcon name="quote"/>引用</button>;
  }
}

/** What the next message is about, above where it is written. */
export function Quoting({ quote, drop }: { quote: string; drop: () => void }) {
  return <div className="xl-quoting">
    <div className="xl-quote">
      <blockquote aria-label="引用的话">{quote}</blockquote>
      {wasClipped(quote) && <small>太长了，只引用了前面 2000 字</small>}
    </div>
    <button type="button" className="xl-tool" data-xl-tip="移除" aria-label="移除引用" onClick={drop}><Icon name="close"/></button>
  </div>;
}

function Passage({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const words = useRef<HTMLQuoteElement>(null);
  useLayoutEffect(() => {
    if (open) return;
    const el = words.current!, measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open]);
  return <div className={'xl-quote' + (open ? ' is-open' : '')}>
    <blockquote ref={words}>{text}</blockquote>
    {long && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '收起' : '展开'}</button>}
  </div>;
}

/** What the student said. If it is about something, that stands above it the way it was picked. */
export function Said({ text, addition }: { text: string; addition?: boolean }) {
  const pointed = readPoints(text);
  if (pointed) return <Pointed {...pointed}/>;
  const { quote, draft } = splitQuote(text), look = 'xl-plain' + (addition ? ' xl-addition' : '');
  return quote ? <div className={look}><Passage text={quote}/>{draft && <p>{draft}</p>}</div> : <p className={look}>{text}</p>;
}
