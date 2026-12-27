import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom';
import { useEffect, useState, type RefObject } from 'react';

// Keep the single tooltip inside the modal's top layer, outside its scroll panes.
export function XiaolanTooltip({ dialog }: { dialog: RefObject<HTMLElement | null> }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const { refs, floatingStyles, isPositioned } = useFloating({
    elements: { reference: target }, placement: 'top', open: Boolean(target),
    middleware: [offset(7), flip({ padding: 8 }), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });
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
        if (el.isConnected && !el.matches('[aria-expanded=true],:disabled')) setTarget(el);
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
  return target?.isConnected ? <div role="tooltip" ref={refs.setFloating} className="xl-tooltip"
    style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}>{target.dataset.xlTip}</div> : null;
}
