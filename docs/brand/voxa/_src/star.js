'use strict';
// Direction D, "Star": heritage of StarBox. A geometric V catching a four-point star; A drawn as an open peak with the star inside.
const { P, poly, rect, ring, centreOn } = require('./lib');
const S = require('./svg');

const C = {
  accent: '#FFC53D',   // Legend Gold
  accentLo: '#D39200', // gold for light backgrounds
  night: '#0A1030',    // Vault Navy
  ink: '#0C1433',
  paper: '#F5F6FB',
  white: '#FFFFFF',
};
// Four-point sparkle, concave sides. rx/ry = arm lengths.
function star(p, cx, cy, ry, rx = ry * 0.84, c = 0.16) {
  const k = c * ry;
  p.M(cx, cy - ry);
  p.C(cx + k * 0.6, cy - k, cx + k, cy - k * 0.6, cx + rx, cy);
  p.C(cx + k, cy + k * 0.6, cx + k * 0.6, cy + k, cx, cy + ry);
  p.C(cx - k * 0.6, cy + k, cx - k, cy + k * 0.6, cx - rx, cy);
  p.C(cx - k, cy - k * 0.6, cx - k * 0.6, cy - k, cx, cy - ry);
  return p.Z();
}
// Geometric capitals, cap 100, stroke 24 (medium-bold, premium rather than shouty).
const G = {
  V() { const p = new P(); poly(p, [[0, 0], [26, 0], [52, 70], [78, 0], [104, 0], [65, 100], [39, 100]]); return { p, w: 104 }; },
  O() { const p = new P(); ring(p, 52, 50, 52, 28); return { p, w: 104 }; },
  X() {
    const p = new P();
    poly(p, [[0, 0], [28, 0], [100, 100], [72, 100]]);
    poly(p, [[72, 0], [100, 0], [28, 100], [0, 100]]);
    return { p, w: 100 };
  },
  // open peak; the star is drawn separately in the accent colour
  A() {
    const p = new P();
    poly(p, [[39, 0], [65, 0], [104, 100], [78, 100], [52, 30], [26, 100], [0, 100]]);
    return { p, w: 104, star: [52, 79, 21, 14.7] };
  },
};
const KERN = { VO: -8, OX: -2, XA: -6 };

function word(str, { s = 1, x = 0, y = 0, track = 16 } = {}) {
  let ox = 0; const ds = []; let stars = '';
  [...str].forEach((ch, i) => {
    const g = G[ch]();
    if (i) ox += track + (KERN[str[i - 1] + ch] || 0);
    const o = ox, T = (a, b) => [x + s * (a + o), y + s * b];
    ds.push(g.p.d(T));
    if (g.star) { const sp = new P(); star(sp, ...g.star); stars += sp.d(T); }
    ox += g.w;
  });
  return { d: ds.join(''), star: stars, w: ox * s };
}

// Icon mark: heavy V (stroke 30) with a large sparkle resting in its opening.
function markPaths(cx, cy, size) {
  const v = new P();
  poly(v, [[0, 0], [31, 0], [55, 62], [79, 0], [110, 0], [69, 100], [41, 100]], [6, 6, 2, 6, 6, 4, 4]);
  const st = new P(); star(st, 55, 17, 34, 27);
  const all = new P(); all.add(v); all.add(st);
  const s = size / 100;
  const T = centreOn(all, (x, y) => [x * s, y * s], cx, cy);
  return { v: v.d(T), star: st.d(T) };
}

function icon() {
  const m = markPaths(512, 512, 540);
  const body = [
    '  <defs>' +
      '<radialGradient id="bgd" cx="0.5" cy="0.3" r="0.8"><stop offset="0" stop-color="#1B2660"/><stop offset="1" stop-color="#080D28"/></radialGradient>' +
      '<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE08A"/><stop offset="1" stop-color="#FFB915"/></linearGradient>' +
    '</defs>',
    '  <rect width="1024" height="1024" fill="url(#bgd)"/>',
    S.path(m.v, C.white),
    S.path(m.star, 'url(#gold)'),
  ];
  return S.doc(1024, 1024, body.join('\n'), 'Voxa Bet app icon');
}

function wordmark(theme) {
  const dark = theme === 'dark';
  const H = 240, cap = 84, pad = 64, markH = 128, gap = 40;
  const mw = 110 * markH / 100 * (100 / 110) * 1.1; // mark unit width 110 at its height scale
  const tx = pad + mw + gap;
  const m = markPaths(pad + mw / 2, H / 2, markH * 100 / 112);
  const v = word('VOXA', { s: cap / 100, x: tx, y: (H - cap) / 2 });
  const W = Math.ceil(tx + v.w + pad);
  const body = [
    S.bg(W, H, dark ? C.night : C.paper),
    S.path(m.v, dark ? C.white : C.ink),
    S.path(m.star, dark ? C.accent : C.accentLo),
    S.path(v.d, dark ? C.white : C.ink),
    S.path(v.star, dark ? C.accent : C.accentLo),
  ];
  return S.doc(W, H, body.join('\n'), 'Voxa Bet wordmark');
}

module.exports = { id: 'd-star', name: 'Star', C, G, word, icon, wordmark, star };
