import { useLayoutEffect, useRef, type PointerEvent } from 'react';

const storageKey = 'starry.xiaolan.width.v1';
const minimum = 420;
const maximum = () => Math.max(minimum, window.innerWidth - 16);
const clamp = (width: number) => Math.min(maximum(), Math.max(minimum, Math.round(width)));
const property = '--xl-user-width';

interface Drag {
  grip: HTMLDivElement;
  pointer: number;
  x: number;
  width: number;
  previous: string;
}

/** The dialog stays centered, so each edge moves by half the width change. */
export function XiaolanResize() {
  const handles = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  function commit(width: number | null) {
    const style = handles.current!.parentElement!.style;
    if (width === null) style.removeProperty(property);
    else style.setProperty(property, width + 'px');
    try {
      if (width === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, String(width));
    } catch { /* Keep resizing available when browser storage is disabled. */ }
  }

  function finish(width?: number) {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    const dialog = handles.current!.parentElement!;
    if (width === undefined || width === active.width) dialog.style.setProperty(property, active.previous);
    else commit(width);
    delete dialog.dataset.resizing;
    if (active.grip.hasPointerCapture(active.pointer)) active.grip.releasePointerCapture(active.pointer);
  }

  useLayoutEffect(() => {
    const grips = handles.current!;
    const dialog = grips.parentElement!;
    try {
      const width = Number(localStorage.getItem(storageKey));
      if (Number.isFinite(width) && width >= minimum) dialog.style.setProperty(property, width + 'px');
    } catch { /* Use the default layout. */ }
    const measure = () => {
      const current = String(dialog.offsetWidth);
      for (const grip of grips.children) {
        grip.setAttribute('aria-valuenow', current);
        grip.setAttribute('aria-valuemax', String(maximum()));
      }
    };
    const cancel = (event: KeyboardEvent) => {
      if (drag.current && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish();
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(dialog);
    window.addEventListener('resize', measure);
    dialog.addEventListener('keydown', cancel, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      dialog.removeEventListener('keydown', cancel, true);
    };
  }, []);

  function handle(side: 'left' | 'right') {
    const direction = side === 'left' ? -1 : 1;
    const move = (event: PointerEvent<HTMLDivElement>) => {
      const active = drag.current;
      if (!active || event.pointerId !== active.pointer) return;
      const width = clamp(active.width + (event.clientX - active.x) * direction * 2);
      if (event.type === 'pointerup') finish(width);
      else handles.current!.parentElement!.style.setProperty(property, width + 'px');
    };
    return <div role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={`从${direction < 0 ? '左' : '右'}侧调整对话宽度`} aria-valuemin={minimum}
      title="拖动调整宽度，双击还原" className={'xl-resize-' + side}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary || drag.current) return;
        event.preventDefault(); // Keep the composer selection and keyboard focus.
        const dialog = handles.current!.parentElement!;
        const grip = event.currentTarget;
        grip.setPointerCapture(event.pointerId);
        drag.current = { grip, pointer: event.pointerId, x: event.clientX,
          width: dialog.offsetWidth, previous: dialog.style.getPropertyValue(property) };
        dialog.dataset.resizing = side;
      }}
      onPointerMove={move} onPointerUp={move}
      onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) finish(); }}
      onDoubleClick={() => commit(null)}
      onKeyDown={event => {
        if (drag.current || event.altKey || event.metaKey || event.ctrlKey) return;
        const width = handles.current!.parentElement!.offsetWidth;
        const step = (event.shiftKey ? 64 : 16) * direction;
        switch (event.key) {
          case 'ArrowLeft': commit(clamp(width - step)); break;
          case 'ArrowRight': commit(clamp(width + step)); break;
          case 'Home': commit(minimum); break;
          case 'End': commit(maximum()); break;
          case 'Enter': commit(null); break;
          default: return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}/>;
  }

  return <div className="xl-resize" ref={handles}>{handle('left')}{handle('right')}</div>;
}
