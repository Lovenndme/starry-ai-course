import type { CSSProperties } from 'react';
import { Icon, Sparkle } from '../../assets/icons';
import { ABILITIES, AbilityGlyph, FoxHero } from './shared';
import { useParticleCanvas } from './useParticleCanvas';

const ORIGIN: [number, number] = [0.5, 0.32];

/** 能力球环绕位置（相对舞台中心，px）：网页左上、绘本右上、游戏左下、动画右下。 */
const ORB_POS = [
  { x: -282, y: -205, from: { x: -260, y: 250 } },
  { x: 320, y: -214, from: { x: -85, y: 250 } },
  { x: -388, y: 44, from: { x: 85, y: 250 } },
  { x: 384, y: 60, from: { x: 260, y: 250 } },
];

/** 07B · 星阵觉醒过场：自动播放后定格在高潮帧。 */
export function AwakenStage({ onEnter }: { onEnter: () => void }) {
  const canvasRef = useParticleCanvas(1250, ORIGIN);

  return (
    <section className="fc-stage fc-awaken" aria-label="自由创作 · 星阵觉醒">
      <div className="fc-awaken-flash" aria-hidden="true" />
      <div className="fc-awaken-beams" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>

      <div className="fc-awaken-arena">
        <div className="fc-disc-wrap" aria-hidden="true">
          <svg className="fc-disc" viewBox="0 0 600 600">
            <defs>
              <radialGradient id="disc-fill" cx=".5" cy=".5" r=".5">
                <stop stopColor="#5D7FC8" />
                <stop offset=".7" stopColor="#4A68AE" />
                <stop offset="1" stopColor="#3B5596" />
              </radialGradient>
              <linearGradient id="disc-gold" x1="0" y1="0" x2="1" y2="1">
                <stop stopColor="#FFF1A8" />
                <stop offset="1" stopColor="#FFB932" />
              </linearGradient>
            </defs>
            <circle cx="300" cy="300" r="292" fill="url(#disc-fill)" stroke="#9FC4F5" strokeWidth="4" opacity=".92" />
            <circle cx="300" cy="300" r="268" fill="none" stroke="#C9DEFA" strokeWidth="1.5" opacity=".7" />
            <g className="fc-disc-ticks" stroke="#E3EEFF" strokeWidth="2" opacity=".75">
              {Array.from({ length: 72 }, (_, i) => (
                <path key={i} d={`M300 ${i % 6 === 0 ? 14 : 20}V32`} transform={`rotate(${i * 5} 300 300)`} />
              ))}
            </g>
            <circle cx="300" cy="300" r="205" fill="none" stroke="#C9DEFA" strokeWidth="1.2" opacity=".6" />
            <circle cx="300" cy="300" r="130" fill="none" stroke="#C9DEFA" strokeWidth="1.2" opacity=".5" />
            <g stroke="#C9DEFA" strokeWidth="1" opacity=".45">
              {Array.from({ length: 12 }, (_, i) => (
                <path key={i} d="M300 95V170" transform={`rotate(${i * 30} 300 300)`} />
              ))}
            </g>
            <g className="fc-disc-constellation" stroke="#FFE9A6" strokeWidth="2" fill="none" opacity=".9">
              <path d="M140 210L190 175 245 190 270 150M360 130L410 170 455 160 480 215M150 380L205 420 250 400M380 430L430 405 470 440 450 470M210 290L255 260" />
            </g>
            <g fill="#FFF3C0">
              {[
                [140, 210], [190, 175], [245, 190], [270, 150], [360, 130], [410, 170], [455, 160], [480, 215],
                [150, 380], [205, 420], [250, 400], [380, 430], [430, 405], [470, 440], [450, 470], [210, 290], [255, 260],
              ].map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r={i % 4 === 0 ? 4.5 : 3} className="fc-disc-star" style={{ animationDelay: `${(i % 7) * 0.3}s` }} />
              ))}
            </g>
            <circle cx="300" cy="300" r="92" fill="none" stroke="url(#disc-gold)" strokeWidth="9" opacity=".95" />
            <circle cx="300" cy="300" r="92" fill="none" stroke="#FFF7CF" strokeWidth="2.5" strokeDasharray="4 10" />
          </svg>
          <div className="fc-disc-core" />
        </div>

        <svg className="fc-orbit-trails" viewBox="-560 -330 1120 660" aria-hidden="true">
          <defs>
            <linearGradient id="trail-blue" x1="0" x2="1">
              <stop stopColor="#7FD3FF" stopOpacity="0" />
              <stop offset=".5" stopColor="#7FD3FF" />
              <stop offset="1" stopColor="#FFE58A" stopOpacity=".2" />
            </linearGradient>
            <linearGradient id="trail-gold" x1="1" x2="0">
              <stop stopColor="#FFD35A" stopOpacity="0" />
              <stop offset=".5" stopColor="#FFD35A" />
              <stop offset="1" stopColor="#FFB0D0" stopOpacity=".2" />
            </linearGradient>
            <linearGradient id="trail-purple" x1="0" x2="1">
              <stop stopColor="#B99CFF" stopOpacity="0" />
              <stop offset=".6" stopColor="#B99CFF" />
              <stop offset="1" stopColor="#7FD3FF" stopOpacity=".1" />
            </linearGradient>
          </defs>
          <path className="fc-trail t1" d="M-300 -150 C -460 -40, -300 100, 0 90" stroke="url(#trail-blue)" />
          <path className="fc-trail t2" d="M330 -160 C 470 -40, 380 110, 60 110" stroke="url(#trail-gold)" />
          <path className="fc-trail t3" d="M-380 100 C -250 230, 120 200, 300 130" stroke="url(#trail-purple)" />
          <path className="fc-trail t4" d="M-120 -40 C 120 -120, 300 -40, 340 40" stroke="url(#trail-gold)" />
        </svg>

        {ABILITIES.map((a, i) => {
          const pos = ORB_POS[i];
          return (
            <div
              key={a.lesson}
              className="fc-power-orb"
              style={
                {
                  '--x': `${pos.x}px`,
                  '--y': `${pos.y}px`,
                  '--fx': `${pos.from.x}px`,
                  '--fy': `${pos.from.y}px`,
                  '--c': a.color,
                  '--d': a.deep,
                  '--l': a.light,
                  '--i': i,
                } as CSSProperties
              }
            >
              <div className="fc-power-ball">
                <AbilityGlyph icon={a.icon} size={66} />
              </div>
              <span>{a.short}</span>
            </div>
          );
        })}

        <div className="fc-awaken-fox">
          <FoxHero width={210} cape />
        </div>
        <Sparkle className="fc-aw-spark k1" size={26} color="#FFD35A" />
        <Sparkle className="fc-aw-spark k2" size={18} color="#FF8E86" />
        <Sparkle className="fc-aw-spark k3" size={22} color="#FFD35A" />
        <Sparkle className="fc-aw-spark k4" size={14} color="#9FD2FF" />
        <Sparkle className="fc-aw-spark k5" size={20} color="#FFC23D" />
      </div>

      <canvas ref={canvasRef} className="fc-particles" aria-hidden="true" />

      <div className="fc-awaken-copy">
        <h1>四重能力集齐！自由创作模式已开启</h1>
        <p>网页 · 绘本 · 动画 · 游戏已融为一体，快让全能小蓝帮你创造吧</p>
        <button type="button" className="v2-button v2-primary v2-button-large physical-control fc-awaken-cta" onClick={onEnter}>
          <span className="physical-face">
            开启自由创作
            <Icon name="right" size={20} strokeWidth={2.4} />
          </span>
        </button>
      </div>
    </section>
  );
}
