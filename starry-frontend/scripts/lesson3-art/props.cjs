/**
 * 课件里的大道具：电视机框、剧场框（中间镂空 16:9）、起点旗、终点旗
 * 用法：node scripts/lesson3-art/props.cjs [放在哪，默认 public/courseware/lesson3/icons]   （需要 playwright-core）
 */
const { inChrome, saveAll } = require('./chrome.cjs'), path = require('path');
const to = process.argv[2] || path.join(__dirname, '../../public/courseware/lesson3/icons');

inChrome(async (page) => saveAll(to, await page.evaluate(async () => {
  const { sheet, oval, pill, poly, curve, star, line, dot, dark, light } = StarryPuppets.t, out = {};
  const make = (name, w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, (path, fill, o) => sheet(g, path, fill, Object.assign({ k: 1.8, lift: 5 }, o))); out[name] = c.toDataURL('image/webp', 0.9); };
  const R = (x, y, w, h, r) => (c) => c.roundRect(x, y, w, h, r), HX = 100, HY = 110, HW = 1000, HH = 562.5; // 中间的画面：两个框完全一样大
  const cut = (g, r) => { g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.beginPath(); g.roundRect(HX, HY, HW, HH, r); g.fill(); g.restore(); };
  make('frame-tv', 1200, 820, (g, S) => {
    for (const q of [-1, 1]) { line(g, [[600 + q * 14, 78], [600 + q * 120, 14]], '#4b4458', 11); dot(g, 600 + q * 122, 14, 13, 13, '#ffd257'); }
    for (const q of [-1, 1]) S(pill(600 + q * 390, 772, 600 + q * 420, 802, 13), '#4b4458', { lift: 3 });
    S(R(34, 56, 1132, 714, 62), '#75638a'); S(R(66, 78, 1068, 626, 40), '#2f2b45', { lift: 0, rim: 0.35 }); cut(g, 26);
    g.save(); g.lineWidth = 5; g.strokeStyle = 'rgba(20,16,36,.55)'; g.beginPath(); g.roundRect(HX, HY, HW, HH, 26); g.stroke(); g.restore();
    for (let i = 0; i < 9; i++) { g.fillStyle = 'rgba(38,28,58,.34)'; g.beginPath(); g.roundRect(110 + i * 22, 722, 10, 28, 5); g.fill(); }
    for (const [x, c] of [[1076, '#ff7f73'], [1024, '#ffd257'], [972, '#5fc2a4']]) S(oval(x, 736, 17, 17), c, { lift: 3 });
  });
  make('frame-theater', 1200, 820, (g, S) => {
    S(R(20, 662, 1160, 120, 16), '#b9774a'); S(R(6, 742, 1188, 56, 14), '#8f5636'); for (let i = 0; i < 7; i++) { g.fillStyle = 'rgba(60,30,18,.16)'; g.fillRect(150 + i * 150, 690, 4, 50); }
    g.save(); g.fillStyle = '#5a2430'; g.beginPath(); g.roundRect(60, 60, 1080, 640, 20); g.fill(); g.restore(); cut(g, 8);
    for (const q of [-1, 1]) for (let i = 2; i >= 0; i--) { const x = (v) => 600 + q * v; S(curve([[x(592 - i * 30), 60], [x(520 - i * 26), 60], [x(498 - i * 9), 300], [x(530 - i * 12), 520], [x(498 - i * 4), 742], [x(592 - i * 26), 742]]), ['#e4665c', '#cf4c4c', '#b93f47'][i], { lift: 7 }); }
    for (const q of [-1, 1]) { S(oval(600 + q * 548, 506, 50, 15, q * 0.12), '#ffd257', { lift: 4 }); }
    for (let i = 0; i < 12; i++) S(curve([[40 + i * 94, 60], [40 + i * 94 + 92, 60], [40 + i * 94 + 46, 152]]), i % 2 ? '#d9544f' : '#c9464b', { lift: 5 });
    S(R(14, 22, 1172, 66, 18), '#a93442'); for (let i = 0; i < 13; i++) dot(g, 72 + i * 88, 55, 8, 8, '#ffe0a0', 0.95); S(star(600, 52, 46), '#ffd257', { lift: 5 });
  });
  make('flag-start', 160, 240, (g, S) => { S(oval(42, 222, 34, 11), '#8a6a50', { lift: 3 }); S(R(36, 14, 12, 208, 6), '#c9a06a', { lift: 3 }); S(poly([[46, 24], [148, 62], [46, 104]], 9), '#3fc5a5', { lift: 5 }); dot(g, 42, 14, 10, 10, '#ffd257'); });
  make('flag-end', 160, 240, (g, S) => { S(oval(42, 222, 34, 11), '#8a6a50', { lift: 3 }); S(R(36, 14, 12, 208, 6), '#c9a06a', { lift: 3 }); S(R(46, 24, 100, 76, 7), '#ff7f73', { lift: 5 }); S(star(96, 62, 25), '#ffe7a6', { lift: 2 }); dot(g, 42, 14, 10, 10, '#ffd257'); });
  return out;
})));
