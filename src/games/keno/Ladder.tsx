// Pay ladder under the board: a segmented track with one segment per hit count
// (3…10), aligned with the board columns. During the draw a thumb springs to
// the current hit count (green when it pays more than the bet).
import type { CSSProperties } from 'react';
import { KENO_PAY } from '../../../shared/games/keno';
import { t } from '../../lib/i18n';

const TIERS = [3, 4, 5, 6, 7, 8, 9, 10];

/** Compact multiplier for the narrow segments (exact values are in the rules). */
export function rungMult(m: number): string {
  return m < 10 ? `${m.toFixed(2)}x` : `${m}x`;
}

export function Ladder({ hits }: { hits: number | null }) {
  const at = hits !== null && hits >= TIERS[0] ? hits - TIERS[0] : null;
  const tier = hits !== null && at !== null ? (KENO_PAY[hits] > 1 ? 'win' : 'part') : undefined;
  return (
    <div
      className="keno-ladder"
      role="list"
      aria-label={t('中幾個號碼的倍率')}
      data-on={at !== null || undefined}
      data-tier={tier}
      style={{ '--keno-at': at ?? 0 } as CSSProperties}
    >
      <span className="keno-ladder-fill" aria-hidden="true" />
      <span className="keno-thumb" aria-hidden="true" />
      {TIERS.map((k) => {
        const m = KENO_PAY[k];
        const on = hits === k;
        return (
          <div
            key={k}
            role="listitem"
            className="keno-rung"
            data-on={on || undefined}
            aria-current={on || undefined}
            aria-label={t('中 {n} 個，{mult}', { n: k, mult: rungMult(m) })}
          >
            <span className="keno-rung-k">{t('中 {n}', { n: k })}</span>
            <span className="keno-rung-m">{rungMult(m)}</span>
          </div>
        );
      })}
    </div>
  );
}
