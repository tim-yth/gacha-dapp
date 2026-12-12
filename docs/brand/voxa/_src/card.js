'use strict';
// Direction C, "Card": every round deals a collectible card. A tilted card with the V cut out; extended capitals.
const { P, poly, rect, rev, rotateAbout, centreOn } = require('./lib');
const S = require('./svg');

const C = {
  accent: '#FF2E7A',   // Pull Magenta
  accentLo: '#E3105F', // magenta for light backgrounds
  night: '#140A1C',    // Plum Night
  ink: '#1B0D18',
  paper: '#FAF4F7',
  white: '#FFFFFF',
};
// Extended capitals, cap height 100, vertical stems 31, horizontals 25.
const G = {
  V() { const p = new P(); poly(p, [[0, 0], [35, 0], [67, 66], [99, 0], [134, 0], [84, 100], [50, 100]]); return { p, w: 134 }; },
  O() { const p = new P(); rect(p, 0, 0, 142, 100, 36, true, 0.62); rect(p, 31, 25, 80, 50, 12, false, 0.62); return { p, w: 142 }; },
  X() {
    const p = new P();
    poly(p, [[0, 0], [38, 0], [138, 100], [100, 100]]);
    poly(p, [[100, 0], [138, 0], [38, 100], [0, 100]]);
    return { p, w: 138 };
  },
  A() {
    const p = new P();
    poly(p, [[52, 0], [88, 0], [40, 100], [4, 100]].map(([x, y]) => [x - 4, y]));
    poly(p, [[52, 0], [88, 0], [140, 100], [104, 100]].map(([x, y]) => [x - 4, y]));
    rect(p, 26, 63, 84, 21);
    return { p, w: 136 };
  },
};
const KERN = { VO: -12, OX: -2, XA: -14 };

function word(str, { s = 1, x = 0, y = 0, track = 12 } = {}) {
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

// Card (72 x 100 units, r 11) with a V knocked out; rotated about its centre.
function cardPath(deg, withV) {
  const p = new P();
  rect(p, 0, 0, 72, 100, 11, true, 0.6);
  if (withV) poly(p, rev([[14, 27], [29, 27], [36, 47], [43, 27], [58, 27], [44, 69], [28, 69]]), [2, 2, 1, 2, 2, 3, 3]);
  return { p, T: rotateAbout(deg, 36, 50) };
}
function markPaths(cx, cy, size) {
  const s = size / 100;
  const front = cardPath(-9, true), back = cardPath(9, false);
  const shift = (T, dx, dy) => (x, y) => { const [a, b] = T(x, y); return [a + dx, b + dy]; };
  const backT = shift(back.T, 15, -2);
  // centre the pair on (cx, cy)
  const both = new P(); both.add(front.p); const bb = new P(); bb.add(back.p);
  const b1 = front.p.bbox(front.T), b2 = back.p.bbox(backT);
  const mx = (Math.min(b1.x0, b2.x0) + Math.max(b1.x1, b2.x1)) / 2, my = (Math.min(b1.y0, b2.y0) + Math.max(b1.y1, b2.y1)) / 2;
  const place = (T) => (x, y) => { const [a, b] = T(x, y); return [cx + (a - mx) * s, cy + (b - my) * s]; };
  return { front: front.p.d(place(front.T)), back: back.p.d(place(backT)) };
}

function icon() {
  const m = markPaths(512, 518, 560);
  const body = [
    '  <defs>' +
      '<linearGradient id="bgc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2C0F2E"/><stop offset="1" stop-color="#11061A"/></linearGradient>' +
      '<linearGradient id="card" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#FF5C97"/><stop offset="1" stop-color="#F0186A"/></linearGradient>' +
    '</defs>',
    '  <rect width="1024" height="1024" fill="url(#bgc)"/>',
    S.path(m.back, '#FF2E7A', 'fill-opacity="0.34"'),
    S.path(m.front, 'url(#card)'),
  ];
  return S.doc(1024, 1024, body.join('\n'), 'Voxa Bet app icon');
}

function wordmark(theme) {
  const dark = theme === 'dark';
  const H = 240, cap = 80, pad = 64, markH = 124, gap = 34;
  const m = markPaths(0, 0, markH);
  const mb = new P(); // measure mark width via its path string bounds
  const nums = (m.front + m.back).match(/-?\d+(\.\d+)?/g).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0);
  const mw = Math.max(...xs) - Math.min(...xs);
  const mk = markPaths(pad + mw / 2, H / 2, markH);
  const tx = pad + mw + gap;
  const v = word('VOXA', { s: cap / 100, x: tx, y: (H - cap) / 2 });
  const W = Math.ceil(tx + v.w + pad);
  const body = [
    S.bg(W, H, dark ? C.night : C.paper),
    S.path(mk.back, dark ? C.accent : C.accentLo, 'fill-opacity="0.34"'),
    S.path(mk.front, dark ? C.accent : C.accentLo),
    S.path(v.d, dark ? C.white : C.ink),
  ];
  return S.doc(W, H, body.join('\n'), 'Voxa Bet wordmark');
}

module.exports = { id: 'c-card', name: 'Card', C, G, word, icon, wordmark };
