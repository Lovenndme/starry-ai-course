import { memo, useId, type PointerEvent } from 'react';
import { ChatIcon } from './XiaolanReply';

// A small version of the two linked stars on Starry's wordmark. Keep the
// silhouette and the two eyes recognisable at both header and status sizes.
const doubleStar = 'M-16-38C-5-38-3-21 6-17C14-13 23-14 29-25Q36-35 42-25L48-16Q50-12 59-8Q72-1 60 6L52 10Q47 12 44 19Q36 35 28 22Q20 10 10 15Q2 17-5 29Q-16 48-27 30L-35 17Q-38 12-50 7Q-67 0-50-9L-38-15Q-35-16-31-24Q-24-38-16-38Z';

export function WorkingStar() {
  return <i className="xl-working-star" aria-hidden="true">
    <svg width="21" height="16" viewBox="-62 -43 133 86" fill="currentColor">
      <path d={doubleStar}/>
      <g fill="white"><ellipse cx="-24" cy="-1" rx="4.3" ry="9"/><ellipse cx="-8" cy="-1" rx="4.3" ry="9"/></g>
    </svg>
  </i>;
}

// React only to pointer movement over the illustration. No timer or page-wide
// listeners and no React state updates on pointer movement.
function follow(e: PointerEvent<HTMLButtonElement>) {
  if (e.pointerType !== 'mouse' || !matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  const box = e.currentTarget.getBoundingClientRect();
  const x = 2 * (e.clientX - box.left) / box.width - 1;
  const y = 2 * (e.clientY - box.top) / box.height - 1;
  const style = e.currentTarget.style;
  style.setProperty('--star-x', (7 * x).toFixed(1) + 'px');
  style.setProperty('--star-y', (4 * y).toFixed(1) + 'px');
  style.setProperty('--star-turn', (x * 6).toFixed(1) + 'deg');
}

const sparkle = 'M0-9Q1-1 9 0Q1 1 0 9Q-1 1-9 0Q-1-1 0-9Z';

export const XiaolanStar = memo(function XiaolanStar({ group, change, disabled, ideasId }: {
  group: number; change: () => void; disabled: boolean; ideasId: string;
}) {
  const id = useId();
  return <div className="xl-sky">
    <svg className="xl-sky-map" viewBox="0 0 760 144" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 92Q117 10 260 45M488 96Q626 139 750 35" strokeDasharray="1 6" opacity=".6"/>
        <path d="M38 59L98 88L151 72L177 35L213 57M547 91L614 50L634 84L676 68L716 85" opacity=".42"/>
      </g>
      <g fill="currentColor">
        <circle cx="38" cy="59" r="2.3"/><circle cx="151" cy="72" r="2"/><circle cx="213" cy="57" r="2"/>
        <circle cx="547" cy="91" r="2"/><circle cx="634" cy="84" r="2.2"/><circle cx="716" cy="85" r="1.7"/>
        <circle cx="63" cy="106" r="1"/><circle cx="195" cy="96" r="1.5"/>
        <circle cx="571" cy="43" r="1.5"/><circle cx="662" cy="111" r="1.5"/>
        <path d={sparkle} transform="translate(98 88) scale(.85)"/>
        <path d={sparkle} transform="translate(177 35) scale(.65)"/>
        <path d={sparkle} transform="translate(614 50) scale(.8)"/>
        <path d={sparkle} transform="translate(676 68) scale(.65)"/>
      </g>
    </svg>
    <button className="xl-orbit" aria-label="换一组灵感" title="换一组灵感" type="button"
      aria-controls={ideasId} disabled={disabled} onClick={change} onPointerMove={follow}>
    <svg viewBox="0 0 338 138" aria-hidden="true" fill="none" className="xl-orbit-scene">
      <defs>
        <linearGradient id={id+'-brand'} x1="0" x2="1" y1=".8" y2=".2">
          <stop stopColor="#2463db"/><stop offset=".39" stopColor="#398ded"/>
          <stop offset=".8" stopColor="#54c3ec"/><stop offset="1" stopColor="#90e9f7"/>
        </linearGradient>
        <linearGradient id={id+'-shine'} x1=".3" x2=".5" y2="1">
          <stop stopColor="white" stopOpacity=".72"/><stop offset=".65" stopColor="white" stopOpacity="0"/>
        </linearGradient>
      </defs>
      <g key={group} className="xl-orbit-dust">
        <g fill="currentColor">
          <circle cx="40" cy="56" r="1.6"/><circle cx="90" cy="25" r="1.6"/>
          <circle cx="219" cy="16" r="1.5"/><circle cx="301" cy="45" r="1.6"/>
          <circle cx="289" cy="93" r="1.3"/><circle cx="121" cy="121" r="1.3"/>
        </g>
        <path d={sparkle} transform="translate(77 52) scale(.72)" fill="currentColor"/>
        <path d={sparkle} transform="translate(250 92)" fill="#ffba40"/>
        <path d={sparkle} transform="translate(261 84) scale(.4)" fill="#ffca66"/>
        <path d={sparkle} transform="translate(127 23) scale(.45)" fill="#ffb648"/>
        <path d={sparkle} transform="translate(230 110) scale(.5)" fill="currentColor"/>
        <g stroke="currentColor" strokeWidth="1.2">
          <ellipse cx="169" cy="73" rx="114" ry="31" transform="rotate(-15 169 73)" opacity=".55"/>
          <path d="M90 76Q127 81 154 74T252 40" opacity=".5" strokeDasharray="1 5"/>
        </g>
        <g transform="translate(69 108) rotate(-22)">
          <circle r="8" fill={'url(#'+id+'-brand)'}/>
          <ellipse rx="13.5" ry="3.3" stroke="currentColor" strokeWidth="1.4"/>
          <path d="M-7 2Q0 4 7 2" stroke="white" strokeWidth="1.5" opacity=".88"/>
        </g>
        <circle cx="262" cy="37.5" r="4.6" fill="#ffc349"/>
      </g>
      <g transform="translate(165 69) rotate(-7)">
        <g className="xl-orbit-mascot">
          <path d={doubleStar} className="xl-orbit-shadow"/>
          <path d={doubleStar} fill={'url(#'+id+'-brand)'}/>
          <path d={doubleStar} fill={'url(#'+id+'-shine)'} transform="scale(.96 .89) translate(0 -2)"/>
          <path d="M-42-10Q-33-13-30-20T-21-32M28-18L32-23"
            stroke="white" strokeWidth="2.3" opacity=".62" strokeLinecap="round"/>
          <g className="xl-orbit-eyes" fill="white">
            <ellipse cx="-24" cy="-1" rx="4.3" ry="9"/><ellipse cx="-8" cy="-1" rx="4.3" ry="9"/>
          </g>
        </g>
      </g>
    </svg>
    <span aria-hidden="true"><ChatIcon name="retry" size={13}/></span>
    </button>
  </div>;
});
