// 幸運轉盤 stage art: a static metal bezel, a rotating face (54 wedges drawn
// exactly as wide as their chance, pegs, radial labels, the 50x rim badge), a
// static gloss layer (lighting never turns with the wheel), an HTML hub for the
// result, and a glass flapper on top. The screen drives the motion through the
// WheelRig (transforms on refs, no React state per frame).
import { memo, useLayoutEffect, useRef } from 'react';
import type { ReactNode, Ref } from 'react';
import { WHEEL_GEOMETRY } from '../../../shared/games/wheel';
import type { WheelRig } from './rig';

const R_DISC = 91;
const R_PEG = 87.2;
const R_LABEL = 70;
const R_HUB = 33;
const R_BADGE = 95.6;

const rad = (d: number) => (d * Math.PI) / 180;
const f = (n: number) => n.toFixed(3);
export const pt = (r: number, deg: number) => [r * Math.sin(rad(deg)), -r * Math.cos(rad(deg))] as const;

export function wedge(r0: number, r1: number, a0: number, a1: number): string {
  const [x0, y0] = pt(r1, a0);
  const [x1, y1] = pt(r1, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  if (r0 <= 0) return `M0 0L${f(x0)} ${f(y0)}A${r1} ${r1} 0 ${large} 1 ${f(x1)} ${f(y1)}Z`;
  const [x2, y2] = pt(r0, a1);
  const [x3, y3] = pt(r0, a0);
  return `M${f(x0)} ${f(y0)}A${r1} ${r1} 0 ${large} 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${r0} ${r0} 0 ${large} 0 ${f(x3)} ${f(y3)}Z`;
}

export type WheelTone = 'zero' | 'sr' | 'ssr' | 'ur' | 'rainbow';

/** Colour family per multiplier = the rarity of the card it mints (shared/cards tierForMult). */
export function toneOf(mult: number): WheelTone {
  if (mult >= 50) return 'rainbow';
  if (mult >= 3) return 'ur';
  if (mult >= 2) return 'ssr';
  if (mult >= 1) return 'sr';
  return 'zero';
}

/** Label printed on the wedge (same 2-decimal form as everywhere else). */
function artLabel(mult: number): string {
  return `${mult.toFixed(2)}x`;
}

const SEGS = WHEEL_GEOMETRY.map((g) => {
  const a0 = g.start * 360;
  const a1 = (g.start + g.size) * 360;
  const mid = (a0 + a1) / 2;
  return {
    a0,
    a1,
    mid,
    mult: g.mult,
    tone: toneOf(g.mult),
    d: wedge(0, R_DISC + 0.4, a0, a1),
    label: g.mult > 0 && g.mult < 50 ? artLabel(g.mult) : null,
  };
});

const BADGE = SEGS.find((s) => s.mult === 50)!;

/** Rotating face; re-renders only when the landed segment changes. */
const Face = memo(function Face({ landed }: { landed: number | null }) {
  return (
    <svg className="wheel-face" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        {/* along-the-radius rainbow so every UR colour shows on the 1.8° sliver */}
        <radialGradient id="g3w-rainbow" cx="0" cy="0" r={R_DISC} gradientUnits="userSpaceOnUse">
          <stop offset={R_HUB / R_DISC} stopColor="#00c0e8" />
          <stop offset="0.55" stopColor="#6155f5" />
          <stop offset="0.7" stopColor="#cb30e0" />
          <stop offset="0.85" stopColor="#ff2d55" />
          <stop offset="1" stopColor="#ff8d28" />
        </radialGradient>
        <linearGradient id="g3w-badge" x1="-8" y1="0" x2="8" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff8d28" />
          <stop offset="0.3" stopColor="#ff2d55" />
          <stop offset="0.55" stopColor="#cb30e0" />
          <stop offset="0.78" stopColor="#6155f5" />
          <stop offset="1" stopColor="#00c0e8" />
        </linearGradient>
        {/* centred so the studs look the same at any rotation */}
        <radialGradient id="g3w-peg">
          <stop offset="0" className="wheel-peg-s0" />
          <stop offset="0.45" className="wheel-peg-s1" />
          <stop offset="1" className="wheel-peg-s2" />
        </radialGradient>
      </defs>
      <circle r={R_DISC + 0.4} className="wheel-base" />
      {SEGS.map((s, i) => (
        <g key={i} className="wheel-seg" data-dim={landed !== null && landed !== i ? '' : undefined}>
          <path d={s.d} className="wheel-wedge" data-tone={s.tone} />
          {s.label ? (
            <text className="wheel-label" transform={`rotate(${f(s.mid)}) translate(0 ${-R_LABEL}) rotate(-90)`} textAnchor="middle" dominantBaseline="central">
              {s.label}
            </text>
          ) : null}
        </g>
      ))}
      {/* hairline dividers */}
      {SEGS.map((s, i) => {
        const [x0, y0] = pt(R_HUB, s.a0);
        const [x1, y1] = pt(R_DISC, s.a0);
        return <line key={`d${i}`} x1={f(x0)} y1={f(y0)} x2={f(x1)} y2={f(y1)} className="wheel-divider" />;
      })}
      {/* pegs on every boundary */}
      {SEGS.map((s, i) => {
        const [x, y] = pt(R_PEG, s.a0);
        return (
          <g key={`p${i}`}>
            <circle cx={f(x + 0.25)} cy={f(y + 0.35)} r="1.45" className="wheel-peg-shadow" />
            <circle cx={f(x)} cy={f(y)} r="1.3" fill="url(#g3w-peg)" className="wheel-peg" />
          </g>
        );
      })}
      {/* 50x badge riding on the rim */}
      <g transform={`rotate(${f(BADGE.mid)})`} className="wheel-badge" data-dim={landed !== null && SEGS[landed]?.mult !== 50 ? '' : undefined}>
        <rect x="-7.6" y={-R_BADGE - 4.1} width="15.2" height="8.2" rx="4.1" fill="url(#g3w-badge)" className="wheel-badge-pill" />
        <text x="0" y={-R_BADGE + 0.2} className="wheel-badge-text" textAnchor="middle" dominantBaseline="central">
          50x
        </text>
      </g>
    </svg>
  );
});

/** Pulsing outline over the landed segment (its own layer: compositor-only pulse). */
const Highlight = memo(function Highlight({ landed }: { landed: number }) {
  const s = SEGS[landed];
  // keep slivers visible: the outline is drawn, the area is exact
  return (
    <svg className="wheel-hl" viewBox="-100 -100 200 200" aria-hidden="true">
      <path d={wedge(R_HUB + 0.5, R_DISC - 0.6, s.a0, s.a1)} className="wheel-hl-path" />
    </svg>
  );
});

/** Static lighting: vignette, specular, bezel bevels. Never rotates. */
export const Gloss = memo(function Gloss() {
  return (
    <svg className="wheel-gloss" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <radialGradient id="g3w-vignette" cx="0" cy="0" r={R_DISC} gradientUnits="userSpaceOnUse">
          <stop offset="0.5" stopColor="#000" stopOpacity="0" />
          <stop offset="0.86" stopColor="#000" stopOpacity="0.05" />
          <stop offset="1" className="wheel-vignette-edge" />
        </radialGradient>
        <radialGradient id="g3w-spec">
          <stop offset="0" className="wheel-spec-core" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="g3w-bevel" x1="0" y1="-100" x2="0" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" className="wheel-bevel-s0" />
          <stop offset="0.5" className="wheel-bevel-s1" />
          <stop offset="1" className="wheel-bevel-s2" />
        </linearGradient>
        <clipPath id="g3w-face-clip">
          <circle r={R_DISC} />
        </clipPath>
      </defs>
      <g clipPath="url(#g3w-face-clip)">
        <circle r={R_DISC} fill="url(#g3w-vignette)" />
        <ellipse cx="-30" cy="-47" rx="64" ry="34" transform="rotate(-34 -30 -47)" fill="url(#g3w-spec)" />
      </g>
      {/* lip of the bezel casting onto the face */}
      <circle r={R_DISC + 0.2} className="wheel-lip" />
      {/* bezel edges */}
      <circle r="99.6" className="wheel-bevel-outer" />
      <circle r="98.7" fill="none" stroke="url(#g3w-bevel)" className="wheel-bevel-top" />
      <circle r={R_DISC + 1.4} fill="none" stroke="url(#g3w-bevel)" className="wheel-bevel-inner" />
    </svg>
  );
});

/** Glass flapper; pivot above the bezel, tip between the pegs. */
const FLAP_PATH = (() => {
  // teardrop: circle (r 4.8) around the pivot (0, -104) tangent to a tip at (0, -84)
  const cy = -104;
  const r = 4.8;
  const tip = -83.6;
  const d = tip - cy;
  const a = Math.acos(r / d);
  const tx = r * Math.sin(a);
  const ty = cy + r * Math.cos(a);
  // round the tip a little
  const k = 1.6;
  const ux = tx / Math.hypot(tx, tip - ty);
  const uy = (tip - ty) / Math.hypot(tx, tip - ty);
  const bx = ux * k;
  const by = tip - uy * k;
  return `M${f(tx)} ${f(ty)}A${r} ${r} 0 1 0 ${f(-tx)} ${f(ty)}L${f(-bx)} ${f(by)}Q0 ${f(tip + 0.2)} ${f(bx)} ${f(by)}Z`;
})();

export function Flapper({ innerRef }: { innerRef: Ref<SVGSVGElement> }) {
  return (
    <svg ref={innerRef} className="wheel-flap" viewBox="-12 -112 24 32" aria-hidden="true">
      <defs>
        <linearGradient id="g3w-flap-fill" x1="-5" y1="0" x2="5" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" className="wheel-flap-s0" />
          <stop offset="0.5" className="wheel-flap-s1" />
          <stop offset="1" className="wheel-flap-s2" />
        </linearGradient>
        <radialGradient id="g3w-pin" cx="-0.6" cy="-104.7" r="2.4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.6" stopColor="#d1d1d6" />
          <stop offset="1" stopColor="#8e8e93" />
        </radialGradient>
      </defs>
      <path d={FLAP_PATH} fill="url(#g3w-flap-fill)" className="wheel-flap-body" />
      {/* specular streak on the left edge */}
      <path d="M-3.2 -101.2 L-0.9 -88.6" className="wheel-flap-streak" />
      <circle cx="0" cy="-104" r="2.1" fill="url(#g3w-pin)" className="wheel-flap-pin" />
    </svg>
  );
}

export interface LuckyWheelProps {
  rig: WheelRig;
  /** Segment index to spotlight after landing, or null. */
  landed: number | null;
  /** Hub content (idle text or the result badge). */
  hub: ReactNode;
  /** Reduced motion: no pulsing. */
  still?: boolean;
}

export function LuckyWheel({ rig, landed, hub, still }: LuckyWheelProps) {
  const discRef = useRef<HTMLDivElement>(null);
  const flapRef = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    rig.attach(discRef.current, flapRef.current);
  }, [rig]);

  return (
    <div className="wheel-box" data-still={still ? '' : undefined}>
      <div className="g3-floor wheel-floor" />
      <div className="wheel-bezel" />
      <div ref={discRef} className="wheel-disc">
        <Face landed={landed} />
        {landed !== null ? <Highlight key={landed} landed={landed} /> : null}
      </div>
      <Gloss />
      <div className="wheel-hub">{hub}</div>
      <Flapper innerRef={flapRef} />
    </div>
  );
}
