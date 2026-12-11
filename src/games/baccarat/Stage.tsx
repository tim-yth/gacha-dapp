// 百家樂 table: 閒 (left, blue) and 莊 (right, red); third cards lie sideways below.
import type { CSSProperties, ReactElement } from 'react';
import { CardSpot, DealArea, DealtCard, ResultBadge, Shoe, TablePrint, TotalChip, restTilt } from '../_cards';
import type { HandSlot, ResultTone } from '../_cards';
import { t } from '../../lib/i18n';
import './baccarat.css';

export interface BacSide {
  cards: HandSlot[];
  points: number | null;
  state: 'idle' | 'win' | 'lose' | 'tie';
}

export interface BacTable {
  player: BacSide;
  banker: BacSide;
  result: { mult: number; title: string; tone: ResultTone } | null;
  clearing: boolean;
}

const emptySide: BacSide = { cards: [], points: null, state: 'idle' };
export const EMPTY_BAC: BacTable = { player: emptySide, banker: emptySide, result: null, clearing: false };

const TINT = { player: 'var(--sys-blue)', banker: 'var(--sys-red)' } as const;

function Side({ who, side, bet }: { who: 'player' | 'banker'; side: BacSide; bet: boolean }) {
  const [a, b, third] = side.cards;
  const tone = side.state === 'win' || side.state === 'tie' ? 'accent' : 'neutral';
  return (
    <div className="bac-side" data-state={side.state}>
      <div className="bac-head">
        <TotalChip label={who === 'player' ? t('閒') : t('莊')} value={side.points} tone={tone} tint={TINT[who]} />
        {bet ? <span className="bet-tag">{t('你押')}</span> : null}
      </div>
      <div className="bac-pair">
        {a ? (
          <>
            <div className="bac-card" style={{ '--x': 0 } as CSSProperties}>
              <DealtCard card={a.card} faceUp={a.faceUp} dealt={a.dealt} delay={a.delay} tilt={restTilt(a.card, 0)} emphasis={a.emphasis} />
            </div>
            {b ? (
              <div className="bac-card" style={{ '--x': 1 } as CSSProperties}>
                <DealtCard card={b.card} faceUp={b.faceUp} dealt={b.dealt} delay={b.delay} tilt={restTilt(b.card, 1)} emphasis={b.emphasis} />
              </div>
            ) : null}
          </>
        ) : (
          <div className="bac-spots">
            <CardSpot />
            <CardSpot />
          </div>
        )}
      </div>
      <div className="bac-third">
        {third ? (
          <DealtCard card={third.card} faceUp={third.faceUp} dealt={third.dealt} delay={third.delay} sideways tilt={0} emphasis={third.emphasis} />
        ) : null}
      </div>
    </div>
  );
}

export function BaccaratStage({ table, bet }: { table: BacTable; bet: 'player' | 'banker' | 'tie' }): ReactElement {
  return (
    <DealArea className="bac" style={{ '--card-w': 'min(24cqw, 16cqh)' } as CSSProperties}>
      <Shoe style={{ left: 'calc(50% - var(--deck-w) / 2)', top: 'max(2.5cqh, 8px)' }} />
      <div className="bac-sides" data-clearing={table.clearing ? '' : undefined}>
        <Side who="player" side={table.player} bet={bet === 'player'} />
        <div className="bac-divider" aria-hidden="true" />
        <Side who="banker" side={table.banker} bet={bet === 'banker'} />
      </div>
      <div className="bac-mid">
        {table.result ? (
          <ResultBadge key={table.result.title} mult={table.result.mult} title={table.result.title} tone={table.result.tone} />
        ) : (
          <TablePrint text={t('閒 2.00x · 和 9.00x · 莊 1.95x')} sub={bet === 'tie' ? t('你押和局') : t('和局時押閒或押莊退回')} />
        )}
      </div>
    </DealArea>
  );
}
