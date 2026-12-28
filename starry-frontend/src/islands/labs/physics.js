// Physics Workshop: PhET Simplified Chinese Official Simulations + NOBOOK Open Platform slot + local offline fallback.
import { mountExternalLabShell } from './external-lab.js';
import { mountCircuitBench } from './physics-circuit.js';
import { mountOpticsBench } from './physics-optics.js';
import { mountMechanicsBench } from './physics-mechanics.js';
import { sfx } from '../audio.js';

function mountLocalPhysicsFallback(slot, host) {
  slot.innerHTML = `
    <div class="wb-strip">
      <div class="preset-group">
        <span class="strip-label">本地离线实验台</span>
        <button type="button" class="chip" data-local="circuit" aria-pressed="true">⚡ 电学电路台</button>
        <button type="button" class="chip" data-local="optics" aria-pressed="false">🔦 光学光具座</button>
        <button type="button" class="chip" data-local="mechanics" aria-pressed="false">⚖ 力学仪器台</button>
      </div>
    </div>
    <div class="local-ph-body"></div>
  `;
  const body = slot.querySelector('.local-ph-body');
  let curCleanup = null;
  const onDone = () => {
    if (!host.isComplete('physics')) {
      host.markComplete('physics');
      sfx.win();
      host.celebrate();
      host.notify('完成实验探索，点亮「平衡大师」徽章！');
    }
  };
  const open = key => {
    if (curCleanup) curCleanup();
    for (const b of slot.querySelectorAll('[data-local]')) {
      b.setAttribute('aria-pressed', String(b.dataset.local === key));
    }
    body.innerHTML = '';
    if (key === 'circuit') curCleanup = mountCircuitBench(body, host, onDone);
    else if (key === 'optics') curCleanup = mountOpticsBench(body, host, onDone);
    else curCleanup = mountMechanicsBench(body, host, onDone);
  };
  for (const b of slot.querySelectorAll('[data-local]')) {
    b.onclick = () => { sfx.click(); open(b.dataset.local); };
  }
  open('circuit');
  return () => { if (curCleanup) curCleanup(); };
}

export function mountPhysicsLab(container, host) {
  return mountExternalLabShell(container, host, {
    subject: 'physics',
    badgeName: '平衡大师',
    title: '物理仿真实验室',
    subtitle: '物理工坊 · 真实互动物理实验台（PhET 中文仿真 / NOBOOK 接入）',
    mountFallback: mountLocalPhysicsFallback
  });
}
