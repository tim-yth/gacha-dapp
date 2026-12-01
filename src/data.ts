// 星匣 Gacha DApp — 共用資料與設定（前端唯一設定檔，機率 / 回購價只寫在這裡）
// 隨機抽選以 Chainlink VRF + Merkle Root 鎖池為準。

export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR';
export type Backing = 'virtual' | 'physical';

export interface GameCard {
  id: string;
  name: string;
  series: string;
  rarity: Rarity;
  /** 回購價（以 10 USDT一包計），開局金額按比例縮放 */
  buyback: number;
  /** 卡面徽章 key（見 components/card/emblems.ts） */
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
