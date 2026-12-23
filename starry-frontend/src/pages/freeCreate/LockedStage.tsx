import type { CSSProperties } from 'react';
import { Icon, Sparkle } from '../../assets/icons';
import { ABILITIES, AbilityGlyph, FoxHero, TwinkleField } from './shared';

const TOTAL = 4;
/** 从正上方起逆时针绕行的星环路径，与点亮方向一致。 */
const RING_PATH = 'M170 13 A158 62 0 1 0 170 137 A158 62 0 1 0 170 13';

/** 07A · 未解锁蓄能态：半点亮星环 + 4 枚水晶球。 */
export function LockedStage({ progress, justLit = null, onNextLesson }: { progress: number; justLit?: number | null; onNextLesson: () => void }) {
  const lit = Math.min(TOTAL, Math.max(0, progress));
  const next = ABILITIES[Math.min(lit, TOTAL - 1)];
  const litPct = (lit / TOTAL) * 100;

  // 星环节点：沿椭圆均布 8 个点，从正上方逆时针，与点亮比例同向
  const nodes = Array.from({ length: 8 }, (_, i) => {
    const t = -Math.PI / 2 - (i / 8) * Math.PI * 2;
    return { x: 170 + 158 * Math.cos(t), y: 75 + 62 * Math.sin(t), on: i / 8 < lit / TOTAL };
  });

  return (
    <section className="fc-stage fc-locked" aria-label="自由创作 · 未解锁">
      <div className="fc-locked-glow" aria-hidden="true" />
      <TwinkleField count={10} seed={3} area="top" colors={['#FFD35A', '#9FD2FF', '#D7C8FF']} />

      <div className="fc-locked-hero">
        <svg className="fc-ring" viewBox="0 0 340 150" aria-hidden="true">
          <defs>
            <linearGradient id="ring-lit" x1="0" y1="0" x2="1" y2="0">
              <stop stopColor="#FFE08A" />
              <stop offset=".45" stopColor="#7FD3FF" />
              <stop offset="1" stopColor="#4FA6F5" />
            </linearGradient>
            <filter id="ring-blur" x="-20%" y="-40%" width="140%" height="180%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
          </defs>
          <ellipse cx="170" cy="75" rx="158" ry="62" fill="none" stroke="#C9D4DF" strokeWidth="2" strokeDasharray="5 7" />
          {lit > 0 && (
            <>
              <path
                className="fc-ring-lit-glow"
                d={RING_PATH}
                fill="none"
                stroke="#8ED6FF"
                strokeWidth="10"
                pathLength={100}
                strokeDasharray={`${litPct} ${100 - litPct}`}
                filter="url(#ring-blur)"
                opacity=".7"
              />
              <path
                className="fc-ring-lit"
                d={RING_PATH}
                fill="none"
                stroke="url(#ring-lit)"
                strokeWidth="4"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={`${litPct} ${100 - litPct}`}
              />
            </>
          )}
          {nodes.map((n, i) => (
            <g key={i} transform={`translate(${n.x} ${n.y})`} className={n.on ? 'fc-ring-node on' : 'fc-ring-node'} style={{ animationDelay: `${i * 0.25}s` }}>
              <path d="M0 -9Q1.2 -1.2 9 0Q1.2 1.2 0 9Q-1.2 1.2 -9 0Q-1.2 -1.2 0 -9Z" fill={n.on ? '#FFFFFF' : '#D2DBE4'} stroke={n.on ? '#7CC8FF' : 'none'} strokeWidth="1.5" />
            </g>
          ))}
          {lit > 0 && (
            <circle r="4.5" fill="#fff" className="fc-ring-comet">
              <animateMotion dur="3.6s" repeatCount="indefinite" keyPoints={`0;${lit / TOTAL}`} keyTimes="0;1" calcMode="linear" path={RING_PATH} />
            </circle>
          )}
        </svg>
        <div className="fc-locked-fox">
          <Sparkle className="fc-spark s1" size={22} color="#FFD35A" />
          <Sparkle className="fc-spark s2" size={14} color="#9FD2FF" />
          <Sparkle className="fc-spark s3" size={18} color="#FFC23D" />
          <FoxHero width={168} className="fc-fox-wave" />
          <div className="fc-fox-shadow" aria-hidden="true" />
        </div>
      </div>

      <h1 className="fc-locked-title">集齐 4 门基础课，解锁全能自由创作</h1>
      <p className="fc-locked-sub">
        已完成 {lit} / {TOTAL} 门基础课能力，全部点亮即可唤醒全能创作小蓝！
      </p>

      <ol className="fc-orbs" aria-label="基础课能力">
        {ABILITIES.map((a, i) => {
          const on = i < lit;
          const canUnlockTap = !on && i === lit;
          return (
            <li
              key={a.lesson}
              className={`fc-orb${on ? ' on' : ''}${justLit === i ? ' just-lit' : ''}${canUnlockTap ? ' is-clickable' : ''}`}
              style={{ '--c': a.color, '--d': a.deep, '--l': a.light, '--i': i } as CSSProperties}
              onClick={canUnlockTap ? onNextLesson : undefined}
              role={canUnlockTap ? 'button' : undefined}
              tabIndex={canUnlockTap ? 0 : undefined}
              onKeyDown={
                canUnlockTap
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onNextLesson();
                      }
                    }
                  : undefined
              }
              title={canUnlockTap ? `点击点亮第 ${a.lesson} 课 · ${a.lessonName}` : undefined}
            >
              <div className="fc-orb-ball">
                <div className="fc-orb-glass">
                  <AbilityGlyph icon={a.icon} lit={on} size={58} />
                  {!on && (
                    <span className="fc-orb-lock">
                      <Icon name="lock" size={16} strokeWidth={2.4} />
                    </span>
                  )}
                  <span className="fc-orb-shine" aria-hidden="true" />
                </div>
                <div className="fc-orb-base" aria-hidden="true" />
                {on && (
                  <>
                    <Sparkle className="fc-orb-spark a" size={16} color={a.color} />
                    <Sparkle className="fc-orb-spark b" size={10} color={a.color} />
                  </>
                )}
              </div>
              {justLit === i && <span className="fc-orb-burst" aria-hidden="true" />}
              <strong>
                第 {a.lesson} 课 · {a.lessonName}
              </strong>
              <span className="fc-orb-chip">
                {a.ability} · {on ? '已点亮' : '待解锁'}
              </span>
            </li>
          );
        })}
      </ol>

      {(lit < TOTAL || justLit !== null) && (
        <button type="button" className="v2-button v2-primary v2-button-large physical-control fc-cta" onClick={onNextLesson} disabled={justLit !== null && lit >= TOTAL}>
          <span className="physical-face">
            去学第 {next.lesson} 课 · {next.lessonName}
            <Icon name="right" size={20} strokeWidth={2.4} />
          </span>
        </button>
      )}
    </section>
  );
}
