// The 40-number board (8 × 5). Each cell is a full-pitch button so the tap
// target is as large as the width allows; the visible tile is inset inside it.
import { memo } from 'react';
import type { CSSProperties } from 'react';
import { KENO_NUMBERS } from '../../../shared/games/keno';

export type TileState = 'idle' | 'picked' | 'hit' | 'drawn' | 'miss';

const NUMS = Array.from({ length: KENO_NUMBERS }, (_, i) => i + 1);

const SPOKEN: Record<TileState, string> = {
  idle: '',
  picked: '，已選',
  hit: '，開出了，中',
  drawn: '，開出了',
  miss: '，已選，沒有開出',
};

interface TileProps {
  n: number;
  state: TileState;
  /** Quick-pick stagger (ms). */
  delay?: number;
  /** Order among the hits, for the win wave. */
  cheer?: number;
  locked: boolean;
  onTap: (n: number) => void;
}

const Tile = memo(function Tile({ n, state, delay, cheer, locked, onTap }: TileProps) {
  const style = {} as Record<string, string | number>;
  if (delay !== undefined) style['--keno-d'] = `${delay}ms`;
  if (cheer !== undefined) style['--keno-ci'] = cheer;
  return (
    <button
      type="button"
      className="keno-cell"
      data-state={state}
      data-press={locked ? undefined : 'soft'}
      aria-pressed={state === 'picked' || state === 'hit' || state === 'miss'}
      aria-disabled={locked || undefined}
      aria-label={`${n} 號${SPOKEN[state]}`}
      style={style as CSSProperties}
      onClick={() => onTap(n)}
    >
      <span className="keno-tile">
        <span className="keno-fill keno-fill-pick" />
        <span className="keno-fill keno-fill-hit" />
        <span className="keno-ring" />
        <span className="keno-num">{n}</span>
      </span>
    </button>
  );
});

export interface BoardProps {
  states: TileState[];
  /** Quick-pick wave: number → order (0…9). */
  wave: Record<number, number> | null;
  waveStep: number;
  /** Hit number → order among the hits. */
  cheers: Record<number, number> | null;
  locked: boolean;
  result?: 'win' | 'lose';
  onTap: (n: number) => void;
}

export function Board({ states, wave, waveStep, cheers, locked, result, onTap }: BoardProps) {
  return (
    <div className="keno-board" role="group" aria-label="號碼盤" data-result={result}>
      {NUMS.map((n) => (
        <Tile
          key={n}
          n={n}
          state={states[n - 1]}
          delay={wave && wave[n] !== undefined ? wave[n] * waveStep : undefined}
          cheer={cheers?.[n]}
          locked={locked}
          onTap={onTap}
        />
      ))}
    </div>
  );
}
