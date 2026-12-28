import { createElement, lazy, useState, type ComponentProps, type ComponentType, type ElementType } from 'react';

// Once a Suspense fallback shows, React holds it for 300 ms even if the code
// arrives in 10 ms, so a lazy() panel moves the page twice the first time.
// Fetch the code up front and render it without suspending.
export function early<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  const Later = lazy(load);
  let Ready: T | undefined;
  load().then(m => { Ready = m.default; }, () => { /* lazy() tries again when the panel opens. */ });
  return function Early(props: ComponentProps<T>) {
    const [View] = useState<ElementType>(() => Ready || Later);
    return createElement(View, props);
  };
}
