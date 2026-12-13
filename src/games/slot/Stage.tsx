// Slot stage: the cabinet (bezel, five reels, side line markers, line overlay,
// glass) plus the result badge and the line label. The screen drives it through
// an imperative handle: spin() → land(grid) → present(view).
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, Ref } from 'react';
import { SLOT_LINES, SLOT_SYMBOLS } from '../../../shared/games/slot';
import type { SlotView } from '../../../shared/games/slot';
import { haptic } from '../../lib/haptics';
import { fmtMult } from '../../lib/format';
import { chime, Roller, thunk, whoosh } from '../_shared/audio';
import { ResultBadge } from '../_shared/ResultBadge';
import { LINE_COLOR, LINE_INK, MARKER_Y, lineCells, linePoints } from './lines';
import { SlotReels } from './reels';
import type { CellMark } from './reels';
import { SlotSprite, symHref } from './symbols';
import { t } from '../../lib/i18n';

export interface SlotStageHandle {
  /** Start the reels (or dim them when motion is reduced). */
  spin(): void;
  /** Stop on the server's grid; resolves when every reel has settled. `quick` (auto play): a short
   *  spin with tight stops and no extra suspense spin. */
  land(grid: number[][], quick?: boolean): Promise<void>;
  /** Something failed: stop now and show the previous grid again. */
  abort(): void;
  /** Show a finished round (badge, winning lines) or clear it. */
  present(view: SlotView | null, key?: string | number): void;
}

/** Idle showcase: every symbol once or twice, no line pays. */
export const SHOWCASE: number[][] = [
  [6, 3, 0],
  [5, 1, 4],
  [2, 6, 3],
  [0, 5, 1],
  [4, 2, 6],
];

const REELS = [0, 1, 2, 3, 4];
const ROWS = [0, 1, 2];
const CELL_SLOTS = [0, 1, 2, 3, 4];
/** Brake gap between reels and the extra spin for a reel that could complete a big line. */
const STOP_GAP = 200;
const HOT_EXTRA = 720;
const MIN_FIRST_STOP = 620;
/** Auto play: the same reels, about half as long. */
const QUICK_STOP_GAP = 90;
const QUICK_FIRST_STOP = 300;

/** Reels that should keep spinning a little longer: earlier reels already line up a star, 7 or diamond. */
function anticipation(grid: readonly (readonly number[])[]): boolean[] {
  const hot = [false, false, false, false, false];
  for (let j = 2; j < 5; j++) {
    hot[j] = SLOT_LINES.some((rows) => {
      const s = grid[0][rows[0]];
      if (s < 4) return false;
      for (let i = 1; i < j; i++) if (grid[i][rows[i]] !== s) return false;
      return true;
    });
  }
  return hot;
}

interface Shown {
  view: SlotView;
  key: string | number;
}

export function SlotStage({ full, initialGrid, ref }: { full: boolean; initialGrid?: number[][] | null; ref?: Ref<SlotStageHandle> }) {
  const reelEls = useRef<(HTMLDivElement | null)[]>([]);
  const machine = useRef<SlotReels | null>(null);
  const roller = useMemo(() => new Roller(340, 0.035), []);
  const lastGrid = useRef<number[][]>(initialGrid ?? SHOWCASE);
  const plan = useRef<boolean[]>([false, false, false, false, false]);
  const spinT0 = useRef(0);
  const fullRef = useRef(full);
  fullRef.current = full;

  const [shown, setShown] = useState<Shown | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [hot, setHot] = useState(-1);
  const [waiting, setWaiting] = useState(false);

  useLayoutEffect(() => {
    const m = new SlotReels(reelEls.current.filter((e): e is HTMLDivElement => !!e), {
      onStop(i) {
        thunk(0.11);
        haptic('light');
        setHot(plan.current[i + 1] ? i + 1 : -1);
      },
      onSpeed(level) {
        roller.set(level);
      },
    });
    machine.current = m;
    m.show(lastGrid.current);
    return () => {
      m.destroy();
      roller.stop();
      machine.current = null;
    };
  }, [roller]);

  useImperativeHandle(
    ref,
    () => ({
      spin() {
        const m = machine.current;
        if (!m) return;
        setShown(null);
        setHot(-1);
        plan.current = [false, false, false, false, false];
        spinT0.current = performance.now();
        if (fullRef.current) {
          whoosh(0.05);
          roller.start();
          m.spin(70);
        } else {
          m.clearMarks();
          setWaiting(true);
        }
      },
      async land(grid, quick) {
        const m = machine.current;
        if (!m) return;
        lastGrid.current = grid;
        if (!fullRef.current || !m.spinning) {
          m.halt(grid);
          roller.stop();
          setWaiting(false);
          return;
        }
        const hotPlan = quick ? [false, false, false, false, false] : anticipation(grid);
        plan.current = hotPlan;
        const stops: number[] = [];
        let t = Math.max(performance.now() + 60, spinT0.current + (quick ? QUICK_FIRST_STOP : MIN_FIRST_STOP));
        for (let i = 0; i < 5; i++) {
          if (i > 0) t += (quick ? QUICK_STOP_GAP : STOP_GAP) + (hotPlan[i] ? HOT_EXTRA : 0);
          stops.push(t);
        }
        await m.land(grid, stops);
        roller.stop();
        setHot(-1);
      },
      abort() {
        machine.current?.halt(lastGrid.current);
        roller.stop();
        setHot(-1);
        setWaiting(false);
      },
      present(view, key = 0) {
        setShown(view ? { view, key } : null);
        if (view && view.wins.length) chime(view.mult >= 10 ? 7 : 4, 0.06);
      },
    }),
    [roller],
  );

  // Winning lines: everything at once, then one line at a time.
  useEffect(() => {
    const m = machine.current;
    const wins = shown?.view.wins ?? [];
    if (!m || !wins.length) {
      m?.mark(null);
      setFocus(null);
      return;
    }
    const show = (i: number) => {
      setFocus(i);
      const list = i < 0 ? wins : [wins[i]];
      const on = REELS.map(() => [false, false, false]);
      for (const w of list) for (const [r, row] of lineCells(w.line, w.count)) on[r][row] = true;
      m.mark(on.map((col) => col.map<CellMark>((x) => (x ? 'win' : 'dim'))));
      if (fullRef.current) on.forEach((col, r) => col.forEach((x, row) => x && m.bounce(r, row, r * 45)));
    };
    show(-1);
    if (wins.length < 2) return;
    let step = -1;
    let timer = 0;
    const tick = () => {
      step = step + 1 >= wins.length ? -1 : step + 1;
      show(step);
      timer = window.setTimeout(tick, step < 0 ? 1500 : 950);
    };
    timer = window.setTimeout(tick, 1500);
    return () => window.clearTimeout(timer);
  }, [shown]);

  const wins = shown?.view.wins ?? [];
  const active = focus === null ? [] : focus < 0 ? wins : wins[focus] ? [wins[focus]] : [];
  const litLines = new Set(active.map((w) => w.line));
  // plate colour per cell: the best paying active line wins the cell
  const plates: (string | null)[][] = REELS.map(() => [null, null, null]);
  for (const w of [...active].sort((a, b) => a.pay - b.pay)) {
    for (const [r, row] of lineCells(w.line, w.count)) plates[r][row] = LINE_COLOR[w.line];
  }

  const badge = shown
    ? {
        key: shown.key,
        mult: shown.view.mult,
        caption: wins.length === 0 ? t('這次沒有連線') : wins.length === 1 ? t('1 條線中獎') : t('{n} 條線中獎', { n: wins.length }),
      }
    : null;

  let foot: ReactNode = <span className="g3-caption">{t('10 條線 · 每條線各自計算')}</span>;
  if (active.length === 1) {
    const w = active[0];
    foot = (
      <span className="slot-chip" key={`l${w.line}`}>
        <i style={{ background: LINE_COLOR[w.line] }} />
        {t('第 {line} 線 · {symbol} {count} 連 {mult}', { line: w.line + 1, symbol: t(SLOT_SYMBOLS[w.symbol].name), count: w.count, mult: fmtMult(w.pay) })}
      </span>
    );
  } else if (active.length > 1) {
    foot = (
      <span className="slot-chip" key="all">
        {active.map((w) => (
          <i key={w.line} style={{ background: LINE_COLOR[w.line] }} />
        ))}
        {t('第 {lines} 線', { lines: active.map((w) => w.line + 1).join(t('、')) })}
      </span>
    );
  }

  const markers = (side: 'l' | 'r') => (
    <div className={`slot-marks slot-marks-${side}`} aria-hidden="true">
      {SLOT_LINES.map((_, line) => (
        <span
          key={line}
          className="slot-mark"
          data-on={litLines.has(line) ? '' : undefined}
          style={{ '--c': LINE_COLOR[line], '--ink': LINE_INK[line], '--y': MARKER_Y[line] } as CSSProperties}
        >
          {line + 1}
        </span>
      ))}
    </div>
  );

  return (
    <div className="g3-stage slot-stage">
      <SlotSprite />
      <div className="slot-head">
        <ResultBadge result={badge} reduced={!full} />
      </div>
      <div className="slot-cabinet">
        <div className="g3-floor slot-floor" />
        <div className="slot-bezel">
          {markers('l')}
          <div className="slot-window" data-waiting={waiting ? '' : undefined} data-result={shown ? (wins.length ? 'win' : 'loss') : undefined}>
            {REELS.map((i) => (
              <div
                key={i}
                className="slot-reel"
                data-hot={hot === i ? '' : undefined}
                ref={(el) => {
                  reelEls.current[i] = el;
                }}
              >
                {ROWS.map((row) => (
                  <div
                    key={`p${row}`}
                    className="slot-plate"
                    data-on={plates[i][row] ? '' : undefined}
                    style={{ '--hl': plates[i][row] ?? 'transparent', top: `${(row * 100) / 3}%` } as CSSProperties}
                  />
                ))}
                {CELL_SLOTS.map((c) => (
                  <div key={c} className="slot-cell">
                    <svg viewBox="0 0 64 64" aria-hidden="true">
                      <use href={symHref(SHOWCASE[i][c % 3])} />
                    </svg>
                  </div>
                ))}
                <div className="slot-shade" />
              </div>
            ))}
            <svg className="slot-lines" viewBox="0 0 5 3" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <filter id="g3s-slot-glow" filterUnits="userSpaceOnUse" x="-1" y="-1" width="7" height="5">
                  <feGaussianBlur stdDeviation="0.07" />
                </filter>
              </defs>
              {SLOT_LINES.map((_, line) => {
                const p = linePoints(line);
                return (
                  <g key={line} className="slot-line" data-on={litLines.has(line) ? '' : undefined} style={{ '--c': LINE_COLOR[line] } as CSSProperties}>
                    <polyline className="slot-line-glow" points={p} filter="url(#g3s-slot-glow)" />
                    <polyline className="slot-line-edge" points={p} />
                    <polyline className="slot-line-core" points={p} />
                    <polyline className="slot-line-shine" points={p} />
                  </g>
                );
              })}
            </svg>
            <div className="slot-glass" />
          </div>
          {markers('r')}
        </div>
      </div>
      <div className="slot-foot" aria-live="polite">
        {foot}
      </div>
    </div>
  );
}
