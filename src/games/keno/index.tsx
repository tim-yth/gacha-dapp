// 基諾 — pick 10 of 1–40; each round 10 numbers are drawn. The 8 × 5 board is
// the hero: drawn balls drop into the rail above it one by one and light their
// numbers on the board (hit = green), and the pay ladder below tracks the hit
// count live. The server decides the draw; this screen only animates r.view.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import { KENO_DRAWN, KENO_NUMBERS, KENO_PAY, KENO_PICKS } from '../../../shared/games/keno';
import type { KenoView } from '../../../shared/games/keno';
import { Button } from '../../ui';
import { fmtMoney, payoutOf, GameScreen, haptic, useBet, useFullMotion, useRound } from '../../game-kit';
import { chime, pegTick, pop, whoosh } from '../_shared/audio';
import { ResultBadge } from '../_shared/ResultBadge';
import { tx } from '../_shared/tx';
import { sleep, uiRandomInt, useAlive } from '../_shared/util';
import { Board } from './Board';
import type { TileState } from './Board';
import { Ladder } from './Ladder';
import { Rail } from './Rail';
import type { RailBalls } from './Rail';
import { Rules } from './Rules';
import { t, useLocale } from '../../lib/i18n';
import '../_shared/g3.css';
import './keno.css';

const STORE = 'g3:keno:picks';
const STEP = 170; // ms between balls
const IMPACT = 235; // first touchdown inside the 560 ms drop (keno.css keno-drop at 42%)
const CLEAR = 260; // old balls sink out of the rail
const SETTLE = 380; // last landing → result
const WAVE = 36; // quick-pick stagger

type Phase = 'idle' | 'drawing' | 'done';

interface Draw extends RailBalls {
  mult: number;
  payout: number;
  hits: number[];
}

function loadPicks(): number[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    if (!Array.isArray(raw)) return [];
    const ok = [...new Set(raw)].filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= KENO_NUMBERS);
    return ok.slice(0, KENO_PICKS).sort((a, b) => a - b);
  } catch {
    return [];
  }
}

function shake(el: HTMLElement | null, full: boolean) {
  if (!el?.animate) return;
  if (!full) {
    el.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: 320 });
    return;
  }
  el.animate(
    ['0', '-7px', '6px', '-4px', '2px', '0'].map((x) => ({ transform: `translateX(${x})` })),
    { duration: 420, easing: 'ease-out' },
  );
}

export default function KenoGame() {
  useLocale();
  const bet = useBet('keno');
  const round = useRound<KenoView>('keno');
  const full = useFullMotion();
  const alive = useAlive();

  const [picks, setPicks] = useState<number[]>(loadPicks);
  const [wave, setWave] = useState<Record<number, number> | null>(null);
  const [running, setRunning] = useState(false);
  const [phase, setPhaseState] = useState<Phase>('idle');
  const [draw, setDrawState] = useState<Draw | null>(null);
  const [ghost, setGhost] = useState<Draw | null>(null);
  const phaseRef = useRef<Phase>('idle');
  const drawRef = useRef<Draw | null>(null);
  const timers = useRef({ ghost: 0, wave: 0 });
  const counterRef = useRef<HTMLSpanElement>(null);

  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const setDraw = (d: Draw | null) => {
    drawRef.current = d;
    setDrawState(d);
  };
  const patchDraw = (key: string, patch: Partial<Draw>) => {
    const d = drawRef.current;
    if (d && d.key === key) setDraw({ ...d, ...patch });
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(picks));
    } catch {
      /* private mode: picks just are not remembered */
    }
  }, [picks]);

  useEffect(() => {
    const t = timers.current;
    return () => {
      window.clearTimeout(t.ghost);
      window.clearTimeout(t.wave);
    };
  }, []);

  /** The balls of the shown round sink out of the rail. */
  const retire = () => {
    const d = drawRef.current;
    if (!d) return;
    setDraw(null);
    setGhost(d);
    window.clearTimeout(timers.current.ghost);
    timers.current.ghost = window.setTimeout(() => setGhost(null), CLEAR + 80);
  };

  /** Editing picks or the amount clears the last result. */
  const clearResult = () => {
    if (phaseRef.current !== 'done') return;
    setPhase('idle');
    retire();
  };

  const lastAmount = useRef(bet.amount);
  useEffect(() => {
    if (lastAmount.current === bet.amount) return;
    lastAmount.current = bet.amount;
    clearResult(); // reads refs only
  }, [bet.amount]);

  const toggle = (n: number) => {
    if (running) return;
    const has = picks.includes(n);
    if (!has && picks.length >= KENO_PICKS) {
      haptic('warning');
      shake(counterRef.current, full);
      return;
    }
    haptic('selection');
    pegTick(has ? 0.05 : 0.08, has ? 0.85 : 1.2);
    clearResult();
    setWave(null);
    setPicks(has ? picks.filter((x) => x !== n) : [...picks, n].sort((a, b) => a - b));
  };
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  const onTap = useCallback((n: number) => toggleRef.current(n), []);

  const quickPick = () => {
    if (running) return;
    const pool = Array.from({ length: KENO_NUMBERS }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = uiRandomInt(i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const next = pool.slice(0, KENO_PICKS);
    const order: Record<number, number> = {};
    next.forEach((n, i) => (order[n] = i));
    clearResult();
    setWave(full ? order : null);
    setPicks([...next].sort((a, b) => a - b));
    window.clearTimeout(timers.current.wave);
    timers.current.wave = window.setTimeout(() => setWave(null), KENO_PICKS * WAVE + 700);
    if (full) {
      for (let i = 0; i < KENO_PICKS; i++) {
        window.setTimeout(() => alive.current && pegTick(0.05, 1 + i * 0.05), 40 + i * WAVE);
      }
    }
  };

  const clearPicks = () => {
    if (running || picks.length === 0) return;
    clearResult();
    setWave(null);
    setPicks([]);
  };

  const play = async () => {
    if (running || !bet.valid || picks.length !== KENO_PICKS) return;
    setRunning(true);
    setPhase('drawing');
    setWave(null);
    retire();
    if (full) whoosh(0.05);
    const t0 = performance.now();
    let r: RoundResponse<KenoView>;
    try {
      r = await round.start({ picks: [...picks] });
    } catch {
      if (alive.current) {
        setPhase('idle');
        setRunning(false);
      }
      return;
    }
    if (!alive.current) return;
    const v = r.view;
    const key = r.play.id;
    const mine = new Set(v.picks);
    const base: Draw = {
      key,
      drawn: v.drawn,
      picks: v.picks,
      shown: 0,
      lit: 0,
      mult: v.mult,
      payout: r.play.payout ?? r.play.amount * v.mult,
      hits: v.hits,
    };
    if (full) {
      await sleep(Math.max(0, CLEAR - (performance.now() - t0)));
      if (!alive.current) return;
      setDraw(base);
      // Ball i starts falling at i·STEP and touches down IMPACT later.
      const events: [number, 'drop' | 'land', number][] = [];
      for (let i = 0; i < KENO_DRAWN; i++) events.push([i * STEP, 'drop', i], [i * STEP + IMPACT, 'land', i]);
      events.sort((a, b) => a[0] - b[0]);
      const start = performance.now();
      let hitNo = 0;
      let buzzAt = 0;
      for (const [t, kind, i] of events) {
        const wait = start + t - performance.now();
        if (wait > 0) await sleep(wait);
        if (!alive.current) return;
        if (kind === 'drop') {
          patchDraw(key, { shown: i + 1 });
          continue;
        }
        patchDraw(key, { lit: i + 1 });
        if (mine.has(v.drawn[i])) {
          pop(1.55, 0.08);
          chime(hitNo++, 0.06);
        } else {
          pop(0.9 + i * 0.02, 0.06);
        }
        const now = performance.now();
        if (now - buzzAt > 140) {
          haptic('light');
          buzzAt = now;
        }
      }
      await sleep(SETTLE);
    } else {
      setDraw({ ...base, shown: KENO_DRAWN, lit: KENO_DRAWN });
      await sleep(250);
    }
    if (!alive.current) return;
    setPhase('done');
    await sleep(full ? (v.mult > 1 ? 1300 : 750) : 350);
    if (!alive.current) return;
    try {
      await round.finish(r);
    } finally {
      if (alive.current) setRunning(false);
    }
  };

  const pickSet = useMemo(() => new Set(picks), [picks]);
  const states = useMemo(() => {
    const lit = draw ? new Set(draw.drawn.slice(0, draw.lit)) : null;
    const done = phase === 'done' && draw !== null;
    return Array.from({ length: KENO_NUMBERS }, (_, i): TileState => {
      const n = i + 1;
      const mine = pickSet.has(n);
      if (lit?.has(n)) return mine ? 'hit' : 'drawn';
      if (mine) return done ? 'miss' : 'picked';
      return 'idle';
    });
  }, [draw, phase, pickSet]);
  const cheers = useMemo(() => {
    if (!draw) return null;
    const o: Record<number, number> = {};
    draw.hits.forEach((n, i) => (o[n] = i));
    return o;
  }, [draw]);

  const liveHits = draw ? draw.drawn.slice(0, draw.lit).filter((n) => pickSet.has(n)).length : null;
  const result = phase === 'done' && draw ? draw : null;
  const need = KENO_PICKS - picks.length;

  let head;
  if (result) {
    head = (
      <ResultBadge
        reduced={!full}
        result={{
          key: result.key,
          mult: result.mult,
          caption:
            result.mult > 0
              ? t('中 {n} 個 · 回購 {amount}', { n: result.hits.length, amount: fmtMoney(result.payout) })
              : t('中 {n} 個 · 沒有回購', { n: result.hits.length }),
        }}
      />
    );
  } else if (phase === 'drawing') {
    head = (
      <div className="keno-head-text" key="live">
        {draw && draw.lit > 0 ? (
          <span className="keno-live">
            {tx('中 {n} 個', { n: <b key={liveHits} className="keno-live-n">{liveHits}</b> })}
          </span>
        ) : (
          <span className="keno-head-title">{t('開獎中')}</span>
        )}
        <span className="g3-caption">{draw && draw.lit > 0 ? t('已開出 {lit} / {total}', { lit: draw.lit, total: KENO_DRAWN }) : t('開出 {n} 個號碼', { n: KENO_DRAWN })}</span>
      </div>
    );
  } else {
    head = (
      <div className="keno-head-text" key={need > 0 ? 'pick' : 'ready'}>
        <span className="keno-head-title">{need > 0 ? t('選 10 個號碼') : t('號碼選好了')}</span>
        <span className="g3-caption">{need > 0 ? t('開出 10 個，中越多回購越高') : t('按開始，開出 10 個號碼')}</span>
      </div>
    );
  }

  const stage = (
    <div className="g3-stage keno-stage" data-phase={phase} data-reduced={full ? undefined : ''}>
      <Rail balls={draw} ghost={ghost} waiting={phase === 'drawing' && (!draw || draw.shown === 0)} />
      <div className="keno-head">{head}</div>
      <Board
        states={states}
        wave={wave}
        waveStep={WAVE}
        cheers={cheers}
        locked={running}
        result={result ? (result.mult > 1 ? 'win' : 'lose') : undefined}
        onTap={onTap}
      />
      <Ladder hits={phase === 'idle' ? null : liveHits} />
    </div>
  );

  const controls = (
    <div className="keno-controls">
      <Button tone="secondary" size="small" className="keno-ctl" disabled={running} onClick={quickPick}>
        {t('隨機選號')}
      </Button>
      <Button tone="secondary" size="small" className="keno-ctl" disabled={running || picks.length === 0} onClick={clearPicks}>
        {t('清除')}
      </Button>
      <span ref={counterRef} className="keno-count" data-full={need === 0 || undefined}>
        {tx('已選 {count}', { count: <b>{picks.length}/{KENO_PICKS}</b> })}
      </span>
    </div>
  );

  return (
    <GameScreen
      gameId="keno"
      stage={stage}
      controls={controls}
      actions={[
        {
          label: t('開始'),
          onPress: () => void play(),
          disabled: running || !bet.valid || need > 0,
          detail: need > 0 ? t('再選 {n} 個號碼', { n: need }) : t('中 10 個回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, KENO_PAY[10])) }),
        },
      ]}
      roundActive={running}
      rules={<Rules />}
    />
  );
}
