// 視訊撲克 table: pay table on top, five cards you tap to keep.
import type { CSSProperties, ReactElement } from 'react';
import { VIDEO_POKER_PAYTABLE } from '../../../shared/games/videopoker';
import type { VideoPokerHandId } from '../../../shared/games/videopoker';
import { CardSpot, DealArea, DealtCard, ResultBadge, Shoe, restTilt } from '../_cards';
import type { HandSlot, ResultTone } from '../_cards';
import { t } from '../../lib/i18n';
import './videopoker.css';

export interface VpPosition {
  top: HandSlot;
  /** Discarded card kept under the incoming one until it lands. */
  under?: HandSlot;
}

export interface VpTable {
  positions: VpPosition[];
  held: boolean[];
  /** Row to light up in the pay table. */
  handId: VideoPokerHandId | null;
  final: boolean;
  /** Line under the cards, kept as source text so it follows the language; `hand` (a pay-table hand name) fills {hand}. */
  hint: { text: string; hand?: string };
  result: { mult: number; title: string; tone: ResultTone } | null;
  clearing: boolean;
}

export const EMPTY_VP: VpTable = { positions: [], held: [false, false, false, false, false], handId: null, final: false, hint: { text: '按「發牌」拿五張牌' }, result: null, clearing: false };

function hintText({ text, hand }: VpTable['hint']): string {
  if (!text) return '';
  return hand ? t(text, { hand: t(hand) }) : t(text);
}

function PayTable({ handId, final, amount }: { handId: VideoPokerHandId | null; final: boolean; amount: number }) {
  return (
    <div className="vp-pay" role="table" aria-label={t('賠付表')}>
      {VIDEO_POKER_PAYTABLE.map((row) => (
        <div key={row.id} className="vp-pay-row" role="row" data-on={handId === row.id ? (final ? 'final' : 'now') : undefined}>
          <span role="cell">{t(row.name)}</span>
          <span role="cell" className="vp-pay-mult">
            {row.mult}x
          </span>
          <span role="cell" className="vp-pay-amt">
            {(amount * row.mult).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>
      ))}
    </div>
  );
}

export function VideoPokerStage({ table, amount, canHold, onToggle }: { table: VpTable; amount: number; canHold: boolean; onToggle: (i: number) => void }): ReactElement {
  return (
    <DealArea className="vp" style={{ '--card-w': 'min(17.4cqw, 21cqh)' } as CSSProperties}>
      <Shoe hidden style={{ left: 'calc(50% - var(--deck-w) / 2)', top: '-18cqh' }} />
      <PayTable handId={table.handId} final={table.final} amount={amount} />
      <div className="vp-hand-wrap">
        <div className="vp-hand" data-clearing={table.clearing ? '' : undefined}>
          {table.positions.length
            ? table.positions.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  className="vp-slot"
                  data-held={table.held[i] ? '' : undefined}
                  disabled={!canHold}
                  aria-pressed={table.held[i]}
                  aria-label={table.held[i] ? t('第 {n} 張，已保留', { n: i + 1 }) : t('第 {n} 張', { n: i + 1 })}
                  onClick={() => onToggle(i)}
                >
                  <span className="vp-card">
                    {p.under ? (
                      <span className="vp-under">
                        <DealtCard key={p.under.id} card={p.under.card} faceUp={p.under.faceUp} dealt={false} tilt={0} />
                      </span>
                    ) : null}
                    <DealtCard key={p.top.id} card={p.top.card} faceUp={p.top.faceUp} dealt={p.top.dealt} delay={p.top.delay} tilt={restTilt(p.top.card, i) * 0.5} emphasis={p.top.emphasis} />
                  </span>
                  <span className="vp-hold">{t('保留')}</span>
                </button>
              ))
            : Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="vp-slot">
                  <CardSpot />
                </div>
              ))}
        </div>
        <div className="vp-hint">
          {table.result ? (
            <ResultBadge key={table.result.title} mult={table.result.mult} title={t(table.result.title)} tone={table.result.tone} />
          ) : (
            <span>{hintText(table.hint)}</span>
          )}
        </div>
      </div>
    </DealArea>
  );
}
