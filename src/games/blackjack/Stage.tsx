// 21 點開卡 — table: dealer on top, you at the bottom, deck at the top right.
import type { CSSProperties, ReactElement } from 'react';
import { CardSpot, DealArea, Hand, ResultBadge, Shoe, TablePrint, TotalChip } from '../_cards';
import type { HandSlot, ResultTone, TotalChipProps } from '../_cards';
import './blackjack.css';

export interface BjTable {
  dealer: HandSlot[];
  player: HandSlot[];
  dealerTotal: string | null;
  playerTotal: string | null;
  playerTone: TotalChipProps['tone'];
  dealerTone: TotalChipProps['tone'];
  result: { mult: number; title: string; tone: ResultTone } | null;
  /** Old cards fading away before a new deal. */
  clearing: boolean;
}

export const EMPTY_TABLE: BjTable = {
  dealer: [],
  player: [],
  dealerTotal: null,
  playerTotal: null,
  playerTone: 'neutral',
  dealerTone: 'neutral',
  result: null,
  clearing: false,
};

export function BlackjackStage({ table }: { table: BjTable }): ReactElement {
  const { dealer, player, result } = table;
  return (
    <DealArea className="bj" style={{ '--card-w': 'min(21.5cqw, 21cqh)' } as CSSProperties}>
      <Shoe style={{ right: '6cqw', top: '5cqh' }} />
      <div className="bj-zone bj-dealer" data-clearing={table.clearing ? '' : undefined}>
        <TotalChip label="莊家" value={table.dealerTotal} tone={table.dealerTone} />
        {dealer.length ? (
          <Hand slots={dealer} label="莊家的牌" maxWidth="70cqw" />
        ) : (
          <div className="bj-spots">
            <CardSpot />
            <CardSpot />
          </div>
        )}
      </div>
      <div className="bj-mid">
        {result ? (
          <ResultBadge key={`${result.mult}-${result.title}`} mult={result.mult} title={result.title} tone={result.tone} />
        ) : (
          <TablePrint text="BLACKJACK 2.50x · 莊家 17 點停牌" sub="贏 2.00x · 平手退回" />
        )}
      </div>
      <div className="bj-zone bj-player" data-clearing={table.clearing ? '' : undefined}>
        {player.length ? (
          <Hand slots={player} label="你的牌" maxWidth="88cqw" />
        ) : (
          <div className="bj-spots">
            <CardSpot />
            <CardSpot />
          </div>
        )}
        <TotalChip label="你" value={table.playerTotal} tone={table.playerTone} />
      </div>
    </DealArea>
  );
}
