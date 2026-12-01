// 星匣 Gacha DApp — 共用資料與設定（前端唯一設定檔，機率 / 回購價只寫在這裡）
// 賠付模型（2026-12-01 方案 A 上線，見 README-DESIGN.md「賠付重設」）：
//   每一局遊戲先算出一個「遊戲倍率 m」，買回價 = 下注金額 × m，
//   卡片只是這個金額的收藏容器：依 m 選最接近的卡面，實際賣回金額
//   以 m 為準，不再分開隨機。所有遊戲期望值 m 均值 = 0.99x（莊家優勢 1%，
//   21 點基本策略 99.50%），賠付係數 0.99，對標正規賭場標準。

export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR';
export type Backing = 'virtual' | 'physical';

export interface GameCard {
  id: string;
  name: string;
  series: string;
  rarity: Rarity;
  /** 參考回購價（以 10 USDT 一包計，僅供卡池展示；實際賣回以該局倍率計） */
  buyback: number;
  /** 卡面插畫 key（見 components/card/CardArt.tsx） */
  symbol: string;
  /** 卡面插畫窗的低飽和色調（CSS background） */
  gradient: string;
  backing: Backing;
  cert: string;
  remaining: number;
}

/** 稀有度視覺：color = 色帶 / 徽章點色，ring = 卡框描邊，glow = 靜態微光（無循環動畫） */
export const RARITY_META: Record<Rarity, { label: string; color: string; ring: string; glow: string }> = {
  N: { label: '普通', color: '#8D93A8', ring: 'rgba(141,147,168,0.45)', glow: 'none' },
  R: { label: '稀有', color: '#7FA9C9', ring: 'rgba(127,169,201,0.5)', glow: 'none' },
  SR: { label: '超稀有', color: '#A79BD8', ring: 'rgba(167,155,216,0.5)', glow: '0 0 18px rgba(167,155,216,0.28)' },
  SSR: { label: '雙倍', color: '#E8C878', ring: 'rgba(232,200,120,0.7)', glow: '0 0 22px rgba(232,200,120,0.38)' },
  UR: { label: '大獎', color: '#F4E4B4', ring: 'rgba(244,228,180,0.8)', glow: '0 0 28px rgba(244,228,180,0.45)' },
};

/** 倍率 → 檔位（只決定卡面稀有度，不決定金額；金額 = 下注 × 倍率） */
export function tierForMult(m: number): Rarity {
  if (m >= 3) return 'UR';
  if (m >= 2) return 'SSR';
  if (m >= 1) return 'SR';
  if (m >= 0.5) return 'R';
  return 'N';
}

/** 賠付說明（10 元包，期望值 9.90 USDT）：倍率已含莊家優勢，見 README-DESIGN.md
 *  21 點是正規標準表：贏一律 2.00x（退回下注＋等額贏利），只有天生 Blackjack 付 2.50x（3:2）。
 *  機率是無腦跟到 17 的參考策略實測（約數）；基本策略的 RTP 約 99.50%。 */
export const PAYOUT_TABLE = [
  { label: '21 點 · 輸 / 爆牌', prob: '約 49%', buyback: 0 },
  { label: '21 點 · 平手', prob: '約 11%', buyback: 10 },
  { label: '21 點 · 贏 17–19 點', prob: '約 18%', buyback: 20 },
  { label: '21 點 · 20 點', prob: '約 13%', buyback: 20 },
  { label: '21 點 · 21 點（非天生）', prob: '約 6%', buyback: 20 },
  { label: '21 點 · Blackjack（天生）', prob: '約 5%', buyback: 25 },
  { label: '火箭 · 領取倍率', prob: '即領即得', buyback: -1 },
  { label: '骰子 · 達標', prob: '0.99 ÷ 勝率', buyback: -1 },
  { label: '挖礦 · 收手', prob: '0.99 ÷ 存活率', buyback: -1 },
  { label: '彈珠 · 落格倍率', prob: '已校準', buyback: -1 },
];

export const AMOUNTS = [5, 10, 25, 50, 100];

export interface ChainInfo {
  id: string;
  name: string;
  symbol: string;
  gas: string;
  payToken: string;
  live: boolean;
  note: string;
}

export const CHAINS: ChainInfo[] = [
  { id: 'bsc', name: 'BNB Smart Chain', symbol: 'BSC', gas: 'BNB', payToken: 'USDT (BEP-20)', live: true, note: '首發鏈 · 進 Binance Wallet 的路' },
  { id: 'polygon', name: 'Polygon', symbol: 'POL', gas: 'POL', payToken: 'USDT (Polygon)', live: false, note: 'Phase 3 · 實體卡軌' },
  { id: 'solana', name: 'Solana', symbol: 'SOL', gas: 'SOL', payToken: 'USDT (SPL)', live: false, note: 'Phase 3 · 獨立 Anchor 實作' },
  { id: 'ethereum', name: 'Ethereum', symbol: 'ETH', gas: 'ETH', payToken: 'USDT (ERC-20)', live: false, note: '只放高價池 · Gas 高' },
];

export function fakeHash(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return '0x' + (h >>> 0).toString(16).padStart(8, '0') + 'c41d9f2a7e58';
}

export function uid(prefix: string): string {
  return prefix + '-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
}

/** 原創自製卡（星塵系列），不使用任何受版權保護的 IP */
export const CARDS: GameCard[] = [
  { id: 'c01', name: '晨曦龍', series: '星塵初版', rarity: 'UR', buyback: 100, symbol: 'dawn-dragon', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(232,160,120,0.26), rgba(232,160,120,0) 68%)', backing: 'virtual', cert: 'XJ-UR-001', remaining: 10 },
  { id: 'c02', name: '月光狐', series: '星塵初版', rarity: 'UR', buyback: 50, symbol: 'moon-fox', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(190,180,230,0.26), rgba(190,180,230,0) 68%)', backing: 'virtual', cert: 'XJ-UR-002', remaining: 40 },
  { id: 'c03', name: '金曜獅', series: '星塵初版', rarity: 'SSR', buyback: 20, symbol: 'sol-lion', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(232,190,100,0.26), rgba(232,190,100,0) 68%)', backing: 'virtual', cert: 'XJ-SSR-011', remaining: 150 },
  { id: 'c04', name: '星海鯨', series: '星塵初版', rarity: 'SSR', buyback: 20, symbol: 'star-whale', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(100,170,200,0.26), rgba(100,170,200,0) 68%)', backing: 'virtual', cert: 'XJ-SSR-012', remaining: 148 },
  { id: 'c05', name: '焰羽鳳', series: '星塵初版', rarity: 'SSR', buyback: 18, symbol: 'ember-phoenix', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(230,120,90,0.26), rgba(230,120,90,0) 68%)', backing: 'virtual', cert: 'XJ-SSR-013', remaining: 152 },
  { id: 'c06', name: '霜月兔', series: '星塵初版', rarity: 'SR', buyback: 10, symbol: 'frost-hare', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(170,190,230,0.26), rgba(170,190,230,0) 68%)', backing: 'virtual', cert: 'XJ-SR-021', remaining: 200 },
  { id: 'c07', name: '翠林鹿', series: '星塵初版', rarity: 'SR', buyback: 10, symbol: 'grove-deer', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(110,180,140,0.26), rgba(110,180,140,0) 68%)', backing: 'virtual', cert: 'XJ-SR-022', remaining: 198 },
  { id: 'c08', name: '潮汐龜', series: '星塵初版', rarity: 'SR', buyback: 9, symbol: 'tide-turtle', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(90,160,190,0.26), rgba(90,160,190,0) 68%)', backing: 'virtual', cert: 'XJ-SR-023', remaining: 202 },
  { id: 'c09', name: '蜜語蜂', series: '星塵初版', rarity: 'R', buyback: 5, symbol: 'honey-bee', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(230,190,90,0.26), rgba(230,190,90,0) 68%)', backing: 'virtual', cert: 'XJ-R-031', remaining: 200 },
  { id: 'c10', name: '夜行貓', series: '星塵初版', rarity: 'R', buyback: 5, symbol: 'night-cat', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(140,150,185,0.26), rgba(140,150,185,0) 68%)', backing: 'virtual', cert: 'XJ-R-032', remaining: 200 },
  { id: 'c11', name: '晨露蛙', series: '星塵初版', rarity: 'N', buyback: 2, symbol: 'dew-frog', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(130,190,140,0.26), rgba(130,190,140,0) 68%)', backing: 'virtual', cert: 'XJ-N-041', remaining: 400 },
  { id: 'c12', name: '沙漠狐', series: '星塵初版', rarity: 'N', buyback: 1, symbol: 'sand-fox', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(220,170,110,0.26), rgba(220,170,110,0) 68%)', backing: 'virtual', cert: 'XJ-N-042', remaining: 400 },
  { id: 'c13', name: '雲朵羊', series: '星塵初版', rarity: 'N', buyback: 0, symbol: 'cloud-sheep', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(200,205,220,0.26), rgba(200,205,220,0) 68%)', backing: 'virtual', cert: 'XJ-N-043', remaining: 400 },
  { id: 'c14', name: '石頭蟹', series: '星塵初版', rarity: 'N', buyback: 0, symbol: 'stone-crab', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(200,120,110,0.26), rgba(200,120,110,0) 68%)', backing: 'virtual', cert: 'XJ-N-044', remaining: 400 },
  { id: 'c15', name: '極光鹿', series: '極光系列', rarity: 'SSR', buyback: 22, symbol: 'aurora-stag', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(110,200,180,0.26), rgba(110,200,180,0) 68%)', backing: 'physical', cert: 'XJ-SSR-051', remaining: 60 },
  { id: 'c16', name: '曜石龍', series: '極光系列', rarity: 'UR', buyback: 50, symbol: 'obsidian-dragon', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(170,180,205,0.26), rgba(170,180,205,0) 68%)', backing: 'physical', cert: 'XJ-UR-052', remaining: 8 },
  { id: 'c17', name: '櫻花鶴', series: '極光系列', rarity: 'SR', buyback: 11, symbol: 'sakura-crane', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(230,160,190,0.26), rgba(230,160,190,0) 68%)', backing: 'physical', cert: 'XJ-SR-053', remaining: 90 },
  { id: 'c18', name: '雷鳴鷹', series: '極光系列', rarity: 'R', buyback: 5, symbol: 'thunder-eagle', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(220,190,90,0.26), rgba(220,190,90,0) 68%)', backing: 'physical', cert: 'XJ-R-054', remaining: 120 },
  { id: 'c19', name: '雪原狼', series: '極光系列', rarity: 'SR', buyback: 10, symbol: 'snow-wolf', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(170,210,230,0.26), rgba(170,210,230,0) 68%)', backing: 'physical', cert: 'XJ-SR-055', remaining: 95 },
  { id: 'c20', name: '珊瑚魚', series: '極光系列', rarity: 'N', buyback: 2, symbol: 'coral-fish', gradient: 'radial-gradient(120% 90% at 50% 28%, rgba(230,140,100,0.26), rgba(230,140,100,0) 68%)', backing: 'physical', cert: 'XJ-N-056', remaining: 300 },
];

/** 依倍率選卡：取該檔位內、參考回購價最接近「目標金額（以 10 USDT 計）」的卡。
 *  卡只是容器，實際賣回金額 = 下注 × 倍率，不等於卡的參考價。 */
export function drawCardForMult(mult: number, amount: number): GameCard {
  const tier = tierForMult(mult);
  const target = (mult * amount) / (amount / 10); // = mult*10，以 10 USDT 計的目標參考價
  const pool = CARDS.filter((c) => c.rarity === tier);
  let best = pool[0];
  let bestD = Infinity;
  for (const c of pool) {
    const d = Math.abs(c.buyback - target);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

export function drawCardFromTier(rarity: Rarity): GameCard {
  const pool = CARDS.filter((c) => c.rarity === rarity);
  return pool[Math.floor(Math.random() * pool.length)];
}

export function tierForBuyback(buyback: number): Rarity {
  if (buyback >= 50) return 'UR';
  if (buyback >= 18) return 'SSR';
  if (buyback >= 9) return 'SR';
  if (buyback >= 5) return 'R';
  return 'N';
}

// ---- 彈珠：落格倍率表（以二項分布校準，期望值 0.99x） ----
// 基礎表 → 風險塑形（低：向 1 收斂；高：向兩端拉開）→ 夾在 [0.1, 20] →
// 以二項分布算期望 → 等比縮放到期望 0.99。最終期望 ≤ 0.99（夾取只會降低期望）。
const PLINKO_BASE: Record<number, number[]> = {
  8: [5.5, 2, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 2, 5.5],
  12: [10, 3, 1.6, 1.2, 1, 0.5, 0.3, 0.5, 1, 1.2, 1.6, 3, 10],
  16: [16, 5, 2, 1.4, 1.1, 1, 0.5, 0.3, 0.3, 0.3, 0.5, 1, 1.1, 1.4, 2, 5, 16],
};
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r * Math.pow(0.5, n);
}
export function plinkoTable(rows: 8 | 12 | 16, risk: 'low' | 'med' | 'high'): number[] {
  const base = PLINKO_BASE[rows];
  const f = risk === 'low' ? 0.5 : risk === 'high' ? 1.3 : 1;
  const shaped = base.map((v) => Math.min(20, Math.max(0.1, 1 + (v - 1) * f)));
  let e = 0;
  for (let k = 0; k <= rows; k++) e += binom(rows, k) * shaped[k];
  const s = 0.99 / e;
  return shaped.map((v) => Math.round(Math.min(20, v * s) * 100) / 100);
}

// ---- 挖礦：存活率精確組合數，倍率 = 0.99 / 存活率，上限 10x ----
export function minesMult(mines: number, cleared: number): number {
  const comb = (n: number, k: number): number => {
    if (k < 0 || k > n) return 0;
    let r = 1;
    for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
    return r;
  };
  const p = comb(25 - mines, cleared) / comb(25, cleared);
  return Math.min(10, Math.round((0.99 / p) * 100) / 100);
}

// ---- Crash 爆點：P(爆點 > x) = 0.99 / x（x≥1），上限 20x ----
// 任意時刻領取的期望值都是 0.99x，與領取時機無關。
export function crashPoint(): number {
  const u = Math.random();
  const c = 0.99 / Math.max(u, 0.0001);
  return Math.min(20, Math.round(c * 100) / 100);
}
