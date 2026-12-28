import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom';
import { useCallback, useEffect, useState, type RefObject } from 'react';

// A name that is on screen in full needs no hint.
const told = (el: HTMLElement) => el.textContent!.includes(el.dataset.xlTip!) &&
  ![el, ...el.querySelectorAll('*')].some(part => part.scrollWidth > part.clientWidth);
// Beside a list and below the ideas, so it never covers what the pointer goes to next.
const side = (el: HTMLElement | null) => el?.closest('.xl-sidebar, .xl-menu') ? 'right' : el?.closest('.xl-ideas') ? 'bottom' : 'top';

/** The only hint in the window, for anything with data-xl-tip. As a popover it also shows above menus and dialogs. */
export function XiaolanTooltip({ dialog }: { dialog: RefObject<HTMLElement | null> }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const { refs, floatingStyles, isPositioned } = useFloating({
    elements: { reference: target }, strategy: 'fixed', placement: side(target), open: Boolean(target),
    middleware: [offset(7), flip({ padding: 8, fallbackAxisSideDirection: 'end' }), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });
  // Open it before it is measured. Not in an effect: the library's own refs still hold the last hint for a moment after it is gone.
  const show = useCallback((el: HTMLDivElement) => {
    el.showPopover?.();
    refs.setFloating(el);
    return () => { el.hidePopover?.(); refs.setFloating(null); };
  }, [refs]);
  useEffect(() => {
    const root = dialog.current!;
    let timer: number | undefined;
    const clear = () => { clearTimeout(timer); setTarget(null); };
    const enter = (e: PointerEvent | FocusEvent) => {
      if ('pointerType' in e && e.pointerType === 'touch') return;
      const el = e.target instanceof Element && e.target.closest<HTMLElement>('[data-xl-tip]');
      if (!el || el.matches(':disabled') || (e.type === 'focusin' && !el.matches(':focus-visible'))) return;
      if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
      clear();
      timer = window.setTimeout(() => {
        if (el.isConnected && !el.matches('[aria-expanded=true],:disabled') && !told(el)) setTarget(el);
      }, e.type === 'focusin' ? 120 : 420);
    };
    const leave = (e: PointerEvent) => {
      const el = e.target instanceof Element && e.target.closest('[data-xl-tip]');
      if (el && (!(e.relatedTarget instanceof Node) || !el.contains(e.relatedTarget))) clear();
    };
    root.addEventListener('pointerover', enter);
    root.addEventListener('pointerout', leave);
    root.addEventListener('focusin', enter);
    root.addEventListener('focusout', clear);
    root.addEventListener('pointerdown', clear, true);
    root.addEventListener('keydown', clear, true);
    return () => {
      clearTimeout(timer);
      root.removeEventListener('pointerover', enter);
      root.removeEventListener('pointerout', leave);
      root.removeEventListener('focusin', enter);
      root.removeEventListener('focusout', clear);
      root.removeEventListener('pointerdown', clear, true);
      root.removeEventListener('keydown', clear, true);
    };
  }, [dialog]);
  return target?.isConnected ? <div role="tooltip" popover="manual" ref={show} className="xl-tooltip"
    style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}>{target.dataset.xlTip}</div> : null;
}
