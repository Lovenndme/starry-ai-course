// NOBOOK-style Realistic Ray-Optics Lab Workbench: lasers, convex/concave lenses, mirrors, glass prism rainbow dispersion, screen.
import { sfx } from '../audio.js';

const W = 920;
const H = 500;

const OPT_TOOLS = [
  { type: 'laser', label: '激光器', desc: '三线平行光/单束光' },
  { type: 'convex', label: '凸透镜', desc: '汇聚光线 (f=130)' },
  { type: 'concave', label: '凹透镜', desc: '发散光线 (f=-130)' },
  { type: 'mirror', label: '平面镜', desc: '自由旋转反射光路' },
  { type: 'prism', label: '三棱镜', desc: '白光色散七色彩虹' },
  { type: 'screen', label: '光屏', desc: '承接聚焦光斑' }
];

const SPECTRUM = [
  { n: 1.46, color: '#ff4242' },
  { n: 1.485, color: '#ff922b' },
  { n: 1.51, color: '#ffd43b' },
  { n: 1.535, color: '#40c057' },
  { n: 1.56, color: '#339af0' },
  { n: 1.585, color: '#5c7cfa' },
  { n: 1.615, color: '#b197fc' }
];

function intersectSegment(ox, oy, dx, dy, x1, y1, x2, y2) {
  const sx = x2 - x1, sy = y2 - y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = x1 - ox, qpy = y1 - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t > 1.2 && u >= 0 && u <= 1) {
    return { t, u, x: ox + dx * t, y: oy + dy * t };
  }
  return null;
}

function norm(x, y) {
  const m = Math.hypot(x, y) || 1;
  return { x: x / m, y: y / m };
}

function prismVerts(p) {
  const r = 64;
  const pts = [];
  for (let i = 0; i < 3; i++) {
    const a = p.angle - Math.PI / 2 + (i * Math.PI * 2) / 3;
    pts.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r });
  }
  return pts;
}

function elemSeg(e) {
  const half = e.len / 2;
  const tx = -Math.sin(e.angle), ty = Math.cos(e.angle);
  return { x1: e.x - tx * half, y1: e.y - ty * half, x2: e.x + tx * half, y2: e.y + ty * half, tx, ty, nx: Math.cos(e.angle), ny: Math.sin(e.angle) };
}

function refract(dx, dy, nx, ny, n1, n2) {
  let dot = dx * nx + dy * ny;
  let rnx = nx, rny = ny;
  if (dot > 0) { rnx = -nx; rny = -ny; dot = -dot; }
  const eta = n1 / n2;
  const k = 1 - eta * eta * (1 - dot * dot);
  if (k < 0) {
    // Total internal reflection!
    const r = norm(dx - 2 * dot * rnx, dy - 2 * dot * rny);
    return { dx: r.x, dy: r.y, tir: true };
  }
  const rx = eta * dx - (eta * dot + Math.sqrt(k)) * rnx;
  const ry = eta * dy - (eta * dot + Math.sqrt(k)) * rny;
  const out = norm(rx, ry);
  return { dx: out.x, dy: out.y, tir: false };
}

export function mountOpticsBench(container, host, onProgress) {
  container.innerHTML = `
    <div class="wb-strip">
      <div class="preset-group">
        <span class="strip-label">经典光路</span>
        <button type="button" class="chip" data-preset="convex">凸透镜聚光</button>
        <button type="button" class="chip" data-preset="prism">三棱镜色散</button>
        <button type="button" class="chip" data-preset="periscope">双镜潜望镜</button>
        <button type="button" class="chip" data-preset="concave">凹透镜发散</button>
        <button type="button" class="chip" data-preset="empty">清空光具座</button>
      </div>
      <div class="ctrl-group">
        <label class="mini-check"><input type="checkbox" class="op-triple" checked>三线平行光</label>
        <button type="button" class="lab-btn op-mode-del" aria-pressed="false">移除器材</button>
      </div>
    </div>
    <div class="wb-body">
      <aside class="wb-rack" aria-label="光学器材架">
        <h4>光学器材（点击放上光具座）</h4>
        <div class="rack-list">
          ${OPT_TOOLS.map(d => `<button type="button" class="rack-btn" data-add="${d.type}"><b>${d.label}</b><small>${d.desc}</small></button>`).join('')}
        </div>
        <div class="wb-guide-card">
          <b>操作提示</b>
          <ul>
            <li><b>移动</b>：直接拖动激光器、透镜、棱镜或平面镜。</li>
            <li><b>旋转</b>：拖动器材旁边的<b>白色圆点手柄</b>自由调角度！</li>
            <li>试试把白光射向三棱镜，观察真实七色彩虹色散！</li>
          </ul>
        </div>
      </aside>
      <div class="wb-stage-box">
        <canvas class="wb-canvas op-canvas" width="${W}" height="${H}"></canvas>
        <div class="wb-hud">
          <span class="op-status">拖动透镜、三棱镜或旋转平面镜手柄，实时观察光的折射、反射与色散！</span>
          <span class="op-readout">光学暗室 · 实时光追</span>
        </div>
      </div>
    </div>
  `;

  const $ = s => container.querySelector(s);
  const $$ = s => [...container.querySelectorAll(s)];
  const canvas = $('.op-canvas');
  const ctx = canvas.getContext('2d');

  let nextId = 1;
  let elems = [];
  let tripleBeam = true;
  let deleteMode = false;
  let dragItem = null;
  let dragMode = null; // 'move' | 'rotate'
  let dragOff = { x: 0, y: 0 };
  let destroyed = false;
  let interacted = 0;

  function addElem(type, x, y, angle = 0, extra = {}) {
    const e = { id: 'o' + (nextId++), type, x, y, angle, len: type === 'screen' ? 160 : 140, f: type === 'concave' ? -130 : 130, white: false, ...extra };
    elems.push(e);
    return e;
  }

  function loadPreset(name) {
    elems = [];
    nextId = 1;
    if (name === 'convex') {
      tripleBeam = true;
      $('.op-triple').checked = true;
      addElem('laser', 140, 250, 0, { white: false });
      addElem('convex', 410, 250, 0, { len: 165, f: 140 });
      addElem('screen', 550, 250, 0, { len: 170 });
      $('.op-status').textContent = '平行光经凸透镜折射汇聚于焦点 F！左右拖动右侧「光屏」，找到最亮最细的聚焦点。';
    } else if (name === 'prism') {
      tripleBeam = false;
      $('.op-triple').checked = false;
      addElem('laser', 145, 292, -0.17, { white: true });
      addElem('prism', 415, 255, 0.04);
      addElem('screen', 770, 368, 0.04, { len: 230 });
      $('.op-status').textContent = '牛顿色散实验！旋转三棱镜手柄，观察白光被分解为红橙黄绿蓝靛紫七色光谱！';
    } else if (name === 'periscope') {
      tripleBeam = true;
      $('.op-triple').checked = true;
      addElem('laser', 140, 360, 0);
      addElem('mirror', 390, 360, -Math.PI / 4, { len: 120 });
      addElem('mirror', 390, 145, Math.PI * 0.75, { len: 120 });
      addElem('screen', 720, 145, 0, { len: 150 });
      $('.op-status').textContent = '双平面镜潜望镜光路！转动两面平面镜角度，体验反射角等于入射角。';
    } else if (name === 'concave') {
      tripleBeam = true;
      $('.op-triple').checked = true;
      addElem('laser', 140, 250, 0);
      addElem('concave', 430, 250, 0, { len: 160, f: -135 });
      addElem('screen', 720, 250, 0, { len: 190 });
      $('.op-status').textContent = '凹透镜使平行光发散，虚线反向延长相交于虚焦点！';
    } else {
      addElem('laser', 140, 250, 0);
      $('.op-status').textContent = '已清空光具座！从左侧添加透镜、平面镜或三棱镜自由搭光路。';
    }
  }

  function traceRay(ox, oy, dx, dy, color, nCur, depth, insidePrismId, segments, virtuals, spots) {
    if (depth > 12) return;
    let best = null;
    for (const e of elems) {
      if (e.type === 'laser') continue;
      if (e.type === 'prism') {
        const vs = prismVerts(e);
        for (let i = 0; i < 3; i++) {
          const p1 = vs[i], p2 = vs[(i + 1) % 3];
          const hit = intersectSegment(ox, oy, dx, dy, p1.x, p1.y, p2.x, p2.y);
          if (hit && (!best || hit.t < best.t)) {
            const ex = p2.x - p1.x, ey = p2.y - p1.y;
            const nVec = norm(ey, -ex);
            best = { ...hit, elem: e, nx: nVec.x, ny: nVec.y };
          }
        }
      } else {
        const seg = elemSeg(e);
        const hit = intersectSegment(ox, oy, dx, dy, seg.x1, seg.y1, seg.x2, seg.y2);
        if (hit && (!best || hit.t < best.t)) {
          best = { ...hit, elem: e, seg };
        }
      }
    }

    if (!best) {
      segments.push({ x1: ox, y1: oy, x2: ox + dx * 1200, y2: oy + dy * 1200, color });
      return;
    }

    segments.push({ x1: ox, y1: oy, x2: best.x, y2: best.y, color });
    const e = best.elem;

    if (e.type === 'screen') {
      spots.push({ x: best.x, y: best.y, color });
      return;
    }
    if (e.type === 'mirror') {
      const nx = best.seg.nx, ny = best.seg.ny;
      const dot = dx * nx + dy * ny;
      const r = norm(dx - 2 * dot * nx, dy - 2 * dot * ny);
      traceRay(best.x, best.y, r.x, r.y, color, 1, depth + 1, null, segments, virtuals, spots);
      return;
    }
    if (e.type === 'convex' || e.type === 'concave') {
      // Exact thin-lens deflection along optical axis (nx, ny)
      const { tx, ty, nx, ny } = best.seg;
      const h = (best.x - e.x) * tx + (best.y - e.y) * ty;
      const dirSign = (dx * nx + dy * ny) >= 0 ? 1 : -1;
      const ax = nx * dirSign, ay = ny * dirSign;
      const cosA = Math.max(0.25, dx * ax + dy * ay);
      const slope = (dx * tx + dy * ty) / cosA;
      const newSlope = slope - h / e.f;
      const out = norm(ax + tx * newSlope, ay + ty * newSlope);
      if (e.type === 'concave') {
        virtuals.push({ x1: best.x, y1: best.y, x2: best.x - out.x * 220, y2: best.y - out.y * 220, color });
      }
      traceRay(best.x, best.y, out.x, out.y, color, 1, depth + 1, null, segments, virtuals, spots);
      return;
    }
    if (e.type === 'prism') {
      const entering = insidePrismId !== e.id;
      if (entering && color === '#ffffff') {
        // Disperse white beam into 7 chromatic rays via Snell's law!
        for (const band of SPECTRUM) {
          const r = refract(dx, dy, best.nx, best.ny, 1.0, band.n);
          traceRay(best.x, best.y, r.dx, r.dy, band.color, band.n, depth + 1, r.tir ? null : e.id, segments, virtuals, spots);
        }
      } else {
        const n1 = entering ? 1.0 : nCur;
        const n2 = entering ? 1.52 : 1.0;
        const r = refract(dx, dy, best.nx, best.ny, n1, n2);
        const nextInside = r.tir ? insidePrismId : (entering ? e.id : null);
        traceRay(best.x, best.y, r.dx, r.dy, color, nextInside ? n2 : 1.0, depth + 1, nextInside, segments, virtuals, spots);
      }
    }
  }

  function handlePos(e) {
    const dist = e.type === 'prism' ? 80 : e.type === 'laser' ? 56 : e.len / 2 + 18;
    const a = e.type === 'laser' ? e.angle : e.angle + Math.PI / 2;
    return { x: e.x + Math.cos(a) * dist, y: e.y + Math.sin(a) * dist };
  }

  function ptOf(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
  }

  canvas.addEventListener('pointerdown', ev => {
    const pt = ptOf(ev);
    canvas.setPointerCapture(ev.pointerId);
    for (let i = elems.length - 1; i >= 0; i--) {
      const e = elems[i];
      const hp = handlePos(e);
      if (!deleteMode && Math.hypot(pt.x - hp.x, pt.y - hp.y) <= 14) {
        dragItem = e; dragMode = 'rotate';
        return;
      }
      const hitDist = e.type === 'prism' ? 54 : e.type === 'laser' ? 40 : 42;
      if (Math.hypot(pt.x - e.x, pt.y - e.y) <= hitDist) {
        if (deleteMode) {
          elems.splice(i, 1); sfx.click(); return;
        }
        dragItem = e; dragMode = 'move';
        dragOff = { x: pt.x - e.x, y: pt.y - e.y };
        return;
      }
    }
  });

  canvas.addEventListener('pointermove', ev => {
    if (!dragItem) return;
    const pt = ptOf(ev);
    if (dragMode === 'move') {
      dragItem.x = Math.max(45, Math.min(W - 45, pt.x - dragOff.x));
      dragItem.y = Math.max(45, Math.min(H - 45, pt.y - dragOff.y));
    } else if (dragMode === 'rotate') {
      const a = Math.atan2(pt.y - dragItem.y, pt.x - dragItem.x);
      dragItem.angle = dragItem.type === 'laser' ? a : a - Math.PI / 2;
    }
    if (++interacted === 18) onProgress('optics');
  });

  canvas.addEventListener('pointerup', () => { dragItem = null; dragMode = null; });

  for (const btn of $$('[data-add]')) {
    btn.onclick = () => {
      deleteMode = false;
      $('.op-mode-del').setAttribute('aria-pressed', 'false');
      addElem(btn.dataset.add, 340 + (elems.length % 4) * 70, 220 + (elems.length % 3) * 45, 0, { white: btn.dataset.add === 'laser' && elems.some(e => e.type === 'prism') });
      sfx.pop(560);
    };
  }
  for (const btn of $$('[data-preset]')) {
    btn.onclick = () => { sfx.click(); loadPreset(btn.dataset.preset); };
  }
  $('.op-triple').onchange = e => { tripleBeam = e.target.checked; sfx.click(); };
  $('.op-mode-del').onclick = () => {
    deleteMode = !deleteMode;
    $('.op-mode-del').setAttribute('aria-pressed', String(deleteMode));
    sfx.click();
  };

  let rafId = 0;
  function render() {
    if (destroyed) return;
    // Optical darkroom rail benchtop
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0c1324');
    bg.addColorStop(1, '#142038');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle optical bench ruler line along horizontal center
    ctx.strokeStyle = 'rgba(130, 185, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(20, 250); ctx.lineTo(W - 20, 250); ctx.stroke();
    ctx.fillStyle = 'rgba(148, 197, 255, 0.28)';
    ctx.font = '600 10px sans-serif';
    ctx.textAlign = 'center';
    for (let x = 60; x < W - 40; x += 50) {
      ctx.beginPath(); ctx.moveTo(x, 245); ctx.lineTo(x, 255); ctx.stroke();
      ctx.fillText(`${(x - 60) / 10}cm`, x, 268);
    }

    // Trace all rays from lasers
    const segments = [];
    const virtuals = [];
    const spots = [];
    for (const e of elems) {
      if (e.type !== 'laser') continue;
      const dx = Math.cos(e.angle), dy = Math.sin(e.angle);
      const px = -dy, py = dx;
      const offsets = tripleBeam ? [-30, 0, 30] : [0];
      const col = e.white ? '#ffffff' : '#ff4d4f';
      for (const off of offsets) {
        const sx = e.x + dx * 34 + px * off;
        const sy = e.y + dy * 34 + py * off;
        traceRay(sx, sy, dx, dy, col, 1.0, 0, null, segments, virtuals, spots);
      }
    }

    // Virtual ray extensions (dashed)
    ctx.save();
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 1.6;
    for (const v of virtuals) {
      ctx.strokeStyle = v.color;
      ctx.globalAlpha = 0.36;
      ctx.beginPath(); ctx.moveTo(v.x1, v.y1); ctx.lineTo(v.x2, v.y2); ctx.stroke();
    }
    ctx.restore();

    // Glowing light beams
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of segments) {
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    }
    for (const sp of spots) {
      const g = ctx.createRadialGradient(sp.x, sp.y, 1, sp.x, sp.y, 14);
      g.addColorStop(0, sp.color);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sp.x, sp.y, 14, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Draw optical instruments
    for (const e of elems) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle);

      if (e.type === 'laser') {
        const body = ctx.createLinearGradient(0, -18, 0, 18);
        body.addColorStop(0, '#94a3b8'); body.addColorStop(0.5, '#475569'); body.addColorStop(1, '#1e293b');
        ctx.fillStyle = body;
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.roundRect(-36, -24, 70, 48, 8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = e.white ? '#ffffff' : '#ff4d4f';
        ctx.fillRect(28, -14, 7, 28);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '700 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(e.white ? '白光源' : '激光器', -4, 4);
      } else if (e.type === 'convex') {
        const h = e.len / 2;
        const g = ctx.createLinearGradient(-16, 0, 16, 0);
        g.addColorStop(0, 'rgba(130, 215, 255, 0.34)');
        g.addColorStop(0.5, 'rgba(205, 244, 255, 0.56)');
        g.addColorStop(1, 'rgba(130, 215, 255, 0.34)');
        ctx.fillStyle = g;
        ctx.strokeStyle = '#9be4ff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(0, -h);
        ctx.quadraticCurveTo(22, 0, 0, h);
        ctx.quadraticCurveTo(-22, 0, 0, -h);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Focal markers F
        ctx.fillStyle = '#fde68a';
        ctx.beginPath(); ctx.arc(e.f, 0, 3.2, 0, Math.PI * 2); ctx.arc(-e.f, 0, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('F', e.f, -8); ctx.fillText('F', -e.f, -8);
      } else if (e.type === 'concave') {
        const h = e.len / 2;
        ctx.fillStyle = 'rgba(140, 215, 255, 0.38)';
        ctx.strokeStyle = '#9be4ff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-14, -h); ctx.lineTo(14, -h);
        ctx.quadraticCurveTo(2, 0, 14, h); ctx.lineTo(-14, h);
        ctx.quadraticCurveTo(-2, 0, -14, -h);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.beginPath(); ctx.arc(Math.abs(e.f), 0, 3.2, 0, Math.PI * 2); ctx.arc(-Math.abs(e.f), 0, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('F', -Math.abs(e.f), -8);
      } else if (e.type === 'mirror') {
        const h = e.len / 2;
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(-4, -h, 8, e.len);
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-4, -h); ctx.lineTo(-4, h); ctx.stroke();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.4;
        for (let y = -h + 6; y < h; y += 10) {
          ctx.beginPath(); ctx.moveTo(4, y); ctx.lineTo(11, y - 6); ctx.stroke();
        }
      } else if (e.type === 'screen') {
        const h = e.len / 2;
        ctx.fillStyle = '#f1f5f9';
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(-5, -h, 12, e.len, 4); ctx.fill(); ctx.stroke();
      } else if (e.type === 'prism') {
        ctx.restore();
        const vs = prismVerts(e);
        ctx.save();
        ctx.fillStyle = 'rgba(186, 234, 255, 0.24)';
        ctx.strokeStyle = '#b4ecff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(vs[0].x, vs[0].y); ctx.lineTo(vs[1].x, vs[1].y); ctx.lineTo(vs[2].x, vs[2].y);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      // Rotation handle dot
      const hp = handlePos(e);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.arc(hp.x, hp.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    rafId = requestAnimationFrame(render);
  }

  loadPreset('convex');
  rafId = requestAnimationFrame(render);
  return () => { destroyed = true; cancelAnimationFrame(rafId); };
}
