import { useEffect, useRef, useState } from 'react';
import type { WorkOptions } from '../domain/freeCreateWorks';

/** 太空猫披萨店：选配料 → 开始烤制 → 飞船外卖，订单得分 +1。 */
export function PizzaWork({ options, compact }: { options: WorkOptions; compact: boolean }) {
  const [score, setScore] = useState(12);
  const [cheese, setCheese] = useState(true);
  const [meteor, setMeteor] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'baking' | 'served'>('idle');
  const [pop, setPop] = useState(0);
  const [timer, setTimer] = useState(30);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  useEffect(() => {
    if (!options.extra) return;
    setTimer(30);
    const id = window.setInterval(() => setTimer((t) => (t <= 1 ? 30 : t - 1)), 1000);
    return () => window.clearInterval(id);
  }, [options.extra]);

  const bake = () => {
    if (phase !== 'idle') return;
    setPhase('baking');
    timers.current.push(
      window.setTimeout(() => {
        setPhase('served');
        setScore((s) => s + 1 + (cheese ? 1 : 0) + (meteor ? 1 : 0));
        setPop((p) => p + 1);
        if (options.extra) setTimer(30);
      }, 1600),
      window.setTimeout(() => setPhase('idle'), 3300),
    );
  };

  const pink = options.theme === 'strawberry';
  const sky = pink ? ['#5B2350', '#A2407A', '#F08DB4'] : options.theme === 'mint' ? ['#0F3A44', '#1E6E72', '#5CC2B0'] : ['#141E4E', '#2B357E', '#5B4FA6'];
  const gain = 1 + (cheese ? 1 : 0) + (meteor ? 1 : 0);

  return (
    <div className={`pz${compact ? ' is-compact' : ''}`}>
      <svg viewBox="0 -45 900 560" preserveAspectRatio={compact ? 'xMidYMid slice' : 'xMidYMid meet'} className="pz-svg" role="img" aria-label="太空猫披萨店">
        <defs>
          <linearGradient id="pz-sky" x1="0" y1="-45" x2="0" y2="515" gradientUnits="userSpaceOnUse">
            <stop stopColor={sky[0]} />
            <stop offset=".6" stopColor={sky[1]} />
            <stop offset="1" stopColor={sky[2]} />
          </linearGradient>
          <radialGradient id="pz-fire">
            <stop stopColor="#FFF4B0" />
            <stop offset=".45" stopColor="#FFB23C" />
            <stop offset="1" stopColor="#FF5E2E" />
          </radialGradient>
          <linearGradient id="pz-steel" x1="0" x2="1">
            <stop stopColor="#8C97AE" />
            <stop offset=".5" stopColor="#D5DCE8" />
            <stop offset="1" stopColor="#7E8AA3" />
          </linearGradient>
          <radialGradient id="pz-helmet" cx=".35" cy=".3">
            <stop stopColor="#fff" stopOpacity=".7" />
            <stop offset=".6" stopColor="#CFEAFF" stopOpacity=".25" />
            <stop offset="1" stopColor="#9FD2FF" stopOpacity=".35" />
          </radialGradient>
        </defs>
        <rect x="-600" y="-300" width="2100" height="1100" fill="url(#pz-sky)" />
        {/* 星球与星点 */}
        <g opacity=".95">
          <circle cx="70" cy="200" r="34" fill={pink ? '#FF5C7A' : '#4AA0C8'} />
          <path d="M44 190q26 10 54-2" stroke="#ffffff55" strokeWidth="5" fill="none" />
          <circle cx="300" cy="150" r="22" fill={pink ? '#FFB3C8' : '#6BC2E8'} />
          <ellipse cx="300" cy="150" rx="36" ry="7" fill="none" stroke="#FFE2A8" strokeWidth="3" transform="rotate(-14 300 150)" />
          <circle cx="760" cy="150" r="18" fill={pink ? '#FF86A8' : '#E2A06A'} />
          {pink && (
            <g className="pz-berry">
              <path d="M820 60q30 0 28 30-6 30-28 38-22-8-28-38-2-30 28-30Z" fill="#FF4D6D" />
              <path d="M806 58l14 10 14-10-6 12h-16Z" fill="#4CC46E" />
              {[[810, 80], [830, 82], [820, 98], [808, 104], [834, 104]].map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r="2.4" fill="#FFE07A" />
              ))}
            </g>
          )}
        </g>
        {Array.from({ length: 34 }, (_, i) => (
          <circle key={i} className="pz-dot" cx={(i * 137) % 900} cy={(i * 61) % 300} r={i % 5 === 0 ? 2.2 : 1.3} fill="#fff" style={{ animationDelay: `${(i % 9) * 0.3}s` }} />
        ))}
        {/* 星星挂灯 */}
        <path d="M-600 40Q-300 70 0 52Q120 92 240 60T480 66T720 58T900 50Q1200 40 1500 60" stroke="#2B2D52" strokeWidth="2" fill="none" />
        {[40, 120, 200, 290, 560, 650, 740, 830].map((x, i) => (
          <g key={x} transform={`translate(${x} ${70 + (i % 2) * 8})`} className="pz-bulb" style={{ animationDelay: `${i * 0.2}s` }}>
            <path d="M0 -14Q2 -2 14 0Q2 2 0 14Q-2 2 -14 0Q-2 -2 0 -14Z" fill="#FFD35A" />
          </g>
        ))}
        {options.stars && (
          <g className="pz-meteors">
            <path className="m1" d="M0 0l-90 34" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
            <path className="m2" d="M0 0l-70 26" stroke="#FFE7A0" strokeWidth="3" strokeLinecap="round" />
            <path className="m3" d="M0 0l-80 30" stroke="#BFE6FF" strokeWidth="3" strokeLinecap="round" />
          </g>
        )}

        {/* 得分横幅 */}
        <g transform="translate(450 46)">
          <path d="M-150 -26h300l-14 26 14 26h-300l14-26Z" fill="#3B4FB6" stroke="#9FB6FF" strokeWidth="3" />
          <text x="-8" y="10" textAnchor="middle" className="pz-score-label">
            订单得分
          </text>
          <text key={score} x="80" y="12" textAnchor="middle" className="pz-score">
            {score}
          </text>
          <path d="M-128 0l5 10 11 1.6-8 7.8 2 11-10-5.2-10 5.2 2-11-8-7.8 11-1.6Z" transform="translate(0 -14)" fill="#FFD35A" />
        </g>
        {options.extra && (
          <g transform="translate(630 128)" className="pz-timer">
            <circle r="34" fill="#1E2A5E" stroke="#7FD3FF" strokeWidth="3" />
            <circle r="28" fill="none" stroke="#FFD35A" strokeWidth="5" strokeDasharray={`${(timer / 30) * 176} 176`} transform="rotate(-90)" strokeLinecap="round" />
            <text y="6" textAnchor="middle" className="pz-timer-num">
              {timer}s
            </text>
            <text x="44" y="6" className="pz-tag">
              外卖倒计时
            </text>
          </g>
        )}

        {/* 地面 */}
        <path d="M-600 440Q-300 400 0 400Q450 356 900 400Q1200 400 1500 440V800H-600Z" fill="#3A3F74" />
        <path d="M-600 450Q-300 410 0 410Q450 368 900 410Q1200 410 1500 450" stroke="#6C72B4" strokeWidth="2" fill="none" />

        {/* 超级烤炉 */}
        <g transform="translate(150 260)" className={`pz-oven ${phase}`} role="button" tabIndex={0} aria-label="点击烤炉开始烤制" onClick={bake} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && bake()}>
          <rect x="-18" y="-190" width="36" height="90" fill="url(#pz-steel)" />
          <path d="M-110 140V-10Q-110 -110 0 -110Q110 -110 110 -10V140Z" fill="url(#pz-steel)" stroke="#5B6680" strokeWidth="4" />
          <path d="M-70 60V0Q-70 -60 0 -60Q70 -60 70 0V60Z" fill="#1B1430" />
          <ellipse className="pz-flame" cx="0" cy="40" rx="58" ry="36" fill="url(#pz-fire)" />
          <g className="pz-oven-pizza">
            <ellipse cx="0" cy="44" rx="38" ry="11" fill="#F2B45A" />
            <ellipse cx="0" cy="42" rx="31" ry="8" fill="#E8483C" />
          </g>
          <rect x="-95" y="80" width="190" height="56" rx="10" fill="#5B6680" />
          <circle cx="-50" cy="108" r="9" fill="#FF7A5C" />
          <circle cx="-22" cy="108" r="9" fill="#7FD3FF" />
          <circle cx="6" cy="108" r="9" fill="#9FE38A" />
          <rect x="-62" y="-140" width="124" height="34" rx="10" fill="#5B3A2A" stroke="#FFD35A" strokeWidth="2.5" />
          <text y="-116" textAnchor="middle" className="pz-tag-big">
            超级烤炉
          </text>
          {phase === 'baking' && (
            <g>
              <rect x="-60" y="-96" width="120" height="10" rx="5" fill="#ffffff33" />
              <rect x="-60" y="-96" width="120" height="10" rx="5" fill="#FFD35A" className="pz-progress" />
            </g>
          )}
        </g>

        {/* 太空猫厨师 */}
        <g transform="translate(470 300)" className={`pz-cat ${phase}`} onClick={bake} style={{ cursor: 'pointer' }}>
          <ellipse cx="0" cy="104" rx="80" ry="12" fill="#00000033" />
          <path d="M-46 100V30Q-46 -6 0 -6Q46 -6 46 30V100Z" fill="#F3F6FB" stroke="#8C97AE" strokeWidth="3" />
          <rect x="-22" y="30" width="44" height="28" rx="6" fill="#E2E8F2" stroke="#8C97AE" strokeWidth="2" />
          <circle cx="-8" cy="44" r="4" fill="#FF7A5C" />
          <circle cx="8" cy="44" r="4" fill="#7FD3FF" />
          <g className="pz-cat-head">
            <path d="M-40 -78l10 -34 22 22Z M40 -78l-10 -34 -22 22Z" fill="#E7B98A" stroke="#9B6B45" strokeWidth="3" strokeLinejoin="round" />
            <ellipse cx="0" cy="-60" rx="48" ry="42" fill="#F2C99C" stroke="#9B6B45" strokeWidth="3" />
            <path d="M-20 -96q6 10 0 18M0 -100v20M20 -96q-6 10 0 18" stroke="#C98E5C" strokeWidth="4" strokeLinecap="round" fill="none" />
            <path d="M-24 -62q6 -8 12 0M12 -62q6 -8 12 0" stroke="#3A2A20" strokeWidth="4" strokeLinecap="round" fill="none" />
            <path d="M-6 -48h12l-6 6Z" fill="#E66A7A" />
            <path d="M-12 -38q6 6 12 0 6 6 12 0" stroke="#3A2A20" strokeWidth="2.6" fill="none" strokeLinecap="round" />
            <ellipse cx="-30" cy="-44" rx="8" ry="5" fill="#FFADB5" opacity=".8" />
            <ellipse cx="30" cy="-44" rx="8" ry="5" fill="#FFADB5" opacity=".8" />
            <circle cx="0" cy="-58" r="64" fill="url(#pz-helmet)" stroke="#CFEAFF" strokeWidth="3" />
            <path d="M-40 -96q16 -18 38 -20" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".8" />
            <g transform="translate(0 -128)">
              <path d="M-34 10Q-48 -22 -18 -24Q-6 -44 14 -28Q44 -32 34 10Z" fill="#fff" stroke="#C9D3E0" strokeWidth="3" />
              <rect x="-34" y="4" width="68" height="16" rx="4" fill="#fff" stroke="#C9D3E0" strokeWidth="3" />
            </g>
          </g>
          {/* 托着的披萨 */}
          <g transform="translate(-92 36)" className="pz-hand-pizza">
            <ellipse cx="0" cy="0" rx="70" ry="24" fill="#E9A64C" stroke="#B5762E" strokeWidth="3" />
            <ellipse cx="0" cy="-3" rx="58" ry="18" fill="#E8483C" />
            <ellipse cx="0" cy="-4" rx="52" ry="15" fill="#FFD36B" opacity=".9" />
            {cheese &&
              [[-30, -6], [0, -10], [28, -4], [-10, 4], [18, 6]].map(([x, y], i) => (
                <path key={`c${i}`} className="pz-topping" style={{ animationDelay: `${i * 0.05}s` }} transform={`translate(${x} ${y}) scale(.9)`} d="M0 -8l2.4 5 5.6.8-4 4 1 5.6-5-2.6-5 2.6 1-5.6-4-4 5.6-.8Z" fill="#FFF3A6" stroke="#E7A92A" strokeWidth="1.2" />
              ))}
            {meteor &&
              [[-20, 2], [10, -8], [36, 2], [-40, -4]].map(([x, y], i) => (
                <ellipse key={`m${i}`} className="pz-topping" style={{ animationDelay: `${i * 0.05}s` }} cx={x} cy={y} rx="6" ry="4.5" fill="#5D4A6E" stroke="#3B2E48" strokeWidth="1.4" />
              ))}
          </g>
          <path d="M-46 40q-30 10 -38 0" stroke="#F3F6FB" strokeWidth="16" strokeLinecap="round" fill="none" />
        </g>

        {/* 飞船外卖窗口 */}
        <g transform="translate(745 300)">
          <path d="M-110 120V-60Q-110 -84 -86 -84H86Q110 -84 110 -60V120Z" fill="#DCE4F2" stroke="#8C97AE" strokeWidth="4" />
          <rect x="-90" y="-64" width="180" height="96" rx="12" fill="#1E2650" />
          <rect x="-84" y="-112" width="168" height="36" rx="10" fill="#2B3A86" stroke="#9FB6FF" strokeWidth="2.5" />
          <text y="-87" textAnchor="middle" className="pz-tag-big">
            飞船外卖窗口
          </text>
          <g className={`pz-ufo ${phase}`}>
            <ellipse cx="0" cy="-8" rx="44" ry="13" fill="#A9B6CF" stroke="#5B6680" strokeWidth="2.5" />
            <path d="M-22 -12q0 -26 22 -26t22 26" fill="#BFE6FF" stroke="#5B6680" strokeWidth="2.5" />
            <circle cx="0" cy="-24" r="8" fill="#F2C99C" />
            <path d="M-20 -6h40" stroke="#FFD35A" strokeWidth="3" strokeDasharray="3 6" />
            <path className="pz-beam" d="M-18 4L-34 40H34L18 4Z" fill="#FFF3A6" opacity=".45" />
          </g>
          <path d="M-100 52H100V112H-100Z" fill="#C3CEE0" />
          <g role="button" tabIndex={0} aria-pressed={cheese} className={`pz-key${cheese ? ' on' : ''}`} transform="translate(-58 80)" onClick={() => setCheese((v) => !v)} onKeyDown={(e) => e.key === 'Enter' && setCheese((v) => !v)}>
            <rect x="-38" y="-20" width="76" height="40" rx="10" />
            <text y="6" textAnchor="middle">
              星形芝士
            </text>
          </g>
          <g role="button" tabIndex={0} aria-pressed={meteor} className={`pz-key${meteor ? ' on' : ''}`} transform="translate(26 80)" onClick={() => setMeteor((v) => !v)} onKeyDown={(e) => e.key === 'Enter' && setMeteor((v) => !v)}>
            <rect x="-38" y="-20" width="76" height="40" rx="10" />
            <text y="6" textAnchor="middle">
              陨石配料
            </text>
          </g>
          <g role="button" tabIndex={0} className={`pz-go${phase !== 'idle' ? ' busy' : ''}`} transform="translate(86 34)" onClick={bake} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && bake()}>
            <rect x="-44" y="-20" width="88" height="40" rx="12" />
            <text y="6" textAnchor="middle">
              {phase === 'baking' ? '烤制中…' : '开始烤制'}
            </text>
          </g>
        </g>

        {pop > 0 && (
          <g key={pop} className="pz-pop" transform="translate(450 150)">
            <text textAnchor="middle">+{gain}</text>
          </g>
        )}
        {phase === 'served' && (
          <g className="pz-burst" transform="translate(470 230)">
            {Array.from({ length: 10 }, (_, i) => (
              <path key={i} d="M0 -10Q1.4 -1.4 10 0Q1.4 1.4 0 10Q-1.4 1.4 -10 0Q-1.4 -1.4 0 -10Z" fill={i % 2 ? '#FFD35A' : '#7FD3FF'} style={{ ['--a' as string]: `${i * 36}deg` }} />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}
