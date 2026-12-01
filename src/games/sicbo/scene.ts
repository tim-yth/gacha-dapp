// Static geometry of the sic bo shaker drawn in SVG so it lines up exactly with
// the CSS 3D floor the dice live on. Everything is in die units; proj() mirrors
// the CSS camera: floor rotated by TILT about its centre, seen through PERSP.
import { DOME_H, RIM_H, TRAY_R } from './physics';

export const TILT_DEG = 40;
const TILT = (TILT_DEG * Math.PI) / 180;
export const COS = Math.cos(TILT);
export const SIN = Math.sin(TILT);
/** Perspective distance in die units (CSS: perspective = PERSP × --u). */
export const PERSP = 15;

export const RIM_W = 0.44;
export const BASE_H = 0.36;
const OUTER = TRAY_R + RIM_W;
export const DOME_RV = TRAY_R + 0.14;
const DOME_HV = DOME_H + 0.22;

type P2 = [number, number];

export function proj(x: number, y: number, z: number): P2 {
  const Y = y * COS - z * SIN;
  const Z = y * SIN + z * COS;
  const s = PERSP / (PERSP - Z);
  return [x * s, Y * s];
}

function ring(r: number, z: number, from: number, to: number, n = 96): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    out.push(proj(r * Math.cos(a), r * Math.sin(a), z));
  }
  return out;
}

const f = (v: number) => (Math.round(v * 1000) / 1000).toString();
function poly(pts: P2[], close = true): string {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join('') + (close ? 'Z' : '');
}

function hull(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: P2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

const PI = Math.PI;
// near half: y > 0 (toward the viewer) → angles 0…π; far half: π…2π
const domePts: P2[] = [];
for (let i = 0; i <= 24; i++) {
  const al = (i / 24) * (PI / 2);
  for (let j = 0; j < 120; j++) {
    const ph = (j / 120) * PI * 2;
    domePts.push(proj(DOME_RV * Math.cos(al) * Math.cos(ph), DOME_RV * Math.cos(al) * Math.sin(ph), RIM_H + DOME_HV * Math.sin(al)));
  }
}
const domeHull = hull(domePts);

const xs: number[] = [];
const ys: number[] = [];
for (const p of [...domeHull, ...ring(OUTER + 0.2, -BASE_H, 0, 2 * PI), ...ring(OUTER, RIM_H, 0, 2 * PI)]) {
  xs.push(p[0]);
  ys.push(p[1]);
}
const pad = { l: 0.3, r: 0.3, t: 0.22, b: 0.34 };
const minX = Math.min(...xs) - pad.l;
const maxX = Math.max(...xs) + pad.r;
const minY = Math.min(...ys) - pad.t;
const maxY = Math.max(...ys) + pad.b;

/** Box size in die units and where the tray centre sits in it. */
export const BOX = {
  w: maxX - minX,
  h: maxY - minY,
  cx: -minX,
  cy: -minY,
  viewBox: `${f(minX)} ${f(minY)} ${f(maxX - minX)} ${f(maxY - minY)}`,
};

const xsD = domeHull.map((p) => p[0]);
const ysD = domeHull.map((p) => p[1]);
export const DOME_BOX = { x: Math.min(...xsD), y: Math.min(...ysD), w: Math.max(...xsD) - Math.min(...xsD), h: Math.max(...ysD) - Math.min(...ysD) };

function band(rOuter: number, zTop: number, zBottom: number, from: number, to: number) {
  return poly([...ring(rOuter, zTop, from, to), ...ring(rOuter, zBottom, to, from)]);
}
function annulus(r1: number, r2: number, z: number, from: number, to: number) {
  return poly([...ring(r2, z, from, to), ...ring(r1, z, to, from)]);
}

export const PATHS = {
  tableShadow: poly(ring(OUTER + 0.18, -BASE_H, 0, 2 * PI)),
  contact: poly(ring(OUTER + 0.02, -BASE_H, 0, 2 * PI)),
  felt: poly(ring(TRAY_R, 0, 0, 2 * PI)),
  innerWallFar: band(TRAY_R, RIM_H, 0, PI, 2 * PI),
  rimFar: annulus(TRAY_R, OUTER, RIM_H, PI, 2 * PI),
  // overlaps the far half a little so the two halves meet without a hairline
  rimNear: annulus(TRAY_R, OUTER, RIM_H, -0.035, PI + 0.035),
  outerWallNear: band(OUTER, RIM_H, -BASE_H, 0, PI),
  rimLipNear: poly(ring(OUTER, RIM_H, 0, PI), false),
  rimInnerFar: poly(ring(TRAY_R, RIM_H, PI, 2 * PI), false),
  dome: poly(domeHull),
  domeRingNear: poly(ring(DOME_RV, RIM_H + 0.02, 0.06, PI - 0.06), false),
  domeRingFar: poly(ring(DOME_RV, RIM_H + 0.02, PI, 2 * PI), false),
};
