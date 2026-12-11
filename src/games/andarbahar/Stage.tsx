// 安達巴哈 table: the middle card on top, andar and bahar rows below.
import type { CSSProperties, ReactElement } from 'react';
import { CardSpot, DealArea, DealtCard, Hand, ResultBadge, Shoe, TablePrint, TotalChip } from '../_cards';
import type { HandSlot, ResultTone } from '../_cards';
import { t } from '../../lib/i18n';
import './andarbahar.css';

export interface AbTable {
  joker: HandSlot | null;
  jokerRank: string | null;
  andar: HandSlot[];
  bahar: HandSlot[];
  winner: 'andar' | 'bahar' | null;
  result: { mult: number; title: string; tone: ResultTone } | null;
  clearing: boolean;
}

export const EMPTY_AB: AbTable = { joker: null, jokerRank: null, andar: [], bahar: [], winner: null, result: null, clearing: false };

const TINT = { andar: 'var(--sys-teal)', bahar: 'var(--sys-orange)' } as const;

function Row({ who, slots, table, bet }: { who: 'andar' | 'bahar'; slots: HandSlot[]; table: AbTable; bet: boolean }) {
  const state = table.winner === null ? 'idle' : table.winner === who ? 'win' : 'lose';
  return (
    <div className="ab-row" data-state={state} data-bet={bet ? '' : undefined}>
      <div className="ab-row-head">
        <TotalChip label={who === 'andar' ? t('安達') : t('巴哈')} value={slots.length || null} tint={TINT[who]} tone={state === 'win' ? 'accent' : 'neutral'} />
        <span className="ab-row-bet">{bet ? t('你押這邊') : ' '}</span>
      </div>
      <div className="ab-row-cards">
        {slots.length ? <Hand slots={slots} align="start" maxWidth="64cqw" spread={0.4} label={who === 'andar' ? t('安達的牌') : t('巴哈的牌')} /> : <CardSpot />}
      </div>
    </div>
  );
}

export function AndarBaharStage({ table, bet }: { table: AbTable; bet: 'andar' | 'bahar' }): ReactElement {
  return (
    <DealArea className="ab" style={{ '--card-w': 'min(15cqw, 12.5cqh)' } as CSSProperties}>
      <Shoe style={{ right: '6cqw', top: '4cqh' }} />
      <div className="ab-joker" data-clearing={table.clearing ? '' : undefined}>
        <TotalChip label={t('中間牌')} value={table.jokerRank} tone={table.winner ? 'accent' : 'neutral'} />
        <div className="ab-joker-card">
          {table.joker ? (
            <DealtCard card={table.joker.card} faceUp={table.joker.faceUp} dealt={table.joker.dealt} emphasis={table.joker.emphasis} />
          ) : (
            <CardSpot />
          )}
        </div>
      </div>
      <div className="ab-rows" data-clearing={table.clearing ? '' : undefined}>
        <Row who="andar" slots={table.andar} table={table} bet={bet === 'andar'} />
        <Row who="bahar" slots={table.bahar} table={table} bet={bet === 'bahar'} />
      </div>
      <div className="ab-mid">
        {table.result ? (
          <ResultBadge key={table.result.title} mult={table.result.mult} title={table.result.title} tone={table.result.tone} />
        ) : (
          <TablePrint text={t('安達 1.93x · 巴哈 2.04x')} sub={t('先出現和中間牌同點的一邊贏')} />
        )}
      </div>
    </DealArea>
  );
}
