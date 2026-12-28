// Chemistry Lab: PhET Simplified Chinese Official Simulations + NOBOOK Open Platform slot + 118 Periodic Table + local offline fallback.
import ELEMENTS from '../data/elements.json';
import { sfx } from '../audio.js';
import { mountExternalLabShell } from './external-lab.js';
import { mountLocalChemistryBench } from './chemistry-local.js';

function renderBohrSvg(el) {
  const shells = el.sh || [1];
  const rings = shells.map((count, idx) => {
    const r = 24 + idx * 14;
    const dots = Array.from({ length: count }, (_, j) => {
      const a = (Math.PI * 2 * j) / count - Math.PI / 2;
      return `<circle cx="${(120 + r * Math.cos(a)).toFixed(1)}" cy="${(120 + r * Math.sin(a)).toFixed(1)}" r="3.2" fill="#38bdf8" stroke="#0c4a6e" stroke-width="1"/>`;
    }).join('');
    return `<circle cx="120" cy="120" r="${r}" fill="none" stroke="rgba(148,197,255,.42)" stroke-width="1.2"/>${dots}`;
  }).join('');
  return `<svg class="bohr-svg" viewBox="0 0 240 240" aria-hidden="true">${rings}
    <circle cx="120" cy="120" r="15" fill="url(#nuc-grad)"/>
    <defs><radialGradient id="nuc-grad" cx="35%" cy="30%"><stop offset="0%" stop-color="#ffd584"/><stop offset="100%" stop-color="#e85d3f"/></radialGradient></defs>
    <text x="120" y="125" text-anchor="middle" fill="#fff" font-size="13" font-weight="800">${el.s}</text></svg>`;
}

function mountPeriodicTable(slot) {
  slot.innerHTML = `
    <div class="ch-view-periodic">
      <div class="pt-wrap">
        <div class="pt-grid" role="grid" aria-label="118元素周期表"></div>
        <aside class="pt-detail"></aside>
      </div>
    </div>
  `;
  const $ = s => slot.querySelector(s);
  const $$ = s => [...slot.querySelectorAll(s)];
  function selectElement(el) {
    for (const cell of $$('.pt-cell')) cell.setAttribute('aria-selected', String(Number(cell.dataset.num) === el.n));
    $('.pt-detail').innerHTML = `
      <div class="pt-card-head"><span class="pt-num">No.${el.n}</span><span class="pt-cat cat-${el.c}">${el.cz} · ${el.p}</span></div>
      <div class="pt-hero">${renderBohrSvg(el)}<div class="pt-meta"><h3>${el.zh} <span>${el.s}</span></h3><small>${el.en}</small><p>相对原子质量：<b>${el.m}</b></p><p>电子排布：<b>${el.sh.join(' · ')}</b></p></div></div>
      <p class="pt-note">${el.note}</p>`;
  }
  $('.pt-grid').innerHTML = ELEMENTS.map(el => `
    <button type="button" class="pt-cell cat-${el.c}" data-num="${el.n}" style="grid-column:${el.x};grid-row:${el.y}" title="${el.n} ${el.zh} (${el.s})">
      <span class="el-n">${el.n}</span><b class="el-s">${el.s}</b><span class="el-z">${el.zh}</span>
    </button>`).join('');
  for (const cell of $$('.pt-cell')) cell.onclick = () => { sfx.click(); selectElement(ELEMENTS[Number(cell.dataset.num) - 1]); };
  selectElement(ELEMENTS[0]);
}

export function mountChemistryLab(container, host) {
  return mountExternalLabShell(container, host, {
    subject: 'chemistry',
    badgeName: '分子设计师',
    title: '化学仿真实验室',
    subtitle: '化学小屋 · 真实互动化学实验台（PhET 中文仿真 / NOBOOK 接入）',
    extraTab: { label: '元素周期表 (118)', mount: mountPeriodicTable },
    mountFallback: mountLocalChemistryBench
  });
}
