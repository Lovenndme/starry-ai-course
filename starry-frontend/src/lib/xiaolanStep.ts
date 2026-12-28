// The open window is a step in the browser's history, at the same address: Back closes it, and a refresh finds it open.

type Step = { full?: boolean };
export const marked = (): Step | undefined => history.state?.xiaolan;

function mark(how: 'pushState' | 'replaceState', xiaolan: Step) {
  try { history[how]({ ...history.state, xiaolan }, ''); } catch { /* The window works without it, only Back leaves the page. */ }
}
export const enter = () => mark('pushState', {});
/** Whether the window fills the screen. */
export const keepFull = (full: boolean) => { if (marked()) mark('replaceState', { full }); };

export function leave() {
  if (!marked()) return;
  // Links followed inside a previewed page are steps too. Only the newer interface passes over them.
  const { navigation } = window as { navigation?: { canGoBack: boolean; back: () => Record<string, Promise<unknown>> } };
  if (navigation?.canGoBack) void Promise.allSettled(Object.values(navigation.back()));
  else history.back();
}
