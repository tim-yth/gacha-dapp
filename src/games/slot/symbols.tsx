// Slot symbol art: one hidden SVG sprite holding the 7 symbols (sharp) and a
// pre-blurred variant of each for fast spinning. Cells reference them with
// <use href="#g3s-slot-s3"> / "#g3s-slot-b3"; the filters never animate.
import { memo } from 'react';
import type { CSSProperties } from 'react';

export const SYMBOL_COUNT = 7;
export const symHref = (sym: number, blur = false) => `#g3s-slot-${blur ? 'b' : 's'}${sym}`;

type Pt = readonly [number, number];
const r2 = (n: number) => Math.round(n * 100) / 100;
const pts = (list: readonly Pt[]) => list.map(([x, y]) => `${r2(x)},${r2(y)}`).join(' ');
const polar = (cx: number, cy: number, r: number, a: number): Pt => [cx + r * Math.cos(a), cy + r * Math.sin(a)];

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Colour along a dark → mid → light ramp, t in 0…1. */
function ramp(stops: readonly string[], t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const a = hex(stops[i]);
  const b = hex(stops[i + 1]);
  const k = x - i;
  const c = a.map((v, j) => Math.round(v + (b[j] - v) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** Light comes from the upper left (screen coordinates, y down). */
const LIGHT = (() => {
  const l = Math.hypot(-1, -1.25);
  return [-1 / l, -1.25 / l] as const;
})();

// ---- Star: ten bevelled facets shaded by their outward normal ----
const STAR = (() => {
  const cx = 32;
  const cy = 33.5;
  const ring: Pt[] = Array.from({ length: 10 }, (_, i) => polar(cx, cy, i % 2 ? 11.6 : 27, -Math.PI / 2 + (i * Math.PI) / 5));
  const tones = ['#4a0f7a', '#8a2bc2', '#c45ce8', '#f5c6ff'];
  const facets = ring.map((p, i) => {
    const q = ring[(i + 1) % 10];
    // outward normal of the edge p→q
    let nx = q[1] - p[1];
    let ny = -(q[0] - p[0]);
    const mx = (p[0] + q[0]) / 2 - cx;
    const my = (p[1] + q[1]) / 2 - cy;
    if (nx * mx + ny * my < 0) {
      nx = -nx;
      ny = -ny;
    }
    const l = Math.hypot(nx, ny);
    const lit = (nx / l) * LIGHT[0] + (ny / l) * LIGHT[1];
    return { d: pts([[cx, cy], p, q]), fill: ramp(tones, 0.5 + 0.48 * lit) };
  });
  return { outline: pts(ring), facets, cx, cy };
})();

// ---- Orange slice: ten wedges around a pith centre ----
const ORANGE = (() => {
  const cx = 32;
  const cy = 33;
  const n = 10;
  const gap = 0.075;
  return Array.from({ length: n }, (_, i) => {
    const a0 = (i * 2 * Math.PI) / n + gap - Math.PI / 2;
    const a1 = ((i + 1) * 2 * Math.PI) / n - gap - Math.PI / 2;
    const am = (a0 + a1) / 2;
    const tip = polar(cx, cy, 3.4, am);
    const p0 = polar(cx, cy, 18.6, a0);
    const p1 = polar(cx, cy, 18.6, a1);
    const c0 = polar(cx, cy, 10, a0 - 0.05);
    const c1 = polar(cx, cy, 10, a1 + 0.05);
    return `M${r2(tip[0])} ${r2(tip[1])} Q${r2(c0[0])} ${r2(c0[1])} ${r2(p0[0])} ${r2(p0[1])} A18.6 18.6 0 0 1 ${r2(p1[0])} ${r2(p1[1])} Q${r2(c1[0])} ${r2(c1[1])} ${r2(tip[0])} ${r2(tip[1])}Z`;
  });
})();

// ---- Diamond (side profile brilliant) ----
const DIAMOND = (() => {
  const T: Pt[] = [
    [19, 13],
    [32, 13],
    [45, 13],
  ];
  const G: Pt[] = [
    [5.5, 25],
    [14.5, 25],
    [24, 25],
    [32, 25],
    [40, 25],
    [49.5, 25],
    [58.5, 25],
  ];
  const C: Pt = [32, 58.5];
  const crown = [
    { p: [G[0], T[0], G[2]], f: '#e9f7ff' },
    { p: [T[0], T[1], G[2]], f: '#b9e3ff' },
    { p: [G[2], T[1], G[4]], f: '#ffffff' },
    { p: [T[1], T[2], G[4]], f: '#8fd0ff' },
    { p: [G[4], T[2], G[6]], f: '#57aef2' },
  ];
  const pav = ['#a9ddff', '#e8f7ff', '#4ea9f0', '#a3d8ff', '#2b82d8', '#1a55ad'];
  const pavilion = pav.map((f, i) => ({ p: [G[i], G[i + 1], C], f }));
  return { crown, pavilion, outline: pts([G[0], T[0], T[2], G[6], C]) };
})();

const DS = 'url(#g3s-slot-ds)';

function Cherry() {
  return (
    <g filter={DS}>
      <path d="M21 34.5C23 25 28.5 17 36.5 10.5" fill="none" stroke="url(#g3s-slot-stem)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M43.5 36C42.5 27 40 18.5 36.5 10.5" fill="none" stroke="url(#g3s-slot-stem)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M36.5 10.5C41 4.5 50.5 3.6 57.5 7.8C52.4 14.6 42.6 15.6 36.5 10.5Z" fill="url(#g3s-slot-leaf)" />
      <path d="M38.6 10.4C43.6 8.6 49.6 8 55.4 8" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1" strokeLinecap="round" />
      <circle cx="20.5" cy="45" r="12.6" fill="url(#g3s-slot-cherry)" />
      <circle cx="43" cy="47" r="12.6" fill="url(#g3s-slot-cherry)" />
      <path d="M43 34.4a12.6 12.6 0 0 1 0 25.2" fill="none" stroke="#7d0613" strokeOpacity="0.25" strokeWidth="1" />
      <ellipse cx="15.6" cy="39.6" rx="4.2" ry="2.6" transform="rotate(-38 15.6 39.6)" fill="#fff" opacity="0.88" />
      <ellipse cx="38.2" cy="41.6" rx="4.2" ry="2.6" transform="rotate(-38 38.2 41.6)" fill="#fff" opacity="0.88" />
      <path d="M27.8 51.5a12.6 12.6 0 0 1-9.6 6" fill="none" stroke="#ff8a8a" strokeOpacity="0.55" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M50.4 53.5a12.6 12.6 0 0 1-9.6 6" fill="none" stroke="#ff8a8a" strokeOpacity="0.55" strokeWidth="1.2" strokeLinecap="round" />
    </g>
  );
}

function Lemon() {
  return (
    <g filter={DS}>
      <path d="M53.2 21.6C53.4 15.8 56.8 11.8 62 10.8C62.2 16.4 58.6 20.6 53.2 21.6Z" fill="url(#g3s-slot-leaf)" />
      <path d="M54.4 20.2C56.2 16.8 58.4 14.4 60.8 12.6" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="0.8" strokeLinecap="round" />
      <g transform="translate(31.5 35) rotate(-28) scale(1.03)">
        <path
          d="M-27.5 0C-26.4-1.6-25-3.4-23.8-5.6C-20-13.4-10.4-17.4 0-17.4C10.4-17.4 20-13.4 23.8-5.6C25-3.4 26.4-1.6 27.5 0C26.4 1.6 25 3.4 23.8 5.6C20 13.4 10.4 17.4 0 17.4C-10.4 17.4-20 13.4-23.8 5.6C-25 3.4-26.4 1.6-27.5 0Z"
          fill="url(#g3s-slot-lemon)"
          stroke="#c08e00"
          strokeOpacity="0.45"
          strokeWidth="0.9"
        />
        <ellipse cx="-7" cy="-9.2" rx="10" ry="3.4" fill="#fff" opacity="0.72" />
        <ellipse cx="9.5" cy="-11.2" rx="2.2" ry="1.1" fill="#fff" opacity="0.5" />
        <g fill="#b07f00" opacity="0.22">
          <circle cx="6" cy="2" r="0.8" />
          <circle cx="12" cy="6" r="0.8" />
          <circle cx="-4" cy="7" r="0.8" />
          <circle cx="16" cy="-2" r="0.7" />
          <circle cx="2" cy="11" r="0.7" />
          <circle cx="-12" cy="3" r="0.7" />
        </g>
      </g>
    </g>
  );
}

function Orange() {
  return (
    <g filter={DS}>
      <circle cx="32" cy="33" r="25" fill="url(#g3s-slot-rind)" stroke="#b84a00" strokeOpacity="0.45" strokeWidth="0.9" />
      <circle cx="32" cy="33" r="21.6" fill="url(#g3s-slot-pith)" />
      {ORANGE.map((d, i) => (
        <path key={i} d={d} fill="url(#g3s-slot-pulp)" />
      ))}
      <circle cx="32" cy="33" r="2.2" fill="#fff6e6" />
      <path d="M13.5 22.5A21.5 21.5 0 0 1 30 10.6" fill="none" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.8" strokeLinecap="round" />
      <g fill="#fff" opacity="0.38">
        <ellipse cx="25" cy="21.5" rx="1.1" ry="3.4" transform="rotate(-30 25 21.5)" />
        <ellipse cx="20" cy="29" rx="1" ry="3" transform="rotate(-68 20 29)" />
        <ellipse cx="33.5" cy="19" rx="0.9" ry="3" transform="rotate(8 33.5 19)" />
      </g>
    </g>
  );
}

function Bell() {
  return (
    <g filter={DS}>
      <circle cx="32" cy="8.4" r="3.4" fill="none" stroke="url(#g3s-slot-gold-h)" strokeWidth="2.3" />
      <circle cx="32" cy="55" r="4.4" fill="url(#g3s-slot-gold-r)" />
      <path
        d="M32 11.4C23.4 11.4 18.4 17.8 18 27.4L17.1 38C16.7 42.5 13.8 45.4 10 47.4L10 49.4L54 49.4L54 47.4C50.2 45.4 47.3 42.5 46.9 38L46 27.4C45.6 17.8 40.6 11.4 32 11.4Z"
        fill="url(#g3s-slot-gold-h)"
        stroke="#7a4d00"
        strokeOpacity="0.5"
        strokeWidth="0.9"
      />
      <path d="M8.5 47.2Q32 53.6 55.5 47.2L55.5 50.8Q32 57.2 8.5 50.8Z" fill="url(#g3s-slot-gold-lip)" stroke="#7a4d00" strokeOpacity="0.45" strokeWidth="0.8" />
      <path d="M24 19.5C22.4 25.6 21.9 32.6 22 40" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M13 48.6Q22 50.8 30 51.3" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.1" strokeLinecap="round" />
      <circle cx="38.6" cy="17.4" r="1.3" fill="#fff" opacity="0.6" />
    </g>
  );
}

function Star() {
  return (
    <g filter={DS}>
      <polygon points={STAR.outline} fill="#5e168f" stroke="#5e168f" strokeWidth="4.2" strokeLinejoin="round" />
      {STAR.facets.map((f, i) => (
        <polygon key={i} points={f.d} fill={f.fill} />
      ))}
      <polygon points={STAR.outline} fill="none" stroke="#f9d9ff" strokeOpacity="0.35" strokeWidth="0.7" strokeLinejoin="round" />
      <path d="M32 9.5L29.4 20.4" stroke="#fff" strokeOpacity="0.7" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="25.2" cy="27.4" r="1.6" fill="#fff" opacity="0.75" />
    </g>
  );
}

const SEVEN = 'M13 11.5H51.5V20.6C43.8 29.3 37.9 40.6 35.8 54H21.6C23.6 40.6 29.6 30.6 36.6 22.4H13Z';
function Seven() {
  return (
    <g filter={DS}>
      <path d={SEVEN} fill="#6b0812" stroke="#6b0812" strokeWidth="7.2" strokeLinejoin="round" transform="translate(0.6 0.9)" />
      <path d={SEVEN} fill="none" stroke="url(#g3s-slot-gold-v)" strokeWidth="4.4" strokeLinejoin="round" />
      <path d={SEVEN} fill="url(#g3s-slot-seven)" />
      <path d="M15.4 13.9H49" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M33.8 24.4C29.6 29.8 26.2 37.4 24.4 50.6" fill="none" stroke="#fff" strokeOpacity="0.36" strokeWidth="1.4" strokeLinecap="round" />
    </g>
  );
}

function Diamond() {
  return (
    <g filter={DS}>
      <polygon points={DIAMOND.outline} fill="#1d5fb8" stroke="#1d4f9c" strokeOpacity="0.7" strokeWidth="1.6" strokeLinejoin="round" />
      {DIAMOND.crown.map((f, i) => (
        <polygon key={`c${i}`} points={pts(f.p)} fill={f.f} stroke="#ffffff" strokeOpacity="0.75" strokeWidth="0.55" strokeLinejoin="round" />
      ))}
      {DIAMOND.pavilion.map((f, i) => (
        <polygon key={`p${i}`} points={pts(f.p)} fill={f.f} stroke="#ffffff" strokeOpacity="0.55" strokeWidth="0.5" strokeLinejoin="round" />
      ))}
      <path d="M5.5 25H58.5" stroke="#ffffff" strokeOpacity="0.9" strokeWidth="0.9" />
      <path d="M50.5 6.5l1.2 3.4 3.4 1.2-3.4 1.2-1.2 3.4-1.2-3.4-3.4-1.2 3.4-1.2z" fill="#fff" />
      <circle cx="22" cy="19.4" r="1.2" fill="#fff" opacity="0.9" />
    </g>
  );
}

const ART = [Cherry, Lemon, Orange, Bell, Star, Seven, Diamond];

const HIDDEN: CSSProperties = { position: 'absolute', width: 0, height: 0, overflow: 'hidden', pointerEvents: 'none' };

/** Mount once per screen. Gradients and filters are shared by every cell. */
export const SlotSprite = memo(function SlotSprite() {
  return (
    <svg aria-hidden="true" focusable="false" style={HIDDEN} width="0" height="0">
      <defs>
        <filter id="g3s-slot-ds" x="-20%" y="-20%" width="140%" height="150%" colorInterpolationFilters="sRGB">
          <feDropShadow dx="0" dy="1.4" stdDeviation="1.3" floodColor="#000" floodOpacity="0.26" />
        </filter>
        <filter id="g3s-slot-vb" x="-6%" y="-40%" width="112%" height="180%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="0 5.5" />
        </filter>
        <radialGradient id="g3s-slot-cherry" cx="0.36" cy="0.3" r="0.78">
          <stop offset="0" stopColor="#ffa3a3" />
          <stop offset="0.28" stopColor="#ff3b47" />
          <stop offset="0.72" stopColor="#c8101f" />
          <stop offset="1" stopColor="#7d0613" />
        </radialGradient>
        <linearGradient id="g3s-slot-stem" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4f7a1f" />
          <stop offset="1" stopColor="#7cb342" />
        </linearGradient>
        <linearGradient id="g3s-slot-leaf" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a5e36b" />
          <stop offset="0.55" stopColor="#46b04a" />
          <stop offset="1" stopColor="#1f7a33" />
        </linearGradient>
        <radialGradient id="g3s-slot-lemon" cx="0.38" cy="0.32" r="0.8">
          <stop offset="0" stopColor="#fffbd1" />
          <stop offset="0.34" stopColor="#ffe24d" />
          <stop offset="0.78" stopColor="#f2c200" />
          <stop offset="1" stopColor="#c79300" />
        </radialGradient>
        <radialGradient id="g3s-slot-rind" cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffc56b" />
          <stop offset="0.5" stopColor="#ff8a00" />
          <stop offset="1" stopColor="#cf5200" />
        </radialGradient>
        <radialGradient id="g3s-slot-pith" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.8" stopColor="#fffaf2" />
          <stop offset="1" stopColor="#ffe3bd" />
        </radialGradient>
        <radialGradient id="g3s-slot-pulp" cx="32" cy="33" r="19" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffe3a8" />
          <stop offset="0.45" stopColor="#ffb238" />
          <stop offset="1" stopColor="#ff8500" />
        </radialGradient>
        <linearGradient id="g3s-slot-gold-h" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#9a6500" />
          <stop offset="0.16" stopColor="#ffe27a" />
          <stop offset="0.34" stopColor="#ffd23f" />
          <stop offset="0.6" stopColor="#efb000" />
          <stop offset="0.84" stopColor="#c48600" />
          <stop offset="1" stopColor="#7a4d00" />
        </linearGradient>
        <linearGradient id="g3s-slot-gold-lip" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8a5800" />
          <stop offset="0.2" stopColor="#f6cc45" />
          <stop offset="0.55" stopColor="#d99c00" />
          <stop offset="1" stopColor="#6e4500" />
        </linearGradient>
        <radialGradient id="g3s-slot-gold-r" cx="0.38" cy="0.32" r="0.75">
          <stop offset="0" stopColor="#fff1b0" />
          <stop offset="0.5" stopColor="#e8a800" />
          <stop offset="1" stopColor="#8a5800" />
        </radialGradient>
        <linearGradient id="g3s-slot-gold-v" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff0a8" />
          <stop offset="0.45" stopColor="#ffc928" />
          <stop offset="1" stopColor="#c98a00" />
        </linearGradient>
        <linearGradient id="g3s-slot-seven" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff7b7b" />
          <stop offset="0.35" stopColor="#ff2d3d" />
          <stop offset="0.75" stopColor="#d10f22" />
          <stop offset="1" stopColor="#8c0614" />
        </linearGradient>
        {ART.map((A, i) => (
          <g key={i} id={`g3s-slot-s${i}`}>
            <A />
          </g>
        ))}
        {ART.map((_, i) => (
          <g key={i} id={`g3s-slot-b${i}`} filter="url(#g3s-slot-vb)" opacity="0.92">
            <use href={`#g3s-slot-s${i}`} transform="translate(0 -4.5) scale(1 1.14)" />
          </g>
        ))}
      </defs>
    </svg>
  );
});

/** One symbol as a standalone icon (paytable, rules). */
export function SymbolIcon({ sym, size = 28, className }: { sym: number; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ overflow: 'visible' }}>
      <use href={symHref(sym)} />
    </svg>
  );
}
