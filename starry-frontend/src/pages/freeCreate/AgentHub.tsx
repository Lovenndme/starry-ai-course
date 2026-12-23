import { useRef, useState, type CSSProperties } from 'react';
import { Icon, Sparkle } from '../../assets/icons';
import { INSPIRATIONS, MAX_PROMPT } from '../../domain/freeCreateWorks';
import type { SavedWork } from '../../store/freeCreateStore';
import { FoxHero, TwinkleField } from './shared';

const PLANETS = [
  { key: 'blue', x: -468, y: -110, size: 82, c1: '#BFE6FF', c2: '#5DA9F0', c3: '#2F6FCB', ring: '#A9D6FF', delay: 0 },
  { key: 'gold', x: -540, y: 50, size: 92, c1: '#FFF0B0', c2: '#FFC23D', c3: '#E38A12', ring: '#FFE08A', delay: 0.8 },
  { key: 'purple', x: 468, y: -110, size: 82, c1: '#E8DCFF', c2: '#A98BFF', c3: '#6A4FD0', ring: '#CDBBFF', delay: 0.4 },
  { key: 'coral', x: 540, y: 50, size: 92, c1: '#FFE0DA', c2: '#FF8E86', c3: '#E0514D', ring: '#FFC2BC', delay: 1.2 },
];

interface AgentHubProps {
  works: SavedWork[];
  onStart: (prompt: string) => void;
  onOpenWork: (work: SavedWork) => void;
  onViewAll: () => void;
  entering: boolean;
}

/** 07C · 已解锁 Agent 台：待命提问态。 */
export function AgentHub({ works, onStart, onOpenWork, onViewAll, entering }: AgentHubProps) {
  const [text, setText] = useState('');
  const [nudge, setNudge] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const recent = works.slice(0, 2);

  const submit = () => {
    const prompt = text.trim();
    if (!prompt) {
      inputRef.current?.focus();
      setNudge((n) => n + 1);
      return;
    }
    onStart(prompt);
  };

  return (
    <section className={`fc-stage fc-hub${entering ? ' is-entering' : ''}`} aria-label="自由创作 · 全能小蓝">
      <svg className="fc-rainbow" viewBox="0 0 1250 741" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="rb-outer" x1="0" x2="1">
            <stop stopColor="#9ED6FA" />
            <stop offset=".38" stopColor="#CBE9FB" stopOpacity=".55" />
            <stop offset=".5" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset=".62" stopColor="#E7D8FF" stopOpacity=".55" />
            <stop offset="1" stopColor="#FFB3A8" />
          </linearGradient>
          <linearGradient id="rb-inner" x1="0" x2="1">
            <stop stopColor="#FFE193" />
            <stop offset=".36" stopColor="#FFF1C6" stopOpacity=".5" />
            <stop offset=".5" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset=".64" stopColor="#E9DDFF" stopOpacity=".5" />
            <stop offset="1" stopColor="#CDB7FF" />
          </linearGradient>
          <linearGradient id="rb-shine" x1="0" x2="1">
            <stop stopColor="#fff" stopOpacity="0" />
            <stop offset=".5" stopColor="#fff" stopOpacity=".85" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
            <animate attributeName="x1" values="-1;1" dur="5s" repeatCount="indefinite" />
            <animate attributeName="x2" values="0;2" dur="5s" repeatCount="indefinite" />
          </linearGradient>
          <filter id="rb-soft">
            <feGaussianBlur stdDeviation="2" />
          </filter>
        </defs>
        <ellipse cx="625" cy="800" rx="690" ry="790" fill="none" stroke="url(#rb-outer)" strokeWidth="64" opacity=".62" filter="url(#rb-soft)" />
        <ellipse cx="625" cy="800" rx="610" ry="712" fill="none" stroke="url(#rb-inner)" strokeWidth="52" opacity=".6" filter="url(#rb-soft)" />
        <ellipse cx="625" cy="800" rx="650" ry="751" fill="none" stroke="url(#rb-shine)" strokeWidth="110" opacity=".35" />
        <ellipse className="fc-orbit-line" cx="625" cy="395" rx="560" ry="190" fill="none" stroke="#DCE6F2" strokeWidth="2" />
      </svg>
      <TwinkleField count={18} seed={7} colors={['#FFD35A', '#FFC23D', '#FFFFFF', '#C8B4FF']} />

      <div className="fc-hub-planets" aria-hidden="true">
        {PLANETS.map((p) => (
          <div
            key={p.key}
            className="fc-planet"
            style={
              {
                '--x': `${p.x}px`,
                '--y': `${p.y}px`,
                '--s': `${p.size}px`,
                '--c1': p.c1,
                '--c2': p.c2,
                '--c3': p.c3,
                '--ring': p.ring,
                animationDelay: `${p.delay}s`,
              } as CSSProperties
            }
          >
            <span className="fc-planet-ring back" />
            <span className="fc-planet-body" />
            <span className="fc-planet-ring front" />
          </div>
        ))}
      </div>

      <div className="fc-hub-hero">
        <svg className="fc-hub-burst" viewBox="-160 -160 320 320" aria-hidden="true">
          <defs>
            <radialGradient id="burst-core">
              <stop stopColor="#FFF6C8" />
              <stop offset=".5" stopColor="#E6F2FF" stopOpacity=".85" />
              <stop offset="1" stopColor="#E6F2FF" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle r="150" fill="url(#burst-core)" />
          <g className="fc-burst-rays">
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                d={i % 2 ? 'M0 -150Q3 -118 0 -96Q-3 -118 0 -150Z' : 'M0 -158Q5 -110 0 -82Q-5 -110 0 -158Z'}
                fill="#FFD35A"
                transform={`rotate(${i * 30})`}
              />
            ))}
          </g>
          <g className="fc-burst-ring">
            {Array.from({ length: 10 }, (_, i) => (
              <path key={i} d="M0 -14Q1.6 -1.6 14 0Q1.6 1.6 0 14Q-1.6 1.6 -14 0Q-1.6 -1.6 0 -14Z" fill="#FFC94A" transform={`rotate(${i * 36}) translate(0 -118) scale(${i % 2 ? 0.55 : 0.9})`} />
            ))}
          </g>
        </svg>
        <FoxHero width={196} cape className="fc-hub-fox" />
      </div>

      <div className="fc-hub-copy">
        <h1>全能小蓝已就绪，今天想创造什么？</h1>
        <p>说句话就行，把你的奇思妙想变成作品</p>

        <form
          className="fc-capsule"
          key={nudge}
          data-nudge={nudge > 0 ? 'true' : undefined}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <span className="fc-capsule-icon" aria-hidden="true">
            <Sparkle size={22} color="#7FA8FF" className="m" />
            <Sparkle size={11} color="#FFB0D0" className="a" />
            <Sparkle size={9} color="#FFD35A" className="b" />
          </span>
          <input
            ref={inputRef}
            value={text}
            maxLength={MAX_PROMPT}
            onChange={(e) => setText(e.target.value)}
            placeholder="输入任何奇思妙想，比如：做一只会烤披萨的太空猫小游戏…"
            aria-label="告诉全能小蓝你想创造什么"
            autoComplete="off"
            enterKeyHint="go"
          />
          <button type="submit" className="v2-button v2-primary physical-control fc-capsule-go">
            <span className="physical-face">开始创造</span>
          </button>
        </form>

        <div className="fc-inspire" role="list" aria-label="灵感气泡">
          {INSPIRATIONS.map((s, i) => (
            <button
              key={s.text}
              type="button"
              role="listitem"
              className={`fc-bubble${text === s.text ? ' is-picked' : ''}`}
              style={{ animationDelay: `${0.15 + i * 0.08}s` }}
              onClick={() => {
                setText(s.text);
                inputRef.current?.focus();
              }}
            >
              <span className="fc-bubble-emoji" aria-hidden="true">
                {s.icon}
              </span>
              {s.text}
            </button>
          ))}
        </div>

        <div className="fc-recent">
          <span>最近作品：</span>
          {recent.map((w, i) => (
            <span key={w.id} className="fc-recent-item">
              {i > 0 && <i aria-hidden="true">·</i>}
              <button type="button" onClick={() => onOpenWork(w)}>
                {w.title}
              </button>
            </span>
          ))}
          <button type="button" className="fc-recent-all" onClick={onViewAll}>
            查看全部
            <Icon name="next" size={15} strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </section>
  );
}
