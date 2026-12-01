// 星匣自繪線性 icon 集：24 viewBox、1.5px 描邊、currentColor、圓角端點。
// 只做功能 icon；錢包 Logo 見 public/assets/logos/，不在這裡重繪。
import type { ReactNode, SVGProps } from 'react';

const STROKE = {
  home: <path d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.5v-4.5a2.5 2.5 0 0 0-5 0V20H5a1 1 0 0 1-1-1z" />,
  games: (
    <>
      <path d="M7.6 7.5h8.8a4.4 4.4 0 0 1 4.3 3.5l1 4.6a2.5 2.5 0 0 1-4.4 2.1l-1.8-2.2H8.5l-1.8 2.2a2.5 2.5 0 0 1-4.4-2.1l1-4.6a4.4 4.4 0 0 1 4.3-3.5z" />
      <path d="M8 10.3v3.4M6.3 12h3.4" />
      <circle cx="15.6" cy="10.9" r="0.6" fill="currentColor" />
      <circle cx="17.4" cy="13.1" r="0.6" fill="currentColor" />
    </>
  ),
  pool: (
    <>
      <path d="M9 6.5V5a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 20 5v11a1.5 1.5 0 0 1-1.5 1.5H17" />
      <rect x="4" y="6.5" width="13" height="14" rx="1.8" />
      <path d="M10.5 10.2c.2 1.5.8 2.1 2.3 2.3-1.5.2-2.1.8-2.3 2.3-.2-1.5-.8-2.1-2.3-2.3 1.5-.2 2.1-.8 2.3-2.3z" />
    </>
  ),
  collection: (
    <>
      <path d="M6.5 3.5h11A1.5 1.5 0 0 1 19 5v15.2l-7-3.7-7 3.7V5a1.5 1.5 0 0 1 1.5-1.5z" />
      <path d="M12 7c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5C11.1 9.3 11.8 8.6 12 7z" />
    </>
  ),
  me: (
    <>
      <circle cx="12" cy="8.5" r="3.6" />
      <path d="M4.8 20c.9-3.6 3.6-5.6 7.2-5.6s6.3 2 7.2 5.6" />
    </>
  ),
  wallet: (
    <>
      <path d="M17.5 7.5V5.8a1 1 0 0 0-1.2-1L5.6 6.6A2 2 0 0 0 4 8.5" />
      <rect x="4" y="7.5" width="16" height="12" rx="2.2" />
      <path d="M15.5 13.5H17" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m15.5 15.5 4 4" />
    </>
  ),
  settings: (
    <>
      <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
      <circle cx="15" cy="8" r="2" />
      <circle cx="9" cy="16" r="2" />
    </>
  ),
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  chevron: <path d="m9.5 6 6 6-6 6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.2 18.8 6v5.6c0 4.2-2.8 7.5-6.8 9.2-4-1.7-6.8-5-6.8-9.2V6z" />
      <path d="m9.2 12.1 2 2 3.8-3.9" />
    </>
  ),
  history: (
    <>
      <path d="M4.2 12a7.8 7.8 0 1 0 2.3-5.5" />
      <path d="M4 4.2v4h4" />
      <path d="M12 8v4.3l2.8 1.8" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.7 9.6a2.4 2.4 0 1 1 3.4 2.2c-.7.3-1.1.9-1.1 1.6v.5" />
      <circle cx="12" cy="16.8" r="0.5" fill="currentColor" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.2" />
      <circle cx="12" cy="7.9" r="0.5" fill="currentColor" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5S9.7 5.9 12 3.5z" />
    </>
  ),
  sound: (
    <>
      <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
      <path d="M15.5 9.2a4.2 4.2 0 0 1 0 5.6M18 6.8a7.6 7.6 0 0 1 0 10.4" />
    </>
  ),
  motion: (
    <>
      <path d="M10 4.5c.4 3.4 1.9 4.9 5.3 5.3-3.4.4-4.9 1.9-5.3 5.3-.4-3.4-1.9-4.9-5.3-5.3 3.4-.4 4.9-1.9 5.3-5.3z" />
      <path d="M17.2 14.2c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5z" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  sell: (
    <>
      <path d="M9 13.5 4.5 9 9 4.5" />
      <path d="M4.5 9H15a5 5 0 0 1 0 10h-4" />
    </>
  ),
  keep: <path d="M7 3.8h10a1 1 0 0 1 1 1v15.4l-6-3.9-6 3.9V4.8a1 1 0 0 1 1-1z" />,
  truck: (
    <>
      <path d="M3 6.5h11v9.5H3z" />
      <path d="M14 9.5h3.8l3.2 3.6V16h-7" />
      <circle cx="7" cy="17.5" r="1.8" />
      <circle cx="17" cy="17.5" r="1.8" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  hand: (
    <path d="M8.5 12.5V6.2a1.4 1.4 0 0 1 2.8 0v4.8M11.3 10.6V4.9a1.4 1.4 0 0 1 2.8 0V11M14.1 6.4a1.4 1.4 0 0 1 2.8 0v6.8M8.5 11.2a1.4 1.4 0 0 0-2.8 0v2.6a7 7 0 0 0 7 7h.2a6.5 6.5 0 0 0 6.5-6.5V9.5a1.4 1.4 0 0 0-2.8 0" />
  ),
  double: (
    <>
      <path d="m4 8.5 6 7M10 8.5l-6 7" />
      <path d="M13.5 10a2.6 2.6 0 0 1 5.2.2c0 1.6-1.2 2.5-2.5 3.6l-2.7 1.7h5.6" />
    </>
  ),
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  logout: (
    <>
      <path d="M14.5 4H18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3.5" />
      <path d="M10 16.5 5.5 12 10 7.5M5.5 12H15" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.2" />
      <path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5" />
    </>
  ),
  flame: <path d="M12 21c3.8 0 6.4-2.5 6.4-6.1 0-3.4-2.1-5.4-3.6-7.2-.3 1.8-1.1 2.9-2.3 3.5.4-3.2-.9-5.8-3.5-8 .2 3.4-1.6 5.2-3 7.2a7.3 7.3 0 0 0-1.4 4.5C4.6 18.5 8.2 21 12 21z" />,
  // 遊戲 icon
  blackjack: (
    <>
      <path d="M9.6 5.2 5.4 6a1.8 1.8 0 0 0-1.4 2.1l2 10.7a1.8 1.8 0 0 0 2.1 1.4l1.3-.2" />
      <rect x="10" y="3.8" width="10.2" height="15.2" rx="1.8" transform="rotate(6 15.1 11.4)" />
      <path d="M15 8.2c-1 1.4-2.6 2.4-2.6 3.9a1.4 1.4 0 0 0 2.4 1l-.5 1.8h1.6l-.5-1.8a1.4 1.4 0 0 0 2.3-1.1c0-1.4-1.7-2.4-2.7-3.8z" />
    </>
  ),
  rocket: (
    <>
      <path d="M12 2.8c2.9 1.9 4.4 5 4.4 8.8v4.6H7.6v-4.6c0-3.8 1.5-6.9 4.4-8.8z" />
      <circle cx="12" cy="9.6" r="1.7" />
      <path d="M7.6 12.8 5 15v3.6l2.6-1.6M16.4 12.8 19 15v3.6l-2.6-1.6" />
      <path d="M10.3 18.8 12 21.4l1.7-2.6" />
    </>
  ),
  dice: (
    <>
      <path d="M12 3.2 19.6 7.5v9L12 20.8l-7.6-4.3v-9z" />
      <path d="M4.4 7.5 12 11.8l7.6-4.3M12 11.8v9" />
      <circle cx="12" cy="7.5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="7.6" cy="12.2" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="9" cy="15.8" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14.6" cy="13.4" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="17" cy="15.6" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  pickaxe: (
    <>
      <path d="M9.2 4.3c3.4-.8 6.6 0 8.8 2.2 2.2 2.2 3 5.4 2.2 8.8" />
      <path d="M9.2 4.3c1.6.4 3 1.2 4.2 2.4M20.2 15.3c-.4-1.6-1.2-3-2.4-4.2" />
      <path d="M15.2 9.3 4 20.5" />
    </>
  ),
  plinko: (
    <>
      <circle cx="12" cy="4.6" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="8.8" cy="8.6" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="15.2" cy="8.6" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="5.6" cy="12.6" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12.6" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="18.4" cy="12.6" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="13.8" cy="18.2" r="2.6" />
      <path d="M4 21h4.5M19.5 21H20" />
    </>
  ),
  gem: (
    <>
      <path d="M7 4.5h10l4 5-9 10.5L3 9.5z" />
      <path d="M3 9.5h18M9.5 4.5 8 9.5l4 10.5 4-10.5-1.5-5" />
    </>
  ),
  mine: (
    <>
      <circle cx="12" cy="12" r="5.2" />
      <path d="M12 3.8v2.6M12 17.6v2.6M3.8 12h2.6M17.6 12h2.6M6.2 6.2l1.8 1.8M16 16l1.8 1.8M6.2 17.8 8 16M16 8l1.8-1.8" />
      <path d="M10 10.2a2.6 2.6 0 0 1 1.6-1.2" />
    </>
  ),
  burst: <path d="m12 3 1.8 5.1 5-2.2-2.3 5 5.1 1.8-5.1 1.8 2.3 5-5-2.2L12 22l-1.8-5.1-5 2.2 2.3-5L2.4 12.4l5.1-1.8-2.3-5 5 2.2z" />,
} satisfies Record<string, ReactNode>;

/** 實心 icon（撲克花色、品牌星） */
const FILL = {
  spade: <path d="M12 3.2c-2.4 3.4-7 5.8-7 9.6 0 2.2 1.7 3.7 3.6 3.7 1.2 0 2.2-.5 2.8-1.3-.3 2.2-1.2 3.6-2.9 4.8h7c-1.7-1.2-2.6-2.6-2.9-4.8.6.8 1.6 1.3 2.8 1.3 1.9 0 3.6-1.5 3.6-3.7 0-3.8-4.6-6.2-7-9.6z" />,
  heart: <path d="M12 20.3s-8-5.1-8-10.7a4.1 4.1 0 0 1 4.1-4.1c1.6 0 3 .9 3.9 2.3.9-1.4 2.3-2.3 3.9-2.3A4.1 4.1 0 0 1 20 9.6c0 5.6-8 10.7-8 10.7z" />,
  diamond: <path d="M12 3.2 18.4 12 12 20.8 5.6 12z" />,
  club: (
    <>
      <circle cx="12" cy="7.6" r="3.4" />
      <circle cx="7.5" cy="13" r="3.4" />
      <circle cx="16.5" cy="13" r="3.4" />
      <path d="M10.9 13.4c0 3-.9 5-2.6 6.5h7.4c-1.7-1.5-2.6-3.5-2.6-6.5z" />
    </>
  ),
  sparkle: <path d="M12 2.5c.5 5.6 3.9 9 9.5 9.5-5.6.5-9 3.9-9.5 9.5-.5-5.6-3.9-9-9.5-9.5 5.6-.5 9-3.9 9.5-9.5z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof STROKE | keyof typeof FILL;

export function Icon({ name, size = 24, strokeWidth = 1.5, ...rest }: { name: IconName; size?: number; strokeWidth?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  const filled = name in FILL;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {filled ? (FILL as Record<string, ReactNode>)[name] : (STROKE as Record<string, ReactNode>)[name]}
    </svg>
  );
}

/** 品牌標誌：開啟的匣 + 升起的星 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="31" height="31" rx="9.5" fill="#141936" stroke="rgba(232,200,120,0.45)" />
      <path d="M8.5 15.5v7.2a1.8 1.8 0 0 0 1.8 1.8h11.4a1.8 1.8 0 0 0 1.8-1.8v-7.2" fill="none" stroke="#E8C878" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M6.8 15.5h5.6M19.6 15.5h5.6" fill="none" stroke="#E8C878" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M16 6.2c.4 4 2.4 6 6.2 6.4-3.8.4-5.8 2.4-6.2 6.4-.4-4-2.4-6-6.2-6.4 3.8-.4 5.8-2.4 6.2-6.4z" fill="#F6E9C6" />
    </svg>
  );
}
