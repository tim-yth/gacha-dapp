// 星匣 Gacha DApp — 共用資料與設定（前端唯一設定檔，機率 / 回購價只寫在這裡）
// 試玩版：隨機為前端模擬；正式版改用 Chainlink VRF + Merkle Root 鎖池。

export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR';
export type Backing = 'virtual' | 'physical';

export interface GameCard {
  id: string;
  name: string;
  series: string;
  rarity: Rarity;
  /** 回購價（以 10 試玩幣一包計），開局金額按比例縮放 */
  buyback: number;
  symbol: string;
  gradient: string;
  backing: Backing;
  cert: string;
  remaining: number;
}

export const RARITY_META: Record<Rarity, { label: string; color: string; ring: string; glow: string }> = {
  N: { label: '普通', color: 'bg-stone-400', ring: 'ring-stone-300', glow: '' },
  R: { label: '稀有', color: 'bg-sky-500', ring: 'ring-sky-300', glow: '' },
  SR: { label: '超稀有', color: 'bg-violet-500', ring: 'ring-violet-300', glow: 'shadow-[0_0_24px_rgba(139,92,246,0.35)]' },
  SSR: { label: '雙倍 · 金', color: 'bg-amber-500', ring: 'ring-amber-300', glow: 'shadow-[0_0_28px_rgba(245,158,11,0.45)]' },
  UR: { label: '大獎 · 彩虹', color: 'bg-gradient-to-r from-pink-500 via-amber-400 to-sky-500', ring: 'ring-pink-300', glow: 'shadow-[0_0_36px_rgba(236,72,153,0.45)]' },
};

/** 計劃書第 4 章：10 元包、目標期望值 9（莊家優勢 10%） */
export const PAYOUT_TABLE = [
  { label: '歸零', prob: '40%', buyback: 0 },
  { label: '半價', prob: '20%', buyback: 5 },
  { label: '平手', prob: '20%', buyback: 10 },
  { label: '雙倍', prob: '15%', buyback: 20 },
  { label: '5 倍', prob: '4%', buyback: 50 },
  { label: '10 倍大獎', prob: '1%', buyback: 100 },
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

export const MOCK_MERKLE_ROOT = '0x9f2c…a41d';
export const MOCK_VRF_PREFIX = '0xVRF-';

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
  { id: 'c01', name: '晨曦龍', series: '星塵初版', rarity: 'UR', buyback: 100, symbol: '🐉', gradient: 'linear-gradient(135deg,#f472b6,#f59e0b,#38bdf8)', backing: 'virtual', cert: 'XJ-UR-001', remaining: 10 },
  { id: 'c02', name: '月光狐', series: '星塵初版', rarity: 'UR', buyback: 50, symbol: '🦊', gradient: 'linear-gradient(135deg,#a78bfa,#f472b6,#fbbf24)', backing: 'virtual', cert: 'XJ-UR-002', remaining: 40 },
  { id: 'c03', name: '金曜獅', series: '星塵初版', rarity: 'SSR', buyback: 20, symbol: '🦁', gradient: 'linear-gradient(135deg,#fbbf24,#f59e0b,#92400e)', backing: 'virtual', cert: 'XJ-SSR-011', remaining: 150 },
  { id: 'c04', name: '星海鯨', series: '星塵初版', rarity: 'SSR', buyback: 20, symbol: '🐋', gradient: 'linear-gradient(135deg,#38bdf8,#6366f1,#1e3a8a)', backing: 'virtual', cert: 'XJ-SSR-012', remaining: 148 },
  { id: 'c05', name: '焰羽鳳', series: '星塵初版', rarity: 'SSR', buyback: 18, symbol: '🔥', gradient: 'linear-gradient(135deg,#fb923c,#ef4444,#7c2d12)', backing: 'virtual', cert: 'XJ-SSR-013', remaining: 152 },
  { id: 'c06', name: '霜月兔', series: '星塵初版', rarity: 'SR', buyback: 10, symbol: '🐇', gradient: 'linear-gradient(135deg,#c4b5fd,#818cf8,#e0e7ff)', backing: 'virtual', cert: 'XJ-SR-021', remaining: 200 },
  { id: 'c07', name: '翠林鹿', series: '星塵初版', rarity: 'SR', buyback: 10, symbol: '🦌', gradient: 'linear-gradient(135deg,#86efac,#059669,#064e3b)', backing: 'virtual', cert: 'XJ-SR-022', remaining: 198 },
  { id: 'c08', name: '潮汐龜', series: '星塵初版', rarity: 'SR', buyback: 9, symbol: '🐢', gradient: 'linear-gradient(135deg,#7dd3fc,#0ea5e9,#164e63)', backing: 'virtual', cert: 'XJ-SR-023', remaining: 202 },
  { id: 'c09', name: '蜜語蜂', series: '星塵初版', rarity: 'R', buyback: 5, symbol: '🐝', gradient: 'linear-gradient(135deg,#fde047,#f59e0b,#78350f)', backing: 'virtual', cert: 'XJ-R-031', remaining: 200 },
  { id: 'c10', name: '夜行貓', series: '星塵初版', rarity: 'R', buyback: 5, symbol: '🐈', gradient: 'linear-gradient(135deg,#94a3b8,#475569,#0f172a)', backing: 'virtual', cert: 'XJ-R-032', remaining: 200 },
  { id: 'c11', name: '晨露蛙', series: '星塵初版', rarity: 'N', buyback: 2, symbol: '🐸', gradient: 'linear-gradient(135deg,#bbf7d0,#4ade80,#166534)', backing: 'virtual', cert: 'XJ-N-041', remaining: 400 },
  { id: 'c12', name: '沙漠狐', series: '星塵初版', rarity: 'N', buyback: 1, symbol: '🌵', gradient: 'linear-gradient(135deg,#fde68a,#d97706,#92400e)', backing: 'virtual', cert: 'XJ-N-042', remaining: 400 },
  { id: 'c13', name: '雲朵羊', series: '星塵初版', rarity: 'N', buyback: 0, symbol: '🐑', gradient: 'linear-gradient(135deg,#f1f5f9,#cbd5e1,#64748b)', backing: 'virtual', cert: 'XJ-N-043', remaining: 400 },
  { id: 'c14', name: '石頭蟹', series: '星塵初版', rarity: 'N', buyback: 0, symbol: '🦀', gradient: 'linear-gradient(135deg,#fca5a5,#dc2626,#7f1d1d)', backing: 'virtual', cert: 'XJ-N-044', remaining: 400 },
  { id: 'c15', name: '極光鹿', series: '極光系列', rarity: 'SSR', buyback: 22, symbol: '✨', gradient: 'linear-gradient(135deg,#5eead4,#22d3ee,#8b5cf6)', backing: 'physical', cert: 'XJ-SSR-051', remaining: 60 },
  { id: 'c16', name: '曜石龍', series: '極光系列', rarity: 'UR', buyback: 50, symbol: '💎', gradient: 'linear-gradient(135deg,#e2e8f0,#94a3b8,#0f172a)', backing: 'physical', cert: 'XJ-UR-052', remaining: 8 },
  { id: 'c17', name: '櫻花鶴', series: '極光系列', rarity: 'SR', buyback: 11, symbol: '🌸', gradient: 'linear-gradient(135deg,#fbcfe8,#f472b6,#9d174d)', backing: 'physical', cert: 'XJ-SR-053', remaining: 90 },
  { id: 'c18', name: '雷鳴鷹', series: '極光系列', rarity: 'R', buyback: 5, symbol: '🦅', gradient: 'linear-gradient(135deg,#fde047,#eab308,#422006)', backing: 'physical', cert: 'XJ-R-054', remaining: 120 },
  { id: 'c19', name: '雪原狼', series: '極光系列', rarity: 'SR', buyback: 10, symbol: '🐺', gradient: 'linear-gradient(135deg,#e0f2fe,#7dd3fc,#0c4a6e)', backing: 'physical', cert: 'XJ-SR-055', remaining: 95 },
  { id: 'c20', name: '珊瑚魚', series: '極光系列', rarity: 'N', buyback: 2, symbol: '🐠', gradient: 'linear-gradient(135deg,#fdba74,#f97316,#7c2d12)', backing: 'physical', cert: 'XJ-N-056', remaining: 300 },
];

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
