// Lucky wheel — the legacy 54 segments and odds: 0x 58.5% · 1.5x 31.5% · 2x 7% ·
// 5x 2.5% · 50x 0.5% (RTP 98.75%). The legacy picked a payout class, then one of
// that class's segments uniformly. Here every segment is drawn as wide as its
// chance (0x 26 · 1.5x 18 · 2x 21 · 5x 30 · 50x 6 units of 1200), and one float
// picks the resting point on the rim: P(segment) and P(multiplier) are exactly
// the legacy ones, and the pointer position shown is the actual result.
import type { GameEngine, RtpCase, Step } from '../engine';
import type { Rng } from '../fair';

export const WHEEL_SEGS: readonly number[] = [
  0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 2, 0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 2, 0, 1.5, 0, 1.5, 0, 1.5, 0,
  1.5, 0, 5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 2, 0, 1.5, 0, 1.5, 0, 1.5, 0, 1.5, 0, 2, 0, 1.5, 0, 50,
];

/** Rim units per segment by multiplier (out of WHEEL_UNITS). */
export const WHEEL_UNITS_BY_MULT: Readonly<Record<string, number>> = { '0': 26, '1.5': 18, '2': 21, '5': 30, '50': 6 };
export const WHEEL_UNITS = 1200;

/** Multipliers with their chance, for the paytable. */
export const WHEEL_ODDS: readonly { mult: number; chance: number; segments: number }[] = [0, 1.5, 2, 5, 50].map((mult) => {
  const segments = WHEEL_SEGS.filter((m) => m === mult).length;
  return { mult, segments, chance: (segments * WHEEL_UNITS_BY_MULT[String(mult)]) / WHEEL_UNITS };
});

/** Segment geometry as fractions of a full turn, clockwise from the start of segment 0. */
export const WHEEL_GEOMETRY: readonly { start: number; size: number; mult: number }[] = (() => {
  let acc = 0;
  return WHEEL_SEGS.map((mult) => {
    const units = WHEEL_UNITS_BY_MULT[String(mult)];
    const g = { start: acc / WHEEL_UNITS, size: units / WHEEL_UNITS, mult };
    acc += units;
    return g;
  });
})();

export interface WheelView {
  /** Index into WHEEL_SEGS. */
  segment: number;
  mult: number;
  /** Where the pointer rests, as a fraction of a full turn from the start of segment 0. */
  at: number;
}

/** Segment under a rim position u in [0, WHEEL_UNITS). */
export function segmentAt(u: number): number {
  let acc = 0;
  for (let i = 0; i < WHEEL_SEGS.length; i++) {
    acc += WHEEL_UNITS_BY_MULT[String(WHEEL_SEGS[i])];
    if (u < acc) return i;
  }
  return WHEEL_SEGS.length - 1;
}

export function settle(u: number): Step<WheelView, WheelView> {
  const segment = segmentAt(u);
  const mult = WHEEL_SEGS[segment];
  const view: WheelView = { segment, mult, at: u / WHEEL_UNITS };
  return {
    state: view,
    view,
    stakeUnits: 1,
    done: true,
    outcome: { payoutMult: mult, summary: `轉盤停在 ${mult.toFixed(2)}x` },
  };
}

export const engine: GameEngine<Record<string, never>, WheelView, never, WheelView> = {
  id: 'wheel',
  parseParams: () => ({}),
  start(rng: Rng) {
    return settle(rng.next() * WHEEL_UNITS);
  },
  maxPayoutMult: () => 50,
};

export const rtpCases: RtpCase[] = [{ label: '54 格轉盤', params: {}, expected: 0.9875 }];
