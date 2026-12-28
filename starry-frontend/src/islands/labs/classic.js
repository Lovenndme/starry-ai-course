// Retained polished quests for English Town & Maths Castle (Phase 2 upgrade targets).
import { sfx } from '../audio.js';

export function createEnglishTask(guideImage) {
  return {
    scene: `<svg class="crossing" viewBox="0 0 940 334" aria-hidden="true">
      <g class="bridge" stroke-linejoin="round" stroke-linecap="round">
        <path d="M294 246q170-12 342 0v54H294Z" fill="#0d4a7a" opacity=".18"/>
        <path d="M332 230v66h20v-66m216 0v66h20v-66" fill="#8f4c24" stroke="#542815" stroke-width="4"/>
        <path d="M338 232v62m236-62v62" stroke="#b96d3a" stroke-width="4"/>
        <path d="M286 226q178-30 356 0v22q-178-28-356 0Z" fill="#b9652f" stroke="#542815" stroke-width="4"/>
        <path d="M286 218q178-30 356 0v11q-178-28-356 0Z" fill="#ffd282" stroke="#542815" stroke-width="3.5"/>
        <path d="M296 184q168-28 336 0v10q-168-28-336 0Z" fill="#ffc469" stroke="#542815" stroke-width="3.5"/>
        ${[304, 366, 430, 494, 558, 620].map((x, i) => {
          const lift = [1, 9, 13, 13, 9, 1][i];
          return `<rect x="${x}" y="${176 - lift}" width="12" height="46" rx="3" fill="#df8f41" stroke="#542815" stroke-width="3.5"/>`;
        }).join('')}
        <circle cx="310" cy="171" r="6" fill="#fff2a6" stroke="#854516" stroke-width="2.5"/>
        <circle cx="626" cy="171" r="6" fill="#fff2a6" stroke="#854516" stroke-width="2.5"/>
        <path d="M324 298h36m202 0h38m-150 6h46" stroke="#dff9ff" stroke-width="3.5" opacity=".88"/>
      </g>
      <g class="craft" stroke-linejoin="round" stroke-linecap="round">
        <path d="M442 164v98" stroke="#66341a" stroke-width="6"/>
        <path d="M447 170q50 24 52 74h-52Z" fill="#fff9e8" stroke="#6a3a1e" stroke-width="4"/>
        <path d="M451 184q28 16 32 52" fill="none" stroke="#ffe1a6" stroke-width="5"/>
        <path d="M442 166l-24 10 24 9Z" fill="#f25e52" stroke="#6a2923" stroke-width="3"/>
        <path d="M366 256h174l-26 38H392Z" fill="#c16830" stroke="#532418" stroke-width="5"/>
        <path d="M370 261h166" stroke="#ffdb86" stroke-width="9"/>
        <path d="M390 276h126" stroke="#994b1f" stroke-width="4"/>
        <path d="M382 300q70 8 140 0m-114 11q46 6 92 0" fill="none" stroke="#d5fbff" stroke-width="4.5"/>
      </g>
    </svg>
    <img class="courier" src="${guideImage}" alt="带信的小蓝">
    <svg class="mail-glint" viewBox="0 0 22 28" aria-hidden="true"><use href="#glint"/></svg>`,
    prompt: '小蓝要去河对岸送信。用一个英文单词变出过河的工具吧！',
    controls: `<form class="word"><input maxlength="32" placeholder="输入英文单词" aria-label="英文单词" spellcheck="false" autocomplete="off" autocapitalize="off" lang="en">
      <button class="primary" type="submit">变出来</button></form>
      <button class="clue" type="button">看看提示</button>`,
    init({ $, hint, complete, nudge }) {
      const input = $('.word input');
      let clues = 0;
      $('.clue').onclick = () => {
        sfx.click();
        hint(++clues === 1 ? '可以在河上搭一座桥，也可以乘一艘小船。' : '试试 bridge（桥）或 boat（船）。');
        input.focus({ preventScroll: true });
      };
      $('.word').onsubmit = event => {
        event.preventDefault();
        const word = input.value.trim().toLowerCase().replace(/[.!?。！]+$/, '').replace(/\s+/g, ' ')
          .replace(/^(a|an|the) /, '')
          .replace(/^(?:(?:long|small|wooden|wood|big|little|old|new) ){1,2}/, '');
        const bridge = ['bridge', 'footbridge', 'drawbridge'].includes(word);
        const boats = { boat: '小船', raft: '木筏', ship: '船', ferry: '渡船', canoe: '独木舟', sailboat: '帆船', rowboat: '划艇' };
        if (!bridge && !Object.hasOwn(boats, word)) {
          sfx.wrong();
          nudge($('.word'));
          hint(!word ? '先输入一个英文单词。' : '小蓝还没变出这个工具。想一想，桥或船的英文怎么拼？');
          input.focus({ preventScroll: true });
          input.select();
          return;
        }
        $('.scene').classList.add(bridge ? 'by-bridge' : 'by-boat');
        complete(bridge ? word + ' 让两岸连起来了，小蓝把信送到了！' : '你用 ' + word + ' 变出了' + boats[word] + '，小蓝把信送到了！');
      };
      if (matchMedia('(pointer:fine)').matches) input.focus({ preventScroll: true });
    }
  };
}

const clockTicks = Array.from({ length: 60 }, (_, i) =>
  `<path transform="rotate(${i * 6} 100 100)" d="M100 15v${i % 5 ? 4 : 9}" stroke="${i % 5 ? '#7c96b8' : '#2c5386'}" stroke-width="${i % 5 ? 1.4 : 3}" stroke-linecap="round"/>`).join('');
const clockFace = Array.from({ length: 12 }, (_, i) =>
  `<text x="${100 + 64 * Math.sin(i * Math.PI / 6)}" y="${106 - 64 * Math.cos(i * Math.PI / 6)}">${i || 12}</text>`).join('');

function sectorPath(startMin, currentMin) {
  const delta = currentMin - startMin;
  if (delta <= 0) return '';
  const r = 74;
  const a0 = ((startMin % 60) * 6 - 90) * Math.PI / 180;
  const a1 = ((currentMin % 60) * 6 - 90) * Math.PI / 180;
  const x0 = 100 + r * Math.cos(a0);
  const y0 = 100 + r * Math.sin(a0);
  const x1 = 100 + r * Math.cos(a1);
  const y1 = 100 + r * Math.sin(a1);
  const large = delta > 30 ? 1 : 0;
  if (delta >= 60) return `M100 100 m-${r},0 a${r},${r} 0 1,0 ${r * 2},0 a${r},${r} 0 1,0 -${r * 2},0`;
  return `M100 100 L${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`;
}

export const mathsTask = {
  scene: `<svg class="clock" viewBox="0 0 200 200" text-anchor="middle" aria-hidden="true">
    <defs>
      <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffe285"/><stop offset="50%" stop-color="#f5b73b"/><stop offset="100%" stop-color="#c4781c"/></linearGradient>
    </defs>
    <circle cx="100" cy="100" r="96" fill="url(#brass)" stroke="#62341c" stroke-width="5"/>
    <circle cx="100" cy="100" r="88" fill="#fffdf2" stroke="#b66b24" stroke-width="3"/>
    <path id="elapsed" d="" fill="#ffbd2e" fill-opacity=".34" stroke="#e59a14" stroke-width="1.4" stroke-linejoin="round"/>
    ${clockTicks}
    <g fill="#1c3866" font-weight="800" font-size="16.5">${clockFace}</g>
    <g stroke-linecap="round">
      <path id="hours" d="M100 106V58" stroke="#1b4677" stroke-width="9"/>
      <path id="minutes" d="M100 110V30" stroke="#e35b26" stroke-width="5"/>
      <circle cx="100" cy="100" r="8" fill="#ffd25a" stroke="#6c391d" stroke-width="3"/>
      <circle cx="98" cy="98" r="2.2" fill="#fff9d6"/>
    </g></svg>`,
  prompt: '现在是 2:10，飞艇再过 35 分钟起飞。把钟拨到起飞时间。',
  controls: `<div class="stepper"><button class="minus" aria-label="减五分钟">−5 分</button>
    <output aria-live="polite" class="readout"></output>
    <button class="plus" aria-label="加五分钟">+5 分</button><button class="primary verify">对时</button></div>`,
  init({ $, panel, hint, complete, nudge }) {
    let time = 130;
    const setTime = increment => {
      const next = Math.max(130, Math.min(190, time + increment));
      if (increment && next === time) return;
      time = next;
      if (increment) sfx.tick();
      $('.minus').disabled = time <= 130;
      $('.plus').disabled = time >= 190;
      $('.readout').textContent = Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0');
      $('#hours').setAttribute('transform', 'rotate(' + time / 2 + ' 100 100)');
      $('#minutes').setAttribute('transform', 'rotate(' + time * 6 + ' 100 100)');
      $('#elapsed').setAttribute('d', sectorPath(130, time));
      hint('');
    };
    setTime(0);
    $('.minus').onclick = () => setTime(-5);
    $('.plus').onclick = () => setTime(5);
    const onKey = event => {
      if (!panel.open || $('.quest.passed')) return;
      if (event.key === 'ArrowLeft') { event.preventDefault(); setTime(-5); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); setTime(5); }
    };
    document.addEventListener('keydown', onKey);
    $('.verify').onclick = () => {
      if (time === 165) {
        complete('2:10 往后拨 7 个大格，每格 5 分钟，正好是 2:45。');
      } else {
        sfx.wrong();
        nudge($('.readout'));
        hint('从 2:10 到现在走了 ' + (time - 130) + ' 分钟。' + (time < 165 ? '还没到起飞时间。' : '拨得有些快了，往回拨一点吧。'));
      }
    };
    return () => document.removeEventListener('keydown', onKey);
  }
};
