// Exploration only: blackjack mapping RTP, plinko table search, mines survival table.
// Card value multiples (per unit stake) from the planned pool: N avg 0.035, R 0.5,
// SR 0.995, SSR 1.913, UR avg 6 (40x5 + 10x10), UR5 5, UR10 10.
const V = { N: 0.035, R: 0.5, SR: 0.995, SSR: 1.9133, UR: 6, UR5: 5, UR10: 10 };

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function handValue(cards) {
  let total = 0, aces = 0;
  for (const c of cards) { total += c === 1 ? 11 : c; if (c === 1) aces++; }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}

function basicAction(cards, up, canDouble, chase17) {
  const { total, soft } = handValue(cards);
  const d = up === 1 ? 11 : up;
  if (soft) {
    if (total >= 19) return 'S';
    if (total === 18) { if (canDouble && d >= 3 && d <= 6) return 'D'; if (d <= 8) return 'S'; return 'H'; }
    if (total === 17) return canDouble && d >= 3 && d <= 6 ? 'D' : 'H';
    if (total >= 15) return canDouble && d >= 4 && d <= 6 ? 'D' : 'H';
    return canDouble && d >= 5 && d <= 6 ? 'D' : 'H';
  }
  if (total >= 18) return 'S';
  if (total === 17) return chase17 ? 'H' : 'S';
  if (total >= 13) return d <= 6 ? 'S' : 'H';
  if (total === 12) return d >= 4 && d <= 6 ? 'S' : 'H';
  if (total === 11) return canDouble && d <= 10 ? 'D' : 'H';
  if (total === 10) return canDouble && d <= 9 ? 'D' : 'H';
  if (total === 9) return canDouble && d >= 3 && d <= 6 ? 'D' : 'H';
  return 'H';
}

function shuffledDeck(r) {
  const deck = [];
  for (let s = 0; s < 4; s++) for (let v = 1; v <= 13; v++) deck.push(Math.min(v, 10));
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return deck;
}

function playBlackjack(r, chase17) {
  const deck = shuffledDeck(r);
  let p = 0;
  const draw = () => deck[p++];
  const player = [draw(), draw()];
  const dealer = [draw(), draw()];
  const pNat = handValue(player).total === 21;
  const dNat = handValue(dealer).total === 21;
  if (pNat || dNat) {
    const res = pNat && dNat ? 'push' : pNat ? 'win' : 'lose';
    return { res, total: handValue(player).total, natural: pNat, doubled: false };
  }
  let doubled = false;
  for (;;) {
    const a = basicAction(player, dealer[0], player.length === 2, chase17);
    if (a === 'S') break;
    player.push(draw());
    if (a === 'D') { doubled = true; break; }
    if (handValue(player).total >= 21) break;
  }
  const pt = handValue(player).total;
  if (pt > 21) return { res: 'bust', total: pt, natural: false, doubled };
  while (handValue(dealer).total < 17) dealer.push(draw());
  const dt = handValue(dealer).total;
  const res = dt > 21 || pt > dt ? 'win' : pt === dt ? 'push' : 'lose';
  return { res, total: pt, natural: false, doubled };
}

const mappings = {
  'M1 not-lose -> by total (<=16 R)': (o) => {
    if (o.res === 'bust' || o.res === 'lose') return 'N';
    if (o.natural || o.total === 21) return 'UR';
    if (o.total === 20) return 'SSR';
    if (o.total >= 17) return 'SR';
    return 'R';
  },
  'M2 win -> by total, push -> R': (o) => {
    if (o.res === 'bust' || o.res === 'lose') return 'N';
    if (o.res === 'push') return 'R';
    if (o.natural || o.total === 21) return 'UR';
    if (o.total === 20) return 'SSR';
    if (o.total >= 17) return 'SR';
    return 'R';
  },
  'M2b win -> by total, push -> R, 21 -> UR5, BJ -> UR': (o) => {
    if (o.res === 'bust' || o.res === 'lose') return 'N';
    if (o.res === 'push') return 'R';
    if (o.natural) return 'UR';
    if (o.total === 21) return 'UR5';
    if (o.total === 20) return 'SSR';
    if (o.total >= 17) return 'SR';
    return 'R';
  },
  'M3 win -> by total, push -> SR': (o) => {
    if (o.res === 'bust' || o.res === 'lose') return 'N';
    if (o.res === 'push') return 'SR';
    if (o.natural || o.total === 21) return 'UR';
    if (o.total === 20) return 'SSR';
    return 'SR';
  },
  'M4 win only (push -> N), by total': (o) => {
    if (o.res !== 'win') return 'N';
    if (o.natural || o.total === 21) return 'UR';
    if (o.total === 20) return 'SSR';
    if (o.total >= 17) return 'SR';
    return 'R';
  },
  'M5 literal totals, ignore dealer (<=16 R)': (o) => {
    if (o.res === 'bust') return 'N';
    if (o.natural || o.total === 21) return 'UR';
    if (o.total === 20) return 'SSR';
    if (o.total >= 17) return 'SR';
    return 'R';
  },
};

const N = 400000;
for (const chase17 of [false, true]) {
  const r = rng(chase17 ? 99 : 7);
  const outs = [];
  for (let i = 0; i < N; i++) outs.push(playBlackjack(r, chase17));
  const freq = {};
  for (const o of outs) { const k = o.res + (o.natural ? '-BJ' : ''); freq[k] = (freq[k] || 0) + 1; }
  console.log('\nBlackjack strategy:', chase17 ? 'basic + hit hard 17' : 'basic', Object.fromEntries(Object.entries(freq).map(([k, v]) => [k, (v / N * 100).toFixed(2) + '%'])));
  for (const [name, fn] of Object.entries(mappings)) {
    let ev = 0, stake = 0; const tiers = {};
    for (const o of outs) { const t = fn(o); const m = o.doubled ? 2 : 1; ev += V[t] * m; stake += m; tiers[t] = (tiers[t] || 0) + 1; }
    console.log(`  ${name}: RTP ${(ev / stake * 100).toFixed(1)}%`, Object.fromEntries(Object.entries(tiers).map(([k, v]) => [k, (v / N * 100).toFixed(1)])));
  }
}

// Plinko: enumerate symmetric tables that are non-increasing from edge to centre.
const VALUES = [10, 5, 2, 1, 0.5, 0];
function binom(n) { const w = [1]; for (let i = 0; i < n; i++) { for (let j = w.length; j > 0; j--) w[j] = (w[j] || 0) + w[j - 1]; } return w; }
function search(n) {
  const w = binom(n); const total = 2 ** n; const half = Math.floor(n / 2) + 1; const out = [];
  const rec = (idx, maxIdx, arr) => {
    if (idx === half) {
      const full = [...arr, ...arr.slice(0, n + 1 - half).reverse()];
      const ev = full.reduce((s, m, i) => s + m * w[i], 0) / total;
      const pz = full.reduce((s, m, i) => s + (m === 0 ? w[i] : 0), 0) / total;
      const p10 = full.reduce((s, m, i) => s + (m >= 5 ? w[i] : 0), 0) / total;
      out.push({ full, ev, pz, p10 });
      return;
    }
    for (let vi = maxIdx; vi < VALUES.length; vi++) rec(idx + 1, vi, [...arr, VALUES[vi]]);
  };
  rec(0, 0, []);
  return out;
}
for (const n of [8, 10, 12]) {
  const all = search(n).filter((c) => c.ev >= 0.88 && c.ev <= 0.92);
  const low = all.filter((c) => c.pz === 0 && Math.max(...c.full) <= 5).sort((a, b) => a.p10 - b.p10).slice(0, 4);
  const mid = all.filter((c) => c.pz > 0 && c.pz < 0.35 && c.full[0] === 10).sort((a, b) => Math.abs(a.pz - 0.2) - Math.abs(b.pz - 0.2)).slice(0, 4);
  const high = all.filter((c) => c.pz >= 0.45 && c.full[0] === 10).sort((a, b) => b.pz - a.pz).slice(0, 4);
  console.log(`\nPlinko n=${n}`);
  for (const [k, list] of Object.entries({ low, mid, high })) for (const c of list) console.log(`  ${k}: ${JSON.stringify(c.full)} ev=${c.ev.toFixed(3)} p0=${(c.pz * 100).toFixed(1)}% pBig=${(c.p10 * 100).toFixed(2)}%`);
}

// Mines survival probabilities.
for (const m of [3, 5, 10]) {
  let p = 1; const row = [];
  for (let k = 1; k <= 25 - m && p > 0.03; k++) { p *= (25 - m - (k - 1)) / (25 - (k - 1)); row.push(`${k}:${p.toFixed(4)}`); }
  console.log(`\nMines ${m}:`, row.join('  '));
}
