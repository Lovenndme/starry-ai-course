// The cover on a file card is the page itself. It runs for a moment, holds that frame, and moves again only while
// the pointer is over the card. This function is sent ahead of the page's own scripts, so it cannot use anything outside itself.
function holdStill() {
  const { requestAnimationFrame: frame, setTimeout: later, setInterval: every } = window;
  const clock = performance.now.bind(performance), date = Date.now;
  let left = 900, last = 0, playing = false, held = false, since = 0, lost = 0, waiting = [], stopped = [];
  window.requestAnimationFrame = fn => frame(time => held ? waiting.push(() => window.requestAnimationFrame(fn)) : fn(time - lost));
  window.setTimeout = (fn, ms, ...rest) => later(() => held ? waiting.push(() => fn(...rest)) : fn(...rest), ms);
  window.setInterval = (fn, ms, ...rest) => every(() => held || fn(...rest), ms);
  // Its clock stops too. Otherwise a game would leap ahead by all the time it was held.
  const behind = () => lost + (held ? clock() - since : 0);
  performance.now = () => clock() - behind();
  Date.now = () => Math.round(date() - behind());
  // A page nobody clicked must not take the keyboard away from the message being typed.
  window.focus = HTMLElement.prototype.focus = SVGElement.prototype.focus = () => {};
  const still = document.createElement('style');
  still.textContent = '*,::before,::after{animation-play-state:paused!important}';
  const update = () => {
    if (held === (left <= 0 && !playing)) return;
    if (held) lost += clock() - since;
    else since = clock();
    held = !held;
    for (const svg of document.querySelectorAll('svg')) held ? svg.pauseAnimations() : svg.unpauseAnimations();
    if (held) {
      stopped = [...document.querySelectorAll('video,audio')].filter(media => !media.paused);
      for (const item of document.getAnimations()) {
        if (item.playState !== 'running') continue;
        // Something still on its way in would leave the cover half empty.
        if (item.effect.getComputedTiming().endTime <= 3000) item.finish();
        else if (!(item instanceof CSSAnimation)) stopped.push(item);
      }
      for (const item of stopped) item.pause();
      document.documentElement.append(still);
    } else {
      still.remove();
      for (const item of stopped) item.play()?.catch(() => {});
      const go = waiting;
      waiting = [];
      for (const fn of go) fn();
    }
  };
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
    if (left > 0) frame(count);
    else update();
  };
  addEventListener('load', () => frame(count));
}

// A page that is still being made is replaced while the student looks at it. It tells where it has been scrolled to, and the
// next one is put at the same place. This one is sent ahead of the page's own scripts, too.
function keepPlace() {
  const chat = parent, go = scrollTo;
  addEventListener('scroll', () => chat.postMessage({ type: 'starry:place', x: window.scrollX, y: window.scrollY }, '*'));
  addEventListener('message', event => {
    if (event.source !== chat || event.data?.type !== 'starry:place') return;
    event.stopImmediatePropagation();
    go({ left: event.data.x, top: event.data.y, behavior: 'instant' });
  });
  // Until somebody uses this page, it must not take the keyboard away from the message being typed.
  for (const target of [window, HTMLElement.prototype, SVGElement.prototype]) {
    const { focus } = target;
    target.focus = function (options) { if (navigator.userActivation?.hasBeenActive) focus.call(this, options); };
  }
}

function runFirst(script, html) {
  // Anything but a comment ahead of the doctype would switch the page to quirks mode.
  const doctype = /<!doctype[^>]*>/i.exec(html);
  const first = doctype && !html.slice(0, doctype.index).replace(/<!--[^]*?-->/g, '').trim();
  const start = first ? doctype.index + doctype[0].length : 0;
  return html.slice(0, start) + '<script>(' + script + ')()</script>' + html.slice(start);
}
export const coverPage = html => runFirst(holdStill, html);
export const keepPage = html => runFirst(keepPlace, html);
