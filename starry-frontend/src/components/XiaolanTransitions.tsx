import { Component, createRef, useEffect, useReducer, useRef, type ReactNode } from 'react';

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
    const timer = window.setTimeout(() => { last.current = null; redraw(); }, still() ? 0 : 240);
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

/** Grey lines where text is on its way. They fade in late, so a quick answer never flashes them. */
export function Waiting({ label, lines }: { label: string; lines: number }) {
  return <div className="xl-wait" role="status" aria-label={label}>
    {Array.from({ length: lines }, (_, i) => <i key={i}/>)}
  </div>;
}
