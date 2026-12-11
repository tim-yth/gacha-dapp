// Draw rail: 10 slots above the board. Drawn balls drop in one by one in draw
// order; a ball turns green when it lands on one of your numbers.
import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import { KENO_DRAWN } from '../../../shared/games/keno';
import { t } from '../../lib/i18n';

export interface RailBalls {
  /** Changes every round (play id). */
  key: string;
  drawn: number[];
  picks: number[];
  /** Balls dropping or resting in the rail. */
  shown: number;
  /** Balls that have landed (hits show green from then on). */
  lit: number;
}

const SLOTS = Array.from({ length: KENO_DRAWN }, (_, i) => i);

function Ball({ n, hit, leaving }: { n: number; hit: boolean; leaving?: boolean }) {
  return (
    <span className="keno-drop" data-leave={leaving || undefined}>
      <span className="keno-shadow" />
      <span className="keno-ball" data-hit={hit || undefined}>
        <span className="keno-ball-hit" />
        <span className="keno-ball-num">{n}</span>
      </span>
    </span>
  );
}

export function Rail({ balls, ghost, waiting }: { balls: RailBalls | null; ghost: RailBalls | null; waiting: boolean }) {
  const picked = useMemo(() => new Set(balls?.picks ?? []), [balls?.picks]);
  const ghostPicked = useMemo(() => new Set(ghost?.picks ?? []), [ghost?.picks]);
  const spoken = balls && balls.lit > 0 ? t('開出 {numbers}', { numbers: balls.drawn.slice(0, balls.lit).join(t('、')) }) : t('還沒開出號碼');
  return (
    <div className="keno-rail" data-wait={waiting || undefined} role="img" aria-label={spoken}>
      <span className="keno-sheen" aria-hidden="true" />
      {SLOTS.map((i) => (
        <span className="keno-slot" key={i} style={{ '--i': i } as CSSProperties}>
          <span className="keno-well" />
          {ghost && i < ghost.shown ? (
            <Ball key={`g-${ghost.key}`} n={ghost.drawn[i]} hit={i < ghost.lit && ghostPicked.has(ghost.drawn[i])} leaving />
          ) : null}
          {balls && i < balls.shown ? (
            <Ball key={`b-${balls.key}`} n={balls.drawn[i]} hit={i < balls.lit && picked.has(balls.drawn[i])} />
          ) : null}
        </span>
      ))}
    </div>
  );
}
