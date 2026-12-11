// 尋寶挖礦: a 5×5 gem board hiding 3, 5 or 10 mines. Open tiles one by one, collect any time
// after the first gem; a mine ends the round at 0. Opening every gem collects automatically.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { GameScreen, fmtMoney, fmtMult, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import { Segmented } from '../../ui/controls';
import { MINES_CAP, MINES_COLUMNS, MINES_OPTIONS, MINES_TILES, minesMultiplier } from '../../../shared/games/mines';
import type { MinesCount, MinesView } from '../../../shared/games/mines';
import type { RoundResponse } from '../../../shared/api-types';
import { Bomb, Gem } from './art';
import { t, useLocale } from '../../lib/i18n';
import { tx } from '../_shared/tx';
import './mines.css';

type Phase = 'idle' | 'starting' | 'active' | 'ending' | 'done';
type TileState = 'cover' | 'gem' | 'hit' | 'ghost-gem' | 'ghost-mine';
type Tone = 'muted' | 'live' | 'win' | 'lose';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const TILES = Array.from({ length: MINES_TILES }, (_, i) => i);
/** Sparkle directions (unit vectors) for a freshly opened gem. */
const SPARKS: [number, number][] = [
  [-0.92, -0.62],
  [0.95, -0.5],
  [0.7, 0.9],
  [-0.66, 0.95],
  [0.05, -1.08],
];

/** Big multiplier: counts up and pops when it grows; snaps on reset or loss. */
function Multiplier({ value, tone, full }: { value: number; tone: Tone; full: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef(value);
  const lastTone = useRef(tone);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = shown.current;
    const to = value;
    const toneChanged = lastTone.current !== tone;
    lastTone.current = tone;
    if (full && toneChanged && tone === 'win') {
      el.animate([{ transform: 'scale(1.14)' }, { transform: 'scale(1)' }], { duration: 560, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.3)' });
    }
    if (!full || to <= from || tone !== 'live') {
      shown.current = to;
      el.textContent = fmtMult(to);
      return;
    }
    el.animate([{ transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 440, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.25)' });
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 380);
      const v = from + (to - from) * (1 - Math.pow(1 - p, 3));
      shown.current = p < 1 ? v : to;
      el.textContent = fmtMult(shown.current);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      shown.current = to;
      el.textContent = fmtMult(to);
    };
  }, [value, tone, full]);
  return <div ref={ref} className="mines-mult" data-tone={tone} aria-hidden="true" />;
}

function Pill({ children, tone }: { children: ReactNode; tone?: 'win' | 'lose' }) {
  return (
    <span className="mines-pill" data-tone={tone}>
      {children}
    </span>
  );
}

export default function Game() {
  useLocale();
  const bet = useBet('mines');
  const round = useRound<MinesView>('mines');
  const full = useFullMotion();
  const [mines, setMines] = useState<MinesCount>(3);
  const [phase, setPhase] = useState<Phase>('idle');
  const [view, setView] = useState<MinesView | null>(null);
  const [exposed, setExposed] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const [fresh, setFresh] = useState<number | null>(null);
  const [collecting, setCollecting] = useState(false);
  const alive = useRef(true);
  /** A request or the end-of-round sequence is running: ignore taps. */
  const lock = useRef(false);
  const starting = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // An unfinished round (the player left mid-round) is loaded by the kit: pick it up where it stopped.
  const resumable = round.round && !round.round.done ? round.round : null;
  useEffect(() => {
    if (!resumable || starting.current || lock.current) return;
    if (phaseRef.current !== 'idle' && phaseRef.current !== 'done') return;
    const v = resumable.view;
    const p = resumable.play.params as { mines?: MinesCount } | null;
    setMines(p?.mines ?? v.mines);
    setView(v);
    setExposed(false);
    setFresh(null);
    setPending(null);
    setPhase('active');
  }, [resumable]);

  const playing = phase === 'starting' || phase === 'active' || phase === 'ending';
  const over = (phase === 'ending' || phase === 'done') && !!view?.spots;
  const lost = over && view?.hit != null;
  const opened = view?.revealed.length ?? 0;
  const count = view?.mines ?? mines;
  const gems = MINES_TILES - count;
  const mult = view ? view.multiplier : 1;
  const tone: Tone = over ? (lost ? 'lose' : 'win') : phase === 'active' && opened > 0 ? 'live' : 'muted';
  const outcome = over ? (lost ? 'lose' : 'win') : undefined;

  async function begin() {
    if (lock.current || round.busy || !bet.valid) return;
    lock.current = true;
    starting.current = true;
    const prev = { phase, view, exposed };
    setPhase('starting');
    setView(null);
    setExposed(false);
    setPending(null);
    setFresh(null);
    let r: RoundResponse<MinesView>;
    try {
      r = await round.start({ mines });
    } catch {
      starting.current = false;
      lock.current = false;
      if (alive.current) {
        setPhase(prev.phase === 'done' ? 'done' : 'idle');
        setView(prev.view);
        setExposed(prev.exposed);
      }
      return;
    }
    starting.current = false;
    lock.current = false;
    if (!alive.current) return;
    setView(r.view);
    setPhase('active');
  }

  /** Done response: show the result, open the rest of the board, then hand over to the card reveal. */
  async function settle(r: RoundResponse<MinesView>) {
    const hit = r.view.hit != null;
    setPhase('ending');
    setView(r.view);
    setCollecting(false);
    if (hit) {
      sfx('mine');
      haptic('error');
    }
    await sleep(full ? (hit ? 760 : 560) : 240);
    if (!alive.current) return;
    setExposed(true);
    await sleep(full ? 900 : 380);
    if (!alive.current) return;
    setPhase('done');
    try {
      await round.finish(r);
    } finally {
      lock.current = false;
    }
  }

  async function dig(i: number) {
    if (phase !== 'active' || lock.current || round.busy || !view || view.revealed.includes(i)) return;
    lock.current = true;
    setPending(i);
    let r: RoundResponse<MinesView>;
    try {
      r = await round.act({ type: 'reveal', index: i });
    } catch {
      lock.current = false;
      if (alive.current) setPending(null);
      return;
    }
    if (!alive.current) return;
    setPending(null);
    if (r.view.hit == null) {
      setFresh(i);
      sfx('gem');
    }
    if (!r.done) {
      setView(r.view);
      lock.current = false;
      return;
    }
    await settle(r);
  }

  function digRandom() {
    if (!view || phase !== 'active' || lock.current || round.busy) return;
    const left = TILES.filter((i) => !view.revealed.includes(i));
    if (left.length) void dig(left[Math.floor(Math.random() * left.length)]);
  }

  async function collect() {
    if (phase !== 'active' || lock.current || round.busy || !view || view.revealed.length === 0) return;
    lock.current = true;
    setCollecting(true);
    let r: RoundResponse<MinesView>;
    try {
      r = await round.act({ type: 'cashout' });
    } catch {
      lock.current = false;
      if (alive.current) setCollecting(false);
      return;
    }
    if (!alive.current) return;
    setFresh(null);
    await settle(r);
  }

  // ---- board ----
  const revealed = new Set(view?.revealed ?? []);
  const spots = new Set(view?.spots ?? []);
  const order = new Map((view?.revealed ?? []).map((t, k) => [t, k] as const));
  const origin = view?.hit ?? fresh ?? view?.revealed[view.revealed.length - 1] ?? 12;
  const stateOf = (i: number): TileState => {
    if (!view) return 'cover';
    if (revealed.has(i)) return 'gem';
    if (view.hit === i) return 'hit';
    if (exposed && view.spots) return spots.has(i) ? 'ghost-mine' : 'ghost-gem';
    return 'cover';
  };
  const delayOf = (i: number) => {
    const r = Math.floor(i / MINES_COLUMNS);
    const c = i % MINES_COLUMNS;
    if (phase === 'starting') return (r + c) * 24;
    if (!exposed) return 0;
    const or = Math.floor(origin / MINES_COLUMNS);
    const oc = origin % MINES_COLUMNS;
    return Math.round(Math.hypot(r - or, c - oc) * 48);
  };
  const tileLabel = (i: number, st: TileState) => {
    const where = { row: Math.floor(i / MINES_COLUMNS) + 1, col: (i % MINES_COLUMNS) + 1 };
    if (st === 'gem') return t('第 {row} 排第 {col} 格，寶石', where);
    if (st === 'hit') return t('第 {row} 排第 {col} 格，地雷', where);
    if (st === 'ghost-gem') return t('第 {row} 排第 {col} 格，沒挖到的寶石', where);
    if (st === 'ghost-mine') return t('第 {row} 排第 {col} 格，地雷', where);
    return t('第 {row} 排第 {col} 格，還沒挖開', where);
  };

  let pills: ReactNode;
  if (!view || phase === 'starting') {
    pills = (
      <>
        <Pill>
          {tx('第一格 {mult}', { mult: <b>{fmtMult(minesMultiplier(count, 1))}</b> })}
        </Pill>
        <Pill>
          {tx('{n} 顆寶石', { n: <b>{gems}</b> })}
        </Pill>
      </>
    );
  } else if (over) {
    const status = lost ? t('踩到地雷') : opened === gems ? t('全部挖開') : t('已領取');
    pills = (
      <>
        <Pill tone={lost ? 'lose' : 'win'}>{status}</Pill>
        <Pill>
          {tx('已挖開 {n} 格', { n: <b>{opened}</b> })}
        </Pill>
      </>
    );
  } else {
    pills = (
      <>
        <Pill>
          {tx('下一格 {mult}', { mult: <b>{view.next != null ? fmtMult(view.next) : fmtMult(mult)}</b> })}
        </Pill>
        <Pill>
          {tx('已挖開 {n} 格', { n: <b>{opened}</b> })}
        </Pill>
      </>
    );
  }

  const announce = over ? (lost ? t('踩到地雷，這一局歸零') : t('領取 {mult}', { mult: fmtMult(mult) })) : t('目前倍率 {mult}', { mult: fmtMult(mult) });

  const stage = (
    <div className="mines-stage" data-phase={phase} data-outcome={outcome} data-still={full ? undefined : ''}>
      <div className="mines-head">
        <Multiplier value={mult} tone={tone} full={full} />
        <div className="mines-pills">{pills}</div>
        <span className="sr-only" aria-live="polite">
          {announce}
        </span>
      </div>
      <div className="mines-board" role="group" aria-label={t('礦格')} data-outcome={outcome} data-shake={lost && full ? '' : undefined}>
        {TILES.map((i) => {
          const st = stateOf(i);
          const isFresh = fresh === i && st === 'gem';
          const tappable = phase === 'active' && st === 'cover';
          return (
            <button
              key={i}
              type="button"
              className="mines-tile"
              data-state={st}
              data-pending={pending === i ? '' : undefined}
              disabled={!tappable}
              aria-label={tileLabel(i, st)}
              style={{ '--d': `${delayOf(i)}ms`, '--o': Math.min(order.get(i) ?? 0, 16) } as CSSProperties}
              onClick={() => {
                if (!tappable || lock.current || round.busy) return;
                haptic('light');
                void dig(i);
              }}
            >
              <span className="mines-well" />
              {st === 'gem' || st === 'ghost-gem' ? <Gem className="mines-gem" /> : null}
              {st === 'hit' || st === 'ghost-mine' ? <Bomb className="mines-bomb" hit={st === 'hit'} /> : null}
              {st === 'hit' && full ? <span className="mines-ring" /> : null}
              {isFresh && full
                ? SPARKS.map(([x, y], k) => <span key={`${i}-${k}`} className="mines-spark" style={{ '--sx': x, '--sy': y, '--k': k } as CSSProperties} />)
                : null}
              <span className="mines-cover">
                <span className="mines-mark" />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const controls = (
    <Segmented<MinesCount>
      value={mines}
      onChange={(v) => {
        setMines(v);
        if (phase === 'done') {
          setPhase('idle');
          setView(null);
          setExposed(false);
          setFresh(null);
        }
      }}
      options={MINES_OPTIONS.map((m) => ({ value: m, label: t('{n} 顆雷', { n: m }) }))}
      label={t('地雷數')}
      disabled={playing}
    />
  );

  const value = bet.amount * mult;
  const actions =
    phase === 'active'
      ? [
          { label: t('隨機挖一格'), tone: 'secondary' as const, onPress: digRandom },
          opened > 0
            ? { label: t('領取 {mult}', { mult: fmtMult(mult) }), tone: 'success' as const, detail: t('回購 {amount}', { amount: fmtMoney(value) }), onPress: collect, loading: collecting }
            : { label: t('領取'), tone: 'success' as const, detail: t('先挖開一格'), onPress: collect, disabled: true },
        ]
      : [
          {
            label: phase === 'done' || phase === 'ending' ? t('再來一局') : t('開始'),
            detail: t('挖越多倍率越高'),
            onPress: begin,
            loading: phase === 'starting',
            disabled: phase === 'ending' || !bet.valid,
          },
        ];

  const sample = [1, 3, 5].map((k) => t('{n} 格 {mult}', { n: k, mult: fmtMult(minesMultiplier(mines, k)) })).join(t('、'));

  return (
    <GameScreen
      gameId="mines"
      stage={stage}
      controls={controls}
      actions={actions}
      roundActive={playing}
      rules={
        <>
          <p>{t('5×5 的礦格裡藏著寶石和地雷。開始前先選地雷數：3、5 或 10 顆。')}</p>
          <p>{t('每挖開一顆寶石，可領取的倍率就往上加，隨時可以按「領取」收下目前的倍率；挖到地雷，這一局的回購價歸零。')}</p>
          <p>{t('地雷越多，倍率漲得越快，最高 {cap}。{mines} 顆雷時：挖開 {sample}。', { cap: fmtMult(MINES_CAP), mines, sample })}</p>
          <p>{t('把所有寶石都挖開會自動領取。')}</p>
        </>
      }
    />
  );
}
