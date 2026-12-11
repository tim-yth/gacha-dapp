// 猜大小 table: the current card, a rank ruler (how many ranks are higher or
// lower), the running multiplier and the cards so far.
import type { CSSProperties, ReactElement } from 'react';
import type { HiloHistoryItem } from '../../../shared/games/hilo';
import { motion } from 'motion/react';
import { useFullMotion } from '../../lib/motion';
import { CardSpot, DealArea, DealtCard, PlayingCard, rankLabel, Shoe } from '../_cards';
import type { HandSlot, ResultTone } from '../_cards';
import { t } from '../../lib/i18n';
import './hilo.css';

export interface HiloTable {
  /** Current card on top, the previous one underneath while the new one lands. */
  top: HandSlot | null;
  under: HandSlot | null;
  rank: number | null;
  mult: number;
  level: number;
  history: HiloHistoryItem[];
  /** Last guess result flash. */
  flash: 'win' | 'push' | 'lose' | null;
  result: { mult: number; title: string; tone: ResultTone } | null;
  clearing: boolean;
}

export const EMPTY_HILO: HiloTable = { top: null, under: null, rank: null, mult: 1, level: 0, history: [], flash: null, result: null, clearing: false };

const MARK: Record<HiloHistoryItem['result'], string> = { start: '起', win: '對', push: '同', lose: '錯', skip: '跳' };

function Ruler({ rank }: { rank: number | null }) {
  return (
    <div className="hl-ruler" aria-hidden="true">
      <span className="hl-ruler-end">{t('小')}</span>
      <div className="hl-ruler-ticks">
        {Array.from({ length: 13 }, (_, i) => {
          const r = i + 1;
          const zone = rank === null ? undefined : r === rank ? 'cur' : r > rank ? 'hi' : 'lo';
          return (
            <div key={r} className="hl-tick" data-zone={zone}>
              {rankLabel(r)}
            </div>
          );
        })}
      </div>
      <span className="hl-ruler-end">{t('大')}</span>
    </div>
  );
}

export function HiloStage({ table }: { table: HiloTable }): ReactElement {
  const full = useFullMotion();
  const recent = table.history.slice(-8);
  const r = table.result;
  return (
    <DealArea className="hl" style={{ '--card-w': 'min(34cqw, 28cqh)' } as CSSProperties}>
      <div className="hl-head" role="status">
        <span className="hl-head-label">{r ? r.title : table.level > 0 ? t('連對 {n} 次', { n: table.level }) : t('目前倍率')}</span>
        {r ? (
          <motion.span
            key="result"
            className="hl-head-mult"
            data-flash={r.tone === 'win' ? 'win' : r.tone === 'loss' ? 'lose' : undefined}
            initial={full ? { scale: 0.7, opacity: 0 } : { opacity: 0 }}
            animate={full ? { scale: 1, opacity: 1 } : { opacity: 1 }}
            transition={full ? { type: 'spring', visualDuration: 0.42, bounce: r.tone === 'win' ? 0.3 : 0.1 } : { duration: 0.2 }}
          >
            {r.mult.toFixed(2)}x
          </motion.span>
        ) : (
          <span className="hl-head-mult" data-flash={table.flash ?? undefined}>
            {table.mult.toFixed(2)}x
          </span>
        )}
      </div>
      <div className="hl-main" data-clearing={table.clearing ? '' : undefined}>
        <Shoe style={{ right: '6cqw', top: 'calc(50% - var(--deck-w) * 0.7)' }} />
        <div className="hl-card">
          {table.under ? (
            <div className="hl-layer">
              <DealtCard key={table.under.id} card={table.under.card} faceUp={table.under.faceUp} dealt={false} tilt={0} />
            </div>
          ) : null}
          {table.top ? (
            <div className="hl-layer">
              <DealtCard key={table.top.id} card={table.top.card} faceUp={table.top.faceUp} dealt={table.top.dealt} tilt={0.8} emphasis={table.top.emphasis} />
            </div>
          ) : (
            <CardSpot />
          )}
        </div>
      </div>
      <Ruler rank={table.rank} />
      <div className="hl-foot">
        <div className="hl-history" aria-label={t('這一局的牌')}>
          {recent.length ? (
            recent.map((h, i) => (
              <div key={`${table.history.length - recent.length + i}`} className="hl-hist" data-result={h.result}>
                <PlayingCard card={h.card} faceUp />
                <span className="hl-hist-mark">{t(MARK[h.result])}</span>
              </div>
            ))
          ) : (
            <span className="hl-history-empty">{t('猜下一張比現在大還是小，同點數重抽')}</span>
          )}
        </div>
      </div>
    </DealArea>
  );
}
