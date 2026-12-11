// 21 點 — table: dealer on top, you at the bottom (two hands side by side after a split), deck at the top right.
import type { CSSProperties, ReactElement } from 'react';
import { CardSpot, DealArea, Hand, ResultBadge, Shoe, TablePrint, TotalChip } from '../_cards';
import type { HandSlot, ResultTone, TotalChipProps } from '../_cards';
import { t } from '../../lib/i18n';
import './blackjack.css';

export interface BjHand {
  slots: HandSlot[];
  total: string | null;
  tone: TotalChipProps['tone'];
}

export interface BjTable {
  dealer: HandSlot[];
  /** Your hands: one, or two after a split. */
  hands: BjHand[];
  /** Hand being played after a split (highlighted), null otherwise. */
  active: number | null;
  dealerTotal: string | null;
  dealerTone: TotalChipProps['tone'];
  result: { mult: number; title: string; tone: ResultTone } | null;
  /** Old cards fading away before a new deal. */
  clearing: boolean;
}

export const EMPTY_TABLE: BjTable = {
  dealer: [],
  hands: [],
  active: null,
  dealerTotal: null,
  dealerTone: 'neutral',
  result: null,
  clearing: false,
};

const HAND_NAME = ['第一手', '第二手'];

function Spots() {
  return (
    <div className="bj-spots">
      <CardSpot />
      <CardSpot />
    </div>
  );
}

export function BlackjackStage({ table }: { table: BjTable }): ReactElement {
  const { dealer, hands, result } = table;
  const split = hands.length > 1;
  return (
    <DealArea className="bj" style={{ '--card-w': 'min(21.5cqw, 21cqh)' } as CSSProperties}>
      <Shoe style={{ right: '6cqw', top: '5cqh' }} />
      <div className="bj-zone bj-dealer" data-clearing={table.clearing ? '' : undefined}>
        <TotalChip label={t('莊家')} value={table.dealerTotal} tone={table.dealerTone} />
        {dealer.length ? <Hand slots={dealer} label={t('莊家的牌')} maxWidth="70cqw" /> : <Spots />}
      </div>
      <div className="bj-mid">
        {result ? (
          <ResultBadge key={`${result.mult}-${result.title}`} mult={result.mult} title={result.title} tone={result.tone} />
        ) : (
          <TablePrint text={t('BLACKJACK 2.50x · 莊家 17 點停牌')} sub={t('贏 2.00x · 平手退回')} />
        )}
      </div>
      <div className="bj-zone bj-player" data-clearing={table.clearing ? '' : undefined} data-split={split ? '' : undefined}>
        {split ? (
          hands.map((h, i) => (
            <div
              key={i}
              className="bj-hand"
              data-active={table.active === i ? '' : undefined}
              data-waiting={table.active !== null && table.active !== i ? '' : undefined}
            >
              <Hand slots={h.slots} label={t(i === 0 ? '你的第一手' : '你的第二手')} maxWidth="44cqw" />
              <TotalChip label={t(HAND_NAME[i])} value={h.total} tone={table.active === i ? 'accent' : h.tone} />
            </div>
          ))
        ) : (
          <>
            {hands[0]?.slots.length ? <Hand slots={hands[0].slots} label={t('你的牌')} maxWidth="88cqw" /> : <Spots />}
            <TotalChip label={t('你')} value={hands[0]?.total ?? null} tone={hands[0]?.tone ?? 'neutral'} />
          </>
        )}
      </div>
    </DealArea>
  );
}
