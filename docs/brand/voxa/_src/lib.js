// Voxa Bet logo toolkit: tiny path builder so every letter is pure geometry.
// Convention: cap height H = 100, baseline y = 100, cap top y = 0 (SVG y-down).
// Solids are drawn clockwise, counters counter-clockwise, rendered with nonzero fill.
'use strict';
const f = (n) => {
  const v = Math.round(n * 100) / 100;
  return Object.is(v, -0) ? '0' : String(v);
};
const ID = (x, y) => [x, y];
const K_CIRCLE = 0.5523;

class P {
  constructor() { this.c = []; }
  M(x, y) { this.c.push(['M', x, y]); return this; }
  L(x, y) { this.c.push(['L', x, y]); return this; }
  C(a, b, c, d, x, y) { this.c.push(['C', a, b, c, d, x, y]); return this; }
  Z() { this.c.push(['Z']); return this; }
  add(other) { this.c.push(...other.c); return this; }
  d(T = ID) {
    return this.c.map(([k, ...a]) => {
      const o = [];
      for (let i = 0; i < a.length; i += 2) { const [x, y] = T(a[i], a[i + 1]); o.push(f(x), f(y)); }
      return k + o.join(' ');
    }).join('');
  }
  bbox(T = ID) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [, ...a] of this.c) for (let i = 0; i < a.length; i += 2) {
      const [x, y] = T(a[i], a[i + 1]);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }
}

// Polygon with optional rounded corners (r: number or per-corner array).
// k = 0.5523 gives circular corners; ~0.64 gives softer squircle-like corners.
function poly(p, pts, r = 0, k = K_CIRCLE) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const ri = Array.isArray(r) ? r[i] : r;
    if (!ri) { i ? p.L(p1[0], p1[1]) : p.M(p1[0], p1[1]); continue; }
    const v1 = [p0[0] - p1[0], p0[1] - p1[1]], v2 = [p2[0] - p1[0], p2[1] - p1[1]];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2);
    const th = Math.acos(Math.max(-1, Math.min(1, cos)));
    const t = Math.min(ri / Math.tan(th / 2), l1 / 2, l2 / 2);
    const a = [p1[0] + (v1[0] / l1) * t, p1[1] + (v1[1] / l1) * t];
    const b = [p1[0] + (v2[0] / l2) * t, p1[1] + (v2[1] / l2) * t];
    // control-point pull scales with corner angle so obtuse corners stay smooth
    const phi = Math.PI - th; // turning angle
    const kc = Math.min(0.95, (k / K_CIRCLE) * (4 / 3) * Math.tan(phi / 4) / Math.tan(phi / 2));
    i ? p.L(a[0], a[1]) : p.M(a[0], a[1]);
    p.C(a[0] + (p1[0] - a[0]) * kc, a[1] + (p1[1] - a[1]) * kc,
        b[0] + (p1[0] - b[0]) * kc, b[1] + (p1[1] - b[1]) * kc, b[0], b[1]);
  }
  return p.Z();
}
const rev = (pts) => pts.slice().reverse();
const rectPts = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
// r may be a number or [tl, tr, br, bl]
function rect(p, x, y, w, h, r = 0, cw = true, k = K_CIRCLE) {
  const pts = rectPts(x, y, w, h);
  if (cw) return poly(p, pts, r, k);
  return poly(p, rev(pts), Array.isArray(r) ? rev(r) : r, k);
}
// Ellipse/circle from four cubic arcs; cw=false for counters.
function ellipse(p, cx, cy, rx, ry = rx, cw = true) {
  const kx = rx * K_CIRCLE, ky = ry * K_CIRCLE;
  p.M(cx, cy - ry);
  if (cw) {
    p.C(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy);
    p.C(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry);
    p.C(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy);
    p.C(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry);
  } else {
    p.C(cx - kx, cy - ry, cx - rx, cy - ky, cx - rx, cy);
    p.C(cx - rx, cy + ky, cx - kx, cy + ry, cx, cy + ry);
    p.C(cx + kx, cy + ry, cx + rx, cy + ky, cx + rx, cy);
    p.C(cx + rx, cy - ky, cx + kx, cy - ry, cx, cy - ry);
  }
  return p.Z();
}
// Affine helpers
const affine = (s, tx, ty, skew = 0, base = 100) => (x, y) => [s * (x + skew * (base - y)) + tx, s * y + ty];
const rotateAbout = (deg, cx, cy) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
};
const compose = (...fs) => (x, y) => fs.reduceRight((pt, fn) => fn(pt[0], pt[1]), [x, y]);

// Return transform that maps path p (under base transform T) so its bbox centre lands on (cx, cy).
function centreOn(p, T, cx, cy) {
  const b = p.bbox(T), dx = cx - (b.x0 + b.x1) / 2, dy = cy - (b.y0 + b.y1) / 2;
  return (x, y) => { const [a, c] = T(x, y); return [a + dx, c + dy]; };
}
// Cubic arc from angle a0 to a1 (degrees, screen coords: 0 = +x, 90 = down). Appends to p (no M).
function arcTo(p, cx, cy, r, a0, a1) {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 90));
  const d = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const t1 = ((a0 + d * i) * Math.PI) / 180, t2 = ((a0 + d * (i + 1)) * Math.PI) / 180;
    const k = (4 / 3) * Math.tan((t2 - t1) / 4);
    const x1 = cx + r * Math.cos(t1), y1 = cy + r * Math.sin(t1);
    const x2 = cx + r * Math.cos(t2), y2 = cy + r * Math.sin(t2);
    p.C(x1 - k * r * Math.sin(t1), y1 + k * r * Math.cos(t1), x2 + k * r * Math.sin(t2), y2 - k * r * Math.cos(t2), x2, y2);
  }
  return p;
}
const pol = (cx, cy, r, a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
// Thick arc band (flat ends) from a0 to a1 clockwise (a1 > a0).
function arcBand(p, cx, cy, rOut, rIn, a0, a1) {
  p.M(...pol(cx, cy, rOut, a0));
  arcTo(p, cx, cy, rOut, a0, a1);
  p.L(...pol(cx, cy, rIn, a1));
  arcTo(p, cx, cy, rIn, a1, a0);
  return p.Z();
}
// Ring = outer circle (cw) + inner counter (ccw)
function ring(p, cx, cy, rOut, rIn) {
  p.M(...pol(cx, cy, rOut, -90)); arcTo(p, cx, cy, rOut, -90, 270); p.Z();
  p.M(...pol(cx, cy, rIn, -90)); arcTo(p, cx, cy, rIn, -90, -450); p.Z();
  return p;
}
module.exports = { arcTo, arcBand, ring, pol, centreOn, P, poly, rect, rectPts, rev, ellipse, affine, rotateAbout, compose, f, ID, K_CIRCLE };
