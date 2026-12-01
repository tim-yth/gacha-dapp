// Coin flip (拋硬幣開卡): call heads or tails; a correct call pays 1.98x (RTP 99.00%).
// The coin lands from the round's float alone (< 0.5 = heads), independent of the call.
import type { GameEngine, RtpCase } from '../engine';
import { bad } from '../engine';

export type CoinSide = 'heads' | 'tails';

export const FLIP_MULT = 1.98;
export const COIN_LABEL: Record<CoinSide, string> = { heads: '正面', tails: '反面' };

export interface FlipParams {
  side: CoinSide;
}
export interface FlipView {
  side: CoinSide;
  result: CoinSide;
  win: boolean;
}

export const engine: GameEngine<FlipParams, FlipView, never, FlipView> = {
  id: 'flip',
  parseParams(raw) {
    const side = (raw as { side?: unknown } | null)?.side;
    if (side !== 'heads' && side !== 'tails') bad('請選正面或反面。');
    return { side };
  },
  start(rng, { side }) {
    const result: CoinSide = rng.next() < 0.5 ? 'heads' : 'tails';
    const win = result === side;
    const view: FlipView = { side, result, win };
    return {
      state: view,
      view,
      stakeUnits: 1,
      done: true,
      outcome: { payoutMult: win ? FLIP_MULT : 0, summary: `開出${COIN_LABEL[result]} · ${win ? '猜中' : '沒猜中'}` },
    };
  },
  maxPayoutMult() {
    return FLIP_MULT;
  },
};

export const rtpCases: RtpCase[] = [
  { label: '猜正面', params: { side: 'heads' }, expected: 0.99 },
  { label: '猜反面', params: { side: 'tails' }, expected: 0.99 },
];
