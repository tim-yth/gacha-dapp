'use strict';
// Direction A, "Blade": heavy italic capitals with crisp cuts, Stake-like speed.
const { P, poly, rect, affine, compose, centreOn } = require('./lib');
const S = require('./svg');

const C = {
  accent: '#7B5CFF',   // Volt Violet
  accentLo: '#5A3BF0', // deeper violet for light backgrounds / gradients
  night: '#0F0C24',    // Indigo Night (dark surface)
  ink: '#140F2E',      // text on light
  paper: '#F4F3FA',    // light surface
  white: '#FFFFFF',
};
const SKEW = Math.tan((12 * Math.PI) / 180);

// Upright master glyphs on a 100-unit cap height; slant is applied at layout.
const G = {
  V() { const p = new P(); poly(p, [[0, 0], [31, 0], [49, 53], [67, 0], [98, 0], [64, 100], [34, 100]]); return { p, w: 98 }; },
  O() {
    const p = new P();
    rect(p, 0, -1.5, 100, 103, 46, true, 0.64);
    rect(p, 27, 23, 46, 54, 16, false, 0.64);
    return { p, w: 100 };
  },
  X() {
    const p = new P();
    poly(p, [[0, 0], [34, 0], [100, 100], [66, 100]]);
    poly(p, [[66, 0], [100, 0], [34, 100], [0, 100]]);
    return { p, w: 100 };
  },
  A() {
    const p = new P();
    poly(p, [[36, 0], [66, 0], [30, 100], [0, 100]]);
    poly(p, [[36, 0], [66, 0], [102, 100], [72, 100]]);
    rect(p, 18, 64, 66, 19);
    return { p, w: 102 };
  },
  B() {
    const p = new P();
    rect(p, 0, 0, 74, 55, [0, 25, 25, 0]);
    rect(p, 0, 45, 80, 55, [0, 27, 27, 0]);
    rect(p, 28, 21, 20, 16, [0, 6, 6, 0], false);
    rect(p, 28, 62, 25, 17, [0, 7, 7, 0], false);
    return { p, w: 80 };
  },
  E() { const p = new P(); rect(p, 0, 0, 28, 100); rect(p, 0, 0, 70, 23); rect(p, 0, 39, 62, 21); rect(p, 0, 77, 70, 23); return { p, w: 70 }; },
  T() { const p = new P(); rect(p, 0, 0, 76, 23); rect(p, 24, 0, 28, 100); return { p, w: 76 }; },
};
// pair spacing (units at cap 100) on top of base tracking
const KERN = { VO: -7, OX: -1, XA: -5, BE: 0, ET: -2 };

// Lay out a string; returns combined path data + width, transformed by (scale, x, y, slanted).
function word(str, { s = 1, x = 0, y = 0, track = 10, slant = true } = {}) {
  let ox = 0; const parts = [];
  [...str].forEach((ch, i) => {
    const g = G[ch]();
    if (i) ox += track + (KERN[str[i - 1] + ch] || 0);
    parts.push({ g, ox });
    ox += g.w;
  });
  const T0 = affine(s, x, y, slant ? SKEW : 0);
  const d = parts.map(({ g, ox: o }) => g.p.d(compose(T0, (a, b) => [a + o, b]))).join('');
  return { d, w: ox * s + (slant ? SKEW * 100 * s : 0) };
}

// App icon mark: italic V as a folded ribbon (left arm tinted, right arm on top).
function markParts(cx, cy, size) {
  const s = size / 100;
  const full = new P(); poly(full, [[0, 0], [31, 0], [49, 53], [67, 0], [98, 0], [64, 100], [34, 100]]);
  const T0 = centreOn(full, affine(s, 0, 0, SKEW), cx, cy);
  const left = new P(); poly(left, [[0, 0], [31, 0], [64, 100], [34, 100]]);
  const right = new P(); poly(right, [[67, 0], [98, 0], [64, 100], [34, 100]]);
  return { left: left.d(T0), right: right.d(T0) };
}
function mark(cx, cy, size, tint, top) {
  const m = markParts(cx, cy, size);
  return S.path(m.left, tint) + '\n' + S.path(m.right, top);
}

function icon() {
  const body = [
    '  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">' +
      `<stop offset="0" stop-color="#8C70FF"/><stop offset="1" stop-color="${C.accentLo}"/></linearGradient></defs>`,
    '  <rect width="1024" height="1024" fill="url(#g)"/>',
    mark(512, 512, 540, '#CFC4FF', C.white),
  ];
  return S.doc(1024, 1024, body.join('\n'), 'Voxa Bet app icon');
}

function wordmark(theme) {
  const dark = theme === 'dark';
  const H = 240, cap = 96, pad = 64, tile = 132, gap = 34;
  const ty = (H - tile) / 2;
  const v = word('VOXA', { s: cap / 100, x: pad + tile + gap, y: (H - cap) / 2 });
  const betCap = 34;
  const bx = pad + tile + gap + v.w + 4;
  const bet = word('BET', { s: betCap / 100, x: bx, y: (H + cap) / 2 - betCap, track: 14 });
  const W = Math.ceil(bx + bet.w + pad);
  const ms = tile / 1024;
  const body = [
    S.bg(W, H, dark ? C.night : C.paper),
    `  <rect x="${pad}" y="${ty}" width="${tile}" height="${tile}" rx="${tile * 0.2237}" fill="${dark ? C.accent : C.accentLo}"/>`,
    mark(pad + tile / 2, H / 2, 540 * ms, dark ? '#CFC4FF' : '#C3B6FF', C.white),
    S.path(v.d, dark ? C.white : C.ink),
    S.path(bet.d, dark ? C.accent : C.accentLo),
  ];
  return S.doc(W, H, body.join('\n'), 'Voxa Bet wordmark');
}

module.exports = { id: 'a-blade', name: 'Blade', C, G, word, icon, wordmark, mark };
