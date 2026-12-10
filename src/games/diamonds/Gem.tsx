// Faceted vector gems for 鑽石連線. Each kind has its own cut (so the kinds read
// apart without colour) and its own system colour. Facets are shaded from one
// light at the top left; the table (top facet) is the brightest.
import { memo } from 'react';

type P = [number, number];

interface Cut {
  outer: P[];
  /** Table size relative to the outline. */
  table: number;
}

function ring(n: number, rx: number, ry: number, rot = -90): P[] {
  return Array.from({ length: n }, (_, i) => {
    const a = ((rot + (360 / n) * i) * Math.PI) / 180;
    return [50 + rx * Math.cos(a), 50 + ry * Math.sin(a)];
  });
}

function cutCorners(w: number, h: number, c: number): P[] {
  const l = 50 - w / 2;
  const r = 50 + w / 2;
  const t = 50 - h / 2;
  const b = 50 + h / 2;
  return [
    [l + c, t],
    [r - c, t],
    [r, t + c],
    [r, b - c],
    [r - c, b],
    [l + c, b],
    [l, b - c],
    [l, t + c],
  ];
}

/** 0 紅寶石 cushion · 1 藍寶石 oval · 2 綠寶石 emerald cut · 3 黃寶石 trillion · 4 紫水晶 hexagon · 5 白鑽 round brilliant */
const CUTS: Cut[] = [
  { outer: cutCorners(80, 80, 17), table: 0.56 },
  { outer: ring(12, 37, 45), table: 0.55 },
  { outer: cutCorners(66, 86, 14), table: 0.5 },
  { outer: ring(3, 47, 47, -90).map(([x, y]) => [x, y + 8] as P), table: 0.5 },
  { outer: ring(6, 45, 45, -90), table: 0.56 },
  { outer: ring(16, 45, 45, -90), table: 0.52 },
];

export const GEM_TONES = ['ruby', 'sapphire', 'emerald', 'topaz', 'amethyst', 'diamond'] as const;

const LIGHT = (-135 * Math.PI) / 180; // from the top left
const f = (n: number) => n.toFixed(2);
const pts = (p: P[]) => p.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');

function centroid(p: P[]): P {
  const x = p.reduce((s, q) => s + q[0], 0) / p.length;
  const y = p.reduce((s, q) => s + q[1], 0) / p.length;
  return [x, y];
}

const SHAPES = CUTS.map((cut) => {
  const [cx, cy] = centroid(cut.outer);
  const inner = cut.outer.map(([x, y]) => [cx + (x - cx) * cut.table, cy + (y - cy) * cut.table] as P);
  const facets = cut.outer.map((p, i) => {
    const q = cut.outer[(i + 1) % cut.outer.length];
    const mx = (p[0] + q[0]) / 2 - cx;
    const my = (p[1] + q[1]) / 2 - cy;
    const lit = Math.cos(Math.atan2(my, mx) - LIGHT); // 1 = facing the light
    // white mix for lit facets, black mix for the shadow side
    const fill = lit >= 0 ? `color-mix(in srgb, var(--gem) ${Math.round(100 - lit * 52)}%, #fff)` : `color-mix(in srgb, var(--gem) ${Math.round(100 + lit * 42)}%, #000)`;
    return { d: pts([p, q, inner[(i + 1) % inner.length], inner[i]]), fill };
  });
  return { outline: pts(cut.outer), table: pts(inner), facets, cx, cy };
});

export const Gem = memo(function Gem({ kind, className }: { kind: number; className?: string }) {
  const s = SHAPES[kind];
  return (
    <svg className={className} viewBox="0 0 100 100" data-gem={GEM_TONES[kind]} aria-hidden="true">
      <polygon points={s.outline} className="dia-gem-base" />
      {s.facets.map((q, i) => (
        <polygon key={i} points={q.d} style={{ fill: q.fill }} className="dia-gem-facet" />
      ))}
      <polygon points={s.table} className="dia-gem-table" />
      <ellipse cx={f(s.cx - 11)} cy={f(s.cy - 12)} rx="9" ry="5" transform={`rotate(-35 ${f(s.cx - 11)} ${f(s.cy - 12)})`} className="dia-gem-glint" />
      <polygon points={s.outline} className="dia-gem-edge" />
    </svg>
  );
});
