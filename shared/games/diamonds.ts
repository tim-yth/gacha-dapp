// Diamonds — 7 gems, each one of 6 kinds with equal chance. Pays by the largest
// group of one kind: 3 → 1.48x · 4 → 2.90x · 5 → 5.00x · 6 → 20.00x · 7 → 100.00x.
// Exact RTP 98.93% (enumeration of all 6^7 deals, see tests).
import type { GameEngine, RtpCase, Step } from '../engine';
import type { Rng } from '../fair';

export const GEM_KINDS = 6;
export const GEM_COUNT = 7;
export const GEM_NAMES: readonly string[] = ['紅寶石', '藍寶石', '綠寶石', '黃寶石', '紫水晶', '白鑽'];
export const DIAMOND_PAY: Readonly<Record<number, number>> = { 3: 1.48, 4: 2.9, 5: 5, 6: 20, 7: 100 };

export interface DiamondsView {
  /** Gem kind (0–5) of each of the 7 positions, in deal order. */
  gems: number[];
  /** Size of the largest group of one kind. */
  best: number;
  /** Kinds that make the largest group (empty when best < 3). */
  topKinds: number[];
  /** Positions of the paying gems (empty when nothing pays). */
  matched: number[];
  mult: number;
}

export function diamondsPay(best: number): number {
  return DIAMOND_PAY[best] ?? 0;
}

const fact = (n: number): number => (n <= 1 ? 1 : n * fact(n - 1));

/** Deals (out of 6^7) where no kind appears more than k times: 7! · [x^7] (Σ_{j≤k} x^j/j!)^6. */
function dealsWithMaxAtMost(k: number): number {
  const base = Array.from({ length: Math.min(k, GEM_COUNT) + 1 }, (_, j) => 1 / fact(j));
  let poly = [1];
  for (let t = 0; t < GEM_KINDS; t++) {
    const next = new Array<number>(GEM_COUNT + 1).fill(0);
    poly.forEach((a, i) => base.forEach((b, j) => {
      if (i + j <= GEM_COUNT) next[i + j] += a * b;
    }));
    poly = next;
  }
  return Math.round(poly[GEM_COUNT] * fact(GEM_COUNT));
}

/** Chance the largest group is exactly k (k = 1…7). */
export const DIAMOND_ODDS: Readonly<Record<number, number>> = Object.fromEntries(
  [1, 2, 3, 4, 5, 6, 7].map((k) => [k, (dealsWithMaxAtMost(k) - dealsWithMaxAtMost(k - 1)) / GEM_KINDS ** GEM_COUNT]),
);

export function evaluateGems(gems: readonly number[]): Omit<DiamondsView, 'gems'> {
  const counts = new Array<number>(GEM_KINDS).fill(0);
  for (const g of gems) counts[g]++;
  const best = Math.max(...counts);
  const mult = diamondsPay(best);
  const topKinds = mult > 0 ? counts.flatMap((c, k) => (c === best ? [k] : [])) : [];
  const matched = mult > 0 ? gems.flatMap((g, i) => (topKinds.includes(g) ? [i] : [])) : [];
  return { best, topKinds, matched, mult };
}

export function settle(gems: number[]): Step<DiamondsView, DiamondsView> {
  const view: DiamondsView = { gems, ...evaluateGems(gems) };
  const summary = view.mult > 0 ? `${GEM_NAMES[view.topKinds[0]]} ${view.best} 顆` : `最多 ${view.best} 顆相同`;
  return { state: view, view, stakeUnits: 1, done: true, outcome: { payoutMult: view.mult, summary } };
}

export const engine: GameEngine<Record<string, never>, DiamondsView, never, DiamondsView> = {
  id: 'diamonds',
  parseParams: () => ({}),
  start(rng: Rng) {
    const gems: number[] = [];
    for (let i = 0; i < GEM_COUNT; i++) gems.push(rng.int(GEM_KINDS));
    return settle(gems);
  },
  maxPayoutMult: () => DIAMOND_PAY[7],
};

export const rtpCases: RtpCase[] = [{ label: '發 7 顆', params: {}, expected: 0.98929 }];
