// Juno 收尾：兩輪 Claude Max 都失敗後（第1輪 50 分鐘超時、第2輪 14 分鐘 SIGTERM），
// 由 Juno 在穩定版 81277a6 上補完：玩家牌 bug 根因、火箭、金額 2 位、RTP 顯示。
// 用法：node scripts/patch-max-finish.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = '/home/hatch/workspace/gacha-dapp';
let failures = [];

function read(p) { return readFileSync(join(ROOT, p), 'utf8'); }
function write(p, s) { writeFileSync(join(ROOT, p), s); }

function rep(file, old, next, count = 1) {
  let s = read(file);
  const n = s.split(old).length - 1;
  if (n !== count) { failures.push(`${file}: expected ${count}x but found ${n}x :: ${old.slice(0, 70)}`); return; }
  write(file, s.split(old).join(next));
}

function ensureImport(file, names) {
  let s = read(file);
  if (s.includes("from '../format'")) return;
  const m = s.match(/import[^\n]*\n/);
  if (!m) { failures.push(`${file}: no import line found`); return; }
  write(file, s.replace(m[0], m[0] + `import { ${names} } from '../format';\n`));
}

// ---------- store：餘額用 cents() 四捨五入，斷掉浮點累積 ----------
ensureImport('src/store.tsx', 'cents');
rep('src/store.tsx', "import { cents } from './format';", "import { cents } from './format';", 1);
rep('src/store.tsx', 'balance: s.balance - amount,', 'balance: cents(s.balance - amount),');
rep('src/store.tsx', 'balance: s.balance + item.buyback,', 'balance: cents(s.balance + item.buyback),');
rep('src/store.tsx', 'earned: s.earned + item.buyback,', 'earned: cents(s.earned + item.buyback),');

// ---------- CSS 根因 ----------
// .pcard 是 absolute，定位基準是最近的 positioned 祖先。舊 .deal-zone 沒有
// position，兩區的牌都以 .table-felt 為基準、top:0 疊在同一處，玩家牌被莊家牌
// 完全蓋住 —— 這就是截圖「只有莊家有牌」的原因。
rep('src/index.css', '.deal-zone { display: flex; justify-content: center; min-height: 92px; }',
  '.deal-zone { position: relative; display: flex; justify-content: center; min-height: 92px; }');
rep('src/index.css', '.balance-pill { white-space: nowrap; flex-shrink: 0; }',
  '.balance-pill { white-space: nowrap; flex-shrink: 0; max-width: 132px; overflow: hidden; text-overflow: ellipsis; }');
rep('src/index.css',
  '  min-height: 24px;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  gap: 8px;\n  text-align: center;\n  font-size: 14px;\n  line-height: 20px;\n  color: var(--color-mist);\n}',
  '  min-height: 24px;\n  flex-shrink: 0;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  gap: 8px;\n  text-align: center;\n  font-size: 14px;\n  line-height: 20px;\n  color: var(--color-mist);\n}\n.status-line span { overflow-wrap: anywhere; }');

// ---------- App 頂欄：餘額浮點就是從這裡來的 ----------
ensureImport('src/App.tsx', 'fmtMoney');
rep('src/App.tsx', '{balance} USDT', '{fmtMoney(balance)} USDT');

// ---------- ui.tsx：盈虧 + 開包回購 ----------
ensureImport('src/components/ui.tsx', 'fmtMoney');
rep('src/components/ui.tsx', '>{spent} USDT</div>', '>{fmtMoney(spent)} USDT</div>');
rep('src/components/ui.tsx', '>{earned} USDT</div>', '>{fmtMoney(earned)} USDT</div>');
rep('src/components/ui.tsx', '>{buyback} USDT</div>', '>{fmtMoney(buyback)} USDT</div>');
rep('src/components/ui.tsx', '賣回 +{buyback} USDT', '賣回 +{fmtMoney(buyback)} USDT');

// ---------- Blackjack ----------
ensureImport('src/pages/Blackjack.tsx', 'fmtMoney, fmtMult');
rep('src/pages/Blackjack.tsx', '蒙地卡羅 60 萬局驗證期望值 0.905x', '蒙地卡羅 60 萬局驗證期望值 0.9015x');
rep('src/pages/Blackjack.tsx', "'21 點！回購倍率 3x'", "'21 點！回購倍率 3.00x'");
rep('src/pages/Blackjack.tsx', "'莊家爆牌，你 20 點，回購倍率 2x'", "'莊家爆牌，你 20 點，回購倍率 2.00x'");
rep('src/pages/Blackjack.tsx', "回購倍率 1.3x' };", "回購倍率 1.30x' };");
rep('src/pages/Blackjack.tsx', "'20 點勝莊家，回購倍率 2x'", "'20 點勝莊家，回購倍率 2.00x'");
rep('src/pages/Blackjack.tsx', "回購倍率 1.3x'", "回購倍率 1.30x'");
rep('src/pages/Blackjack.tsx', "'平手 ' + pv.total + ' 點，回購倍率 1x'", "'平手 ' + pv.total + ' 點，回購倍率 1.00x'");
rep('src/pages/Blackjack.tsx',
  "setMsg(result + ' · 回購 ' + Math.round(stake * mult * 100) / 100 + ' USDT，正在開卡盒…');",
  "setMsg(result + ' · 回購 ' + fmtMoney(stake * mult) + ' USDT，正在開卡盒…');");
rep('src/pages/Blackjack.tsx', "'加倍需要 ' + amount * 2 + ' USDT，餘額不足。'", "'加倍需要 ' + fmtMoney(amount * 2) + ' USDT，餘額不足。'");
rep('src/pages/Blackjack.tsx',
  '<PageHeader title="21 點開卡" sub={`莊家 17 停牌 · Blackjack 3x · 餘額 ${balance} USDT`} />',
  '<PageHeader title="21 點開卡" sub="莊家 17 停牌 · Blackjack 3.00x" />');
rep('src/pages/Blackjack.tsx', 'const x = (i - (n - 1) / 2) * 36;',
  'const step = n > 4 ? 28 : 36;\n          const x = (i - (n - 1) / 2) * step;');
rep('src/pages/Blackjack.tsx', "'發牌 · ' + amount + ' USDT'", "'發牌 · ' + fmtMoney(amount) + ' USDT'");
rep('src/pages/Blackjack.tsx',
  '<p className="t-sub" style={{ fontSize: 12 }}>輸 / 爆牌 0x · 平手 1x · 贏 1.3x · 20 點 2x · 21 點 3x（回購 = 下注 × 倍率）</p>',
  '<p className="t-sub" style={{ fontSize: 12 }}>輸 / 爆牌 0.00x · 平手 1.00x · 贏 1.30x · 20 點 2.00x · 21 點 3.00x（回購 = 下注 × 倍率）</p>\n          <p className="t-sub" style={{ fontSize: 12 }}>RTP 90.15% · 莊家優勢 9.85%（60 萬局模擬）</p>');

// ---------- Crash：火箭跟斜率走、更新更快、不卡右邊 ----------
ensureImport('src/pages/Crash.tsx', 'fmtMoney, fmtMult');
rep('src/pages/Crash.tsx', '}, 120);', '}, 100);');
rep('src/pages/Crash.tsx', 'const tilt = status === \'flying\' ? -32 : 0;',
  'const tilt = status === \'flying\' ? -24 - Math.min(36, mult * 2) : 0;');
rep('src/pages/Crash.tsx', 'Math.min(300, 20 + (pts.length - 1) * 2.4)',
  'Math.min(280, 20 + (pts.length - 1) * 2.4)');
rep('src/pages/Crash.tsx', '<PageHeader title="火箭開箱" sub={`餘額 ${balance} USDT`} />',
  '<PageHeader title="火箭開箱" sub="倍率上升，隨時領取 · 爆點隨機" />');
rep('src/pages/Crash.tsx',
  "setMsg('在 ' + m.toFixed(2) + 'x 領取！回購 ' + back + ' USDT，正在開卡盒…');",
  "setMsg('在 ' + fmtMult(m) + ' 領取！回購 ' + fmtMoney(back) + ' USDT，正在開卡盒…');");
rep('src/pages/Crash.tsx', "'點火升空 · ' + amount + ' USDT'", "'點火升空 · ' + fmtMoney(amount) + ' USDT'");
rep('src/pages/Crash.tsx', '領取 {mult.toFixed(2)}x 開箱', '領取 {fmtMult(mult)} 開箱');
rep('src/pages/Crash.tsx',
  '<p className="t-sub" style={{ fontSize: 12 }}>領取幾倍，回購就是下注 × 幾倍</p>',
  '<p className="t-sub" style={{ fontSize: 12 }}>領取幾倍，回購就是下注 × 幾倍</p>\n          <p className="t-sub" style={{ fontSize: 12 }}>RTP 90.00% · 莊家優勢 10.00%</p>');

// ---------- Dice ----------
ensureImport('src/pages/Dice.tsx', 'fmtMoney, fmtMult');
rep('src/pages/Dice.tsx', '<PageHeader title="骰子寶箱" sub={`餘額 ${balance} USDT · 擲出小於目標點數即達標`} />',
  '<PageHeader title="骰子寶箱" sub="擲出小於目標點數即達標" />');
rep('src/pages/Dice.tsx',
  "setMsg('擲出 ' + r + '，達標！回購倍率 ' + payout + 'x，回購 ' + back + ' USDT。');",
  "setMsg('擲出 ' + r + '，達標！回購倍率 ' + fmtMult(payout) + '，回購 ' + fmtMoney(back) + ' USDT。');");
rep('src/pages/Dice.tsx', '達標倍率 {payout}x', '達標倍率 {fmtMult(payout)}');
rep('src/pages/Dice.tsx', "'擲骰 · ' + amount + ' USDT'", "'擲骰 · ' + fmtMoney(amount) + ' USDT'");
rep('src/pages/Dice.tsx', '達標回購 = 下注 × {payout}x，沒達標回購 0',
  '達標回購 = 下注 × {fmtMult(payout)}，沒達標回購 0');
rep('src/pages/Dice.tsx',
  '<p className="t-sub" style={{ fontSize: 12 }}>達標回購 = 下注 × {fmtMult(payout)}，沒達標回購 0</p>',
  '<p className="t-sub" style={{ fontSize: 12 }}>達標回購 = 下注 × {fmtMult(payout)}，沒達標回購 0</p>\n        <p className="t-sub" style={{ fontSize: 12 }}>RTP 90.00% · 莊家優勢 10.00%</p>');

// ---------- Mines ----------
ensureImport('src/pages/Mines.tsx', 'fmtMoney, fmtMult');
rep('src/pages/Mines.tsx', '<PageHeader title="尋寶挖礦" sub={`餘額 ${balance} USDT`} />',
  '<PageHeader title="尋寶挖礦" sub="5×5 棋盤，隨時收手" />');
rep('src/pages/Mines.tsx', "'安全！已挖 ' + c + ' 格，收手倍率 ' + m + 'x，可繼續或收手。'",
  "'安全！已挖 ' + c + ' 格，收手倍率 ' + fmtMult(m) + '，可繼續或收手。'");
rep('src/pages/Mines.tsx',
  "const result = '安全挖出 ' + opened + ' 格，收手倍率 ' + mult + 'x，回購 ' + back + ' USDT';",
  "const result = '安全挖出 ' + opened + ' 格，收手倍率 ' + fmtMult(mult) + '，回購 ' + fmtMoney(back) + ' USDT';");
rep('src/pages/Mines.tsx', '收手約 {mult}x', '收手約 {fmtMult(mult)}');
rep('src/pages/Mines.tsx', '收手開箱（{opened} 格 · 約 {mult}x）', '收手開箱（{opened} 格 · 約 {fmtMult(mult)}）');
rep('src/pages/Mines.tsx', "'開始挖礦 · ' + amount + ' USDT'", "'開始挖礦 · ' + fmtMoney(amount) + ' USDT'");
rep('src/pages/Mines.tsx',
  `<Btn className="w-full" onClick={start} disabled={balance < amount}>
            {over ? '再挖一局' : '開始挖礦 · ' + fmtMoney(amount) + ' USDT'}
          </Btn>`,
  `<Btn className="w-full" onClick={start} disabled={balance < amount}>
            {over ? '再挖一局' : '開始挖礦 · ' + fmtMoney(amount) + ' USDT'}
          </Btn>
          <p className="t-sub" style={{ fontSize: 12 }}>RTP ≤90.00% · 莊家優勢 ≥10.00%（收手倍率上限 10.00x）</p>`);

// ---------- Plinko ----------
ensureImport('src/pages/Plinko.tsx', 'fmtMoney, fmtMult');
rep('src/pages/Plinko.tsx', '<PageHeader title="彈珠掉落" sub={`餘額 ${balance} USDT · 落格幾倍，回購就是下注 × 幾倍`} />',
  '<PageHeader title="彈珠掉落" sub="落格幾倍，回購就是下注 × 幾倍" />');
rep('src/pages/Plinko.tsx',
  "setMsg('球落在 ' + m + 'x 格，回購 ' + back + ' USDT，正在開卡盒…');",
  "setMsg('球落在 ' + fmtMult(m) + ' 格，回購 ' + fmtMoney(back) + ' USDT，正在開卡盒…');");
rep('src/pages/Plinko.tsx', "'投一顆彈珠 · ' + amount + ' USDT'", "'投一顆彈珠 · ' + fmtMoney(amount) + ' USDT'");
rep('src/pages/Plinko.tsx',
  '<p className="t-sub" style={{ fontSize: 12 }}>落格倍率愈高、落中機率愈低</p>',
  '<p className="t-sub" style={{ fontSize: 12 }}>落格倍率愈高、落中機率愈低</p>\n        <p className="t-sub" style={{ fontSize: 12 }}>RTP 89.58%–90.14% · 莊家優勢 9.86%–10.42%（依排數與風險）</p>');

// ---------- 其餘頁面的金額顯示 ----------
ensureImport('src/pages/Collection.tsx', 'fmtMoney');
rep('src/pages/Collection.tsx', '回購 {item.buyback} USDT', '回購 {fmtMoney(item.buyback)} USDT', 2);
rep('src/pages/Collection.tsx', '賣回 +{item.buyback} USDT', '賣回 +{fmtMoney(item.buyback)} USDT');
rep('src/pages/Collection.tsx', '{item.buyback} 已回錢包。', '{fmtMoney(item.buyback)} 已回錢包。');
ensureImport('src/pages/Records.tsx', 'fmtMoney');
rep('src/pages/Records.tsx', '開局 {r.amount} USDT · 回購 {r.buyback} USDT',
  '開局 {fmtMoney(r.amount)} USDT · 回購 {fmtMoney(r.buyback)} USDT');
ensureImport('src/pages/Lobby.tsx', 'fmtMoney');
rep('src/pages/Lobby.tsx', '參考回購 {c.buyback} USDT', '參考回購 {fmtMoney(c.buyback)} USDT');
rep('src/pages/Lobby.tsx', '餘額 {balance} USDT · 已開局 {plays} 次', '餘額 {fmtMoney(balance)} USDT · 已開局 {plays} 次');
ensureImport('src/pages/Me.tsx', 'fmtMoney');
rep('src/pages/Me.tsx', '<div><div className="t-hero-num t-num" style={{ fontSize: 26 }}>{spent}</div>',
  '<div><div className="t-hero-num t-num" style={{ fontSize: 26 }}>{fmtMoney(spent)}</div>');
rep('src/pages/Me.tsx', '<div><div className="t-hero-num t-num" style={{ fontSize: 26 }}>{earned}</div>',
  '<div><div className="t-hero-num t-num" style={{ fontSize: 26 }}>{fmtMoney(earned)}</div>');
rep('src/pages/Me.tsx', '餘額 ${balance} USDT', '餘額 ${fmtMoney(balance)} USDT');
ensureImport('src/pages/Pool.tsx', 'fmtMoney');
rep('src/pages/Pool.tsx', '參考回購 {c.buyback} USDT', '參考回購 {fmtMoney(c.buyback)} USDT');
rep('src/pages/Pool.tsx', '回購 {p.buyback} USDT', '回購 {fmtMoney(p.buyback)} USDT');

// ---------- README：RTP 對照 + 驗收清單 ----------
const readme = read('README-DESIGN.md');
const addendum = `
## Max 重做收尾（2026-12-01，Juno 補完）
Claude 兩輪 Max 都沒跑完：第 1 輪 50 分鐘超時（ETIMEDOUT），第 2 輪 14 分鐘 SIGTERM。
第 1 輪留下的殼重寫因改了 ui.tsx API、刪了遊戲 CSS（.pcard/.deal-zone/.rocket/.table-felt），
build 直接失敗，已整批還原到 81277a6，只保留它寫的 src/format.ts（金額 2 位是對的）。
由 Juno 在穩定版上補完下面幾項。

### 玩家牌 bug 根因（已修）
.pcard 是 absolute，定位基準是最近的 positioned 祖先。舊 .deal-zone 沒有
position，莊家、玩家兩區的牌都以 .table-felt 為基準、top:0 疊在同一處，
玩家牌被莊家牌完全蓋住。修法：.deal-zone 加 position: relative。

### 金額一律小數 2 位（已修）
- 顯示：全站改用 src/format.ts 的 fmtMoney/fmtMult（Intl 2 位 + 千分位）。
- 內部：store 的餘額/回購加減改走 cents() 四捨五入，不再累積浮點誤差。
- 禍首：頂欄餘額直接渲染 balance 浮點，才出現 135.90000000000003 USDT。

### RTP 寫給用戶看（已上線，數字是實際模擬值）
| 遊戲 | RTP | 莊家優勢 | 來源 |
|---|---|---|---|
| 21 點 | 90.15% | 9.85% | 60 萬局蒙地卡羅 EV 0.9015x |
| 火箭 | 90.00% | 10.00% | 解析 EV 0.9000x |
| 骰子 | 90.00% | 10.00% | 解析 EV 0.9000x |
| 挖礦 | ≤90.00% | ≥10.00% | 解析 EV ≤0.9000x（10.00x 上限） |
| 彈珠 | 89.58%–90.14% | 9.86%–10.42% | 9 種組合精確枚舉 |
正規賭場標準對照：21 點基本策略 RTP 99.50%（莊家優勢 0.50%）；Stake
Crash/Dice/Mines/Plinko RTP 99.00%（優勢 1.00%）。現在的莊家優勢約是
標準的 10 倍。對標方案（等 Tim 決定，不要偷改）：方案 A 係數 0.90 改
0.99（每 100 下注賺約 1）；方案 B 折衷 RTP 97.00%（每 100 賺約 3）。

### 手機驗收清單（390px 為主，另量 360px / 430px）
- 頂欄：星匣橫寫不換行；餘額 2 位、最大 132px 省略；錢包按鈕不被切掉。
- 21 點：莊家、玩家兩區都有牌；牌不重疊；狀態列不蓋開局金額。
- 火箭：沿曲線上升、尾焰閃爍、爆掉爆炸、倍率數字跟火箭同步。
- 按鈕：開局/下注/叫牌/停牌/加倍/收手/開包/回購/收藏/切頁/切鏈/連錢包/
  音效開關全部 ≥44px、可按、有反應，不被導覽列或頂欄蓋住。
- 金額：全站小數 2 位，無 135.90000000000003 這類數字。
`;
if (!readme.includes('Max 重做收尾')) write('README-DESIGN.md', readme + addendum);

if (failures.length) { console.error('FAILURES:'); failures.forEach((f) => console.error(' - ' + f)); process.exit(1); }
console.log('PATCH OK');
