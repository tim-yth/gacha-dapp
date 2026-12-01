// Collectible cards. Every finished round mints one card; its buyback value is
// always bet × round multiplier — the card face only reflects how good the
// round was (rarity by multiplier, closest reference price within the tier).

export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR';
export type Backing = 'virtual' | 'physical';

export interface CardDef {
  id: string;
  name: string;
  series: string;
  rarity: Rarity;
  /** Reference buyback for a 10 USDT pack; display only (real value = bet × multiplier). */
  refBuyback: number;
  /** Card illustration. */
  art: string;
  backing: Backing;
  cert: string;
  supply: number;
}

export const RARITIES: Rarity[] = ['N', 'R', 'SR', 'SSR', 'UR'];

export const RARITY_LABEL: Record<Rarity, string> = {
  N: '普通',
  R: '稀有',
  SR: '超稀有',
  SSR: '雙倍',
  UR: '大獎',
};

/** Multiplier (payout ÷ total stake) → rarity tier. */
export function tierForMult(m: number): Rarity {
  if (m >= 3) return 'UR';
  if (m >= 2) return 'SSR';
  if (m >= 1) return 'SR';
  if (m >= 0.5) return 'R';
  return 'N';
}

function c(id: string, name: string, series: string, rarity: Rarity, refBuyback: number, backing: Backing, cert: string, supply: number): CardDef {
  return { id, name, series, rarity, refBuyback, art: `/assets/cards/${id}.svg`, backing, cert, supply };
}

export const CARDS: CardDef[] = [
  c('c01', '晨曦龍', '星塵初版', 'UR', 100, 'virtual', 'XJ-UR-001', 10),
  c('c02', '月光狐', '星塵初版', 'UR', 50, 'virtual', 'XJ-UR-002', 40),
  c('c03', '金曜獅', '星塵初版', 'SSR', 20, 'virtual', 'XJ-SSR-011', 150),
  c('c04', '星海鯨', '星塵初版', 'SSR', 20, 'virtual', 'XJ-SSR-012', 148),
  c('c05', '焰羽鳳', '星塵初版', 'SSR', 18, 'virtual', 'XJ-SSR-013', 152),
  c('c06', '霜月兔', '星塵初版', 'SR', 10, 'virtual', 'XJ-SR-021', 200),
  c('c07', '翠林鹿', '星塵初版', 'SR', 10, 'virtual', 'XJ-SR-022', 198),
  c('c08', '潮汐龜', '星塵初版', 'SR', 9, 'virtual', 'XJ-SR-023', 202),
  c('c09', '蜜語蜂', '星塵初版', 'R', 5, 'virtual', 'XJ-R-031', 200),
  c('c10', '夜行貓', '星塵初版', 'R', 5, 'virtual', 'XJ-R-032', 200),
  c('c11', '晨露蛙', '星塵初版', 'N', 2, 'virtual', 'XJ-N-041', 400),
  c('c12', '沙漠狐', '星塵初版', 'N', 1, 'virtual', 'XJ-N-042', 400),
  c('c13', '雲朵羊', '星塵初版', 'N', 0, 'virtual', 'XJ-N-043', 400),
  c('c14', '石頭蟹', '星塵初版', 'N', 0, 'virtual', 'XJ-N-044', 400),
  c('c15', '極光鹿', '極光系列', 'SSR', 22, 'physical', 'XJ-SSR-051', 60),
  c('c16', '曜石龍', '極光系列', 'UR', 50, 'physical', 'XJ-UR-052', 8),
  c('c17', '櫻花鶴', '極光系列', 'SR', 11, 'physical', 'XJ-SR-053', 90),
  c('c18', '雷鳴鷹', '極光系列', 'R', 5, 'physical', 'XJ-R-054', 120),
  c('c19', '雪原狼', '極光系列', 'SR', 10, 'physical', 'XJ-SR-055', 95),
  c('c20', '珊瑚魚', '極光系列', 'N', 2, 'physical', 'XJ-N-056', 300),
];

export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries(CARDS.map((x) => [x.id, x]));

/** Card face for a finished round: within the multiplier's tier, the card whose
 *  reference price (per 10 USDT) is closest to mult × 10. Deterministic. */
export function cardForMult(mult: number): CardDef {
  const tier = tierForMult(mult);
  const target = mult * 10;
  let best = CARDS.find((x) => x.rarity === tier)!;
  let bestD = Infinity;
  for (const x of CARDS) {
    if (x.rarity !== tier) continue;
    const d = Math.abs(x.refBuyback - target);
    if (d < bestD) {
      bestD = d;
      best = x;
    }
  }
  return best;
}
