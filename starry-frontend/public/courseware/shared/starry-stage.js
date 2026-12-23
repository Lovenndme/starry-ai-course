/* 造梦片场 · 放映引擎
 * 照着剧本（starry-film-script/v1），让原画里的角色当场演出来。
 * 普通 <script> + IIFE，双击网页也能放；不依赖任何库。
 * 任何一个时刻的画面只由「剧本 + 时间」决定，所以能拖动、能重放、能录像。
 *
 * 分六段：1 基础  2 素材  3 排戏（剧本 → 每个角色的时间轴）  4 演戏（某一刻的姿势）
 *        5 画面（网格形变、镜头、效果、转场、字幕）  6 放映机
 */
(function (root) {
  'use strict';

  function StarryStageEngine(root) {
    const doc = root.document;
    const { PI, sin, cos, abs, min, max, floor, round, hypot, atan2, sign, pow, sqrt } = Math, TAU = PI * 2;

    /* ───────────── 1. 基础 ───────────── */
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const lerp = (a, b, u) => a + (b - a) * u;
    const unit = (v, a, b) => (b === a ? +(v >= a) : clamp((v - a) / (b - a), 0, 1));
    const ss = (u) => ((u = clamp(u, 0, 1)), u * u * (3 - 2 * u));
    const inOut = (u) => ((u = clamp(u, 0, 1)), u < 0.5 ? 4 * u * u * u : 1 - pow(-2 * u + 2, 3) / 2);
    const out = (u) => 1 - pow(1 - clamp(u, 0, 1), 3);
    const back = (u, s = 1.7) => ((u = clamp(u, 0, 1) - 1), 1 + (s + 1) * u * u * u + s * u * u);
    const bell = (u) => sin(PI * clamp(u, 0, 1));
    const env = (u, a, d) => min(ss(u / a), ss((1 - u) / d));
    const hash = (n) => { const x = sin(n * 127.1 + 311.7) * 43758.5453; return x - floor(x); };
    const noise = (t, s) => { const i = floor(t); return lerp(hash(i + s * 57.3), hash(i + 1 + s * 57.3), ss(t - i)) * 2 - 1; };
    const drop = (u) => { // 落地再弹两下
      const n = 7.5625, d = 2.75;
      return u < 1 / d ? n * u * u : u < 2 / d ? n * (u -= 1.5 / d) * u + 0.75 : u < 2.5 / d ? n * (u -= 2.25 / d) * u + 0.9375 : n * (u -= 2.625 / d) * u + 0.984375;
    };
    const seedOf = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973; return h; };

    /* ───────────── 2. 素材 ───────────── */
    const scenes = {};
    root.StarryStagePacks = root.StarryStagePacks || [];
    function registerPack(pack) {
      if (pack) root.StarryStagePacks.push(pack);
      for (const p of root.StarryStagePacks.splice(0)) for (const id of Object.keys(p.scenes)) scenes[id] = Object.assign(p.scenes[id], { id });
    }
    const picture = (o, k) => {
      const v = o[k];
      if (typeof v !== 'string') { o['_' + k] = v; return Promise.resolve(); }
      return new Promise((ok, no) => {
        const im = new root.Image();
        im.onload = () => { o['_' + k] = im; ok(); };
        im.onerror = () => no(new Error('画面没有加载出来'));
        im.src = v;
      });
    };
    /* 闭眼：拆层时画好了两块贴片 [笑着闭, 睡着闭]，贴到原图上就是两张闭眼图 */
    function shutEyes(a) {
      if (!a.lids || a._shut) return undefined;
      const w = a._img.naturalWidth || a._img.width, h = a._img.naturalHeight || a._img.height, k = w / a.box[2], [x, y, sw, sh] = a.shut;
      return Promise.all([picture(a.lids, 0), picture(a.lids, 1)]).then(() => {
        a._shut = [a.lids._0, a.lids._1].map((lid) => { const c = doc.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(a._img, 0, 0); g.drawImage(lid, (x - a.box[0]) * k, (y - a.box[1]) * k, sw * k, sh * k); return c; });
      });
    }
    function loadScene(s) {
      if (typeof s === 'string') s = scenes[s];
      if (!s) return Promise.reject(new Error('没有找到这一幕'));
      return s._ready || (s._ready = Promise.all([picture(s, 'bg'), ...s.actors.map((a) => picture(a, 'img').then(() => shutEyes(a)))]).then(() => s));
    }

    /* ───────────── 3. 排戏 ───────────── */
    const SECONDS = {
      walk: 2.5, run: 1.6, hop: 2, drive: 2, fly: 2.4, slide: 1.6, roll: 1.6, swim: 2.4, enter: 1.4, exit: 1.4,
      jump: 0.9, spin: 1.2, sway: 1.6, shake: 0.9, nod: 1, refuse: 1, wave: 1.5, look: 1.4, lean: 1.2, bounce: 1.4, dance: 2.6, talk: 1.6, sit: 0.9, float: 2.5, flap: 1.6, stretch: 1.6,
      eat: 1.3, blow: 1.3, sneeze: 1.8, laugh: 1.4, sad: 2, startle: 0.9, cheer: 1.6, sleep: 3, hold: 0.6, fall: 1,
      grow: 1.2, shrink: 1.2, appear: 0.8, vanish: 0.8, glow: 1.8, melt: 1.8, gray: 1.4, color: 1.4,
    };
    const MOVES = { walk: 1, run: 1, hop: 1, drive: 1, fly: 1, slide: 1, roll: 1, swim: 1, enter: 1, exit: 1 };
    const STATES = { grow: 1, shrink: 1, appear: 1, vanish: 1, gray: 1, color: 1, melt: 1 };
    const STICKY = { sad: 1, sleep: 1, fall: 1, sit: 1 }; // 演完停在那个样子，直到下一个动作
    const AMOUNT = { small: 0.62, medium: 1, big: 1.5 }, PACE = { slow: 0.75, normal: 1, fast: 1.4 };
    const TURN = { cut: 0, fade: 0.9, dissolve: 1, page: 1.1, curtain: 1.3, iris: 0.9 };
    const PRE = 2.6, POST = 3.4; // 片头、片尾各留几秒
    const AROUND = 90; // 灯光、雨雪比取景框四边各多铺这么宽：镜头不探出去，离场的角色要走到更外面

    function frameOf(scene) { // 16:9 的取景框，不会超出原画
      const v = scene.view || [500, scene.h / 2, 1000], w = min(v[2], 1000, (scene.h * 16) / 9), h = (w * 9) / 16;
      const x = clamp(v[0], w / 2, 1000 - w / 2), y = clamp(v[1], h / 2, scene.h - h / 2);
      return { x, y, w, h, L: x - w / 2, R: x + w / 2, T: y - h / 2, B: y + h / 2 };
    }
    function pathY(path, x) {
      for (let i = 1; i < path.length; i++) if (x <= path[i][0] || i === path.length - 1) return lerp(path[i - 1][1], path[i][1], ss((x - path[i - 1][0]) / (path[i][0] - path[i - 1][0])));
      return 0;
    }

    function makeTrack(a, i) {
      const [bx, by, bw, bh] = a.box, [fx, fy] = a.foot, hang = !!a.hang;
      const living = a.kind === 'character' || a.kind === 'vehicle' || a.kind === 'flyer';
      const T = { a, id: a.id, i, living, hang, wheels: a.kind === 'vehicle', fx, fy, cx: bx + bw / 2, cy: by + bh / 2, W: bw, H: max(30, fy - by), art: a.faces === 'left' ? -1 : 1, front: a.faces === 'front',
        moves: [], acts: [], size: [], show: [], tone: [], melt: [], turns: [], start: { x: 0, y: 0 }, seed: seedOf(a.id) / 97, joints: {}, arms: [], wings: [], soft: [] };
      T.px = hang && living ? T.cx : fx; T.py = hang && living ? T.cy : fy; // 站着的绕脚底转，悬空的绕身体中心转
      if (a.flat && !a.joints) a.joints = living && a.kind !== 'vehicle' ? [{ id: 'head', a: [T.cx, by + bh * 0.52], b: [T.cx, by + bh * 0.05], r: bw * 0.8 }] : []; // 整片剪下来的没有关节：上半身能弯，才会点头、张望
      for (const j of a.joints || []) {
        const dx = j.b[0] - j.a[0], dy = j.b[1] - j.a[1], len = hypot(dx, dy) || 1;
        const J = (T.joints[j.id] = { id: j.id, ex: dx / len, ey: dy / len, len, up: dx >= 0 ? -1 : 1, lim: j.lim || 0.6 }); // lim：贴着身子的部分只能轻轻晃
        if (/^arm/.test(j.id)) T.arms.push(J); else if (/^wing/.test(j.id)) T.wings.push(J); else if (!/^(head|leg[LR]|foot)/.test(j.id)) T.soft.push(J);
      }
      T.legs = T.joints.legL && T.joints.legR ? [T.joints.legL, T.joints.legR] : null;
      T.top = T.arms.concat(T.wings).sort((p, q) => p.ey - q.ey)[0]; // 挥手用抬得最高的那只手
      return T;
    }

    const lastOf = (list, t) => { let r = null; for (const m of list) if (m.t0 <= t) r = m; return r; };
    function spotAt(T, t) { // 这一刻应该在哪（只看换地方的动作）
      const m = lastOf(T.moves, t);
      return m ? (t >= m.t1 ? m.p1 : { x: lerp(m.p0.x, m.p1.x, unit(t, m.t0, m.t1)), y: lerp(m.p0.y, m.p1.y, unit(t, m.t0, m.t1)) }) : T.start;
    }
    const past = (T) => AROUND + 2 * abs(T.px - T.cx); // 离场要多走多远：掉头是绕着脚转的，尾巴大的会偏出去一截
    function outside(S, T, side) {
      const V = S.frame, w = T.W * 0.62 + past(T);
      if (side === 'up') return { x: spotAt(T, 1e9).x, y: V.T - (T.a.box[1] + T.a.box[3]) - AROUND };
      if (side === 'down') return { x: 0, y: V.B - T.a.box[1] + AROUND };
      return { x: (side === 'left' ? V.L - w : V.R + w) - T.cx, y: 0 };
    }
    /* 有人先去了同一个地方：停在他旁边，不叠上去。side 是优先往哪边排 */
    function beside(S, T, to, x, side, t, inX) {
      const there = S.list.filter((o) => o !== T && o.moves.length && o.moves[o.moves.length - 1].to === to).map((o) => ({ x: o.cx + spotAt(o, t).x, w: o.W }));
      if (!there.length) return inX(x);
      const line = (d) => inX((d > 0 ? max : min)(...there.map((o) => o.x + d * (o.w + T.W) * 0.42))), free = (q) => there.every((o) => abs(T.cx + q - o.x) > (o.w + T.W) * 0.25);
      return free(line(side)) || !free(line(-side)) ? line(side) : line(-side);
    }
    function whereTo(S, T, to, p0, t) {
      const V = S.frame, half = min(T.W * 0.46, V.w * 0.3), inX = (x) => clamp(x, V.L + half, V.R - half) - T.cx;
      if (to === 'home') return { x: 0, y: 0 };
      if (to === 'back') return { x: inX(T.cx + p0.x - T.art * lookAt(T, t - 0.01) * max(60, V.w * 0.12)), y: p0.y };
      if (to === 'left') return { x: beside(S, T, to, V.L + V.w * 0.2, 1, t, inX), y: 0 };
      if (to === 'center') return { x: beside(S, T, to, V.x, T.cx + p0.x < V.x ? -1 : 1, t, inX), y: 0 };
      if (to === 'right') return { x: beside(S, T, to, V.R - V.w * 0.2, -1, t, inX), y: 0 };
      if (to === 'up') return { x: p0.x, y: max(p0.y - V.h * 0.3, V.T + 12 - T.a.box[1]) };
      if (to === 'down') return { x: p0.x, y: min(p0.y + V.h * 0.18, max(0, V.B - 14 - T.fy)) };
      if (/^out-/.test(to || '')) return outside(S, T, to.slice(4));
      const o = S.tracks[to];
      if (o && o !== T) { // 走到另一个角色身边，停在自己来的那一侧
        const q = spotAt(o, t), ox = o.cx + q.x, side = T.cx + p0.x <= ox ? -1 : 1;
        const x = beside(S, T, to, ox + side * (T.W + o.W) * 0.4, side, t, inX);
        return { x, y: T.hang ? clamp(o.a.box[1] + q.y + o.H * 0.3 - T.cy, V.T + T.a.box[3] / 2 - T.cy, V.B - T.a.box[3] / 2 - T.cy) : T.living ? clamp((o.fy + q.y - T.fy) * 0.6, -50, 60) : 0 };
      }
      const g = S.groups[to];
      if (g) return { x: inX(g.at[0][0] + (T.cx + p0.x < g.at[0][0] ? -1 : 1) * T.W * 0.6), y: 0 };
      const dir = T.living ? T.art * lookAt(T, t - 0.01) : 1, room = dir > 0 ? V.R - half - T.cx - p0.x : T.cx + p0.x - V.L - half; // 没说去哪：朝着脸的方向走一段，走不开就掉头
      return { x: p0.x + dir * (room > 60 ? min(room, V.w * 0.34) : -V.w * 0.3), y: p0.y };
    }
    const windy = (S, b) => (S.seg.effects || []).some((e) => e.type === 'wind' && e.start < b.start + b.seconds && e.start + e.seconds > b.start);
    function toward(S, T, t) { // 凑近的时候朝着谁：身边有人就朝着他，没有就朝着脸的方向
      const at = (o) => o.cx + spotAt(o, t).x, near = S.list.filter((o) => o !== T && o.living && abs(at(o) - at(T)) < (o.W + T.W) * 0.75).sort((p, q) => abs(at(p) - at(T)) - abs(at(q) - at(T)))[0];
      return near ? sign(at(near) - at(T)) || 1 : T.art * lookAt(T, t);
    }
    const lookAt = (T, t) => { const f = lastOf(T.turns, t); return f ? f.v : 1; };

    function addMove(S, T, b, t0, t1, shift) {
      const act = b.action, fresh = !T.moves.length && !T.acts.length && !T.show.length;
      let p0 = spotAt(T, t0), p1, style = act;
      const own = T.wheels ? 'drive' : T.hang ? 'fly' : T.living ? 'walk' : 'slide';
      if (act === 'enter') {
        p1 = b.to ? whereTo(S, T, b.to, { x: 0, y: 0 }, t1) : { x: 0, y: 0 };
        if (fresh) p0 = T.start = outside(S, T, b.from || (T.cx < S.frame.x ? 'left' : 'right'));
        style = (b.from === 'up' && !T.hang) ? 'drop' : own;
      } else if (act === 'exit') {
        p1 = outside(S, T, String(b.to || b.from || (T.living ? (T.art * lookAt(T, t0) > 0 ? 'right' : 'left') : 'up')).replace('out-', ''));
        style = !T.living ? 'blow' : p1.y && !T.hang ? 'fly' : own === 'walk' ? 'run' : own;
        if (p1.y === 0) p1.y = p0.y;
      } else {
        p1 = shift ? { x: p0.x + shift.x, y: p0.y + shift.y } : whereTo(S, T, b.to, p0, t1);
        if (!T.living && act === 'fly') style = windy(S, b) || abs(p1.x - p0.x) > 40 ? 'blow' : 'rise'; // 东西升起来、掉下去：没有风就稳稳地走
      }
      if (T.wheels && (style === 'walk' || style === 'run')) style = 'drive';
      if (hypot(p1.x - p0.x, p1.y - p0.y) < 24) { // 已经在那儿了：原地演这个动作，不能什么都不动
        const room = S.frame.R - T.W * 0.4 - T.cx - p0.x;
        if (T.living && act !== 'enter' && room > 40) p1 = { x: p0.x + min(room, 70), y: p0.y };
        else { T.acts.push({ t0, t1, fn: T.wheels ? 'bounce' : T.hang ? 'float' : 'bounce', k: 0.7, n: 2, pace: 1, seed: T.seed }); return; }
      }
      if (S.ground && !T.hang && abs(p1.x - p0.x) > 1) p1 = { x: p1.x, y: pathY(S.ground, T.fx + p1.x) - pathY(S.ground, T.fx) };
      const dir = sign(p1.x - p0.x) || 1, m = { t0, t1, p0, p1, style, dir, dist: hypot(p1.x - p0.x, p1.y - p0.y), pace: PACE[b.pace] || 1, k: AMOUNT[b.amount] || 1, n: b.times > 1 ? b.times : 0, ease: b.ease, act, to: b.to };
      if (T.living && !T.front && b.to !== 'back' && abs(p1.x - p0.x) > 40) { const v = dir === T.art ? 1 : -1; if (v !== lookAt(T, t0)) T.turns.push({ t0, v }); }
      T.moves.push(m);
      if (b.to === 'home' && lookAt(T, t1) < 0) T.turns.push({ t0: t1 - 0.05, v: 1 });
    }

    /* 剧本的一段 + 这一幕的素材 → 一场戏 */
    function compileShot(seg, scene) {
      scene = scene || scenes[seg.scene];
      const S = { scene, seg, seconds: seg.seconds || 6, mood: seg.mood || 'sunny', dusk: true, frame: frameOf(scene), ground: scene.ground, tracks: {}, list: [], groups: {}, page: [], cam: [], fx: [], cues: [], cache: new Map() };
      scene.actors.forEach((a, i) => { const T = makeTrack(a, i); S.tracks[a.id] = T; S.list.push(T); });
      S.list.sort((p, q) => p.a.z - q.a.z);
      for (const g of scene.groups || []) S.groups[g.id] = Object.assign({ beats: [] }, g);
      const cast = S.list.filter((T) => T.a.kind !== 'part'), living = cast.filter((T) => T.living);
      const beats = (seg.beats || []).map((b) => Object.assign({}, b, { start: +b.start || 0, seconds: +b.seconds || SECONDS[b.action] || 1 })).filter((b) => SECONDS[b.action]).sort((p, q) => p.start - q.start);

      for (const b of beats) {
        const all = b.actor === 'all', who = all ? (living.length ? living : cast) : S.tracks[b.actor] ? [S.tracks[b.actor]] : [];
        if (all) for (const g of Object.values(S.groups)) g.beats.push(b);
        if (!who.length) { (S.groups[b.actor] ? S.groups[b.actor].beats : S.page).push(b); continue; }
        let shift = null;
        const team = all ? who : beats.filter((o) => o.start === b.start && o.action === b.action && o.to === b.to && S.tracks[o.actor]).map((o) => S.tracks[o.actor]);
        if ((all || team.length > 1) && !S.tracks[b.to] && b.to !== 'back' && MOVES[b.action] && b.action !== 'enter' && b.action !== 'exit') { // 大家一起走：队形不变
          const L = min(...team.map((T) => T.a.box[0] + spotAt(T, b.start).x)), R = max(...team.map((T) => T.a.box[0] + T.W + spotAt(T, b.start).x)), V = S.frame, mid = (L + R) / 2;
          const goal = { left: V.L + (R - L) / 2 + 10, right: V.R - (R - L) / 2 - 10, center: V.x }[b.to];
          shift = /^out-/.test(b.to || '') ? { x: b.to === 'out-left' ? V.L - R - max(...team.map(past)) : b.to === 'out-right' ? V.R - L + max(...team.map(past)) : 0, y: b.to === 'out-up' ? -V.h * 1.3 : 0 } : b.to === 'up' ? { x: 0, y: -V.h * 0.2 } : b.to === 'home' ? null : { x: goal === undefined ? V.w * 0.14 : goal - mid, y: 0 };
          if (shift && abs(shift.x) < 40 && !shift.y) shift.x = V.w * (b.to === 'left' ? -0.12 : 0.12);
        }
        who.forEach((T, i) => {
          const lag = all ? i * min(0.12, b.seconds * 0.12) : 0, t0 = b.start + lag, t1 = b.start + b.seconds + lag * 0.4, k = AMOUNT[b.amount] || 1;
          if (MOVES[b.action]) addMove(S, T, b, t0, t1, shift);
          else if (STATES[b.action]) addState(T, b.action, t0, t1, k);
          else T.acts.push({ t0, t1, fn: b.action, k, n: b.times > 1 ? b.times : 0, pace: PACE[b.pace] || 1, seed: T.seed + b.start, dir: b.action === 'lean' ? toward(S, T, t0) : T.art });
        });
        cueFor(S, b, who[0]);
      }
      for (const T of S.list) for (const h of T.acts) { // 停住套在另一个动作里：那个动作先定住，停完接着演。跳起来就停在最高处
        const b = h.fn === 'hold' && T.acts.find((o) => o !== h && o.fn !== 'hold' && o.t0 <= h.t0 && o.t1 > h.t1);
        if (!b) continue;
        const n = b.n || 1, u = (h.t0 - b.t0) / (b.t1 - b.t0 - h.t1 + h.t0);
        b.stop = { t0: h.t0, t1: h.t1, u: b.fn === 'jump' ? (min(n - 1, floor(u * n)) + 0.5) / n : u };
      }
      for (const T of S.list) { // 从嘴里喷出来的（彩虹、火苗）：那个角色打喷嚏之前先藏着
        const a = T.a, from = a.born && S.tracks[a.born];
        if (!from || T.show.length) continue;
        const act = from.acts.find((x) => /sneeze|blow|laugh|cheer/.test(x.fn));
        if (!act) continue;
        const t0 = lerp(act.t0, act.t1, act.fn === 'sneeze' ? 0.56 : 0.3);
        T.show.push({ t0, t1: t0 + (a.kind === 'burst' ? 1.3 : 0.25), v: 1 }); T.first = 0;
        if (a.life) T.show.push({ t0: t0 + a.life, t1: t0 + a.life + 0.35, v: 0 });
      }
      for (const e of seg.effects || []) {
        if (!FX[e.type]) continue;
        const who = e.at === 'all' && /sparkle|stars|hearts|dust|steam|notes|zzz|surprise|drops|puff/.test(e.type) ? living.slice(0, 4).map((T) => T.id) : [e.at === 'all' ? undefined : e.at];
        if (FX_CUES[e.type]) S.cues.push({ t: +e.start || 0, d: +e.seconds || 2, name: FX_CUES[e.type], n: 0, k: 1 });
        for (const at of who) addFx(S, (scene.own || []).includes(e.type) ? 'sparkle' : e.type, +e.start || 0, +e.seconds || 2, at, true); // 原画里已经有彩虹了，就不再画一道
      }
      autoFx(S);
      (seg.camera || []).slice().sort((p, q) => (p.start || 0) - (q.start || 0)).forEach((c) => S.cam.push({ move: c.move, target: c.target, t0: +c.start || 0, t1: (+c.start || 0) + (+c.seconds || S.seconds), k: AMOUNT[c.amount] || 1 }));
      S.captions = timeCaptions(seg.captions || [], S.seconds);
      S.lead = (beats.find((b) => S.tracks[b.actor]) || {}).actor || (living[0] || cast[0] || {}).id;
      S.stars = beats.some((b) => b.actor === 'all') ? living : S.list.filter((T) => beats.some((b) => b.actor === T.id));
      return S;
    }
    function addState(T, act, t0, t1, k) {
      const end = (list, init) => (list.length ? list[list.length - 1].v : init);
      if (act === 'grow') T.size.push({ t0, t1, v: min(2.2, end(T.size, 1) * (1 + 0.42 * k)), pop: 1 });
      if (act === 'shrink') T.size.push({ t0, t1, v: max(0.36, end(T.size, 1) / (1 + 0.5 * k)), pop: 1 });
      if (act === 'appear') { if (!T.show.length && !T.moves.length && !T.acts.some((a) => a.t0 < t0 - 0.2)) T.first = 0; T.show.push({ t0, t1, v: 1 }); }
      if (act === 'vanish') T.show.push({ t0, t1, v: 0 });
      if (act === 'gray') T.tone.push({ t0, t1, v: 1 });
      if (act === 'color') { if (!T.tone.length) T.gray0 = 1; T.tone.push({ t0, t1, v: 0 }); }
      if (act === 'melt') T.melt.push({ t0, t1, v: clamp(0.5 * k + 0.15, 0, 0.9) });
    }
    const progress = ({ t0, t1, stop: s }, t) => (!s ? unit(t, t0, t1) : t < s.t0 ? s.u * unit(t, t0, s.t0) : lerp(s.u, 1, unit(t, s.t1, t1))); // 这个动作演到几成了
    const momentOf = ({ t0, t1, stop: s }, u) => (!s ? lerp(t0, t1, u) : u < s.u ? lerp(t0, s.t0, u / s.u) : lerp(s.t1, t1, (u - s.u) / (1 - s.u)));
    function addFx(S, type, t0, seconds, at, asked) { S.fx.push({ type, t0, d: seconds, at, asked, seed: S.fx.length * 13.7 + t0 * 3.1 + 1 }); }
    function autoFx(S) { // 动作自带的小效果：跑起来有尘土，睡着了冒 Z
      const has = (type, t0, id) => S.fx.some((f) => f.type === type && f.asked && (!f.at || f.at === id) && abs(f.t0 - t0) < 1.6);
      const add = (type, t0, d, id) => { if (!has(type, t0, id)) addFx(S, type, t0, d, id); };
      for (const T of S.list) {
        for (const m of T.moves) if (!T.hang && (m.style === 'drive' || m.style === 'run' || m.style === 'slide')) add('dust', m.t0 + 0.05, (m.t1 - m.t0) * 0.8, T.id);
        for (const m of T.moves) if (m.style === 'swim') add('bubbles', m.t0 + 0.2, (m.t1 - m.t0) * 0.8, T.id);
        for (const a of T.acts) {
          if (a.fn === 'dance') add('notes', a.t0, a.t1 - a.t0, T.id);
          if (a.fn === 'sleep' && a.k >= 1) add('zzz', a.t0 + 0.7, max(1, S.seconds - a.t0 - 1), T.id);
          if (a.fn === 'startle') add('surprise', a.t0, 0.8, T.id);
          if (a.fn === 'glow') add('sparkle', a.t0, a.t1 - a.t0, T.id);
          if (a.fn === 'blow') add('puff', a.t0 + (a.t1 - a.t0) * 0.4, (a.t1 - a.t0) * 0.5, T.id);
          if (a.fn === 'sneeze' && !S.list.some((o) => o.a.born === T.id)) add('puff', lerp(a.t0, a.t1, 0.57), 0.3, T.id);
          if (a.fn === 'jump' && !T.hang) { const n = a.n || 1; for (let i = 0; i < n; i++) addFx(S, 'thud', momentOf(a, (i + 0.76) / n), 0.12, T.id); }
        }
        for (const c of T.show) if (!T.a.born && T.a.kind !== 'part') add('sparkle', c.t0, 0.5, T.id);
        for (const c of T.size) add('sparkle', c.t0, c.t1 - c.t0, T.id);
      }
    }

    /* 声音要在哪一刻响：只记下来，真正发声在 starry-sound.js */
    const CUES = {
      walk: 'step', run: 'run', hop: 'boing', drive: 'engine', fly: 'whoosh', slide: 'slide', roll: 'slide', swim: 'swim', enter: 'whoosh', exit: 'whoosh', jump: 'boing', spin: 'spin', sway: '', shake: 'rattle', nod: 'tick', refuse: 'tick', wave: 'chirp', look: 'tick',
      lean: '', dance: 'dance', talk: 'talk', sit: 'sit', bounce: 'boing', float: 'shimmer', flap: 'flap', stretch: 'yawn', eat: 'munch', blow: 'wind', sneeze: 'sneeze', laugh: 'giggle', sad: 'aww', startle: 'gasp', cheer: 'cheer', sleep: 'snore', hold: '', fall: 'fall',
      grow: 'grow', shrink: 'shrink', appear: 'pop', vanish: 'poof', glow: 'shimmer', melt: 'melt', gray: 'aww', color: 'magic',
    };
    const FX_CUES = { rain: 'rain', wind: 'wind', lightning: 'thunder', fireworks: 'firework', fire: 'crackle', rainbow: 'magic', bubbles: 'blip' };
    function cueFor(S, b, T) {
      let name = b.action === 'enter' || b.action === 'exit' ? (T.wheels ? 'engine' : 'whoosh') : CUES[b.action];
      if (b.amount === 'small' && (name === 'snore' || name === 'fall')) name = 'sit'; // 闭上眼睛、慢慢躺下：没有呼噜，也不摔
      if (b.action === 'talk') name = T && T.wheels ? 'honk' : 'talk';
      if (name) S.cues.push({ t: b.start, d: b.seconds, name, n: b.times || 0, k: AMOUNT[b.amount] || 1, v: T ? T.i : 0 });
    }

    /* 字幕：一段话切成几句，按字数分时间 */
    function timeCaptions(lines, seconds) {
      if (!lines.length) return [];
      if (lines[0].text) return lines.map((c) => ({ text: c.text, t0: c.start, t1: c.start + c.seconds })); // 已经定好了每句几秒
      const n = lines.map((s) => s.length + 5), sum = n.reduce((a, b) => a + b, 0);
      let t = 0.35;
      return lines.map((text, i) => { const d = ((seconds - 0.6) * n[i]) / sum, c = { text, t0: t, t1: t + d }; t += d; return c; });
    }
    function captionsFrom(text, seconds, names) { // 原文太长时，挑装得下的几句，不改写
      const all = String(text || '').replace(/\s+/g, '').match(/[^。！？!?…]+[。！？!?…]*[”’」』]*/g) || [], room = seconds * 5.2;
      if (all.join('').length <= room) return all;
      const rank = all.map((s, i) => ({ s, i, v: (i === 0 ? 2 : 0) + (i === all.length - 1 ? 1.2 : 0) + (names || []).filter((n) => s.includes(n)).length + (/[！!“「]/.test(s) ? 0.6 : 0) - s.length / 40 })).sort((a, b) => b.v - a.v);
      const keep = []; let used = 0;
      for (const r of rank) if (used + r.s.length <= room || !keep.length) { keep.push(r); used += r.s.length; }
      return keep.sort((a, b) => a.i - b.i).map((r) => (r.s.length > 34 ? r.s.slice(0, 33).replace(/[，、：；][^，、：；]*$/, '') + '……' : r.s));
    }

    /* 整部片子：片头 + 各段 + 片尾 */
    function compileFilm(film) {
      const ends = film.bookends !== false, F = { film, pre: ends ? PRE : 0, post: ends ? POST : 0, shots: [], cues: [] };
      let t = F.pre;
      film.shots.forEach((seg, i) => {
        const S = compileShot(seg, seg.sceneData);
        S.t0 = t; S.id = seg.segmentId; S.dusk = !i || F.shots[i - 1].mood !== 'night'; S.turn = i || ends ? seg.transition || 'fade' : 'cut'; S.D = i ? min(TURN[S.turn] || 0, S.seconds * 0.4) : 0;
        t += S.seconds; F.shots.push(S);
        for (const c of S.cues) F.cues.push(Object.assign({}, c, { t: c.t + S.t0 }));
        if (i && S.turn !== 'cut') F.cues.push({ t: S.t0 - S.D * 0.4, d: S.D, name: S.turn === 'page' ? 'page' : 'whoosh', n: 0, k: 0.5 });
      });
      F.end = t; F.total = t + F.post;
      if (ends) F.cues.push({ t: F.pre - 0.9, d: 1.3, name: 'curtain', k: 1 }, { t: F.end - 0.1, d: 1.2, name: 'curtain', k: 1 }, { t: F.end + 0.9, d: 1, name: 'fanfare', k: 1 });
      F.cues.sort((a, b) => a.t - b.t);
      return F;
    }

    /* ───────────── 4. 演戏 ───────────── */
    /* 跳一下：先蹲、再腾空、落地压扁。返回离地高度 y（0~1）和形变 s（负=压扁，正=拉长） */
    function hopCurve(f, a = 0.24, b = 0.76) {
      if (f < a) return { y: 0, s: -0.17 * sin(PI * pow(f / a, 1.4)) };
      if (f < b) { const q = (f - a) / (b - a); return { y: 4 * q * (1 - q), s: 0.11 * pow(1 - 2 * q, 2) }; }
      const q = (f - b) / (1 - b); return { y: 0, s: -0.2 * sin(PI * q) * (1 - q * 0.7) };
    }
    const squash = (p, s) => { p.sy *= 1 + s; p.sx *= 1 - s * 0.62; };
    const turnJoint = (p, id, v) => { p.j[id] = (p.j[id] || 0) + v; };
    const head = (p, T, v, soft = 0.4) => { if (T.joints.head) turnJoint(p, 'head', v); else p.lean += v * soft; };
    const arms = (p, T, v, swing = 0) => T.arms.concat(T.wings).forEach((J, i) => turnJoint(p, J.id, J.up * v + swing * (i % 2 ? -1 : 1)));
    const jumpRoom = (S, T, k) => min(max(T.H * 0.42, S.frame.h * 0.2) * k, max(T.H * 0.12, (T.a.box[1] - S.frame.T) * 0.9 + T.H * 0.12), S.frame.h * 0.4);

    const ACTS = {
      jump(p, u, b, T, t, q, S) {
        const n = b.n || 1, i = min(n - 1, floor(u * n)), h = hopCurve(u * n - i);
        p.lift += h.y * jumpRoom(S, T, b.k); squash(p, h.s); arms(p, T, 0.42 * h.y); p.rot += (i % 2 ? -1 : 1) * h.y * 0.05 * (n > 1); p.mouth += h.y * 0.5; head(p, T, -0.06 * T.art * h.y);
      },
      bounce(p, u, b, T, t, q, S) {
        const n = b.n || max(2, round(((b.t1 - b.t0) / 0.46) * b.pace)), i = min(n - 1, floor(u * n)), h = hopCurve(u * n - i, 0.2, 0.8);
        p.lift += h.y * jumpRoom(S, T, b.k) * 0.42; squash(p, h.s * 0.8); p.rot += (i % 2 ? -1 : 1) * h.y * 0.045; arms(p, T, 0.35 * h.y);
      },
      cheer(p, u, b, T, t, q, S) {
        const n = b.n || max(2, round(((b.t1 - b.t0) / 0.56) * b.pace)), i = min(n - 1, floor(u * n)), h = hopCurve(u * n - i, 0.2, 0.8), w = env(u, 0.12, 0.15);
        p.lift += h.y * jumpRoom(S, T, b.k) * 0.5; squash(p, h.s); p.rot += (i % 2 ? -1 : 1) * h.y * 0.07; arms(p, T, w * 0.4 + 0.2 * sin(t * 15) * w); p.mouth += w * 0.8; p.blink = max(p.blink, h.y > 0.35 ? 1 : 0); p.grin = 1;
      },
      dance(p, u, b, T, t) { // 左一步、右一步，跳到后面转一圈
        const n = b.n > 1 ? b.n * 2 : max(4, 2 * round((b.t1 - b.t0) * 1.15 * b.pace)), s = sin(PI * n * u), up = abs(cos(PI * n * u)), w = env(u, 0.08, 0.1) * min(1.25, b.k), turn = unit(u, 0.6, 0.86);
        p.x += s * T.W * 0.1 * w; p.rot += s * 0.1 * w; p.bend -= s * 0.05 * w; p.lift += (1 - up) * T.H * 0.075 * w; squash(p, (0.5 - up) * 0.09 * w); arms(p, T, 0.34 * w, s * 0.42 * w); head(p, T, -s * 0.09 * w);
        if (T.living && !T.wheels) p.turn += TAU * inOut(turn); else p.rot += bell(turn) * 0.18 * w;
        p.mouth += 0.5 * w; p.grin = 1; p.blink = max(p.blink, bell(turn));
      },
      talk(p, u, b, T, t) { // 说话：一个字一个字地往外蹦，车是按两下喇叭
        const w = env(u, 0.1, 0.14), k = b.k;
        if (T.wheels) { const n = b.n > 1 ? b.n : 2, s = bell(min(1, ((u * n) % 1) / 0.5)) * (u < 1); squash(p, -0.1 * s * k); p.lift += s * T.H * 0.04 * k; p.rot -= s * 0.03 * T.art; p.glow = max(p.glow, s * 0.4); p.mouth += s; return; }
        const f = t * 5.2, v = abs(sin(PI * f)) * (hash(floor(f) * 1.7 + b.seed) > 0.18 ? 0.6 + 0.4 * hash(floor(f) + b.seed) : 0.1) * w, loud = k > 1.2 ? 1 : 0;
        p.mouth += v * (loud ? 1.2 : 0.9); squash(p, v * 0.045 * k); p.lift += v * T.H * 0.02 * k; p.lean += (0.03 + 0.07 * loud) * w * T.art; head(p, T, (sin(t * 3.1 + b.seed) * 0.06 - 0.04 * loud + v * 0.03) * w * T.art); p.rot += sin(t * 2.3 + b.seed) * 0.018 * w * k; arms(p, T, (0.14 + 0.2 * loud) * w, sin(t * 3.7) * 0.2 * w); p.blink = max(p.blink, loud * 0.5 * w);
      },
      sit(p, u, b, T, t, q) { const w = ss(u / 0.5) * q, plop = bell(unit(u, 0.42, 0.78)) * q; p.sy *= 1 - (0.2 * w + 0.07 * plop) * min(1.2, b.k); p.sx *= 1 + (0.07 * w + 0.05 * plop) * min(1.2, b.k); arms(p, T, -0.12 * w + 0.3 * plop); head(p, T, 0.05 * plop * T.art); },
      spin(p, u, b, T, t, q, S) {
        const a = TAU * (b.n || (b.k > 1.2 ? 2 : 1)) * inOut(u);
        if (T.living) { p.turn += a; p.lift += bell(u) * T.H * 0.07; p.sy *= 1 + 0.05 * bell(u); arms(p, T, 0.5 * bell(u)); } else p.spin += a;
      },
      sway(p, u, b, T) {
        const w = env(u, 0.18, 0.24) * b.k, c = b.n || max(1, round(((b.t1 - b.t0) / 0.95) * b.pace));
        p.rot += sin(TAU * c * u) * 0.085 * w; p.bend += sin(TAU * c * u - 0.7) * 0.06 * w; arms(p, T, 0.15 * w, sin(TAU * c * u) * 0.22 * w); head(p, T, sin(TAU * c * u - 0.9) * 0.06 * w);
      },
      shake(p, u, b, T, t) {
        const w = env(u, 0.08, 0.3) * b.k; p.x += sin(t * 88) * T.W * 0.013 * w; p.rot += sin(t * 73 + 1) * 0.014 * w; p.sy *= 1 - 0.035 * w; p.blink = max(p.blink, 0.75 * w); p.mouth += 0.3 * w;
      },
      nod(p, u, b, T) { const a = (0.5 - 0.5 * cos(TAU * (b.n || 2) * u)) * b.k; head(p, T, a * 0.2 * T.art); p.bend += a * 0.05 * T.art; squash(p, -0.035 * a); },
      refuse(p, u, b, T) { const a = sin(TAU * (b.n || 3) * u) * env(u, 0.1, 0.15) * b.k; head(p, T, a * 0.13, 0.5); p.x += a * T.W * 0.012; p.blink = max(p.blink, 0.6 * env(u, 0.15, 0.2)); arms(p, T, 0, -a * 0.2); },
      wave(p, u, b, T, t) {
        const w = env(u, 0.16, 0.2), s = sin(TAU * (b.n || max(2, round((b.t1 - b.t0) * 2.1 * b.pace))) * u) * w;
        if (T.top) { turnJoint(p, T.top.id, T.top.up * (T.top.ey < -0.35 ? 0.06 : 0.75) * w + s * 0.36 * b.k); head(p, T, s * 0.03 + 0.05 * w); p.rot += s * 0.012; } else { p.rot += s * 0.075 * b.k; p.lift += abs(s) * T.H * 0.04; }
        p.mouth += w * 0.45;
      },
      look(p, u, b, T) {
        const v = u < 0.45 ? -ss(u / 0.14) : u < 0.86 ? lerp(-1, 1, ss((u - 0.45) / 0.16)) : 1 - ss((u - 0.86) / 0.14);
        head(p, T, v * 0.13 * b.k, 0.5); p.lean += v * 0.035 * b.k; p.x += v * T.W * 0.015; p.sy *= 1 + 0.02 * env(u, 0.12, 0.12); p.wide = max(p.wide, 0.6 * env(u, 0.12, 0.12));
      },
      lean(p, u, b, T) { const w = env(u, 0.3, 0.3) * b.k * (b.dir || 1) * p.face; p.bend += w * 0.13; p.lean += w * 0.05; head(p, T, w * 0.1); p.sy *= 1 - 0.02 * abs(w); },
      float(p, u, b, T, t) { const w = env(u, 0.32, 0.32) * b.k; p.lift += w * min(T.H * 0.3, 90) + sin(t * 2.6) * 6 * w; p.rot += sin(t * 1.9) * 0.055 * w; T.wings.forEach((J) => turnJoint(p, J.id, J.up * sin(t * 11) * 0.35 * w)); },
      flap(p, u, b, T, t) {
        const w = env(u, 0.14, 0.2), s = sin(t * TAU * 3.1 * b.pace), J = T.wings.length ? T.wings : T.arms;
        J.forEach((j) => turnJoint(p, j.id, j.up * s * 0.5 * w)); if (!J.length) { p.sx *= 1 + s * 0.06 * w; p.sy *= 1 - s * 0.04 * w; }
        p.lift += w * T.H * 0.13 * b.k - s * T.H * 0.03 * w;
      },
      stretch(p, u, b, T) { const w = env(u, 0.42, 0.24) * b.k; p.sy *= 1 + 0.12 * w; p.sx *= 1 - 0.05 * w; arms(p, T, 0.5 * w); head(p, T, -0.1 * T.art * w); p.blink = max(p.blink, w); p.mouth += w * 0.9; },
      eat(p, u, b, T, t) { const w = env(u, 0.18, 0.16), n = b.n || max(3, round((b.t1 - b.t0) * 3)), s = abs(sin(PI * n * u)); p.lean += 0.05 * w * T.art; head(p, T, (0.07 + 0.05 * s) * w * T.art); p.mouth += s * w; squash(p, -0.035 * s * w); p.blink = max(p.blink, 0.35 * w); arms(p, T, 0.18 * s * w); },
      blow(p, u, b, T, t) {
        const a = ss(u / 0.32) * (1 - ss((u - 0.32) / 0.08)), o = ss((u - 0.32) / 0.1) * (1 - ss((u - 0.86) / 0.14));
        p.sx *= 1 + 0.07 * a - 0.03 * o; p.sy *= 1 + 0.05 * a - 0.02 * o; p.lean += (-0.05 * a + 0.09 * o) * T.art; head(p, T, (-0.08 * a + 0.1 * o) * T.art); p.mouth += o * (0.8 + 0.2 * sin(t * 30)); p.blink = max(p.blink, 0.5 * o); p.x += sin(t * 60) * 1.4 * o;
      },
      sneeze(p, u, b, T, t) { // 啊——啊——嚏！
        const a = 0.55 * bell(u / 0.27) * (u < 0.27) + ss((u - 0.27) / 0.24) * (1 - ss((u - 0.54) / 0.035)), s = u > 0.54 ? pow(1 - (u - 0.54) / 0.46, 2.2) * cos((u - 0.565) * 26) : 0, k = b.k;
        p.lean += (-0.1 * a + 0.17 * s) * T.art * k; head(p, T, (-0.16 * a + 0.24 * s) * T.art * k); squash(p, 0.075 * a * k - 0.13 * s * k); p.lift += max(0, s) * T.H * 0.03 * k; p.mouth += a * 0.9 + (u > 0.54 ? pow(1 - (u - 0.54) / 0.46, 0.7) * 1.1 : 0); p.blink = max(p.blink, a, u > 0.52 && u < 0.86 ? 1 : 0); arms(p, T, 0.4 * a + 0.5 * max(0, s)); p.x += sin(t * 70) * 1.6 * a;
      },
      laugh(p, u, b, T, t) { const w = env(u, 0.12, 0.2) * b.k, s = sin(t * TAU * 2.5 * b.pace), a = abs(s); p.lift += a * T.H * 0.03 * w; squash(p, (a - 0.5) * 0.07 * w); p.lean -= 0.04 * w * T.art; head(p, T, (-0.08 + 0.05 * s) * T.art * w); p.mouth += w * (0.45 + 0.55 * a); p.blink = max(p.blink, 0.95 * min(1, w)); p.grin = 1; arms(p, T, 0.2 * w, s * 0.12 * w); p.rot += sin(t * 5) * 0.02 * w; },
      sad(p, u, b, T, t, q) { const w = ss(u / 0.4) * q * min(1.2, b.k); squash(p, -0.06 * w); p.bend += 0.055 * T.art * w; head(p, T, 0.17 * T.art * w); p.blink = max(p.blink, 0.5 * w); arms(p, T, -0.18 * w); p.sy *= 1 + 0.012 * sin(t * 2) * w; p.calm = max(p.calm, 0.7 * w); },
      startle(p, u, b, T, t, q, S) {
        const j = bell(u / 0.4) * (u < 0.4), w = env(u, 0.06, 0.3);
        p.lift += j * jumpRoom(S, T, b.k) * 0.55; squash(p, 0.13 * bell(u / 0.34) * (u < 0.34) - 0.1 * bell((u - 0.38) / 0.16) * (u > 0.38 && u < 0.54)); arms(p, T, 0.45 * w); p.mouth += w; p.wide = max(p.wide, w); head(p, T, -0.1 * T.art * w); if (u > 0.5) p.x += sin(t * 80) * 1.8 * (1 - u) * 2;
      },
      sleep(p, u, b, T, t, q) { const w = ss(u / 0.3 + (u >= 1)) * q; p.blink = max(p.blink, w); p.sy *= 1 + (0.024 * sin(t * 2.3) - 0.02) * w; p.sx *= 1 - 0.01 * sin(t * 2.3) * w; head(p, T, (0.13 + 0.03 * sin(t * 2.3)) * T.art * w); p.rot += 0.035 * T.art * w; p.calm = max(p.calm, w); },
      hold(p, u, b) { p.calm = max(p.calm, env(u, 0.12, 0.12)); },
      fall(p, u, b, T, t, q) { const a = (b.k < 1 ? ss(u) : drop(min(1, u / 0.72))) * q * (T.wheels ? 0.42 : T.living ? 1.25 : 1.35); p.rot += a * T.art * p.face; p.lift += bell(u / 0.3) * (u < 0.3) * T.H * 0.1 * (b.k >= 1); p.blink = max(p.blink, u > 0.3 && b.k >= 1 ? q : 0); arms(p, T, 0.6 * bell(u)); p.calm = max(p.calm, 0.6 * q); },
      glow(p, u, b) { const w = env(u, 0.3, 0.35) * min(1.2, b.k); p.glow = max(p.glow, w); p.scale *= 1 + 0.045 * w; },
    };

    /* 换地方：每种走法有自己的步子，脚落地时不往前滑 */
    function travel(p, S, T, t) {
      const m = lastOf(T.moves, t);
      if (!m) { p.x += T.start.x; p.y += T.start.y; return; }
      const u = unit(t, m.t0, m.t1), dur = m.t1 - m.t0, dir = m.dir, going = u < 1, w = env(u, 0.12, 0.14), fwd = dir * p.face; // fwd：换算成原画里的左右
      let q = lerp(u, ss(u), m.ease === undefined ? 0.7 : m.ease), rise = 0; // ease：0 匀速，1 先慢后快再慢慢停
      if (m.style === 'walk' || m.style === 'run' || m.style === 'hop') {
        const run = m.style === 'run', hop = m.style === 'hop';
        if (T.legs && !hop) { // 原画里腿可能本来就张着：先收回到垂直，再前后摆
          const L = T.legs[0].len, th = run ? 0.76 : 0.62, n = clamp(round(m.dist / (2 * L * sin(th))), 2, round(dur * (run ? 6 : 4.4) * m.pace) + 1), ph = q * n * PI, a = (asinWave(ph) * th) * min(1, w * 1.6);
          T.legs.forEach((J, i) => turnJoint(p, J.id, clamp(atan2(J.ex, J.ey), -0.9, 0.9) * 0.8 * min(1, w * 1.6) + (i ? a : -a) * fwd)); p.lift += abs(sin(ph)) * T.H * (run ? 0.05 : 0.02) * w; p.rot += sin(ph) * 0.014 * w; p.lean += (run ? 0.09 : 0.03) * w * fwd; arms(p, T, 0, asinWave(ph) * 0.24 * w); head(p, T, sin(ph * 2) * 0.02 * w);
        } else {
          const n = m.n || clamp(round(m.dist / (T.W * (hop ? 0.6 : run ? 0.52 : 0.36))), 2, max(2, round(dur * (hop ? 2.3 : run ? 4.2 : 3) * m.pace))), v = min(q * n, n - 1e-6), i = floor(v), f = v - i, h = hop ? hopCurve(f, 0.2, 0.82) : { y: sin(PI * f), s: -0.05 * pow(abs(1 - 2 * f), 3) };
          if (going) { q = (i + (hop ? ss((f - 0.18) / 0.64) : ss(f * 1.12 - 0.06))) / n; p.lift += h.y * T.H * (hop ? 0.2 * m.k : run ? 0.09 : 0.05); squash(p, h.s); p.rot += (i % 2 ? 1 : -1) * h.y * (hop ? 0.03 : run ? 0.045 : 0.06); p.lean += (run ? 0.1 : 0.04) * w * fwd; arms(p, T, hop ? 0.5 * h.y : 0, hop ? 0 : (i % 2 ? 1 : -1) * h.y * 0.3); }
        }
      } else if (m.style === 'drive') {
        const go = inOut(unit(u, 0.1, 0.94)), acc = bell(unit(u, 0.08, 0.5)), brk = u > 0.7 ? bell(unit(u, 0.7, 1)) : 0;
        q = u < 1 ? go - 0.022 * bell(u / 0.16) * (u < 0.16) + 0.012 * brk : 1;
        if (going) { p.rot += dir * (-0.055 * acc + 0.05 * brk) * m.k; const v = acc + 0.3; p.lift += abs(noise(t * 13, T.seed)) * 3.2 * v * m.pace; squash(p, -0.05 * acc + 0.035 * noise(t * 9, T.seed + 2)); p.speed = v; }
        if (S.ground) p.rot += atan2(pathY(S.ground, T.fx + lerp(m.p0.x, m.p1.x, q) + 30) - pathY(S.ground, T.fx + lerp(m.p0.x, m.p1.x, q) - 30), 60) - atan2(pathY(S.ground, T.fx + 30) - pathY(S.ground, T.fx - 30), 60);
      } else if (m.style === 'fly') {
        q = inOut(lerp(u, ss(u), 0.4)); rise = bell(u) * min(70, 24 + m.dist * 0.12); p.rot += dir * 0.13 * bell(u); T.wings.forEach((J) => turnJoint(p, J.id, J.up * sin(t * TAU * 3.4) * 0.5 * (0.3 + 0.7 * w))); if (!T.wings.length) arms(p, T, 0.5 * w); p.lift += sin(t * 5) * 5 * w; p.lean += 0.05 * w * fwd;
      } else if (m.style === 'swim') { // 身子一扭一扭往前游
        q = inOut(lerp(u, ss(u), 0.3)); const s = sin(t * 6.4); rise = bell(u) * 16; p.lift += sin(t * 3.1) * 9 * w; p.rot += dir * 0.12 * w + s * 0.06 * w; p.bend += sin(t * 6.4 - 0.9) * 0.1 * w * fwd; arms(p, T, 0.45 * w, s * 0.4 * w); if (T.legs) T.legs.forEach((J, i) => turnJoint(p, J.id, sin(t * 12 + i * PI) * 0.24 * w)); p.sx *= 1 + 0.03 * s * w;
      } else if (m.style === 'rise') { q = m.p1.y > m.p0.y ? drop(u) : inOut(u); p.rot += sin(t * 2.4) * 0.03 * w; } else if (m.style === 'blow') { // 被风卷走：打着旋、忽高忽低
        q = pow(u, 1.35); rise = sin(u * PI * 2.4) * 34 * (1 - u * 0.4); p.spin += sin(u * PI * 3) * 0.32 * (0.4 + u) + (T.a.kind === 'cloth' ? 0 : u * u * 2.4); p.flutter = 1 + 1.6 * w;
      } else if (m.style === 'drop') { q = 1; p.y += (m.p0.y - m.p1.y) * (1 - drop(u)); squash(p, -0.16 * bell(unit(u, 0.36, 0.5)) + 0.08 * (u < 0.34)); p.x += m.p1.x; p.y += m.p1.y; return; }
      else if (m.style === 'roll') { q = inOut(u); p.spin += (dir * m.dist * q) / (T.H * 0.5); p.lift += abs(sin(u * PI * 3)) * T.H * 0.05 * w; } else { q = out(lerp(u, ss(u), 0.3)); p.rot += dir * -0.05 * w; } // slide
      const land = u >= 1 ? pow(max(0, 1 - (t - m.t1) / 0.42), 2) : 0; // 停下来晃一下，不会硬停
      if (land && T.living) { p.lean += fwd * 0.045 * land * cos((t - m.t1) * 17); squash(p, -0.04 * land * cos((t - m.t1) * 15)); }
      p.x += lerp(m.p0.x, m.p1.x, q); p.y += (S.ground && !T.hang && abs(m.p1.x - m.p0.x) > 1 && m.style !== 'fly' && m.style !== 'swim' ? pathY(S.ground, T.fx + lerp(m.p0.x, m.p1.x, q)) - pathY(S.ground, T.fx) : lerp(m.p0.y, m.p1.y, q)) - rise;
      if (going) p.busy = 1;
    }
    const asinWave = (x) => (2 / PI) * Math.asin(sin(x) * 0.985); // 接近三角波：脚着地那半步匀速往后

    /* 没有动作时也不能像定住：呼吸、眨眼、偶尔动一动 */
    function idle(p, S, T, t) {
      const a = 1 - p.calm, f = a * (1 - 0.65 * p.busy), s = T.seed;
      if (!T.living) { for (const J of T.soft) turnJoint(p, J.id, sin(t * 1.5 + s) * 0.1 * a); if (T.hang && T.a.kind !== 'burst') { p.lift += sin(t * 1.7 + s) * 4 * a; } return; }
      squash(p, 0.0115 * sin((t * TAU) / 2.9 + s) * a);
      if (T.wheels) { p.lift += abs(sin(t * 21 + s)) * 1.1 * a; p.rot += sin(t * 1.4 + s) * 0.006 * a; } else head(p, T, 0.022 * sin((t * TAU) / 3.7 + s) * f, 0.3);
      if (T.hang) { p.lift += sin((t * TAU) / 2.5 + s) * 6 * a; p.rot += sin((t * TAU) / 3.3 + s) * 0.022 * a; T.wings.forEach((J) => turnJoint(p, J.id, J.up * sin(t * 13 + s) * 0.3 * f)); }
      for (const J of T.soft) turnJoint(p, J.id, sin((t * TAU) / (1.7 + hash(s + J.len) * 0.9) + s + J.len) * min(J.lim, J.id === 'tail' ? 0.15 : 0.075) * a);
      if (T.arms.length && !T.wheels) arms(p, T, 0.035 * sin((t * TAU) / 2.9 + s + 0.6) * f);
      const n = floor(t / 2.7 + s), g = t / 2.7 + s - n, r = hash(n * 3.3 + s), q = g < 0.055 ? bell(g / 0.055) : r > 0.7 && g > 0.07 && g < 0.125 ? bell((g - 0.07) / 0.055) : 0; // 眨眼，有时连眨两下
      p.blink = max(p.blink, q * (1 - p.wide));
      if (!p.busy && r < 0.62) { const w = bell(unit(g, 0.3, 0.72)) * f; if (r < 0.22) { p.lift += abs(sin(unit(g, 0.3, 0.72) * PI * 2)) * T.H * 0.035 * a; p.rot += sin(unit(g, 0.3, 0.72) * TAU) * 0.018 * a; } else if (r < 0.42) { head(p, T, 0.07 * w * (r < 0.32 ? 1 : -1), 0.25); } else p.lean += 0.02 * w * (r < 0.52 ? 1 : -1); }
    }

    const channel = (list, t, v) => { for (const c of list) { if (t < c.t0) break; v = lerp(v, c.v, unit(t, c.t0, c.t1)); } return v; };
    function poseOf(S, T, t) {
      const p = { x: 0, y: 0, lift: 0, rot: 0, spin: 0, turn: 0, sx: 1, sy: 1, scale: 1, bend: 0, lean: 0, j: {}, blink: 0, grin: 0, wide: 0, mouth: 0, alpha: 1, gray: 0, glow: 0, melt: 0, reveal: 2, face: 1, busy: 0, calm: 0, flutter: 1, speed: 0 };
      const f = lastOf(T.turns, t);
      if (f) { const k = ss((t - f.t0) / 0.24), from = lookAt(T, f.t0 - 1e-4) === f.v ? f.v : -f.v, c = lerp(from, f.v, k); p.face = f.v; p.flip = abs(c) < 0.1 ? 0.1 * (sign(c) || 1) : c; } else p.flip = 1;
      travel(p, S, T, t);
      for (let i = 0; i < T.acts.length; i++) {
        const b = T.acts[i]; if (t < b.t0) break;
        let q = 1;
        if (t > b.t1) { if (!STICKY[b.fn]) continue; const nx = T.acts.slice(i + 1).concat(T.moves).filter((o) => o.t0 >= b.t1 - 0.05).map((o) => o.t0); q = nx.length ? 1 - ss((t - min(...nx)) / 0.32) : 1; if (q <= 0) continue; } else p.busy = 1;
        ACTS[b.fn](p, progress(b, t), b, T, t, q, S);
      }
      for (const c of T.size) if (t >= c.t0) { const u = unit(t, c.t0, c.t1), i = T.size.indexOf(c), v0 = i ? T.size[i - 1].v : 1; p.scale = (i ? p.scale / 1 : p.scale) * 1; p.scale = lerp(v0, c.v, ss(u)) * (1 + sin(u * PI * 5) * 0.07 * (1 - u)); p.sy *= 1 + sin(u * PI * 5 + 0.8) * 0.05 * (1 - u); }
      p.gray = channel(T.tone, t, T.gray0 || 0); p.melt = channel(T.melt, t, 0);
      if (T.a.hue) { p.hued = max(T.tone.length && !T.tone[T.tone.length - 1].v ? 1 - p.gray : 0, S.page.length ? pagePose(S, t).wash : 0); p.gray = 0; } // 原画里本来就是灰的，变回彩色要上色
      const v = channel(T.show, t, T.first === 0 ? 0 : 1);
      if (v < 1) {
        if (T.a.kind === 'burst') p.reveal = v * 1.15; else { const c = lastOf(T.show, t), k = c && c.v ? back(unit(t, c.t0, c.t1)) : v; p.scale *= max(0.001, k); p.alpha = min(1, v * 3); if (c && !c.v) { p.spin += (1 - v) * 0.9; p.lift += (1 - v) * T.H * 0.12; } }
      }
      idle(p, S, T, t);
      if (S.tweak) S.tweak(T.id, p, t);
      return p;
    }
    /* 带上跟随的部分：尾巴、围巾、头发顺着速度甩；挂在别人身上的跟着走 */
    function actorPose(S, T, t) {
      const key = T.id + '@' + round(t * 240); let p = S.cache.get(key); if (p) return p;
      p = poseOf(S, T, t);
      if (T.soft.length || T.a.kind === 'cloth') {
        const o = poseOf(S, T, t - 0.08), vx = clamp((p.x - o.x) / 0.08, -900, 900), vy = clamp((p.y - p.lift - o.y + o.lift) / 0.08, -900, 900), wind = gust(S, t);
        for (const J of T.soft) turnJoint(p, J.id, clamp((J.ex * -vy - J.ey * -(vx * p.face) - J.ey * 260 * wind * p.face) * 0.0011, -J.lim, J.lim));
        p.flutter *= 1 + hypot(vx, vy) / 420 + wind;
      }
      const host = T.a.attach && S.tracks[T.a.attach];
      if (host) { const h = actorPose(S, host, t); p.x += h.x; p.y += h.y; p.lift += h.lift; p.alpha *= h.alpha; p.flutter *= 1 + h.speed; }
      const from = T.a.born && !T.moves.length && S.tracks[T.a.born];
      if (from) { const h = actorPose(S, from, t); p.alpha *= h.alpha * (1 - ss(unit(hypot(h.x, h.y), 50, 160))); } // 从谁嘴里喷出来的，那个角色一走开就散掉
      if (S.cache.size > 900) S.cache.clear();
      S.cache.set(key, p); return p;
    }
    const gust = (S, t) => S.fx.reduce((v, f) => (f.type === 'wind' ? max(v, env(unit(t, f.t0, f.t0 + f.d), 0.2, 0.25) * +(t > f.t0 && t < f.t0 + f.d)) : v), 0);

    /* 身上的一点此刻在画面的哪里 */
    function pointOn(T, p, x, y) {
      const h = (T.fy - y) / T.H; x += (p.bend * h * abs(h) + p.lean * h) * T.H;
      const X = (x - T.px) * p.scale * p.sx * p.flip * (cos(p.turn) || 0.01), Y = (y - T.py) * p.scale * p.sy, c = cos(p.rot), s = sin(p.rot);
      return [T.px + X * c - Y * s + p.x, T.py + X * s + Y * c + p.y - p.lift];
    }
    /* 效果该贴在哪：角色、一组小动物，或者整个画面 */
    function anchorAt(S, at, t) {
      const T = S.tracks[at], V = S.frame;
      if (!T) { const g = S.groups[at]; if (g) { const c = g.at.reduce((a, q) => [a[0] + q[0] / g.at.length, a[1] + q[1] / g.at.length], [0, 0]); return { x: c[0], y: c[1], w: g.r * 2.4, h: g.r * 2, foot: c[1] + g.r, top: c[1] - g.r, mouth: c, dir: 1 }; } return { x: V.x, y: V.y, w: V.w * 0.7, h: V.h * 0.6, foot: V.B - V.h * 0.12, top: V.T + V.h * 0.2, mouth: [V.x, V.y], dir: 1, whole: true }; }
      const p = actorPose(S, T, t), c = pointOn(T, p, T.cx, T.cy), m = T.a.mouth || [T.cx + T.art * T.W * 0.2, T.a.box[1] + T.H * 0.35], hd = pointOn(T, p, T.joints.head ? (T.a.joints.find((j) => j.id === 'head').b[0]) : T.cx, T.a.box[1]);
      return { x: c[0], y: c[1], w: T.W * p.scale, h: T.a.box[3] * p.scale, foot: T.fy + p.y, top: hd[1], hx: hd[0], mouth: pointOn(T, p, m[0], m[1]), dir: T.art * p.face, vis: p.alpha };
    }

    /* 离场了没有：0 还在，1 已经走了。镜头跟着的人走了，就退回来拍留下的人 */
    const away = (T, t) => T.moves.reduce((v, m) => (t < m.t0 ? v : m.act === 'exit' || /^out-/.test(m.to || '') ? ss(unit(t, m.t1, m.t1 + 0.8)) : v * (1 - ss(unit(t, m.t0, m.t0 + 0.8)))), 0);
    /* 镜头 */
    function cameraAt(S, t, upto = 1e9) {
      const V = S.frame, u = clamp(t / S.seconds, 0, 1.2);
      let c = { x: V.x, y: V.y, w: V.w }, first = true;
      const around = (w, tt) => { // 没说推近谁：正在演的几位都留在画面里，装不下就少推一点
        const e = [0, 0, 0, 0];
        for (let i = 0; i < 4; i++) {
          const q = clamp(tt - i * 0.14, 0, S.seconds), spots = S.stars.map((T) => { const p = actorPose(S, T, q), [bx, by, bw] = T.a.box; return [clamp(bx + p.x, V.L, V.R), clamp(bx + bw + p.x, V.L, V.R), clamp(by + p.y, V.T, V.B), clamp(T.fy + p.y, V.T, V.B)]; });
          for (let j = 0; j < 4; j++) e[j] += (j % 2 ? max : min)(...spots.map((s) => s[j])) / 4;
        }
        return { x: (e[0] + e[1]) / 2, y: (e[2] + e[3]) / 2, w: min(V.w, max(w, (e[1] - e[0]) * 1.08, ((e[3] - e[2]) * 1.12 * 16) / 9)) };
      };
      const near = (id, k, tt) => {
        if (!id && S.page.length) return { x: V.x, y: V.y, w: V.w / (1 + 0.42 * k) }; // 有角色还粘在画上，不知道站在哪，就对着中间推
        if (!id && S.stars.length > 1) return around(V.w / (1 + 0.42 * k), tt);
        let w = V.w / (1 + 0.42 * k), x = 0, y = 0; const T = S.tracks[id] || (id ? null : S.tracks[S.lead]);
        if (T && !T.living) w = min(V.w, max(w, T.H * 1.55)); // 又高又大的东西，推近也别把头切掉
        if (T) { // 横着：慢小半拍追上去。竖着：只跟脚下的路，跳起来时镜头提前抬一点、放宽一点，不会跟着上蹿下跳
          const at = (q) => clamp(q, 0, S.seconds), up = T.fy - lerp(T.a.box[1], T.cy, 0.62); let lift = 0;
          for (let i = 0; i < 4; i++) x += clamp(anchorAt(S, T.id, at(tt - i * 0.14)).x, V.L, V.R) / 4;
          [1, 3, 5, 6, 5, 3, 1].forEach((v, i) => { const p = actorPose(S, T, at(tt + (i - 3) * 0.18)); y += (clamp(T.fy + p.y - up * p.scale, V.T, V.B) * v) / 24; lift += (p.lift * v) / 24; });
          const gone = away(T, tt); y = lerp(y - lift * 0.5, V.y, gone); x = lerp(x, V.x, gone); w = lerp(min(V.w, w + lift), V.w, gone);
        } else if (S.groups[id]) ({ x, y } = anchorAt(S, id, tt)); else { x = V.x; y = V.y; }
        return { x, y, w };
      };
      const lead = S.cam.findIndex((m) => !/still|shake/.test(m.move));
      S.cam.forEach((m, i) => {
        const hold = first && i === lead && /pull|left|right|up|down/.test(m.move); // 第一个镜头是拉远或平移：开头就停在起点等着，不会突然跳过去
        if (i >= upto || (t < m.t0 && !hold) || m.move === 'still' || m.move === 'shake') { if (m.move === 'still') first = false; return; }
        const q = ss(unit(t, m.t0, m.t1)), at = first && (m.move === 'pull' || /left|right|up|down/.test(m.move)), z = V.w / (1 + 0.3 * m.k), dx = m.move === 'left' ? -1 : m.move === 'right' ? 1 : 0, dy = m.move === 'up' ? -1 : m.move === 'down' ? 1 : 0;
        let a = c, b;
        if (m.move === 'push') b = near(m.target, m.k, t); else if (m.move === 'follow') { b = near(m.target, 0.55 * m.k, t); } else if (m.move === 'pull') { if (at) a = near(m.target, 1.15 * m.k, m.t0); b = { x: V.x, y: V.y, w: V.w }; } else { a = at ? { x: V.x - dx * V.w * 0.2, y: V.y - dy * V.h * 0.2, w: z } : c; b = { x: V.x + dx * V.w * 0.2, y: V.y + dy * V.h * 0.2, w: z }; }
        const k = m.move === 'follow' ? ss(unit(t, m.t0, m.t0 + min(0.9, (m.t1 - m.t0) * 0.4))) : q;
        c = { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: a.w * pow(b.w / a.w, k) }; first = false;
      });
      if (!S.cam.length) c.w *= 1 - 0.045 * ss(u); // 没写镜头时也极轻地往前走一点
      if (S.lens) c = S.lens(c, t) || c;
      const H = S.scene.h, over = AROUND - 10; c.w = min(c.w, 1000, (H * 16) / 9); const h = (c.w * 9) / 16; // 灯光、雨雪只铺满取景框，镜头最多探出去一点点
      c.x = clamp(c.x, max(0, V.L - over) + c.w / 2, min(1000, V.R + over) - c.w / 2); c.y = clamp(c.y, max(0, V.T - over) + h / 2, min(H, V.B + over) - h / 2);
      let k = 0; for (const m of S.cam) if (m.move === 'shake' && t >= m.t0 && t < m.t1) k = max(k, 7 * m.k * env(unit(t, m.t0, m.t1), 0.06, 0.6));
      for (const b of S.page) if (b.action === 'shake' && t >= b.start && t < b.start + b.seconds) k = max(k, 6 * env(unit(t, b.start, b.start + b.seconds), 0.06, 0.5));
      c.sx = k * noise(t * 19, 3); c.sy = k * noise(t * 19, 8); c.h = h;
      return c;
    }

    /* 整页动效：剧本点到的角色没有单独拆出来时，把动作换成整页的起伏 */
    function pagePose(S, t) {
      const P = { x: 0, y: 0, rot: 0, z: 1, gray: 0, wash: 0, glow: 0, sway: 0 };
      for (const b of S.page) {
        const u = unit(t, b.start, b.start + b.seconds), on = t >= b.start && t < b.start + b.seconds, k = AMOUNT[b.amount] || 1, w = on ? env(u, 0.25, 0.3) : 0;
        if (b.action === 'gray') P.gray = lerp(P.gray, 1, ss(u) * +(t >= b.start)); else if (b.action === 'color') { P.gray = lerp(t < b.start && !S.page.some((o) => o.action === 'gray') ? 1 : P.gray, 0, ss(u) * +(t >= b.start)); P.wash = max(P.wash, ss(u) * +(t >= b.start)); }
        if (!on) continue;
        if (/jump|bounce|cheer|hop|laugh|dance|flap|startle|sneeze/.test(b.action)) { const n = b.times > 1 ? b.times : max(1, round(b.seconds / 0.6)); P.y -= hopCurve((u * n) % 1).y * 9 * k; } else if (/talk|eat/.test(b.action)) P.y -= abs(sin(u * PI * max(2, round(b.seconds * 3)))) * 4 * k; else if (/spin|roll/.test(b.action)) P.rot += sin(u * TAU) * 0.03 * k; else if (/sway|float|wave|fly|refuse|nod|look|swim|sleep|stretch|blow/.test(b.action)) { P.rot += sin(u * TAU * 1.5) * 0.008 * w * k; P.sway = max(P.sway, w); } else if (/grow|lean|push|glow|appear/.test(b.action)) { P.z += 0.05 * w * k; P.glow = max(P.glow, w); } else if (/walk|run|drive|slide|enter|exit/.test(b.action)) { P.x += sin(u * PI) * (b.to === 'left' ? 10 : -10) * k; P.y -= abs(sin(u * PI * max(2, round(b.seconds * 3)))) * 2.5; } else if (/shrink|sad|fall|melt|sit|vanish/.test(b.action)) { P.z -= 0.02 * w; P.y += 5 * w; }
      }
      const V = S.frame, r = abs(P.rot); // 整页挪动、歪一歪的时候跟着放大一点点，四边不会露出来
      if (P.x || P.y || r) P.z = max(P.z, (V.w / 2 + abs(P.x) + (V.h / 2) * r) / min(V.x, 1000 - V.x), (V.h / 2 + abs(P.y) + (V.w / 2) * r) / min(V.y, S.scene.h - V.y));
      return P;
    }

    /* ───────────── 5. 画面 ───────────── */
    let gl, glc, prog, loc, vbo, lost = false, gen = 0, shadeTex; const grids = {}, used = [];
    const VERT = 'attribute vec2 p;attribute vec2 uv;attribute float s;uniform vec4 cam;varying vec2 v;varying vec2 w;varying float q;void main(){v=uv;w=p;q=s;gl_Position=vec4(p.x*cam.x+cam.z,p.y*cam.y+cam.w,0.,1.);}';
    const FRAG = 'precision mediump float;varying vec2 v;varying vec2 w;varying float q;uniform sampler2D tex;uniform vec4 tone;uniform vec4 hue;uniform vec4 burst;' +
      'void main(){vec4 c=texture2D(tex,v);float l=dot(c.rgb,vec3(.3,.59,.11));c.rgb=mix(c.rgb,vec3(l*.97,l*.98,l*1.02),tone.y);' + // tone：透明度、褪色、提亮、浸暗
      'c.rgb=mix(c.rgb,min(hue.rgb*(.34*c.a+l*.98),vec3(c.a)),hue.a);c.rgb=mix(c.rgb+tone.z*(c.a-c.rgb)*(c.rgb*2.6+vec3(.2,.16,.07)),vec3(.10,.13,.24)*c.a,tone.w);' +
      'if(burst.w>0.){float d=distance(w,burst.xy);c*=1.-smoothstep(burst.z-burst.w,burst.z,d);}' +
      'if(q<0.)c=vec4(vec3(.985,.965,.92)*(-q)+c.rgb*.06,c.a);else c.rgb*=q;gl_FragColor=c*tone.x;}';
    function glSetup() {
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog); gl.useProgram(prog);
      loc = {}; for (const k of ['cam', 'tone', 'hue', 'burst', 'tex']) loc[k] = gl.getUniformLocation(prog, k);
      vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      [['p', 2, 0], ['uv', 2, 8], ['s', 1, 16]].forEach(([k, n, o]) => { const i = gl.getAttribLocation(prog, k); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 20, o); });
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.SCISSOR_TEST); for (const k in grids) delete grids[k]; gen++; shadeTex = null;
    }
    function glOpen(w, h) {
      if (gl === undefined) {
        glc = doc.createElement('canvas'); const o = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false };
        gl = root.STARRY_NO_WEBGL ? null : glc.getContext('webgl2', o) || glc.getContext('webgl', o) || null;
        if (gl) { glc.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; }); glc.addEventListener('webglcontextrestored', () => { lost = false; glSetup(); }); glSetup(); }
      }
      if (!gl || lost) return false;
      if (glc.width < w || glc.height < h) { glc.width = max(glc.width, w); glc.height = max(glc.height, h); }
      gl.viewport(0, glc.height - h, w, h); gl.scissor(0, glc.height - h, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return true;
    }
    function texture(img, live) {
      if (img._tex && img._gen === gen && !live) return img._tex;
      const big = gl.getParameter(gl.MAX_TEXTURE_SIZE), t = img._gen === gen && img._tex ? img._tex : gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); let src = img; const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      if (iw > big || ih > big) { const k = big / max(iw, ih); src = doc.createElement('canvas'); src.width = floor(iw * k); src.height = floor(ih * k); src.getContext('2d').drawImage(img, 0, 0, src.width, src.height); }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      const mip = !live && !!root.WebGL2RenderingContext && gl instanceof root.WebGL2RenderingContext; if (mip) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      img._tex = t; img._gen = gen; return t;
    }
    function useScene(s) { // 显存里只留最近用过的 8 幕
      const i = used.indexOf(s); if (i === 0) return; if (i > 0) used.splice(i, 1); used.unshift(s);
      for (const o of used.splice(8)) for (const im of [o._bg, ...o.actors.flatMap((a) => [a._img, ...(a._shut || [])])]) if (im && im._tex) { if (im._gen === gen) gl.deleteTexture(im._tex); im._tex = null; }
    }
    function grid(nx, ny) {
      const k = nx + 'x' + ny; if (grids[k]) return grids[k];
      const ix = new Uint16Array(nx * ny * 6); let n = 0;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const a = j * (nx + 1) + i, b = a + nx + 1; ix[n++] = a; ix[n++] = a + 1; ix[n++] = b; ix[n++] = a + 1; ix[n++] = b + 1; ix[n++] = b; } // 按列排：翻书页、拉幕布时后面的列盖在前面的列上
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); return (grids[k] = { buf, n });
    }
    const CLEAR = [0, 0, 0, 0];
    function drawMesh(data, nx, ny, tex, cam, tone, hue, burst) {
      const g = grid(nx, ny); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.buf); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform4fv(loc.cam, cam); gl.uniform4fv(loc.tone, tone); gl.uniform4fv(loc.hue, hue || CLEAR); gl.uniform4fv(loc.burst, burst || CLEAR); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
    }

    /* 角色网格：每个格点记住自己受哪些关节、眼睛、嘴的影响 */
    function meshOf(a) {
      if (a._mesh) return a._mesh;
      const [bx, by, bw, bh] = a.box, small = min(...(a.eyes || []).map((e) => e[3]), ...(a.mouth ? [a.mouth[3]] : []), 1e9), step = clamp(small * 0.55, 3.6, 8), nx = clamp(round(bw / step), 8, 90), ny = clamp(round(bh / step), 8, 90), n = (nx + 1) * (ny + 1), M = { nx, ny, n, X: new Float32Array(n), Y: new Float32Array(n), data: new Float32Array(n * 5), dx: new Float32Array(n), dy: new Float32Array(n), joints: [], spots: [] };
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const k = j * (nx + 1) + i; M.X[k] = bx + (bw * i) / nx; M.Y[k] = by + (bh * j) / ny; M.data[k * 5 + 2] = i / nx; M.data[k * 5 + 3] = j / ny; M.data[k * 5 + 4] = 1; }
      for (const J of a.joints || []) {
        const dx = J.b[0] - J.a[0], dy = J.b[1] - J.a[1], len = hypot(dx, dy) || 1, ex = dx / len, ey = dy / len, list = [];
        for (let k = 0; k < n; k++) {
          const px = M.X[k] - J.a[0], py = M.Y[k] - J.a[1], s = px * ex + py * ey, c = abs(px * ey - py * ex), d = s > len ? hypot(c, (s - len) * 0.7) : s < 0 ? hypot(c, s * 1.6) : c;
          const w = (1 - ss((d / J.r - 0.82) / 0.36)) * (J.k === 'bend' ? 1 : ss((s / len + 0.1) / 0.42)); if (w > 0.002) list.push(k, w, px, py, clamp(s / len, 0, 1.35));
        }
        M.joints.push({ id: J.id, bend: J.k === 'bend', list: new Float32Array(list) });
      }
      const spot = (e, kind, grow) => { const list = []; for (let k = 0; k < n; k++) { const d = hypot((M.X[k] - e[0]) / (e[2] * grow), (M.Y[k] - e[1]) / (e[3] * grow)); if (d < 1) list.push(k, 1 - ss((d - 0.45) / 0.55), M.X[k] - e[0], M.Y[k] - e[1]); } M.spots.push({ kind, list: new Float32Array(list) }); };
      (a.eyes || []).forEach((e) => spot(e, 'eye', 1.9)); if (a.mouth) spot(a.mouth, 'mouth', 2);
      return (a._mesh = M);
    }
    function shapeActor(S, T, p, t, par) {
      const a = T.a, M = meshOf(a), { X, Y, dx, dy, data, n } = M; dx.fill(0); dy.fill(0);
      for (const s of M.spots) {
        const eye = s.kind === 'eye', v = eye ? (a._shut ? -0.5 * min(p.blink, 0.5) * +(p.blink <= 0.5) : -0.86 * clamp(p.blink, 0, 1)) + 0.16 * p.wide : clamp(p.mouth, 0, 1.2) * 0.42; if (abs(v) < 0.004) continue;
        for (let i = 0; i < s.list.length; i += 4) { const k = s.list[i], w = s.list[i + 1]; dy[k] += s.list[i + 3] * v * w; if (!eye) { dy[k] += w * v * 3; dx[k] -= s.list[i + 2] * v * 0.16 * w; } else if (p.wide) dx[k] += s.list[i + 2] * 0.12 * p.wide * w; }
      }
      for (const J of M.joints) {
        const th = clamp(p.j[J.id] || 0, -1.25, 1.25), L = J.list; if (abs(th) < 1e-4) continue;
        if (J.bend) for (let i = 0; i < L.length; i += 5) { const k = L[i], q = th * L[i + 4], w = L[i + 1], c = 1 - (q * q) / 2, s = q; dx[k] += (L[i + 2] * (c - 1) - L[i + 3] * s) * w; dy[k] += (L[i + 2] * s + L[i + 3] * (c - 1)) * w; }
        else { const c = cos(th) - 1, s = sin(th); for (let i = 0; i < L.length; i += 5) { const k = L[i], w = L[i + 1]; dx[k] += (L[i + 2] * c - L[i + 3] * s) * w; dy[k] += (L[i + 2] * s + L[i + 3] * c) * w; } }
      }
      const W = a.wave, wl = W && (hypot(W[1][0] - W[0][0], W[1][1] - W[0][1]) || 1), wx = W && (W[1][0] - W[0][0]) / wl, wy = W && (W[1][1] - W[0][1]) / wl, wa = W && min(2.6, p.flutter) * wl * 0.018;
      const face = p.flip * (abs(cos(p.turn)) < 0.08 ? 0.08 : cos(p.turn)), kx = p.scale * p.sx * face, ky = p.scale * p.sy, spinning = p.spin + (a.amb && a.amb.t === 'spin' ? TAU * a.amb.sp * t + (S.mill || 0) * sign(a.amb.sp) : 0);
      const cr = cos(p.rot), sr = sin(p.rot), cs = cos(spinning), si = sin(spinning), qx = a.amb ? T.fx : T.cx, qy = a.amb ? T.fy : T.cy, fx = T.fx, fy = T.fy, H = T.H, ox = p.x + par.x, oy = p.y - p.lift + par.y;
      for (let k = 0, o = 0; k < n; k++, o += 5) {
        let x = X[k] + dx[k], y = Y[k] + dy[k];
        if (W) { const s = ((X[k] - W[0][0]) * wx + (Y[k] - W[0][1]) * wy) / wl, v = sin(TAU * (1.25 * s - t * 0.95)) * wa * (a.attach ? clamp(s, 0, 1.1) * 1.7 : 1); x += -wy * v; y += wx * v; }
        const h = (fy - Y[k]) / H; x += (p.bend * h * abs(h) + p.lean * h) * H;
        if (p.melt) { const m = p.melt; y = fy - (fy - y) * (1 - 0.74 * m); x = fx + (x - fx) * (1 + 0.85 * m * pow(1 - clamp(h, 0, 1), 1.6)) + sin(h * 11 + t * 2) * 7 * m * bell(h); }
        if (spinning) { const X0 = x - qx, Y0 = y - qy; x = qx + X0 * cs - Y0 * si; y = qy + X0 * si + Y0 * cs; }
        const x1 = (x - T.px) * kx, y1 = (y - T.py) * ky; data[o] = T.px + x1 * cr - y1 * sr + ox; data[o + 1] = T.py + x1 * sr + y1 * cr + oy;
      }
      return M;
    }

    /* 背景网格：树、花、旗子、水面、配角各自轻轻动 */
    function backMesh(s) {
      if (s._mesh) return s._mesh;
      const nx = 72, ny = clamp(round((72 * s.h) / 1000), 24, 72), n = (nx + 1) * (ny + 1), M = { nx, ny, n, X: new Float32Array(n), Y: new Float32Array(n), data: new Float32Array(n * 5), dx: new Float32Array(n), dy: new Float32Array(n), soft: [], groups: {} };
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const k = j * (nx + 1) + i; M.X[k] = (1000 * i) / nx; M.Y[k] = (s.h * j) / ny; M.data[k * 5 + 2] = i / nx; M.data[k * 5 + 3] = j / ny; M.data[k * 5 + 4] = 1; }
      const edge = (k) => min(1, min(M.X[k], 1000 - M.X[k], M.Y[k], s.h - M.Y[k]) / 26); // 画的边缘不动，免得露出空白
      const add = (e, r) => {
        const b = e.to || [e.at[0], e.at[1] - r], dx = b[0] - e.at[0], dy = b[1] - e.at[1], len = hypot(dx, dy) || 1, ex = dx / len, ey = dy / len, list = [], line = e.t === 'sway' || e.t === 'wave' || e.t === 'flow';
        for (let k = 0; k < n; k++) { const px = M.X[k] - e.at[0], py = M.Y[k] - e.at[1], q = px * ex + py * ey, c = abs(px * ey - py * ex), d = line ? (q > len ? hypot(c, q - len) : q < 0 ? hypot(c, q) : c) : hypot(px, py), w = (1 - ss(d / r)) * edge(k); if (w > 0.003) list.push(k, w, clamp(q / len, 0, 1.3)); }
        return { e, ex, ey, list: new Float32Array(list), seed: hash(e.at[0] + e.at[1]) * TAU };
      };
      M.soft = (s.soft || []).filter((e) => !/glow|star/.test(e.t)).map((e) => add(e, e.r)); for (const g of s.groups || []) M.groups[g.id] = g.spin ? [] : g.at.map((at) => add({ t: 'bob', at }, g.r * 1.15));
      return (s._mesh = M);
    }
    function shapeBack(S, t, P) {
      const M = backMesh(S.scene), { X, Y, dx, dy, data, n } = M, g = 1 + 2.4 * gust(S, t) + 1.5 * P.sway; dx.fill(0); dy.fill(0);
      for (const o of M.soft) {
        const e = o.e, L = o.list, A = (e.amp || 5) * (e.t === 'bob' ? 0.8 : g), f = o.seed;
        for (let i = 0; i < L.length; i += 3) {
          const k = L[i], w = L[i + 1], s = L[i + 2]; let v;
          if (e.t === 'sway') { v = sin(t * 1.55 + f) * A * w * s + sin(t * 2.9 + f * 2 + s * 2) * A * 0.35 * w * s; dx[k] += -o.ey * v; dy[k] += o.ex * v; }
          else if (e.t === 'wave') { v = sin(t * 4.6 - s * 5 + f) * A * w * s; dx[k] += -o.ey * v; dy[k] += o.ex * v; }
          else if (e.t === 'flow') { v = sin(t * 2.2 - s * 6 + f) * A * w; dx[k] += -o.ey * v; dy[k] += o.ex * v; }
          else if (e.t === 'water') { dx[k] += sin(Y[k] * 0.16 + t * 3.1 + f) * A * w; dy[k] += sin(X[k] * 0.12 + t * 2.3) * A * 0.45 * w; }
          else dy[k] += (abs(sin(t * 1.35 + f)) - 0.5) * -A * w;
        }
      }
      for (const id in M.groups) for (const b of S.groups[id].beats) { // 点到「小动物们」时，这一组一起动
        const u = unit(t, b.start, b.start + b.seconds); if (t < b.start || u >= 1) continue; const K = AMOUNT[b.amount] || 1, hop = /jump|cheer|bounce|laugh|hop|clap|startle/.test(b.action), w = env(u, 0.12, 0.16);
        M.groups[id].forEach((o, j) => { const c = b.times > 1 ? b.times : max(2, round(b.seconds / 0.52)), y = hop ? -abs(sin(u * PI * c + j * 0.5)) * 17 * K * w : 0, x = hop ? 0 : sin(u * TAU * max(1, round(b.seconds / 1)) + j) * 9 * K * w, L = o.list; for (let i = 0; i < L.length; i += 3) { const k = L[i]; dx[k] += x * L[i + 1]; dy[k] += y * L[i + 1]; } });
      }
      const V = S.frame, c = cos(P.rot) * P.z, s = sin(P.rot) * P.z;
      for (let k = 0, o = 0; k < n; k++, o += 5) { const x = X[k] + dx[k] - V.x, y = Y[k] + dy[k] - V.y; data[o] = V.x + x * c - y * s + P.x; data[o + 1] = V.y + x * s + y * c + P.y; }
      return M;
    }

    const quad = new Float32Array(20);
    function shadowUnder(S, T, p, cam, par) {
      if (T.hang || !/character|vehicle|prop/.test(T.a.kind) || p.alpha < 0.05 || T.fy > S.frame.B + 6) return;
      if (!shadeTex) { const c = doc.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, 'rgba(28,34,58,.9)'); r.addColorStop(0.45, 'rgba(28,34,58,.5)'); r.addColorStop(1, 'rgba(28,34,58,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); shadeTex = c; }
      const h = clamp((p.lift + max(0, -p.y) * +(!S.ground)) / T.H, 0, 1), w = T.W * (T.wheels ? 0.5 : 0.38) * p.scale * (1 - 0.35 * h), y = T.fy + (S.ground || p.y > 0 ? p.y : 0) + par.y, x = T.fx + p.x + par.x + (T.cx - T.fx) * 0.5, d = max(5, T.W * 0.05) * (1 - 0.3 * h), a = p.rot && S.ground ? p.rot : 0;
      [[-1, -1, 0, 0], [1, -1, 1, 0], [-1, 1, 0, 1], [1, 1, 1, 1]].forEach(([i, j, u, v], k) => { quad.set([x + i * w, y + j * d + i * w * a, u, v, 1], k * 5); });
      drawMesh(quad, 1, 1, texture(shadeTex), cam, [0.62 * (1 - 0.6 * h) * p.alpha * (1 - p.melt * 0.4), 0, 0, 0]);
    }
    /* 离镜头近的一层动得稍多一点，画面就有了前后 */
    const parallax = (S, T, c) => { const d = (T.a.z - 8) * 0.0022, V = S.frame; return { x: (V.x - c.x) * d, y: (V.y - c.y) * d * 0.6 }; };
    const isBehind = (f) => /rainbow|light/.test(f.type);

    function hueOf(hex) { const n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
    function drawActors(S, t, c, cam) {
      for (const T of S.list) {
        if (S.hide && S.hide(T.id)) continue;
        const p = actorPose(S, T, t); if (p.alpha < 0.01 || p.reveal <= 0) continue;
        const par = parallax(S, T, c); shadowUnder(S, T, p, cam, par); const M = shapeActor(S, T, p, t, par);
        const b = T.a.kind === 'burst' && p.reveal < 1.15 ? [T.fx + p.x, T.fy + p.y, max(1, p.reveal * hypot(T.W, T.H) * 1.05), 90] : null;
        drawMesh(M.data, M.nx, M.ny, texture(T.a._shut && p.blink > 0.5 ? T.a._shut[p.grin ? 0 : 1] : T.a._img), cam, [p.alpha, p.gray, 0.3 * p.glow, S.dim ? S.dim(T.id, t) || 0 : 0], p.hued ? [...hueOf(T.a.hue), p.hued * 0.86] : null, b);
      }
    }
    function plainScene(g, W, H, S, t, c, bare) { // 没有显卡加速时：整块移动，不做关节
      const k = W / c.w; g.setTransform(k, 0, 0, k, -(c.x - c.w / 2 + c.sx) * k, -(c.y - c.h / 2 + c.sy) * k); if (!bare) g.drawImage(S.scene._bg, 0, 0, 1000, S.scene.h);
      for (const T of S.list) { const p = actorPose(S, T, t); if (p.alpha < 0.01 || p.reveal <= 0.05) continue; g.save(); g.globalAlpha = p.alpha * min(1, p.reveal); g.translate(T.px + p.x, T.py + p.y - p.lift); g.rotate(p.rot + p.spin); g.scale(p.scale * p.sx * p.flip * (cos(p.turn) || 0.05), p.scale * p.sy * (1 - 0.7 * p.melt)); g.drawImage(T.a._img, T.a.box[0] - T.px, T.a.box[1] - T.py, T.a.box[2], T.a.box[3]); g.restore(); }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }

    const lensOf = (c) => [2 / c.w, -2 / c.h, -1 - (2 * (c.x - c.w / 2 + c.sx)) / c.w, 1 + (2 * (c.y - c.h / 2 + c.sy)) / c.h]; // 镜头 → 顶点变换
    function drawShot(g, W, H, S, t) {
      const c = cameraAt(S, t), P = pagePose(S, t), L = c.x - c.w / 2 + c.sx, Tp = c.y - c.h / 2 + c.sy, k = W / c.w;
      const cam = lensOf(c), live = S.fx.filter((f) => t >= f.t0 && t < f.t0 + f.d + 2.6), back = live.filter(isBehind);
      S.mill = 0; for (const id in S.groups) if (S.groups[id].spin) for (const b of S.groups[id].beats) S.mill += TAU * 1.5 * (AMOUNT[b.amount] || 1) * inOut(unit(t, b.start, b.start + b.seconds));
      const glows = S.list.filter((T) => actorPose(S, T, t).glow > 0.01), split = back.length || glows.length || P.wash > 0;
      const world = () => g.setTransform(k, 0, 0, k, -L * k, -Tp * k), flat = () => g.setTransform(1, 0, 0, 1, 0, 0);
      g.save(); flat();
      if (!glOpen(W, H)) plainScene(g, W, H, S, t, c);
      else {
        useScene(S.scene); const M = shapeBack(S, t, P); drawMesh(M.data, M.nx, M.ny, texture(S.scene._bg), cam, [1, P.gray, 0.12 * P.glow, S.dim ? S.dim('bg', t) || 0 : 0]);
        if (!split) drawActors(S, t, c, cam);
        g.drawImage(glc, 0, 0, W, H, 0, 0, W, H);
        if (split) {
          world(); if (P.wash) colorWash(g, S, P.wash);
          for (const T of glows) halo(g, S, T, t);
          for (const f of back) { g.save(); FX[f.type](g, t - f.t0, f, S, t); g.restore(); }
          flat(); glOpen(W, H); drawActors(S, t, c, cam); g.drawImage(glc, 0, 0, W, H, 0, 0, W, H);
        }
      }
      world(); ambient(g, S, t);
      for (const f of live) if (!isBehind(f)) { g.save(); FX[f.type](g, t - f.t0, f, S, t); g.restore(); }
      flat(); moodOver(g, W, H, S, t); if (S.after) S.after(g, W, H, t, { L, T: Tp, k });
      g.restore();
    }
    function halo(g, S, T, t) {
      const p = actorPose(S, T, t), a = anchorAt(S, T.id, t), r = max(a.w, a.h) * (0.78 + 0.05 * sin(t * 5)), q = g.createRadialGradient(a.x, a.y, r * 0.15, a.x, a.y, r);
      q.addColorStop(0, 'rgba(255,238,160,.95)'); q.addColorStop(0.5, 'rgba(255,216,110,.45)'); q.addColorStop(1, 'rgba(255,210,100,0)'); g.globalAlpha = p.glow * clamp(1.2 - a.w / S.frame.w, 0.5, 1); g.globalCompositeOperation = 'screen'; g.fillStyle = q; g.fillRect(a.x - r, a.y - r, r * 2, r * 2); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    function colorWash(g, S, k) { // 灰掉的小镇重新有颜色：照着手工上色图，从主角身边一圈圈漫开
      const V = S.frame, s = S.scene, at = anchorAt(S, S.lead, 0), R = V.w * 1.15 * k; if (k <= 0) return;
      if (!s._tint) {
        const c = (s._tint = doc.createElement('canvas')); c.width = 400; c.height = round(s.h * 0.4); const q = c.getContext('2d'); q.scale(0.4, 0.4);
        for (const [x, y, rx, ry, col] of s.tint || [[500, s.h * 0.2, 700, s.h * 0.45, '#8fd0fa'], [500, s.h * 0.85, 700, s.h * 0.3, '#eab884'], [500, s.h * 0.6, 500, s.h * 0.15, '#86c06e']]) { q.save(); q.translate(x, y); q.scale(rx, ry); const f = q.createRadialGradient(0, 0, 0.45, 0, 0, 1.12); f.addColorStop(0, col); f.addColorStop(1, col + '00'); q.fillStyle = f; q.fillRect(-1.2, -1.2, 2.4, 2.4); q.restore(); }
        s._wash = doc.createElement('canvas'); s._wash.width = c.width; s._wash.height = c.height;
      }
      const c = s._wash, q = c.getContext('2d'); q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = 'copy'; q.drawImage(s._tint, 0, 0); q.globalCompositeOperation = 'destination-in'; q.scale(0.4, 0.4); const f = q.createRadialGradient(at.x, at.y, max(0, R - 130), at.x, at.y, max(1, R)); f.addColorStop(0, '#000'); f.addColorStop(1, 'rgba(0,0,0,0)'); q.fillStyle = f; q.fillRect(0, 0, 1000, s.h);
      g.save(); g.globalCompositeOperation = 'color'; g.globalAlpha = 0.82; g.drawImage(c, 0, 0, 1000, s.h); g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.5; g.drawImage(c, 0, 0, 1000, s.h); g.restore();
    }
    function ambient(g, S, t) { // 原画里的星星和灯：一闪一闪
      g.save(); g.globalCompositeOperation = 'screen';
      for (const e of S.scene.soft || []) {
        if (e.t === 'glow') { const v = (e.amp || 0.5) * (0.55 + 0.45 * sin(t * 1.9 + e.at[0]) + 0.12 * noise(t * 7, e.at[0])), q = g.createRadialGradient(e.at[0], e.at[1], 0, e.at[0], e.at[1], e.r * 1.5); q.addColorStop(0, e.c || '#ffe3a0'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = clamp(v * 0.55, 0, 1); g.fillStyle = q; g.fillRect(e.at[0] - e.r * 1.5, e.at[1] - e.r * 1.5, e.r * 3, e.r * 3); }
        else if (e.t === 'star') { const v = pow(0.5 + 0.5 * sin(t * (1.5 + hash(e.at[0]) * 1.6) + e.at[0]), 3); if (v > 0.03) sprite(g, 'spark', e.at[0], e.at[1], e.r * 3.1 * (0.6 + 0.5 * v), t * 0.2, v); }
      }
      g.restore();
    }

    /* 贴画：先画成带蜡笔颗粒的小图，再到处贴 */
    const sprites = {};
    const starPath = (g, n, r1, r2, r0 = -PI / 2) => { g.beginPath(); for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r2 : r1, a = r0 + (i * PI) / n; g[i ? 'lineTo' : 'moveTo'](cos(a) * r, sin(a) * r); } g.closePath(); };
    const heart = (g, r) => { g.beginPath(); g.moveTo(0, r * 0.92); g.bezierCurveTo(-r * 1.55, -r * 0.12, -r * 0.85, -r * 1.18, 0, -r * 0.4); g.bezierCurveTo(r * 0.85, -r * 1.18, r * 1.55, -r * 0.12, 0, r * 0.92); };
    const paint = (g, fill, line, w = 4) => { g.lineJoin = 'round'; g.fillStyle = fill; g.fill(); if (line) { g.lineWidth = w; g.strokeStyle = line; g.stroke(); } };
    const DRAW = {
      spark(g) { const q = g.createRadialGradient(0, 0, 0, 0, 0, 46); q.addColorStop(0, 'rgba(255,248,205,.95)'); q.addColorStop(0.3, 'rgba(255,226,130,.4)'); q.addColorStop(1, 'rgba(255,215,100,0)'); g.fillStyle = q; g.fillRect(-48, -48, 96, 96); g.beginPath(); for (let i = 0; i < 4; i++) { const a = (i * PI) / 2; g.lineTo(cos(a) * 42, sin(a) * 42); g.quadraticCurveTo(0, 0, cos(a + PI / 2) * 42, sin(a + PI / 2) * 42); } g.fillStyle = '#fffdf0'; g.fill(); return false; },
      star(g) { starPath(g, 5, 40, 19); paint(g, '#ffd04b', '#f0a51f', 5); return true; },
      heart0(g) { heart(g, 32); paint(g, '#ff8fa0', '#ef6480'); return true; }, heart1(g) { heart(g, 32); paint(g, '#ffb3a6', '#f58673'); return true; },
      petal(g) { g.beginPath(); g.moveTo(0, 34); g.bezierCurveTo(-34, 8, -22, -34, -5, -32); g.lineTo(0, -23); g.lineTo(5, -32); g.bezierCurveTo(22, -34, 34, 8, 0, 34); paint(g, '#ffc0cf', '#f59bb0', 3); return true; },
      leaf0(g) { leaf(g, '#8cc665', '#5e9c44'); return true; }, leaf1(g) { leaf(g, '#f3c34a', '#d79a24'); return true; }, leaf2(g) { leaf(g, '#f08a4b', '#cf6529'); return true; },
      flake(g) { g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = 6; for (let i = 0; i < 3; i++) { g.rotate(PI / 3); g.beginPath(); g.moveTo(0, -36); g.lineTo(0, 36); g.moveTo(-10, -28); g.lineTo(0, -18); g.lineTo(10, -28); g.moveTo(-10, 28); g.lineTo(0, 18); g.lineTo(10, 28); g.stroke(); } return false; },
      puff(g) { const q = g.createRadialGradient(-6, -8, 4, 0, 0, 44); q.addColorStop(0, 'rgba(255,252,244,1)'); q.addColorStop(0.62, 'rgba(250,240,222,.88)'); q.addColorStop(1, 'rgba(240,226,204,0)'); g.fillStyle = q; for (const [x, y, r] of [[-14, 6, 26], [14, 8, 24], [0, -10, 28]]) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); } return true; },
      cloud(g) { const q = g.createRadialGradient(0, 0, 2, 0, 0, 46); q.addColorStop(0, 'rgba(255,255,255,.85)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(-48, -48, 96, 96); return false; },
      note0(g) { note(g, '#56b4e9'); return true; }, note1(g) { note(g, '#ff7f73'); return true; }, note2(g) { note(g, '#9e84f2'); return true; },
      bubble(g) { g.beginPath(); g.arc(0, 0, 38, 0, TAU); const q = g.createRadialGradient(-10, -12, 6, 0, 0, 38); q.addColorStop(0, 'rgba(255,255,255,.25)'); q.addColorStop(0.75, 'rgba(180,225,255,.2)'); q.addColorStop(1, 'rgba(210,190,255,.6)'); paint(g, q, 'rgba(255,255,255,.85)', 3); g.beginPath(); g.ellipse(-14, -16, 10, 6, -0.7, 0, TAU); g.fillStyle = 'rgba(255,255,255,.9)'; g.fill(); return false; },
      drop(g) { g.beginPath(); g.moveTo(0, -36); g.bezierCurveTo(8, -14, 25, 2, 23, 16); g.bezierCurveTo(21, 40, -21, 40, -23, 16); g.bezierCurveTo(-25, 2, -8, -14, 0, -36); paint(g, '#8fd0f5', '#56b4e9'); g.beginPath(); g.ellipse(-9, 14, 4, 8, 0.4, 0, TAU); g.fillStyle = 'rgba(255,255,255,.85)'; g.fill(); return true; },
      flame(g) { const f = (k, c) => { g.beginPath(); g.moveTo(0, -42 * k + 4); g.bezierCurveTo(8 * k, -20 * k, 28 * k, -4 * k, 24 * k, 18 * k); g.bezierCurveTo(20 * k, 42 * k, -20 * k, 42 * k, -24 * k, 18 * k); g.bezierCurveTo(-26 * k, 2 * k, -8 * k, -8 * k, 0, -42 * k + 4); g.fillStyle = c; g.fill(); }; f(1, '#ff8a3c'); g.translate(0, 8); f(0.7, '#ffb63d'); g.translate(0, 6); f(0.42, '#fff0a8'); return true; },
      zed(g) { g.beginPath(); g.moveTo(-24, -26); g.lineTo(24, -26); g.lineTo(-24, 26); g.lineTo(24, 26); g.lineJoin = g.lineCap = 'round'; g.lineWidth = 17; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 10; g.strokeStyle = '#7b8fd9'; g.stroke(); return false; },
      dot(g) { const q = g.createRadialGradient(0, 0, 0, 0, 0, 44); q.addColorStop(0, 'rgba(255,255,220,1)'); q.addColorStop(0.18, 'rgba(236,255,150,.95)'); q.addColorStop(0.5, 'rgba(200,245,110,.28)'); q.addColorStop(1, 'rgba(180,240,90,0)'); g.fillStyle = q; g.fillRect(-48, -48, 96, 96); return false; },
    };
    function leaf(g, a, b) { g.beginPath(); g.moveTo(0, -38); g.bezierCurveTo(26, -16, 22, 18, 0, 36); g.bezierCurveTo(-22, 18, -26, -16, 0, -38); paint(g, a, b, 3); g.beginPath(); g.moveTo(0, -26); g.lineTo(0, 42); for (const y of [-10, 4, 18]) { g.moveTo(0, y + 6); g.lineTo(11, y - 4); g.moveTo(0, y + 6); g.lineTo(-11, y - 4); } g.lineWidth = 2.4; g.strokeStyle = b; g.stroke(); }
    function note(g, c) { g.fillStyle = g.strokeStyle = c; g.beginPath(); g.ellipse(-10, 24, 14, 10, -0.35, 0, TAU); g.fill(); g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(2, 22); g.lineTo(2, -30); g.bezierCurveTo(8, -14, 24, -18, 20, 4); g.stroke(); }
    function getSprite(name) {
      if (sprites[name]) return sprites[name];
      const c = doc.createElement('canvas'); c.width = c.height = 192; const g = c.getContext('2d'); g.setTransform(2, 0, 0, 2, 96, 96);
      if (DRAW[name](g)) { g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 900; i++) { g.fillStyle = hash(i) > 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(90,50,30,.07)'; g.fillRect(hash(i + 0.3) * 192, hash(i + 0.7) * 192, 2.6, 2.6); } }
      return (sprites[name] = c);
    }
    function sprite(g, name, x, y, size, rot, alpha, sx = 1) { if (alpha <= 0.01 || size < 0.4) return; g.save(); g.globalAlpha *= min(1, alpha); g.translate(x, y); if (rot) g.rotate(rot); g.scale(sx, 1); g.drawImage(getSprite(name), -size / 2, -size / 2, size, size); g.restore(); }

    /* 效果：第 i 颗什么时候出生、怎么飞，全由编号决定，所以每次放都一样 */
    function each(t, d, rate, life, f, fn) { const a = max(0, floor((t - life) * rate)), b = floor(min(t, d) * rate); for (let i = a; i <= b; i++) { const born = i / rate, q = (t - born) / life; if (q >= 0 && q < 1 && born < d) fn(q, (n) => hash(i * 7.13 + n * 3.7 + f.seed), born, i); } }
    const fall = (g, t, f, S, count, speed, drift, draw) => { const V = S.frame, w = env(unit(t, 0, f.d + 0.8), min(0.3, 0.6 / f.d), min(0.3, 0.8 / f.d)); for (let i = 0; i < count; i++) { const r = (n) => hash(i * 5.31 + n * 2.17 + f.seed), z = 0.6 + r(1) * 0.7, y = (r(2) + (t * speed * z) / V.h) % 1.15 - 0.08, x = (r(3) + (t * drift * z) / V.w + 0.03 * sin(t * (0.8 + r(4)) + r(5) * TAU) + 2) % 1.1 - 0.05; draw(V.L + x * V.w, V.T + y * V.h, z, r, w, i); } };
    const FX = {
      sparkle(g, t, f, S, T) { each(t, f.d, 11, 0.95, f, (q, r, born) => { const a = anchorAt(S, f.at, f.t0 + born); sprite(g, 'spark', a.x + (r(1) - 0.5) * a.w * 1.15, a.y + (r(2) - 0.5) * a.h * 1.1, (26 + r(3) * 38) * bell(q), r(4) + q * 0.6, 1); }); },
      stars(g, t, f, S) { each(t, f.d, 9, 1.4, f, (q, r, born) => { const a = anchorAt(S, f.at, f.t0 + born), th = -PI / 2 + (r(1) - 0.5) * 2.7, d = (70 + r(2) * 110) * out(q); sprite(g, 'star', a.x + cos(th) * (a.w * 0.3 + d), a.y - a.h * 0.2 + sin(th) * d + q * q * 90, (20 + r(3) * 18) * back(min(1, q * 5)), r(4) * 6 + q * 4, 1 - ss((q - 0.7) / 0.3)); }); },
      hearts(g, t, f, S) { each(t, f.d, 4.5, 2, f, (q, r, born, i) => { const a = anchorAt(S, f.at, f.t0 + born); sprite(g, 'heart' + (i % 2), a.x + (r(1) - 0.5) * a.w * 0.8 + sin(q * 5 + r(2) * 6) * 12, a.top + 10 - q * 130, (24 + r(3) * 22) * back(min(1, q * 4)), sin(q * 6 + r(4) * 6) * 0.25, 1 - ss((q - 0.65) / 0.35)); }); },
      petals(g, t, f, S) { fall(g, t, f, S, 30, 62, 34, (x, y, z, r, w) => sprite(g, 'petal', x, y, 20 * z, t * (0.6 + r(6)) + r(7) * 6, w * 0.95, cos(t * (1.4 + r(8)) + r(9) * 6))); },
      leaves(g, t, f, S) { fall(g, t, f, S, 24, 78, 120, (x, y, z, r, w, i) => sprite(g, 'leaf' + (i % 3), x, y, 27 * z, t * (1 + r(6) * 1.4) + r(7) * 6, w, 0.35 + 0.65 * abs(cos(t * 1.7 + r(9) * 6)))); },
      snow(g, t, f, S) { fall(g, t, f, S, 64, 48, 10, (x, y, z, r, w, i) => sprite(g, i % 4 ? 'cloud' : 'flake', x, y, (i % 4 ? 17 : 15) * z, r(6) * 6 + t * 0.5, w * 0.95)); },
      rain(g, t, f, S) {
        const V = S.frame, w = env(unit(t, 0, f.d + 0.4), 0.12, 0.16); g.globalAlpha = 0.16 * w; g.fillStyle = '#3f5c86'; g.fillRect(V.L - 90, V.T - 90, V.w + 180, V.h + 180); g.lineCap = 'round'; g.strokeStyle = '#e6f4ff';
        for (let i = 0; i < 110; i++) { const r = (n) => hash(i * 3.7 + n), z = 0.6 + r(1) * 0.8, y = (r(2) + t * 1.9 * z) % 1.1 - 0.06, x = r(3) * 1.12 - 0.04 - y * 0.06, X = V.L + x * V.w, Y = V.T + y * V.h; g.globalAlpha = 0.62 * w * z; g.lineWidth = 2 * z; g.beginPath(); g.moveTo(X, Y); g.lineTo(X - 5 * z, Y + 27 * z); g.stroke(); }
        for (let i = 0; i < 16; i++) { const q = (t * 1.6 + hash(i * 9.1)) % 1, n = floor(t * 1.6 + hash(i * 9.1)), X = V.L + hash(i + n * 3.3) * V.w, Y = V.B - hash(i * 2 + n * 1.7) * V.h * 0.2; g.globalAlpha = 0.5 * (1 - q) * w; g.lineWidth = 1.8; g.beginPath(); g.ellipse(X, Y, 18 * q, 5 * q, 0, 0, TAU); g.stroke(); }
      },
      wind(g, t, f, S) {
        const V = S.frame, w = env(unit(t, 0, f.d + 0.5), 0.15, 0.2); g.lineCap = 'round'; g.strokeStyle = '#fff';
        for (let i = 0; i < 9; i++) { const r = (n) => hash(i * 4.9 + n + f.seed), per = 1.15 + r(1) * 0.7, q = ((t + r(2) * per) % per) / per, y = V.T + V.h * (0.12 + r(3 + floor((t + r(2) * per) / per)) * 0.7), len = 190 + r(4) * 170, x = V.L - len + q * (V.w + len * 2), curl = i % 3 === 0;
          g.globalAlpha = 0.72 * w * bell(q); g.lineWidth = 2.4 + r(5) * 2.6; g.beginPath(); for (let k = 0; k <= 22; k++) { const u = k / 22; g.lineTo(x + u * len, y + sin(u * 5 + r(6) * 6 + t * 2) * 9); } if (curl) { const cx = x + len, cy = y + sin(5 + r(6) * 6 + t * 2) * 9 - 17; for (let k = 0; k <= 14; k++) { const a = PI / 2 - (k / 14) * 5; g.lineTo(cx + cos(a) * 17 * (1 - k / 26), cy + sin(a) * 17 * (1 - k / 26)); } } g.stroke(); }
        each(t, f.d, 5, 1.7, f, (q, r, born, i) => sprite(g, 'leaf' + (i % 3), V.L - 40 + q * (V.w + 120), V.T + V.h * (0.15 + r(1) * 0.65) + sin(q * 9 + r(2) * 6) * 36, 20 + r(3) * 12, q * 11 + r(4) * 6, w, 0.4 + 0.6 * abs(cos(q * 9))));
      },
      dust(g, t, f, S) { each(t, f.d, 13, 0.8, f, (q, r, born) => { const a = anchorAt(S, f.at, f.t0 + born), b = anchorAt(S, f.at, f.t0 + born - 0.06), v = sign(a.x - b.x) || a.dir; sprite(g, 'puff', a.x - v * a.w * (0.34 + r(1) * 0.12) - v * q * 34, a.foot - 5 - q * (12 + r(2) * 22), (15 + r(3) * 14) * (0.5 + q * 1.35), r(4) * 6, 0.88 * (1 - q) * (1 - q * 0.3)); }); },
      thud(g, t, f, S) { const q = t / 0.55; if (q < 1) { const a = anchorAt(S, f.at, f.t0 + 0.05); for (const v of [-1, 1]) for (let i = 0; i < 3; i++) sprite(g, 'puff', a.x + v * (a.w * 0.3 + out(q) * (20 + i * 15)), a.foot - 4 - i * 3 - q * 8, (13 - i * 2) * (0.7 + q), i, 0.85 * (1 - q)); } },
      puff(g, t, f, S) { each(t, f.d, 22, 0.75, f, (q, r, born) => { const a = anchorAt(S, f.at, f.t0 + born); sprite(g, 'cloud', a.mouth[0] + a.dir * (12 + out(q) * (90 + r(1) * 70)), a.mouth[1] + (r(2) - 0.5) * 70 * q - 6 * q, 18 + q * 46, 0, 0.85 * (1 - q)); }); },
      fire(g, t, f, S) {
        if (S.list.some((T) => T.a.born === f.at)) return; const w = env(unit(t, 0, f.d + 0.3), 0.15, 0.2); if (t > f.d + 0.3) return; const a = anchorAt(S, f.at, f.t0 + t), wide = a.whole ? 120 : a.w * 0.62;
        for (let i = 0; i < 9; i++) { const x = a.x + ((i % 2 ? 1 : -1) * ceil2(i) * wide) / 9, s = (0.75 + 0.35 * noise(t * 6, i * 3.1)) * (1 - ceil2(i) * 0.1), z = max(40, wide * 0.52) * s * w; sprite(g, 'flame', x + noise(t * 5, i) * 4, a.foot - z * 0.42, z, noise(t * 4, i + 9) * 0.18, 0.96); }
        each(t, f.d, 12, 1, f, (q, r, born) => sprite(g, 'dot', a.x + (r(1) - 0.5) * wide + sin(q * 8 + r(2) * 6) * 8, a.foot - 30 - q * 120, 9 * (1 - q) + 3, 0, 1 - q));
      },
      rainbow(g, t, f, S, T) {
        if (S.list.some((o) => o.a.kind === 'burst')) return; const V = S.frame, q = inOut(t / min(1.5, f.d)), a = min(1, 1 - ss((t - f.d - 0.6) / 1.6)), cx = V.x, cy = V.B - V.h * 0.12, R = V.w * 0.41; g.lineCap = 'butt';
        ['#ff7f73', '#ffab52', '#ffd84f', '#7fd08a', '#5db6ec', '#9e84f2'].forEach((c, i) => { g.globalAlpha = 0.72 * a; g.strokeStyle = c; g.lineWidth = V.w * 0.0155; g.beginPath(); g.arc(cx, cy, R - i * V.w * 0.0148, PI, PI + PI * q); g.stroke(); });
      },
      light(g, t, f, S) {
        const w = env(unit(t, 0, f.d + 0.5), 0.2, 0.25); if (t > f.d + 0.5) return; const V = S.frame, own = anchorAt(S, f.at, f.t0 + t), a = own.whole ? { x: V.R - V.w * 0.16, y: V.T + V.h * 0.1 } : own, R = V.w * (own.whole ? 0.9 : 0.62); // 没说是谁发的光：太阳从右上角照进来
         g.globalCompositeOperation = 'screen'; g.translate(a.x, a.y); const q = g.createRadialGradient(0, 0, 0, 0, 0, R); q.addColorStop(0, 'rgba(255,240,175,.85)'); q.addColorStop(0.35, 'rgba(255,226,140,.3)'); q.addColorStop(1, 'rgba(255,220,130,0)'); g.fillStyle = q; g.globalAlpha = w; g.rotate(t * 0.13);
        for (let i = 0; i < 12; i++) { g.rotate(TAU / 12); g.beginPath(); g.moveTo(0, 0); g.lineTo(R, -R * 0.085); g.lineTo(R, R * 0.085); g.fill(); } g.beginPath(); g.arc(0, 0, R * 0.5, 0, TAU); g.globalAlpha = 0.7 * w; g.fill();
      },
      steam(g, t, f, S) { each(t, f.d, 6, 1.9, f, (q, r, born) => { const a = anchorAt(S, f.at, f.t0 + born); sprite(g, 'cloud', a.x + (r(1) - 0.5) * a.w * 0.5 + sin(q * 6 + r(2) * 6) * 15, a.top + 24 - q * 130, 26 + q * 50, 0, 0.62 * bell(q)); }); },
      notes(g, t, f, S) { each(t, f.d, 3.4, 1.9, f, (q, r, born, i) => { const a = anchorAt(S, f.at, f.t0 + born); sprite(g, 'note' + (i % 3), a.x + (r(1) - 0.35) * a.w * 0.8 + q * 34 + sin(q * 7) * 9, a.top + 16 - q * 110, 34 * back(min(1, q * 5)), sin(q * 7 + r(3) * 6) * 0.25, 1 - ss((q - 0.7) / 0.3)); }); },
      dim(g, S, color, a) { const V = S.frame; g.globalCompositeOperation = 'multiply'; g.fillStyle = color; g.globalAlpha = a; g.fillRect(V.L - 90, V.T - 90, V.w + 180, V.h + 180); g.globalCompositeOperation = 'source-over'; }, // 天色暗下来，颜色还在
      fireworks(g, t, f, S) { // 天先暗下来，一道光升上去，砰地开成一朵花
        const V = S.frame, C = ['#ff7d66', '#ffd034', '#62ccff', '#6fe6ae', '#c79bff', '#ff8fca'], w = env(unit(t, 0, f.d + 1.2), 0.12, 0.25); FX.dim(g, S, '#4a58a6', w * (S.mood === 'night' || S.scene.night ? 0.2 : 0.86)); g.lineCap = 'round';
        each(t, f.d, 1.7, 1.9, f, (q, r, born, i) => {
          const x = V.L + V.w * (0.12 + 0.76 * ((i * 0.38 + r(1) * 0.2) % 1)), y = V.T + V.h * (0.13 + 0.24 * r(2)), R = V.w * (0.1 + 0.055 * r(3)), c = C[(i + floor(f.seed)) % 6];
          if (q < 0.24) { const a = out(q / 0.24), Y = lerp(V.B - V.h * 0.22, y, a); g.globalAlpha = 0.95; g.strokeStyle = '#fff2c2'; g.lineWidth = 4; g.beginPath(); g.moveTo(x, Y + 10 + 46 * (1 - a)); g.lineTo(x, Y); g.stroke(); return; }
          const u = (q - 0.24) / 0.76, d = out(min(1, u * 1.25)), a = 1 - ss((u - 0.42) / 0.58), drop = u * u * V.h * 0.07;
          sprite(g, 'dot', x, y, R * 2.1 * (1 - u), 0, 0.75 * (1 - u) * (u < 0.5));
          for (let ring = 0; ring < 2; ring++) { const n = ring ? 9 : 16, L = R * (ring ? 0.55 : 1); g.strokeStyle = ring ? '#fff6d8' : c; g.fillStyle = g.strokeStyle; for (let k = 0; k < n; k++) { const th = (TAU * k) / n + r(4) * 3, x1 = x + cos(th) * L * d, y1 = y + sin(th) * L * d + drop; g.globalAlpha = a; g.lineWidth = ring ? 3.6 : 5.6; g.beginPath(); g.moveTo(x + cos(th) * L * d * (0.45 + 0.5 * u), y + sin(th) * L * d * (0.45 + 0.5 * u) + drop * 0.7); g.lineTo(x1, y1); g.stroke(); g.beginPath(); g.arc(x1, y1, (ring ? 3.6 : 6.4) * (1 - u * 0.5), 0, TAU); g.fill(); } }
        });
      },
      lightning(g, t, f, S) { // 天先暗一下，再亮起一道闪电；每次隔开一秒多，不连着闪
        const V = S.frame, w = env(unit(t, 0, f.d + 0.4), 0.12, 0.3), n = max(1, floor(f.d / 1.3)); FX.dim(g, S, '#7484b8', 0.85 * w); g.lineCap = g.lineJoin = 'round';
        for (let i = 0; i < n; i++) {
          const q = t - 0.18 - (i * f.d) / n; if (q < 0 || q > 0.75) continue;
          const r = (k) => hash(i * 5.3 + k * 2.9 + f.seed), a = q < 0.07 ? q / 0.07 : 1 - ss((q - 0.12) / 0.6), x0 = V.L + V.w * (0.18 + 0.64 * r(1)), H = V.h * 0.56, path = []; g.fillStyle = '#fff8dc'; g.globalAlpha = 0.3 * a; g.fillRect(V.L - 90, V.T - 90, V.w + 180, V.h + 180);
          for (let k = 0; k <= 7; k++) path.push([x0 + (k % 2 ? 1 : -1) * V.w * (0.018 + 0.02 * r(k + 3)) + (k / 7) * V.w * 0.05 * (r(2) - 0.5) * 3, V.T - 12 + (k / 7) * H]);
          const bolt = (pts, c, l) => { g.strokeStyle = c; g.lineWidth = l; g.beginPath(); pts.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke(); }, side = [path[3], [path[3][0] + V.w * 0.05, path[3][1] + H * 0.13], [path[3][0] + V.w * 0.035, path[3][1] + H * 0.2], [path[3][0] + V.w * 0.085, path[3][1] + H * 0.33]];
          g.globalAlpha = 0.95 * a; for (const [c, l] of [['rgba(255,214,92,.55)', 19], ['#ffd95c', 10], ['#fffdf0', 4.5]]) { bolt(path, c, l); bolt(side, c, l * 0.6); }
        }
      },
      confetti(g, t, f, S) {
        const V = S.frame, C = ['#ff7f73', '#ffd04b', '#56b4e9', '#3fc5a5', '#9e84f2', '#ff9fc0'];
        for (let i = 0; i < 150; i++) { const r = (n) => hash(i * 2.7 + n * 5.1 + f.seed), t1 = t - r(1) * min(2.2, f.d * 0.7); if (t1 < 0) continue; const y = -20 + t1 * (92 + r(2) * 90) - 60 * bell(t1 * 1.4) * +(t1 < 0.7), a = 1 - ss((t - f.d) / 1.4); if (y > V.h + 20) continue; g.save(); g.globalAlpha = a; g.translate(V.L + r(3) * V.w + sin(t1 * (2 + r(4) * 2) + r(5) * 6) * 24, V.T + y); g.rotate(t1 * (r(6) * 8 - 4)); g.scale(1, cos(t1 * (4 + r(7) * 5) + r(8) * 6)); g.fillStyle = C[i % 6]; const s = 11 + r(9) * 10; if (i % 5) g.fillRect(-s / 2, -s * 0.32, s, s * 0.64); else { g.beginPath(); g.arc(0, 0, s * 0.42, 0, TAU); g.fill(); } g.restore(); }
      },
      bubbles(g, t, f, S) { const V = S.frame; each(t, f.d, 7, 2.6, f, (q, r, born) => { const a = f.at && S.tracks[f.at] ? anchorAt(S, f.at, f.t0 + born) : null, x = a ? a.mouth[0] + (r(1) - 0.5) * 60 : V.L + r(1) * V.w, y0 = a ? a.mouth[1] : V.B + 20; sprite(g, 'bubble', x + sin(q * 7 + r(2) * 6) * 18, y0 - q * (a ? 190 : V.h * 0.9), (18 + r(3) * 30) * min(1, q * 6) * (q > 0.95 ? 1.25 : 1), 0, q > 0.95 ? (1 - q) * 20 : 0.95); }); },
      zzz(g, t, f, S) { each(t, f.d, 1.15, 2.3, f, (q, r, born) => { const a = anchorAt(S, f.at, f.t0 + born); sprite(g, 'zed', (a.hx || a.x) + a.w * 0.12 + q * 64 + sin(q * 6) * 8, a.top + 14 - q * 92, 13 + q * 27, 0.2 - q * 0.35, min(1, q * 6) * (1 - ss((q - 0.7) / 0.3))); }); },
      surprise(g, t, f, S) {
        const d = min(f.d, 1.1), q = t / d; if (q >= 1) return; const a = anchorAt(S, f.at, f.t0 + t), k = back(min(1, q * 5), 2.6), w = 1 - ss((q - 0.7) / 0.3), R = max(30, a.w * 0.16); g.translate(a.hx || a.x, a.top + 6); g.lineCap = 'round';
        for (let i = -2; i <= 2; i++) { const th = -PI / 2 + i * 0.42, r0 = R * 0.7 + 8 * k, r1 = r0 + (R * 0.8 - abs(i) * 4) * k; for (const [c, l] of [['rgba(122,72,20,.55)', 11], ['#ffd04b', 7.5]]) { g.globalAlpha = w; g.strokeStyle = c; g.lineWidth = l * (a.w > 260 ? 1.25 : 1); g.beginPath(); g.moveTo(cos(th) * r0, sin(th) * r0); g.lineTo(cos(th) * r1, sin(th) * r1); g.stroke(); } }
      },
      drops(g, t, f, S) { each(t, f.d, 8, 0.95, f, (q, r, born, i) => { const a = anchorAt(S, f.at, f.t0 + born), v = i % 2 ? 1 : -1; sprite(g, 'drop', (a.hx || a.x) + v * (a.w * 0.16 + q * (34 + r(1) * 34)), a.top + a.h * 0.16 - 46 * sin(q * 2.6) + q * q * 80, 13 + r(2) * 9, v * (0.5 + q * 0.9), 1 - ss((q - 0.75) / 0.25)); }); },
      fireflies(g, t, f, S) { const V = S.frame, w = env(unit(t, 0, f.d + 0.8), 0.2, 0.2); g.globalCompositeOperation = 'screen'; for (let i = 0; i < 24; i++) { const r = (n) => hash(i * 6.1 + n); sprite(g, 'dot', V.L + V.w * (0.04 + 0.92 * r(1)) + sin(t * (0.5 + r(2) * 0.5) + r(3) * 6) * 44, V.T + V.h * (0.25 + 0.68 * r(4)) + cos(t * (0.6 + r(5) * 0.5) + r(6) * 6) * 26, 17 + r(7) * 15, 0, w * pow(0.5 + 0.5 * sin(t * (1.6 + r(8) * 1.6) + r(9) * 6), 2)); } },
    };
    const ceil2 = (i) => floor((i + 1) / 2);

    /* 气氛：罩一层很淡的颜色 */
    const MOODS = { sunny: [['soft-light', '#ffe9a8', 0.3, 'tl']], calm: [['soft-light', '#bfe3ff', 0.26, 'all']], tense: [['multiply', '#c3cfe6', 0.4, 'all'], ['multiply', '#4a5680', 0.5, 'edge']], funny: [['soft-light', '#fff1b8', 0.24, 'all']], warm: [['soft-light', '#ffb15c', 0.4, 'all'], ['screen', '#ff9f55', 0.14, 'tl']], magic: [['soft-light', '#b99cff', 0.42, 'all'], ['screen', '#7f6bff', 0.1, 'edge']], sad: [['saturation', '#8a8f9c', 0.32, 'all'], ['multiply', '#c9d5e8', 0.5, 'all'], ['multiply', '#5c6b8c', 0.4, 'edge']], night: [['multiply', '#6278cc', 0.84, 'all'], ['multiply', '#20264f', 0.55, 'edge'], ['screen', '#a9baff', 0.15, 'tl']] };
    function moodOver(g, W, H, S, t) { // 夜晚：画里本来是白天，就一点点暗下来，天上冒出星星
      const night = S.mood === 'night', k = !night ? 1 : S.scene.night ? 0.25 : S.dusk ? ss((t - 0.2) / 1.8) : 1;
      for (const [mode, c, a, where] of MOODS[S.mood] || []) { g.save(); g.globalCompositeOperation = mode; g.globalAlpha = a * k; if (where === 'all') g.fillStyle = c; else { const q = where === 'tl' ? g.createRadialGradient(W * 0.12, 0, 0, W * 0.12, 0, W * 0.95) : g.createRadialGradient(W / 2, H * 0.48, H * 0.42, W / 2, H / 2, W * 0.68); q.addColorStop(where === 'tl' ? 0 : 1, c); q.addColorStop(where === 'tl' ? 1 : 0, where === 'tl' ? c + '00' : '#ffffff'); g.fillStyle = q; } g.fillRect(0, 0, W, H); g.restore(); }
      if (night && !S.scene.night) { g.save(); g.globalCompositeOperation = 'screen'; for (let i = 0; i < 22; i++) sprite(g, 'dot', W * (0.02 + 0.96 * hash(i + 0.3)), H * (0.02 + 0.2 * pow(hash(i + 0.7), 1.4)), H * (0.012 + 0.014 * hash(i + 0.9)), 0, k * (0.45 + 0.55 * sin(t * (1 + hash(i)) + i * 2))); g.restore(); }
    }

    /* 字幕和卡片 */
    const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
    function wrap(g, text, width) { if (g.measureText(text).width <= width) return [text]; const n = text.length, stops = []; for (let i = 4; i < n - 3; i++) if (/[，。！？、：；…”]/.test(text[i - 1]) && !/[，。！？、：；…”]/.test(text[i])) stops.push(i); const mid = stops.sort((a, b) => abs(a - n / 2) - abs(b - n / 2))[0] || ceilHalf(n); const a = text.slice(0, mid), b = text.slice(mid); return g.measureText(a).width > width || g.measureText(b).width > width ? [text.slice(0, ceilHalf(n)), text.slice(ceilHalf(n))] : [a, b]; }
    const ceilHalf = (n) => Math.ceil(n / 2);
    function drawCaption(g, W, H, S, t, big = 1) {
      const c = (S.captions || []).find((o) => t >= o.t0 && t < o.t1); if (!c) return;
      const a = min(unit(t, c.t0, c.t0 + 0.22), 1 - unit(t, c.t1 - 0.2, c.t1)), s = round(H * 0.054 * big); g.save(); g.font = `700 ${s}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.globalAlpha = a;
      const lines = wrap(g, c.text, W * 0.84), y0 = H * 0.918 - (lines.length - 1) * s * 1.28 + (1 - a) * s * 0.3; lines.forEach((l, i) => { g.lineWidth = s * 0.24; g.strokeStyle = 'rgba(27,38,58,.82)'; g.strokeText(l, W / 2, y0 + i * s * 1.28); g.fillStyle = '#fffdf6'; g.fillText(l, W / 2, y0 + i * s * 1.28); }); g.restore();
    }
    let cloth;
    function curtainCloth() { // 幕布：暖红绒布，一褶一褶
      if (cloth) return cloth; const c = (cloth = doc.createElement('canvas')); c.width = 640; c.height = 640; const g = c.getContext('2d');
      for (let x = 0; x < 640; x++) { const f = 0.5 + 0.5 * cos((x / 640) * TAU * 9 + sin(x / 71) * 0.7), k = pow(f, 1.25); g.fillStyle = `rgb(${lerp(142, 236, k)},${lerp(38, 98, k)},${lerp(52, 88, k)})`; g.fillRect(x, 0, 1, 640); }
      const q = g.createLinearGradient(0, 0, 0, 640); q.addColorStop(0, 'rgba(70,10,30,.5)'); q.addColorStop(0.28, 'rgba(70,10,30,0)'); q.addColorStop(0.86, 'rgba(70,10,30,.05)'); q.addColorStop(1, 'rgba(70,10,30,.34)'); g.fillStyle = q; g.fillRect(0, 0, 640, 640);
      for (let i = 0; i < 9000; i++) { g.fillStyle = hash(i) > 0.5 ? 'rgba(255,220,200,.07)' : 'rgba(60,0,20,.08)'; g.fillRect(hash(i + 0.31) * 640, hash(i + 0.77) * 640, 2, 3); }
      g.fillStyle = '#f7c65a'; g.fillRect(0, 588, 640, 11); g.fillStyle = '#dd9c33'; g.fillRect(0, 599, 640, 3); for (let x = 0; x < 640; x += 8) { g.fillStyle = x % 16 ? '#f2b745' : '#ffd97e'; g.fillRect(x, 604, 5, 30); } return c;
    }
    const cmesh = { nx: 40, ny: 16, data: new Float32Array(41 * 17 * 5) };
    function drawCurtain(g, W, H, open, t) { // open：0 合着，1 全开
      if (open >= 1) return; if (!glOpen(W, H)) { g.fillStyle = '#c94f52'; g.fillRect(0, 0, (W / 2) * (1 - open), H); g.fillRect(W - (W / 2) * (1 - open), 0, (W / 2) * (1 - open), H); return; }
      const tex = texture(curtainCloth());
      for (const side of [-1, 1]) {
        let o = 0; for (let j = 0; j <= 16; j++) for (let i = 0; i <= 40; i++) { const v = j / 16, u = i / 40, k = ss(clamp(open * 1.32 - 0.32 * v * v, 0, 1)), w = lerp(0.515, -0.03, k), sw = sin(v * 2.4 + t * 1.7) * 0.006 * (1 - k) + k * (1 - k) * 0.12 * v, x = u * (w + sw * u) + sin(u * 26 + t * 2 + v * 3) * 0.0025 * v; cmesh.data[o++] = side < 0 ? x * 2 - 1 : 1 - x * 2; cmesh.data[o++] = 1 - v * 2.02 + 0.012 * sin(u * 28.3) * +(j === 16); cmesh.data[o++] = side < 0 ? u : 1 - u; cmesh.data[o++] = v; cmesh.data[o++] = 1 - 0.22 * k - 0.18 * pow(u, 8); }
        drawMesh(cmesh.data, 40, 16, tex, [1, 1, 0, 0], [1, 0, 0, 0]);
      }
      g.drawImage(glc, 0, 0, W, H, 0, 0, W, H);
      const y = -H * 0.14 * ss(open * 1.15 - 0.15), n = 9; g.save(); g.translate(0, y); for (let i = 0; i < n; i++) { const x = ((i + 0.5) * W) / n, r = W / n / 1.9, q = g.createLinearGradient(0, 0, 0, H * 0.13); q.addColorStop(0, '#a82f45'); q.addColorStop(1, '#df5a57'); g.beginPath(); g.moveTo(x - r, 0); g.lineTo(x + r, 0); g.quadraticCurveTo(x, H * 0.225, x - r, 0); g.fillStyle = q; g.fill(); g.lineWidth = H * 0.009; g.strokeStyle = '#f7c65a'; g.stroke(); } g.fillStyle = '#8e2439'; g.fillRect(0, 0, W, H * 0.022); g.fillStyle = '#f7c65a'; g.fillRect(0, H * 0.022, W, H * 0.007); g.restore();
    }
    function rounded(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
    function fit(g, text, size, weight, width) { g.font = `${weight} ${size}px Art,${FONT}`; const w = g.measureText(text).width; if (w > width) g.font = `${weight} ${floor((size * width) / w)}px Art,${FONT}`; }
    function drawCard(g, W, H, card, q) { // 挂在幕布上的牌子：片名 / 谢幕
      if (q <= 0) return; const k = back(min(1, q)), n = card.lines.length, w = W * 0.66, h = H * (0.4 + n * 0.078), x = -w / 2, y = -h / 2;
      g.save(); g.translate(W / 2, H * 0.54); g.scale(k, k); g.rotate(-0.012); g.shadowColor = 'rgba(60,8,24,.45)'; g.shadowBlur = H * 0.04; g.shadowOffsetY = H * 0.012; rounded(g, x, y, w, h, H * 0.05); g.fillStyle = '#fff8e8'; g.fill(); g.shadowColor = 'transparent'; rounded(g, x + H * 0.019, y + H * 0.019, w - H * 0.038, h - H * 0.038, H * 0.036); g.lineWidth = H * 0.005; g.setLineDash([H * 0.015, H * 0.013]); g.strokeStyle = '#eebc6a'; g.stroke(); g.setLineDash([]);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#c4703b'; g.font = `700 ${H * 0.042}px ${FONT}`; g.fillText(card.over, 0, y + H * 0.102); g.fillStyle = '#2d3f54'; fit(g, card.title, H * 0.128, 800, w * 0.88); g.fillText(card.title, 0, y + H * 0.226);
      card.lines.forEach((l, i) => { g.fillStyle = '#5a6b7e'; g.font = `600 ${H * 0.046}px ${FONT}`; const tw = g.measureText(l).width; if (tw > w * 0.88) g.font = `600 ${(H * 0.046 * w * 0.88) / tw}px ${FONT}`; g.fillText(l, 0, y + H * 0.352 + i * H * 0.076); });
      g.restore();
    }

    /* 转场 */
    const layers = []; const layer = (i, W, H) => { const c = layers[i] || (layers[i] = doc.createElement('canvas')); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } return c; };
    const pmesh = { data: new Float32Array(61 * 9 * 5) };
    function turnPage(g, W, H, A, q) { // 旧的一页从右边掀起来，卷着翻过去
      if (!glOpen(W, H)) { g.drawImage(A, 0, 0, W * (1 - q), H); return; }
      const nx = 60, ny = 8, X = [0], Z = [0], Q = []; for (let i = 0; i <= nx; i++) { const th = PI * ss(clamp(q * 1.75 - (1 - i / nx) * 0.75, 0, 1)); Q.push(th); if (i) { X.push(X[i - 1] + cos(th) / nx); Z.push(Z[i - 1] + sin(th) / nx); } }
      let o = 0; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const v = j / ny, z = Z[i], per = 1 + z * 0.34; pmesh.data[o++] = X[i] * (1 + z * 0.1) * 2 - 1; pmesh.data[o++] = -((v - 0.5) * per * 2); pmesh.data[o++] = i / nx; pmesh.data[o++] = v; const c = cos(Q[i]); pmesh.data[o++] = c >= -0.02 ? 0.72 + 0.28 * abs(c) : -(0.74 + 0.24 * abs(c)); }
      const edge = max(...X); if (edge > 0.01) { const s = g.createLinearGradient(edge * W, 0, min(W, edge * W + W * 0.16), 0); s.addColorStop(0, `rgba(30,26,50,${0.34 * (1 - q)})`); s.addColorStop(1, 'rgba(30,26,50,0)'); g.fillStyle = s; g.fillRect(edge * W, 0, W * 0.16, H); }
      drawMesh(pmesh.data, nx, ny, texture(A, true), [1, 1, 0, 0], [1, 0, 0, 0]); g.drawImage(glc, 0, 0, W, H, 0, 0, W, H);
    }
    function drawFilm(g, W, H, F, t, opt = {}) {
      const shots = F.shots; let i = shots.findIndex((s, k) => k === shots.length - 1 || t < shots[k + 1].t0); if (i < 0) i = 0;
      let B = shots[i], A = null, q = 1; const N = shots[i + 1];
      if (N && N.D && t > N.t0 - N.D * 0.45) { A = B; B = N; } else if (i && B.D && t < B.t0 + B.D * 0.55) A = shots[i - 1]; // 正在从 A 交接到 B
      const tb = max(0, t - B.t0);
      if (!A) drawShot(g, W, H, B, tb);
      else {
        q = unit(t, B.t0 - B.D * 0.45, B.t0 + B.D * 0.55); const a = layer(0, W, H), b = layer(1, W, H), ta = t - A.t0, kind = B.turn;
        if (kind === 'fade') { if (q < 0.5) drawShot(g, W, H, A, ta); else drawShot(g, W, H, B, tb); g.save(); g.globalAlpha = q < 0.5 ? ss(q * 2) : 1 - ss(q * 2 - 1); g.fillStyle = '#1a2136'; g.fillRect(0, 0, W, H); g.restore(); }
        else if (kind === 'curtain') { drawShot(g, W, H, q < 0.5 ? A : B, q < 0.5 ? ta : tb); drawCurtain(g, W, H, q < 0.5 ? 1 - ss(q * 2.1) : ss(q * 2.1 - 1.1), t); }
        else {
          drawShot(a.getContext('2d'), W, H, A, ta); drawShot(b.getContext('2d'), W, H, B, tb);
          if (kind === 'page') { g.drawImage(b, 0, 0); turnPage(g, W, H, a, q); }
          else if (kind === 'iris') { const p = anchorAt(B, B.lead, tb), c = cameraAt(B, tb), k = W / c.w, x = clamp((p.x - c.x + c.w / 2) * k, W * 0.2, W * 0.8), y = clamp((p.y - c.y + c.h / 2) * k, H * 0.25, H * 0.75), r = inOut(q) * hypot(max(x, W - x), max(y, H - y)); g.drawImage(a, 0, 0); g.save(); g.beginPath(); g.arc(x, y, max(0.1, r), 0, TAU); g.clip(); g.drawImage(b, 0, 0); g.restore(); g.lineWidth = H * 0.014; g.strokeStyle = `rgba(255,248,226,${1 - ss((q - 0.75) / 0.25)})`; g.beginPath(); g.arc(x, y, max(0.1, r), 0, TAU); g.stroke(); }
          else { g.drawImage(a, 0, 0); g.save(); g.globalAlpha = ss(q); g.drawImage(b, 0, 0); g.restore(); }
        }
      }
      if (opt.captions !== false) { const C = t >= B.t0 ? B : A || B; drawCaption(g, W, H, C, t - C.t0, opt.big); }
      if (F.pre && t < F.pre + 0.7) { const o = unit(t, F.pre - 0.9, F.pre + 0.6); drawCurtain(g, W, H, o, t); drawCard(g, W, H, F.film.opening, min(unit(t, 0.15, 0.6), 1 - unit(t, F.pre - 0.95, F.pre - 0.6))); }
      if (F.post && t > F.end - 0.1) { drawCurtain(g, W, H, 1 - unit(t, F.end - 0.1, F.end + 1.1), t); drawCard(g, W, H, F.film.ending, unit(t, F.end + 1, F.end + 1.5)); }
    }

    /* ───────────── 6. 放映机 ───────────── */
    const playing = new Set(); let raf = 0;
    function tick(now) { raf = 0; for (const s of [...playing]) s._tick(now); if (playing.size) raf = root.requestAnimationFrame(tick); }
    class Stage {
      constructor(canvas, opt = {}) { this.canvas = canvas; this.g = canvas.getContext('2d'); this.opt = opt; this.time = 0; this.playing = false; this.film = null; this.sound = null; if (!opt.fixed) this._size(); }
      _size() { const c = this.canvas; if (this.opt.fixed || !c.clientWidth) return false; const w = round(min(this.opt.maxWidth || 1440, c.clientWidth * min(2, root.devicePixelRatio || 1)) / 2) * 2, h = round((w * 9) / 32) * 2; if (c.width === w && c.height === h) return false; c.width = w; c.height = h; return true; }
      /* film：{ shots:[剧本的一段 + scene/sceneData + captions], opening, ending, bookends } */
      load(film) { const id = (this._job = {}); return Promise.all(film.shots.map((s) => loadScene(s.sceneData || s.scene))).then(() => { if (this._job !== id) return this; this.film = compileFilm(film); this.time = min(this.time, this.film.total); this.draw(); return this; }); }
      get duration() { return this.film ? this.film.total : 0; }
      get spot() { const F = this.film; if (!F) return null; const s = F.shots.filter((o) => this.time >= o.t0).pop(); return s && this.time < F.end ? { segmentId: s.id, time: this.time - s.t0 } : null; } // 正演到剧本的哪一段、第几秒
      draw() { if (!this.film) return; this._size(); this.opt.big = clamp(460 / (this.canvas.clientWidth || 460), 1, 1.35); /* 手机上画面小，字幕放大一点 */ drawFilm(this.g, this.canvas.width, this.canvas.height, this.film, this.time, this.opt); }
      play() { if (!this.film || this.playing) return; if (this.time >= this.film.total - 0.02) this.time = 0; this.playing = true; this._last = this._told = 0; if (this.opt.sound && root.StarrySound) root.StarrySound.start(this.film, this.time, this); playing.add(this); if (!raf) raf = root.requestAnimationFrame(tick); this._tell(); }
      pause() { if (!this.playing) return; this.playing = false; playing.delete(this); if (root.StarrySound) root.StarrySound.stop(this); this._tell(); }
      seek(t) { const on = this.playing; if (on) this.pause(); this.time = clamp(t, 0, this.duration); this.draw(); this._tell(); if (on) this.play(); }
      _tick(now) {
        if (!this._last) this._last = now; const dt = min(0.1, (now - this._last) / 1000); this._last = now; this.time += dt * (this.opt.rate || 1);
        if (this.time >= this.film.total) { if (this.opt.loop) this.time %= this.film.total; else { this.time = this.film.total; this.draw(); this.pause(); if (this.opt.onEnd) this.opt.onEnd(); return; } }
        if (!this.opt.visible || this.opt.visible()) this.draw();
        if (now - this._told >= 80) { this._told = now; this._tell(); } // 进度条、剧本高亮每动一下都要重新排版，慢电脑上比画画面还费时间：一秒十来下就够
      }
      _tell() { if (this.opt.onTime) this.opt.onTime(this.time, this); }
      destroy() { this.pause(); this._job = null; this.film = null; }
    }

    /* 录成视频：把这一场从头演一遍，边演边录 */
    function record(film, { width = 1280, height = 720, onProgress, signal, bits = 4.5e6 } = {}) {
      const c = doc.createElement('canvas'); c.width = width; c.height = height; const MR = root.MediaRecorder, type = MR && c.captureStream && ['video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) => MR.isTypeSupported(m));
      if (!type) return Promise.reject(new Error('这个浏览器还不能录视频，换成新版 Chrome 或 Edge 试试'));
      return new Promise((ok, no) => {
        const s = new Stage(c, { fixed: true, sound: true, onTime: (t) => onProgress && s.film && onProgress(t / s.film.total) });
        s.load(film).then(() => {
          const stream = c.captureStream(30), tap = root.StarrySound && root.StarrySound.tap(); if (tap) tap.getAudioTracks().forEach((k) => stream.addTrack(k));
          const rec = new MR(stream, { mimeType: type, videoBitsPerSecond: bits }), parts = []; let dead = false;
          const hidden = () => { if (doc.hidden) { s.pause(); if (rec.state === 'recording') rec.pause(); } else if (rec.state === 'paused') { rec.resume(); s.play(); } }; // 切走时先停，回来接着录
          const close = () => { doc.removeEventListener('visibilitychange', hidden); stream.getTracks().forEach((k) => k.stop()); s.destroy(); if (root.StarrySound) root.StarrySound.untap(); };
          rec.ondataavailable = (e) => e.data.size && parts.push(e.data); rec.onerror = () => { dead = true; close(); no(new Error('录到一半停下了，再试一次吧')); };
          rec.onstop = () => { if (dead) return; close(); ok({ blob: new root.Blob(parts, { type: type.split(';')[0] }), ext: type.includes('mp4') ? 'mp4' : 'webm' }); };
          if (signal) signal.addEventListener('abort', () => { dead = true; if (rec.state !== 'inactive') rec.stop(); close(); no(new Error('已经取消录像')); });
          s.opt.onEnd = () => root.setTimeout(() => rec.state !== 'inactive' && rec.stop(), 250); doc.addEventListener('visibilitychange', hidden); rec.start(1000); s.play();
        }).catch(no);
      });
    }

    /* 单独画一场戏的某一刻：课件里拖动、摊开、对比都用它 */
    function paintShot(canvas, S, t, opt = {}) { if (S.tweak) S.cache.clear(); const g = canvas.getContext('2d'); drawShot(g, canvas.width, canvas.height, S, t); if (opt.captions) drawCaption(g, canvas.width, canvas.height, S, t); }

    /* 只画演员，不画布景（透明底）：留影子、摆定格用 */
    function paintCast(canvas, S, t) {
      if (S.tweak) S.cache.clear(); const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height, c = cameraAt(S, t); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      if (glOpen(W, H)) { useScene(S.scene); drawActors(S, t, c, lensOf(c)); g.drawImage(glc, 0, 0, W, H, 0, 0, W, H); } else plainScene(g, W, H, S, t, c, true);
    }

    return { Stage, scenes, registerPack, loadScene, compileShot, compileFilm, cameraAt, poseAt: (S, id, t) => actorPose(S, S.tracks[id], t), pageAt: pagePose, anchorAt, paintShot, paintCast, drawFilm, drawCurtain, record, captionsFrom, ACTIONS: Object.keys(SECONDS), EFFECTS: Object.keys(FX), MOODS: Object.keys(MOODS), TRANSITIONS: Object.keys(TURN), PRE, POST };
  }

  root.StarryStage = StarryStageEngine(root);
  root.StarryModules = (root.StarryModules || []).concat({ name: 'StarryStage', make: StarryStageEngine }); // 下载成单个网页时，把自己的源码一起带走
  root.StarryStage.registerPack();
})(typeof self !== 'undefined' ? self : this);
