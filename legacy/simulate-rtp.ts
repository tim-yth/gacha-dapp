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
// ---- 新 20 款（EngineAPI 移植，2026-12-01） ----
// 每一款的買回價都是 下注 × 遊戲倍率；以下驗證每款的長期期望值 ≤ 1.00x。

// 拋硬幣：50% × 1.98x
console.log('拋硬幣 EV=' + (0.5 * 1.98).toFixed(4) + 'x 莊家優勢=1.00%（50/50，命中 1.98x）');
check('拋硬幣', 0.5 * 1.98);

// 林波 / 滑軌 / 氣球：勝率 = 0.99 / t，贏付 t → 期望值恆 0.99x
console.log('林波 / 滑軌 / 氣球 EV=0.9900x 莊家優勢=1.00%（解析：勝率 0.99/t × 賠付 t）');

// 猜大小：每步倍率 = 0.99 / 勝率，同點退回 → 每步期望值 0.99x，連關 0.99^k
console.log('猜大小 EV=0.9900x / 步 莊家優勢=1.00%（解析：每步 0.99/勝率 × 勝率；同點退回）');

// 小雞過馬路：每條倍率 ×（0.99 / 安全機率）→ 每步期望值 0.99x，連過 0.99^k
console.log('小雞過馬路 EV=0.9900x / 步 莊家優勢=1.00%（解析：每條 0.99/安全機率 × 安全機率）');

// 高塔：mult(k) = 0.99 × (4/3)^k，存活率 (3/4)^k → 期望值恆 0.99x
console.log('高塔 EV=0.9900x 莊家優勢=1.00%（解析：0.99×(4/3)^k × (3/4)^k）');

// 猜拳：勝率 1/3，贏 ×2.97，平手重出 → 每局期望值 1/3 × 2.97 = 0.99x
console.log('猜拳 EV=' + ((1 / 3) * 2.97).toFixed(4) + 'x / 局 莊家優勢=1.00%（解析：1/3 × 2.97，平手重出）');

// 酒吧轉盤：權重 x2 4800 / x4 2400 / x8 1200 / x16 600 / x32 300 / x64 150 / 莊家 550
let barsMax = 0;
{ const W = [[4800, 2.06], [2400, 4.13], [1200, 8.25], [600, 16.5], [300, 33], [150, 66]];
  for (const [w, pay] of W) { const ev = (w / 10000) * pay; if (ev > barsMax) barsMax = ev; } }
console.log('酒吧轉盤 EV≤' + barsMax.toFixed(4) + 'x 莊家優勢≥' + ((1 - barsMax) * 100).toFixed(2) + '%（各段期望值 0.9888–0.9912x）');
check('酒吧轉盤', barsMax);

// 幸運轉盤：0:58.5% · 1.5:31.5% · 2:7% · 5:2.5% · 50:0.5%
const wheelEV = 0.315 * 1.5 + 0.07 * 2 + 0.025 * 5 + 0.005 * 50;
console.log('幸運轉盤 EV=' + wheelEV.toFixed(4) + 'x 莊家優勢=' + ((1 - wheelEV) * 100).toFixed(2) + '%（解析）');
check('幸運轉盤', wheelEV);

// 安達巴哈：單副牌蒙地卡羅 20 萬局（中間牌定點，輪流發牌先出同點者贏）
function simAndarBahar(N, seed) {
  const r = rng(seed); let aWin = 0, bWin = 0;
  for (let i = 0; i < N; i++) {
    const deck = []; for (let v = 1; v <= 13; v++) for (let j = 0; j < 4; j++) deck.push(v);
    for (let a = deck.length - 1; a > 0; a--) { const j = Math.floor(r() * (a + 1)); [deck[a], deck[j]] = [deck[j], deck[a]]; }
    const mid = deck.pop(); let pos = 0;
    while (deck.length) { const c = deck.pop(); pos++; if (c === mid) { if (pos % 2 === 1) aWin++; else bWin++; break; } }
  }
  return { pa: aWin / N, pb: bWin / N };
}
const ab = simAndarBahar(200000, 4242);
const abEV = Math.max(ab.pa * 1.93, ab.pb * 2.04);
console.log('安達巴哈 P(安達)=' + ab.pa.toFixed(4) + ' P(巴哈)=' + ab.pb.toFixed(4) + ' EV≤' + abEV.toFixed(4) + 'x 莊家優勢≥' + ((1 - abEV) * 100).toFixed(2) + '%（安達 1.93x / 巴哈 2.04x）');
check('安達巴哈', abEV);

// 龍虎鬥：精確（單副牌，和 3/51，龍虎各勝 (1−3/51)/2；龍虎 1.98x、和 16.83x）
const dtTie = 3 / 51, dtWin = (1 - dtTie) / 2;
const dtEV = Math.max(dtWin * 1.98 + dtTie * 1, dtTie * 16.83);
console.log('龍虎鬥 EV≤' + dtEV.toFixed(4) + 'x 莊家優勢≥' + ((1 - dtEV) * 100).toFixed(2) + '%（龍虎 1.98x、和局退回；押和 16.83x）');
check('龍虎鬥', dtEV);

// 百家樂：8 副牌蒙地卡羅 20 萬局（標準補牌表；閒 2.00x · 莊 1.95x · 和 9.00x；和局閒/莊退回）
function bacVal(cards) { let t = 0; for (const c of cards) t += c >= 10 ? 0 : c; return t % 10; }
function simBaccarat(N, seed) {
  const r = rng(seed); let pRet = 0, bRet = 0, tRet = 0;
  for (let i = 0; i < N; i++) {
    const deck = []; for (let d = 0; d < 8; d++) for (let s = 0; s < 4; s++) for (let v = 1; v <= 13; v++) deck.push(Math.min(v, 10));
    for (let a = deck.length - 1; a > 0; a--) { const j = Math.floor(r() * (a + 1)); [deck[a], deck[j]] = [deck[j], deck[a]]; }
    let p = 0; const draw = () => deck[p++];
    const pl = [draw(), draw()], bk = [draw(), draw()];
    const pv = bacVal(pl), bv = bacVal(bk);
    let third = null;
    if (pv < 8 && bv < 8) {
      if (pv <= 5) third = draw(), pl.push(third);
      const bDraw = third === null ? bv <= 5
        : bv <= 2 || (bv === 3 && third !== 8) || (bv === 4 && third >= 2 && third <= 7) || (bv === 5 && third >= 4 && third <= 7) || (bv === 6 && (third === 6 || third === 7));
      if (bDraw) bk.push(draw());
    }
    const fv = bacVal(pl), fb = bacVal(bk);
    if (fv === fb) { pRet += 1; bRet += 1; tRet += 9; }
    else if (fv > fb) { pRet += 2; }
    else { bRet += 1.95; }
  }
  return { p: pRet / N, b: bRet / N, t: tRet / N };
}
const bac = simBaccarat(200000, 1357);
console.log('百家樂 閒 EV=' + bac.p.toFixed(4) + 'x 莊 EV=' + bac.b.toFixed(4) + 'x 和 EV=' + bac.t.toFixed(4) + 'x（8 副牌標準表，20 萬局）');
check('百家樂閒', bac.p); check('百家樂莊', bac.b); check('百家樂和', bac.t);

// 紅狗：精確枚舉（52 張牌，兩張 + 第三張；對子/連牌退回；間隔 1→6.95 · 2→5.79 · 3→3.48 · 4+→2.32）
function simRedDog() {
  let ev = 0;
  for (let a = 1; a <= 13; a++) for (let sa = 0; sa < 4; sa++) for (let b = 1; b <= 13; b++) for (let sb = 0; sb < 4; sb++) {
    if (a === b && sa === sb) continue;
    const pa = 1 / (52 * 51);
    if (a === b || Math.abs(a - b) === 1) { ev += pa * 1; continue; }
    const lo = Math.min(a, b), hi = Math.max(a, b), spread = hi - lo - 1;
    const pay = spread === 1 ? 6.95 : spread === 2 ? 5.79 : spread === 3 ? 3.48 : 2.32;
    // 第三張：中間點數各 4 張，剩 50 張
    ev += pa * (spread * 4 / 50) * pay;
  }
  return ev;
}
const rdEV = simRedDog();
console.log('紅狗 EV=' + rdEV.toFixed(4) + 'x 莊家優勢=' + ((1 - rdEV) * 100).toFixed(2) + '%（精確枚舉）');
check('紅狗', rdEV);

// 骰寶：精確（大/小 1.98x、圍骰 35.64x、總和賠付 = 0.99/P）
const sicCounts = { 4: 3, 5: 6, 6: 10, 7: 15, 8: 21, 9: 25, 10: 27, 11: 27, 12: 25, 13: 21, 14: 15, 15: 10, 16: 6, 17: 3 };
let sicMax = 0.5 * 1.98;
sicMax = Math.max(sicMax, (6 / 216) * 35.64);
for (const t in sicCounts) { const p = sicCounts[t] / 216; const pay = Math.round((0.99 / p) * 100) / 100; sicMax = Math.max(sicMax, p * pay); }
console.log('骰寶 EV≤' + sicMax.toFixed(4) + 'x 莊家優勢≥' + ((1 - sicMax) * 100).toFixed(2) + '%（大/小、圍骰、總和取最大者；總和賠付四捨五入到 2 位）');
check('骰寶', sicMax);

// 基諾：精確超幾何（選 10、開 10；3→0.05 · 4→0.50 · 5→11 · 6→46 · 7→190 · 8→600 · 9→3000 · 10→10000）
const kenoPay = { 3: 0.05, 4: 0.5, 5: 11, 6: 46, 7: 190, 8: 600, 9: 3000, 10: 10000 };
let kenoEV = 0;
for (let k = 0; k <= 10; k++) kenoEV += (comb(10, k) * comb(30, 10 - k) / comb(40, 10)) * (kenoPay[k] || 0);
console.log('基諾 EV=' + kenoEV.toFixed(4) + 'x 莊家優勢=' + ((1 - kenoEV) * 100).toFixed(2) + '%（精確超幾何）');
check('基諾', kenoEV);

// 鑽石：精確 DP（7 顆、6 種；3→1.48 · 4→2.90 · 5→5.00 · 6→20 · 7→100）
function diamondEV() {
  // dp[n][maxCount distribution] via counts of each type: use multinomial DP over types
  let dist = new Map([[0, 1]]); // not enough; do full enumeration over 6^7 = 279936
  let ev = 0; const pay = { 3: 1.48, 4: 2.9, 5: 5, 6: 20, 7: 100 };
  const total = Math.pow(6, 7);
  for (let code = 0; code < total; code++) {
    let x = code; const cnt = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 7; i++) { cnt[x % 6]++; x = Math.floor(x / 6); }
    const m = Math.max(...cnt);
    ev += (pay[m] || 0) / total;
  }
  return ev;
}
const diaEV = diamondEV();
console.log('鑽石 EV=' + diaEV.toFixed(4) + 'x 莊家優勢=' + ((1 - diaEV) * 100).toFixed(2) + '%（精確枚舉 6^7）');
check('鑽石', diaEV);

// 輪盤：歐式單零標準賠付，期望值恆 36/37
console.log('輪盤 EV=' + (36 / 37).toFixed(4) + 'x 莊家優勢=' + ((1 - 36 / 37) * 100).toFixed(2) + '%（解析：歐式單零標準）');
check('輪盤', 36 / 37);

// 視訊撲克：Jacks or Better 9/6，參考策略蒙地卡羅 10 萬局（最佳策略標準 99.54%）
function vpEval(cards) {
  const ranks = cards.map((c) => c.rank).sort((a, b) => a - b);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const uniq = [...new Set(ranks)];
  const isSeq = uniq.length === 5 && (ranks[4] - ranks[0] === 4 || (ranks[0] === 1 && ranks[1] === 10 && ranks[4] === 13));
  const royal = isSeq && flush && ranks[0] === 1 && ranks[4] === 13;
  const counts = new Map(); ranks.forEach((x) => counts.set(x, (counts.get(x) || 0) + 1));
  const groups = [...counts.values()].sort((a, b) => b - a);
  if (royal) return 250;
  if (isSeq && flush) return 50;
  if (groups[0] === 4) return 25;
  if (groups[0] === 3 && groups[1] === 2) return 9;
  if (flush) return 6;
  if (isSeq) return 4;
  if (groups[0] === 3) return 3;
  if (groups[0] === 2 && groups[1] === 2) return 2;
  if (groups[0] === 2) { const pr = [...counts.entries()].find(([, v]) => v === 2)[0]; if (pr === 1 || pr >= 11) return 1; }
  return 0;
}
function vpHold(cards) {
  // 參考策略：可升級的賠付牌只留能升級的部分（三條留 3 張、兩對留 4 張、J+ 對留 2 張）；
  // 順子/同花/葫蘆/四條/同花順/皇家才全留。凍結整手會把三條、兩對鎖死，期望值只剩 0.85x。
  const ev = vpEval(cards);
  const counts = new Map(); cards.forEach((c) => counts.set(c.rank, (counts.get(c.rank) || 0) + 1));
  if (ev === 250 || ev === 50 || ev === 25 || ev === 9 || ev === 6 || ev === 4) return [true, true, true, true, true];
  if (ev === 3) { const t = [...counts.entries()].find(([, v]) => v === 3)[0]; return cards.map((c) => c.rank === t); }
  if (ev === 2) { const ps = [...counts.entries()].filter(([, v]) => v === 2).map(([k]) => k); return cards.map((c) => ps.includes(c.rank)); }
  if (ev === 1) { const pr = [...counts.entries()].find(([, v]) => v === 2)[0]; return cards.map((c) => c.rank === pr); }
  const royalRanks = new Set([1, 10, 11, 12, 13]);
  for (let s = 0; s < 4; s++) { const suited = cards.filter((c) => c.suit === s && royalRanks.has(c.rank)); if (suited.length >= 4) return cards.map((c) => suited.includes(c)); }
  const suits = new Map(); cards.forEach((c) => suits.set(c.suit, (suits.get(c.suit) || []).concat(c)));
  for (const [s, cs] of suits) {
    if (cs.length >= 4) {
      const rs = cs.map((c) => c.rank).sort((a, b) => a - b); const uniq = [...new Set(rs)];
      for (let i = 0; i + 3 < uniq.length; i++) { const seq = uniq.slice(i, i + 4); if (seq[3] - seq[0] === 3) return cards.map((c) => c.suit === s && seq.includes(c.rank)); }
      return cards.map((c) => c.suit === s);
    }
  }
  const pair = [...counts.entries()].find(([, v]) => v === 2);
  if (pair) return cards.map((c) => c.rank === pair[0]);
  const ranks = cards.map((c) => c.rank).sort((a, b) => a - b); const uniq = [...new Set(ranks)];
  for (let i = 0; i + 3 < uniq.length; i++) { const seq = uniq.slice(i, i + 4); if (seq[3] - seq[0] === 3) return cards.map((c) => seq.includes(c.rank)); }
  const high = cards.filter((c) => c.rank === 1 || c.rank >= 11);
  if (high.length >= 2) return cards.map((c) => c.rank === 1 || c.rank >= 11);
  if (high.length === 1) return cards.map((c) => c === high[0]);
  return [false, false, false, false, false];
}
function simVP(N, seed) {
  const r = rng(seed); let ret = 0;
  for (let i = 0; i < N; i++) {
    const deck = []; for (let s = 0; s < 4; s++) for (let v = 1; v <= 13; v++) deck.push({ rank: v, suit: s });
    for (let a = deck.length - 1; a > 0; a--) { const j = Math.floor(r() * (a + 1)); [deck[a], deck[j]] = [deck[j], deck[a]]; }
    let p = 0; const draw = () => deck[p++];
    const hand = [draw(), draw(), draw(), draw(), draw()];
    const hold = vpHold(hand);
    const nh = hand.map((c, k) => (hold[k] ? c : draw()));
    ret += vpEval(nh);
  }
  return ret / N;
}
const vpEV = simVP(100000, 2026);
console.log('視訊撲克 參考策略 EV=' + vpEV.toFixed(4) + 'x 莊家優勢=' + ((1 - vpEV) * 100).toFixed(2) + '%（10 萬局；最佳策略標準 99.54%，亂打只會更低）');
check('視訊撲克', vpEV);

// 老虎機：精確解析（每條線：P(連 k 個 s) = w_s^k × (1−w_s)，k<5；k=5 為 w_s^5；10 條線）
const SLOT_W = [0.3, 0.25, 0.18, 0.12, 0.08, 0.05, 0.02];
const SLOT_PAY = [[0.6, 2.41, 8.44], [0.6, 2.41, 8.44], [1.81, 4.82, 18.09], [3.62, 9.65, 36.18], [6.03, 18.09, 84.41], [18.09, 48.24, 192.94], [48.24, 192.94, 844.13]];
let slotEV = 0;
for (let s = 0; s < 7; s++) { const w = SLOT_W[s]; slotEV += Math.pow(w, 3) * (1 - w) * SLOT_PAY[s][0] + Math.pow(w, 4) * (1 - w) * SLOT_PAY[s][1] + Math.pow(w, 5) * SLOT_PAY[s][2]; }
slotEV *= 10;
console.log('老虎機 EV=' + slotEV.toFixed(4) + 'x 莊家優勢=' + ((1 - slotEV) * 100).toFixed(2) + '%（精確解析，10 條線）');
check('老虎機', slotEV);

const allMax = Math.max(bjBasic, dMax, mMax, pMax, 0.99, barsMax, wheelEV, abEV, dtEV, bac.p, bac.b, bac.t, rdEV, sicMax, kenoEV, diaEV, 36 / 37, vpEV, slotEV);
console.log('結論：25 款遊戲長期期望值全部 ≤' + allMax.toFixed(4) + 'x，莊家優勢 ≥' + ((1 - allMax) * 100).toFixed(2) + '%，不會虧錢。');
if (failed) { console.log('精算未過：有遊戲期望值 > 1.00x'); process.exitCode = 1; }
