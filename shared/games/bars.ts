// Bar wheel — pick one bar; win its multiplier when the wheel stops on that bar.
// Legacy weights out of 10000: 2.06x 4800 · 4.13x 2400 · 8.25x 1200 · 16.50x 600 ·
// 33.00x 300 · 66.00x 150 · house (nobody wins) 550. RTP per pick 98.88%–99.12%.
// The wheel is drawn with every arc as wide as its chance (BARS_RING) and one
// float picks the resting point on the rim, so P(outcome) equals the legacy
// weights exactly and the pointer position shown is the actual result.
import type { GameEngine, RtpCase, Step } from '../engine';
import { bad } from '../engine';
import type { Rng } from '../fair';

export const BARS_OUT = [
  { key: 'x2', mult: 2.06, weight: 4800 },
  { key: 'x4', mult: 4.13, weight: 2400 },
  { key: 'x8', mult: 8.25, weight: 1200 },
  { key: 'x16', mult: 16.5, weight: 600 },
  { key: 'x32', mult: 33, weight: 300 },
  { key: 'x64', mult: 66, weight: 150 },
] as const;
export type BarsKey = (typeof BARS_OUT)[number]['key'];
export type BarsOutcome = BarsKey | 'house';
export const BARS_HOUSE_WEIGHT = 550;
export const BARS_TOTAL = 10000;

export const BARS_KEYS: readonly BarsKey[] = BARS_OUT.map((b) => b.key);

export function barsInfo(key: BarsKey): { key: BarsKey; mult: number; weight: number } {
  return BARS_OUT.find((b) => b.key === key)!;
}

/** Chance that the wheel stops on this outcome. */
export function barsChance(o: BarsOutcome): number {
  return (o === 'house' ? BARS_HOUSE_WEIGHT : barsInfo(o).weight) / BARS_TOTAL;
}

/** Arcs clockwise from the top, sizes in units of BARS_TOTAL (sum of each outcome = its weight). */
export const BARS_RING: readonly { outcome: BarsOutcome; units: number; start: number }[] = (() => {
  const between: BarsKey[] = ['x4', 'x8', 'x4', 'x16', 'x4', 'x8', 'x4', 'x32', 'x4', 'x8', 'x4', 'x16', 'x4', 'x8', 'x4'];
  const arcs: { outcome: BarsOutcome; units: number }[] = [];
  for (let i = 0; i < 16; i++) {
    arcs.push({ outcome: 'x2', units: 300 });
    if (i < between.length) arcs.push({ outcome: between[i], units: 300 });
  }
  arcs.push({ outcome: 'house', units: 275 }, { outcome: 'x64', units: 150 }, { outcome: 'house', units: 275 });
  let acc = 0;
  return arcs.map((a) => {
    const out = { ...a, start: acc };
    acc += a.units;
    return out;
  });
})();

export interface BarsParams {
  pick: BarsKey;
}

export interface BarsView {
  pick: BarsKey;
  landed: BarsOutcome;
  /** Index into BARS_RING. */
  arc: number;
  /** Where the pointer rests, as a fraction of a full turn from the top. */
  at: number;
  win: boolean;
  mult: number;
}

export function arcAt(u: number): number {
  for (let i = 0; i < BARS_RING.length; i++) if (u < BARS_RING[i].start + BARS_RING[i].units) return i;
  return BARS_RING.length - 1;
}

function parseParams(raw: unknown): BarsParams {
  const pick = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).pick : undefined;
  if (typeof pick === 'string' && (BARS_KEYS as readonly string[]).includes(pick)) return { pick: pick as BarsKey };
  return bad('請先選一段要押的倍率。');
}

export function settle(params: BarsParams, u: number): Step<BarsView, BarsView> {
  const arc = arcAt(u);
  const landed = BARS_RING[arc].outcome;
  const win = landed === params.pick;
  const mult = win ? barsInfo(params.pick).mult : 0;
  const view: BarsView = { pick: params.pick, landed, arc, at: u / BARS_TOTAL, win, mult };
  const where = landed === 'house' ? '莊家格' : ` ${barsInfo(landed).mult.toFixed(2)}x`;
  return {
    state: view,
    view,
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: mult, summary: `停在${where} · 押 ${barsInfo(params.pick).mult.toFixed(2)}x` },
  };
}

export const engine: GameEngine<BarsParams, BarsView, never, BarsView> = {
  id: 'bars',
  parseParams,
  start(rng: Rng, params: BarsParams) {
    return settle(params, rng.next() * BARS_TOTAL);
  },
  maxPayoutMult: (params) => barsInfo(params.pick).mult,
};

export const rtpCases: RtpCase[] = BARS_OUT.map((b) => ({
  label: `押 ${b.mult.toFixed(2)}x`,
  params: { pick: b.key },
  expected: (b.weight / BARS_TOTAL) * b.mult,
}));
