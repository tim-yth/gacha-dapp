// 龍虎鬥 table: one big card each for 龍 (left) and 虎 (right).
import type { CSSProperties, ReactElement } from 'react';
import { CardSpot, DealArea, DealtCard, ResultBadge, Shoe, TablePrint, TotalChip } from '../_cards';
import type { HandSlot, ResultTone } from '../_cards';
import { t } from '../../lib/i18n';
import './dragontiger.css';

export interface DtTable {
  dragon: HandSlot | null;
  tiger: HandSlot | null;
  dragonRank: string | null;
  tigerRank: string | null;
  winner: 'dragon' | 'tiger' | 'tie' | null;
  result: { mult: number; title: string; tone: ResultTone } | null;
  clearing: boolean;
}

export const EMPTY_DT: DtTable = { dragon: null, tiger: null, dragonRank: null, tigerRank: null, winner: null, result: null, clearing: false };

const TINT = { dragon: 'var(--sys-blue)', tiger: 'var(--sys-orange)' } as const;

function Seat({ who, slot, rank, table, bet }: { who: 'dragon' | 'tiger'; slot: HandSlot | null; rank: string | null; table: DtTable; bet: boolean }) {
  const state = table.winner === null ? 'idle' : table.winner === 'tie' ? 'tie' : table.winner === who ? 'win' : 'lose';
  return (
    <div className="dt-seat" data-state={state}>
      <TotalChip label={who === 'dragon' ? t('龍') : t('虎')} value={rank} tint={TINT[who]} tone={state === 'win' || state === 'tie' ? 'accent' : 'neutral'} />
      <div className="dt-card">
        {slot ? (
          <DealtCard card={slot.card} faceUp={slot.faceUp} dealt={slot.dealt} tilt={who === 'dragon' ? -1.2 : 1.2} emphasis={slot.emphasis} />
        ) : (
          <CardSpot label={who === 'dragon' ? t('龍') : t('虎')} />
        )}
      </div>
      <div className="dt-bet" data-on={bet ? '' : undefined}>{bet ? t('你押這邊') : ' '}</div>
    </div>
  );
}

export function DragonTigerStage({ table, bet }: { table: DtTable; bet: 'dragon' | 'tiger' | 'tie' }): ReactElement {
  return (
    <DealArea className="dt" style={{ '--card-w': 'min(33cqw, 29cqh)' } as CSSProperties}>
      <Shoe style={{ left: 'calc(50% - var(--deck-w) / 2)', top: 'max(2.5cqh, 8px)' }} />
      <div className="dt-seats" data-clearing={table.clearing ? '' : undefined}>
        <Seat who="dragon" slot={table.dragon} rank={table.dragonRank} table={table} bet={bet === 'dragon'} />
        <div className="dt-vs" aria-hidden="true">
          <span>VS</span>
        </div>
        <Seat who="tiger" slot={table.tiger} rank={table.tigerRank} table={table} bet={bet === 'tiger'} />
      </div>
      <div className="dt-mid">
        {table.result ? (
          <ResultBadge key={table.result.title} mult={table.result.mult} title={table.result.title} tone={table.result.tone} />
        ) : (
          <TablePrint text={t('龍 1.98x · 和 16.83x · 虎 1.98x')} sub={bet === 'tie' ? t('你押和局') : t('A 最小，K 最大 · 和局時押龍虎退回')} />
        )}
      </div>
    </DealArea>
  );
}
