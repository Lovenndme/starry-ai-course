// Lets a student point at a part of a work and say how it should change. Like everything in cover.mjs it is sent ahead of the page's
// own scripts, cannot use anything outside itself, and does nothing until the window asks. What the student writes never
// comes in here: the page only says what is where.
export function pickParts(stoppable) {
  const chat = parent, frame = requestAnimationFrame, hold = stoppable();
  const tell = data => chat.postMessage({ type: 'starry:point', ...data }, '*');
  // Decoration often lets the pointer through. Here it is what the pointer is after.
  const solid = document.createElement('style');
  solid.textContent = '*{pointer-events:auto!important}';
  const stop = on => { hold(on); if (on) document.documentElement.append(solid); else solid.remove(); };

  // What sticks out of the window does not count.
  const seen = el => {
    const r = el.getBoundingClientRect(), x = Math.max(0, r.x), y = Math.max(0, r.y);
    return { x, y, w: Math.max(0, Math.min(innerWidth, r.right) - x), h: Math.max(0, Math.min(innerHeight, r.bottom) - y) };
  };
  /** How much of the window it takes, from 0 to 1. */
  const share = el => { const { w, h } = seen(el); return w * h / (innerWidth * innerHeight); };
  const isBig = el => share(el) > .55;
  // A button is one thing, and so are an icon and a line of text, however many elements they are made of.
  const whole = el => {
    const one = el.closest('button, a, label, select, input, textarea, text'), icon = el.closest('svg');
    if (one) return one;
    if (icon) { const { w, h } = seen(icon); return w * h < 6400 ? icon : el; }
    while (getComputedStyle(el).display === 'inline' && !el.matches('img, canvas, video')) el = el.parentElement;
    return el;
  };
  const partAt = (x, y) => {
    let far;
    for (const el of document.elementsFromPoint(x, y)) {
      if (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) continue;
      const leaf = whole(el), named = leaf.closest('[data-name]'), group = leaf.closest('g[id], g[class]') || leaf;
      // The hat, not the band around it. A star is not the sky, though. Without a name a group is only taken for one thing
      // if this is a good part of it.
      const part = named && !isBig(named) ? named : !isBig(group) && share(leaf) * 10 > share(group) ? group : leaf;
      // Many things are painted on one canvas, and only the painting knows which.
      const surface = part.matches('html, body, canvas, svg') && share(part) > .1;
      if (!surface && !isBig(part)) return part;
      // As large as the scene. What lies behind it is more likely meant, and else it itself, if it has a name.
      far ??= part.closest('[data-name]');
    }
    return far;
  };
  // Small and thin things need no steady hand.
  const near = (x, y) => {
    const here = partAt(x, y);
    if (!here || share(here) > .16) for (const r of [5, 10]) for (let i = 0; i < 8; i++) {
      const part = partAt(x + r * Math.cos(i * Math.PI / 4), y + r * Math.sin(i * Math.PI / 4));
      if (part && part !== here && share(part) < .08) return part;
    }
    return here;
  };

  /** Finds it again, in the next version too. That is why names go before places. */
  const pathOf = el => {
    const steps = [], only = path => document.querySelectorAll(path).length === 1;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const sure = [n.dataset.name && '[data-name=' + JSON.stringify(n.dataset.name) + ']', n.id && '#' + CSS.escape(n.id)].find(path => path && only(path));
      steps.unshift(sure || (n === document.body ? 'body' : n.localName + ':nth-child(' + (1 + [...n.parentElement.children].indexOf(n)) + ')'));
      if (sure) break;
    }
    return steps.join(' > ');
  };
  const find = path => { try { return document.querySelector(path); } catch { /* Not from here. */ } };
  const words = el => el.textContent.trim().replace(/\s+/g, ' ');
  const isText = el => !!words(el) && (el.localName === 'text' || (!el.closest('svg, button, a') && !el.querySelector('svg, img, canvas') && words(el).length < 80));
  const nameOf = el => el.dataset.name || el.getAttribute('aria-label') || el.querySelector(':scope > title')?.textContent || el.getAttribute('alt') ||
    ((isText(el) || el.matches('button, a, label')) && words(el)) || '';
  // Safari cannot draw a shadow along a shape inside a drawing. There it gets a frame, like text.
  const rings = !/^Apple/.test(navigator.vendor);
  const describe = el => {
    const levels = [], rect = seen(el), text = isText(el), css = getComputedStyle(el);
    for (let n = el; n; n = n.parentElement?.closest('[data-name]')) levels.unshift({ name: nameOf(n), path: pathOf(n) });
    return { levels, rect, big: isBig(el), text: text ? words(el).slice(0, 80) : '', round: parseFloat(css.borderTopLeftRadius) || 0,
      ring: !text && !isBig(el) && (el.closest('svg') ? rings : !words(el)),
      tag: el.localName, attributes: Object.fromEntries([...el.attributes].map(({ name, value }) => [name, value.slice(0, 80)])) };
  };
  // A line along its outline, not a box around it. White and blue show up on any colour.
  let lit, was;
  const light = el => {
    if (lit === el) return;
    lit?.style.setProperty('filter', ...was);
    lit = el;
    if (!el) return;
    was = [el.style.getPropertyValue('filter'), el.style.getPropertyPriority('filter')];
    const m = el.getScreenCTM?.(), k = m ? Math.hypot(m.a, m.b) || 1 : 1, own = getComputedStyle(el).filter;
    const line = (px, color) => [[px, 0], [-px, 0], [0, px], [0, -px]].map(([x, y]) => `drop-shadow(${x / k}px ${y / k}px 0 ${color})`).join(' ');
    el.style.setProperty('filter', (own === 'none' ? '' : own + ' ') + line(1.1, '#fff') + ' ' + line(1.5, '#0b62c4'), 'important');
  };
  const show = (n, el) => {
    // Without the line, or it would be told as part of it.
    light();
    const part = el && describe(el);
    if (part?.ring) light(el);
    tell({ n, part });
  };

  let watched = [], loop = 0, last = '';
  const report = () => {
    loop = watched.length ? frame(report) : 0;
    const moved = watched.map(path => {
      const el = find(path);
      if (!el?.getClientRects().length) return [path];
      const { x, y, w, h } = seen(el);
      return [path, ...[x, y, w, h].map(n => Math.round(n * 10) / 10)];
    });
    const text = JSON.stringify(moved);
    if (text !== last) { last = text; tell({ moved }); }
  };
  const act = {
    /** What is at this place, or what has this path. The page stands still from now on, unless it is only to light up. */
    over({ n, x, y, path, run }) { if (!run) stop(true); show(n, path ? find(path) : near(x, y)); },
    go() { light(); stop(false); },
    area({ n, rect: { x, y, w, h } }) {
      stop(true);
      light();
      const all = [...document.body.querySelectorAll('*')].filter(el => {
        const r = el.getBoundingClientRect();
        return r.width && r.height && r.x >= x - 6 && r.y >= y - 6 && r.right <= x + w + 6 && r.bottom <= y + h + 6;
      });
      const has = new Set(all), names = all.filter(el => el.dataset.name && !has.has(el.parentElement.closest('[data-name]')));
      const canvas = document.elementsFromPoint(x + w / 2, y + h / 2).find(el => el.localName === 'canvas'), on = canvas?.getBoundingClientRect();
      const kx = on && canvas.width / on.width, ky = on && canvas.height / on.height;
      tell({ n, part: { names: names.map(el => el.dataset.name), parts: names.length || canvas ? [] : all.filter(el => !has.has(el.parentElement)).slice(0, 3).map(describe),
        canvas: canvas && [(x - on.x) * kx, (y - on.y) * ky, w * kx, h * ky, canvas.width, canvas.height] } });
    },
    watch({ paths }) { watched = paths; last = ''; loop ||= frame(report); },
    scroll({ x, y, dx, dy }) {
      let el = document.elementFromPoint(x, y);
      while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      (el || document.scrollingElement).scrollBy(dx, dy);
    },
  };
  addEventListener('message', event => {
    if (event.source !== chat || event.data?.type !== 'starry:point') return;
    event.stopImmediatePropagation();
    act[event.data.do]?.(event.data);
  });
}
