// 酒吧轉盤 wheel art: the lucky wheel's bezel, gloss and glass flapper around a
// face of 34 arcs, each drawn exactly as wide as its chance (BARS_RING). Your
// pick stays lit while the other bars dim; after landing the arc under the
// pointer pulses. Motion comes from the shared WheelRig (refs, no per-frame state).
import { memo, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { BARS_RING, BARS_TOTAL } from '../../../shared/games/bars';
import type { BarsKey, BarsOutcome } from '../../../shared/games/bars';
import { Flapper, Gloss, pt, wedge } from '../wheel/LuckyWheel';
import type { WheelRig } from '../wheel/rig';

const R_DISC = 91;
const R_PEG = 87.2;
const R_LABEL = 69;
const R_HUB = 33;
const f = (n: number) => n.toFixed(3);

export const BAR_LABEL: Record<BarsOutcome, string> = {
  x2: '2.06x',
  x4: '4.13x',
  x8: '8.25x',
  x16: '16.50x',
  x32: '33.00x',
  x64: '66.00x',
  house: '',
};

const ARCS = BARS_RING.map((a) => {
  const a0 = (a.start / BARS_TOTAL) * 360;
  const a1 = ((a.start + a.units) / BARS_TOTAL) * 360;
  return { a0, a1, mid: (a0 + a1) / 2, outcome: a.outcome, d: wedge(0, R_DISC + 0.4, a0, a1) };
});

/** Peg positions (fractions of a turn) for the rig. */
export const BARS_BOUNDARIES: readonly number[] = BARS_RING.map((a) => a.start / BARS_TOTAL);

const Face = memo(function Face({ pick, landed }: { pick: BarsKey; landed: number | null }) {
  return (
    <svg className="wheel-face" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <radialGradient id="bars-rainbow" cx="0" cy="0" r={R_DISC} gradientUnits="userSpaceOnUse">
          <stop offset={R_HUB / R_DISC} stopColor="#00c0e8" />
          <stop offset="0.55" stopColor="#6155f5" />
          <stop offset="0.7" stopColor="#cb30e0" />
          <stop offset="0.85" stopColor="#ff2d55" />
          <stop offset="1" stopColor="#ff8d28" />
        </radialGradient>
        <radialGradient id="bars-peg">
          <stop offset="0" className="bars-peg-s0" />
          <stop offset="0.45" className="bars-peg-s1" />
          <stop offset="1" className="bars-peg-s2" />
        </radialGradient>
      </defs>
      <circle r={R_DISC + 0.4} className="wheel-base" />
      {ARCS.map((s, i) => {
        const dim = landed !== null ? landed !== i : s.outcome !== pick;
        return (
          <g key={i} className="wheel-seg" data-dim={dim ? '' : undefined}>
            <path d={s.d} className="bars-wedge" data-bar={s.outcome} />
            {s.outcome !== 'house' ? (
              <text className="wheel-label bars-label" transform={`rotate(${f(s.mid)}) translate(0 ${-R_LABEL}) rotate(-90)`} textAnchor="middle" dominantBaseline="central">
                {BAR_LABEL[s.outcome]}
              </text>
            ) : null}
          </g>
        );
      })}
      {ARCS.map((s, i) => {
        const [x0, y0] = pt(R_HUB, s.a0);
        const [x1, y1] = pt(R_DISC, s.a0);
        return <line key={`d${i}`} x1={f(x0)} y1={f(y0)} x2={f(x1)} y2={f(y1)} className="wheel-divider" />;
      })}
      {ARCS.map((s, i) => {
        const [x, y] = pt(R_PEG, s.a0);
        return (
          <g key={`p${i}`}>
            <circle cx={f(x + 0.25)} cy={f(y + 0.35)} r="1.45" className="wheel-peg-shadow" />
            <circle cx={f(x)} cy={f(y)} r="1.3" fill="url(#bars-peg)" className="wheel-peg" />
          </g>
        );
      })}
    </svg>
  );
});

const Highlight = memo(function Highlight({ landed }: { landed: number }) {
  const s = ARCS[landed];
  return (
    <svg className="wheel-hl" viewBox="-100 -100 200 200" aria-hidden="true">
      <path d={wedge(R_HUB + 0.5, R_DISC - 0.6, s.a0, s.a1)} className="wheel-hl-path" />
    </svg>
  );
});

export interface BarsWheelProps {
  rig: WheelRig;
  pick: BarsKey;
  /** Arc index (BARS_RING) under the pointer after landing, or null. */
  landed: number | null;
  hub: ReactNode;
  still?: boolean;
}

export function BarsWheel({ rig, pick, landed, hub, still }: BarsWheelProps) {
  const discRef = useRef<HTMLDivElement>(null);
  const flapRef = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    rig.attach(discRef.current, flapRef.current);
  }, [rig]);

  return (
    <div className="wheel-box bars-box" data-still={still ? '' : undefined}>
      <div className="g3-floor wheel-floor" />
      <div className="wheel-bezel bars-bezel" />
      <div ref={discRef} className="wheel-disc">
        <Face pick={pick} landed={landed} />
        {landed !== null ? <Highlight key={landed} landed={landed} /> : null}
      </div>
      <Gloss />
      <div className="wheel-hub">{hub}</div>
      <Flapper innerRef={flapRef} />
    </div>
  );
}
