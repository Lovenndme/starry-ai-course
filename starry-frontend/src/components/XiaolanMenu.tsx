import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

type Anchor = RefObject<HTMLElement | null>;

// The app's split panes use containment and scroll clipping. Menus belong in
// the browser's top layer so they can cross those boundaries at any zoom.
export function XiaolanMenu({ anchor, label, close, children, align = 'start', prefer = 'up', className = '', passive, id }: {
  anchor: Anchor; label: string; close: () => void; children: ReactNode; align?: 'start' | 'end';
  prefer?: 'up' | 'down'; className?: string; passive?: boolean; id?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = useRef(close);
  useLayoutEffect(() => { dismiss.current = close; });
  useLayoutEffect(() => {
    const el = ref.current!, target = anchor.current;
    if (!target) return;
    const view = window.visualViewport;
    const place = () => {
      if (!el.isConnected) return;
      const r = target.getBoundingClientRect();
      const outer = target.closest('dialog')!.getBoundingClientRect();
      const x1 = Math.max(view?.offsetLeft || 0, outer.left) + 8;
      const x2 = Math.min((view?.width || innerWidth) + (view?.offsetLeft || 0), outer.right) - 8;
      const y1 = Math.max(view?.offsetTop || 0, outer.top) + 8;
      const y2 = Math.min((view?.height || innerHeight) + (view?.offsetTop || 0), outer.bottom) - 8;
      if (r.bottom <= y1 || r.top >= y2) { dismiss.current(); return; }
      el.style.maxWidth = Math.max(0, x2 - x1) + 'px';
      const before = r.top - y1 - 7, after = y2 - r.bottom - 7;
      const need = Math.min(el.scrollHeight + 2, 380);
      const above = prefer === 'up' ? (before >= need || before >= after) : (after < need && before > after);
      el.style.maxHeight = Math.min(420, Math.max(Math.min(160, y2 - y1), above ? before : after)) + 'px';
      const x = align === 'end' ? r.right - el.offsetWidth : r.left;
      const y = above ? r.top - el.offsetHeight - 7 : r.bottom + 7;
      el.style.left = Math.round(Math.max(x1, Math.min(x, x2 - el.offsetWidth))) + 'px';
      el.style.top = Math.round(Math.max(y1, Math.min(y, y2 - el.offsetHeight))) + 'px';
      el.dataset.direction = above ? 'up' : 'down';
    };
    el.showPopover?.();
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    observer.observe(target);
    const outside = (event: Event) => {
      // Clicking the composer's confirm button accepts the active suggestion.
      // Do not dismiss on pointerdown before the form can handle its submit.
      if (passive && event.target instanceof Element && event.target.closest('.xl-send')?.closest('form') === target.closest('form')) return;
      if (event.target instanceof Node && !el.contains(event.target) && !target.contains(event.target)) dismiss.current();
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node) || !el.contains(event.target)) place();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss.current();
      if (!passive) target.focus({ preventScroll: true });
    };
    window.addEventListener('resize', place);
    view?.addEventListener('resize', place);
    view?.addEventListener('scroll', place);
    document.addEventListener('scroll', scroll, true);
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    if (!passive) {
      const active = el.querySelector<HTMLButtonElement>('button[aria-checked=true]:not(:disabled)') ||
        el.querySelector<HTMLButtonElement>('button:not(:disabled)');
      active?.focus({ preventScroll: true });
      if (active && active.offsetTop + active.offsetHeight > el.clientHeight) el.scrollTop = active.offsetTop - 6;
    }
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      view?.removeEventListener('resize', place);
      view?.removeEventListener('scroll', place);
      document.removeEventListener('scroll', scroll, true);
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      el.hidePopover?.();
    };
  }, [anchor, align, passive, prefer]);
  return <div ref={ref} id={id} popover="manual" role={passive ? 'listbox' : 'menu'}
    aria-label={label} className={'xl-menu ' + className} onKeyDown={e => {
      if (passive || !['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
      e.preventDefault();
      const list = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      const pos = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 :
        (pos + (e.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length;
      list[next]?.focus();
    }}>
    {children}
  </div>;
}
