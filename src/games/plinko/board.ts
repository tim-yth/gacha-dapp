// Peg board geometry for 彈珠掉落. Row r has r + 3 pegs; the last row's rows + 2 pegs form
// rows + 1 gaps, which are the slots. Everything is in CSS px of the measured board box, so the
// pegs stay crisp at any size and the ball path can be recomputed every frame.

export interface BoardGeo {
  n: number;
  w: number;
  h: number;
  /** Horizontal peg spacing. */
  s: number;
  /** Vertical row spacing. */
  rowH: number;
  /** Centre line. */
  cx: number;
  /** Ball centre while it waits above the board. */
  spawnY: number;
  /** y of the first peg row. */
  row0: number;
  pegR: number;
  ballR: number;
  slotTop: number;
  slotH: number;
  slotW: number;
  slotR: number;
  /** Plate (soft triangle behind the pegs). */
  plateTop: number;
}

const ballROf = (s: number) => Math.max(4.6, s * 0.25);
const pegROf = (s: number) => Math.max(1.8, s * 0.105);
const slotHOf = (s: number) => Math.max(21, Math.min(34, s * 0.98));

export function layoutBoard(w: number, h: number, n: number): BoardGeo {
  const margin = Math.max(4, Math.min(14, w * 0.02));
  let s = Math.min((w - margin * 2) / (n + 1), 54);
  // Space under the last row before the slots, relative to the row height.
  const gapOf = (s: number, rowH: number) => Math.max(rowH * 0.62, pegROf(s) + ballROf(s) * 1.25 + 2);
  const need = (s: number, k: number) => {
    const rowH = k * s;
    return ballROf(s) * 2 + 2 + s * 0.95 + (n - 1) * rowH + gapOf(s, rowH) + slotHOf(s) + 4;
  };
  let k = 0.9;
  if (need(s, k) > h) {
    // Flatten the rows first, then shrink the spacing.
    const fixed = ballROf(s) * 2 + 2 + s * 0.95 + slotHOf(s) + 4;
    k = Math.max(0.72, (h - fixed) / ((n - 1 + 0.62) * s));
    while (need(s, k) > h && s > 6) s -= 0.25;
  }
  const rowH = k * s;
  const total = need(s, k);
  const ballR = ballROf(s);
  const pegR = pegROf(s);
  // Centre the board in its box, leaning slightly towards the bottom.
  const top = Math.max(0, (h - total) * 0.55);
  const spawnY = top + ballR + 1;
  const row0 = spawnY + s * 0.95;
  const lastRow = row0 + (n - 1) * rowH;
  const slotTop = lastRow + gapOf(s, rowH);
  const gap = Math.max(1.5, s * 0.09);
  return {
    n,
    w,
    h,
    s,
    rowH,
    cx: w / 2,
    spawnY,
    row0,
    pegR,
    ballR,
    slotTop,
    slotH: slotHOf(s),
    slotW: s - gap,
    slotR: Math.min(7, Math.max(4, s * 0.22)),
    plateTop: row0 - s * 0.55,
  };
}

export const rowY = (g: BoardGeo, r: number) => g.row0 + r * g.rowH;
export const pegX = (g: BoardGeo, r: number, j: number) => g.cx + (j - (r + 2) / 2) * g.s;
export const slotX = (g: BoardGeo, k: number) => g.cx + (k - g.n / 2) * g.s;

/** Compact slot label: 20 · 16.4 · 9.62 · 1.4 · 0.26 (at most four characters). */
export function slotLabel(v: number): string {
  if (v >= 10) return String(Math.round(v * 10) / 10);
  const t = v.toFixed(2);
  return t.endsWith('0') ? t.slice(0, -1) : t;
}

/** Slot colour: hot at the edges (red → orange), cooler towards the centre (yellow). */
export function slotColor(k: number, n: number): string {
  const d = Math.abs(k - n / 2) / (n / 2);
  if (d >= 0.5) {
    const t = Math.round(((d - 0.5) / 0.5) * 100);
    return `color-mix(in oklch, var(--sys-red) ${t}%, var(--sys-orange))`;
  }
  const t = Math.round((d / 0.5) * 100);
  return `color-mix(in oklch, var(--sys-orange) ${t}%, var(--sys-yellow))`;
}

/** Ball contact points: c[r] sits on the peg it hits in row r; c[n] is inside the landing slot. */
export function contactPoints(g: BoardGeo, path: boolean[], slot: number): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  let rights = 0;
  const lift = (g.pegR + g.ballR) * 0.95;
  for (let r = 0; r < g.n; r++) {
    const dir = path[r] ? 1 : -1;
    pts.push({ x: g.cx + (rights - r / 2) * g.s + dir * g.s * 0.09, y: rowY(g, r) - lift });
    if (path[r]) rights++;
  }
  pts.push({ x: slotX(g, slot), y: g.slotTop + g.ballR * 0.2 });
  return pts;
}

/** Index of the peg hit in row r (0-based within the row). */
export function hitPegIndex(path: boolean[], r: number): number {
  let rights = 0;
  for (let i = 0; i < r; i++) if (path[i]) rights++;
  return rights + 1;
}

/** Segment durations (ms): spawn → row 0, row r−1 → row r …, last row → slot. Faster as it falls. */
export function segmentDurations(n: number, s: number): number[] {
  const sc = Math.min(1.45, Math.max(0.9, Math.sqrt(s / 21)));
  const out = [150 * sc];
  for (let i = 1; i < n; i++) out.push((100 - (34 * (i - 1)) / Math.max(1, n - 2)) * sc);
  out.push(112 * sc);
  return out;
}

/** Small, stable per-row variation so the bounces don't look mechanical. */
export function jitter(i: number): number {
  const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return x - Math.floor(x);
}
