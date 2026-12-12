'use strict';
// Lockup builder: mark + VOXA + BET. Options let us compare slant / height / gap.
const F = require('./final');
const { C, S, blade } = F;

function lockup(theme, o = {}) {
  const dark = theme === 'dark';
  const H = o.H ?? 240, cap = o.cap ?? 96, pad = o.pad ?? 64;
  const mh = cap * (o.markRatio ?? 1.24);
  const mo = { slant: o.slant ?? true, gap: o.barGap ?? 7, r: o.r ?? 0.35, bw: o.bw ?? F.BW };
  const mw = F.markW(mh, mo);
  const midY = H / 2 + (o.markDy ?? 0);
  // visual gap is measured at the cap line, where the slanted V starts SKEW*cap to the right of its origin
  const textX = pad + mw + (o.gap ?? cap * 0.36) - F.SLANT * cap;
  const top = (H - cap) / 2;
  const v = blade.word('VOXA', { s: cap / 100, x: textX, y: top });
  const betCap = cap * (o.betRatio ?? 0.4);
  const bx = textX + v.w + (o.betGap ?? -3);
  const bet = blade.word('BET', { s: betCap / 100, x: bx, y: top + cap - betCap, track: 14 });
  const W = Math.ceil(bx + bet.w + pad);
  const markFill = o.mono ?? (dark ? (o.grad ? 'url(#bar)' : C.cyan) : C.cyanLo);
  const body = [
    dark && o.grad ? `  <defs>${F.gradDefs()}</defs>` : '',
    o.noBg ? '' : S.bg(W, H, dark ? C.night : C.paper),
    S.path(F.markD(pad + mw / 2, midY, mh, mo), markFill),
    S.path(v.d, o.mono ?? (dark ? C.white : C.ink)),
    S.path(bet.d, o.betFill ?? o.mono ?? (dark ? C.cyan : C.cyanLo)),
  ].filter(Boolean);
  return { svg: S.doc(W, H, body.join('\n'), 'Voxa Bet'), W, H, parts: { mark: F.markD(pad + mw / 2, midY, mh, mo), voxa: v.d, bet: bet.d, textX: textX + F.SLANT * cap, capTop: top, cap } };
}
module.exports = { lockup };
