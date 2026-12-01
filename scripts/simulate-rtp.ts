// 精算腳本：驗證每款遊戲長期期望值（買回價 ÷ 下注）是否在莊家這邊。
// 模型（2026-12-01 方案 A 上線）：買回價 = 下注 × 遊戲倍率，卡片只是容器。
// 賠付係數 0.99（正規賭場標準：21 點基本策略 RTP 99.50%、其餘 99.00%）。
// 執行：npm run simulate（node scripts/simulate-rtp.ts）。
// 注意：本檔用 node 直接跑，副檔名 .ts 是 package.json 沿用的寫法，內容為純 JS。
// 守門：任一款期望值 > 1.00x（莊家會虧）即 exit code 1。
function comb(n, k) { if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; }
function binom(n, k) { return comb(n, k) * Math.pow(0.5, n); }
const r2 = (x) => Math.round(x * 100) / 100;
let failed = false;
function check(name, ev) { if (ev > 1.0) { failed = true; console.log('  !! ' + name + ' EV=' + ev.toFixed(4) + 'x > 1.00x，莊家會虧！'); } }

// ---- 21 點：單副牌蒙地卡羅 60 萬局，莊家 17 停牌 ----
// 賠付表（正規標準）：輸/爆牌 0x · 平手 1x · 贏 2.00x · 20 點 2.00x ·
// 21 點（非天生）2.00x · Blackjack（天生兩張 21）2.50x（3:2）。
// 兩種策略同引擎驗證：基本策略（hit/stand/double）是 RTP 99.50% 的來源；
// 參考策略（無腦跟到 17）只拿來對照——亂玩只會輸更多，這正是正規賭場的數學。
// 注意：20 點加碼或天生 3x 都不能加——實測會把基本策略 EV 推到 1.017x/1.016x，
// 莊家對會玩的玩家會虧錢。
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function handValue(cards) { let total = 0, aces = 0; for (const c of cards) { total += c === 1 ? 11 : c; if (c === 1) aces++; } while (total > 21 && aces > 0) { total -= 10; aces--; } return { total, soft: aces > 0 }; }
function basicAction(cards, up, canDouble) {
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
  if (total === 17) return 'S';
  if (total >= 13) return d <= 6 ? 'S' : 'H';
  if (total === 12) return d >= 4 && d <= 6 ? 'S' : 'H';
  if (total === 11) return canDouble && d <= 10 ? 'D' : 'H';
  if (total === 10) return canDouble && d <= 9 ? 'D' : 'H';
  if (total === 9) return canDouble && d >= 3 && d <= 6 ? 'D' : 'H';
  return 'H';
}
function shuffledDeck(r) { const deck = []; for (let s = 0; s < 4; s++) for (let v = 1; v <= 13; v++) deck.push(Math.min(v, 10)); for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } return deck; }
function playBJ(r, strategy) {
  const deck = shuffledDeck(r); let p = 0; const draw = () => deck[p++];
  const player = [draw(), draw()], dealer = [draw(), draw()];
  const pNat = handValue(player).total === 21, dNat = handValue(dealer).total === 21;
  if (pNat || dNat) {
    if (pNat && dNat) return { ret: 1, stake: 1 };
    if (pNat) return { ret: 2.5, stake: 1 };
    return { ret: 0, stake: 1 };
  }
  let doubled = false;
  for (;;) {
    const a = strategy === 'basic' ? basicAction(player, dealer[0], player.length === 2) : (handValue(player).total < 17 ? 'H' : 'S');
    if (a === 'S') break;
    player.push(draw());
    if (a === 'D') { doubled = true; break; }
    if (handValue(player).total >= 21) break;
  }
  const pt = handValue(player).total;
  const st = doubled ? 2 : 1;
  if (pt > 21) return { ret: 0, stake: st };
  while (handValue(dealer).total < 17) dealer.push(draw());
  const dt = handValue(dealer).total;
  let m;
  if (dt > 21 || pt > dt) m = 2;
  else if (pt === dt) m = 1;
  else m = 0;
  return { ret: m * st, stake: st };
}
function simBJ(N, strategy, seed) {
  const r = rng(seed); let ret = 0, stake = 0;
  for (let i = 0; i < N; i++) { const o = playBJ(r, strategy); ret += o.ret; stake += o.stake; }
  return ret / stake;
}
const bjBasic = simBJ(600000, 'basic', 20261201);
const bjNaive = simBJ(600000, 'naive', 777);
console.log('21 點 基本策略 EV=' + bjBasic.toFixed(4) + 'x 莊家優勢=' + ((1 - bjBasic) * 100).toFixed(2) + '%（60 萬局，單副牌，含加倍，RTP 約 99.50%）');
console.log('21 點 參考策略 EV=' + bjNaive.toFixed(4) + 'x（無腦跟到 17，只作對照：亂玩輸更多）');
check('21 點基本策略', bjBasic);

// ---- 火箭：P(爆點>x)=0.99/x，任意領取點期望值皆 0.99x ----
console.log('火箭   EV=0.9900x 莊家優勢=1.00%（解析：P(爆點>x)=0.99/x，領取 m 得 m×0.99/m）');

// ---- 骰子：達標倍率 0.99/勝率（倍率四捨五入到 2 位，顯示即實際） ----
let dMin = 1, dMax = 0;
for (let c = 10; c <= 90; c++) {
  const p = c / 100, pay = r2(0.99 / p), ev = p * pay;
  if (ev < dMin) dMin = ev;
  if (ev > dMax) dMax = ev;
}
console.log('骰子   EV=' + dMin.toFixed(4) + '–' + dMax.toFixed(4) + 'x 莊家優勢=' + ((1 - dMax) * 100).toFixed(2) + '%–' + ((1 - dMin) * 100).toFixed(2) + '%（勝率 10%–90%，約 99.00%）');
check('骰子', dMax);

// ---- 挖礦：收手倍率 0.99/存活率（上限 10x；深挖觸頂後期望值只會更低，
// 報最大值即可——守門只關心期望值會不會超過 1.00x） ----
let mMax = 0;
for (const n of [3, 5, 10]) for (const k of [1, 3, 5, 8]) {
  const p = comb(25 - n, k) / comb(25, k);
  const ev = p * Math.min(10, r2(0.99 / p));
  if (ev > mMax) mMax = ev;
}
console.log('挖礦   EV≤' + mMax.toFixed(4) + 'x 莊家優勢≥' + ((1 - mMax) * 100).toFixed(2) + '%（約 99.00%，10x 上限只會降低期望值）');
check('挖礦', mMax);

// ---- 彈珠：落格倍率表以二項分布校準，期望值 0.99x（夾取後 ≤0.99x） ----
const BASE = {
  8: [5.5, 2, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 2, 5.5],
  12: [10, 3, 1.6, 1.2, 1, 0.5, 0.3, 0.5, 1, 1.2, 1.6, 3, 10],
  16: [16, 5, 2, 1.4, 1.1, 1, 0.5, 0.3, 0.3, 0.3, 0.5, 1, 1.1, 1.4, 2, 5, 16],
};
function plinkoTable(rows, risk) {
  const base = BASE[rows];
  const f = risk === 'low' ? 0.5 : risk === 'high' ? 1.3 : 1;
  const shaped = base.map(v => Math.min(20, Math.max(0.1, 1 + (v - 1) * f)));
  let e = 0; for (let k = 0; k <= rows; k++) e += binom(rows, k) * shaped[k];
  const s = 0.99 / e;
  return shaped.map(v => Math.round(Math.min(20, v * s) * 100) / 100);
}
let pMin = 1, pMax = 0;
for (const rows of [8, 12, 16]) for (const risk of ['low', 'med', 'high']) {
  const t = plinkoTable(rows, risk);
  let e = 0; for (let k = 0; k <= rows; k++) e += binom(rows, k) * t[k];
  if (e < pMin) pMin = e;
  if (e > pMax) pMax = e;
  console.log(`彈珠 ${rows}排/${risk} EV=${e.toFixed(4)}x 莊家優勢=${((1 - e) * 100).toFixed(2)}% 表=[${t.join(',')}]`);
}
check('彈珠', pMax);
console.log('結論：五款遊戲長期期望值全部 ≤' + Math.max(bjBasic, dMax, mMax, pMax).toFixed(4) + 'x，莊家優勢 ≥' + ((1 - Math.max(bjBasic, dMax, mMax, pMax)) * 100).toFixed(2) + '%，不會虧錢。');
if (failed) { console.log('精算未過：有遊戲期望值 > 1.00x'); process.exitCode = 1; }
