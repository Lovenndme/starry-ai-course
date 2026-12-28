// NOBOOK-style Realistic Electrical Circuit Workbench with real Modified Nodal Analysis (MNA) solver.
import { sfx } from '../audio.js';

const W = 920;
const H = 500;

const COMP_DEFS = [
  { type: 'battery', label: '干电池 3V', desc: '3.0V 电源盒', w: 108, h: 56 },
  { type: 'bulb', label: '小灯泡', desc: '6Ω 钨丝灯座', w: 84, h: 78 },
  { type: 'switch', label: '单刀开关', desc: '点击合上/断开', w: 94, h: 52 },
  { type: 'rheostat', label: '滑动变阻器', desc: '拖动滑片 2–30Ω', w: 138, h: 66 },
  { type: 'resistor', label: '定值电阻', desc: '10Ω 碳膜电阻', w: 104, h: 50 },
  { type: 'ammeter', label: '电流表 A', desc: '串联测电流', w: 92, h: 86 },
  { type: 'voltmeter', label: '电压表 V', desc: '并联测电压', w: 92, h: 86 }
];

/* Solve arbitrary DC circuit via Gaussian elimination on nodal conductance + battery internal resistance */
function solveCircuit(comps, wires) {
  // Union-Find to merge terminals connected by ideal wires
  const parent = new Map();
  const find = k => {
    if (!parent.has(k)) parent.set(k, k);
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(k) !== r) { const p = parent.get(k); parent.set(k, r); k = p; }
    return r;
  };
  const unite = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };

  for (const c of comps) {
    find(`${c.id}:0`);
    find(`${c.id}:1`);
  }
  for (const w of wires) {
    unite(`${w.a.id}:${w.a.t}`, `${w.b.id}:${w.b.t}`);
  }

  const nodeIds = [...new Set([...parent.keys()].map(find))];
  const idxOf = new Map(nodeIds.map((id, i) => [id, i]));
  const n = nodeIds.length;
  const result = {
    currents: new Map(),
    voltages: new Map(),
    nodeV: new Map(),
    shortCircuit: false,
    litBulbs: 0
  };
  if (n === 0) return result;

  // Build G * V = I with Norton equivalent for batteries (V=3V, r_int=0.18 Ohm)
  const G = Array.from({ length: n }, () => new Float64Array(n));
  const rhs = new Float64Array(n);

  // Tiny leakage to ground so floating islands don't produce singular matrices
  for (let i = 0; i < n; i++) G[i][i] += 1e-9;

  // Pin first battery's negative terminal (t=0) as 0V reference
  const firstBat = comps.find(c => c.type === 'battery');
  const groundIdx = firstBat ? idxOf.get(find(`${firstBat.id}:0`)) : 0;

  const addRes = (c, R) => {
    const i0 = idxOf.get(find(`${c.id}:0`));
    const i1 = idxOf.get(find(`${c.id}:1`));
    if (i0 === i1) return;
    const g = 1 / R;
    G[i0][i0] += g; G[i1][i1] += g;
    G[i0][i1] -= g; G[i1][i0] -= g;
  };

  for (const c of comps) {
    if (c.type === 'battery') {
      const iNeg = idxOf.get(find(`${c.id}:0`));
      const iPos = idxOf.get(find(`${c.id}:1`));
      const rInt = 0.2;
      const vSrc = c.voltage || 3.0;
      const g = 1 / rInt;
      if (iNeg !== iPos) {
        G[iNeg][iNeg] += g; G[iPos][iPos] += g;
        G[iNeg][iPos] -= g; G[iPos][iNeg] -= g;
        rhs[iPos] += vSrc * g;
        rhs[iNeg] -= vSrc * g;
      } else {
        result.shortCircuit = true;
      }
    } else if (c.type === 'bulb') {
      addRes(c, 6.0);
    } else if (c.type === 'resistor') {
      addRes(c, 10.0);
    } else if (c.type === 'rheostat') {
      const r = 2 + (c.slider ?? 0.35) * 28;
      addRes(c, r);
    } else if (c.type === 'switch') {
      if (c.closed) addRes(c, 0.02);
    } else if (c.type === 'ammeter') {
      addRes(c, 0.05);
    } else if (c.type === 'voltmeter') {
      addRes(c, 1e6);
    }
  }

  // Enforce V[groundIdx] = 0
  for (let j = 0; j < n; j++) G[groundIdx][j] = 0;
  G[groundIdx][groundIdx] = 1;
  rhs[groundIdx] = 0;

  // Solve via partial-pivoting Gaussian elimination
  const A = G.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    }
    [A[col], A[piv]] = [A[piv], A[col]];
    const diag = A[col][col];
    if (Math.abs(diag) < 1e-12) continue;
    for (let j = col; j <= n; j++) A[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col];
      if (Math.abs(f) < 1e-12) continue;
      for (let j = col; j <= n; j++) A[r][j] -= f * A[col][j];
    }
  }

  const V = A.map(row => row[n]);
  nodeIds.forEach((nid, i) => result.nodeV.set(nid, V[i]));

  for (const c of comps) {
    const v0 = V[idxOf.get(find(`${c.id}:0`))];
    const v1 = V[idxOf.get(find(`${c.id}:1`))];
    const dv = v1 - v0;
    result.voltages.set(c.id, dv);
    let I = 0;
    if (c.type === 'battery') {
      const rInt = 0.2;
      const vSrc = c.voltage || 3.0;
      I = (vSrc - dv) / rInt;
      if (Math.abs(I) > 6.5) result.shortCircuit = true;
    } else if (c.type === 'bulb') {
      I = dv / 6.0;
      if (Math.abs(I) > 0.08) result.litBulbs++;
    } else if (c.type === 'resistor') {
      I = dv / 10.0;
    } else if (c.type === 'rheostat') {
      I = dv / (2 + (c.slider ?? 0.35) * 28);
    } else if (c.type === 'switch') {
      I = c.closed ? dv / 0.02 : 0;
    } else if (c.type === 'ammeter') {
      I = dv / 0.05;
    } else if (c.type === 'voltmeter') {
      I = dv / 1e6;
    }
    result.currents.set(c.id, I);
  }
  return result;
}

export function mountCircuitBench(container, host, onProgress) {
  container.innerHTML = `
    <div class="wb-strip">
      <div class="preset-group">
        <span class="strip-label">经典电路</span>
        <button type="button" class="chip" data-preset="basic">点亮小灯泡</button>
        <button type="button" class="chip" data-preset="rheostat">滑动变阻器调光</button>
        <button type="button" class="chip" data-preset="parallel">并联双灯对比</button>
        <button type="button" class="chip" data-preset="ohm">伏安法测电阻</button>
        <button type="button" class="chip" data-preset="empty">清空实验台</button>
      </div>
      <div class="ctrl-group">
        <button type="button" class="lab-btn el-wire-clear">拆全部导线</button>
        <button type="button" class="lab-btn el-mode-del" aria-pressed="false">拆除元件</button>
      </div>
    </div>
    <div class="wb-body">
      <aside class="wb-rack" aria-label="电学器材架">
        <h4>电学器材（点击放上台面）</h4>
        <div class="rack-list">
          ${COMP_DEFS.map(d => `<button type="button" class="rack-btn" data-add="${d.type}"><b>${d.label}</b><small>${d.desc}</small></button>`).join('')}
        </div>
        <div class="wb-guide-card">
          <b>操作提示</b>
          <ul>
            <li><b>接线</b>：从一个<b>红/黑接线柱</b>拖到另一个接线柱。</li>
            <li><b>拆线</b>：点击任意导线中段即可拆掉。</li>
            <li><b>互动</b>：点击开关合闸、拖动变阻器滑片实时调亮度！</li>
          </ul>
        </div>
      </aside>
      <div class="wb-stage-box">
        <canvas class="wb-canvas el-canvas" width="${W}" height="${H}"></canvas>
        <div class="wb-hud">
          <span class="el-status">点击开关闸刀合上电路，或从接线柱拖出导线自由搭建！</span>
          <span class="el-readout">闭合电路 · 就绪</span>
        </div>
      </div>
    </div>
  `;

  const $ = s => container.querySelector(s);
  const $$ = s => [...container.querySelectorAll(s)];
  const canvas = $('.el-canvas');
  const ctx = canvas.getContext('2d');

  let nextId = 1;
  let comps = [];
  let wires = [];
  let deleteMode = false;
  let dragComp = null;
  let dragOff = { x: 0, y: 0 };
  let dragSlider = null;
  let wireStart = null; // { id, t, x, y }
  let mousePt = { x: 0, y: 0 };
  let sim = solveCircuit(comps, wires);
  let destroyed = false;
  let badgeAwarded = false;

  function termPos(c, t) {
    const def = COMP_DEFS.find(d => d.type === c.type);
    const dx = def.w / 2 + 4;
    const dy = (c.type === 'bulb' || c.type === 'ammeter' || c.type === 'voltmeter') ? 22 : 0;
    return { x: c.x + (t === 0 ? -dx : dx), y: c.y + dy };
  }

  function recompute() {
    sim = solveCircuit(comps, wires);
    if (sim.shortCircuit) {
      $('.el-status').textContent = '⚠ 发生电源短路！电流过大，请断开开关或拆掉直接短接正负极的导线！';
      $('.el-readout').textContent = '⚠ 短路警告';
    } else if (sim.litBulbs > 0) {
      const bulbs = comps.filter(c => c.type === 'bulb');
      const maxI = Math.max(...bulbs.map(b => Math.abs(sim.currents.get(b.id) || 0)));
      $('.el-status').textContent = `✨ 电路通路！${sim.litBulbs} 盏小灯泡已点亮，拖动变阻器或并联更多灯泡试试看。`;
      $('.el-readout').textContent = `主灯电流 ${maxI.toFixed(2)} A`;
      if (!badgeAwarded) {
        badgeAwarded = true;
        onProgress('circuit');
      }
    } else {
      $('.el-status').textContent = '拖动元件摆放，从一个接线柱拉导线到另一个接线柱；点击开关合上电路。';
      $('.el-readout').textContent = `元件 ${comps.length} · 导线 ${wires.length}`;
    }
  }

  function addComp(type, x, y, extra = {}) {
    const c = { id: 'c' + (nextId++), type, x, y, closed: false, slider: 0.35, voltage: 3.0, ...extra };
    comps.push(c);
    return c;
  }

  function connect(a, tA, b, tB, color = '#d93829') {
    const dup = wires.some(w =>
      (w.a.id === a.id && w.a.t === tA && w.b.id === b.id && w.b.t === tB) ||
      (w.a.id === b.id && w.a.t === tB && w.b.id === a.id && w.b.t === tA)
    );
    if (!dup && !(a.id === b.id && tA === tB)) {
      wires.push({ a: { id: a.id, t: tA }, b: { id: b.id, t: tB }, color });
    }
  }

  function loadPreset(name) {
    comps = [];
    wires = [];
    nextId = 1;
    if (name === 'basic') {
      const bat = addComp('battery', 200, 340);
      const sw = addComp('switch', 470, 355, { closed: false });
      const bulb = addComp('bulb', 690, 210);
      const amp = addComp('ammeter', 330, 180);
      connect(bat, 1, amp, 0, '#d93829');
      connect(amp, 1, bulb, 0, '#d93829');
      connect(bulb, 1, sw, 1, '#222b38');
      connect(sw, 0, bat, 0, '#222b38');
      recompute();
      $('.el-status').textContent = '经典实验「点亮小灯泡」：点击下方红色闸刀开关合上电路，观察小灯泡与电流表！';
    } else if (name === 'rheostat') {
      const bat1 = addComp('battery', 165, 355);
      const bat2 = addComp('battery', 315, 355);
      const sw = addComp('switch', 500, 365, { closed: true });
      const rheo = addComp('rheostat', 680, 355, { slider: 0.45 });
      const bulb = addComp('bulb', 650, 165);
      const amp = addComp('ammeter', 320, 165);
      connect(bat1, 1, bat2, 0, '#d93829');
      connect(bat2, 1, sw, 0, '#d93829');
      connect(sw, 1, rheo, 0, '#d93829');
      connect(rheo, 1, bulb, 1, '#2466c4');
      connect(bulb, 0, amp, 1, '#2466c4');
      connect(amp, 0, bat1, 0, '#222b38');
      recompute();
      $('.el-status').textContent = '左右拖动「滑动变阻器」顶部的蓝色滑片，观察电流表指针和小灯泡亮度的实时变化！';
    } else if (name === 'parallel') {
      const bat = addComp('battery', 175, 260);
      const sw = addComp('switch', 340, 370, { closed: true });
      const b1 = addComp('bulb', 560, 150);
      const b2 = addComp('bulb', 560, 320);
      const amp = addComp('ammeter', 340, 150);
      connect(bat, 1, amp, 0, '#d93829');
      connect(amp, 1, b1, 0, '#d93829');
      connect(amp, 1, b2, 0, '#d93829');
      connect(b1, 1, sw, 1, '#222b38');
      connect(b2, 1, sw, 1, '#222b38');
      connect(sw, 0, bat, 0, '#222b38');
      recompute();
      $('.el-status').textContent = '并联电路两盏灯互不影响！试着点断其中一条导线，看看另一盏灯还亮不亮！';
    } else if (name === 'ohm') {
      const bat = addComp('battery', 170, 355);
      const sw = addComp('switch', 345, 365, { closed: true });
      const rheo = addComp('rheostat', 560, 360, { slider: 0.25 });
      const res = addComp('resistor', 610, 195);
      const volt = addComp('voltmeter', 610, 82);
      const amp = addComp('ammeter', 300, 195);
      connect(bat, 1, amp, 0, '#d93829');
      connect(amp, 1, res, 0, '#d93829');
      connect(res, 1, rheo, 1, '#222b38');
      connect(rheo, 0, sw, 1, '#222b38');
      connect(sw, 0, bat, 0, '#222b38');
      connect(volt, 0, res, 0, '#2466c4');
      connect(volt, 1, res, 1, '#2466c4');
      recompute();
      $('.el-status').textContent = '伏安法测电阻（10Ω）：拖动变阻器滑片，记录电压表 U 和电流表 I 的比值 U/I！';
    } else {
      recompute();
      $('.el-status').textContent = '实验台已清空！点击左侧电学器材放上桌面，自己动手接线做实验。';
    }
  }

  function ptOf(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }

  function findTerminal(pt) {
    for (const c of comps) {
      for (const t of [0, 1]) {
        const tp = termPos(c, t);
        if (Math.hypot(pt.x - tp.x, pt.y - tp.y) <= 15) return { id: c.id, t, x: tp.x, y: tp.y };
      }
    }
    return null;
  }

  function findComp(pt) {
    for (let i = comps.length - 1; i >= 0; i--) {
      const c = comps[i];
      const def = COMP_DEFS.find(d => d.type === c.type);
      if (Math.abs(pt.x - c.x) <= def.w / 2 && Math.abs(pt.y - c.y) <= def.h / 2) return c;
    }
    return null;
  }

  function findWire(pt) {
    for (let i = wires.length - 1; i >= 0; i--) {
      const w = wires[i];
      const ca = comps.find(c => c.id === w.a.id), cb = comps.find(c => c.id === w.b.id);
      if (!ca || !cb) continue;
      const p1 = termPos(ca, w.a.t), p2 = termPos(cb, w.b.t);
      const mx = (p1.x + p2.x) / 2, my = Math.max(p1.y, p2.y) + Math.min(48, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.16);
      // Sample 12 points along quadratic wire curve
      for (let k = 1; k < 12; k++) {
        const u = k / 12;
        const x = (1 - u) * (1 - u) * p1.x + 2 * (1 - u) * u * mx + u * u * p2.x;
        const y = (1 - u) * (1 - u) * p1.y + 2 * (1 - u) * u * my + u * u * p2.y;
        if (Math.hypot(pt.x - x, pt.y - y) <= 11) return i;
      }
    }
    return -1;
  }

  let pointerDownPt = null;
  canvas.addEventListener('pointerdown', e => {
    const pt = ptOf(e);
    mousePt = pt;
    pointerDownPt = pt;
    canvas.setPointerCapture(e.pointerId);

    // 1. Check terminal click to start wiring
    const term = findTerminal(pt);
    if (term && !deleteMode) {
      wireStart = term;
      sfx.tick();
      return;
    }

    // 2. Check rheostat slider knob
    for (const c of comps) {
      if (c.type === 'rheostat' && !deleteMode) {
        const kx = c.x - 44 + (c.slider ?? 0.35) * 88;
        const ky = c.y - 20;
        if (Math.hypot(pt.x - kx, pt.y - ky) <= 16) {
          dragSlider = c;
          return;
        }
      }
    }

    // 3. Check component click/drag or delete
    const c = findComp(pt);
    if (c) {
      if (deleteMode) {
        comps = comps.filter(item => item.id !== c.id);
        wires = wires.filter(w => w.a.id !== c.id && w.b.id !== c.id);
        sfx.click();
        recompute();
        return;
      }
      dragComp = c;
      dragOff = { x: pt.x - c.x, y: pt.y - c.y };
      return;
    }

    // 4. Click on a wire to remove it
    const wi = findWire(pt);
    if (wi >= 0) {
      wires.splice(wi, 1);
      sfx.click();
      recompute();
    }
  });

  canvas.addEventListener('pointermove', e => {
    const pt = ptOf(e);
    mousePt = pt;
    if (dragSlider) {
      dragSlider.slider = Math.max(0, Math.min(1, (pt.x - (dragSlider.x - 44)) / 88));
      recompute();
      return;
    }
    if (dragComp) {
      dragComp.x = Math.max(70, Math.min(W - 70, pt.x - dragOff.x));
      dragComp.y = Math.max(55, Math.min(H - 55, pt.y - dragOff.y));
    }
  });

  canvas.addEventListener('pointerup', e => {
    const pt = ptOf(e);
    if (wireStart) {
      const end = findTerminal(pt);
      if (end && !(end.id === wireStart.id && end.t === wireStart.t)) {
        const startComp = comps.find(c => c.id === wireStart.id);
        const col = (startComp?.type === 'battery' && wireStart.t === 1) ? '#d93829' : (startComp?.type === 'voltmeter' ? '#2466c4' : '#263242');
        connect({ id: wireStart.id }, wireStart.t, { id: end.id }, end.t, col);
        sfx.pop(620);
        recompute();
      }
      wireStart = null;
    }
    if (dragComp && pointerDownPt && Math.hypot(pt.x - pointerDownPt.x, pt.y - pointerDownPt.y) < 6) {
      if (dragComp.type === 'switch') {
        dragComp.closed = !dragComp.closed;
        sfx.tick();
        recompute();
      }
    }
    dragComp = null;
    dragSlider = null;
  });

  // Wire toolbar controls
  for (const btn of $$('[data-add]')) {
    btn.onclick = () => {
      deleteMode = false;
      $('.el-mode-del').setAttribute('aria-pressed', 'false');
      const offset = (comps.length % 5) * 28;
      addComp(btn.dataset.add, 260 + offset * 2.2, 210 + (comps.length % 3) * 35);
      sfx.pop(520);
      recompute();
    };
  }
  for (const btn of $$('[data-preset]')) {
    btn.onclick = () => { sfx.click(); loadPreset(btn.dataset.preset); };
  }
  $('.el-wire-clear').onclick = () => { wires = []; sfx.click(); recompute(); };
  $('.el-mode-del').onclick = () => {
    deleteMode = !deleteMode;
    $('.el-mode-del').setAttribute('aria-pressed', String(deleteMode));
    canvas.style.cursor = deleteMode ? 'not-allowed' : 'default';
    sfx.click();
  };

  /* Realistic NOBOOK-style benchtop & instruments renderer */
  function drawBenchBg() {
    // Realistic dark slate lab benchtop with soft top lamp pool
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#2a3340');
    bg.addColorStop(0.12, '#343e4c');
    bg.addColorStop(0.92, '#28303c');
    bg.addColorStop(1, '#1d242e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle overhead laboratory warm lamp highlight
    const lamp = ctx.createRadialGradient(W * 0.5, 40, 20, W * 0.5, 190, 520);
    lamp.addColorStop(0, 'rgba(255, 249, 232, 0.13)');
    lamp.addColorStop(1, 'rgba(255, 249, 232, 0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, W, H);

    // Subtle workbench mat border & peg dots
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(18, 18, W - 36, H - 36);
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    for (let x = 50; x < W - 30; x += 48) {
      for (let y = 50; y < H - 30; y += 48) {
        ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawTerminal(x, y, isPos) {
    ctx.fillStyle = '#c9933c';
    ctx.beginPath(); ctx.arc(x, y, 8.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = isPos ? '#e53935' : '#1e2733';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  function drawMeter(c, unit, maxScale, val) {
    // Realistic lab benchtop analog gauge (ammeter / voltmeter)
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath(); ctx.roundRect(-44, -36, 92, 82, 10); ctx.fill();

    // Casing
    const bodyG = ctx.createLinearGradient(0, -42, 0, 42);
    bodyG.addColorStop(0, '#445063');
    bodyG.addColorStop(1, '#26303d');
    ctx.fillStyle = bodyG;
    ctx.strokeStyle = '#141a24';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-45, -42, 90, 84, 9); ctx.fill(); ctx.stroke();

    // Cream dial window
    ctx.fillStyle = '#fbfaf2';
    ctx.beginPath(); ctx.roundRect(-38, -35, 76, 46, 5); ctx.fill();

    // Scale arc
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 6, 30, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI * (1.15 + (i / 6) * 0.7);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 25, 6 + Math.sin(a) * 25);
      ctx.lineTo(Math.cos(a) * 30, 6 + Math.sin(a) * 30);
      ctx.stroke();
    }

    // Needle
    const clamped = Math.max(-0.08, Math.min(1.06, Math.abs(val) / maxScale));
    const ang = Math.PI * (1.15 + clamped * 0.7);
    ctx.strokeStyle = '#d92d20';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(Math.cos(ang) * 27, 6 + Math.sin(ang) * 27); ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath(); ctx.arc(0, 6, 3.5, 0, Math.PI * 2); ctx.fill();

    // Unit + live digital readout on base
    ctx.fillStyle = unit === 'A' ? '#dc2626' : '#1d4ed8';
    ctx.font = '800 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(unit, 0, -21);
    ctx.fillStyle = '#e2f1ff';
    ctx.font = '700 13px sans-serif';
    ctx.fillText(`${Math.abs(val).toFixed(2)} ${unit}`, 0, 31);
    ctx.restore();
  }

  function drawComp(c) {
    const I = sim.currents.get(c.id) || 0;
    const V = sim.voltages.get(c.id) || 0;

    ctx.save();
    ctx.translate(c.x, c.y);

    if (c.type === 'battery') {
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath(); ctx.roundRect(-50, -22, 104, 52, 8); ctx.fill();
      // Plastic battery holder
      ctx.fillStyle = '#1e2631';
      ctx.strokeStyle = '#0f141c';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-52, -26, 104, 52, 7); ctx.fill(); ctx.stroke();
      // Cylindrical battery cell inside
      const cellG = ctx.createLinearGradient(0, -18, 0, 18);
      cellG.addColorStop(0, '#ffd452');
      cellG.addColorStop(0.35, '#e89d1c');
      cellG.addColorStop(1, '#9c5a08');
      ctx.fillStyle = cellG;
      ctx.beginPath(); ctx.roundRect(-42, -17, 64, 34, 4); ctx.fill();
      ctx.fillStyle = '#242b38';
      ctx.fillRect(-42, -17, 24, 34);
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(22, -8, 10, 16); // positive nub
      ctx.fillStyle = '#fff';
      ctx.font = '800 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('−', -30, 5);
      ctx.fillStyle = '#5a2d04';
      ctx.fillText('3.0V  +', 1, 5);
    } else if (c.type === 'bulb') {
      const power = I * I * 6.0;
      const glow = Math.min(1.25, power / 1.4);
      // Warm tungsten glow halo when lit!
      if (glow > 0.05) {
        const g = ctx.createRadialGradient(0, -14, 4, 0, -14, 42 + glow * 34);
        g.addColorStop(0, `rgba(255, 252, 200, ${Math.min(0.95, 0.35 + glow * 0.6)})`);
        g.addColorStop(0.45, `rgba(255, 212, 74, ${Math.min(0.55, glow * 0.42)})`);
        g.addColorStop(1, 'rgba(255, 190, 40, 0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, -14, 42 + glow * 34, 0, Math.PI * 2); ctx.fill();
      }
      // Base pedestal
      ctx.fillStyle = '#2b3646';
      ctx.strokeStyle = '#121821';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-40, 8, 80, 28, 7); ctx.fill(); ctx.stroke();
      // Screw brass collar
      ctx.fillStyle = '#d4a348';
      ctx.fillRect(-11, -1, 22, 14);
      // Glass dome
      ctx.fillStyle = glow > 0.05 ? `rgba(255, 246, 178, ${0.42 + glow * 0.45})` : 'rgba(220, 238, 255, 0.25)';
      ctx.strokeStyle = 'rgba(235, 246, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, -16, 21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Filament
      ctx.strokeStyle = glow > 0.05 ? '#fffbeb' : '#8596aa';
      ctx.lineWidth = glow > 0.05 ? 2.6 : 1.6;
      ctx.beginPath(); ctx.moveTo(-6, -2); ctx.lineTo(-4, -18); ctx.lineTo(0, -13); ctx.lineTo(4, -18); ctx.lineTo(6, -2); ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(glow > 0.05 ? `${power.toFixed(1)}W` : '小灯泡', 0, 27);
    } else if (c.type === 'switch') {
      ctx.fillStyle = '#252f3d';
      ctx.strokeStyle = '#11161f';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-44, -18, 88, 38, 7); ctx.fill(); ctx.stroke();
      // Copper contacts
      ctx.fillStyle = '#e0a94c';
      ctx.beginPath(); ctx.arc(-24, 0, 5, 0, Math.PI * 2); ctx.arc(24, 0, 5, 0, Math.PI * 2); ctx.fill();
      // Pivoting knife blade
      ctx.save();
      ctx.translate(-24, 0);
      ctx.rotate(c.closed ? 0 : -0.58);
      ctx.strokeStyle = '#f0be5b';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(48, 0); ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath(); ctx.roundRect(40, -6, 16, 12, 4); ctx.fill();
      ctx.restore();
      ctx.fillStyle = c.closed ? '#4ade80' : '#fca5a5';
      ctx.font = '700 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(c.closed ? '已合闸' : '点击合闸', 0, 16);
    } else if (c.type === 'resistor') {
      ctx.fillStyle = '#26303d';
      ctx.strokeStyle = '#111720';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-48, -20, 96, 40, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e7cfa4';
      ctx.beginPath(); ctx.roundRect(-34, -11, 68, 22, 6); ctx.fill();
      // Color bands (10 Ohm: brown-black-black-gold)
      for (const [bx, col] of [[-22, '#78350f'], [-10, '#111827'], [2, '#111827'], [18, '#d97706']]) {
        ctx.fillStyle = col;
        ctx.fillRect(bx, -11, 6, 22);
      }
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('10 Ω', 0, 17);
    } else if (c.type === 'rheostat') {
      const rVal = 2 + (c.slider ?? 0.35) * 28;
      // Base feet
      ctx.fillStyle = '#1f2836';
      ctx.strokeStyle = '#0f141d';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(-64, -14, 128, 42, 7); ctx.fill(); ctx.stroke();
      // Porcelain coil cylinder
      const coilG = ctx.createLinearGradient(0, -10, 0, 18);
      coilG.addColorStop(0, '#9eb4c8');
      coilG.addColorStop(0.5, '#647d96');
      coilG.addColorStop(1, '#3a4d61');
      ctx.fillStyle = coilG;
      ctx.beginPath(); ctx.roundRect(-52, -8, 104, 24, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.4;
      for (let rx = -46; rx <= 46; rx += 5) {
        ctx.beginPath(); ctx.moveTo(rx, -8); ctx.lineTo(rx, 16); ctx.stroke();
      }
      // Top steel slide rod + movable blue wiper knob
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(-54, -20); ctx.lineTo(54, -20); ctx.stroke();
      const kx = -44 + (c.slider ?? 0.35) * 88;
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#eff6ff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(kx - 11, -30, 22, 22, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.font = '700 11.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`变阻器 ${rVal.toFixed(1)} Ω`, 0, 24);
    } else if (c.type === 'ammeter') {
      ctx.restore();
      drawMeter(c, 'A', 1.5, I);
      ctx.save();
    } else if (c.type === 'voltmeter') {
      ctx.restore();
      drawMeter(c, 'V', 6.0, V);
      ctx.save();
    }

    ctx.restore();

    // Terminals
    const t0 = termPos(c, 0), t1 = termPos(c, 1);
    drawTerminal(t0.x, t0.y, false);
    drawTerminal(t1.x, t1.y, true);
  }

  let rafId = 0;
  function render(now) {
    if (destroyed) return;
    drawBenchBg();

    // Draw realistic hanging insulated wires
    for (const w of wires) {
      const ca = comps.find(c => c.id === w.a.id), cb = comps.find(c => c.id === w.b.id);
      if (!ca || !cb) continue;
      const p1 = termPos(ca, w.a.t), p2 = termPos(cb, w.b.t);
      const mx = (p1.x + p2.x) / 2;
      const my = Math.max(p1.y, p2.y) + Math.min(48, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.16);
      ctx.save();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y + 4); ctx.quadraticCurveTo(mx, my + 4, p2.x, p2.y + 4); ctx.stroke();

      ctx.strokeStyle = sim.shortCircuit ? '#ff3b30' : w.color;
      ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.quadraticCurveTo(mx, my, p2.x, p2.y); ctx.stroke();

      // Subtle animated current flow beads along energized wires!
      const cA = Math.abs(sim.currents.get(ca.id) || 0);
      const cB = Math.abs(sim.currents.get(cb.id) || 0);
      const flow = Math.min(cA, cB);
      if (flow > 0.08 && host.motionEnabled()) {
        const phase = ((now * 0.0005 * Math.min(3, flow * 1.4)) % 1);
        ctx.fillStyle = '#ffe566';
        for (let k = 0; k < 4; k++) {
          const u = (phase + k * 0.25) % 1;
          const x = (1 - u) * (1 - u) * p1.x + 2 * (1 - u) * u * mx + u * u * p2.x;
          const y = (1 - u) * (1 - u) * p1.y + 2 * (1 - u) * u * my + u * u * p2.y;
          ctx.beginPath(); ctx.arc(x, y, 2.8, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();
    }

    // Active wire being dragged
    if (wireStart) {
      ctx.strokeStyle = '#60d5ff';
      ctx.lineWidth = 4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(wireStart.x, wireStart.y); ctx.lineTo(mousePt.x, mousePt.y); ctx.stroke();
      ctx.setLineDash([]);
    }

    for (const c of comps) drawComp(c);
    rafId = requestAnimationFrame(render);
  }

  loadPreset('rheostat');
  rafId = requestAnimationFrame(render);
  return () => { destroyed = true; cancelAnimationFrame(rafId); };
}
