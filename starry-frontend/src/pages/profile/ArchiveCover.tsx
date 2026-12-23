import type { ReactElement } from 'react';
import type { CoverName } from '../../store/profileStore';

/** 档案卡封面：纯 SVG 绘制的夜空小插画（300×112），无外部图片。 */

const STAR = 'M0-6L1.6-1.8L6-1.6L2.5 1.2L3.7 5.6L0 3.1L-3.7 5.6L-2.5 1.2L-6-1.6L-1.6-1.8Z';

function Twinkles({ seed, color = '#fff' }: { seed: number; color?: string }) {
  return (
    <g fill={color} className="pf-twinkle">
      {Array.from({ length: 16 }, (_, i) => {
        const x = (i * 67 + seed * 31) % 296 + 2;
        const y = (i * 41 + seed * 17) % 104 + 4;
        return <circle key={i} cx={x} cy={y} r={i % 4 === 0 ? 1.4 : 0.8} style={{ animationDelay: `${(i % 6) * 0.4}s` }} />;
      })}
    </g>
  );
}

function GoldStar({ x, y, s = 1, delay = 0 }: { x: number; y: number; s?: number; delay?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d={STAR} fill="#FFD35A" stroke="#E7A92A" strokeWidth=".6" strokeLinejoin="round" className="pf-gold" style={{ animationDelay: `${delay}s` }} />
    </g>
  );
}

function Rocket() {
  return (
    <>
      <defs>
        <linearGradient id="pfc-r-bg" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#1B3463" />
          <stop offset="1" stopColor="#2B5D93" />
        </linearGradient>
      </defs>
      <rect width="300" height="112" fill="url(#pfc-r-bg)" />
      <path d="M0 86Q70 66 150 84T300 74V112H0Z" fill="#244F82" opacity=".55" />
      <Twinkles seed={1} />
      <path d="M180 22Q200 14 232 12M186 30Q206 24 228 22" stroke="#fff" strokeOpacity=".55" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      <g className="pf-rocket">
        <g transform="translate(150 62) rotate(45)">
          <path d="M-9 14Q0 32 9 14Z" fill="#FF9A3C" className="pf-flame" />
          <path d="M-9 12Q-11-10 0-24Q11-10 9 12Z" fill="#F4F8FF" stroke="#9FB6D6" strokeWidth="1" />
          <circle cy="-6" r="5" fill="#7FC4F5" stroke="#4E7FB5" strokeWidth="1.4" />
          <path d="M-9 4L-17 14L-9 13ZM9 4L17 14L9 13Z" fill="#F0565A" />
          <path d="M-5-16Q0-26 5-16Z" fill="#F0565A" />
        </g>
      </g>
      <GoldStar x={196} y={28} s={1.7} />
      <GoldStar x={236} y={70} s={1.5} delay={0.6} />
      <GoldStar x={176} y={86} s={1.4} delay={1.1} />
      <GoldStar x={108} y={20} s={0.8} delay={0.3} />
    </>
  );
}

function Gallery() {
  return (
    <>
      <defs>
        <linearGradient id="pfc-g-bg" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#1A2F5C" />
          <stop offset="1" stopColor="#2D5486" />
        </linearGradient>
      </defs>
      <rect width="300" height="112" fill="url(#pfc-g-bg)" />
      <Twinkles seed={2} />
      <path d="M0 96Q60 80 110 98T200 96V112H0Z" fill="#30588C" opacity=".7" />
      <g transform="translate(58 50)">
        <path d="M-6-28A30 30 0 1 0 26 14A24 24 0 1 1-6-28Z" fill="#FFD866" stroke="#E7A92A" strokeWidth="1.2" />
        <circle cx="2" cy="4" r="1.6" fill="#7A5A1C" />
        <path d="M2 12Q8 15 12 11" stroke="#7A5A1C" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      </g>
      <path d="M150 24L206 8L262 24" stroke="#C9D7EA" strokeWidth="1" fill="none" />
      <circle cx="206" cy="8" r="2.6" fill="#C9D7EA" />
      <g transform="translate(152 26)">
        <rect width="108" height="86" rx="3" fill="#C98E4E" />
        <rect x="5" y="5" width="98" height="81" fill="#8FC6F0" />
        <rect x="5" y="56" width="98" height="30" fill="#F6E2C3" />
        <path d="M5 12Q30 22 54 12T103 12" stroke="#fff" strokeWidth="1" fill="none" />
        <g fill="#FF8FA8">
          <path d="M14 13l3 5 3-5ZM32 16l3 5 3-5ZM50 14l3 5 3-5ZM68 15l3 5 3-5ZM86 13l3 5 3-5Z" />
        </g>
        <circle cx="54" cy="56" r="15" fill="#FFDAAF" />
        <path d="M39 54Q38 36 54 36Q70 36 69 54L64 47Q56 50 44 47Z" fill="#7A4A26" />
        <circle cx="49" cy="56" r="1.6" fill="#263C69" />
        <circle cx="59" cy="56" r="1.6" fill="#263C69" />
        <path d="M50 62Q54 66 58 62" stroke="#AA5B4B" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        <path d="M38 86Q54 66 70 86Z" fill="#5A8BEA" />
        <path d="M72 70L84 54" stroke="#FFDAAF" strokeWidth="5" strokeLinecap="round" className="pf-wave" />
      </g>
      <GoldStar x={118} y={22} s={1.2} />
      <GoldStar x={282} y={20} s={1.2} delay={0.8} />
      <GoldStar x={120} y={88} s={0.9} delay={1.3} />
    </>
  );
}

function Dessert() {
  return (
    <>
      <defs>
        <linearGradient id="pfc-d-bg" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#2C2F6E" />
          <stop offset="1" stopColor="#5B4F9E" />
        </linearGradient>
      </defs>
      <rect width="300" height="112" fill="url(#pfc-d-bg)" />
      <Twinkles seed={3} />
      <g className="pf-planet">
        <g transform="translate(70 34)">
          <circle r="13" fill="#D9B8F2" />
          <path d="M-12-2Q0 3 12-2" stroke="#B48BD9" strokeWidth="2" fill="none" />
          <ellipse rx="25" ry="6" fill="none" stroke="#F4D7A0" strokeWidth="2.2" transform="rotate(-14)" />
        </g>
      </g>
      <path d="M150 30L188 16" stroke="#fff" strokeOpacity=".7" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M0 92Q80 70 160 84T300 78V112H0Z" fill="#EEDFC4" />
      <ellipse cx="70" cy="96" rx="14" ry="4" fill="#D8C4A0" />
      <ellipse cx="128" cy="102" rx="10" ry="3" fill="#D8C4A0" />
      <g transform="translate(202 40)">
        <rect x="34" y="-10" width="9" height="20" fill="#C98E6E" />
        <path d="M38-14q4-8 0-14" stroke="#B8B3C9" strokeWidth="3" fill="none" strokeLinecap="round" className="pf-smoke" />
        <path d="M-6 20L26-6L58 20Z" fill="#F0748E" stroke="#C44E68" strokeWidth="1.2" strokeLinejoin="round" />
        <rect x="0" y="20" width="52" height="34" fill="#FFF2E2" stroke="#E0B9A2" strokeWidth="1" />
        <path d="M0 22H52" stroke="#F0748E" strokeWidth="4" strokeDasharray="5 3" />
        <rect x="6" y="30" width="12" height="11" rx="2" fill="#FFD866" className="pf-window" />
        <rect x="34" y="30" width="12" height="11" rx="2" fill="#FFD866" className="pf-window" />
        <rect x="21" y="36" width="10" height="18" rx="4" fill="#C98E6E" />
        <circle cx="26" cy="8" r="5" fill="none" stroke="#FFF2E2" strokeWidth="1.6" />
      </g>
      <circle cx="274" cy="90" r="7" fill="#7CBF7A" />
      <circle cx="194" cy="92" r="6" fill="#7CBF7A" />
      <GoldStar x={128} y={22} s={1.1} />
      <GoldStar x={278} y={30} s={1.2} delay={0.7} />
    </>
  );
}

function Pizza() {
  return (
    <>
      <rect width="300" height="112" fill="#141E4E" />
      <Twinkles seed={4} />
      <g className="pf-planet"><g transform="translate(150 60)">
        <circle r="30" fill="#F3C26B" stroke="#C98A2F" strokeWidth="2" />
        <circle r="24" fill="#F07A4E" />
        {[0, 72, 144, 216, 288].map((a) => (
          <circle key={a} cx={14 * Math.cos((a * Math.PI) / 180)} cy={14 * Math.sin((a * Math.PI) / 180)} r="4" fill="#B63A2E" />
        ))}
      </g></g>
      <GoldStar x={80} y={30} s={1.3} />
      <GoldStar x={226} y={82} s={1.3} delay={0.6} />
    </>
  );
}

function Dino() {
  return (
    <>
      <rect width="300" height="112" fill="#BFE7FF" />
      <path d="M0 88H300V112H0Z" fill="#9BD07A" />
      <path d="M0 88H300" stroke="#6FAF55" strokeWidth="2" />
      <g transform="translate(110 54)" fill="#4FAE6A">
        <path d="M0 34V14Q0 0 16 0H30Q40 0 40 10V14H22V34Z" />
        <path d="M0 18Q-18 22-24 32L0 28Z" />
        <circle cx="32" cy="6" r="2" fill="#173A22" />
      </g>
      <path d="M210 88V64L222 58V88ZM236 88V70L246 66V88Z" fill="#3E8A4F" />
      <GoldStar x={70} y={24} s={1.3} />
      <GoldStar x={250} y={26} s={1.2} delay={0.5} />
    </>
  );
}

function Generic() {
  return (
    <>
      <defs>
        <linearGradient id="pfc-x-bg" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#E7F3FF" />
          <stop offset=".55" stopColor="#F3ECFF" />
          <stop offset="1" stopColor="#FFF2E5" />
        </linearGradient>
      </defs>
      <rect width="300" height="112" fill="url(#pfc-x-bg)" />
      <circle cx="70" cy="30" r="34" fill="#9FD2FF" opacity=".55" />
      <circle cx="240" cy="70" r="38" fill="#D7C8FF" opacity=".55" />
      <GoldStar x={110} y={54} s={2} />
      <GoldStar x={170} y={34} s={1.4} delay={0.5} />
      <GoldStar x={196} y={78} s={1.6} delay={1} />
    </>
  );
}

function Film() {
  return (
    <>
      <defs>
        <linearGradient id="pfc-f-bg" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#262865" />
          <stop offset="1" stopColor="#58479E" />
        </linearGradient>
      </defs>
      <rect width="300" height="112" fill="url(#pfc-f-bg)" />
      <Twinkles seed={5} />
      {/* 胶片条带 */}
      <g opacity=".34" fill="#FFFFFF">
        <rect x="0" y="92" width="300" height="20" fill="#181A45" />
        {Array.from({ length: 12 }, (_, i) => (
          <rect key={i} x={8 + i * 25} y="97" width="14" height="10" rx="2" />
        ))}
      </g>
      {/* 悬浮场记板 */}
      <g className="pf-planet">
        <g transform="translate(110 24)">
          <rect x="0" y="18" width="80" height="44" rx="8" fill="#F4F0FF" stroke="#8565E0" strokeWidth="2.5" />
          <g transform="rotate(-11 0 18)">
            <rect x="0" y="2" width="80" height="16" rx="4" fill="#6F4BD0" />
            <path d="M14 2l8 16M34 2l8 16M54 2l8 16" stroke="#FFFFFF" strokeWidth="4.5" />
          </g>
          <path d="M33 29v22l19-11Z" fill="#7D5CE2" strokeLinejoin="round" />
        </g>
      </g>
      <GoldStar x={68} y={32} s={1.5} />
      <GoldStar x={236} y={28} s={1.4} delay={0.6} />
      <GoldStar x={218} y={72} s={1.1} delay={1.1} />
    </>
  );
}

const COVERS: Record<CoverName, () => ReactElement> = {
  film: Film,
  rocket: Rocket,
  gallery: Gallery,
  dessert: Dessert,
  pizza: Pizza,
  dino: Dino,
  generic: Generic,
};

export function ArchiveCover({ name }: { name: CoverName }) {
  const Cover = COVERS[name];
  return (
    <svg className="pf-cover" viewBox="0 0 300 112" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <Cover />
    </svg>
  );
}
