// 星匣 icon set: SF-Symbols-like glyphs drawn from scratch (24 viewBox,
// ~1.75 stroke, round caps). Tab icons have filled variants for the
// selected state. Never ship Apple's symbol files on the web.
import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';

type Draw = (cut: string) => ReactNode;

/* Outline glyphs (stroke = currentColor). Filled dots use fill="currentColor". */
const O = {
  house: (
    <>
      <path d="M3.2 11.4 12 4l8.8 7.4" />
      <path d="M5.6 9.7v8.9a1.6 1.6 0 0 0 1.6 1.6h9.6a1.6 1.6 0 0 0 1.6-1.6V9.7" />
      <path d="M10 20.2v-4.8a1.2 1.2 0 0 1 1.2-1.2h1.6a1.2 1.2 0 0 1 1.2 1.2v4.8" />
    </>
  ),
  gamecontroller: (
    <>
      <path d="M7.4 6.5h9.2a4.6 4.6 0 0 1 4.5 3.7l1 5.1a2.7 2.7 0 0 1-4.7 2.3l-1.6-1.9a1.9 1.9 0 0 0-1.5-.7H9.7a1.9 1.9 0 0 0-1.5.7l-1.6 1.9a2.7 2.7 0 0 1-4.7-2.3l1-5.1a4.6 4.6 0 0 1 4.5-3.7z" />
      <path d="M7.8 9.4v3.4M6.1 11.1h3.4" />
      <circle cx="15.9" cy="10.2" r="0.95" fill="currentColor" stroke="none" />
      <circle cx="17.7" cy="12" r="0.95" fill="currentColor" stroke="none" />
    </>
  ),
  cards: (
    <>
      <rect x="4.8" y="6.6" width="11" height="14.4" rx="2.4" />
      <path d="M8.4 6.6v-.7A2.4 2.4 0 0 1 10.8 3.5h6.4a2.4 2.4 0 0 1 2.4 2.4v9.6a2.4 2.4 0 0 1-2.4 2.4h-1.4" />
      <path d="M10.3 10.4c.27 1.66.94 2.33 2.6 2.6-1.66.27-2.33.94-2.6 2.6-.27-1.66-.94-2.33-2.6-2.6 1.66-.27 2.33-.94 2.6-2.6z" fill="currentColor" strokeWidth="0.6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7.2V12l3.3 2.1" />
    </>
  ),
  magnifyingglass: (
    <>
      <circle cx="10.6" cy="10.6" r="6.2" />
      <path d="m15.3 15.3 4.9 4.9" />
    </>
  ),
  'chevron.left': <path d="M14.6 5.2 8 12l6.6 6.8" />,
  'chevron.right': <path d="M9.4 5.2 16 12l-6.6 6.8" />,
  'chevron.down': <path d="M5.2 9.4 12 16l6.8-6.6" />,
  'chevron.up': <path d="M5.2 14.6 12 8l6.8 6.6" />,
  xmark: <path d="m6.4 6.4 11.2 11.2M17.6 6.4 6.4 17.6" />,
  info: (
    <>
      <circle cx="12" cy="6.6" r="1.4" fill="currentColor" stroke="none" />
      <path d="M10.2 10.6h2.1V18M9.9 18h4.7" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  checkmark: <path d="m5 12.6 4.6 4.6L19 7.2" />,
  ellipsis: (
    <>
      <circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="18" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <circle cx="12" cy="10" r="3.2" />
      <path d="M6.3 18.2c1.3-2 3.3-3.1 5.7-3.1s4.4 1.1 5.7 3.1" />
    </>
  ),
  wallet: (
    <>
      <path d="M6.6 6.4 15.8 4a1.4 1.4 0 0 1 1.75 1.36V6.4" />
      <rect x="3.4" y="6.4" width="17.2" height="13.2" rx="3" />
      <path d="M20.6 11.3h-3.9a2.2 2.2 0 0 0 0 4.4h3.9" />
      <circle cx="16.8" cy="13.5" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  'plus.circle': (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  'arrow.down.circle': (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 7.6v8.4M8.6 12.8 12 16.2l3.4-3.4" />
    </>
  ),
  'arrow.up.circle': (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 16.4V8M8.6 11.2 12 7.8l3.4 3.4" />
    </>
  ),
  'arrow.down': <path d="M12 4.8v14M6.4 13.4l5.6 5.6 5.6-5.6" />,
  'arrow.up': <path d="M12 19.2v-14M6.4 10.6 12 5l5.6 5.6" />,
  'list.bullet': (
    <>
      <circle cx="5.2" cy="7" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="5.2" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="5.2" cy="17" r="1.2" fill="currentColor" stroke="none" />
      <path d="M9.2 7h10.4M9.2 12h10.4M9.2 17h10.4" />
    </>
  ),
  'checkmark.shield': (
    <>
      <path d="M12 3.3 19 6v5.4c0 4.3-2.9 7.7-7 9.3-4.1-1.6-7-5-7-9.3V6z" />
      <path d="m8.9 12 2.2 2.2 4-4.3" />
    </>
  ),
  'questionmark.circle': (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M9.6 9.5a2.45 2.45 0 1 1 3.5 2.2c-.75.35-1.1.9-1.1 1.7v.5" />
      <circle cx="12" cy="16.9" r="1.05" fill="currentColor" stroke="none" />
    </>
  ),
  'speaker.wave': (
    <>
      <path d="M3.6 10.1a1 1 0 0 1 1-1h2.3l3.9-3.3a.75.75 0 0 1 1.24.57v11.26a.75.75 0 0 1-1.24.57L6.9 14.9H4.6a1 1 0 0 1-1-1z" />
      <path d="M15.2 9.3a4 4 0 0 1 0 5.4M17.8 6.8a7.6 7.6 0 0 1 0 10.4" />
    </>
  ),
  'speaker.slash': (
    <>
      <path d="M3.6 10.1a1 1 0 0 1 1-1h2.3l3.9-3.3a.75.75 0 0 1 1.24.57v11.26a.75.75 0 0 1-1.24.57L6.9 14.9H4.6a1 1 0 0 1-1-1z" />
      <path d="m15.6 9.6 4.8 4.8M20.4 9.6l-4.8 4.8" />
    </>
  ),
  haptics: (
    <>
      <rect x="8.3" y="3.8" width="7.4" height="16.4" rx="2.2" />
      <path d="M5.4 9.3a4.4 4.4 0 0 0 0 5.4M2.9 7.4a7.4 7.4 0 0 0 0 9.2M18.6 9.3a4.4 4.4 0 0 1 0 5.4M21.1 7.4a7.4 7.4 0 0 1 0 9.2" />
    </>
  ),
  appearance: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 3.4a8.6 8.6 0 0 0 0 17.2z" fill="currentColor" />
    </>
  ),
  drop: <path d="M12 3.6c2.9 3.6 6.2 7.1 6.2 10.9a6.2 6.2 0 0 1-12.4 0c0-3.8 3.3-7.3 6.2-10.9z" />,
  slowmo: <circle cx="12" cy="12" r="8.4" strokeDasharray="0.1 3.55" strokeWidth="2.2" />,
  bolt: <path d="M13.3 3.2 5.6 13.3h5.7l-1.1 7.5 7.7-10.2h-5.7z" />,
  'arrow.uturn.left': <path d="M9 6.4 4.6 10.8 9 15.2M4.9 10.8h10.2a4.6 4.6 0 0 1 0 9.2h-2.4" />,
  banknote: (
    <>
      <rect x="2.8" y="6.4" width="18.4" height="11.2" rx="2.4" />
      <circle cx="12" cy="12" r="2.6" />
      <circle cx="6.3" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="17.7" cy="12" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  bookmark: <path d="M7 3.8h10a1.4 1.4 0 0 1 1.4 1.4V20L12 16l-6.4 4V5.2A1.4 1.4 0 0 1 7 3.8z" />,
  copy: (
    <>
      <rect x="4.4" y="8" width="10.8" height="12.4" rx="2.2" />
      <path d="M8.6 8V5.8a2 2 0 0 1 2-2h7.4a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2h-2.8" />
    </>
  ),
  'arrow.clockwise': (
    <>
      <path d="M19.2 12A7.2 7.2 0 1 1 12 4.8" />
      <path d="m9.7 2.4 2.7 2.4-2.7 2.4" />
    </>
  ),
  'checkmark.circle': (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path d="m8.1 12.3 2.7 2.7 5.2-5.6" />
    </>
  ),
  'exclamationmark.triangle': (
    <>
      <path d="M10.4 4.6a1.85 1.85 0 0 1 3.2 0l7.1 12.4a1.85 1.85 0 0 1-1.6 2.8H4.9a1.85 1.85 0 0 1-1.6-2.8z" />
      <path d="M12 9.3v4.4" />
      <circle cx="12" cy="16.5" r="1.05" fill="currentColor" stroke="none" />
    </>
  ),
  'wifi.slash': (
    <>
      <path d="M2.7 9.3a13.2 13.2 0 0 1 18.6 0M5.7 12.4a8.9 8.9 0 0 1 12.6 0M8.7 15.5a4.7 4.7 0 0 1 6.6 0" />
      <circle cx="12" cy="18.7" r="1.2" fill="currentColor" stroke="none" />
      <path d="m4 3.6 16 16.8" />
    </>
  ),
  gift: (
    <>
      <rect x="3.2" y="7.4" width="17.6" height="3.6" rx="1.2" />
      <path d="M4.6 11v7.6a1.8 1.8 0 0 0 1.8 1.8h11.2a1.8 1.8 0 0 0 1.8-1.8V11M12 7.4v13" />
      <path d="M12 7.4C10.8 4.5 6.7 3.8 6.7 6.2c0 1.5 2.6 1.2 5.3 1.2s5.3.3 5.3-1.2c0-2.4-4.1-1.7-5.3 1.2" />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="13.2" r="7.4" />
      <path d="M12 13.2l3-3M10 3.4h4M12 3.4v2.4" />
    </>
  ),
  sparkles: (
    <>
      <path d="M10 6.2c.5 3.5 1.9 4.9 5.4 5.4-3.5.5-4.9 1.9-5.4 5.4-.5-3.5-1.9-4.9-5.4-5.4 3.5-.5 4.9-1.9 5.4-5.4z" />
      <path d="M17.6 3.2c.25 1.6.9 2.25 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.25 2.25-.9 2.5-2.5z" />
    </>
  ),
  star: <path d="m12 3.6 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />,
  link: (
    <>
      <path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l3-3a3.6 3.6 0 0 0-5.1-5.1l-1.3 1.3" />
      <path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-3 3a3.6 3.6 0 0 0 5.1 5.1l1.3-1.3" />
    </>
  ),
  'arrow.up.right': <path d="M7.4 16.6 16.4 7.6M9.2 7.2h7.6v7.6" />,
  logout: (
    <>
      <path d="M13.6 6.6V5a1.6 1.6 0 0 0-1.6-1.6H5.6A1.6 1.6 0 0 0 4 5v14a1.6 1.6 0 0 0 1.6 1.6H12a1.6 1.6 0 0 0 1.6-1.6v-1.6" />
      <path d="M9.4 12h11.2M17.4 8.8l3.2 3.2-3.2 3.2" />
    </>
  ),
  lock: (
    <>
      <rect x="5.4" y="10.4" width="13.2" height="10" rx="2.4" />
      <path d="M8.4 10.4V8a3.6 3.6 0 0 1 7.2 0v2.4" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <ellipse cx="12" cy="12" rx="3.8" ry="8.8" />
      <path d="M3.4 12h17.2" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="2" />
      <rect x="13" y="4" width="7" height="7" rx="2" />
      <rect x="4" y="13" width="7" height="7" rx="2" />
      <rect x="13" y="13" width="7" height="7" rx="2" />
    </>
  ),
  chart: <path d="M6 19.6v-6.4M12 19.6V5.6M18 19.6V9.8" strokeWidth="2.4" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="3.8" />
      <path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4" />
    </>
  ),
  moon: <path d="M19.6 14.8A8.2 8.2 0 1 1 9.2 4.4a6.6 6.6 0 0 0 10.4 10.4z" />,
  trophy: (
    <>
      <path d="M7.6 4.4h8.8v4.9a4.4 4.4 0 0 1-8.8 0z" />
      <path d="M7.6 6.2H5.4a2 2 0 0 0 0 4h2.4M16.4 6.2h2.2a2 2 0 0 1 0 4h-2.4M12 13.7v3.1M8.6 20h6.8" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15.6" r="3.9" />
      <path d="m10.8 12.8 8.6-8.6M16.4 6.8l2.2 2.2M14.2 9l1.8 1.8" />
    </>
  ),
  tray: (
    <>
      <path d="M3.5 13.5 6.1 6.3A1.6 1.6 0 0 1 7.6 5.2h8.8a1.6 1.6 0 0 1 1.5 1.1l2.6 7.2v4.8a1.6 1.6 0 0 1-1.6 1.6H5.1a1.6 1.6 0 0 1-1.6-1.6z" />
      <path d="M3.5 13.5h4.6a.6.6 0 0 1 .6.5 3.35 3.35 0 0 0 6.6 0 .6.6 0 0 1 .6-.5h4.6" />
    </>
  ),
  slider: (
    <>
      <path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9" />
      <circle cx="15" cy="7.5" r="2" />
      <circle cx="9" cy="16.5" r="2" />
    </>
  ),
  number: <path d="M9.6 4.4 8 19.6M16 4.4l-1.6 15.2M4.8 9h15M4.2 15h15" />,
  play: <path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l10.2-6.4a.8.8 0 0 0 0-1.4L9.2 4.9A.8.8 0 0 0 8 5.6z" />,
  'rectangle.stack': (
    <>
      <rect x="3.6" y="8.6" width="16.8" height="11.6" rx="2.4" />
      <path d="M5.8 5.8h12.4M8 3.4h8" />
    </>
  ),
  cube: (
    <>
      <path d="M12 3.4 19.6 7.6v8.8L12 20.6l-7.6-4.2V7.6z" />
      <path d="M4.6 7.7 12 11.9l7.4-4.2M12 11.9v8.6" />
    </>
  ),
  share: (
    <>
      <path d="M8.6 9.4H7.4A1.8 1.8 0 0 0 5.6 11.2v7.4a1.8 1.8 0 0 0 1.8 1.8h9.2a1.8 1.8 0 0 0 1.8-1.8v-7.4a1.8 1.8 0 0 0-1.8-1.8h-1.2" />
      <path d="M12 14.4V3.6M8.8 6.8 12 3.6l3.2 3.2" />
    </>
  ),
} satisfies Record<string, ReactNode>;
const OUT: Record<string, ReactNode> = O;

/* Filled glyphs; `cut` is a mask id for knock-outs. */
const F: Record<string, Draw | undefined> = {
  house: () => (
    <path d="M12 3.2c.33 0 .66.11.93.33l8.1 6.75a.95.95 0 0 1-1.22 1.46l-.71-.59v7.65a2.2 2.2 0 0 1-2.2 2.2h-2.5V16a1.4 1.4 0 0 0-1.4-1.4h-2a1.4 1.4 0 0 0-1.4 1.4v5H7.1a2.2 2.2 0 0 1-2.2-2.2v-7.65l-.71.59a.95.95 0 0 1-1.22-1.46l8.1-6.75c.27-.22.6-.33.93-.33z" />
  ),
  gamecontroller: (cut) => (
    <>
      <mask id={cut}>
        <rect width="24" height="24" fill="#fff" />
        <path d="M7.8 9.3v3.6M6 11.1h3.6" stroke="#000" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="15.9" cy="10.2" r="1.05" fill="#000" />
        <circle cx="17.7" cy="12" r="1.05" fill="#000" />
      </mask>
      <path
        mask={`url(#${cut})`}
        d="M7.4 5.7h9.2a5.4 5.4 0 0 1 5.3 4.35l1 5.1a3.5 3.5 0 0 1-6.1 3l-1.6-1.9a1.1 1.1 0 0 0-.85-.4H9.65a1.1 1.1 0 0 0-.85.4l-1.6 1.9a3.5 3.5 0 0 1-6.1-3l1-5.1A5.4 5.4 0 0 1 7.4 5.7z"
      />
    </>
  ),
  cards: (cut) => (
    <>
      <mask id={cut}>
        <rect width="24" height="24" fill="#fff" />
        <path d="M10.3 10.2c.28 1.75 1 2.47 2.75 2.75-1.75.28-2.47 1-2.75 2.75-.28-1.75-1-2.47-2.75-2.75 1.75-.28 2.47-1 2.75-2.75z" fill="#000" />
      </mask>
      <path d="M8.4 5.8v-.1A2.6 2.6 0 0 1 11 3.1h6.2a2.6 2.6 0 0 1 2.6 2.6v9.8a2.6 2.6 0 0 1-2.6 2.6h-.6V8.6a2.8 2.8 0 0 0-2.8-2.8z" opacity="0.55" />
      <rect mask={`url(#${cut})`} x="3.9" y="5.8" width="12.8" height="16" rx="2.8" />
    </>
  ),
  clock: (cut) => (
    <>
      <mask id={cut}>
        <rect width="24" height="24" fill="#fff" />
        <path d="M12 7.2V12l3.3 2.1" stroke="#000" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </mask>
      <circle mask={`url(#${cut})`} cx="12" cy="12" r="9.5" />
    </>
  ),
  'checkmark.circle': (cut) => (
    <>
      <mask id={cut}>
        <rect width="24" height="24" fill="#fff" />
        <path d="m8.1 12.3 2.7 2.7 5.2-5.6" stroke="#000" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </mask>
      <circle mask={`url(#${cut})`} cx="12" cy="12" r="9.6" />
    </>
  ),
  star: () => <path d="m12 3.2 2.65 5.36 5.9.86-4.27 4.16 1 5.88L12 16.68l-5.28 2.78 1-5.88-4.27-4.16 5.9-.86z" />,
  bolt: () => <path d="M13.6 2.6 5 13.9h6.2l-1.3 7.6 8.6-11.3h-6.2z" />,
  bookmark: () => <path d="M6.8 3.2h10.4a1.8 1.8 0 0 1 1.8 1.8v15.6a.6.6 0 0 1-.92.5L12 17.2l-6.08 3.9A.6.6 0 0 1 5 20.6V5a1.8 1.8 0 0 1 1.8-1.8z" />,
  'exclamationmark.triangle': (cut) => (
    <>
      <mask id={cut}>
        <rect width="24" height="24" fill="#fff" />
        <path d="M12 9.2v4.4" stroke="#000" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12" cy="16.6" r="1.15" fill="#000" />
      </mask>
      <path mask={`url(#${cut})`} d="M10.1 4.1a2.2 2.2 0 0 1 3.8 0l7.4 12.9a2.2 2.2 0 0 1-1.9 3.3H4.6a2.2 2.2 0 0 1-1.9-3.3z" />
    </>
  ),
  person: (cut) => (
    <>
      <mask id={cut}>
        <rect width="24" height="24" fill="#fff" />
        <circle cx="12" cy="10" r="3.4" fill="#000" />
        <path d="M5.9 18.6c1.3-2.2 3.5-3.5 6.1-3.5s4.8 1.3 6.1 3.5" stroke="#000" strokeWidth="2" fill="none" strokeLinecap="round" />
      </mask>
      <circle mask={`url(#${cut})`} cx="12" cy="12" r="9.6" />
    </>
  ),
};

export type IconName = keyof typeof O;
export const ICON_NAMES = Object.keys(O) as IconName[];

export interface IconProps {
  name: IconName;
  /** Pixel size (square). Default 22. */
  size?: number;
  /** Use the filled variant when there is one (selected tabs). */
  filled?: boolean;
  /** Stroke width at 24px; scaled visually by size. Default 1.75. */
  weight?: number;
  className?: string;
  style?: CSSProperties;
  /** Accessible label; omit for decorative icons. */
  label?: string;
}

export function Icon({ name, size = 22, filled = false, weight = 1.75, className, style, label }: IconProps) {
  const cut = useId().replace(/:/g, '');
  const fill = filled ? F[name] : undefined;
  const a11y = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const };
  if (fill) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} style={style} focusable="false" {...a11y}>
        {fill(`i${cut}`)}
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      focusable="false"
      {...a11y}
    >
      {OUT[name] ?? OUT.info}
    </svg>
  );
}

/** Brand mark for 星匣: a sparkle rising out of an open box, on the system tint. */
export function BrandMark({ size = 28, radius }: { size?: number; radius?: number }) {
  const r = radius ?? Math.round(size * 0.2237);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" style={{ borderRadius: r }}>
      <defs>
        <linearGradient id="sbm-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3c9dff" />
          <stop offset="1" stopColor="#0066e0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill="url(#sbm-bg)" />
      <path d="M17 32.5v13.2a3.3 3.3 0 0 0 3.3 3.3h23.4a3.3 3.3 0 0 0 3.3-3.3V32.5" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 32.5h12M39 32.5h12" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M32 11.5c.9 7.6 4.4 11.1 12 12-7.6.9-11.1 4.4-12 12-.9-7.6-4.4-11.1-12-12 7.6-.9 11.1-4.4 12-12z" fill="#fff" />
    </svg>
  );
}
