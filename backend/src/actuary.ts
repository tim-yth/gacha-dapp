// 精算器（計劃書第 4–5 章）：純函數，可單元測試，不碰 DB、不碰鏈。
export interface TierInput {
  label: string;
  prob: number; // 0–1，全部加總必須 = 1
  buyback: number; // 回購價（USDT）
}

export interface ActuaryResult {
  ev: number;
  houseEdge: number; // (packPrice - ev) / packPrice
  warnings: string[];
  ok: boolean;
}

/** 依賠付表算 EV 與莊家優勢 */
export function calcEV(packPrice: number, tiers: TierInput[]): ActuaryResult {
  const warnings: string[] = [];
  const probSum = tiers.reduce((s, t) => s + t.prob, 0);
  if (Math.abs(probSum - 1) > 0.001) warnings.push(`機率加總 ${probSum} ≠ 1`);
  if (packPrice <= 0) warnings.push('包價必須 > 0');
  for (const t of tiers) {
    if (t.prob < 0 || t.buyback < 0) warnings.push(`${t.label} 有負數`);
  }
  const ev = tiers.reduce((s, t) => s + t.prob * t.buyback, 0);
  const houseEdge = packPrice > 0 ? (packPrice - ev) / packPrice : 0;
  if (houseEdge < 0) warnings.push('期望值高於包價，平台會虧錢');
  if (houseEdge > 0.25) warnings.push('莊家優勢超過 25%，檢查賠付表');
  return { ev: Math.round(ev * 10000) / 10000, houseEdge: Math.round(houseEdge * 10000) / 10000, warnings, ok: warnings.length === 0 };
}

/** 庫存檢查：任一檔位備卡不足就禁止開賣 */
export function stockCheck(
  tiers: TierInput[],
  stock: Record<string, number>,
  packsToSell: number,
): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  for (const t of tiers) {
    const need = Math.ceil(t.prob * packsToSell);
    const have = stock[t.label] ?? 0;
    if (have < need) missing.push(`${t.label} 需 ${need} 張，僅 ${have} 張`);
  }
  return { ok: missing.length === 0, missing };
}

/** 計劃書第 4 章範例：10 元包、目標 EV 9 */
export const DEFAULT_TIERS: TierInput[] = [
  { label: '歸零', prob: 0.4, buyback: 0 },
  { label: '半價', prob: 0.2, buyback: 5 },
  { label: '平手', prob: 0.2, buyback: 10 },
  { label: '雙倍', prob: 0.15, buyback: 20 },
  { label: '5倍', prob: 0.04, buyback: 50 },
  { label: '10倍大獎', prob: 0.01, buyback: 100 },
];
