'use strict';
// Direction B, "Pulse": Vox = voice. The V is a run of audio bars; lowercase rounded geometric "voxa".
const { P, poly, rect, ring, arcBand, ellipse, centreOn, ID } = require('./lib');
const S = require('./svg');

const C = {
  accent: '#20D6FF',   // Signal Cyan
  accentLo: '#0091C2', // cyan for light backgrounds
  night: '#06131C',    // Abyss
  ink: '#0A1D29',
  paper: '#F1F6F9',
  white: '#FFFFFF',
};
// x-height = 100, stroke ~30, ascender to y = -42
const R = 11; // terminal rounding
const G = {
  v() { const p = new P(); poly(p, [[0, 0], [32, 0], [51.5, 61], [71, 0], [103, 0], [68, 100], [35, 100]], [R, R, 3, R, R, 8, 8]); return { p, w: 103 }; },
  o() { const p = new P(); ring(p, 51.5, 50, 51.5, 22); return { p, w: 103 }; },
  x() {
    const p = new P();
    poly(p, [[0, 0], [34, 0], [102, 100], [68, 100]], R);
    poly(p, [[68, 0], [102, 0], [34, 100], [0, 100]], R);
    return { p, w: 102 };
  },
  a() { const p = new P(); ring(p, 50, 50, 50, 21.5); rect(p, 72, -1.5, 30, 101.5, [R, R, R, 0]); return { p, w: 102 }; },
  b() { const p = new P(); rect(p, 0, -42, 30, 142, [R, R, 0, R]); ring(p, 52, 50, 50, 21.5); return { p, w: 102 }; },
  e() {
    const p = new P();
    arcBand(p, 50, 50, 51.5, 22, 34, 360);
    rect(p, 22, 39, 79.5, 23, [0, 6, 6, 0]);
    return { p, w: 101.5 };
  },
  t() { const p = new P(); rect(p, 13, -30, 30, 130, [R, R, R, R]); rect(p, 0, 0, 62, 26, [6, R, R, 6]); return { p, w: 62 }; },
  '.'() { const p = new P(); ellipse(p, 17, 83, 17); return { p, w: 34 }; },
};
const KERN = { vo: -6, ox: -4, xa: -4, 'a.': 2, '.b': 0, be: 0, et: -2 };

function word(str, { s = 1, x = 0, y = 0, track = 9 } = {}) {
  let ox = 0; const ds = [];
  [...str].forEach((ch, i) => {
    const g = G[ch]();
    if (i) ox += track + (KERN[str[i - 1] + ch] || 0);
    const o = ox;
    ds.push(g.p.d((a, b) => [x + s * (a + o), y + s * b]));
    ox += g.w;
  });
  return { d: ds.join(''), w: ox * s };
}

// The mark: 5 rounded bars whose spans trace a V, like a voice waveform.
const BARS = [[0, 52], [14, 74], [44, 100], [14, 74], [0, 52]];
function markPaths(cx, cy, size) {
  // unit grid: bar width 20, gap 7 -> total 128 ; height 100
  const bw = 20, gap = 7, p = new P();
  BARS.forEach(([t, b], i) => rect(p, i * (bw + gap), t, bw, b - t, bw / 2, true, 0.5523));
  const s = size / 100;
  const T = centreOn(p, (x, y) => [x * s, y * s], cx, cy);
  return p.d(T);
}

function icon() {
  const body = [
    '  <defs>' +
      '<radialGradient id="bgl" cx="0.5" cy="0.38" r="0.75"><stop offset="0" stop-color="#0D2E3F"/><stop offset="1" stop-color="#050F16"/></radialGradient>' +
      '<linearGradient id="bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8CF0FF"/><stop offset="1" stop-color="#20D6FF"/></linearGradient>' +
    '</defs>',
    '  <rect width="1024" height="1024" fill="url(#bgl)"/>',
    S.path(markPaths(512, 512, 500), 'url(#bar)'),
  ];
  return S.doc(1024, 1024, body.join('\n'), 'Voxa Bet app icon');
}

function wordmark(theme) {
  const dark = theme === 'dark';
  const H = 240, xh = 92, pad = 64, markH = 116, gap = 40;
  const mw = 128 * markH / 100;
  const tx = pad + mw + gap, base = H / 2 + xh / 2 + 2;
  const v = word('voxa', { s: xh / 100, x: tx, y: base - xh });
  const ds = 0.5 * xh / 100, dx = tx + v.w + 6 * xh / 100;
  const dom = word('.bet', { s: ds, x: dx, y: base - 100 * ds, track: 8 });
  const W = Math.ceil(dx + dom.w + pad);
  const body = [
    S.bg(W, H, dark ? C.night : C.paper),
    S.path(markPaths(pad + mw / 2, H / 2, markH), dark ? C.accent : C.accentLo),
    S.path(v.d, dark ? C.white : C.ink),
    S.path(dom.d, dark ? C.accent : C.accentLo),
  ];
  return S.doc(W, H, body.join('\n'), 'Voxa Bet wordmark');
}

module.exports = { id: 'b-pulse', name: 'Pulse', C, G, word, icon, wordmark };
