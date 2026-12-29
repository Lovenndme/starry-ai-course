import { headline, type News } from './xiaolanTopics.ts';

// Xiaolan calls through Windows or macOS while nobody can see the page. A title, a text, an icon and a tag are all
// that Chrome, Edge, Firefox and Safari have in common, so a call is made of nothing else.

const KEY = 'starry.xiaolan.notify.v1';
const icon = new URL('../assets/xiaolan-call.png', import.meta.url).href;

function make(title: string, options?: NotificationOptions) {
  // On a phone the constructor is there, but throws.
  try { return new Notification(title, options); } catch { return undefined; }
}
/** Shows a call, and gives back how to take it down. */
function show(title: string, body: string, chat = '', go?: () => void) {
  const call = make(title, { body, icon, tag: 'starry-xiaolan-' + chat });
  if (call) call.onclick = () => { window.focus(); call.close(); go?.(); };
  return () => call?.close();
}

let able: boolean | undefined;
/** Without permission a call shows nothing, so trying one is safe. */
export const canCall = () => able ??= window.isSecureContext && 'Notification' in window && 'locks' in navigator
  && (Notification.permission === 'granted' || !!make(''));
function turnedOff() {
  try { return !!localStorage.getItem(KEY); } catch { return false; }
}
export const isCalling = () => canCall() && Notification.permission === 'granted' && !turnedOff();
/** The browser has not been asked, and the student has not said no to asking. */
export const mayOffer = () => canCall() && Notification.permission === 'default' && !turnedOff();

/** Call it straight from a click or a key: Firefox and Safari turn down everything else. */
export async function setCalling(on: boolean) {
  const answer = on ? await Notification.requestPermission() : 'default';
  try { if (answer === 'granted') localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'off'); } catch { /* Asked again next time. */ }
  // macOS asks in its turn when the first call comes, and neither system tells a page that it holds calls back.
  // So one comes now, while the student is here to see it.
  if (answer === 'granted') setTimeout(show('小蓝会这样叫你', '点一下就能回到对话'), 6000);
  return answer;
}

/** Another tab may be in front of the page, or another program may have the keyboard. */
export const inSight = () => !document.hidden && document.hasFocus();

/** What to call about. A chat heard of for the first time is no news, only what becomes of it. */
export const cameUp = (before: News[], now: News[]) => now.filter(item => {
  const last = before.find(other => other.id === item.id);
  return last && last.state !== item.state && item.state !== 'running';
});
export const callTitle = (item: News) => headline(item).replace(/^(?!小蓝)/, '小蓝');

const browser = {
  isCalling, inSight, show,
  pause: (ms: number) => new Promise<unknown>(resolve => setTimeout(resolve, ms)),
  /** Runs it unless another page is at the same. */
  claim: (what: string, run: () => Promise<unknown>) =>
    navigator.locks.request('starry.xiaolan.call.' + what, { ifAvailable: true }, async lock => { if (lock) await run(); }),
};

/** Calls about what comes up while the page is out of sight. A click on a call goes to its chat. */
export function caller(go: (id: string) => void, { isCalling, inSight, show, pause, claim } = browser) {
  let known: News[] = [];
  const shown = new Map<string, { state: News['state']; close: () => void }>();
  const stateOf = (id: string) => known.find(item => item.id === id)?.state;

  async function call(item: News) {
    const { id, title, state } = item;
    // A page in sight tells it by itself. It goes first, so that the others find it told.
    if (!inSight()) await pause(800);
    await claim(id + state, async () => {
      if (!inSight() && stateOf(id) === state) shown.set(id, { state, close: show(callTitle(item), title, id, () => go(id)) });
      // Until every other page has heard of it too.
      await pause(4000);
    });
  }

  return {
    /** Takes all there is to say right now. */
    hear(chats: News[]) {
      const before = known;
      known = chats;
      for (const [id, { state, close }] of shown) if (stateOf(id) !== state) { close(); shown.delete(id); }
      if (isCalling()) for (const item of cameUp(before, chats)) void call(item);
    },
    /** The student is back, and finds it all on the page. */
    clear() {
      for (const { close } of shown.values()) close();
      shown.clear();
    },
  };
}
