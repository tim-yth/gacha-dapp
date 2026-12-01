// Vector art for 尋寶挖礦: a faceted gem and a round bomb (48×48 viewBox, CSS-coloured).
import { useId } from 'react';

/** Points of a spiky burst centred on (cx, cy). */
function burst(cx: number, cy: number, spikes: number, outer: number, inner: number, turn = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / spikes + turn;
    pts.push(`${(cx + r * Math.sin(a)).toFixed(2)},${(cy - r * Math.cos(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

const FLARE_OUTER = burst(24, 25, 11, 23, 13.5, 0.12);
const FLARE_INNER = burst(24, 25, 11, 17, 11, 0.4);

/** Brilliant-cut gem seen from the side: five crown facets over three pavilion facets. */
export function Gem({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <g className="mines-gem-facets">
        <polygon className="g1" points="13,11 5,20 16,20" />
        <polygon className="g2" points="13,11 24,11 16,20" />
        <polygon className="g3" points="24,11 32,20 16,20" />
        <polygon className="g4" points="24,11 35,11 32,20" />
        <polygon className="g5" points="35,11 43,20 32,20" />
        <polygon className="g6" points="5,20 16,20 24,41" />
        <polygon className="g7" points="16,20 32,20 24,41" />
        <polygon className="g8" points="32,20 43,20 24,41" />
      </g>
      <path className="mines-gem-edge" d="M13 11h22l8 9-19 21L5 20z" />
      <path className="mines-gem-glint" d="M14.5 13.2 9.4 19h3.1z" />
      <path className="mines-gem-star" d="M17.5 12.2c.25 1.2.55 1.5 1.75 1.75-1.2.25-1.5.55-1.75 1.75-.25-1.2-.55-1.5-1.75-1.75 1.2-.25 1.5-.55 1.75-1.75z" />
    </svg>
  );
}

/** Round bomb with a lit fuse; `hit` adds the explosion flare behind it. */
export function Bomb({ className, hit }: { className?: string; hit?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}b`} cx="0.36" cy="0.32" r="0.75">
          <stop className="mines-bomb-s0" offset="0" />
          <stop className="mines-bomb-s1" offset="0.55" />
          <stop className="mines-bomb-s2" offset="1" />
        </radialGradient>
      </defs>
      {hit ? (
        <g className="mines-bomb-flare">
          <polygon className="mines-flare-a" points={FLARE_OUTER} />
          <polygon className="mines-flare-b" points={FLARE_INNER} />
        </g>
      ) : null}
      <path className="mines-bomb-fuse" d="M31.2 13.6c1.6-3.6 4.6-5.2 8.2-4.2" />
      <rect className="mines-bomb-cap" x="26.6" y="11.4" width="8.4" height="6.6" rx="1.8" transform="rotate(42 30.8 14.7)" />
      <circle cx="22.5" cy="27.5" r="13" fill={`url(#${id}b)`} />
      <ellipse className="mines-bomb-shine" cx="17.6" cy="21.6" rx="4.4" ry="2.5" transform="rotate(-38 17.6 21.6)" />
      <g className="mines-bomb-spark">
        <path className="mines-spark-a" d="M40.4 4.6l1.1 3.3 3.3 1.1-3.3 1.1-1.1 3.3-1.1-3.3-3.3-1.1 3.3-1.1z" />
        <circle className="mines-spark-b" cx="40.4" cy="9" r="1.6" />
      </g>
    </svg>
  );
}
