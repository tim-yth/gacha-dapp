// One game's return rate against what it advertises, on a shared 80%–120% scale:
// gray tick = advertised, dot = actual, bar = normal-luck range (±3 standard errors).
// Values past the edge are pinned to it with an arrow. Text never relies on the colors:
// the table next to it states the numbers and a labelled chip marks games that are off.
import type { AdminRtpFlag } from '../../../shared/admin-types';

export const RTP_SCALE = { lo: 0.8, hi: 1.2 } as const;

interface Props {
  rtp: number | null;
  label: number;
  se: number | null;
  flag: AdminRtpFlag;
  width?: number;
}

export default function RtpStrip({ rtp, label, se, flag, width = 168 }: Props) {
  const h = 22;
  const pad = 6;
  const x = (v: number) => pad + ((Math.min(RTP_SCALE.hi, Math.max(RTP_SCALE.lo, v)) - RTP_SCALE.lo) / (RTP_SCALE.hi - RTP_SCALE.lo)) * (width - 2 * pad);
  const off = flag === 'high' || flag === 'low';
  const dot = off ? 'var(--status-critical)' : flag === 'few' ? 'var(--viz-muted)' : 'var(--viz-1)';
  const clipped = rtp !== null && (rtp > RTP_SCALE.hi || rtp < RTP_SCALE.lo);
  return (
    <svg className="adm-rtp" width={width} height={h} viewBox={`0 0 ${width} ${h}`} aria-hidden="true">
      <line x1={pad} x2={width - pad} y1={h / 2} y2={h / 2} stroke="var(--viz-grid)" strokeWidth={1} />
      <line x1={x(1)} x2={x(1)} y1={4} y2={h - 4} stroke="var(--viz-grid)" strokeWidth={1} />
      {rtp !== null && se !== null && se > 0 ? (
        <rect
          x={x(rtp - 3 * se)}
          y={h / 2 - 3}
          width={Math.max(2, x(rtp + 3 * se) - x(rtp - 3 * se))}
          height={6}
          rx={3}
          fill={dot}
          opacity={0.22}
        />
      ) : null}
      <line x1={x(label)} x2={x(label)} y1={3} y2={h - 3} stroke="var(--label-2)" strokeWidth={2} strokeLinecap="round" />
      {rtp !== null ? (
        clipped ? (
          <path
            d={rtp > RTP_SCALE.hi ? `M${width - 2},${h / 2} l-8,-5 v10 z` : `M2,${h / 2} l8,-5 v10 z`}
            fill={dot}
            stroke="var(--adm-card)"
            strokeWidth={2}
            paintOrder="stroke"
          />
        ) : (
          <circle cx={x(rtp)} cy={h / 2} r={5} fill={dot} stroke="var(--adm-card)" strokeWidth={2} />
        )
      ) : null}
    </svg>
  );
}

/** Axis caption for a column of strips. */
export function RtpAxis({ width = 168 }: { width?: number }) {
  const pad = 6;
  const x = (v: number) => pad + ((v - RTP_SCALE.lo) / (RTP_SCALE.hi - RTP_SCALE.lo)) * (width - 2 * pad);
  return (
    <svg width={width} height={14} viewBox={`0 0 ${width} 14`} aria-hidden="true" style={{ display: 'block' }}>
      {[0.8, 1, 1.2].map((v) => (
        <text key={v} x={x(v)} y={11} textAnchor={v === 0.8 ? 'start' : v === 1.2 ? 'end' : 'middle'} fontSize={10} fill="var(--viz-muted)">
          {Math.round(v * 100)}%
        </text>
      ))}
    </svg>
  );
}
