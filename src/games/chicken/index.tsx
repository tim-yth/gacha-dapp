// 小雞過馬路: cross up to 8 lanes; every safe lane raises the collect value, a car ends the round.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import { Segmented } from '../../ui/controls';
import { CHICKEN_DIFFICULTIES, CHICKEN_LANES, chickenMultipliers, chickenStep } from '../../../shared/games/chicken';
import type { ChickenDifficulty, ChickenView } from '../../../shared/games/chicken';
import type { RoundResponse } from '../../../shared/api-types';
import { Board } from './Board';
import type { BoardFx } from './Board';
import { t, useLocale } from '../../lib/i18n';
import './chicken.css';

type Phase = 'idle' | 'active' | 'done';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));
const isDifficulty = (d: unknown): d is ChickenDifficulty => CHICKEN_DIFFICULTIES.some((x) => x.id === d);

/** Big multiplier that rolls to its new value (text written directly, no re-render per frame). */
function RollingMult({ value, full }: { value: number; full: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = shown.current;
    const to = value;
    if (!full || from === to) {
      shown.current = to;
      el.textContent = fmtMult(to);
      return;
    }
    if (to > from) el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' });
    let raf = 0;
    const t0 = performance.now();
    const D = 420;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / D);
      const e = 1 - Math.pow(1 - p, 3);
      shown.current = from + (to - from) * e;
      el.textContent = fmtMult(shown.current);
      if (p < 1) raf = requestAnimationFrame(tick);
      else shown.current = to;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      shown.current = to;
      el.textContent = fmtMult(to);
    };
  }, [value, full]);
  return <span ref={ref} className="chicken-mult-num" />;
}

export default function Game() {
  useLocale();
  const bet = useBet('chicken');
  const round = useRound<ChickenView>('chicken');
  const full = useFullMotion();
  const [difficulty, setDifficulty] = useState<ChickenDifficulty>('medium');
  const [phase, setPhase] = useState<Phase>('idle');
  const [lane, setLane] = useState(0);
  const [result, setResult] = useState<ChickenView | null>(null);
  /** The round's outcome is known and its ending is playing. */
  const [settling, setSettling] = useState(false);
  const [moving, setMoving] = useState(false);
  const fx = useRef<BoardFx | null>(null);
  const alive = useRef(true);
  const lock = useRef(false);
  const starting = useRef(false);
  const seenPlay = useRef<string | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Resume an unfinished round (the kit loads it on mount).
  const active = round.round && !round.round.done ? round.round : null;
  useEffect(() => {
    if (!active || starting.current || lock.current || seenPlay.current === active.play.id) return;
    seenPlay.current = active.play.id;
    const v = active.view;
    const p = active.play.params as { difficulty?: unknown } | null;
    const d = isDifficulty(v.difficulty) ? v.difficulty : isDifficulty(p?.difficulty) ? p.difficulty : 'medium';
    setDifficulty(d);
    setResult(null);
    setLane(v.lane);
    setPhase('active');
    fx.current?.place(v.lane);
  }, [active]);

  const table = chickenMultipliers(difficulty);
  const step = chickenStep(difficulty);
  const stake = round.round?.play.amount ?? bet.amount;
  const busy = moving || settling || round.busy;

  async function start() {
    if (lock.current || round.busy || !bet.valid) return;
    lock.current = true;
    starting.current = true;
    setMoving(true);
    sfx('click');
    try {
      const r = await round.start({ difficulty });
      if (!alive.current) return;
      seenPlay.current = r.play.id;
      setResult(null);
      setLane(r.view.lane);
      setPhase('active');
      fx.current?.respawn();
    } catch {
      // the kit already shows what went wrong; keep the last result on screen
    } finally {
      starting.current = false;
      lock.current = false;
      if (alive.current) setMoving(false);
    }
  }

  async function settle(r: RoundResponse<ChickenView>) {
    setResult(r.view);
    setLane(Math.min(r.view.lane, CHICKEN_LANES));
    setPhase('done');
    await sleep(full ? 700 : 260);
    if (!alive.current) return;
    try {
      await round.finish(r);
    } finally {
      lock.current = false;
      if (alive.current) {
        setSettling(false);
        setMoving(false);
      }
    }
  }

  async function cross() {
    if (lock.current || round.busy || phase !== 'active' || lane >= CHICKEN_LANES) return;
    lock.current = true;
    setMoving(true);
    const from = lane;
    fx.current?.crouch();
    let r: RoundResponse<ChickenView>;
    try {
      r = await round.act({ type: 'cross' });
    } catch {
      fx.current?.uncrouch();
      lock.current = false;
      if (alive.current) setMoving(false);
      return;
    }
    if (!alive.current) return;
    const v = r.view;
    if (!r.done) {
      await fx.current?.hop(from, v.lane);
      if (!alive.current) return;
      sfx('coin');
      haptic('selection');
      setLane(v.lane);
      lock.current = false;
      setMoving(false);
      return;
    }
    setSettling(true);
    if (v.hitLane != null) {
      await fx.current?.hit(from, v.hitLane + 1);
    } else {
      // all lanes crossed: the round collects by itself
      await fx.current?.hop(from, v.lane);
      if (!alive.current) return;
      sfx('coin');
      setLane(v.lane);
      await fx.current?.hop(v.lane, CHICKEN_LANES + 1);
      if (!alive.current) return;
      await fx.current?.celebrate();
    }
    if (!alive.current) return;
    await settle(r);
  }

  async function cashout() {
    if (lock.current || round.busy || phase !== 'active' || lane < 1) return;
    lock.current = true;
    setMoving(true);
    setSettling(true);
    let r: RoundResponse<ChickenView>;
    try {
      r = await round.act({ type: 'cashout' });
    } catch {
      lock.current = false;
      if (alive.current) {
        setMoving(false);
        setSettling(false);
      }
      return;
    }
    if (!alive.current) return;
    void fx.current?.celebrate();
    await settle(r);
  }

  function pickDifficulty(d: ChickenDifficulty) {
    setDifficulty(d);
    if (phase === 'done' && !settling) {
      setPhase('idle');
      setResult(null);
      setLane(0);
      fx.current?.respawn();
    }
  }

  // ---- presentation ----
  const value = result ? result.multiplier : table[lane];
  const next = lane < CHICKEN_LANES ? table[lane + 1] : null;
  let tone: 'idle' | 'live' | 'win' | 'lose' = phase === 'active' ? 'live' : 'idle';
  let caption = t('每過一條 ×{step}，全過 {mult}', { step: step.toFixed(2), mult: fmtMult(table[CHICKEN_LANES]) });
  if (result) {
    tone = result.multiplier > 0 ? 'win' : 'lose';
    if (result.hitLane != null) caption = t('第 {n} 條有車，這局沒過', { n: result.hitLane + 1 });
    else if (result.lane >= CHICKEN_LANES) caption = t('{n} 條全過，回購 {amount}', { n: CHICKEN_LANES, amount: fmtMoney(payoutOf(stake, result.multiplier)) });
    else caption = t('過了 {n} 條，回購 {amount}', { n: result.lane, amount: fmtMoney(payoutOf(stake, result.multiplier)) });
  } else if (phase === 'active') {
    caption = lane === 0 ? t('下一條 {mult}', { mult: fmtMult(next ?? 1) }) : t('已過 {n} 條 · 下一條 {mult}', { n: lane, mult: next != null ? fmtMult(next) : '—' });
  }

  const stage = (
    <div className="chicken-stage" data-tone={tone}>
      <div className="chicken-hud" aria-live="polite">
        <div className="chicken-mult">
          <RollingMult value={value} full={full} />
        </div>
        <div className="chicken-caption">{caption}</div>
      </div>
      <Board
        difficulty={difficulty}
        lane={lane}
        showNext={phase !== 'done'}
        result={result}
        traffic={phase !== 'done' && !settling}
        full={full}
        fxRef={fx}
      />
    </div>
  );

  const locked = phase === 'active' || settling;
  const controls = (
    <Segmented
      value={difficulty}
      onChange={pickDifficulty}
      options={CHICKEN_DIFFICULTIES.map((d) => ({ value: d.id, label: t(d.name) }))}
      size="large"
      label={t('難度')}
      disabled={locked || moving}
    />
  );

  const actions =
    phase === 'active'
      ? [
          {
            label: t('過馬路'),
            detail: next != null ? t('下一條 {mult}', { mult: fmtMult(next) }) : undefined,
            onPress: cross,
            disabled: settling,
          },
          {
            label: lane >= 1 ? t('領取 {mult}', { mult: fmtMult(table[lane]) }) : t('領取'),
            detail: lane >= 1 ? t('回購 {amount}', { amount: fmtMoney(payoutOf(stake, table[lane])) }) : t('先過一條'),
            tone: 'success' as const,
            onPress: cashout,
            disabled: settling || lane < 1,
          },
        ]
      : [
          {
            label: phase === 'done' ? t('再來一局') : t('開始'),
            detail: t('每過一條 ×{step}', { step: step.toFixed(2) }),
            onPress: start,
            disabled: busy || !bet.valid,
          },
        ];

  return (
    <GameScreen
      gameId="chicken"
      stage={stage}
      controls={controls}
      actions={actions}
      roundActive={locked}
      rules={
        <>
          <p>{t('選好難度後開始。每按一次「過馬路」，小雞往前走一條車道；平安走過，倍率就往上加，隨時可以按「領取」拿走目前的回購價。')}</p>
          <p>{t('走進有車的車道，這局就歸零；8 條全部走過會自動領取。')}</p>
          <p>
            {t('每條車道平安的機會：簡單 96%、中等 85%、困難 70%、極限 50%。每過一條，倍率乘上 0.99 ÷ 平安機會，例如中等每條 ×{step}，8 條全過 {mult}。', { step: chickenStep('medium').toFixed(2), mult: fmtMult(chickenMultipliers('medium')[CHICKEN_LANES]) })}
          </p>
        </>
      }
    />
  );
}
