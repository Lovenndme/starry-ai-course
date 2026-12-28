// NOBOOK-style Realistic Mechanics Instruments Bench: Balance Scale, Spring Dynamometer, Inclined Plane.
import { sfx } from '../audio.js';

const W = 920;
const H = 500;

export function mountMechanicsBench(container, host, onProgress) {
  container.innerHTML = `
    <div class="wb-strip">
      <div class="preset-group">
        <span class="strip-label">力学仪器</span>
        <button type="button" class="chip" data-inst="balance" aria-pressed="true">托盘天平与砝码</button>
        <button type="button" class="chip" data-inst="spring" aria-pressed="false">弹簧测力计（胡克定律）</button>
        <button type="button" class="chip" data-inst="incline" aria-pressed="false">斜面滑车与摩擦力</button>
      </div>
      <div class="ctrl-group mc-controls"></div>
    </div>
    <div class="wb-body mc-single">
      <div class="wb-stage-box">
        <canvas class="wb-canvas mc-canvas" width="${W}" height="${H}"></canvas>
        <div class="wb-hud">
          <span class="mc-status">把左侧待测物块拖进左托盘，再把下方铜砝码拖进右托盘，让指针精准指零！</span>
          <span class="mc-readout">左盘 0 g · 右盘 0 g</span>
        </div>
      </div>
    </div>
  `;

  const $ = s => container.querySelector(s);
  const $$ = s => [...container.querySelectorAll(s)];
  const canvas = $('.mc-canvas');
  const ctx = canvas.getContext('2d');

  let inst = 'balance';
  let destroyed = false;
  let completedOnce = false;

  /* ---------- Sub-bench 1: Balance Scale ---------- */
  const balanceItems = [
    { id: 'obj-wood', label: '实木块', mass: 20, kind: 'obj', color: '#c98a4b', homeX: 90, homeY: 432, w: 50, h: 42, zone: 'tray' },
    { id: 'obj-iron', label: '铁块', mass: 35, kind: 'obj', color: '#6b7d91', homeX: 160, homeY: 432, w: 46, h: 42, zone: 'tray' },
    { id: 'obj-copper', label: '铜柱', mass: 55, kind: 'obj', color: '#cf7444', homeX: 230, homeY: 432, w: 44, h: 44, zone: 'tray' },
    { id: 'obj-crystal', label: '石英矿', mass: 75, kind: 'obj', color: '#8f72e0', homeX: 300, homeY: 432, w: 48, h: 44, zone: 'tray' },
    { id: 'w50', label: '50g', mass: 50, kind: 'weight', homeX: 540, homeY: 432, w: 44, h: 48, zone: 'tray' },
    { id: 'w20a', label: '20g', mass: 20, kind: 'weight', homeX: 605, homeY: 436, w: 38, h: 40, zone: 'tray' },
    { id: 'w20b', label: '20g', mass: 20, kind: 'weight', homeX: 660, homeY: 436, w: 38, h: 40, zone: 'tray' },
    { id: 'w10', label: '10g', mass: 10, kind: 'weight', homeX: 715, homeY: 440, w: 34, h: 34, zone: 'tray' },
    { id: 'w5', label: '5g', mass: 5, kind: 'weight', homeX: 765, homeY: 442, w: 30, h: 30, zone: 'tray' }
  ];
  for (const it of balanceItems) { it.x = it.homeX; it.y = it.homeY; }
  let balAngle = 0, balVel = 0, dragBal = null, dragOff = { x: 0, y: 0 };

  function resetBalance() {
    for (const it of balanceItems) { it.x = it.homeX; it.y = it.homeY; it.zone = 'tray'; }
    balAngle = 0; balVel = 0;
  }

  /* ---------- Sub-bench 2: Spring Dynamometer ---------- */
  const springState = {
    hooks: [100, 100], // masses in grams hanging on the hook
    gVal: 9.8,
    gName: '地球 (9.8 N/kg)',
    stretch: 0,
    vel: 0
  };

  /* ---------- Sub-bench 3: Inclined Plane & Friction ---------- */
  const SURFACES = [
    { id: 'glass', label: '光滑玻璃 (μ=0.05)', mu: 0.05, color: '#9ed9f0', grain: 'rgba(255,255,255,0.35)' },
    { id: 'wood', label: '实木板 (μ=0.22)', mu: 0.22, color: '#c98e52', grain: 'rgba(92,50,18,0.22)' },
    { id: 'towel', label: '粗糙毛巾 (μ=0.48)', mu: 0.48, color: '#8a9fc7', grain: 'rgba(42,58,92,0.28)' }
  ];
  const incState = {
    deg: 28,
    surfaceIdx: 1,
    cartPos: 0.84, // 0 = bottom, 1 = top
    cartVel: 0,
    mode: 'idle', // 'idle' | 'slide' | 'pull'
    time: 0,
    massKg: 0.5
  };

  function setupInstrumentControls() {
    const box = $('.mc-controls');
    if (inst === 'balance') {
      box.innerHTML = `<button type="button" class="lab-btn mc-bal-reset">归位砝码</button>`;
      $('.mc-bal-reset').onclick = () => { sfx.click(); resetBalance(); };
      $('.mc-status').textContent = '托盘天平：左物右码！把左下角的未知物块拖进左盘，用右下方黄铜砝码称出准确质量。';
    } else if (inst === 'spring') {
      box.innerHTML = `
        <button type="button" class="lab-btn mc-add-100">＋ 挂 100g 钩码</button>
        <button type="button" class="lab-btn mc-add-200">＋ 挂 200g 钩码</button>
        <button type="button" class="lab-btn mc-pop-hook">摘下钩码</button>
        <button type="button" class="chip mc-grav-btn">切换重力：地球</button>
      `;
      $('.mc-add-100').onclick = () => { if (springState.hooks.length < 6) { springState.hooks.push(100); sfx.tick(); markDone(); } };
      $('.mc-add-200').onclick = () => { if (springState.hooks.length < 6) { springState.hooks.push(200); sfx.tick(); markDone(); } };
      $('.mc-pop-hook').onclick = () => { if (springState.hooks.length) { springState.hooks.pop(); sfx.click(); } };
      const gravs = [[9.8, '地球'], [1.63, '月球'], [3.72, '火星']];
      let gi = 0;
      $('.mc-grav-btn').onclick = () => {
        gi = (gi + 1) % gravs.length;
        springState.gVal = gravs[gi][0];
        springState.gName = `${gravs[gi][1]} (${gravs[gi][0]} N/kg)`;
        $('.mc-grav-btn').textContent = `切换重力：${gravs[gi][1]}`;
        sfx.pop(560);
      };
      $('.mc-status').textContent = '胡克定律实验：增减钩码观察弹簧伸长量与拉力成正比；切换星球重力看质量不变、重力如何变化！';
    } else {
      box.innerHTML = `
        <label class="mini-check">倾角 <input type="range" class="mc-deg" min="15" max="50" value="${incState.deg}" style="width:90px"> <b class="mc-deg-val">${incState.deg}°</b></label>
        <button type="button" class="chip mc-surf">${SURFACES[incState.surfaceIdx].label}</button>
        <button type="button" class="lab-btn primary mc-slide">释放下滑</button>
        <button type="button" class="lab-btn mc-pull">匀速拉升测力</button>
      `;
      $('.mc-deg').oninput = e => {
        incState.deg = Number(e.target.value);
        $('.mc-deg-val').textContent = `${incState.deg}°`;
        incState.mode = 'idle'; incState.cartPos = 0.84; incState.cartVel = 0; incState.time = 0;
      };
      $('.mc-surf').onclick = () => {
        incState.surfaceIdx = (incState.surfaceIdx + 1) % SURFACES.length;
        $('.mc-surf').textContent = SURFACES[incState.surfaceIdx].label;
        incState.mode = 'idle'; incState.cartPos = 0.84; incState.cartVel = 0; incState.time = 0;
        sfx.click();
      };
      $('.mc-slide').onclick = () => {
        incState.cartPos = 0.88; incState.cartVel = 0; incState.time = 0; incState.mode = 'slide';
        sfx.tick(); markDone();
      };
      $('.mc-pull').onclick = () => {
        incState.cartPos = 0.14; incState.cartVel = 0; incState.time = 0; incState.mode = 'pull';
        sfx.tick(); markDone();
      };
      $('.mc-status').textContent = '调节斜面倾角与接触面粗糙程度，点击「释放下滑」用秒表计时，或「匀速拉升」测拉力！';
    }
  }

  function markDone() {
    if (!completedOnce) { completedOnce = true; onProgress('mechanics'); }
  }

  function ptOf(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
  }

  canvas.addEventListener('pointerdown', ev => {
    if (inst !== 'balance') return;
    const pt = ptOf(ev);
    canvas.setPointerCapture(ev.pointerId);
    for (let i = balanceItems.length - 1; i >= 0; i--) {
      const it = balanceItems[i];
      if (Math.abs(pt.x - it.x) <= it.w / 2 + 6 && Math.abs(pt.y - it.y) <= it.h / 2 + 6) {
        dragBal = it;
        it.zone = 'drag';
        dragOff = { x: pt.x - it.x, y: pt.y - it.y };
        sfx.click();
        return;
      }
    }
  });
  canvas.addEventListener('pointermove', ev => {
    if (!dragBal) return;
    const pt = ptOf(ev);
    dragBal.x = Math.max(30, Math.min(W - 30, pt.x - dragOff.x));
    dragBal.y = Math.max(30, Math.min(H - 30, pt.y - dragOff.y));
  });
  canvas.addEventListener('pointerup', () => {
    if (!dragBal) return;
    const lp = { x: 460 - Math.cos(balAngle) * 195, y: 175 - Math.sin(balAngle) * 195 + 115 };
    const rp = { x: 460 + Math.cos(balAngle) * 195, y: 175 + Math.sin(balAngle) * 195 + 115 };
    if (Math.hypot(dragBal.x - lp.x, dragBal.y - lp.y) < 88) {
      dragBal.zone = 'left'; sfx.tick();
    } else if (Math.hypot(dragBal.x - rp.x, dragBal.y - rp.y) < 88) {
      dragBal.zone = 'right'; sfx.tick();
    } else {
      dragBal.zone = 'tray'; dragBal.x = dragBal.homeX; dragBal.y = dragBal.homeY;
    }
    dragBal = null;
  });

  for (const btn of $$('[data-inst]')) {
    btn.onclick = () => {
      sfx.click();
      inst = btn.dataset.inst;
      for (const b of $$('[data-inst]')) b.setAttribute('aria-pressed', String(b.dataset.inst === inst));
      setupInstrumentControls();
    };
  }

  function drawLabRoomBg() {
    // Bright laboratory wall + dark phenolic desk surface
    const wall = ctx.createLinearGradient(0, 0, 0, 385);
    wall.addColorStop(0, '#dce7f3');
    wall.addColorStop(1, '#eaf2fa');
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, W, 385);

    ctx.strokeStyle = 'rgba(130, 160, 194, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < W; x += 64) { ctx.moveTo(x, 0); ctx.lineTo(x, 385); }
    for (let y = 0; y < 385; y += 64) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();

    // Lab benchtop
    const desk = ctx.createLinearGradient(0, 382, 0, H);
    desk.addColorStop(0, '#364150');
    desk.addColorStop(0.1, '#2a3340');
    desk.addColorStop(0.92, '#202733');
    desk.addColorStop(1, '#5d402c');
    ctx.fillStyle = desk;
    ctx.fillRect(0, 382, W, H - 382);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(0, 382, W, 3);
  }

  function renderBalance() {
    const leftItems = balanceItems.filter(i => i.zone === 'left');
    const rightItems = balanceItems.filter(i => i.zone === 'right');
    const mL = leftItems.reduce((s, i) => s + i.mass, 0);
    const mR = rightItems.reduce((s, i) => s + i.mass, 0);
    const targetAng = Math.max(-0.24, Math.min(0.24, (mR - mL) * 0.0085));
    balVel += (targetAng - balAngle) * 0.08;
    balVel *= 0.84;
    balAngle += balVel;

    // Update balanced state readout
    const balanced = mL > 0 && mL === mR && Math.abs(balAngle) < 0.015;
    if (balanced) {
      const obj = leftItems.find(i => i.kind === 'obj') || rightItems.find(i => i.kind === 'obj');
      $('.mc-readout').textContent = obj ? `✓ 天平平衡！${obj.label} = ${mL} g` : `✓ 天平平衡 (${mL} g)`;
      markDone();
    } else {
      $('.mc-readout').textContent = `左盘 ${mL} g · 右盘 ${mR} g`;
    }

    // Balance stand & dial
    ctx.fillStyle = '#334155';
    ctx.beginPath(); ctx.roundRect(350, 360, 220, 26, 7); ctx.fill();
    ctx.fillStyle = '#b98332';
    ctx.fillRect(451, 175, 18, 188);
    // Dial plate
    ctx.fillStyle = '#fdfbf2';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(420, 290, 80, 44, 8); ctx.fill(); ctx.stroke();
    for (let i = -3; i <= 3; i++) {
      ctx.strokeStyle = i === 0 ? '#16a34a' : '#64748b';
      ctx.lineWidth = i === 0 ? 2.5 : 1.4;
      ctx.beginPath(); ctx.moveTo(460 + i * 10, 296); ctx.lineTo(460 + i * 10, i === 0 ? 314 : 308); ctx.stroke();
    }

    // Pivoting beam + pointer
    ctx.save();
    ctx.translate(460, 175);
    ctx.rotate(balAngle);
    const beamG = ctx.createLinearGradient(0, -10, 0, 10);
    beamG.addColorStop(0, '#f8dc8c'); beamG.addColorStop(1, '#b67a22');
    ctx.fillStyle = beamG;
    ctx.strokeStyle = '#5c3a0e';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-210, -8, 420, 16, 6); ctx.fill(); ctx.stroke();
    // Red downward pointer needle
    ctx.strokeStyle = balanced ? '#16a34a' : '#dc2626';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, 140); ctx.stroke();
    ctx.fillStyle = '#fff5b8';
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Left & Right hanging pans
    const lp = { x: 460 - Math.cos(balAngle) * 195, y: 175 - Math.sin(balAngle) * 195 + 115 };
    const rp = { x: 460 + Math.cos(balAngle) * 195, y: 175 + Math.sin(balAngle) * 195 + 115 };
    for (const [side, p, arr] of [['left', lp, leftItems], ['right', rp, rightItems]]) {
      const topY = p.y - 115;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, topY); ctx.lineTo(p.x - 56, p.y);
      ctx.moveTo(p.x, topY); ctx.lineTo(p.x + 56, p.y);
      ctx.stroke();
      const panG = ctx.createLinearGradient(p.x - 66, p.y, p.x + 66, p.y);
      panG.addColorStop(0, '#d8c298'); panG.addColorStop(0.5, '#f5e6c4'); panG.addColorStop(1, '#b69862');
      ctx.fillStyle = panG;
      ctx.strokeStyle = '#6c5124';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x - 68, p.y); ctx.lineTo(p.x + 68, p.y);
      ctx.quadraticCurveTo(p.x, p.y + 24, p.x - 68, p.y);
      ctx.fill(); ctx.stroke();
      // Position items neatly inside pan
      arr.forEach((it, idx) => {
        const span = (arr.length - 1) * 34;
        it.x = p.x - span / 2 + idx * 34;
        it.y = p.y - it.h / 2 + 2;
      });
    }

    // Tray labels on desk
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '700 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('待测物块（拖至左盘）', 55, 404);
    ctx.fillText('黄铜砝码组（拖至右盘）', 520, 404);

    // Draw all items
    for (const it of balanceItems) {
      ctx.save();
      ctx.translate(it.x, it.y);
      if (it.kind === 'weight') {
        const wg = ctx.createLinearGradient(-it.w / 2, 0, it.w / 2, 0);
        wg.addColorStop(0, '#c88b28'); wg.addColorStop(0.4, '#ffe285'); wg.addColorStop(1, '#9c6412');
        ctx.fillStyle = wg;
        ctx.strokeStyle = '#573507';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(-it.w / 2, -it.h / 2 + 6, it.w, it.h - 6, 4); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -it.h / 2 + 4, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#3d2202';
        ctx.font = '800 11.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(it.label, 0, 7);
      } else {
        ctx.fillStyle = it.color;
        ctx.strokeStyle = '#1f2937';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(-it.w / 2, -it.h / 2, it.w, it.h, 6); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '700 11.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(it.label, 0, 4);
      }
      ctx.restore();
    }
  }

  function renderSpring() {
    const totalG = springState.hooks.reduce((a, b) => a + b, 0);
    const forceN = (totalG / 1000) * springState.gVal;
    const targetStretch = Math.min(10, forceN) * 14.5;
    springState.vel += (targetStretch - springState.stretch) * 0.14;
    springState.vel *= 0.8;
    springState.stretch += springState.vel;

    $('.mc-readout').textContent = `总质量 ${totalG} g · 测力计示数 ${forceN.toFixed(2)} N · ${springState.gName}`;

    // Iron retort stand
    ctx.fillStyle = '#253142';
    ctx.fillRect(190, 366, 220, 20);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(236, 46, 14, 322);
    ctx.fillRect(236, 62, 190, 12);

    // Tubular transparent Newton spring dynamometer body
    const cx = 410, topY = 62;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(cx - 32, topY, 64, 184, 12); ctx.fill(); ctx.stroke();

    // Scale graduations 0..10 N
    ctx.fillStyle = '#1e293b';
    ctx.font = '700 11px sans-serif';
    ctx.textAlign = 'right';
    for (let n = 0; n <= 10; n++) {
      const y = topY + 20 + n * 14.5;
      ctx.strokeStyle = n % 2 === 0 ? '#1e293b' : '#94a3b8';
      ctx.lineWidth = n % 2 === 0 ? 1.8 : 1;
      ctx.beginPath(); ctx.moveTo(cx + 2, y); ctx.lineTo(cx + (n % 2 === 0 ? 16 : 11), y); ctx.stroke();
      if (n % 2 === 0) ctx.fillText(`${n}N`, cx + 28, y + 4);
    }

    // Coiled helical spring stretching dynamically!
    const ptrY = topY + 20 + springState.stretch;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, topY + 10);
    const coils = 12;
    for (let i = 1; i <= coils; i++) {
      const y = topY + 10 + ((ptrY - (topY + 10)) * i) / coils;
      ctx.lineTo(cx - 10 + (i % 2 ? -9 : 9), y);
    }
    ctx.lineTo(cx - 10, ptrY);
    ctx.stroke();

    // Red indicator bar
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(cx - 22, ptrY - 2.5, 28, 5);

    // Lower pull rod exits cleanly out the bottom of the scale tube!
    const hookY = topY + 190 + springState.stretch * 0.25;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 10, ptrY); ctx.lineTo(cx - 10, hookY);
    ctx.arc(cx - 10, hookY + 7, 7, -Math.PI / 2, Math.PI * 1.1);
    ctx.stroke();

    // Hanging slotted brass weights cleanly below cylinder
    springState.hooks.forEach((m, i) => {
      const wy = hookY + 15 + i * 24;
      const bw = m === 200 ? 48 : 36;
      const wg = ctx.createLinearGradient(cx - 10 - bw / 2, 0, cx - 10 + bw / 2, 0);
      wg.addColorStop(0, '#c28121'); wg.addColorStop(0.4, '#ffe182'); wg.addColorStop(1, '#985d0f');
      ctx.fillStyle = wg;
      ctx.strokeStyle = '#5a3609';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.roundRect(cx - 10 - bw / 2, wy, bw, 20, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#382002';
      ctx.font = '800 10.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${m}g`, cx - 10, wy + 14);
    });

    // Live data card on right side of bench
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(560, 100, 290, 210, 16); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 17px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('实时受力分析（F = m · g）', 584, 136);
    ctx.fillStyle = '#334155';
    ctx.font = '600 14.5px sans-serif';
    ctx.fillText(`挂钩总质量 m：${(totalG / 1000).toFixed(2)} kg`, 584, 174);
    ctx.fillText(`重力加速度 g：${springState.gVal} N/kg`, 584, 204);
    ctx.fillStyle = '#dc2626';
    ctx.font = '800 22px sans-serif';
    ctx.fillText(`弹力示数 F = ${forceN.toFixed(2)} N`, 584, 246);
    ctx.fillStyle = '#475569';
    ctx.font = '600 13px sans-serif';
    ctx.fillText(`弹簧伸长量 Δx = ${(springState.stretch / 14.5 * 1.2).toFixed(1)} cm`, 584, 282);
  }

  function renderIncline() {
    const rad = (incState.deg * Math.PI) / 180;
    const surf = SURFACES[incState.surfaceIdx];
    const g = 9.8;
    const sinA = Math.sin(rad), cosA = Math.cos(rad);
    const accel = g * (sinA - surf.mu * cosA); // m/s^2 along ramp
    const pullForce = incState.massKg * g * (sinA + surf.mu * cosA);

    if (incState.mode === 'slide') {
      if (accel > 0.02) {
        incState.time += 1 / 60;
        incState.cartVel += (accel * 0.00055);
        incState.cartPos -= incState.cartVel;
        if (incState.cartPos <= 0.1) {
          incState.cartPos = 0.1; incState.cartVel = 0; incState.mode = 'idle';
          sfx.bump(0.7);
        }
      } else {
        incState.mode = 'idle';
        $('.mc-status').textContent = `摩擦力足够大（tan${incState.deg}° ≤ ${surf.mu}），小车静止在斜面上不下滑！增大倾角或换更光滑的接触面试试。`;
      }
    } else if (incState.mode === 'pull') {
      incState.time += 1 / 60;
      incState.cartPos += 0.0055;
      if (incState.cartPos >= 0.88) {
        incState.cartPos = 0.88; incState.mode = 'idle'; sfx.pop(620);
      }
    }

    $('.mc-readout').textContent = `秒表 ${incState.time.toFixed(2)} s · 匀速拉升拉力 ${pullForce.toFixed(2)} N · 下滑加速度 ${Math.max(0, accel).toFixed(2)} m/s²`;

    // Inclined plane geometry anchored at bottom-left (160, 380), ramp length 520
    const ox = 160, oy = 380, L = 520;
    const tx = ox + Math.cos(rad) * L;
    const ty = oy - Math.sin(rad) * L;

    // Support stand under high end
    ctx.fillStyle = '#475569';
    ctx.fillRect(tx - 10, ty, 20, oy - ty);

    // Protractor arc at hinge
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ox, oy, 64, -rad, 0); ctx.stroke();
    ctx.fillStyle = '#0f766e';
    ctx.font = '800 14px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${incState.deg}°`, ox + 72, oy - 16);

    // Ramp plank with chosen surface texture
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(-rad);
    ctx.fillStyle = surf.color;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(0, -14, L, 16, 4); ctx.fill(); ctx.stroke();
    // Surface grain marks
    ctx.fillStyle = surf.grain;
    for (let x = 14; x < L - 14; x += 22) ctx.fillRect(x, -12, 10, 4);

    // Lab dynamics cart at cartPos * L
    const cx = incState.cartPos * L;
    ctx.fillStyle = '#2563eb';
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(cx - 34, -48, 68, 26, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '700 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('0.5 kg', cx, -31);
    // Wheels
    ctx.fillStyle = '#1e293b';
    ctx.beginPath(); ctx.arc(cx - 20, -21, 8, 0, Math.PI * 2); ctx.arc(cx + 20, -21, 8, 0, Math.PI * 2); ctx.fill();

    // Pulling spring scale force arrow when pulling
    if (incState.mode === 'pull') {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(cx + 34, -35); ctx.lineTo(cx + 96, -35); ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.font = '800 13px sans-serif';
      ctx.fillText(`F = ${pullForce.toFixed(2)} N`, cx + 66, -46);
    }
    ctx.restore();

    // Lab digital stopwatch card at top-left
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(38, 34, 176, 86, 14); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('实验室电子秒表', 126, 58);
    ctx.fillStyle = '#4ade80';
    ctx.font = '800 30px monospace';
    ctx.fillText(`${incState.time.toFixed(2)}s`, 126, 98);
  }

  let rafId = 0;
  function render() {
    if (destroyed) return;
    drawLabRoomBg();
    if (inst === 'balance') renderBalance();
    else if (inst === 'spring') renderSpring();
    else renderIncline();
    rafId = requestAnimationFrame(render);
  }

  setupInstrumentControls();
  rafId = requestAnimationFrame(render);
  return () => { destroyed = true; cancelAnimationFrame(rafId); };
}
