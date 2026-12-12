'use strict';
// App icon / favicon / maskable / mark-only SVGs for the final logo.
const { P, poly } = require('./lib');
const F = require('./final');
const { C, S } = F;

// Full-bleed square app icon (iOS / PWA masks the corners itself).
// o.size: mark height in px on the 1024 canvas; o.slant: lean like the type.
function icon(o = {}) {
  const mo = { slant: o.slant ?? true, gap: o.gap ?? 7, r: o.r ?? 0.35 };
  const h = o.size ?? 450;
  const body = [
    `  <defs>${F.bgDefs}${F.gradDefs()}</defs>`,
    '  <rect width="1024" height="1024" fill="url(#bgl)"/>',
    S.path(F.markD(512 + (o.dx ?? 0), 512 + (o.dy ?? 0), h, mo), 'url(#bar)'),
  ];
  return S.doc(1024, 1024, body.join('\n'), 'Voxa Bet');
}

// Favicon on a 32-unit grid so bar edges land on whole pixels at 16 and 32 px.
// Rounded tile; bars are drawn directly in grid units (bar 3.4, gap 2.2: wider gaps than the big mark so they survive at 16 px).
function favicon(o = {}) {
  const bw = o.bw ?? 3.4, gap = o.gap ?? 2.2, top = o.top ?? 6.5, H = o.h ?? 19, slant = (o.slant ?? true) ? F.SLANT : 0;
  const spans = F.BARS.map(([t, b]) => [t / 100, b / 100]);
  const w = 5 * bw + 4 * gap + slant * H;
  const x0 = (32 - w) / 2 + (o.dx ?? 0);
  const p = new P(), base = top + H;
  spans.forEach(([t, b], i) => {
    const y = top + Math.round(t * H * 2) / 2, y1 = top + Math.round(b * H * 2) / 2, x = x0 + i * (bw + gap);
    const at = (px, py) => [px + slant * (base - py), py];
    poly(p, [at(x, y), at(x + bw, y), at(x + bw, y1), at(x, y1)], (o.r ?? 0.35) * bw);
  });
  const body = [
    `  <defs>${F.gradDefs('bar', C.cyanHi, C.cyan)}</defs>`,
    `  <rect width="32" height="32" rx="${o.rx ?? 7}" fill="${C.night}"/>`,
    S.path(p.d(), 'url(#bar)'),
  ];
  return S.doc(32, 32, body.join('\n'), 'Voxa Bet');
}

// Mark only, transparent background, single colour (for in-app use / currentColor).
function mark(fill = C.cyan, o = {}) {
  const mo = { slant: o.slant ?? true, gap: o.gap ?? 7, r: o.r ?? 0.35 };
  const h = 100, w = F.markW(h, mo);
  const W = Math.ceil(w), H = h;
  return S.doc(W, H, S.path(F.markD(W / 2, H / 2, h, mo), fill), 'Voxa Bet');
}
module.exports = { icon, favicon, mark };
