// Main entry for Subject Archipelago: floating map, routes, passport, and immersive subject labs.
import { sfx, setSoundEnabled } from './audio.js';
import { createEnglishTask, mathsTask } from './labs/classic.js';
import { mountPhysicsLab } from './labs/physics.js';
import { mountChemistryLab } from './labs/chemistry.js';
import { mountLanguageLab } from './labs/language.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const icon = name => '<svg class="icon" aria-hidden="true"><use href="#' + name + '"/></svg>';
const panel = $('#panel');
const contents = $('#contents');
const confettiBox = $('.confetti');
const profile = $('#profile');
const guideImage = $('.guide img').getAttribute('src');
const storageKey = 'starry.islands.v1';

const islands = {
  language: { name: '语文书院', task: '飞花令 · 诗词接龙', badge: '拾诗人', lab: mountLanguageLab },
  english: { name: '英语小镇', task: '送信过河', badge: '单词魔法师' },
  maths: { name: '数学城堡', task: '拨准钟楼', badge: '时间领航员' },
  physics: { name: '物理工坊', task: '自由力学实验室', badge: '平衡大师', lab: mountPhysicsLab },
  chemistry: { name: '化学小屋', task: '自由化学实验室', badge: '分子设计师', lab: mountChemistryLab }
};
const keys = Object.keys(islands);
const routeEdges = [
  ['language', 'english'],
  ['english', 'maths'],
  ['physics', 'english'],
  ['english', 'chemistry'],
  ['language', 'physics'],
  ['maths', 'chemistry']
];

const stars = [
  [9, 14, 1], [11, 12, .5], [37.5, 24, .82], [40, 22, .43],
  [63, 34, 1.25], [66, 32, .58], [91, 13, .76], [33, 45, 1.23],
  [71, 51, .7], [8, 59, .92], [13, 69, .65], [43, 76, 1.03],
  [56, 78, .52], [87, 66, .64], [92, 57, 1.14], [53, 31, .6]
];
$('#stardust').innerHTML = stars.map(([x, y, s], i) =>
  `<svg class="sparkle" style="left:${x}%;top:${y}%;scale:${s};animation-delay:-${(i * 1.7) % 4}s"><use href="#glint"/></svg>`
).join('');

function readPassport() {
  const data = {
    name: '喵喵',
    motion: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    sound: true,
    visits: {},
    labs: {}
  };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (typeof saved?.name === 'string' && saved.name.trim()) data.name = saved.name.slice(0, 6);
    if (typeof saved?.motion === 'boolean') data.motion = saved.motion;
    if (typeof saved?.sound === 'boolean') data.sound = saved.sound;
    if (saved?.labs && typeof saved.labs === 'object') data.labs = saved.labs;
    for (const key of keys) {
      const visit = saved?.visits?.[key];
      if (Number.isSafeInteger(visit?.at) && visit.at > 0 && visit.at < 8e15) {
        data.visits[key] = { at: visit.at, done: visit.done === true };
      }
    }
  } catch { /* Private windows can disallow storage. */ }
  return data;
}

const passport = readPassport();
setSoundEnabled(passport.sound);
const earned = () => keys.filter(key => passport.visits[key]?.done);
let notifyTimer;
let lastIsland;
let hoveredIsland = null;
let panelCleanup = null;
let memoryOnly = false;

function notify(message) {
  clearTimeout(notifyTimer);
  const toast = $('.notice');
  toast.textContent = message;
  toast.classList.add('visible');
  notifyTimer = setTimeout(() => toast.classList.remove('visible'), 2500);
}

function setNavCurrent(active) {
  for (const btn of $$('.top nav button')) {
    if (btn.dataset.action === active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
}

function drawRoutes() {
  const svg = $('#routes');
  const world = $('.world');
  const box = world.getBoundingClientRect();
  if (box.width < 10 || box.height < 10) return;
  svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  const centers = {};
  for (const key of keys) {
    const el = $('.isle.' + key);
    centers[key] = [el.offsetLeft, el.offsetTop - el.offsetHeight * .04];
  }
  const parts = [];
  for (const [a, b] of routeEdges) {
    const [x1, y1] = centers[a];
    const [x2, y2] = centers[b];
    const vertical = Math.abs(x2 - x1) < 40;
    const bow = vertical ? (x1 < box.width / 2 ? -24 : 24) : 0;
    const mx = (x1 + x2) / 2 + bow;
    const my = (y1 + y2) / 2 - (vertical ? 0 : Math.min(28, Math.hypot(x2 - x1, y2 - y1) * .11));
    const done = Boolean(passport.visits[a]?.done && passport.visits[b]?.done);
    const active = hoveredIsland === a || hoveredIsland === b;
    const cls = 'route-line' + (done ? ' done' : '') + (active ? ' active' : '');
    parts.push(`<path class="${cls}" d="M${x1.toFixed(1)} ${y1.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`);
    const dx = .25 * x1 + .5 * mx + .25 * x2;
    const dy = .25 * y1 + .5 * my + .25 * y2;
    parts.push(`<circle class="route-dot${done || active ? ' done' : ''}" cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="${active ? 3.4 : 2.3}"/>`);
  }
  svg.innerHTML = parts.join('');
}

function refresh(save = true) {
  if (save) {
    try { localStorage.setItem(storageKey, JSON.stringify(passport)); }
    catch { memoryOnly = true; }
  }
  setSoundEnabled(passport.sound);
  const count = earned().length;
  $('#nickname').textContent = passport.name;
  $('#points').textContent = count;
  $('.score').setAttribute('aria-label', '探险星星 ' + count + ' 颗，查看徽章');
  $('#motion').checked = passport.motion;
  $('#sound').setAttribute('aria-pressed', String(passport.sound));
  document.documentElement.classList.toggle('still', !passport.motion);
  document.documentElement.classList.toggle('animate', passport.motion);
  if (!passport.motion) {
    document.documentElement.style.setProperty('--px', '0');
    document.documentElement.style.setProperty('--py', '0');
  }
  $('.guide').classList.toggle('invite', count === 0);
  for (const key of keys) {
    const button = $('.isle.' + key);
    const done = Boolean(passport.visits[key]?.done);
    button.classList.toggle('completed', done);
    button.setAttribute('aria-label', islands[key].name + (done ? '，已完成' : ''));
  }
  drawRoutes();
}

/* Pointer parallax on desktop */
if (matchMedia('(pointer: fine)').matches) {
  let raf = 0;
  let tx = 0, ty = 0;
  $('.sky').addEventListener('pointermove', event => {
    if (!passport.motion || panel.open) return;
    const r = event.currentTarget.getBoundingClientRect();
    tx = ((event.clientX - r.left) / r.width - .5) * 2;
    ty = ((event.clientY - r.top) / r.height - .5) * 2;
    if (!raf) {
      raf = requestAnimationFrame(() => {
        raf = 0;
        document.documentElement.style.setProperty('--px', tx.toFixed(3));
        document.documentElement.style.setProperty('--py', ty.toFixed(3));
      });
    }
  });
  $('.sky').addEventListener('pointerleave', () => {
    document.documentElement.style.setProperty('--px', '0');
    document.documentElement.style.setProperty('--py', '0');
  });
}

for (const btn of $$('.isle')) {
  const key = btn.dataset.island;
  btn.addEventListener('pointerenter', () => { hoveredIsland = key; drawRoutes(); });
  btn.addEventListener('pointerleave', () => { if (hoveredIsland === key) { hoveredIsland = null; drawRoutes(); } });
  btn.addEventListener('focus', () => { hoveredIsland = key; drawRoutes(); });
  btn.addEventListener('blur', () => { if (hoveredIsland === key) { hoveredIsland = null; drawRoutes(); } });
}

if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => drawRoutes()).observe($('.world'));
} else {
  window.addEventListener('resize', drawRoutes);
}

function setProfile(visible) {
  profile.hidden = !visible;
  $('.user').setAttribute('aria-expanded', visible);
  if (visible) $('#name').value = passport.name;
}
$('#profile-form').onsubmit = event => {
  event.preventDefault();
  const name = $('#name').value.trim();
  if (!name) { $('#name').focus(); return; }
  passport.name = name;
  refresh();
  setProfile(false);
  $('.user').focus();
  sfx.click();
  notify(memoryOnly ? '昵称仅在本次浏览中有效' : '已保存昵称');
};
$('#motion').onchange = event => {
  passport.motion = event.target.checked;
  refresh();
  sfx.click();
};
$('#sound').onclick = () => {
  passport.sound = !passport.sound;
  refresh();
  if (passport.sound) sfx.click();
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !profile.hidden) {
    setProfile(false);
    $('.user').focus();
  }
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('.account')) setProfile(false);
});

function clearPanelEffects() {
  if (panelCleanup) { panelCleanup(); panelCleanup = null; }
  confettiBox.innerHTML = '';
}

function celebrate() {
  if (!passport.motion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const palette = ['#ffd43b', '#ff7a59', '#38a1ff', '#31c48d', '#a66cff', '#ff9ec7'];
  confettiBox.innerHTML = Array.from({ length: 18 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 18 + (i % 2 ? .14 : -.1);
    const dist = 95 + (i % 3) * 46;
    const dx = (Math.cos(angle) * dist).toFixed(1) + 'px';
    const dy = (Math.sin(angle) * dist - 26).toFixed(1) + 'px';
    const rot = ((i % 2 ? 1 : -1) * (140 + i * 18)) + 'deg';
    return `<i style="--c:${palette[i % palette.length]};--dx:${dx};--dy:${dy};--r:${rot}"></i>`;
  }).join('');
  setTimeout(() => { confettiBox.innerHTML = ''; }, 1050);
}

function nudge(el) {
  if (!el || !passport.motion) return;
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

function show(markup, navKey = 'map', wide = false) {
  clearPanelEffects();
  setProfile(false);
  setNavCurrent(navKey);
  panel.classList.toggle('is-wide', wide);
  contents.innerHTML = markup;
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
  $('#panel-title')?.focus({ preventScroll: true });
}
function closePanel() {
  clearPanelEffects();
  if (panel.open) panel.close();
  panel.classList.remove('is-wide');
  setProfile(false);
  setNavCurrent('map');
}
panel.addEventListener('cancel', () => {
  clearPanelEffects();
  panel.classList.remove('is-wide');
  setNavCurrent('map');
});
panel.addEventListener('close', () => {
  clearPanelEffects();
  panel.classList.remove('is-wide');
  setNavCurrent('map');
});
panel.addEventListener('click', event => {
  if (event.target === panel) closePanel();
});

function entry(key, history = false) {
  const visit = passport.visits[key];
  const detail = islands[key];
  const stamp = history ? new Date(visit.at).toLocaleString('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  }) : '';
  const stateClass = visit?.done ? ' class="is-done"' : '';
  return `<button class="row ${key}" data-island="${key}"><i class="sprite"></i>
    <span><b>${detail.name}</b><small>${detail.task}</small></span>
    <span class="end"><b${stateClass}>${visit?.done ? '已完成' : visit ? '继续' : '登岛'}</b>${stamp ? '<small>' + stamp + '</small>' : ''}</span>${icon('next')}</button>`;
}
function page(title, body, navKey = 'map') {
  show(`<section class="collection"><h2 id="panel-title" tabindex="-1">${title}</h2>${body}</section>`, navKey, false);
}
function travelLog() {
  const visited = keys.filter(key => passport.visits[key]).sort((a, b) => passport.visits[b].at - passport.visits[a].at);
  const rows = visited.map(key => entry(key, true)).join('');
  const empty = `<div class="empty"><i class="sprite"></i><p>还没登过岛，坐上飞艇去看看吧！</p>
    <button class="primary" data-action="random">随机登岛</button></div>`;
  page('学习足迹', rows ? rows + '<p class="footnote">' + (memoryOnly ? '浏览器未开放存储，本次记录将在页面关闭后消失。' : '仅保存在当前浏览器，按最近登岛时间排列。') + '</p>' : empty, 'history');
}
function badges() {
  const count = earned().length;
  const pct = Math.round((count / keys.length) * 100);
  const cards = keys.map(key => {
    const won = passport.visits[key]?.done;
    return `<button class="medal ${key} ${won ? 'earned' : ''}" data-island="${key}">
      <span class="medallion"><i class="sprite"></i>${won ? icon('star') : ''}</span>
      <b>${islands[key].badge}</b><small>${won ? '已获得' : islands[key].name}</small></button>`;
  }).join('');
  const banner = count === keys.length ? '<div class="all-clear">五座学科岛全部通关，你是真正的星启群岛探险家！</div>' : '';
  page('我的徽章', `<p class="caption">点亮 ${count} / 5　每座岛首次完成挑战可获得一颗星。</p>
    <div class="progress-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>${banner}<div class="medals">${cards}</div>`, 'badges');
}
function guide() {
  page('小蓝的探险指南', `<div class="intro"><img src="${guideImage}" alt="小蓝"><div>
    <h3>欢迎来到升级版学科群岛！</h3><p>物理工坊和化学小屋可以自由做实验、搭机关；语文书院支持 7,400+ 句古诗词飞花令与诗词接龙！</p>
    </div></div>
    <div class="tip">${icon('prints')}<p>想接着探索？在「学习足迹」里找到去过的岛。</p></div>
    <div class="tip">${icon('star')}<p>在每座岛完成探索目标或挑战，就能点亮专属徽章，收获一颗星星。</p></div>
    <button class="primary" data-action="random">小蓝帮我选</button>`);
}

const classicTasks = {
  english: createEnglishTask(guideImage),
  maths: mathsTask
};

const hostBridge = {
  guideImage,
  getName: () => passport.name,
  motionEnabled: () => passport.motion,
  notify,
  celebrate,
  nudge,
  isComplete: key => Boolean(passport.visits[key]?.done),
  markComplete(key) {
    const first = !passport.visits[key]?.done;
    passport.visits[key] = { at: Date.now(), done: true };
    refresh();
    if (first && passport.motion) {
      const score = $('.score');
      score.classList.remove('bump');
      void score.offsetWidth;
      score.classList.add('bump');
    }
    return first;
  },
  getLabData: key => passport.labs[key] || null,
  setLabData(key, value) {
    passport.labs[key] = value;
    refresh();
  }
};

function visit(key) {
  const item = islands[key];
  lastIsland = key;
  passport.visits[key] = { at: Date.now(), done: Boolean(passport.visits[key]?.done) };
  refresh();

  // Upgraded wide immersive lab workspace (Physics / Chemistry / Language)
  if (item.lab) {
    clearPanelEffects();
    setProfile(false);
    setNavCurrent('map');
    panel.classList.add('is-wide');
    contents.innerHTML = '';
    if (!panel.open) panel.showModal();
    panel.scrollTop = 0;
    const cleanup = item.lab(contents, hostBridge);
    if (typeof cleanup === 'function') panelCleanup = cleanup;
    $('#panel-title')?.focus({ preventScroll: true });
    return;
  }

  // Classic single-challenge quests (English / Maths)
  const task = classicTasks[key];
  show(`<section class="quest ${key}">
    <header class="quest-head"><i class="sprite"></i><div>
      <span>${item.name}</span><h2 id="panel-title" tabindex="-1">${item.task}</h2>
    </div></header>
    <div class="scene">${task.scene}</div>
    <div class="work">
      <div class="puzzle"><p class="prompt">${task.prompt}</p>
        <div class="controls">${task.controls}</div>
      </div>
      <div class="feedback" role="status"></div>
      <div class="finish" hidden>
        <button class="secondary" data-island="${key}">再试一次</button>
        <button class="primary" data-action="back">返回地图</button>
      </div>
    </div>
  </section>`, 'map', false);
  let finished = false;
  const hint = message => { if (!finished) $('.feedback').textContent = message; };
  const complete = message => {
    if (finished || !panel.open) return;
    finished = true;
    const first = hostBridge.markComplete(key);
    sfx.win();
    celebrate();
    $('.quest').classList.add('passed');
    $('.puzzle').hidden = true;
    $('.feedback').innerHTML = '<strong>' + icon('star') +
      (first ? '获得「' + item.badge + '」徽章' : '挑战成功') + '</strong><p></p>';
    $('.feedback p').textContent = message;
    $('.finish').hidden = false;
    $('.finish .primary').focus({ preventScroll: true });
  };
  const cleanup = task.init({ $, panel, hint, complete, nudge });
  if (typeof cleanup === 'function') panelCleanup = cleanup;
}

const actions = {
  guide, history: travelLog, badges,
  directory: () => page('学科列表', keys.map(k => entry(k)).join('')),
  back: closePanel,
  map: closePanel,
  profile: () => setProfile(profile.hidden),
  random() {
    const fresh = keys.filter(key => !passport.visits[key]?.done);
    const pool = fresh.length ? fresh : keys;
    const next = pool.filter(key => key !== lastIsland || pool.length === 1);
    visit(next[Math.floor(Math.random() * next.length)]);
  },
  async full() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { notify('当前窗口不支持全屏'); }
  }
};
const fullButton = $('[data-action="full"]');
if (!document.fullscreenEnabled) fullButton.hidden = true;
document.addEventListener('fullscreenchange', () => {
  fullButton.title = document.fullscreenElement ? '退出全屏' : '全屏';
  fullButton.setAttribute('aria-label', fullButton.title);
  fullButton.innerHTML = icon(document.fullscreenElement ? 'shrink' : 'full');
});
document.addEventListener('click', event => {
  const trigger = event.target.closest('button, a[data-action]');
  if (!event.target.closest('.account')) setProfile(false);
  if (trigger?.dataset.island) {
    sfx.click();
    visit(trigger.dataset.island);
  } else if (trigger?.dataset.action) {
    if (trigger.tagName === 'A') event.preventDefault();
    sfx.click();
    actions[trigger.dataset.action]();
  }
});

refresh(false);
