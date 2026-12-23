interface PressState {
  element: HTMLElement;
  id?: number;
  x?: number;
  y?: number;
  touch?: boolean;
  key?: string;
}

const isEnabled = (element: Element | null): element is HTMLElement =>
  element instanceof HTMLElement &&
  element.isConnected &&
  !element.matches(':disabled,[aria-disabled="true"]') &&
  !element.closest('fieldset:disabled');

let bound = false;

export function bindPressFeedback(): void {
  if (bound) return;
  bound = true;

  let press: PressState | null = null;
  let hoverSuppressed = false;

  const observer = new MutationObserver(() => {
    if (press && !isEnabled(press.element)) release();
  });

  function release(): void {
    press?.element.removeAttribute('data-pressed');
    observer.disconnect();
    press = null;
  }

  function findTarget(event: Event): HTMLElement | null {
    const raw = event.target;
    if (!(raw instanceof Element)) return null;
    const element = raw.closest('.physical-control');
    return isEnabled(element) ? element : null;
  }

  function hold(element: HTMLElement, details: Omit<PressState, 'element'>): void {
    if (press?.element !== element) release();
    press = { element, ...details };
    observer.observe(element, { attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });
    const field = element.closest('fieldset');
    if (field) observer.observe(field, { attributes: true, attributeFilter: ['disabled'] });
    element.setAttribute('data-pressed', '');
  }

  function trackHoverInput(event: PointerEvent): void {
    if (!event.pointerType) return;
    const suppress = event.pointerType !== 'mouse';
    if (suppress === hoverSuppressed) return;
    hoverSuppressed = suppress;
    document.documentElement.toggleAttribute('data-physical-hover-suppressed', suppress);
  }

  document.addEventListener('pointerover', trackHoverInput, { passive: true });
  document.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      trackHoverInput(event);
      if (event.button !== 0 || !event.isPrimary) return;
      const element = findTarget(event);
      if (!element) {
        release();
        return;
      }
      const { pointerId: id, clientX: x, clientY: y, pointerType } = event;
      hold(element, { id, x, y, touch: pointerType === 'touch' });
    },
    { passive: true },
  );
  document.addEventListener(
    'pointermove',
    (event: PointerEvent) => {
      trackHoverInput(event);
      if (!press || press.id !== event.pointerId) return;
      const { clientX: x, clientY: y } = event;
      const { left, right, top, bottom } = press.element.getBoundingClientRect();
      if (
        x < left ||
        x > right ||
        y < top ||
        y > bottom ||
        (press.touch && press.x !== undefined && press.y !== undefined && Math.hypot(x - press.x, y - press.y) > 9)
      ) {
        release();
      }
    },
    { passive: true },
  );

  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    document.addEventListener(
      name,
      (event: PointerEvent) => {
        if (press?.id === event.pointerId) release();
      },
      { passive: true },
    );
  }

  document.addEventListener('dragstart', release);
  document.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229 || ![' ', 'Enter'].includes(event.key)) return;
    const element = findTarget(event);
    if (!element || (event.key === ' ' && element.matches('a'))) return;
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    hold(element, { key: event.key });
  });
  document.addEventListener('keyup', (event: KeyboardEvent) => {
    if (press?.key === event.key) release();
  });
  document.addEventListener('focusout', (event: FocusEvent) => {
    if (press?.key && event.target instanceof Node && press.element.contains(event.target)) release();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) release();
  });
  window.addEventListener('blur', release);
  window.addEventListener('pagehide', release);
}
