import type { CSSProperties } from 'react';
import { foxUrl, Sparkle } from '../../assets/icons';

export type AbilityIcon = 'web' | 'book' | 'game' | 'film';

export interface Ability {
  lesson: number;
  lessonName: string;
  ability: string;
  short: string;
  icon: AbilityIcon;
  color: string;
  deep: string;
  light: string;
}

/** 4 门基础课与对应能力（2026-12-13 已对调第 3 课造梦片场与第 4 课逻辑工坊）。 */
export const ABILITIES: Ability[] = [
  { lesson: 1, lessonName: '灵感启航', ability: '网页能力', short: '网页', icon: 'web', color: '#5DB3F5', deep: '#2F80DD', light: '#DDF1FF' },
  { lesson: 2, lessonName: '创想画室', ability: '绘本能力', short: '绘本', icon: 'book', color: '#FFC23D', deep: '#E79517', light: '#FFF1C9' },
  { lesson: 3, lessonName: '造梦片场', ability: '动画能力', short: '动画', icon: 'film', color: '#FF8E86', deep: '#EC5D58', light: '#FFE5E2' },
  { lesson: 4, lessonName: '逻辑工坊', ability: '游戏能力', short: '游戏', icon: 'game', color: '#A98BFF', deep: '#7A5BE6', light: '#EEE7FF' },
];

/** 能力图标（在水晶球 / 能力球里使用）。lit=false 时转为灰阶。 */
export function AbilityGlyph({ icon, lit = true, size = 60 }: { icon: AbilityIcon; lit?: boolean; size?: number }) {
  const g = (on: string, off: string) => (lit ? on : off);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      {icon === 'web' && (
        <g>
          <rect x="8" y="13" width="48" height="38" rx="6" fill={g('#fff', '#F1F3F6')} stroke={g('#2F80DD', '#A9B3BF')} strokeWidth="3" />
          <path d="M8 22h48" stroke={g('#2F80DD', '#A9B3BF')} strokeWidth="3" />
          <circle cx="14" cy="17.5" r="1.6" fill={g('#FF7A70', '#B9C2CC')} />
          <circle cx="19" cy="17.5" r="1.6" fill={g('#FFC23D', '#B9C2CC')} />
          <rect x="14" y="28" width="15" height="16" rx="2.5" fill={g('#7CC4FF', '#CBD2DA')} />
          <path d="M34 30h15M34 36h15M34 42h10" stroke={g('#7CC4FF', '#CBD2DA')} strokeWidth="3" strokeLinecap="round" />
        </g>
      )}
      {icon === 'book' && (
        <g>
          <path d="M32 18Q20 11 8 14v34q12-3 24 4Z" fill={g('#FFF7DF', '#F1F3F6')} stroke={g('#D98714', '#A9B3BF')} strokeWidth="3" strokeLinejoin="round" />
          <path d="M32 18Q44 11 56 14v34q-12-3-24 4Z" fill={g('#FFF7DF', '#F1F3F6')} stroke={g('#D98714', '#A9B3BF')} strokeWidth="3" strokeLinejoin="round" />
          <path d="M14 38l6-8 5 5 4-4 0 9Z" fill={g('#7CC4FF', '#CBD2DA')} />
          <circle cx="45" cy="26" r="4" fill={g('#FF9A7A', '#CBD2DA')} />
          <path d="M37 40l5-6 5 5 4-3v6Z" fill={g('#66CC8A', '#CBD2DA')} />
        </g>
      )}
      {icon === 'game' && (
        <g>
          <path d="M18 20h28q12 0 13 15 1 13-7 13-5 0-9-7H21q-4 7-9 7-8 0-7-13 1-15 13-15Z" fill={g('#fff', '#F1F3F6')} stroke={g('#7A5BE6', '#A9B3BF')} strokeWidth="3" strokeLinejoin="round" />
          <path d="M19 28v10M14 33h10" stroke={g('#7A5BE6', '#A9B3BF')} strokeWidth="3.4" strokeLinecap="round" />
          <circle cx="43" cy="29" r="2.6" fill={g('#FF7A70', '#B9C2CC')} />
          <circle cx="49" cy="34" r="2.6" fill={g('#5DB3F5', '#B9C2CC')} />
          <circle cx="43" cy="39" r="2.6" fill={g('#66CC8A', '#B9C2CC')} />
          <circle cx="37" cy="34" r="2.6" fill={g('#FFC23D', '#B9C2CC')} />
        </g>
      )}
      {icon === 'film' && (
        <g>
          <rect x="10" y="26" width="44" height="26" rx="5" fill={g('#fff', '#F1F3F6')} stroke={g('#EC5D58', '#A9B3BF')} strokeWidth="3" />
          <g transform="rotate(-12 10 22)">
            <rect x="10" y="15" width="44" height="9" rx="2.5" fill={g('#3C4A63', '#B9C2CC')} />
            <path d="M17 15l5 9M27 15l5 9M37 15l5 9M47 15l5 9" stroke="#fff" strokeWidth="3" />
          </g>
          <path d="M28 33v12l10-6Z" fill={g('#EC5D58', '#CBD2DA')} strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}

/** 小蓝主角：原稿狐狸 + 可选披风、光环星芒。 */
export function FoxHero({
  width,
  cape = false,
  className = '',
  style,
}: {
  width: number;
  cape?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={`fox-hero ${className}`} style={{ width, height: width * (154 / 166), ...style }}>
      {cape && (
        <svg className="fox-cape" viewBox="0 0 166 154" aria-hidden="true">
          <defs>
            <linearGradient id="cape-grad" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#5FE0E8" />
              <stop offset=".55" stopColor="#3C9BEA" />
              <stop offset="1" stopColor="#5A63D8" />
            </linearGradient>
          </defs>
          <path className="fox-cape-cloth" d="M50 96Q20 112 6 146Q40 140 70 150Q100 142 132 148Q118 112 92 96Z" fill="url(#cape-grad)" stroke="#2D6CC4" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M30 128l2 4 4 .6-3 2.6.8 4-3.8-2-3.8 2 .8-4-3-2.6 4-.6Z M108 132l1.4 2.8 3 .4-2.2 2 .6 3-2.8-1.5-2.8 1.5.6-3-2.2-2 3-.4Z" fill="#FFF6B0" />
        </svg>
      )}
      <img src={foxUrl} alt="小蓝" draggable={false} />
      {cape && (
        <svg className="fox-scarf" viewBox="0 0 166 154" aria-hidden="true">
          <path d="M48 94Q70 104 94 94L96 101Q70 112 46 101Z" fill="#7FE3F0" stroke="#2D6CC4" strokeWidth="2" strokeLinejoin="round" />
          <path d="M70 102l3.2 6.4 7 1-5 4.9 1.2 7-6.4-3.4-6.4 3.4 1.2-7-5-4.9 7-1Z" fill="#FFD35A" stroke="#E79517" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}

/** 随机分布的闪烁星点。 */
export function TwinkleField({ count, seed = 1, colors = ['#FFD35A', '#8CC8FF', '#FFFFFF', '#C8B4FF'], area = 'full' }: { count: number; seed?: number; colors?: string[]; area?: 'full' | 'top' }) {
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  return (
    <div className="twinkle-field" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const size = 7 + rand() * 13;
        const style = {
          left: `${rand() * 100}%`,
          top: `${(area === 'top' ? 0.6 : 1) * rand() * 100}%`,
          animationDelay: `${(rand() * 3).toFixed(2)}s`,
          animationDuration: `${(2.2 + rand() * 2.4).toFixed(2)}s`,
        };
        return (
          <span key={i} className="twinkle" style={style}>
            <Sparkle size={size} color={colors[i % colors.length]} />
          </span>
        );
      })}
    </div>
  );
}
