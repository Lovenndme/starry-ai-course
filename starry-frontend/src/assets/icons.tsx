import type { ReactElement, SVGProps } from 'react';
import foxRaw from './blue.svg?raw';

/** 小蓝整身与头像（直接来自原稿 blue.svg，头像裁切同原稿 build.cjs）。 */
export const foxUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(foxRaw)}`;
export const foxFaceUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  foxRaw.replace('0 0 166 154', '12 1 115 109'),
)}`;

const studentSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 52">
<circle cx="26" cy="26" r="26" fill="#e1f3ff"/>
<path d="M11 47 Q25 23 41 47Q26 57 11 47" fill="#588aea"/>
<circle cx="26" cy="25" r="16.5" fill="#ffdaaf"/>
<g fill="#263c69"><path d="M10 27C4 2 44 -4 43 26L36 17L31 20L32 15Q25 23 15 22L15 19Z"/>
<ellipse cx="20" cy="27" rx="1.6" ry="2.1"/><ellipse cx="33" cy="27" rx="1.6" ry="2.1"/></g>
<path d="M23 33Q26 36 29 33" fill="none" stroke="#aa5b4b" stroke-linecap="round" stroke-width="1.6"/>
<g fill="#ffae91"><ellipse cx="16" cy="31" rx="3" ry="2"/><ellipse cx="37" cy="31" rx="3" ry="2"/></g>
</svg>`;
export const studentUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(studentSvg)}`;

/* ---------- 线性图标：路径取自原稿 build.cjs ---------- */
const PATHS = {
  help: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.1 9a2.94 2.8 0 1 1 4.54 2.35c-1.3.72-1.64 1.18-1.64 2.15" />
      <circle cx="12" cy="17" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  left: <path d="M4 12h16M11 5l-7 7 7 7" />,
  right: <path d="M4 12h16M13 5l7 7-7 7" />,
  tick: <path d="M5 12l4.5 4.5L19 7" />,
  up: <path d="M12 21V4M4.5 11.5L12 4l7.5 7.5" />,
  down: <path d="M6 9l6 6 6-6" />,
  next: <path d="M9 5l7 7-7 7" />,
  desktop: (
    <>
      <rect x="2" y="4" width="20" height="14" rx="2.5" />
      <path d="M12 18v3m-4 0h8" />
    </>
  ),
  phone: (
    <>
      <rect x="5.5" y="2" width="13" height="20" rx="2.6" />
      <path d="M11 18.5h2" />
    </>
  ),
  undo: <path d="M4 10h10a6 6 0 0 1 0 12h-3M9 4l-6 6 6 6" transform="translate(0 -1.5)" />,
  expand: <path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6" />,
  collapse: <path d="M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3" />,
  close: <path d="M5 5l14 14M19 5L5 19" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2.5" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  save: (
    <>
      <path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2Z" />
      <path d="M8 3v5h7V3M8 21v-6h8v6" />
    </>
  ),
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}

/** 四角星（全站星芒装饰）。 */
export function Sparkle({ size = 16, color = '#FFD35A', ...rest }: { size?: number; color?: string } & SVGProps<SVGSVGElement>) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" {...rest}>
      <path d="M12 0Q13.4 10.6 24 12Q13.4 13.4 12 24Q10.6 13.4 0 12Q10.6 10.6 12 0Z" fill={color} />
    </svg>
  );
}

/* ---------- 左导航彩色微立体图标 ---------- */
type NavIconName = 'course' | 'create' | 'achievement' | 'profile' | 'settings';

export function NavIcon({ name }: { name: NavIconName }) {
  const common = { width: 30, height: 30, viewBox: '0 0 32 32', 'aria-hidden': true } as const;
  switch (name) {
    case 'course':
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="nv-c1" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#7FD0FF" />
              <stop offset="1" stopColor="#2F80DD" />
            </linearGradient>
            <linearGradient id="nv-c2" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#FFE07A" />
              <stop offset="1" stopColor="#FFAE2B" />
            </linearGradient>
          </defs>
          <rect x="5" y="5.5" width="19" height="23" rx="3.5" fill="#2468B8" />
          <rect x="5" y="3.5" width="19" height="23" rx="3.5" fill="url(#nv-c1)" />
          <rect x="8.5" y="7" width="12" height="16" rx="1.8" fill="#fff" />
          <path d="M11 11h7M11 14.5h7M11 18h4" stroke="#8DB9E8" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M5 8h2.4M5 13h2.4M5 18h2.4M5 23h2.4" stroke="#1D5AA3" strokeWidth="1.6" strokeLinecap="round" />
          <g transform="rotate(40 23 17)">
            <rect x="20.5" y="6" width="5" height="17" rx="1.4" fill="url(#nv-c2)" stroke="#D98917" strokeWidth=".8" />
            <path d="M20.5 23h5l-2.5 4.5Z" fill="#FFE4BF" stroke="#D98917" strokeWidth=".8" strokeLinejoin="round" />
            <rect x="20.5" y="5" width="5" height="3" rx="1" fill="#FF8C9E" />
          </g>
        </svg>
      );
    case 'create':
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="nv-p1" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#8FE3FF" />
              <stop offset="1" stopColor="#2F80DD" />
            </linearGradient>
          </defs>
          <path d="M3.5 15.2L28 4.5 22.5 27.5 15.5 20Z" fill="#1F5FAE" transform="translate(0 1.6)" />
          <path d="M3.5 15.2L28 4.5 22.5 27.5 15.5 20Z" fill="url(#nv-p1)" />
          <path d="M15.5 20L28 4.5 13 18.5Z" fill="#CDEFFF" />
          <path d="M13 18.5l2.5 1.5-1.8 6Z" fill="#2468B8" />
        </svg>
      );
    case 'achievement':
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="nv-a1" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#FFE68A" />
              <stop offset="1" stopColor="#FFA928" />
            </linearGradient>
          </defs>
          <path d="M9 18l-3.5 9 4.2-1.2 2.3 3.6L15 20Z" fill="#FF6B7D" />
          <path d="M23 18l3.5 9-4.2-1.2-2.3 3.6L17 20Z" fill="#4C9BF0" />
          <circle cx="16" cy="13.6" r="10" fill="#E38A12" />
          <circle cx="16" cy="12.4" r="10" fill="url(#nv-a1)" />
          <circle cx="16" cy="12.4" r="6.8" fill="#FFF3C4" />
          <path d="M16 7.6l1.5 3 3.3.5-2.4 2.3.6 3.3-3-1.6-3 1.6.6-3.3-2.4-2.3 3.3-.5Z" fill="#F7A21B" />
        </svg>
      );
    case 'profile':
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="nv-r1" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#E8DCFF" />
              <stop offset="1" stopColor="#B79BFF" />
            </linearGradient>
          </defs>
          <rect x="3" y="8.5" width="26" height="19" rx="3.6" fill="#8A6BE0" />
          <rect x="3" y="6.5" width="26" height="19" rx="3.6" fill="url(#nv-r1)" />
          <rect x="12.5" y="3.5" width="7" height="5.5" rx="1.6" fill="#7E63D8" />
          <circle cx="10.8" cy="14.2" r="3" fill="#FF8FA8" />
          <path d="M6.2 22q.6-4.6 4.6-4.6t4.6 4.6Z" fill="#FF8FA8" />
          <path d="M18 13.4h7.5M18 17.4h7.5M18 21.2h4.8" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <defs>
            <linearGradient id="nv-s1" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#9EDCFF" />
              <stop offset="1" stopColor="#3B82E0" />
            </linearGradient>
          </defs>
          <g transform="translate(16 17.4)">
            <Gear fill="#2361B0" />
          </g>
          <g transform="translate(16 15.8)">
            <Gear fill="url(#nv-s1)" />
            <circle r="4.6" fill="#EAF6FF" />
            <circle r="2.2" fill="#3B82E0" />
          </g>
        </svg>
      );
  }
}

function Gear({ fill }: { fill: string }) {
  const teeth = Array.from({ length: 8 }, (_, i) => (
    <rect key={i} x="-2.6" y="-13" width="5.2" height="6" rx="1.3" fill={fill} transform={`rotate(${i * 45})`} />
  ));
  return (
    <>
      {teeth}
      <circle r="9.6" fill={fill} />
    </>
  );
}
