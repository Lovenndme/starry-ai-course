/* 造梦片场 · 纸偶剧场
 * 学生的绘本还没有插画时，按书里写的长相和穿着，用彩纸剪出角色，再搭一层一层的纸景。
 * 产出和样书拆好的场景格式一样，直接交给放映引擎；同一本书每次剪出来都一样。
 */
(function (root) {
  'use strict';

  function StarryPuppetsEngine(root) {
    const { PI, sin, cos, min, max, floor, round } = Math, TAU = PI * 2;
    const hash = (n) => { const x = sin(n * 127.1 + 311.7) * 43758.5453; return x - floor(x); };
    const seedOf = (s) => Array.from(String(s)).reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);

    /* ───────────── 1. 读懂文字：是谁、什么颜色、穿什么 ───────────── */
    const HUES = [['彩虹', '#f58fb0'], ['金', '#f2c04a'], ['银', '#c9d2de'], ['橘', '#f0963f'], ['橙', '#f0963f'], ['红', '#e0574f'], ['黄', '#f6c94c'], ['翠', '#5cbf8a'], ['绿', '#7cbf6b'], ['青', '#5bb7b0'], ['天蓝', '#7cc4ee'], ['蓝', '#5b9be0'], ['紫', '#a58be0'], ['粉', '#f4a6b7'], ['棕', '#a8754f'], ['褐', '#9a6b4a'], ['咖啡', '#8f6345'], ['黑', '#4a4f5e'], ['白', '#fbf6ec'], ['灰', '#aab0bd']];
    const KINDS = [ // 顺序有讲究：先认更具体的
      ['panda', /熊猫/], ['bear', /熊/], ['rabbit', /兔/], ['fox', /狐/], ['cat', /猫(?!头鹰)|喵/], ['tiger', /虎/], ['lion', /狮/], ['dog', /狗|犬|汪/], ['wolf', /狼/], ['squirrel', /松鼠/], ['mouse', /老鼠|小鼠|仓鼠|鼠/], ['pig', /猪/], ['elephant', /象/], ['monkey', /猴|猩猩/], ['deer', /鹿/], ['sheep', /羊/], ['cow', /(^|[^蜗])牛/], ['horse', /马(?!路|上|戏|车)/], ['frog', /青蛙|蛙/], ['turtle', /龟/], ['hedgehog', /刺猬/],
      ['dino', /恐龙|霸王龙|鳄鱼|蜥蜴/], ['dragon', /龙/], ['penguin', /企鹅/], ['owl', /猫头鹰/], ['duck', /鸭|鹅/], ['bird', /鸟|鸡|雀|燕|鹦鹉|乌鸦|鸽/], ['whale', /鲸|海豚/], ['octopus', /章鱼|水母/], ['fish', /鱼/], ['butterfly', /蝴蝶|蛾/], ['bee', /蜜蜂|瓢虫|萤火虫/], ['snail', /蜗牛/],
      ['robot', /机器人|机械/], ['rocket', /火箭|飞船/], ['plane', /飞机/], ['train', /火车|列车|地铁/], ['boat', /船|舰/], ['car', /车/], ['snowman', /雪人/], ['star', /星星|星(?=$|宝|娃|儿)/], ['moon', /月亮|月牙|月/], ['sun', /太阳/], ['cloud', /云/], ['drop', /雨滴|水滴|水珠/], ['flower', /花/], ['tree', /树|苗|种子/], ['ghost', /幽灵|鬼/],
      ['monster', /怪兽|怪物|妖怪|外星|精灵/], ['robot', /电脑|手机|电视/],
      ['girl', /女孩|姐姐|妹妹|妈妈|奶奶|外婆|阿姨|公主|女王|仙女|婆婆|姑娘|女/], ['boy', /男孩|哥哥|弟弟|爸爸|爷爷|外公|叔叔|王子|国王|医生|老师|警察|厨师|船长|宇航员|巫师|魔法师|伯伯|男|小朋友|同学|孩子|人/],
    ];
    const BASE = { panda: '#fbf6ec', bear: '#a9744f', rabbit: '#fbf4ea', fox: '#ee7f3e', cat: '#f0a24b', tiger: '#f39a3d', lion: '#f2b84b', dog: '#dba46a', wolf: '#8f99ab', squirrel: '#c9713c', mouse: '#b9b7c6', pig: '#f7b0b6', elephant: '#9fb4ce', monkey: '#a9714b', deer: '#cb8d58', sheep: '#fff6e8', cow: '#fbf6ec', horse: '#b57b50', frog: '#7cc36a', turtle: '#8cc27a', hedgehog: '#c39a6e', dino: '#7fc86e', dragon: '#e2705a', penguin: '#4c5870', owl: '#a77d58', duck: '#ffd35c', bird: '#5fb3e6', whale: '#5f9bd6', fish: '#f2905a', octopus: '#ec8da0', butterfly: '#f4a6c0', bee: '#f6c94c', snail: '#e2b182', robot: '#a9c3d9', rocket: '#eef2f7', plane: '#7cc4ee', train: '#5cbf8a', boat: '#e0574f', car: '#f0963f', snowman: '#fdfbf5', star: '#ffd257', moon: '#ffe08a', sun: '#ffb93f', cloud: '#fdfdfb', drop: '#74bdec', flower: '#f58fa6', tree: '#6fb56b', ghost: '#f6f3ff', monster: '#a58be0', girl: '#f9d7bb', boy: '#f6cfae' };
    const hueIn = (s) => { let at = 1e9, c = null; for (const [w, v] of HUES) { const i = s.indexOf(w); if (i >= 0 && (i < at || (i === at && w.length > 1))) { at = i; c = v; } } return c; };
    const ITEMS = [['scarf', /围巾|丝巾/], ['crown', /皇冠|王冠/], ['chef', /厨师帽/], ['wizard', /巫师帽|魔法帽|尖帽/], ['helmet', /头盔|安全帽/], ['straw', /草帽/], ['hat', /帽/], ['glasses', /眼镜/], ['cape', /披风|斗篷/], ['bow', /蝴蝶结|领结/], ['bag', /背包|书包|布包|挎包|包/], ['dress', /裙/], ['overall', /背带裤|工装/], ['coat', /外套|大衣|风衣|雨衣|白大褂|制服|西装/], ['shirt', /背心|马甲|T恤|衬衫|毛衣|上衣|卫衣|衣/], ['boots', /靴|鞋/], ['apron', /围裙/]];

    /* 一个角色 → { kind, hue, items:[{id,hue,mark}] } */
    function look(ch) {
      const name = String(ch.name || ''), looks = String(ch.appearance || ''), wear = String(ch.outfit || ''), whole = looks + '，' + (ch.role || '');
      const hit = KINDS.find(([, re]) => re.test(name)) || KINDS.find(([, re]) => re.test(looks.split(/[，。；]/)[0] || '')) || KINDS.find(([, re]) => re.test(whole));
      const kind = hit ? hit[0] : ['boy', 'girl'][seedOf(name) % 2], human = kind === 'boy' || kind === 'girl';
      const parts = looks.split(/[，。；、]/).filter((s) => !/眼|耳|鼻|尾|嘴|角|翅|脸|舌|牙|爪|斑|条纹|发/.test(s));
      const hue = human ? BASE[kind] : parts.map(hueIn).find(Boolean) || hueIn(name) || BASE[kind];
      const items = [], text = wear + '，' + looks.split(/[，。；]/).filter((s) => /戴|穿|背着|系着|披/.test(s)).join('，');
      for (const s of text.split(/[，。；、]|和|，/)) {
        if (/没有|不穿|无/.test(s)) continue;
        for (const [id, re] of ITEMS) { const m = s.match(re); if (!m || items.some((o) => o.id === id) || (id === 'hat' && items.some((o) => /chef|wizard|helmet|straw|crown/.test(o.id))) || (id === 'bag' && /面包|包子|包着/.test(s))) continue; const before = s.slice(0, m.index); items.push({ id, hue: hueIn(before) || null, second: /白/.test(before) && hueIn(before) !== '#fbf6ec' ? '#fff8ec' : null, mark: /格/.test(s) ? 'plaid' : /条纹/.test(s) ? 'stripe' : /点/.test(s) ? 'dot' : /花|菊/.test(s) ? 'daisy' : /星/.test(s) ? 'star' : '' }); break; }
      }
      const role = name + (human ? ch.role || '' : ''), dress = (id, hue, mark) => items.some((o) => o.id === id) || items.push({ id, hue, second: null, mark: mark || '' }); // 身份自带的打扮
      if (/公主|女王|王后/.test(role)) { dress('crown'); dress('dress', '#f4a0bd'); } if (/国王|王子/.test(role)) { dress('crown'); dress('cape', '#d9544f'); } if (/巫师|魔法师|巫婆/.test(role)) { dress('wizard'); dress('cape', '#6c5bb8'); }
      if (/医生|护士|博士|科学家/.test(role)) dress('coat', '#fdfaf2'); if (/厨师|面包师/.test(role)) { dress('chef'); dress('apron', '#fff3dc'); } if (/宇航员|消防/.test(role)) dress('helmet', /消防/.test(role) ? '#e0574f' : '#f4f6fa'); if (/警察|船长|司机|邮递员/.test(role)) dress('hat', '#4f6fae');
      const hair = (looks.match(/[^，。；]*发[^，。；]*/) || [''])[0];
      return { kind, hue, items, hair: hueIn(hair) || (/爷爷|奶奶|外公|外婆|老/.test(name + looks) ? '#e9e6e0' : null), long: /长发|辫|马尾/.test(hair), old: /爷爷|奶奶|外公|外婆|老人|白胡子/.test(name + looks), seed: seedOf(name + kind) };
    }

    /* ───────────── 2. 剪纸 ───────────── */
    const canvas = (w, h) => { const c = root.document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); return c; };
    const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), mix = (a, b, u) => { const p = rgb(a), q = rgb(b); return '#' + p.map((v, i) => round(v + (q[i] - v) * u).toString(16).padStart(2, '0')).join(''); };
    const dark = (c, u = 0.25) => mix(c, '#2b2340', u), light = (c, u = 0.3) => mix(c, '#fffaf0', u), bright = (c) => { const [r, g, b] = rgb(c); return (r * 0.3 + g * 0.59 + b * 0.11) / 255; };
    let grain;
    function fibers() { // 纸的纹理：细小的颗粒和纤维
      if (grain) return grain; const c = canvas(256, 256), g = c.getContext('2d'), d = g.createImageData(256, 256);
      for (let i = 0; i < 65536; i++) { const v = 226 + hash(i * 1.7) * 29; d.data[i * 4] = v; d.data[i * 4 + 1] = v; d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255; } g.putImageData(d, 0, 0);
      for (let i = 0; i < 260; i++) { const x = hash(i) * 256, y = hash(i + 0.5) * 256, a = hash(i + 0.9) * TAU, l = 5 + hash(i + 0.2) * 14; g.strokeStyle = hash(i + 0.7) > 0.5 ? 'rgba(255,255,255,.35)' : 'rgba(110,95,90,.13)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + cos(a) * l * 0.5 + 2, y + sin(a) * l * 0.5, x + cos(a) * l, y + sin(a) * l); g.stroke(); }
      return (grain = c);
    }
    /* 贴一片纸：有厚度的影子、纸纹、迎光的边 */
    function sheet(g, path, fill, { lift = 5, tex = 0.5, rim = 0.5, k = 1 } = {}) {
      g.save(); if (lift) { g.shadowColor = 'rgba(38,28,58,.34)'; g.shadowBlur = lift * 1.7 * k; g.shadowOffsetY = lift * 0.75 * k; } g.fillStyle = fill; g.beginPath(); path(g); g.fill(); g.restore();
      g.save(); g.beginPath(); path(g); g.clip(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = tex; g.fillStyle = g.createPattern(fibers(), 'repeat'); const m = g.getTransform(); g.setTransform(1, 0, 0, 1, 0, 0); g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.setTransform(m);
      if (rim) { g.globalCompositeOperation = 'source-over'; g.globalAlpha = rim; g.strokeStyle = '#fffdf6'; g.lineWidth = 2.6; g.translate(0, 1.5); g.beginPath(); path(g); g.stroke(); g.globalAlpha = rim * 0.28; g.strokeStyle = '#2b2340'; g.translate(0, -3.4); g.beginPath(); path(g); g.stroke(); }
      g.restore();
    }
    const oval = (x, y, rx, ry, rot = 0) => (g) => g.ellipse(x, y, rx, ry, rot, 0, TAU);
    const pill = (x0, y0, x1, y1, w) => (g) => { const a = Math.atan2(y1 - y0, x1 - x0); g.arc(x0, y0, w, a + PI / 2, a - PI / 2); g.arc(x1, y1, w, a - PI / 2, a + PI / 2); g.closePath(); };
    const poly = (p, r = 6) => (g) => { const n = p.length; for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; if (!i) g.moveTo((a[0] + p[n - 1][0]) / 2, (a[1] + p[n - 1][1]) / 2); g.arcTo(a[0], a[1], b[0], b[1], r); } g.closePath(); };
    const curve = (p) => (g) => { const n = p.length; g.moveTo((p[0][0] + p[n - 1][0]) / 2, (p[0][1] + p[n - 1][1]) / 2); for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } g.closePath(); };
    const star = (x, y, r, q = 0.52, n = 5, a0 = -PI / 2) => { const p = []; for (let i = 0; i < n * 2; i++) { const a = a0 + (i * PI) / n, s = i % 2 ? r * q : r; p.push([x + cos(a) * s, y + sin(a) * s]); } return poly(p, r * 0.16); };
    const puffs = (list) => (g) => list.forEach(([x, y, r]) => { g.moveTo(x + r, y); g.arc(x, y, r, 0, TAU); });
    const line = (g, pts, color, w) => { g.save(); g.strokeStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(...pts[0]); if (pts.length === 3) g.quadraticCurveTo(...pts[1], ...pts[2]); else pts.slice(1).forEach((p) => g.lineTo(...p)); g.stroke(); g.restore(); };
    const dot = (g, x, y, rx, ry, color, a = 1) => { g.save(); g.globalAlpha = a; g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry || rx, 0, 0, TAU); g.fill(); g.restore(); };
    const brad = (g, x, y) => { dot(g, x + 0.6, y + 1.6, 4.8, 4.8, '#3a2a30', 0.35); dot(g, x, y, 4.4, 4.4, '#e0a93c'); dot(g, x - 1.2, y - 1.4, 1.6, 1.4, '#fff3c9', 0.9); }; // 小铜扣
    const INK = '#3b2f3f';

    /* 脸：eyes 0 睁着，1 笑着闭，2 睡着闭 */
    function face(g, L, { x = 0, y = 0, gap = 31, s = 1, eyes = 0, mouth = [0, 24], cheek = '#f58f86', nose, ink = INK }) {
      const E = [[x - gap, y], [x + gap, y]];
      for (const [ex, ey] of E) {
        if (!eyes) { dot(g, ex, ey, 7.6 * s, 10.4 * s, ink); dot(g, ex + 2.4 * s, ey - 3.8 * s, 2.9 * s, 3.2 * s, '#fffdf8'); dot(g, ex - 2 * s, ey + 4 * s, 1.5 * s, 1.5 * s, '#fffdf8', 0.7); }
        else line(g, eyes === 1 ? [[ex - 9 * s, ey + 4 * s], [ex, ey - 9 * s], [ex + 9 * s, ey + 4 * s]] : [[ex - 9 * s, ey], [ex, ey + 9 * s], [ex + 9 * s, ey]], ink, 4 * s);
      }
      if (cheek) for (const q of [-1, 1]) dot(g, x + q * (gap + 15 * s), y + 17 * s, 11 * s, 7.6 * s, cheek, 0.5);
      if (nose) nose();
      const [mx, my] = [x + mouth[0], y + mouth[1]], w = 12.5 * s; g.save(); g.fillStyle = '#8c3140'; g.beginPath(); g.moveTo(mx - w, my - 4 * s); g.quadraticCurveTo(mx, my + 1 * s, mx + w, my - 4 * s); g.quadraticCurveTo(mx + w * 0.8, my + 14 * s, mx, my + 14 * s); g.quadraticCurveTo(mx - w * 0.8, my + 14 * s, mx - w, my - 4 * s); g.fill(); g.clip(); dot(g, mx, my + 13 * s, 8.5 * s, 6.5 * s, '#f0828a'); g.restore();
      L.eyes = E.map(([ex, ey]) => [ex, ey, 8 * s, 11 * s]); L.mouth = [mx, my + 4 * s, 14 * s, 10 * s];
    }

    /* 站着的角色：先画后面的，再画前面的。原点在两脚中间，脸朝右 */
    function standing(g, k, C, L, eyes) {
      const S = (path, fill, o) => sheet(g, path, fill, Object.assign({ k }, o)), K = C.kind, hue = C.hue, human = K === 'boy' || K === 'girl', has = (id) => C.items.find((o) => o.id === id), belly = light(hue, bright(hue) > 0.86 ? 0 : 0.55), dk = dark(hue, 0.3), limb = K === 'panda' ? '#4a4f5e' : human ? hue : dark(hue, 0.07), J = (L.joints = []);
      const joint = (id, a, b, r, how = 'rigid') => J.push({ id, a, b, r, k: how });
      const hy = -214, hx = 7, cape = has('cape');
      if (cape) { S(curve([[-34, -150], [30, -152], [62, -60], [44, -26], [0, -34], [-52, -22], [-82, -44]]), cape.hue || '#d9544f'); joint('cape', [-20, -120], [-58, -34], 34, 'bend'); }
      /* 尾巴 */
      const TAILS = {
        cat: () => { g.save(); S(curve([[-34, -66], [-72, -70], [-104, -104], [-108, -150], [-92, -158], [-86, -116], [-62, -88], [-30, -86]]), dark(hue, 0.05)); g.restore(); joint('tail', [-42, -74], [-100, -146], 24, 'bend'); },
        fox: () => { S(curve([[-30, -60], [-84, -44], [-136, -88], [-142, -146], [-112, -128], [-70, -104], [-34, -84]]), hue); S(curve([[-118, -96], [-138, -110], [-146, -152], [-118, -134], [-108, -118]]), '#fff6ea', { lift: 1 }); joint('tail', [-40, -72], [-130, -128], 40, 'bend'); },
        squirrel: () => { S(curve([[-28, -46], [-92, -30], [-138, -96], [-132, -178], [-88, -206], [-60, -178], [-88, -158], [-84, -104], [-44, -84]]), dark(hue, 0.06)); joint('tail', [-46, -62], [-108, -176], 46, 'bend'); },
        dino: () => { S(curve([[-22, -92], [-66, -72], [-128, -34], [-156, -8], [-110, -4], [-54, -14], [-20, -30]]), hue); joint('tail', [-52, -46], [-140, -14], 34, 'bend'); },
        thin: () => { line(g, [[-36, -62], [-96, -34], [-116, -86]], dark(hue, 0.12), 8); joint('tail', [-40, -60], [-110, -76], 16, 'bend'); },
        puff: () => S(puffs([[-54, -66, 17], [-66, -72, 11], [-62, -56, 11]]), '#fffaf0'),
      };
      ({ cat: TAILS.cat, tiger: TAILS.cat, dog: TAILS.cat, monkey: TAILS.cat, wolf: TAILS.fox, fox: TAILS.fox, squirrel: TAILS.squirrel, dino: TAILS.dino, dragon: TAILS.dino, mouse: TAILS.thin, lion: TAILS.thin, cow: TAILS.thin, horse: TAILS.thin, elephant: TAILS.thin, rabbit: TAILS.puff, sheep: TAILS.puff, bear: () => S(oval(-52, -62, 14, 13), dark(hue, 0.08)), pig: () => { line(g, [[-48, -64], [-82, -84], [-66, -52]], dark(hue, 0.12), 6); } }[K] || (() => {}))();
      if (/dino|dragon/.test(K)) for (let i = 0; i < 6; i++) { const u = i / 5, x = -44 - 34 * sin(u * 2) + (i > 2 ? -10 * (i - 2) : 0), y = -262 + u * 214; S(poly([[x + 18, y - 12], [x - 14, y], [x + 16, y + 16]], 5), i % 2 ? '#ffc857' : '#ff9f68', { lift: 2 }); }
      if (K === 'dragon') { S(curve([[-34, -140], [-92, -196], [-128, -168], [-112, -138], [-120, -112], [-84, -118], [-40, -112]]), light(hue, 0.35)); joint('wingL', [-40, -126], [-110, -156], 34, 'bend'); }
      if (K === 'hedgehog') S(star(-22, -150, 104, 0.8, 15), dark(hue, 0.32));
      if (K === 'turtle') S(oval(-26, -100, 70, 66), '#6f9a55');
      const bag = has('bag'); if (bag) S((c) => c.roundRect(-82, -146, 48, 66, 14), bag.hue || '#6fa8dc');
      /* 腿和脚 */
      const boots = has('boots'), shoe = boots ? boots.hue || '#c4573f' : human ? '#6b5a78' : dark(limb, 0.14), trouser = human ? (has('dress') ? hue : K === 'girl' ? '#6a8fd8' : '#4f6fae') : limb;
      for (const q of [-1, 1]) { S(pill(q * 23, -62, q * 25, -16, 15.5), trouser, { lift: 3 }); S(curve([[q * 25 - 20, -20], [q * 25 + 14, -22], [q * 25 + 28, -8], [q * 25 + 22, 2], [q * 25 - 18, 2]]), shoe, { lift: 3 }); joint(q < 0 ? 'legL' : 'legR', [q * 23, -58], [q * 26, -4], 21); }
      /* 身子 */
      const dress = has('dress'), top = has('coat') || has('shirt') || has('overall'), coat = dress || top, cloth = coat ? coat.hue || ['#f0a14a', '#5fb49c', '#6a9fe0', '#e77f86'][C.seed % 4] : human ? ['#f0a14a', '#5fb49c', '#6a9fe0', '#e77f86', '#b08be0'][C.seed % 5] : null;
      const torso = curve([[-36, -152], [36, -152], [56, -96], [52, -48], [0, -36], [-52, -48], [-56, -96]]);
      S(torso, cloth && human ? cloth : hue);
      if (!human) { if (!coat) S(oval(8, -88, 34, 40), K === 'panda' ? '#fffdf6' : belly, { lift: 0, rim: 0.3 }); }
      const pattern = (item, fill, clip) => { g.save(); g.beginPath(); clip(g); g.clip(); const c2 = item.second || light(fill, 0.55); if (item.mark === 'stripe') for (let i = -5; i < 7; i++) { g.globalAlpha = 0.75; g.fillStyle = c2; g.fillRect(-90, -150 + i * 22, 190, 9); } if (item.mark === 'plaid') { g.globalAlpha = 0.55; g.fillStyle = c2; for (let i = -9; i < 12; i++) { g.fillRect(-100, -170 + i * 16, 220, 7); g.fillRect(-100 + i * 16, -190, 7, 200); } } if (item.mark === 'dot') for (let i = 0; i < 40; i++) dot(g, -64 + (i % 8) * 19 + (floor(i / 8) % 2) * 9, -146 + floor(i / 8) * 24, 4, 4, c2, 0.85); if (item.mark === 'daisy' || item.mark === 'star') { const sh = item.mark === 'star' ? star(14, -96, 13) : puffs([0, 1, 2, 3, 4].map((i) => [14 + cos(i * 1.2566) * 8, -96 + sin(i * 1.2566) * 8, 6.5])); g.fillStyle = item.mark === 'star' ? '#ffd257' : '#fffdf6'; g.beginPath(); sh(g); g.fill(); if (item.mark === 'daisy') dot(g, 14, -96, 5, 5, '#f6b93c'); } g.restore(); };
      if (cloth && !human) { const vest = curve([[-37, -153], [37, -153], [58, -92], [50, -62], [0, -54], [-50, -62], [-58, -92]]); S(vest, cloth, { lift: 2 }); pattern(coat, cloth, vest); line(g, [[6, -148], [8, -100], [6, -58]], dark(cloth, 0.22), 2.4); }
      if (human && coat) pattern(coat, cloth, torso);
      if (dress) { const skirt = curve([[-36, -112], [36, -112], [76, -38], [40, -26], [0, -32], [-40, -26], [-76, -38]]); S(skirt, cloth, { lift: 3 }); pattern(dress, cloth, skirt); }
      if (has('overall') || has('apron')) { const o = has('apron') || has('overall'), f = has('apron') ? o.hue || '#fff3dc' : dark(cloth, 0.2); S((c) => c.roundRect(-26, -118, 62, 72, 12), f, { lift: 2 }); dot(g, -16, -108, 3.4, 3.4, '#ffd257'); dot(g, 26, -108, 3.4, 3.4, '#ffd257'); }
      if (bag) line(g, [[-44, -136], [-10, -118], [34, -72]], dark(bag.hue || '#6fa8dc', 0.2), 6.5);
      /* 胳膊 */
      const sleeve = human && cloth ? dark(cloth, 0.06) : limb;
      for (const q of [-1, 1]) { const a = [q * 45, -136], b = [q * 84, -84]; S(pill(...a, a[0] + (b[0] - a[0]) * (human ? 0.8 : 1), a[1] + (b[1] - a[1]) * (human ? 0.8 : 1), 13), sleeve, { lift: 3 }); if (human) S(oval(b[0], b[1], 12, 12), hue, { lift: 1.5 }); brad(g, ...a); joint(q < 0 ? 'armL' : 'armR', a, b, 20); }
      /* 头 */
      const hw = human ? 74 : 84, hh = human ? 70 : 72, ears = [], ear = (path, f, o) => S(path, f, o), top2 = hy - hh, inner = /rabbit|pig|mouse|cat|bear/.test(K) ? '#f7b6b6' : belly;
      const EARS = {
        round: (r = 24, c = hue) => [-1, 1].forEach((q) => { ear(oval(hx + q * 58, hy - 54, r, r), c); ear(oval(hx + q * 58, hy - 52, r * 0.56, r * 0.56), K === 'panda' ? '#6a7080' : inner, { lift: 0, rim: 0 }); }),
        tri: (h = 52, c = hue) => [-1, 1].forEach((q) => { ear(poly([[hx + q * 24, hy - 58], [hx + q * 66, hy - 62 - h], [hx + q * 82, hy - 28]], 8), c); ear(poly([[hx + q * 38, hy - 58], [hx + q * 63, hy - 44 - h], [hx + q * 72, hy - 38]], 6), inner, { lift: 0, rim: 0 }); }),
        long: () => [-1, 1].forEach((q) => { ear(curve([[hx + q * 14, hy - 52], [hx + q * 8, hy - 120], [hx + q * 32, hy - 164], [hx + q * 54, hy - 124], [hx + q * 50, hy - 50]]), hue); ear(curve([[hx + q * 24, hy - 66], [hx + q * 20, hy - 116], [hx + q * 32, hy - 146], [hx + q * 43, hy - 118], [hx + q * 40, hy - 66]]), '#f7bcc0', { lift: 0, rim: 0 }); joint(q < 0 ? 'earL' : 'earR', [hx + q * 32, hy - 62], [hx + q * 32, hy - 152], 24, 'bend'); }),
        flop: () => [-1, 1].forEach((q) => { ears.push(() => { S(curve([[hx + q * 58, hy - 58], [hx + q * 88, hy - 46], [hx + q * 104, hy + 14], [hx + q * 82, hy + 34], [hx + q * 66, hy + 2]]), dark(hue, 0.2), { lift: 3 }); }); }),
        side: (c = hue) => [-1, 1].forEach((q) => { ear(oval(hx + q * 92, hy - 12, 25, 21), c); ear(oval(hx + q * 92, hy - 10, 14, 12), belly, { lift: 0, rim: 0 }); }),
        big: () => [-1, 1].forEach((q) => { ear(curve([[hx + q * 50, hy - 50], [hx + q * 104, hy - 74], [hx + q * 146, hy - 18], [hx + q * 116, hy + 50], [hx + q * 62, hy + 28]]), dark(hue, 0.05)); ear(curve([[hx + q * 62, hy - 36], [hx + q * 102, hy - 54], [hx + q * 128, hy - 14], [hx + q * 106, hy + 30], [hx + q * 66, hy + 14]]), '#eec1c8', { lift: 0, rim: 0 }); joint(q < 0 ? 'earL' : 'earR', [hx + q * 66, hy - 8], [hx + q * 132, hy - 8], 46, 'bend'); }),
      };
      const E = { bear: () => EARS.round(), panda: () => EARS.round(24, '#4a4f5e'), tiger: () => EARS.round(), rabbit: EARS.long, cat: () => EARS.tri(), wolf: () => EARS.tri(58), fox: () => EARS.tri(64), squirrel: () => EARS.tri(44), pig: () => EARS.tri(26), dog: EARS.flop, mouse: () => EARS.round(36), monkey: () => EARS.side(), cow: () => EARS.side(), sheep: () => EARS.side('#f3d6be'), horse: () => EARS.tri(40), deer: () => EARS.side(), elephant: EARS.big, lion: () => { S(star(hx, hy + 2, 122, 0.84, 14), '#d9822b'); EARS.round(22); }, hedgehog: () => { S(star(hx - 8, hy - 2, 132, 0.8, 19), dark(hue, 0.42)); S(star(hx - 5, hy, 112, 0.82, 17), dark(hue, 0.26), { lift: 2 }); } }[K];
      if (K === 'deer') for (const q of [-1, 1]) { line(g, [[hx + q * 30, hy - 60], [hx + q * 44, hy - 126]], '#8a5a38', 9); line(g, [[hx + q * 38, hy - 92], [hx + q * 66, hy - 112]], '#8a5a38', 7); }
      if (K === 'cow' || K === 'dragon') for (const q of [-1, 1]) S(curve([[hx + q * 34, hy - 58], [hx + q * 40, hy - 98], [hx + q * 58, hy - 108], [hx + q * 60, hy - 52]]), '#ffe2a6', { lift: 2 });
      if (E) E();
      const hairHue = C.hair || ['#5a4038', '#3e3542', '#7a4e36', '#a8683c'][C.seed % 4];
      if (human && (K === 'girl' || C.long)) { S(curve([[hx - 78, hy - 66], [hx + 72, hy - 70], [hx + 92, hy + 10], [hx + 84, hy + 74], [hx + 50, hy + 62], [hx - 60, hy + 66], [hx - 96, hy + 70], [hx - 98, hy]]), hairHue); }
      S(curve([[hx - hw * 0.72, hy - hh], [hx + hw * 0.72, hy - hh], [hx + hw * 1.08, hy - hh * 0.2], [hx + hw * 0.98, hy + hh * 0.72], [hx, hy + hh * 1.14], [hx - hw * 0.98, hy + hh * 0.72], [hx - hw * 1.08, hy - hh * 0.2]]), hue);
      joint('head', [0, -150], [hx, hy - 20], 74);
      if (K === 'sheep') { S(puffs([[hx, hy - 66, 34], [hx - 44, hy - 58, 28], [hx + 44, hy - 58, 28], [hx - 74, hy - 28, 24], [hx + 74, hy - 28, 24]]), '#fffaf0'); S(oval(hx, hy + 16, 56, 50), '#f7dcc6', { lift: 1 }); }
      if (K === 'fox' || K === 'wolf' || K === 'squirrel') for (const q of [-1, 1]) S(curve([[hx + q * 84, hy - 6], [hx + q * 40, hy + 8], [hx + q * 6, hy + 66], [hx + q * 44, hy + 62], [hx + q * 78, hy + 40]]), '#fff8ee', { lift: 0, rim: 0.2 });
      if (K === 'hedgehog') { S(oval(hx + 8, hy + 14, 74, 56), light(hue, 0.7), { lift: 0, rim: 0.2 }); for (const q of [-1, 1]) S(oval(hx + 6 + q * 62, hy - 38, 17, 17), light(hue, 0.3), { lift: 2 }); }
      if (K === 'monkey') S(puffs([[hx - 26, hy - 6, 34], [hx + 26, hy - 6, 34], [hx, hy + 28, 42]]), '#f4d5ad', { lift: 0, rim: 0.2 });
      if (K === 'tiger' || K === 'cat') { const c = dark(hue, 0.34); [-16, 0, 16].forEach((x, i) => line(g, [[hx + x, hy - 68], [hx + x * 0.9, hy - 46 - (i === 1 ? -8 : 0)]], c, 6)); if (K === 'tiger') for (const q of [-1, 1]) [0, 15].forEach((y) => line(g, [[hx + q * 84, hy - 2 + y], [hx + q * 62, hy + 2 + y]], c, 6)); }
      if (K === 'cow') { S(curve([[hx - 80, hy - 40], [hx - 28, hy - 66], [hx - 18, hy - 20], [hx - 54, hy + 14], [hx - 84, hy + 4]]), '#5a5362', { lift: 0, rim: 0 }); }
      if (K === 'panda') for (const q of [-1, 1]) S(oval(hx + 8 + q * 34, hy + 2, 19, 23, q * 0.3), '#4a4f5e', { lift: 0, rim: 0 });
      if (K === 'horse') S(curve([[hx - 20, hy - 82], [hx + 16, hy - 86], [hx + 8, hy - 48], [hx - 30, hy - 40]]), '#6a4632', { lift: 2 });
      const muzzle = { bear: [40, 29], panda: [32, 23], dog: [42, 31], lion: [38, 28], tiger: [38, 27], wolf: [30, 24], deer: [32, 26], cow: [48, 30], horse: [42, 30], mouse: [26, 20], dino: [50, 28], dragon: [50, 28] }[K];
      if (muzzle) S(oval(hx + 12, hy + 26, ...muzzle), K === 'cow' ? '#f5c3bd' : K === 'dog' || K === 'bear' || K === 'deer' ? light(hue, 0.62) : K === 'dino' || K === 'dragon' ? light(hue, 0.28) : '#fff6e8', { lift: 0, rim: 0.25 });
      if (K === 'elephant') { S(curve([[hx + 2, hy + 4], [hx + 36, hy + 6], [hx + 44, hy + 56], [hx + 66, hy + 74], [hx + 52, hy + 94], [hx + 16, hy + 74]]), dark(hue, 0.05), { lift: 3 }); joint('trunk', [hx + 22, hy + 14], [hx + 50, hy + 84], 26, 'bend'); }
      if (K === 'pig') { S(oval(hx + 14, hy + 16, 25, 18), dark(hue, 0.1), { lift: 1 }); dot(g, hx + 6, hy + 16, 4, 6, dark(hue, 0.42)); dot(g, hx + 23, hy + 16, 4, 6, dark(hue, 0.42)); }
      const nosy = () => { const nx = hx + 13, ny = hy + 10; if (/bear|panda|dog|lion|tiger|wolf|fox|hedgehog|deer|squirrel|cat|mouse|rabbit/.test(K)) { const small = /cat|rabbit|mouse|squirrel/.test(K); g.save(); g.fillStyle = /rabbit|cat|mouse/.test(K) ? '#e8838a' : '#3b2f3f'; g.beginPath(); g.ellipse(nx, ny, small ? 7 : 12, small ? 5 : 8, 0, 0, TAU); g.fill(); g.restore(); if (!small) dot(g, nx - 3, ny - 3, 3.4, 2, '#fff', 0.6); } if (/cow|horse|dino|dragon/.test(K)) for (const q of [-1, 1]) dot(g, nx + q * 13, ny + 4, 3.4, 4.4, dark(hue, 0.5)); if (/cat|mouse|tiger/.test(K)) for (const q of [-1, 1]) [0, 9].forEach((y) => line(g, [[nx + q * 34, ny + 10 + y], [nx + q * 66, ny + 5 + y * 1.6]], 'rgba(59,47,63,.45)', 2)); if (human) { dot(g, nx, ny + 1, 4.6, 3.6, dark(hue, 0.18), 0.8); for (const q of [-1, 1]) line(g, [[hx + 9 + q * 40, hy - 24], [hx + 9 + q * 30, hy - 30], [hx + 9 + q * 20, hy - 25]], 'rgba(70,50,50,.6)', 3.6); } };
      const eyeDrop = K === 'pig' || K === 'elephant' ? -14 : -6;
      face(g, L, { x: hx + 9, y: hy + eyeDrop, gap: K === 'elephant' ? 34 : 31, eyes, mouth: K === 'elephant' ? [-22, 50] : [4, K === 'pig' ? 52 : 38], nose: nosy, cheek: /panda|cow/.test(K) ? null : bright(hue) < 0.35 ? '#e8838a' : '#f58f86', ink: K === 'panda' && !eyes ? '#2c2a36' : K === 'panda' ? '#fff' : INK });
      if (K === 'panda' && !eyes) for (const e of L.eyes) { dot(g, e[0], e[1], 9.5, 11.5, '#fffdf8'); dot(g, e[0] + 1, e[1], 6, 8, '#2c2a36'); dot(g, e[0] + 3, e[1] - 3, 2.2, 2.4, '#fff'); }
      ears.forEach((f) => f());
      if (human) { // 头发和胡子
        if (K === 'girl') { S(curve([[hx - 84, hy - 8], [hx - 80, hy - 66], [hx - 10, hy - 96], [hx + 70, hy - 72], [hx + 86, hy - 10], [hx + 58, hy - 34], [hx + 18, hy - 46], [hx - 30, hy - 30]]), hairHue, { lift: 2 }); } else S(curve([[hx - 82, hy - 4], [hx - 84, hy - 62], [hx - 24, hy - 100], [hx + 62, hy - 86], [hx + 86, hy - 26], [hx + 60, hy - 38], [hx + 40, hy - 52], [hx + 6, hy - 38], [hx - 30, hy - 50], [hx - 60, hy - 30]]), hairHue, { lift: 2 });
        if (C.old && K === 'boy') S(curve([[hx - 42, hy + 30], [hx + 12, hy + 26], [hx + 60, hy + 30], [hx + 44, hy + 78], [hx + 8, hy + 98], [hx - 28, hy + 78]]), '#f3f0ea', { lift: 2 });
      }
      /* 帽子、眼镜、围巾 */
      const w = (id) => has(id) && (has(id).hue || { scarf: '#d9544f', hat: '#5b9be0', crown: '#f6c33d', wizard: '#6c5bb8', helmet: '#f0963f', straw: '#ecc36b', chef: '#fffaf0', bow: '#e8586a', glasses: '#4b5a78' }[id]);
      const hatY = hy - hh + 8;
      if (has('crown')) S(poly([[hx - 38, hatY + 8], [hx - 48, hatY - 44], [hx - 20, hatY - 18], [hx + 2, hatY - 56], [hx + 24, hatY - 18], [hx + 52, hatY - 44], [hx + 42, hatY + 8]], 4), w('crown'));
      if (has('wizard')) { S(poly([[hx - 40, hatY + 6], [hx + 6, hatY - 104], [hx + 46, hatY + 6]], 7), w('wizard')); S(oval(hx + 2, hatY + 6, 74, 13), dark(w('wizard'), 0.12)); S(star(hx + 4, hatY - 34, 13), '#ffd257', { lift: 1 }); }
      if (has('straw')) { S(oval(hx, hatY - 14, 42, 32), w('straw')); S(oval(hx, hatY + 4, 90, 15), dark(w('straw'), 0.06)); line(g, [[hx - 40, hatY - 5], [hx, hatY], [hx + 40, hatY - 5]], '#d9544f', 8); }
      if (has('chef')) { S(puffs([[hx - 28, hatY - 40, 25], [hx + 28, hatY - 40, 25], [hx, hatY - 54, 30], [hx, hatY - 28, 30]]), '#fffaf0'); S((c) => c.roundRect(hx - 42, hatY - 24, 84, 30, 6), '#f4ede0'); }
      if (has('helmet')) S(curve([[hx - 84, hy - 26], [hx - 78, hy - 88], [hx, hy - 116], [hx + 78, hy - 88], [hx + 86, hy - 26], [hx + 40, hy - 42], [hx - 40, hy - 42]]), w('helmet'));
      if (has('hat')) { S(curve([[hx - 60, hatY + 14], [hx - 54, hatY - 34], [hx, hatY - 50], [hx + 54, hatY - 34], [hx + 60, hatY + 14], [hx, hatY + 6]]), w('hat')); S(curve([[hx + 14, hatY + 4], [hx + 64, hatY + 2], [hx + 102, hatY + 16], [hx + 92, hatY + 24], [hx + 40, hatY + 20]]), dark(w('hat'), 0.16), { lift: 2 }); S(oval(hx, hatY - 44, 7, 6), dark(w('hat'), 0.16), { lift: 1 }); }
      if (has('glasses')) { for (const e of L.eyes) { g.save(); g.strokeStyle = w('glasses'); g.lineWidth = 5; g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.arc(e[0], e[1], 21, 0, TAU); g.fill(); g.stroke(); g.restore(); } line(g, [[L.eyes[0][0] + 21, L.eyes[0][1]], [L.eyes[1][0] - 21, L.eyes[1][1]]], w('glasses'), 5); }
      if (has('scarf')) { const c = w('scarf'), it = has('scarf'), band = curve([[-52, -164], [0, -148], [54, -164], [58, -140], [0, -122], [-56, -140]]), end = curve([[24, -140], [50, -142], [58, -92], [48, -70], [26, -76]]); S(end, dark(c, 0.08), { lift: 3 }); pattern(it, c, end); S(band, c, { lift: 4 }); pattern(it, c, band); joint('scarf', [38, -136], [44, -78], 20, 'bend'); }
      if (has('bow')) { const c = w('bow'), by = human && K === 'girl' ? hy - 78 : -146, bx = human && K === 'girl' ? hx - 44 : 6; for (const q of [-1, 1]) S(curve([[bx, by], [bx + q * 34, by - 20], [bx + q * 36, by + 18]]), c, { lift: 2 }); S(oval(bx, by, 8, 8), dark(c, 0.14), { lift: 1 }); }
      L.box = [-170, -390, 340, 398]; L.foot = [0, 0];
    }

    /* 飘着的、会飞的、会开的：各有各的样子。原点在身体中心（车在轮子底） */
    function floating(g, k, C, L, eyes) {
      const S = (path, fill, o) => sheet(g, path, fill, Object.assign({ k }, o)), K = C.kind, hue = C.hue, J = (L.joints = []), joint = (id, a, b, r, how = 'bend') => J.push({ id, a, b, r, k: how });
      const smile = (x, y, s = 1, gap = 24, o = {}) => face(g, L, Object.assign({ x, y, s, gap, eyes, mouth: [0, 26 * s] }, o));
      const limbs = (y, w) => { for (const q of [-1, 1]) { line(g, [[q * w, y], [q * (w + 26), y + 14], [q * (w + 34), y - 6]], dark(hue, 0.25), 8); joint(q < 0 ? 'armL' : 'armR', [q * w, y], [q * (w + 34), y - 2], 15); } };
      L.box = [-140, -140, 280, 280]; L.foot = [0, 96]; L.hang = true;
      if (K === 'star') { limbs(4, 66); S(star(0, 0, 96, 0.6), hue); S(star(0, 2, 74, 0.6), light(hue, 0.25), { lift: 0, rim: 0 }); smile(4, -4); }
      else if (K === 'sun') { S(star(0, 0, 108, 0.76, 12), dark(hue, 0.08)); S(oval(0, 0, 76, 76), hue); smile(4, -6, 1.1); }
      else if (K === 'moon') { S(curve([[10, -100], [-70, -84], [-104, 0], [-70, 84], [10, 100], [66, 74], [6, 48], [-14, 0], [6, -48], [66, -74]]), hue); smile(-48, -8, 0.85, 17); }
      else if (K === 'cloud' || K === 'ghost') { if (K === 'cloud') S(puffs([[-62, 14, 46], [62, 14, 46], [-26, -26, 52], [32, -22, 46], [0, 26, 52]]), hue, { rim: 0 }); else S(curve([[0, -106], [70, -84], [80, 10], [84, 88], [48, 66], [24, 92], [-4, 68], [-32, 92], [-54, 66], [-84, 88], [-78, 6], [-66, -84]]), hue); smile(4, -4, 1.05); }
      else if (K === 'drop') { S(curve([[0, -118], [30, -60], [70, 10], [48, 80], [0, 92], [-48, 80], [-70, 10], [-30, -60]]), hue); limbs(24, 58); smile(4, 14); }
      else if (K === 'fish' || K === 'whale') {
        const b = K === 'whale'; S(curve([[-74, 0], [-120, -46], [-136, -30], [-118, 0], [-136, 32], [-120, 48]]), dark(hue, 0.12)); joint('tail', [-78, 0], [-128, 0], 40);
        S(curve([[-92, 0], [-50, b ? -78 : -58], [40, b ? -84 : -62], [104, -30], [108, 24], [40, b ? 74 : 60], [-50, b ? 66 : 54]]), hue); if (b) S(curve([[-70, 30], [0, 34], [96, 20], [70, 60], [20, 72], [-46, 62]]), light(hue, 0.6), { lift: 0, rim: 0.2 }); else for (const x of [-34, -6]) line(g, [[x, -34], [x - 18, 0], [x, 34]], light(hue, 0.4), 6);
        S(curve([[-14, 14], [-48, 30], [-40, 58], [-6, 40]]), dark(hue, 0.14), { lift: 2 }); joint('wingL', [-12, 22], [-40, 48], 22); if (b) { line(g, [[24, -80], [18, -116], [-6, -124]], '#9fd4f2', 9); line(g, [[24, -80], [32, -116], [54, -122]], '#9fd4f2', 9); } smile(54, -10, 0.9, 20, { mouth: [6, 24] });
      } else if (K === 'octopus') { for (let i = 0; i < 5; i++) { const x = -56 + i * 28; line(g, [[x, 40], [x * 1.25, 84], [x * 1.1 + (i % 2 ? 14 : -14), 116]], dark(hue, 0.1), 20); joint('t' + i, [x, 48], [x * 1.1, 112], 18); } S(curve([[-66, -84], [66, -84], [88, -10], [70, 56], [0, 66], [-70, 56], [-88, -10]]), hue); smile(4, -12, 1.1); }
      else if (K === 'butterfly' || K === 'bee') {
        const bee = K === 'bee', wing = bee ? '#dff0fa' : hue; for (const q of [-1, 1]) { S(curve([[q * 6, -12], [q * 40, -96], [q * 112, -92], [q * 108, -26], [q * 40, 0]]), wing); if (!bee) { S(curve([[q * 6, 4], [q * 84, 12], [q * 80, 70], [q * 34, 74]]), light(hue, 0.25)); S(oval(q * 72, -58, 16, 16), light(hue, 0.6), { lift: 0, rim: 0 }); } joint(q < 0 ? 'wingL' : 'wingR', [q * 10, -8], [q * 100, -52], 58); }
        S(oval(0, 12, 34, 54), bee ? hue : '#6a5670'); if (bee) for (const y of [24, 44]) line(g, [[-30, y], [30, y]], '#4a4150', 9); S(oval(0, -34, 40, 36), bee ? light(hue, 0.2) : '#fbe3c8', { lift: 3 }); for (const q of [-1, 1]) { line(g, [[q * 12, -66], [q * 20, -92], [q * 32, -98]], '#5a4a58', 4); dot(g, q * 33, -98, 6, 6, '#5a4a58'); } smile(3, -38, 0.8, 16, { mouth: [0, 18] });
      } else if (K === 'rocket') { S(curve([[-24, 70], [24, 70], [10, 120], [0, 134], [-10, 120]]), '#ffb23f'); joint('flame', [0, 74], [0, 128], 26); for (const q of [-1, 1]) S(curve([[q * 40, 24], [q * 82, 62], [q * 78, 92], [q * 36, 72]]), '#e0574f'); S(curve([[0, -124], [44, -72], [54, 10], [40, 80], [-40, 80], [-54, 10], [-44, -72]]), hue); S(curve([[0, -124], [40, -80], [0, -70], [-40, -80]]), '#e0574f', { lift: 0 }); S(oval(2, -10, 37, 37), '#bfe4f7', { lift: 2 }); smile(3, -16, 0.75, 14, { mouth: [0, 18] }); L.box = [-140, -140, 280, 290]; }
      else if (K === 'plane') { S(curve([[-96, -14], [-128, -66], [-96, -66], [-62, -22]]), dark(hue, 0.15)); S(curve([[-112, 4], [-60, -40], [60, -46], [122, -8], [110, 34], [30, 48], [-70, 34]]), hue); S(curve([[-20, 12], [-74, 70], [-30, 74], [40, 18]]), dark(hue, 0.12), { lift: 6 }); joint('wingL', [0, 18], [-50, 66], 34); for (const x of [-44, -16]) S(oval(x, -12, 10, 11), '#eef8fd', { lift: 0 }); smile(66, -10, 0.85, 17, { mouth: [6, 22] }); }
      else if (/bird|duck|owl|penguin/.test(K)) { // 小鸟：坐着是一团，翅膀能扇
        const pen = K === 'penguin' || K === 'duck'; L.foot = [0, 104]; L.hang = !pen; for (const q of [-1, 1]) { line(g, [[q * 18, 72], [q * 18, 98]], '#f09a3c', 7); S(curve([[q * 18 - 14, 96], [q * 18 + 18, 96], [q * 18 + 22, 106], [q * 18 - 16, 106]]), '#f09a3c', { lift: 1 }); }
        S(curve([[-66, 26], [-112, 20], [-124, 48], [-60, 62]]), dark(hue, 0.16)); joint('tail', [-60, 42], [-114, 34], 24); S(curve([[-52, -92], [50, -94], [82, -10], [66, 66], [0, 84], [-66, 66], [-84, -4]]), hue); S(oval(10, 32, 44, 42), pen && K === 'penguin' ? '#fffaf0' : light(hue, 0.55), { lift: 0, rim: 0.2 });
        if (K === 'owl' || K === 'penguin') for (const q of [-1, 1]) S(oval(8 + q * 24, -34, 26, 28), '#fff6e6', { lift: 0, rim: 0.2 }); if (K === 'owl') for (const q of [-1, 1]) S(poly([[q * 26, -84], [q * 60, -118], [q * 66, -66]], 5), dark(hue, 0.1), { lift: 1 }); if (K === 'bird') S(curve([[-10, -88], [-22, -122], [2, -112], [10, -128], [16, -88]]), dark(hue, 0.1), { lift: 2 });
        face(g, L, { x: 10, y: -36, s: 1, gap: 25, eyes, mouth: [8, 30], nose: () => {} }); S(curve([[4, -24], [34, -26], [58, -12], [34, -4], [6, -8]]), '#f6a63c', { lift: 2 });
        for (const q of [-1, 1]) { S(curve([[q * 58, -26], [q * 92, 4], [q * 100, 46], [q * 74, 48], [q * 54, 20]]), dark(hue, 0.12), { lift: 4 }); brad(g, q * 62, -14); joint(q < 0 ? 'wingL' : 'wingR', [q * 60, -16], [q * 90, 42], 30, 'rigid'); }
      } else if (/car|train|boat/.test(K)) {
        L.foot = [0, 0]; L.hang = false; L.box = [-160, -200, 320, 208]; const wheels = K === 'boat' ? [] : K === 'train' ? [-84, -28, 28, 84] : [-68, 68];
        if (K === 'car') { S(curve([[-84, -96], [-60, -168], [40, -172], [84, -96]]), dark(hue, 0.08)); S(curve([[-60, -100], [-44, -150], [28, -154], [60, -100]]), '#dff1f8', { lift: 0 }); S(curve([[-138, -60], [-128, -108], [-60, -112], [80, -112], [142, -84], [144, -36], [90, -22], [-90, -22], [-138, -30]]), hue); smile(62, -84, 0.85, 20, { mouth: [6, 28] }); }
        if (K === 'train') { S((c) => c.roundRect(-140, -176, 92, 150, 14), dark(hue, 0.1)); S((c) => c.roundRect(-120, -156, 52, 54, 10), '#dff1f8', { lift: 0 }); S((c) => c.roundRect(-52, -128, 176, 102, 26), hue); S((c) => c.roundRect(56, -178, 30, 56, 6), dark(hue, 0.24)); smile(70, -92, 0.9, 20, { mouth: [6, 28] }); }
        if (K === 'boat') { L.hang = false; line(g, [[-8, -70], [-8, -190]], '#8a5a38', 9); S(curve([[0, -188], [84, -98], [80, -78], [0, -80]]), '#fff6e6'); S(curve([[-20, -176], [-84, -92], [-80, -78], [-18, -80]]), light(hue, 0.6)); joint('sail', [-6, -90], [50, -150], 60); S(curve([[-140, -72], [150, -76], [104, -8], [60, 0], [-70, 0], [-112, -12]]), hue); smile(40, -52, 0.85, 22, { mouth: [6, 24] }); }
        for (const x of wheels) { S(oval(x, -22, 24, 24), '#4b4458', { lift: 2 }); S(oval(x, -22, 11, 11), '#ffe2a6', { lift: 0 }); }
      } else if (K === 'robot') { L.foot = [0, 0]; L.hang = false; L.box = [-150, -330, 300, 336]; for (const q of [-1, 1]) { S((c) => c.roundRect(q * 28 - 14, -58, 28, 50, 7), dark(hue, 0.2), { lift: 3 }); S((c) => c.roundRect(q * 28 - 20, -16, 44, 18, 8), dark(hue, 0.36), { lift: 2 }); joint(q < 0 ? 'legL' : 'legR', [q * 28, -54], [q * 28, -4], 20, 'rigid'); } S((c) => c.roundRect(-58, -164, 116, 116, 20), hue); S((c) => c.roundRect(-30, -138, 72, 46, 10), '#ffe7ae', { lift: 0 }); S(star(6, -114, 14), '#f08a5d', { lift: 0, rim: 0 }); for (const q of [-1, 1]) { const a = [q * 62, -146], b = [q * 98, -88]; S(pill(...a, ...b, 11), dark(hue, 0.16), { lift: 3 }); S(oval(...b, 15, 15), dark(hue, 0.34), { lift: 2 }); brad(g, ...a); joint(q < 0 ? 'armL' : 'armR', a, b, 20, 'rigid'); } line(g, [[6, -290], [6, -316]], dark(hue, 0.3), 7); S(oval(6, -320, 11, 11), '#ff8f6b', { lift: 1 }); S((c) => c.roundRect(-76, -292, 164, 122, 30), hue); S((c) => c.roundRect(-54, -274, 124, 84, 22), '#fff8ec', { lift: 0 }); joint('head', [2, -168], [6, -236], 80, 'rigid'); smile(12, -240, 1, 28); }
      else if (K === 'snowman') { L.foot = [0, 0]; L.hang = false; L.box = [-150, -320, 300, 326]; S(oval(0, -62, 82, 68), hue); for (const q of [-1, 1]) { line(g, [[q * 56, -140], [q * 92, -160], [q * 116, -190]], '#8a5a38', 8); joint(q < 0 ? 'armL' : 'armR', [q * 58, -142], [q * 112, -184], 22, 'rigid'); } S(oval(0, -142, 62, 54), hue); S(oval(4, -222, 58, 54), hue); joint('head', [0, -178], [4, -232], 60, 'rigid'); smile(8, -232, 0.95, 23, { nose: () => S(curve([[12, -222], [50, -212], [14, -206]]), '#f0863c', { lift: 1 }), mouth: [2, 34] }); S(curve([[-52, -180], [0, -166], [54, -180], [56, -162], [0, -148], [-54, -162]]), '#d9544f', { lift: 3 }); dot(g, 4, -130, 5, 5, INK); dot(g, 4, -106, 5, 5, INK); S(oval(4, -268, 60, 9), '#4b4458'); S((c) => c.roundRect(-30, -314, 68, 48, 8), '#4b4458'); }
      else if (K === 'flower' || K === 'tree') { L.foot = [0, 0]; L.hang = false; L.box = [-150, -300, 300, 306]; if (K === 'flower') { line(g, [[0, 0], [-10, -80], [0, -150]], '#5a9e5c', 14); joint('stem', [0, -4], [0, -190], 90); for (const q of [-1, 1]) { S(curve([[0, -54], [q * 50, -96], [q * 78, -70], [q * 40, -44]]), '#6fb56b'); joint(q < 0 ? 'armL' : 'armR', [q * 6, -56], [q * 70, -74], 22, 'rigid'); } for (let i = 0; i < 8; i++) S(oval(cos(i * 0.785) * 58, -196 + sin(i * 0.785) * 58, 34, 25, i * 0.785), i % 2 ? hue : light(hue, 0.15), { lift: 3 }); S(oval(0, -196, 54, 54), '#ffe09a'); smile(4, -204, 0.95, 21); } else { S(curve([[-24, 0], [-18, -110], [18, -110], [26, 0]]), '#a8754f'); S(puffs([[0, -220, 66], [-58, -170, 54], [58, -170, 54], [0, -150, 60]]), hue, { rim: 0 }); joint('stem', [0, -40], [0, -230], 130); smile(4, -186, 1.05); } }
      else if (K === 'snail' || K === 'frog' || K === 'turtle') { L.foot = [0, 0]; L.hang = false; L.box = [-160, -210, 320, 216]; if (K === 'snail') { S(curve([[-120, 0], [-96, -34], [40, -40], [76, -120], [120, -116], [122, -50], [92, 0]]), hue); S(oval(-26, -78, 70, 68), '#d9825b'); line(g, [[-26, -78], [10, -108], [-30, -122]], '#fbe0c0', 8); for (const x of [84, 108]) { line(g, [[x, -112], [x + 6, -150]], dark(hue, 0.1), 7); } smile(96, -88, 0.7, 13, { mouth: [2, 18] }); } else { S(curve([[-86, 0], [-104, -52], [-70, -108], [70, -108], [104, -52], [86, 0]]), hue); S(oval(6, -36, 50, 32), light(hue, 0.6), { lift: 0, rim: 0.2 }); for (const q of [-1, 1]) { S(oval(q * 40 + 6, -124, 30, 28), hue); line(g, [[q * 70, -48], [q * 98, -20], [q * 88, 0]], dark(hue, 0.12), 20); joint(q < 0 ? 'legL' : 'legR', [q * 72, -44], [q * 92, -4], 24, 'rigid'); } face(g, L, { x: 6, y: -126, gap: 40, s: 1, eyes, mouth: [0, 50] }); } }
      else { // 小怪兽：毛茸茸的一团，头上有角
        L.foot = [0, 0]; L.hang = false; L.box = [-160, -300, 320, 306]; const fur = [], n = 26; for (let i = 0; i < n * 2; i++) { const a = -PI / 2 + (i * PI) / n, r = (i % 2 ? 1 : 1.13) * (1 + hash(C.seed + i) * 0.03); fur.push([cos(a) * 92 * r, -118 + sin(a) * 104 * r]); } for (const q of [-1, 1]) { S(curve([[q * 34, -204], [q * 44, -250], [q * 78, -262], [q * 66, -196]]), '#ffd98a'); S(pill(q * 32, -40, q * 34, -12, 17), dark(hue, 0.12), { lift: 3 }); joint(q < 0 ? 'legL' : 'legR', [q * 32, -36], [q * 34, -2], 22, 'rigid'); } S(poly(fur, 3), hue); S(oval(8, -84, 50, 46), light(hue, 0.5), { lift: 0, rim: 0.2 }); for (const q of [-1, 1]) { const a = [q * 80, -128], b = [q * 124, -84]; S(pill(...a, ...b, 15), dark(hue, 0.08), { lift: 3 }); brad(g, ...a); joint(q < 0 ? 'armL' : 'armR', a, b, 24, 'rigid'); } smile(10, -158, 1.2, 30, { mouth: [2, 40] });
      }
    }
    const STANDS = /^(panda|bear|rabbit|fox|cat|tiger|lion|dog|wolf|squirrel|mouse|pig|elephant|monkey|deer|sheep|cow|horse|hedgehog|dino|dragon|girl|boy)$/;
    const TYPE = (k) => (/car|train|boat/.test(k) ? 'vehicle' : /bird|owl|fish|whale|octopus|butterfly|bee|rocket|plane|star|moon|sun|cloud|drop|ghost/.test(k) ? 'flyer' : 'character');

    /* 剪好一个角色，放到 (x, y)，size 是高矮，left 表示脸朝左 */
    function cut(C, { id, name, x, y, size, left, z, aliases }) {
      const k = 2, arts = [0, 1, 2].map((eyes) => { const L = {}, probe = canvas(4, 4).getContext('2d'); (STANDS.test(C.kind) ? standing : floating)(probe, 1, C, L, eyes); const [bx, by, bw, bh] = L.box, s = size * k, c = canvas(bw * s, bh * s), g = c.getContext('2d'); if (left) { g.translate(c.width, 0); g.scale(-1, 1); } g.scale(s, s); g.translate(-bx, -by); (STANDS.test(C.kind) ? standing : floating)(g, s, C, L, eyes); return { c, L }; });
      const { L } = arts[0], m = left ? -1 : 1, X = (v) => x + v * m * size, Y = (v) => y + (v - L.foot[1]) * size, [bx, by, bw, bh] = L.box;
      return { id, name, aliases: aliases || [], kind: TYPE(C.kind), hang: !!L.hang, z, faces: left ? 'left' : 'right', img: arts[0].c, _shut: [arts[1].c, arts[2].c], box: [left ? X(bx + bw) : X(bx), Y(by), bw * size, bh * size], foot: [X(L.foot[0]), Y(L.foot[1])],
        joints: L.joints.map((j) => ({ id: j.id, k: j.k, a: [X(j.a[0]), Y(j.a[1])], b: [X(j.b[0]), Y(j.b[1])], r: j.r * size })), eyes: L.eyes.map((e) => [X(e[0]), Y(e[1]), e[2] * size, e[3] * size]), mouth: [X(L.mouth[0]), Y(L.mouth[1]), L.mouth[2] * size, L.mouth[3] * size] };
    }

    /* 学生自己画的演员：顶替那个纸偶，站在同一个地方，一样高 */
    function standIn(puppet, mine) {
      const [bx, by, bw, bh] = puppet.box, tall = puppet.hang ? bh : puppet.foot[1] - by, h = min(tall, bw * 1.5 * mine.ratio), w = h / mine.ratio, x = puppet.hang ? bx + bw / 2 : puppet.foot[0], y = puppet.hang ? by + bh / 2 + h / 2 : puppet.foot[1];
      return { id: puppet.id, name: puppet.name, aliases: puppet.aliases, kind: puppet.kind, hang: puppet.hang, z: puppet.z, faces: mine.faces, flat: true, img: mine.uri, box: [x - w / 2, y - h, w, h], foot: [x, y] };
    }

    /* ───────────── 3. 故事里的小东西 ───────────── */
    const PROPS = [
      ['star', '星星', /星星|星光|流星/, (S) => { S(star(0, -44, 46, 0.55), '#ffd257'); S(star(0, -43, 32, 0.55), '#ffe48e', { lift: 0, rim: 0 }); }, 1], ['balloon', '气球', /气球/, (S, g) => { line(g, [[0, 0], [8, -34], [0, -66]], '#9a8f9c', 3); S(curve([[-34, -140], [34, -140], [40, -100], [0, -60], [-40, -100]]), '#ef6f6c'); }, 1],
      ['gift', '礼物', /礼物|礼盒/, (S) => { S((c) => c.roundRect(-42, -68, 84, 68, 6), '#f08a5d'); S((c) => c.rect(-8, -68, 16, 68), '#ffe7ae', { lift: 0, rim: 0 }); S((c) => c.roundRect(-48, -84, 96, 22, 6), '#e9744a'); for (const q of [-1, 1]) S(curve([[0, -84], [q * 32, -112], [q * 34, -82]]), '#ffe7ae', { lift: 2 }); }],
      ['chest', '宝箱', /宝箱|宝藏|箱子/, (S) => { S((c) => c.roundRect(-54, -54, 108, 54, 8), '#a8683c'); S(curve([[-56, -52], [-54, -96], [0, -108], [54, -96], [56, -52]]), '#bf7b48'); S((c) => c.roundRect(-13, -66, 26, 28, 5), '#ffd257', { lift: 2 }); }], ['book', '书', /书本|一本书|魔法书|故事书|图书(?!馆)/, (S, g) => { S(curve([[0, -14], [-60, -30], [-62, -80], [0, -62]]), '#fff8ea'); S(curve([[0, -14], [60, -30], [62, -80], [0, -62]]), '#fff3dc'); for (const y of [0, 12]) { line(g, [[-48, -62 + y], [-14, -52 + y]], '#c9b8a6', 3); line(g, [[48, -62 + y], [14, -52 + y]], '#c9b8a6', 3); } }],
      ['ball', '球', /(?<![星地月气雪眼火线绒全环晶])球(?!迷|场|员|拍)/, (S, g) => { S(oval(0, -36, 36, 36), '#5b9be0'); S(curve([[-34, -44], [0, -58], [34, -44], [34, -28], [0, -40], [-34, -28]]), '#ffe08a', { lift: 0 }); }], ['apple', '苹果', /苹果|果子|果实/, (S, g) => { S(curve([[0, -66], [40, -78], [44, -20], [16, 0], [-16, 0], [-44, -20], [-40, -78]]), '#e0574f'); line(g, [[0, -66], [2, -80], [8, -90]], '#7a5238', 5); S(curve([[6, -82], [30, -100], [34, -78]]), '#6fb56b', { lift: 1 }); }],
      ['cake', '蛋糕', /蛋糕/, (S, g) => { S((c) => c.roundRect(-52, -48, 104, 48, 10), '#f7d9b0'); S(curve([[-56, -40], [-54, -66], [54, -66], [56, -40], [28, -30], [0, -44], [-28, -30]]), '#f7a8b8'); line(g, [[0, -66], [0, -92]], '#7cc4ee', 7); dot(g, 0, -100, 6, 9, '#ffb23f'); }], ['umbrella', '雨伞', /(?<!降落)伞/, (S, g) => { line(g, [[0, 0], [0, -110]], '#8a5a38', 6); S(curve([[-72, -74], [-54, -128], [0, -148], [54, -128], [72, -74], [40, -86], [0, -76], [-40, -86]]), '#5fb49c'); }],
      ['lantern', '灯笼', /灯(?!光|塔|火)/, (S, g) => { line(g, [[0, -96], [0, -120]], '#8a5a38', 4); S(curve([[-34, -86], [34, -86], [46, -48], [34, -10], [-34, -10], [-46, -48]]), '#ef6f4c'); S(oval(0, -48, 18, 28), '#ffd98a', { lift: 0, rim: 0 }); }, 1], ['kite', '风筝', /风筝/, (S, g) => { S(poly([[0, -140], [46, -92], [0, -34], [-46, -92]], 4), '#f0963f'); line(g, [[0, -34], [18, -14], [-4, 0]], '#7a6a78', 3); }, 1], ['key', '钥匙', /钥匙/, (S) => { S((c) => { c.arc(-24, -30, 24, 0, TAU); c.rect(-4, -36, 62, 12); c.rect(38, -30, 10, 22); c.rect(52, -30, 8, 18); }, '#f2c04a'); S(oval(-24, -30, 10, 10), '#fff3cf', { lift: 0 }); }],
      ['letter', '信', /信封|一封信|信纸|地图/, (S, g) => { S((c) => c.roundRect(-48, -64, 96, 64, 6), '#fff6e2'); line(g, [[-46, -62], [0, -26], [46, -62]], '#d8b98c', 4); S(oval(0, -26, 9, 9), '#e0574f', { lift: 1 }); }], ['flower', '花', /花朵|小花(?![猫狗园])|鲜花|(?<!雪)花儿|一朵花/, (S, g) => { line(g, [[0, 0], [-6, -40], [0, -70]], '#5a9e5c', 7); for (let i = 0; i < 6; i++) S(oval(cos(i * 1.047) * 20, -86 + sin(i * 1.047) * 20, 15, 12, i * 1.047), '#f58fa6', { lift: 1.5 }); S(oval(0, -86, 13, 13), '#ffd257', { lift: 1 }); }],
    ];

    /* ───────────── 4. 搭纸景 ───────────── */
    const TIMES = {
      day: { sky: ['#a9dcf3', '#fdf0d3'], far: '#a7d3c0', mid: '#7fbf93', near: '#8fca6e', front: '#5da56f', orb: '#ffd05a' },
      dusk: { sky: ['#f79f78', '#fee0a8'], far: '#d99b9b', mid: '#b0769b', near: '#c98f6a', front: '#7b5279', orb: '#fff0b8' },
      night: { sky: ['#1d2856', '#5b67a8'], far: '#3f4f8c', mid: '#304179', near: '#3d5a86', front: '#1c2a58', orb: '#fff0b0' },
    };
    const PLACES = [['space', /太空|宇宙|星球|银河|飞船里/], ['room', /房间|卧室|客厅|厨房|屋里|屋子里|家里|床上|教室|学校|图书馆|店里|商店|餐厅|窗/], ['sea', /大海|海边|海里|海面|海底|沙滩|海浪|湖|河|池塘|船上/], ['city', /城市|街|小镇|马路|楼|广场|城堡|村/], ['snow', /雪地|雪山|下雪|冰/], ['forest', /森林|树林|大树|丛林|树下|山洞|树/], ['sky', /云朵|天空中|云上|半空|飞上/], ['mountain', /山坡|高山|山顶|山/], ['meadow', /./]];
    /* 一本书的几段一起选布景：哪个地方在文字里提得最多用哪个，相邻两段尽量不重样 */
    function places(segments) {
      let last = ''; const used = {}; return segments.map((s, i) => {
        const text = String(s.sourceText || '') + '。' + String(s.visualText || ''), time = /夜|月亮|月光|星空|星星|睡着|梦里/.test(text) ? 'night' : /傍晚|黄昏|夕阳|晚霞|日落/.test(text) ? 'dusk' : 'day';
        const rank = PLACES.map(([id, re], k) => ({ id, v: (id === 'meadow' ? 0.4 : (text.match(new RegExp(re.source, 'g')) || []).length) / (1 + (used[id] || 0) + (id === last)) - k * 0.01 })).sort((p, q) => q.v - p.v);
        const best = rank[0].v > 0 ? rank[0].id : ['meadow', 'forest', 'mountain'][i % 3]; last = best; used[best] = (used[best] || 0) + 1; return { time, place: best };
      });
    }

    function backdrop({ time, place }, seed) {
      const k = 1.6, c = canvas(1600, 900), g = c.getContext('2d'), T = TIMES[time], soft = []; g.scale(k, k); const S = (path, fill, o) => sheet(g, path, fill, Object.assign({ k, lift: 7, tex: 0.55 }, o)), r = (i) => hash(seed * 3.7 + i);
      const sky = g.createLinearGradient(0, 0, 0, 460); sky.addColorStop(0, place === 'space' ? '#171c46' : place === 'room' ? '#f7dcae' : T.sky[0]); sky.addColorStop(1, place === 'space' ? '#4a3f86' : place === 'room' ? '#fbe9c6' : T.sky[1]); S((q) => q.rect(-9, -9, 1020, 590), sky, { lift: 0, rim: 0 });
      const ridge = (y, amp, n, s) => (q) => { q.moveTo(-20, 600); q.lineTo(-20, y); let px = -20, py = y + r(s) * amp; q.lineTo(px, py); for (let i = 1; i <= n; i++) { const x = -20 + (1040 * i) / n, yy = y + (r(s + i) - 0.5) * 2 * amp; q.quadraticCurveTo(px + (x - px) * 0.25, yy < py ? yy - amp * 0.3 : py + amp * 0.2, (px + x) / 2, (py + yy) / 2); px = x; py = yy; } q.lineTo(1020, py); q.lineTo(1020, 600); q.closePath(); };
      const cloud = (x, y, s, f = '#fffdf8') => { S(puffs([[x - 44 * s, y + 6 * s, 24 * s], [x - 14 * s, y - 10 * s, 32 * s], [x + 24 * s, y - 4 * s, 28 * s], [x + 52 * s, y + 10 * s, 20 * s], [x + 4 * s, y + 14 * s, 30 * s]]), f, { rim: 0 }); soft.push({ t: 'bob', at: [x, y], r: 90 * s, amp: 5 }); };
      const tree = (x, y, s, f, kind) => { S((q) => q.roundRect(x - 9 * s, y - 70 * s, 18 * s, 74 * s, 4), time === 'night' ? '#3a3358' : '#a8754f', { lift: 3 }); if (kind) [0, 1, 2].forEach((i) => S(poly([[x, y - (208 - i * 34) * s], [x + (40 + i * 13) * s, y - (118 - i * 38) * s], [x - (40 + i * 13) * s, y - (118 - i * 38) * s]], 7 * s), i % 2 ? light(f, 0.08) : f, { lift: 4 })); else { S(puffs([[x, y - 146 * s, 46 * s], [x - 40 * s, y - 106 * s, 38 * s], [x + 40 * s, y - 106 * s, 38 * s], [x, y - 92 * s, 40 * s]]), f, { rim: 0 }); S(puffs([[x - 12 * s, y - 152 * s, 22 * s], [x - 36 * s, y - 114 * s, 16 * s]]), light(f, 0.16), { lift: 0, rim: 0 }); } soft.push({ t: 'sway', at: [x, y], to: [x, y - 190 * s], r: 90 * s, amp: 6 }); };
      const house = (x, y, s, f, roof) => { S((q) => q.rect(x - 44 * s, y - 92 * s, 88 * s, 98 * s), f); S(poly([[x - 60 * s, y - 86 * s], [x, y - 148 * s], [x + 60 * s, y - 86 * s]], 6), roof); const lit = time === 'day' ? '#cfeaf5' : '#ffdf8a'; for (const q of [-1, 1]) S((o) => o.roundRect(x + q * 22 * s - 11 * s, y - 72 * s, 22 * s, 24 * s, 4), lit, { lift: 0, rim: 0.3 }); S((o) => o.roundRect(x - 12 * s, y - 36 * s, 24 * s, 42 * s, 8), dark(f, 0.35), { lift: 0 }); if (time !== 'day') soft.push({ t: 'glow', at: [x + 22 * s, y - 60 * s], r: 26 * s, c: '#ffd98a', amp: 0.6 }); };
      const flowers = (y, n, s0) => { for (let i = 0; i < n; i++) { const x = 40 + r(s0 + i) * 920, yy = y + r(s0 + i + 0.5) * 46, f = ['#f58fa6', '#ffd257', '#fff8ec', '#a58be0'][floor(r(s0 + i + 0.2) * 4)]; line(g, [[x, yy], [x + 2, yy - 18]], dark(T.near, 0.2), 3); for (let j = 0; j < 5; j++) dot(g, x + 2 + cos(j * 1.257) * 5.4, yy - 21 + sin(j * 1.257) * 5.4, 4.6, 4.6, f, time === 'night' ? 0.55 : 1); dot(g, x + 2, yy - 21, 3, 3, '#f6b93c'); } };
      const stars = (n, h) => { for (let i = 0; i < n; i++) { const x = 30 + r(i + 40) * 940, y = 20 + r(i + 80) * h, s = 5 + r(i + 120) * 8; S(star(x, y, s, 0.45), '#ffe9a6', { lift: 1.5, rim: 0 }); if (i % 2) soft.push({ t: 'star', at: [x, y], r: s * 1.5 }); } };

      if (place !== 'room') { // 天上
        const ox = r(1) > 0.5 ? 800 : 190; if (time === 'night' || place === 'space') { stars(place === 'space' ? 34 : 20, place === 'space' ? 430 : 230); if (place !== 'space') { S(oval(ox, 96, 48, 48), T.orb); for (const [dx, dy, q] of [[-14, -10, 9], [14, 12, 12], [8, -20, 6]]) S(oval(ox + dx, 96 + dy, q, q), dark(T.orb, 0.1), { lift: 0, rim: 0 }); soft.push({ t: 'glow', at: [ox, 96], r: 92, c: '#fff0b8', amp: 0.7 }); } } else { S(oval(ox, 104, 60, 60), light(T.orb, 0.4), { lift: 4, rim: 0 }); S(oval(ox, 104, 44, 44), T.orb, { lift: 4 }); soft.push({ t: 'glow', at: [ox, 104], r: 90, c: '#fff0b8', amp: 0.6 }); }
        if (place !== 'space') { const f = time === 'night' ? '#8b97cf' : '#fffdf8'; cloud(1000 - ox - 40, 92, 1, f); cloud(500 + (r(3) - 0.5) * 160, 152, 0.72, f); if (place === 'sky') { cloud(150, 300, 1.7, f); cloud(850, 330, 1.9, f); cloud(480, 380, 1.5, light(T.sky[1], 0.4)); } }
      }
      if (place === 'space') { S(oval(210, 190, 74, 74), '#e98a6b'); line(g, [[110, 214], [210, 176], [312, 158]], '#ffe2a6', 11); S(oval(816, 130, 42, 42), '#6fc3c0'); S(oval(520, 262, 25, 25), '#b99be8'); S(ridge(440, 20, 5, 5), '#8d7cc4'); for (let i = 0; i < 7; i++) S(oval(60 + i * 148 + r(i + 9) * 60, 486 + r(i + 20) * 40, 30 + r(i) * 22, 10), '#7566ac', { lift: 0, rim: 0.4 }); }
      else if (place === 'room') {
        for (let i = 0; i < 11; i++) { g.globalAlpha = 0.35; S((q) => q.rect(i * 96, 0, 44, 420), '#fff3d6', { lift: 0, rim: 0, tex: 0.2 }); g.globalAlpha = 1; } const wx = r(2) > 0.5 ? 660 : 140; S((q) => q.roundRect(wx, 70, 210, 200, 16), '#c98a56'); S((q) => q.roundRect(wx + 14, 84, 182, 172, 10), T.sky[0], { lift: 0 }); g.save(); g.beginPath(); g.roundRect(wx + 14, 84, 182, 172, 10); g.clip(); S(oval(wx + 60, 230, 90, 50), T.mid, { lift: 2 }); S(oval(wx + 150, 126, 20, 20), T.orb, { lift: 2 }); g.restore(); S((q) => q.rect(wx + 101, 84, 8, 172), '#c98a56', { lift: 0 }); S((q) => q.rect(wx + 14, 166, 182, 8), '#c98a56', { lift: 0 }); for (const q of [-1, 1]) S(curve([[wx + 105 + q * 118, 58], [wx + 105 + q * 56, 60], [wx + 105 + q * 78, 160], [wx + 105 + q * 96, 284], [wx + 105 + q * 126, 280]]), '#ef8f7a', { lift: 6 });
        const sx = wx > 400 ? 90 : 560; S((q) => q.roundRect(sx, 120, 300, 220, 10), '#b97c4c'); for (const y of [132, 238]) { S((q) => q.rect(sx + 12, y, 276, 92), '#8f5c37', { lift: 0, rim: 0 }); let x = sx + 18; for (let i = 0; x < sx + 262; i++) { const w = 15 + r(i + y) * 15, h = 54 + r(i + y + 0.4) * 30; S((q) => q.roundRect(x, y + 90 - h, w, h, 3), ['#e0574f', '#5b9be0', '#ffd257', '#5fb49c', '#a58be0', '#f0963f'][floor(r(i + y + 0.7) * 6)], { lift: 1.5, rim: 0.3 }); x += w + 3; } } S((q) => q.rect(-10, 400, 1020, 180), '#d9a066'); for (let i = 0; i < 6; i++) line(g, [[0, 424 + i * 26], [1000, 424 + i * 26]], 'rgba(120,70,40,.18)', 2); S(oval(500, 492, 330, 44), '#7fb6c9', { lift: 3 }); S(oval(500, 492, 292, 34), '#a9d3dd', { lift: 0 });
      } else if (place === 'sky') S(ridge(500, 14, 6, 6), light(T.sky[1], 0.55));
      else {
        S(ridge(place === 'mountain' || place === 'snow' ? 250 : 330, place === 'mountain' || place === 'snow' ? 90 : 34, place === 'mountain' ? 5 : 6, 10), place === 'snow' ? mix(T.far, '#ffffff', 0.55) : T.far); if (place === 'mountain') S(ridge(330, 60, 6, 24), mix(T.far, T.mid, 0.5));
        if (place === 'sea') { const blue = { day: ['#6fc3dd', '#4ba6cf', '#3388b8'], dusk: ['#d98f8f', '#a97a9c', '#7d6490'], night: ['#3f5ba0', '#314b8c', '#263c76'] }[time]; blue.forEach((f, i) => { const y = 336 + i * 34; S((q) => { q.moveTo(-20, 600); q.lineTo(-20, y); for (let x = -20; x < 1020; x += 52) q.quadraticCurveTo(x + 26, y - 17 - (i % 2) * 5, x + 52, y); q.lineTo(1030, 600); q.closePath(); }, f); }); soft.push({ t: 'water', at: [500, 380], r: 300, amp: 4 }); S(curve([[-60, 480], [260, 446], [560, 470], [820, 440], [1060, 470], [1060, 640], [-60, 640]]), time === 'night' ? '#6d6a94' : '#f6dca4'); for (let i = 0; i < 5; i++) S(star(80 + i * 210 + r(i) * 80, 522 + r(i + 3) * 18, 10, 0.5), ['#ef8f7a', '#ffd9a0'][i % 2], { lift: 1 }); }
        if (place === 'city') { const f = time === 'night' ? ['#55659f', '#6a5b97', '#4b6c97'] : ['#ffd9a0', '#f7b8a2', '#bfe0d6'], ro = time === 'night' ? ['#2f3a70', '#3d3268', '#2b466f'] : ['#d9705a', '#5b8fb9', '#e0a03f']; for (let i = 0; i < 6; i++) house(70 + i * 172 + r(i + 4) * 26, 414 + r(i + 6) * 10, 0.95 + r(i + 8) * 0.45, f[(i + floor(seed)) % 3], ro[(i * 2 + 1) % 3]); }
        if (place !== 'sea') { S(ridge(394, 18, 5, 30), place === 'snow' ? '#eef5fa' : T.mid); if (place === 'forest') { const f = [T.front, mix(T.front, T.mid, 0.5)]; [[70, 420, 1.25], [186, 408, 0.9], [330, 402, 0.72], [668, 402, 0.74], [806, 410, 0.95], [934, 422, 1.3]].forEach(([x, y, s], i) => tree(x + (r(i) - 0.5) * 30, y, s, f[i % 2], (i + floor(seed)) % 3 === 0)); } if (place === 'meadow' || place === 'mountain') { tree(96, 418, 0.95, T.front, false); tree(900, 414, 0.8, mix(T.front, T.mid, 0.4), true); } if (place === 'snow') { tree(110, 420, 1.1, '#7fa6a8', true); tree(884, 418, 0.9, '#8fb4b4', true); } S(ridge(446, 12, 4, 40), place === 'snow' ? '#ffffff' : place === 'city' ? (time === 'night' ? '#4a5688' : '#d8c39c') : T.near); if (!/snow|city/.test(place)) flowers(490, 13, 60); }
      }
      if (place !== 'room' && place !== 'space') for (const q of [-1, 1]) { const x = q < 0 ? 0 : 1000, f = place === 'snow' ? '#dbe8f0' : place === 'sea' ? (time === 'night' ? '#1d2c5a' : '#4aa07a') : T.front; for (let i = 0; i < 5; i++) { const a = -PI / 2 + q * -1 * (0.15 + i * 0.27), l = 120 - i * 13; S(curve([[x - q * 10, 580], [x + cos(a) * l * 0.5 + 12 * q, 570 + sin(a) * l * 0.62], [x + cos(a) * l, 566 + sin(a) * l], [x + cos(a) * l * 0.56 - 16 * q, 574 + sin(a) * l * 0.4]]), i % 2 ? light(f, 0.12) : f, { lift: 5 }); } soft.push({ t: 'sway', at: [x, 566], to: [x - q * 60, 470], r: 90, amp: 6 }); }
      return { bg: c, soft };
    }

    /* ───────────── 5. 一段故事 → 一幕 ───────────── */
    /* 这一段有谁：书里写到名字的角色，最多 4 个；再加 1～2 样故事里的东西 */
    const named = (book) => (book.characters || []).filter((c) => c && c.name), STRANGER = { name: '小怪兽' };
    function castOf(book, text) {
      const all = named(book).map((c, i) => ({ ch: c, id: 'c' + (i + 1), i })), here = all.filter((o) => text.includes(o.ch.name)), who = (here.length ? here : all.slice(0, 2)).slice(0, 4);
      const cast = who.map((o) => { const C = look(o.ch); return { id: o.id, name: o.ch.name, kind: TYPE(C.kind), aliases: [o.ch.name.replace(/^(小|大|老)/, '')].filter((s) => s.length > 1 && s !== o.ch.name), C }; });
      if (!cast.length) cast.push({ id: 'c1', name: '小演员', kind: 'character', aliases: ['主角'], C: look(STRANGER) });
      const used = cast.map((o) => o.C.kind); PROPS.filter(([id, , re]) => re.test(text) && !used.includes(id)).slice(0, 2).forEach(([id, name]) => cast.push({ id: 'p_' + id, name, kind: 'thing', aliases: [], prop: id }));
      return cast;
    }
    function scene(book, segment, place) {
      const text = String(segment.sourceText || ''), seed = (seedOf(text) % 97) + 1, cast = castOf(book, text), stay = cast.filter((o) => o.C), where = place || places([segment])[0], B = backdrop(where, seed), n = stay.length;
      const spots = { 1: [440], 2: [330, 660], 3: [230, 500, 768], 4: [170, 390, 612, 832] }[n], base = { 1: 1.02, 2: 0.96, 3: 0.84, 4: 0.77 }[n], actors = [];
      stay.forEach((o, i) => { const small = /star|moon|sun|cloud|drop|bird|butterfly|bee|owl|mouse|ghost/.test(o.C.kind) ? 0.66 : 1, up = o.kind === 'flyer', s = base * small * (/car|train|boat/.test(o.C.kind) ? 0.95 : 1), y = up ? 330 - (i % 2) * 46 : 500 - (i % 2) * 8; const puppet = cut(o.C, { id: o.id, name: o.name, aliases: o.aliases, x: spots[i], y, size: s, left: n > 1 && i >= n / 2, z: 20 + i }), mine = (book.own || {})[o.id]; actors.push(mine ? standIn(puppet, mine) : puppet); });
      cast.filter((o) => o.prop).forEach((o, i) => { const def = PROPS.find((p) => p[0] === o.prop), c = canvas(320, 330), g = c.getContext('2d'); g.translate(160, 310); g.scale(2, 2); def[3]((path, fill, opt) => sheet(g, path, fill, Object.assign({ k: 2, lift: 3 }, opt)), g); const x = n === 1 ? [660, 230][i] : [500, 880][i], y = def[4] ? 250 : 520; actors.push({ id: o.id, name: o.name, aliases: [], kind: 'prop', hang: !!def[4], z: 40 + i, img: c, box: [x - 80, y - 155, 160, 165], foot: [x, y], joints: [] }); });
      return { id: segment.segmentId, w: 1000, h: 562.5, bg: B.bg, soft: B.soft, actors, puppet: true, night: where.time === 'night' };
    }
    const portrait = (book, id) => cut(look(named(book)[id.slice(1) - 1] || STRANGER), { id, x: 0, y: 0, size: 1 }).img;
    return { look, castOf, places, scene, portrait };
  }

  root.StarryPuppets = StarryPuppetsEngine(root);
  root.StarryModules = (root.StarryModules || []).concat({ name: 'StarryPuppets', make: StarryPuppetsEngine });
})(typeof self !== 'undefined' ? self : this);
