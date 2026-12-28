// Local offline multi-vessel chemistry bench fallback when disconnected from the internet.
import { sfx } from '../audio.js';

const W = 920;
const H = 500;
const BENCH_Y = 382;

const BOTTLES = [
  { id: 'H2O', name: '纯净水', short: 'H₂O', type: 'clear', state: 'liquid', ph: 7.0, color: [196, 234, 255, 0.48] },
  { id: 'HCl', name: '稀盐酸', short: 'HCl', type: 'acid', state: 'liquid', ph: 1.5, color: [224, 240, 252, 0.48] },
  { id: 'NaOH', name: '氢氧化钠', short: 'NaOH', type: 'base', state: 'liquid', ph: 13.0, color: [226, 238, 252, 0.50] },
  { id: 'CuSO4', name: '硫酸铜', short: 'CuSO₄', type: 'blue', state: 'liquid', ph: 5.0, color: [42, 158, 248, 0.78] },
  { id: 'H2O2', name: '双氧水', short: 'H₂O₂', type: 'amber', state: 'liquid', ph: 6.2, color: [216, 242, 255, 0.52] },
  { id: 'CaOH2', name: '石灰水', short: 'Ca(OH)₂', type: 'base', state: 'liquid', ph: 12.1, color: [232, 244, 250, 0.55] },
  { id: 'NaHCO3', name: '小苏打', short: 'NaHCO₃', type: 'jar-white', state: 'solid', ph: 8.4, color: [248, 250, 255, 0.95] },
  { id: 'MnO2', name: '二氧化锰', short: 'MnO₂', type: 'jar-black', state: 'solid', ph: 7.0, color: [46, 52, 62, 0.95] },
  { id: 'Fe', name: '铁钉', short: 'Fe', type: 'jar-metal', state: 'metal', ph: 7.0, color: [130, 145, 162, 1] },
  { id: 'Na', name: '金属钠', short: 'Na', type: 'amber-jar', state: 'metal', ph: 7.0, color: [232, 240, 248, 1] },
  { id: 'phenol', name: '酚酞', short: '酚酞', type: 'dropper', state: 'drop', ph: 7.0, color: [255, 255, 255, 0.35] },
  { id: 'litmus', name: '石蕊', short: '石蕊', type: 'dropper-purple', state: 'drop', ph: 7.0, color: [148, 86, 216, 0.8] }
];
const BOTTLE_MAP = Object.fromEntries(BOTTLES.map(b => [b.id, b]));

const REACTIONS = [
  { id: 'soda-acid', name: '强酸碰小苏打制 CO₂', eq: 'NaHCO₃ + HCl → NaCl + H₂O + CO₂↑', desc: '大量二氧化碳气泡翻腾，可用右下角木条伸进瓶口检验。', check: v => v.has('NaHCO3') && v.has('HCl'), effect: { bubble: 2.8, gas: 'CO2', deltaT: -2, ph: 5.8 } },
  { id: 'phenol-base', name: '酚酞遇碱变品红', eq: '无色酚酞 + OH⁻ → 鲜艳品红色', desc: '碱性溶液让无色酚酞立刻变成鲜艳玫红。', check: v => v.has('phenol') && (v.has('NaOH') || v.has('CaOH2') || v.has('made:NaOH')) && !v.has('neutralized'), effect: { tint: [238, 42, 134, 0.8] } },
  { id: 'neutralize', name: '酸碱中和魔术', eq: 'HCl + NaOH → NaCl + H₂O（放热）', desc: '酸碱中和生成中性的盐和水并放热，玫红酚酞瞬间褪回无色！', check: v => v.has('HCl') && (v.has('NaOH') || v.has('made:NaOH')), effect: { deltaT: 12, ph: 7.0, tint: [212, 238, 255, 0.54], steam: 0.7, mark: 'neutralized' } },
  { id: 'litmus-color', name: '石蕊酸红碱蓝', eq: '紫色石蕊：遇酸变红 · 遇碱变蓝', desc: '酸红碱蓝对比清晰可见。', check: v => v.has('litmus') && (v.has('HCl') || v.has('NaOH') || v.has('CaOH2')), effect: { dynamicLitmus: true } },
  { id: 'copper-precip', name: '氢氧化铜蓝色沉淀', eq: 'CuSO₄ + 2NaOH → Cu(OH)₂↓ + Na₂SO₄', desc: '生成深蓝色氢氧化铜絮状沉淀。', check: v => v.has('CuSO4') && (v.has('NaOH') || v.has('CaOH2')), effect: { precip: [20, 114, 232], tint: [72, 168, 250, 0.8] } },
  { id: 'iron-copper', name: '铁钉镀红铜', eq: 'Fe + CuSO₄ → FeSO₄ + Cu', desc: '铁钉表面镀上紫红铜层，蓝色溶液渐转浅绿。', check: v => v.has('Fe') && v.has('CuSO4'), effect: { tint: [110, 206, 152, 0.72], copperPlated: true, deltaT: 3 } },
  { id: 'sodium-water', name: '金属钠遇水火花游动', eq: '2Na + 2H₂O → 2NaOH + H₂↑', desc: '浮、熔、游、响、红！钠球水面游动并释放氢气。', check: v => v.has('Na') && (v.has('H2O') || v.has('HCl') || v.has('CuSO4')), effect: { bubble: 3.4, gas: 'H2', deltaT: 32, steam: 1.4, mark: 'made:NaOH', ph: 13.0 } },
  { id: 'elephant', name: '双氧水催化制氧气', eq: '2H₂O₂ —(MnO₂)→ 2H₂O + O₂↑', desc: '二氧化锰催化双氧水剧烈分解出大量氧气，快用木条测试复燃！', check: v => v.has('H2O2') && v.has('MnO2'), effect: { bubble: 3.6, foam: true, gas: 'O2', deltaT: 14, steam: 1.1 } }
];

function flameColorFor(v) {
  if (v.items.has('CuSO4')) return ['#34f59e', '#0ea874'];
  if (v.items.has('Na') || v.items.has('NaHCO3') || v.items.has('NaOH')) return ['#ffe45e', '#f59e0b'];
  if (v.items.has('CaOH2')) return ['#ff8a5b', '#dc4a21'];
  return null;
}

export function mountLocalChemistryBench(slot, host) {
  slot.innerHTML = `
    <div class="wb-strip">
      <div class="preset-group">
        <span class="strip-label">本地离线实验</span>
        <button type="button" class="chip" data-preset="neutral">烧杯互倒中和</button>
        <button type="button" class="chip" data-preset="oxygen">双氧水制氧</button>
        <button type="button" class="chip" data-preset="copper">铁钉炼铜 + 焰色</button>
        <button type="button" class="chip" data-preset="empty">清空桌面</button>
      </div>
      <div class="ctrl-group">
        <button type="button" class="lab-btn lc-add-beaker">＋ 烧杯</button>
        <button type="button" class="lab-btn lc-add-tube">＋ 试管</button>
        <button type="button" class="lab-btn lc-lamp-btn" aria-pressed="false">🔥 点燃酒精灯</button>
      </div>
    </div>
    <div class="ch-desk-layout">
      <div class="wb-stage-box">
        <canvas class="wb-canvas lc-canvas" width="${W}" height="${H}"></canvas>
        <div class="wb-hud">
          <span class="lc-status">离线兜底实验台：从顶架拖起试剂瓶到烧杯/试管上方倾斜倾倒，或拖动烧杯互倒！</span>
          <span class="lc-readout">离线模式可用</span>
        </div>
      </div>
      <aside class="ch-desk-log">
        <div class="ch-result-card">
          <div class="ch-result-head lc-head">实验观察记录</div>
          <p class="ch-result-body lc-body">断网时也可在本地实验台自由拖瓶倾倒、容器互倒、拖酒精灯加热和观察现象。</p>
          <div class="ch-eq lc-eq" hidden></div>
        </div>
      </aside>
    </div>
  `;

  const $ = s => slot.querySelector(s);
  const canvas = $('.lc-canvas');
  const ctx = canvas.getContext('2d');
  const shelfSlots = BOTTLES.map((b, i) => ({ ...b, homeX: 54 + i * 74, homeY: 74, x: 54 + i * 74, y: 74, tilt: 0 }));

  let nextVid = 1;
  let vessels = [];
  const lamp = { x: 112, y: BENCH_Y, lit: false, underId: null };
  let dragObj = null;
  let destroyed = false;

  function makeVessel(kind, x) {
    const dims = kind === 'beaker' ? { w: 96, h: 116 } : { w: 46, h: 124 };
    const v = {
      id: 'v' + (nextVid++), kind, x, y: BENCH_Y, ...dims, tilt: 0,
      items: new Set(), marks: new Set(), triggered: new Set(),
      level: 0, targetLevel: 0, color: [204, 236, 255, 0.52], targetColor: [204, 236, 255, 0.52],
      temp: 24, targetTemp: 24, bubbleRate: 0, foam: false, precip: null, copperPlated: false, bubbles: [],
      has(k) { return this.items.has(k) || this.marks.has(k); }
    };
    vessels.push(v);
    return v;
  }

  function evalVessel(v, announce = true) {
    const heated = lamp.lit && lamp.underId === v.id;
    const liquids = [...v.items].filter(id => BOTTLE_MAP[id]?.state === 'liquid');
    v.targetLevel = Math.min(0.8, liquids.length * 0.25 + (v.items.size ? 0.16 : 0));
    let col = v.items.has('CuSO4') ? [42, 158, 248, 0.78] : v.items.has('litmus') ? [148, 86, 216, 0.76] : [206, 236, 255, 0.5];
    let bubble = 0, foam = false, precip = null, deltaT = heated ? 60 : 0, copperPlated = false;
    let latest = null;
    for (const r of REACTIONS) {
      if (r.check(v)) {
        const ef = r.effect;
        if (ef.mark) v.marks.add(ef.mark);
        if (ef.bubble) bubble = Math.max(bubble, ef.bubble);
        if (ef.foam) foam = true;
        if (ef.precip) precip = ef.precip;
        if (ef.tint) col = ef.tint;
        if (ef.dynamicLitmus) col = v.items.has('HCl') ? [232, 58, 72, 0.8] : [40, 118, 238, 0.8];
        if (ef.deltaT) deltaT += ef.deltaT;
        if (ef.copperPlated) copperPlated = true;
        if (!v.triggered.has(r.id)) { v.triggered.add(r.id); latest = r; }
      }
    }
    v.targetColor = col; v.bubbleRate = bubble; v.foam = foam; v.precip = precip; v.copperPlated = copperPlated;
    v.targetTemp = Math.min(100, 24 + deltaT);
    if (announce && latest) {
      $('.lc-head').textContent = `✨ ${latest.name}`;
      $('.lc-body').textContent = latest.desc;
      $('.lc-eq').textContent = latest.eq;
      $('.lc-eq').hidden = false;
      if (!host.isComplete('chemistry')) { host.markComplete('chemistry'); sfx.win(); host.celebrate(); }
    }
  }

  function loadPreset(name) {
    vessels = [];
    lamp.x = 112; lamp.y = BENCH_Y; lamp.lit = false; lamp.underId = null;
    $('.lc-lamp-btn').setAttribute('aria-pressed', 'false');
    if (name === 'neutral') {
      const b1 = makeVessel('beaker', 330); b1.items.add('NaOH'); b1.items.add('phenol'); evalVessel(b1, false);
      const b2 = makeVessel('beaker', 540); b2.items.add('HCl'); evalVessel(b2, false);
    } else if (name === 'oxygen') {
      const b1 = makeVessel('beaker', 410); b1.items.add('H2O2'); evalVessel(b1, false);
    } else if (name === 'copper') {
      const b1 = makeVessel('beaker', 410); b1.items.add('CuSO4'); evalVessel(b1, false);
    } else {
      makeVessel('beaker', 360); makeVessel('tube', 540);
    }
  }

  const ptOf = ev => { const r = canvas.getBoundingClientRect(); return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H }; };
  const findV = (x, y, ex = null) => vessels.find(v => v.id !== ex && Math.abs(x - v.x) <= v.w * 0.72 && y >= v.y - v.h - 55 && y <= v.y + 15);

  canvas.addEventListener('pointerdown', ev => {
    const pt = ptOf(ev);
    canvas.setPointerCapture(ev.pointerId);
    for (const b of shelfSlots) { if (Math.abs(pt.x - b.x) <= 28 && Math.abs(pt.y - b.y) <= 34) { dragObj = { kind: 'bottle', ref: b, ox: pt.x - b.x, oy: pt.y - b.y }; return; } }
    if (Math.abs(pt.x - lamp.x) <= 34 && pt.y >= lamp.y - 68) { dragObj = { kind: 'lamp', ref: lamp, ox: pt.x - lamp.x, oy: pt.y - lamp.y }; return; }
    for (let i = vessels.length - 1; i >= 0; i--) {
      const v = vessels[i];
      if (Math.abs(pt.x - v.x) <= v.w / 2 + 6 && pt.y >= v.y - v.h) { dragObj = { kind: 'vessel', ref: v, ox: pt.x - v.x, oy: pt.y - v.y }; return; }
    }
  });
  canvas.addEventListener('pointermove', ev => {
    if (!dragObj) return;
    const pt = ptOf(ev);
    dragObj.ref.x = Math.max(36, Math.min(W - 36, pt.x - dragObj.ox));
    dragObj.ref.y = Math.max(40, Math.min(H - 20, pt.y - dragObj.oy));
    if (dragObj.kind === 'bottle') dragObj.ref.tilt = findV(dragObj.ref.x, dragObj.ref.y) ? 0.95 : 0.14;
    if (dragObj.kind === 'vessel') dragObj.ref.tilt = findV(dragObj.ref.x, dragObj.ref.y, dragObj.ref.id) ? 0.85 : 0;
  });
  canvas.addEventListener('pointerup', () => {
    if (!dragObj) return;
    const { kind, ref } = dragObj; dragObj = null;
    if (kind === 'bottle') {
      const t = findV(ref.x, ref.y);
      if (t) { t.items.add(ref.id); sfx.pour(); evalVessel(t, true); }
      ref.x = ref.homeX; ref.y = ref.homeY; ref.tilt = 0;
    } else if (kind === 'vessel') {
      const t = findV(ref.x, ref.y, ref.id);
      if (t && ref.items.size) { for (const i of ref.items) t.items.add(i); sfx.pour(); evalVessel(t, true); ref.x = Math.max(190, t.x - 125); }
      ref.y = lamp.underId === ref.id ? BENCH_Y - 58 : BENCH_Y; ref.tilt = 0;
    } else if (kind === 'lamp') {
      const t = vessels.find(v => Math.abs(v.x - ref.x) < 70);
      if (t) { lamp.underId = t.id; lamp.x = t.x; t.y = BENCH_Y - 58; evalVessel(t, true); }
      else { if (lamp.underId) { const o = vessels.find(v => v.id === lamp.underId); if (o) o.y = BENCH_Y; lamp.underId = null; } }
      lamp.y = BENCH_Y;
    }
  });

  for (const b of slot.querySelectorAll('[data-preset]')) b.onclick = () => { sfx.click(); loadPreset(b.dataset.preset); };
  $('.lc-add-beaker').onclick = () => { if (vessels.length < 5) { makeVessel('beaker', 240 + vessels.length * 130); sfx.pop(520); } };
  $('.lc-add-tube').onclick = () => { if (vessels.length < 5) { makeVessel('tube', 240 + vessels.length * 130); sfx.pop(580); } };
  $('.lc-lamp-btn').onclick = () => {
    lamp.lit = !lamp.lit;
    $('.lc-lamp-btn').setAttribute('aria-pressed', String(lamp.lit));
    $('.lc-lamp-btn').textContent = lamp.lit ? '熄灭酒精灯' : '🔥 点燃酒精灯';
    sfx.click();
  };

  let rafId = 0;
  function render(now) {
    if (destroyed) return;
    const t = now * 0.003;
    // Lab wall with subtle ceramic tiles
    const wall = ctx.createLinearGradient(0, 0, 0, BENCH_Y);
    wall.addColorStop(0, '#eef5fc');
    wall.addColorStop(1, '#dde9f5');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, W, BENCH_Y);
    ctx.strokeStyle = 'rgba(130, 162, 196, 0.16)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 46) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BENCH_Y); ctx.stroke(); }
    for (let y = 0; y <= BENCH_Y; y += 46) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // Reagent shelf
    ctx.fillStyle = 'rgba(20, 40, 66, 0.14)';
    ctx.fillRect(18, 114, W - 36, 7);
    const shelfG = ctx.createLinearGradient(0, 102, 0, 116);
    shelfG.addColorStop(0, '#bd8752');
    shelfG.addColorStop(1, '#8c5a2d');
    ctx.fillStyle = shelfG;
    ctx.beginPath(); ctx.roundRect(14, 102, W - 28, 14, 4); ctx.fill();

    // Epoxy dark lab benchtop
    const benchG = ctx.createLinearGradient(0, BENCH_Y - 2, 0, H);
    benchG.addColorStop(0, '#364354');
    benchG.addColorStop(0.14, '#242f3d');
    benchG.addColorStop(1, '#19222d');
    ctx.fillStyle = benchG;
    ctx.fillRect(0, BENCH_Y - 2, W, H - BENCH_Y + 2);
    ctx.fillStyle = 'rgba(186, 224, 255, 0.22)';
    ctx.fillRect(0, BENCH_Y - 2, W, 2);

    // Vessels (glass beakers & test tubes)
    for (const v of vessels) {
      v.level += (v.targetLevel - v.level) * 0.08;
      v.temp += (v.targetTemp - v.temp) * 0.06;
      for (let i = 0; i < 4; i++) v.color[i] += (v.targetColor[i] - v.color[i]) * 0.07;

      // Spawn bubbles when reacting or near boiling
      const bRate = v.bubbleRate + (v.temp > 82 ? 1.8 : 0);
      if (bRate > 0 && Math.random() < Math.min(0.65, bRate * 0.18)) {
        v.bubbles.push({ rx: (Math.random() - 0.5) * (v.w - 16), ry: -8, r: 2 + Math.random() * 3.5, vy: 1.1 + Math.random() * 1.4 });
      }
      for (let i = v.bubbles.length - 1; i >= 0; i--) {
        v.bubbles[i].ry -= v.bubbles[i].vy;
        if (v.bubbles[i].ry < -v.h * Math.max(0.25, v.level * 0.85)) v.bubbles.splice(i, 1);
      }

      // Wire gauze tripod if lamp is underneath
      if (lamp.underId === v.id) {
        ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(v.x - 42, BENCH_Y); ctx.lineTo(v.x - 32, v.y + 2);
        ctx.moveTo(v.x + 42, BENCH_Y); ctx.lineTo(v.x + 32, v.y + 2);
        ctx.moveTo(v.x - 44, v.y + 2); ctx.lineTo(v.x + 44, v.y + 2);
        ctx.stroke();
      }

      ctx.save(); ctx.translate(v.x, v.y); ctx.rotate(v.tilt);
      const hw = v.w / 2, h = v.h, rad = v.kind === 'tube' ? hw : 10;

      // Contact shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
      ctx.beginPath(); ctx.ellipse(0, 2, hw * 0.9, 5, 0, 0, Math.PI * 2); ctx.fill();

      // Glass silhouette fill
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.beginPath();
      ctx.roundRect(-hw, -h, v.w, h, [2, 2, rad, rad]);
      ctx.fill();

      // Liquid body + meniscus
      if (v.level > 0.01) {
        const lh = Math.max(10, h * v.level * 0.84);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(-hw + 2.5, -h + 2, v.w - 5, h - 4, [1, 1, Math.max(2, rad - 2), Math.max(2, rad - 2)]);
        ctx.clip();
        ctx.fillStyle = `rgba(${Math.round(v.color[0])},${Math.round(v.color[1])},${Math.round(v.color[2])},${v.color[3].toFixed(2)})`;
        ctx.fillRect(-hw, -lh, v.w, lh + 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.beginPath(); ctx.ellipse(0, -lh, hw - 3, 4.5, 0, 0, Math.PI * 2); ctx.fill();

        // Precipitate layer
        if (v.precip) {
          ctx.fillStyle = `rgba(${v.precip[0]},${v.precip[1]},${v.precip[2]},0.92)`;
          ctx.beginPath(); ctx.ellipse(0, -5, hw - 7, 8, 0, 0, Math.PI * 2); ctx.fill();
        }
        // Iron nail inside
        if (v.items.has('Fe')) {
          ctx.save(); ctx.rotate(-0.32);
          ctx.fillStyle = v.copperPlated ? '#c25932' : '#6b7b8f';
          ctx.fillRect(-3, -46, 6, 42);
          ctx.fillRect(-7, -48, 14, 4);
          ctx.restore();
        }
        // Rising bubbles
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        for (const bp of v.bubbles) {
          ctx.beginPath(); ctx.arc(bp.rx, bp.ry, bp.r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }

      // Graduation marks (beaker)
      if (v.kind === 'beaker') {
        ctx.strokeStyle = 'rgba(65, 98, 134, 0.45)'; ctx.lineWidth = 1.2;
        for (let m = 1; m <= 4; m++) {
          const my = -m * (h * 0.19);
          ctx.beginPath(); ctx.moveTo(-hw + 8, my); ctx.lineTo(-hw + (m % 2 ? 18 : 24), my); ctx.stroke();
        }
      }
      // Glass specular highlight + outline + rim
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fillRect(-hw + 6, -h + 8, 5, h - 22);
      ctx.strokeStyle = '#5e82a8'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.roundRect(-hw, -h, v.w, h, [2, 2, rad, rad]); ctx.stroke();
      ctx.strokeStyle = '#47688a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-hw - 3, -h); ctx.lineTo(hw + 3, -h); ctx.stroke();
      if (v.temp > 30) {
        ctx.fillStyle = '#0f2942'; ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(`${Math.round(v.temp)}°C`, 0, -h - 8);
      }
      ctx.restore();
    }

    // Reagent bottles on shelf
    for (const b of shelfSlots) {
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.tilt);
      const isAmber = b.type === 'amber' || b.type === 'amber-jar';
      const isDrop = b.type.startsWith('dropper');
      // Bottle neck & cap
      ctx.fillStyle = isDrop ? '#1e293b' : (b.type === 'acid' ? '#dc2626' : b.type === 'base' ? '#2563eb' : '#475569');
      ctx.beginPath(); ctx.roundRect(-9, -31, 18, 10, [4, 4, 1, 1]); ctx.fill();
      ctx.fillStyle = isAmber ? 'rgba(186, 118, 42, 0.85)' : 'rgba(236, 248, 255, 0.92)';
      ctx.strokeStyle = isAmber ? '#7c4514' : '#648ab0';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(-19, -21, 38, 48, [8, 8, 5, 5]); ctx.fill(); ctx.stroke();
      // Interior reagent tint band
      ctx.fillStyle = `rgba(${b.color[0]},${b.color[1]},${b.color[2]},${Math.min(0.65, b.color[3])})`;
      ctx.fillRect(-16, 4, 32, 20);
      // White paper label
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-17, -11, 34, 24);
      ctx.fillStyle = '#1e293b'; ctx.font = '800 9.5px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(b.short, 0, -1);
      ctx.fillStyle = '#475569'; ctx.font = '600 8px sans-serif'; ctx.fillText(b.name, 0, 10);
      ctx.restore();
    }

    // Alcohol lamp
    ctx.save(); ctx.translate(lamp.x, lamp.y);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 2, 26, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(220, 238, 255, 0.86)'; ctx.strokeStyle = '#536f8f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-24, -34, 48, 34, [12, 12, 6, 6]); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(147, 197, 253, 0.55)';
    ctx.fillRect(-20, -18, 40, 14);
    ctx.fillStyle = '#cbd5e1'; ctx.fillRect(-8, -42, 16, 9);
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, -42); ctx.lineTo(0, -48); ctx.stroke();
    if (lamp.lit) {
      const hv = lamp.underId ? vessels.find(v => v.id === lamp.underId) : null;
      const fc = hv ? flameColorFor(hv) : null;
      const sway = Math.sin(t * 9) * 2.2;
      ctx.fillStyle = fc ? fc[1] : 'rgba(249, 115, 22, 0.9)';
      ctx.beginPath(); ctx.moveTo(0, -46); ctx.quadraticCurveTo(-13, -55, sway, -74); ctx.quadraticCurveTo(13, -55, 0, -46); ctx.fill();
      ctx.fillStyle = fc ? fc[0] : '#fef08a';
      ctx.beginPath(); ctx.moveTo(0, -47); ctx.quadraticCurveTo(-6, -54, sway * 0.5, -64); ctx.quadraticCurveTo(6, -54, 0, -47); ctx.fill();
    }
    ctx.restore();
    rafId = requestAnimationFrame(render);
  }
  loadPreset('neutral');
  rafId = requestAnimationFrame(render);
  return () => { destroyed = true; cancelAnimationFrame(rafId); };
}
