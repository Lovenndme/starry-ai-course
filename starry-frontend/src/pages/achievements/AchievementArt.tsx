import { useId, type ReactElement } from 'react';
import { foxFaceUrl } from '../../assets/icons';
import type { AchievementStat, BadgeArt } from '../../domain/achievements';

/** 五角星路径（外径 R、内径 r）。 */
function starPath(cx: number, cy: number, R: number, r: number) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? R : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

/** 四角星芒。 */
function twinkle(cx: number, cy: number, s: number) {
  return `M${cx} ${cy - s}Q${cx + s * 0.14} ${cy - s * 0.14} ${cx + s} ${cy}Q${cx + s * 0.14} ${cy + s * 0.14} ${cx} ${cy + s}Q${cx - s * 0.14} ${cy + s * 0.14} ${cx - s} ${cy}Q${cx - s * 0.14} ${cy - s * 0.14} ${cx} ${cy - s}Z`;
}

interface Tone {
  rimA: string;
  rimB: string;
  faceA: string;
  faceB: string;
  edge: string;
  baseTop: string;
  baseSide: string;
}

const TONES: Record<BadgeArt, Tone> = {
  partner: { rimA: '#7FE3CD', rimB: '#2FB69B', faceA: '#E9FBF4', faceB: '#A4ECDA', edge: '#239A82', baseTop: '#8FE6D2', baseSide: '#36B497' },
  web: { rimA: '#8FD8F6', rimB: '#2F80DD', faceA: '#EAF6FF', faceB: '#A9D7F8', edge: '#2566B5', baseTop: '#8CC8F2', baseSide: '#3B88D8' },
  paint: { rimA: '#FFE08A', rimB: '#F0A81F', faceA: '#FFF8E2', faceB: '#FFD877', edge: '#C98512', baseTop: '#FFD56E', baseSide: '#E7A228' },
  film: { rimA: '#FFB3AA', rimB: '#E9615C', faceA: '#FFF0EE', faceB: '#FFC9C3', edge: '#C94440', baseTop: '#FFA89F', baseSide: '#DF5853' },
  game: { rimA: '#CEBEFF', rimB: '#7A5BE6', faceA: '#F4F0FF', faceB: '#D8CAFF', edge: '#5E42C4', baseTop: '#C4B1FF', baseSide: '#7758DF' },
  rocket: { rimA: '#9DEBD5', rimB: '#2EA887', faceA: '#ECFAF5', faceB: '#B2EDD9', edge: '#21876B', baseTop: '#96E5CE', baseSide: '#32A282' },
};

const LOCK_STROKE = '#B6C2CE';

function EarnedGlyph({ id, uid }: { id: BadgeArt; uid: string }) {
  if (id === 'partner') {
    return <image href={foxFaceUrl} x="25" y="22" width="70" height="70" clipPath={`url(#${uid}-face)`} />;
  }
  if (id === 'web') {
    return (
      <g>
        <rect x="32" y="36" width="56" height="42" rx="6" fill="#FFFFFF" stroke="#2C6EC0" strokeWidth="2.4" />
        <path d="M32 45h56" stroke="#2C6EC0" strokeWidth="2.2" />
        <circle cx="38.5" cy="40.6" r="1.7" fill="#FF8579" />
        <circle cx="44" cy="40.6" r="1.7" fill="#FFC83F" />
        <circle cx="49.5" cy="40.6" r="1.7" fill="#43CDB1" />
        <rect x="38" y="51" width="14" height="11" rx="2" fill="#BFE3FA" />
        <g stroke="#9CC9EE" strokeWidth="2.4" strokeLinecap="round">
          <path d="M57 53h24M57 59h18M38 67h28M38 72h20" />
        </g>
        <path d={starPath(78, 71, 11, 5)} fill="#FFC83F" stroke="#E79A12" strokeWidth="1.4" strokeLinejoin="round" />
      </g>
    );
  }
  if (id === 'paint') {
    return (
      <g>
        <rect x="31" y="35" width="54" height="44" rx="6" fill="#EDA322" stroke="#BD7914" strokeWidth="2" />
        <rect x="37.5" y="41.5" width="41" height="31" rx="2.5" fill="#FFF6DA" />
        <path d="M39 71L51 56.5L59 64.5L65 58.5L77 71Z" fill="#F4B43C" />
        <circle cx="68" cy="49.5" r="4.2" fill="#F39A12" />
        <path d="M93 33L75 57" stroke="#B86A1C" strokeWidth="5.4" strokeLinecap="round" />
        <path d="M76.5 55L72 61" stroke="#8D98A6" strokeWidth="6.4" />
        <path d="M72.4 60.2Q64.6 66.6 62.6 76.6Q71.6 72.6 75.4 63.4Z" fill="#6A4220" />
      </g>
    );
  }
  if (id === 'film') {
    return (
      <g>
        <rect x="35" y="49" width="50" height="32" rx="4.5" fill="#FFFFFF" stroke="#C94440" strokeWidth="2.4" />
        <g transform="rotate(-10 35 46)">
          <rect x="35" y="38" width="50" height="10" rx="3" fill="#E9615C" stroke="#C94440" strokeWidth="2" />
          <path d="M44 38l4 10M55 38l4 10M66 38l4 10M77 38l4 10" stroke="#FFFFFF" strokeWidth="3" />
        </g>
        <path d="M55 58L69 65.5L55 73Z" fill="#E9615C" strokeLinejoin="round" />
      </g>
    );
  }
  if (id === 'game') {
    return (
      <g>
        <path
          d="M44 45h32a14 14 0 0 1 13.6 17.4l-2.6 9.4a6 6 0 0 1-10.2 2.4L71 69H49l-5.8 5.2a6 6 0 0 1-10.2-2.4l-2.6-9.4A14 14 0 0 1 44 45Z"
          fill="#FFFFFF"
          stroke="#6546CA"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path d="M45 53.5v10M40 58.5h10" stroke="#6546CA" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="74" cy="54" r="2.6" fill="#FF7A70" />
        <circle cx="80" cy="59" r="2.6" fill="#5DB3F5" />
        <circle cx="74" cy="64" r="2.6" fill="#43CDB1" />
        <circle cx="68" cy="59" r="2.6" fill="#FFC83F" />
      </g>
    );
  }
  return (
    <g transform="rotate(36 60 58)">
      <path d="M55 74Q60 86 65 74Z" fill="#FF9A3C" />
      <path d="M60 28C71 37 74 55 68 72H52C46 55 49 37 60 28Z" fill="#FFFFFF" stroke="#21876B" strokeWidth="2.5" />
      <circle cx="60" cy="49" r="5.5" fill="#7CC8F8" stroke="#21876B" strokeWidth="2" />
      <path d="M52 60L43 72L52.6 70M68 60L77 72L67.4 70" fill="#FF7A70" stroke="#C94440" strokeWidth="1.6" strokeLinejoin="round" />
    </g>
  );
}

function LockedGlyph({ id }: { id: 'film' | 'game' | 'rocket' }) {
  const common = { fill: 'none', stroke: LOCK_STROKE, strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  if (id === 'film') {
    return (
      <g {...common}>
        <rect x="36" y="49" width="48" height="31" rx="3.5" />
        <path d="M35.5 44.5L82 36.5L83.4 43.2L37 51.2Z" />
        <path d="M45 43l4 6M55 41.2l4 6M65 39.5l4 6M75 37.8l4 6" />
        <path d="M36 55h48" />
        <path d="M55 61.5L66 67.5L55 73.5Z" />
      </g>
    );
  }
  if (id === 'game') {
    return (
      <g {...common}>
        <path d="M45 46h30a14 14 0 0 1 13.6 17.4l-2.6 9.4a6 6 0 0 1-10.2 2.4L70.4 70H49.6l-5.4 5.2A6 6 0 0 1 34 72.8l-2.6-9.4A14 14 0 0 1 45 46Z" />
        <path d="M45.5 54.5v10M40.5 59.5h10" />
        <g fill={LOCK_STROKE} stroke="none">
          <circle cx="74" cy="55" r="2.1" />
          <circle cx="80" cy="60" r="2.1" />
          <circle cx="74" cy="65" r="2.1" />
          <circle cx="68" cy="60" r="2.1" />
        </g>
      </g>
    );
  }
  return (
    <g {...common} transform="rotate(38 60 58)">
      <path d="M60 30C70 38 73 55 67 70H53C47 55 50 38 60 30Z" />
      <circle cx="60" cy="49" r="5.2" />
      <path d="M53 61L45 72L53.6 70.4M67 61L75 72L66.4 70.4" />
      <path d="M56 74Q60 84 64 74" />
    </g>
  );
}

/** 微立体圆台徽章：圆盘 + 底座；已获得为场景色，未解锁为灰色虚线。 */
export function BadgeMedal({ id, earned }: { id: BadgeArt; earned: boolean }) {
  const uid = useId().replace(/:/g, '');
  if (!earned) {
    const glyph = id === 'film' || id === 'game' || id === 'rocket' ? id : 'rocket';
    return (
      <svg className="ach-medal-svg" viewBox="0 0 120 134" aria-hidden="true">
        <path d="M10 112v8a50 11 0 0 0 100 0v-8" fill="#F1F4F7" stroke="#CBD4DE" strokeWidth="1.8" strokeDasharray="5 4" />
        <ellipse cx="60" cy="112" rx="50" ry="11" fill="#F7F9FB" stroke="#CBD4DE" strokeWidth="1.8" strokeDasharray="5 4" />
        <g className="ach-medal-disc">
          <circle cx="60" cy="58" r="49" fill="#F7F9FB" stroke="#C6D0DA" strokeWidth="2.2" strokeDasharray="7 5" className="ach-lock-ring" />
          <LockedGlyph id={glyph} />
        </g>
      </svg>
    );
  }
  const t = TONES[id];
  return (
    <svg className="ach-medal-svg" viewBox="0 0 120 134" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="0.6" y2="1">
          <stop stopColor={t.rimA} />
          <stop offset="1" stopColor={t.rimB} />
        </linearGradient>
        <radialGradient id={`${uid}-face-g`} cx="0.4" cy="0.32" r="0.8">
          <stop stopColor={t.faceA} />
          <stop offset="1" stopColor={t.faceB} />
        </radialGradient>
        <linearGradient id={`${uid}-base`} x1="0" y1="0" x2="1" y2="0">
          <stop stopColor={t.baseSide} />
          <stop offset=".5" stopColor={t.baseTop} />
          <stop offset="1" stopColor={t.baseSide} />
        </linearGradient>
        <clipPath id={`${uid}-face`}>
          <circle cx="60" cy="58" r="40" />
        </clipPath>
        <clipPath id={`${uid}-disc`}>
          <circle cx="60" cy="58" r="49" />
        </clipPath>
      </defs>
      <path d="M10 112v8a50 11 0 0 0 100 0v-8Z" fill={`url(#${uid}-base)`} />
      <ellipse cx="60" cy="112" rx="50" ry="11" fill={t.baseTop} />
      <ellipse cx="60" cy="111" rx="40" ry="7" fill="#FFFFFF" opacity=".35" />
      <g className="ach-medal-disc">
        <circle cx="60" cy="62" r="49" fill={t.edge} />
        <circle cx="60" cy="58" r="49" fill={`url(#${uid}-rim)`} />
        <circle cx="60" cy="58" r="40.5" fill={`url(#${uid}-face-g)`} stroke="#FFFFFF" strokeOpacity=".7" strokeWidth="1.6" />
        <path d="M24 44a40 40 0 0 1 34-27" fill="none" stroke="#FFFFFF" strokeOpacity=".75" strokeWidth="3" strokeLinecap="round" />
        <EarnedGlyph id={id} uid={uid} />
        <path d={twinkle(37, 30, 4)} fill="#FFFFFF" className="ach-twinkle" />
        <path d={twinkle(86, 40, 3.2)} fill="#FFFFFF" className="ach-twinkle ach-twinkle-b" />
        <g clipPath={`url(#${uid}-disc)`}>
          <rect className="ach-shine-in" x="-40" y="0" width="22" height="120" fill="#FFFFFF" opacity=".45" />
          <rect className="ach-shine" x="-40" y="0" width="22" height="120" fill="#FFFFFF" opacity=".45" />
        </g>
      </g>
    </svg>
  );
}

/* ---------- 标题与统计胶囊小图标 ---------- */
export function MedalTitleIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M8 2h6l4 10h-6Z" fill="#8E7BEF" />
      <path d="M24 2h-6l-4 10h6Z" fill="#4C9BF0" />
      <circle cx="16" cy="21" r="9" fill="#E08B14" />
      <circle cx="16" cy="20" r="9" fill="#FFC83F" />
      <circle cx="16" cy="20" r="6" fill="#FFE59A" />
      <path d={starPath(16, 20.2, 4.2, 1.9)} fill="#F29A12" />
    </svg>
  );
}

export function FootprintIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
      <g fill="#FFC062">
        <ellipse cx="10.5" cy="14" rx="4.2" ry="6.4" transform="rotate(-12 10.5 14)" />
        <ellipse cx="22" cy="19" rx="4.2" ry="6.4" transform="rotate(12 22 19)" />
      </g>
      <g fill="#F49A2B">
        <circle cx="7.4" cy="5.6" r="1.4" />
        <circle cx="10.4" cy="4.6" r="1.5" />
        <circle cx="13.4" cy="5.4" r="1.3" />
        <circle cx="19.2" cy="10.4" r="1.3" />
        <circle cx="22.2" cy="9.6" r="1.5" />
        <circle cx="25.2" cy="10.6" r="1.4" />
      </g>
    </svg>
  );
}

const STAT_ICONS: Record<AchievementStat['icon'], () => ReactElement> = {
  star: () => (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
      <path d={starPath(16, 18, 14, 6.4)} fill="#E8A21A" />
      <path d={starPath(16, 16.6, 14, 6.4)} fill="#FFC83F" stroke="#F4AE22" strokeWidth="1" strokeLinejoin="round" />
      <path d="M11 13.5l3-.6" stroke="#FFF1C4" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  ),
  lesson: () => (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="6" y="4" width="21" height="25" rx="3" fill="#2F6FC0" />
      <rect x="6" y="3" width="21" height="24" rx="3" fill="#4C9BF0" />
      <rect x="9" y="3" width="2.4" height="24" fill="#2F80DD" />
      <rect x="13.5" y="7" width="10" height="10" rx="2" fill="#EAF6FF" />
      <path d={starPath(18.5, 12.2, 3.8, 1.7)} fill="#FFC83F" />
    </svg>
  ),
  work: () => (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="3" y="6" width="26" height="21" rx="3.5" fill="#2EAA8F" />
      <rect x="3" y="5" width="26" height="21" rx="3.5" fill="#43CDB1" />
      <rect x="6" y="8" width="20" height="15" rx="2" fill="#E6FAF1" />
      <path d="M7 22l6-7 4 4.4 3-3 5 5.6Z" fill="#43CDB1" />
      <circle cx="20.5" cy="12" r="2" fill="#FFC83F" />
    </svg>
  ),
};

export function StatIcon({ name }: { name: AchievementStat['icon'] }) {
  return STAT_ICONS[name]();
}
