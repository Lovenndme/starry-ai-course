// The functions below are sent ahead of a page's own scripts, so none of them can use anything outside itself.
import { pickParts } from './point.mjs';

// Makes the time in a page stop and go. `settle` is for a page that is to stand still as a picture.
function stoppable(settle) {
  const { requestAnimationFrame: frame, setTimeout: later, clearTimeout: cancel, setInterval: every } = window;
  const clock = performance.now.bind(performance), date = Date.now, timers = new Map();
  const waiting = [];
  let held = false, since = 0, lost = 0, stopped = [];
  window.requestAnimationFrame = fn => frame(time => held ? waiting.push(fn) : fn(time - lost));
  // While it is held a timer keeps what is left of its time. Otherwise a story told by the clock would leap to its end.
  const run = timer => later(() => { timers.delete(timer.id); timer.fn(); }, timer.due - performance.now());
  window.setTimeout = (fn, ms, ...rest) => {
    const timer = { fn: () => fn(...rest), due: performance.now() + (+ms || 0) };
    // The page knows it by its first number.
    timer.id = timer.now = run(timer);
    if (held) cancel(timer.now);
    timers.set(timer.id, timer);
    return timer.id;
  };
  window.clearTimeout = window.clearInterval = id => { cancel(timers.get(id)?.now ?? id); timers.delete(id); };
  window.setInterval = (fn, ms, ...rest) => every(() => held || fn(...rest), ms);
  // Its clock stops too. Otherwise a game would leap ahead by all the time it was held.
  const behind = () => lost + (held ? clock() - since : 0);
  performance.now = () => clock() - behind();
  Date.now = () => Math.round(date() - behind());
  const still = document.createElement('style');
  still.textContent = '*,::before,::after{animation-play-state:paused!important}';
  return hold => {
    if (held === hold) return;
    if (held) lost += clock() - since;
    else since = clock();
    held = hold;
    for (const svg of document.querySelectorAll('svg')) held ? svg.pauseAnimations() : svg.unpauseAnimations();
    if (held) {
      stopped = [...document.querySelectorAll('video,audio')].filter(media => !media.paused);
      for (const item of document.getAnimations()) {
        if (item.playState !== 'running') continue;
        // Something still on its way in would leave the picture half empty.
        if (settle && item.effect.getComputedTiming().endTime <= 3000) item.finish();
        else if (!(item instanceof CSSAnimation)) stopped.push(item);
      }
      for (const item of stopped) item.pause();
      for (const timer of timers.values()) cancel(timer.now);
      document.documentElement.append(still);
    } else {
      still.remove();
      for (const item of stopped) item.play()?.catch(() => {});
      for (const fn of waiting.splice(0)) window.requestAnimationFrame(fn);
      for (const timer of timers.values()) timer.now = run(timer);
    }
  };
}

// The cover on a file card is the page itself. It runs for a moment, holds that frame, and moves again only while
// the pointer is over the card.
function holdStill(stoppable) {
  const hold = stoppable(true);
  let left = 900, last = 0, playing = false;
  // A page nobody clicked must not take the keyboard away from the message being typed.
  window.focus = HTMLElement.prototype.focus = SVGElement.prototype.focus = () => {};
  const update = () => hold(left <= 0 && !playing);
  addEventListener('message', event => {
    if (event.source !== parent || !/^starry:cover-(?:play|hold)$/.test(event.data)) return;
    event.stopImmediatePropagation();
    playing = event.data === 'starry:cover-play';
    update();
  });
  // Frames, not time: an off-screen page draws nothing, and would be held while still blank.
  const count = time => {
    left -= Math.min(time - (last || time), 50);
    last = time;
    if (left > 0) requestAnimationFrame(count);
    else update();
  };
  addEventListener('load', () => requestAnimationFrame(count));
}

// Another version of a page, or a newer copy while it is being made, takes its place in front of the student. The page says how
// far it was scrolled and, when asked, how far its animations are. The next one goes on from there.
function keepPlace() {
  const chat = parent, go = scrollTo, now = Date.now, drawings = () => [...document.querySelectorAll('svg')];
  // What moves with the scrolling has no time of its own.
  const moving = () => document.getAnimations().filter(item => typeof item.currentTime === 'number');
  const tell = more => chat.postMessage({ type: 'starry:place', x: window.scrollX, y: window.scrollY, ...more }, '*');
  addEventListener('scroll', () => tell());
  addEventListener('message', event => {
    if (event.source !== chat || event.data?.type !== 'starry:place') return;
    event.stopImmediatePropagation();
    const { x, y, at } = event.data;
    if (x === undefined) {
      tell({ at: [Math.max(0, ...moving().map(item => item.currentTime)), Math.max(0, ...drawings().map(svg => svg.getCurrentTime())), now()] });
      return;
    }
    go({ left: x, top: y, behavior: 'instant' });
    if (!at) return;
    // The two are on show together while one fades into the other, so the time the message took counts as well.
    const late = now() - at[2];
    for (const item of moving()) item.currentTime = at[0] + late;
    for (const svg of drawings()) svg.setCurrentTime(at[1] + late / 1000);
  });
}

// While a page is being made, the student writes. Until somebody uses it, it must not take the keyboard away from that.
function waitForHand() {
  for (const target of [window, HTMLElement.prototype, SVGElement.prototype]) {
    const { focus } = target;
    target.focus = function (options) { if (navigator.userActivation?.hasBeenActive) focus.call(this, options); };
  }
}

function runFirst(html, ...scripts) {
  // Anything but a comment ahead of the doctype would switch the page to quirks mode.
  const doctype = /<!doctype[^>]*>/i.exec(html);
  const first = doctype && !html.slice(0, doctype.index).replace(/<!--[^]*?-->/g, '').trim();
  const start = first ? doctype.index + doctype[0].length : 0;
  return html.slice(0, start) + '<script>' + scripts.map(script => '(' + script + ')(' + stoppable + ')').join(';') + '</script>' + html.slice(start);
}
export const coverPage = html => runFirst(html, holdStill);
/** A finished page in the panel, and one that is still being made. */
export const pointPage = html => runFirst(html, keepPlace, pickParts);
export const keepPage = html => runFirst(html, keepPlace, pickParts, waitForHand);
