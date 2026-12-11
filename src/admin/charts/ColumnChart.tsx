// Column chart over time (one series, one axis). Thin columns with a 4px rounded data end,
// square at the baseline; negatives go below a zero line in the opposite hue. Every column has a
// full-height hit area (hover, tap or keyboard focus) that shows the tooltip; a table view is
// one tap away so no value depends on hovering.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export interface ColumnPoint {
  t: number;
  value: number;
}

interface Props {
  points: ColumnPoint[];
  /** Axis label under a column (shown for a few evenly spaced columns). */
  xLabel: (t: number) => string;
  /** Short tick text for the y axis. */
  yLabel: (v: number) => string;
  /** Tooltip body for column i. */
  tip: (i: number) => ReactNode;
  /** Values below zero are drawn downward in the negative hue. */
  signed?: boolean;
  height?: number;
  /** Dims the chart while new data loads (keeps the frame, no flash). */
  stale?: boolean;
  label: string;
}

const PAD = { top: 10, right: 6, bottom: 24, left: 46 };

/** 0, 1, 2, 5 × 10^k steps covering [lo, hi] with about `count` ticks. */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (lo === hi) {
    hi = lo === 0 ? 1 : Math.abs(lo) * 1.2 + (lo > 0 ? lo : 0);
    lo = Math.min(0, lo);
  }
  const span = hi - lo;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 0.5) ?? 10 * mag;
  const start = Math.floor(lo / step) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 0.5; v += step) out.push(Math.round(v / step) * step);
  if (out[out.length - 1] < hi) out.push(out[out.length - 1] + step);
  return out;
}

/** Column path: rounded (r) at the data end, square at the baseline. */
function columnPath(x: number, w: number, y0: number, y1: number, r: number): string {
  const up = y1 < y0;
  const h = Math.abs(y1 - y0);
  if (h < 0.5) return '';
  const rr = Math.min(r, w / 2, h);
  if (up) {
    return `M${x},${y0}V${y1 + rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 + rr}V${y0}Z`;
  }
  return `M${x},${y0}V${y1 - rr}Q${x},${y1} ${x + rr},${y1}H${x + w - rr}Q${x + w},${y1} ${x + w},${y1 - rr}V${y0}Z`;
}

export default function ColumnChart({ points, xLabel, yLabel, tip, signed = false, height = 210, stale, label }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(240, Math.round(el.clientWidth))));
    ro.observe(el);
    setWidth(Math.max(240, Math.round(el.clientWidth)));
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const values = points.map((p) => p.value);
    const lo = signed ? Math.min(0, ...values) : 0;
    const hi = Math.max(0, ...values);
    const ticks = niceTicks(lo, hi === lo ? lo + 1 : hi);
    const yMin = ticks[0];
    const yMax = ticks[ticks.length - 1];
    const plotW = width - PAD.left - PAD.right;
    const plotH = height - PAD.top - PAD.bottom;
    const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
    const band = plotW / Math.max(1, points.length);
    const barW = Math.max(2, Math.min(24, band * 0.62));
    // Room for one x label (11px text: Latin ~6.5px, CJK ~11px per character) plus a gap.
    const sample = points.length ? xLabel(points[0].t) : '';
    const labelW = [...sample].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 11 : 6.5), 0) + 16;
    const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotW / labelW))));
    return { ticks, y, band, barW, plotW, plotH, labelEvery, labelW };
  }, [points, signed, width, height, xLabel]);

  const { ticks, y, band, barW, labelEvery, labelW } = geo;
  const zero = y(0);
  const tipX = hover !== null ? PAD.left + band * hover + band / 2 : 0;

  return (
    <div className="adm-chart" ref={box} data-stale={stale ? '' : undefined} onPointerLeave={() => setHover(null)}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth={1} shapeRendering="crispEdges" />
            <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end">
              {yLabel(v)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = PAD.left + band * i + (band - barW) / 2;
          const neg = p.value < 0;
          const d = columnPath(x, barW, zero, y(p.value), 4);
          const dim = hover !== null && hover !== i;
          return d ? <path key={p.t} d={d} fill={neg ? 'var(--viz-neg)' : 'var(--viz-1)'} opacity={dim ? 0.45 : 1} /> : null;
        })}
        {points.map((p, i) =>
          i % labelEvery === 0
            ? (() => {
                // Keep the first and last labels inside the chart.
                const cx = PAD.left + band * i + band / 2;
                const half = (labelW - 16) / 2;
                const [x, anchor]: [number, 'start' | 'middle' | 'end'] =
                  cx + half > width ? [width, 'end'] : cx - half < 0 ? [0, 'start'] : [cx, 'middle'];
                return (
                  <text key={`x${p.t}`} x={x} y={height - 6} textAnchor={anchor}>
                    {xLabel(p.t)}
                  </text>
                );
              })()
            : null,
        )}
        {points.map((p, i) => (
          <rect
            key={`h${p.t}`}
            x={PAD.left + band * i}
            y={PAD.top}
            width={band}
            height={height - PAD.top - PAD.bottom}
            fill="transparent"
            tabIndex={0}
            aria-label={`${xLabel(p.t)}：${yLabel(p.value)}`}
            onPointerEnter={() => setHover(i)}
            onPointerDown={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            style={{ outline: 'none' }}
          />
        ))}
      </svg>
      {hover !== null && points[hover] ? (
        <div
          className="adm-tip"
          style={{
            left: Math.min(Math.max(tipX - 70, 0), width - 150),
            top: Math.max(0, Math.min(y(points[hover].value), zero) - 76),
          }}
        >
          {tip(hover)}
        </div>
      ) : null}
    </div>
  );
}
