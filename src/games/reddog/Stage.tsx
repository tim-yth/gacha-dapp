// 紅狗 table: two cards with the gap between them, the third lands in the middle;
// a rank ruler under the cards shows which ranks win.
import type { CSSProperties, ReactElement } from 'react';
import { CardSpot, DealArea, DealtCard, rankLabel, ResultBadge, Shoe, TotalChip } from '../_cards';
import type { HandSlot, ResultTone } from '../_cards';
import { t } from '../../lib/i18n';
import './reddog.css';

export interface RdTable {
  first: HandSlot | null;
  second: HandSlot | null;
  third: HandSlot | null;
  /** Shown once both cards are up. */
  spread: { kind: 'pair' | 'consecutive' | 'spread'; lo: number; hi: number; gap: number; pay: number } | null;
  thirdRank: number | null;
  win: boolean | null;
  result: { mult: number; title: string; tone: ResultTone } | null;
  clearing: boolean;
}

export const EMPTY_RD: RdTable = { first: null, second: null, third: null, spread: null, thirdRank: null, win: null, result: null, clearing: false };

function spreadLabel(s: NonNullable<RdTable['spread']>): string {
  if (s.kind === 'pair') return t('對子 · 退回');
  if (s.kind === 'consecutive') return t('連號 · 退回');
  return t('間隔 {n} 張 · {mult}', { n: s.gap, mult: `${s.pay.toFixed(2)}x` });
}

function Ruler({ table }: { table: RdTable }) {
  const s = table.spread;
  return (
    <div className="rd-ruler" aria-hidden="true">
      {Array.from({ length: 13 }, (_, i) => {
        const r = i + 1;
        const end = s && (r === s.lo || r === s.hi);
        const inside = s && s.kind === 'spread' && r > s.lo && r < s.hi;
        const third = table.thirdRank === r;
        return (
          <div key={r} className="rd-tick" data-end={end ? '' : undefined} data-in={inside ? '' : undefined} data-third={third ? (table.win ? 'win' : 'lose') : undefined}>
            <span>{rankLabel(r)}</span>
          </div>
        );
      })}
    </div>
  );
}

const LADDER: { key: string; top: string; pay: string; match: (s: NonNullable<RdTable['spread']>) => boolean }[] = [
  { key: '1', top: '間隔 1', pay: '6.95x', match: (s) => s.kind === 'spread' && s.gap === 1 },
  { key: '2', top: '間隔 2', pay: '5.79x', match: (s) => s.kind === 'spread' && s.gap === 2 },
  { key: '3', top: '間隔 3', pay: '3.48x', match: (s) => s.kind === 'spread' && s.gap === 3 },
  { key: '4', top: '4 以上', pay: '2.32x', match: (s) => s.kind === 'spread' && s.gap >= 4 },
  { key: 'p', top: '對子連號', pay: '退回', match: (s) => s.kind !== 'spread' },
];

/** Payout by gap; the current gap lights up. */
function Ladder({ spread }: { spread: RdTable['spread'] }) {
  return (
    <div className="rd-ladder" aria-hidden="true">
      {LADDER.map((r) => (
        <div key={r.key} className="rd-step" data-on={spread && r.match(spread) ? '' : undefined}>
          <span className="rd-step-top">{t(r.top)}</span>
          <span className="rd-step-pay">{t(r.pay)}</span>
        </div>
      ))}
    </div>
  );
}

function Spot({ slot, tilt }: { slot: HandSlot | null; tilt: number }) {
  return (
    <div className="rd-card">
      {slot ? <DealtCard card={slot.card} faceUp={slot.faceUp} dealt={slot.dealt} tilt={tilt} emphasis={slot.emphasis} /> : <CardSpot />}
    </div>
  );
}

export function RedDogStage({ table }: { table: RdTable }): ReactElement {
  return (
    <DealArea className="rd" style={{ '--card-w': 'min(25.5cqw, 22cqh)' } as CSSProperties}>
      <Shoe style={{ right: '6cqw', top: '4cqh' }} />
      <div className="rd-top">
        <TotalChip value={table.spread ? spreadLabel(table.spread) : t('等兩張牌')} tone={table.spread ? (table.spread.kind === 'spread' ? 'accent' : 'push') : 'neutral'} />
      </div>
      <div className="rd-cards" data-clearing={table.clearing ? '' : undefined}>
        <Spot slot={table.first} tilt={-1.5} />
        <div className="rd-gap" data-state={table.win === null ? undefined : table.win ? 'win' : 'lose'}>
          {table.third ? <DealtCard card={table.third.card} faceUp={table.third.faceUp} dealt={table.third.dealt} tilt={0.6} emphasis={table.third.emphasis} /> : <div className="rd-gap-slot" />}
        </div>
        <Spot slot={table.second} tilt={1.5} />
      </div>
      <Ruler table={table} />
      <Ladder spread={table.spread} />
      <div className="rd-mid">
        {table.result ? (
          <ResultBadge key={table.result.title} mult={table.result.mult} title={table.result.title} tone={table.result.tone} />
        ) : (
          <span className="rd-hint">{t('第三張落在兩張中間就贏')}</span>
        )}
      </div>
    </DealArea>
  );
}
