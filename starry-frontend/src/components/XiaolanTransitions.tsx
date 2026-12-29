import { Component, createRef, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Keeps its last child for the length of --xl-move after it is gone, so CSS can slide it out. It can turn round halfway. */
export function Linger({ children }: { children: ReactNode }) {
  const open = !!children;
  const last = useRef<ReactNode>(null);
  // A panel that is there when the window opens has nothing to slide in from.
  const moved = useRef(false);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  if (open) last.current = children;
  else moved.current = true;
  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => { last.current = null; redraw(); }, still() ? 0 : 320);
    return () => clearTimeout(timer);
  }, [open]);
  return last.current && <div inert={!open}
    className={'xl-linger' + (moved.current ? ' can-enter' : '') + (open ? '' : ' is-leaving')}>{last.current}</div>;
}

/** The composer sits mid-window in an empty chat and at the bottom of any other. It slides between the two. */
export class Glide extends Component<{ welcome: boolean; covered: boolean; children: ReactNode }> {
  main = createRef<HTMLDivElement>();
  // An archived chat has no form.
  top = () => this.main.current?.querySelector('.xl-form')?.getBoundingClientRect().top ?? null;

  getSnapshotBeforeUpdate(previous: this['props']) {
    return previous.welcome === this.props.welcome ? null : this.top();
  }
  componentDidUpdate(_props: unknown, _state: unknown, from: number | null) {
    const to = from === null || still() ? null : this.top();
    if (from === null || to === null) return;
    this.main.current?.querySelector('.xl-footer')?.animate(
      [{ transform: `translateY(${from - to}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  render() {
    return <div className={'xl-main' + (this.props.welcome ? ' is-welcome' : '')} inert={this.props.covered} ref={this.main}>
      {this.props.children}
    </div>;
  }
}

/** One box with changing contents. Its height follows them instead of jumping. */
export class Morph extends Component<{ on: unknown; children: ReactNode }> {
  box = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: this['props']) {
    if (previous.on === this.props.on) return null;
    // Hold the footer open until the box is moving. A conversation that sees the final height too early loses its place.
    const footer = this.box.current!.closest<HTMLElement>('.xl-footer')!;
    footer.style.minHeight = footer.offsetHeight + 'px';
    return { footer, height: this.box.current!.offsetHeight };
  }
  componentDidUpdate(_props: unknown, _state: unknown, from: { footer: HTMLElement; height: number } | null) {
    if (!from) return;
    const box = this.box.current!;
    if (!still()) {
      box.getAnimations().forEach(running => running.cancel());
      box.animate([{ height: from.height + 'px' }, { height: box.offsetHeight + 'px' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    from.footer.style.minHeight = '';
  }
  render() { return <div className="xl-morph" ref={this.box}>{this.props.children}</div>; }
}

/** The same chat under a new name. The old words give way to it, and whatever stands beside them slides along. */
export class Renamed extends Component<{ children: string }> {
  box = createRef<HTMLSpanElement>();

  getSnapshotBeforeUpdate(previous: this['props']) {
    if (previous.children === this.props.children || still()) return null;
    const box = this.box.current!;
    return { old: box.firstElementChild!.cloneNode(true) as HTMLElement, width: box.offsetWidth };
  }
  componentDidUpdate(_props: unknown, _state: unknown, from: { old: HTMLElement; width: number } | null) {
    if (!from) return;
    const box = this.box.current!, words = box.firstElementChild!;
    // Words which are about to fit get no dots while the box still grows.
    if (words.scrollWidth <= words.clientWidth) words.animate({ textOverflow: ['clip', 'clip'] }, 220);
    box.animate([{ width: from.width + 'px' }, { width: box.offsetWidth + 'px' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    words.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 60, fill: 'backwards' });
    box.append(from.old);
    from.old.animate([{ opacity: 1 }, { opacity: 0 }], 120).onfinish = () => from.old.remove();
  }
  render() { return <span className="xl-name" ref={this.box}><span>{this.props.children}</span></span>; }
}

/** Grey lines where text is on its way. They fade in late, so a quick answer never flashes them. */
export function Waiting({ label, lines }: { label: string; lines: number }) {
  return <div className="xl-wait" role="status" aria-label={label}>
    {Array.from({ length: lines }, (_, i) => <i key={i}/>)}
  </div>;
}

/** Pages that follow one another in the same place. The old one stays on show until the new one has loaded and had `settle` ms to draw. */
export function useSwap(src: string | undefined, settle: number) {
  // The one on show, and for the length of a fade the one below it.
  const [on, setOn] = useState<string[]>([]);
  const timer = useRef(0);
  const later = (run: () => void, ms: number) => { clearTimeout(timer.current); timer.current = window.setTimeout(run, ms); };
  useEffect(() => {
    // Back to the one below before the fade was over. That has loaded already, so only the one above has to go.
    if (on.length > 1 && on.includes(src!)) later(() => setOn([src!]), 240);
    return () => clearTimeout(timer.current);
  }, [src]);
  return {
    layers: [...new Set(src ? [...on, src] : on)],
    shown: src && on.includes(src) ? src : on.at(-1),
    loaded(layer: string) {
      if (layer !== src || on.includes(layer)) return;
      if (!on.length) setOn([layer]);
      else later(() => { setOn([on.at(-1)!, layer]); later(() => setOn([layer]), 240); }, settle);
    },
    clear() { clearTimeout(timer.current); setOn([]); },
  };
}
