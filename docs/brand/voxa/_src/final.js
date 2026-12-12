'use strict';
// Final Voxa Bet logo: B "Pulse" mark (five audio bars forming a V) + A "Blade" type (heavy italic VOXA + small BET).
// Shared geometry; build with final-build.js / final-overview.js / final-site.js (see ../final/README.md)
const { P, poly } = require('./lib');
const S = require('./svg');
const blade = require('./blade');

const C = {
  cyan: '#20D6FF',   // Signal Cyan: mark + BET on dark
  cyanHi: '#8CF0FF', // top of the bar gradient
  cyanLo: '#0091C2', // mark + BET on light
  night: '#06131C',  // Abyss: dark surface
  ink: '#0A1D29',    // VOXA on light
  paper: '#F1F6F9',  // light surface
  white: '#FFFFFF',
};
const SLANT = Math.tan((12 * Math.PI) / 180); // same 12° as the VOXA letters

// Unit grid: 5 bars, width BW, spans [top, bottom] on a 100-unit height; the spans trace a V.
const BARS = [[0, 52], [14, 74], [44, 100], [14, 74], [0, 52]];
const BW = 22;
// Bars are built as (optionally slanted) parallelograms in output space, then their corners are rounded
// there, so every corner gets the same radius (rounding before the shear would make them lopsided).
function barPolys(h, { gap = 7, slant = false, bw = BW } = {}) {
  const s = h / 100, k = slant ? SLANT : 0;
  const T = (x, y) => [s * (x + k * (50 - y)), s * y]; // shear about mid-height
  return BARS.map(([t, b], i) => {
    const x = i * (bw + gap);
    return [T(x, t), T(x + bw, t), T(x + bw, b), T(x, b)];
  });
}
function markBox(h, o = {}) {
  const pts = barPolys(h, o).flat();
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x0, y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}
// Mark path data centred on (cx, cy), `h` px tall, optionally slanted like the type.
function markD(cx, cy, h, o = {}) {
  const b = markBox(h, o), dx = cx - b.x0 - b.w / 2, dy = cy - b.y0 - b.h / 2;
  const p = new P(), r = (o.r ?? 0.35) * (o.bw ?? BW) * (h / 100);
  barPolys(h, o).forEach((q) => poly(p, q.map(([x, y]) => [x + dx, y + dy]), r));
  return p.d();
}
const markW = (h, o = {}) => markBox(h, o).w;

const gradDefs = (id = 'bar', a = C.cyanHi, b = C.cyan) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const bgDefs = '<radialGradient id="bgl" cx="0.5" cy="0.38" r="0.75"><stop offset="0" stop-color="#0D2E3F"/><stop offset="1" stop-color="#050F16"/></radialGradient>';

module.exports = { C, SLANT, BARS, BW, barPolys, markBox, markD, markW, gradDefs, bgDefs, blade, S };
