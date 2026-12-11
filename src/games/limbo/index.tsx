// 林波: pick a target; a multiplier is drawn and you win the target when it reaches it.
// The gauge (log scale 1x–100x, wider when the target is high) sweeps to the drawn value; the win
// zone starts at the target.
import { useEffect, useRef, useState } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import { LIMBO_RESULT_MAX, LIMBO_TARGET_MAX, LIMBO_TARGET_MIN, targetWinChance } from '../../../shared/games/limbo';
import type { LimboView } from '../../../shared/games/limbo';
import { TargetSlider } from './TargetSlider';
import { intlLocale } from '../../lib/format';
import { t, useLocale } from '../../lib/i18n';
import './limbo.css';

const CX = 100;
const CY = 98;
const R = 78;
const START = 135;
const SWEEP = 270;

/** Gauge top: 100x, or a power of ten comfortably above the target (at most the result cap). */
function gaugeMax(target: number): number {
  if (target <= 50) return 100;
  return Math.min(LIMBO_RESULT_MAX, 10 ** Math.ceil(Math.log10(target) + 0.3));
}
function gaugeTicks(max: number): number[] {
  if (max <= 100) return [1, 2, 5, 10, 20, 50, 100];
  const ticks: number[] = [];
  for (let v = 1; v <= max; v *= 10) ticks.push(v);
  return ticks;
}
const fracOf = (v: number, max: number) => Math.min(1, Math.max(0, Math.log(Math.max(1, v)) / Math.log(max)));
/** Win chance in percent: 2 decimals, or 2 significant digits when it is tiny (0.000099%). */
function fmtChance(p: number): string {
  const pct = p * 100;
  return (pct >= 0.01 ? pct.toFixed(2) : pct.toPrecision(2)) + '%';
}
function pt(f: number, r = R) {
  const a = ((START + SWEEP * f) * Math.PI) / 180;
  return { x: CX + r * Math.cos(a), y: CY + r * Math.sin(a) };
}
const ARC = (() => {
  const a = pt(0);
  const b = pt(1);
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)} A${R} ${R} 0 1 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
})();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3.2);

export default function Game() {
  useLocale();
  const [target, setTarget] = useState(2);
  const bet = useBet('limbo', target);
  const round = useRound<LimboView>('limbo');
  const full = useFullMotion();
  const [scale, setScale] = useState(100);
  const [phase, setPhase] = useState<'idle' | 'rolling' | 'done'>('idle');
  const [last, setLast] = useState<LimboView | null>(null);
  const [pops, setPops] = useState(0);
  const [history, setHistory] = useState<LimboView[]>([]);
  const progressRef = useRef<SVGPathElement>(null);
  const knobRef = useRef<SVGCircleElement>(null);
  const multRef = useRef<HTMLSpanElement>(null);
  const raf = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancelAnimationFrame(raf.current);
    };
  }, []);

  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const frac = (v: number) => fracOf(v, scale);

  /** Put the needle at value v (imperative, per frame). */
  function setNeedle(v: number) {
    const f = fracOf(v, scaleRef.current);
    progressRef.current?.setAttribute('stroke-dasharray', `${f.toFixed(4)} 2`);
    const p = pt(f);
    knobRef.current?.setAttribute('cx', p.x.toFixed(2));
    knobRef.current?.setAttribute('cy', p.y.toFixed(2));
    if (multRef.current) multRef.current.textContent = fmtMult(v);
  }

  function sweepTo(v: number): Promise<void> {
    cancelAnimationFrame(raf.current);
    if (!full) {
      setNeedle(v);
      return Promise.resolve();
    }
    const lv = Math.log(v);
    const dur = 480 + 420 * fracOf(v, scaleRef.current);
    const t0 = performance.now();
    return new Promise((res) => {
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / dur);
        setNeedle(Math.floor(Math.exp(lv * easeOut(t)) * 100) / 100);
        if (t < 1) raf.current = requestAnimationFrame(tick);
        else {
          setNeedle(v);
          res();
        }
      };
      raf.current = requestAnimationFrame(tick);
    });
  }

  useEffect(() => {
    if (phase === 'idle') setNeedle(1);
  }, [phase]);

  // The gauge follows the target while idle; during and after a round it keeps that round's scale.
  useEffect(() => {
    if (phase === 'idle') setScale(gaugeMax(target));
  }, [phase, target]);

  const busy = phase === 'rolling';
  const chance = targetWinChance(target);
  const ticks = gaugeTicks(scale);
  const tickFmt = new Intl.NumberFormat(intlLocale(), { notation: 'compact' });

  async function play() {
    if (busy || round.busy || !bet.valid) return;
    haptic('light');
    sfx('click');
    setPhase('rolling');
    setNeedle(1);
    let r;
    try {
      r = await round.start({ target });
    } catch {
      if (alive.current) setPhase(last ? 'done' : 'idle');
      return;
    }
    if (!alive.current) return;
    await sweepTo(r.view.result);
    if (!alive.current) return;
    setLast(r.view);
    setPhase('done');
    setPops((n) => n + 1);
    setHistory((h) => [r.view, ...h].slice(0, 7));
    await sleep(full ? 380 : 120);
    if (!alive.current) return;
    await round.finish(r);
  }

  const shownTarget = phase === 'done' && last ? last.target : target;
  const result = phase === 'done' && last ? (last.win ? 'win' : 'lose') : undefined;
  const ft = frac(shownTarget);
  const pin = pt(ft);
  let caption = t('開出的數字達到 {mult} 就贏', { mult: fmtMult(target) });
  if (phase === 'rolling') caption = t('開獎中');
  else if (phase === 'done' && last) caption = last.win ? t('開出 {mult}，贏了', { mult: fmtMult(last.result) }) : t('開出 {mult}，沒到 {target}', { mult: fmtMult(last.result), target: fmtMult(last.target) });

  const stage = (
    <div className="limbo-stage" data-phase={phase} data-result={result}>
      {history.length ? (
        <div className="limbo-history" aria-label={t('最近幾局')}>
          {history.map((h, i) => (
            <span key={history.length - i} className="limbo-pill" data-win={h.win ? '' : undefined}>{fmtMult(h.result)}</span>
          ))}
        </div>
      ) : null}
      <div className="limbo-gauge">
        <svg viewBox="0 0 200 180" aria-hidden="true">
          <path className="limbo-track" d={ARC} pathLength={1} />
          <path className="limbo-zone" d={ARC} pathLength={1} strokeDasharray={`${(1 - ft).toFixed(4)} 2`} strokeDashoffset={(-ft).toFixed(4)} />
          <path className="limbo-progress" ref={progressRef} d={ARC} pathLength={1} strokeDasharray="0 2" />
          {ticks.map((t) => {
            const f = frac(t);
            const a = pt(f, R + 11);
            const b = pt(f, R + 15);
            const label = `${tickFmt.format(t)}x`;
            // Push side labels further out so they clear their tick marks (longer labels need more room).
            const width = [...label].reduce((w, ch) => w + (ch > '\u2e7f' ? 2 : 1), 0);
            const l = pt(f, R + 23 + (7 + 4.5 * Math.max(0, width - 4)) * Math.abs(Math.cos(((START + SWEEP * f) * Math.PI) / 180)));
            return (
              <g key={t}>
                <line className="limbo-tick" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
                <text className="limbo-tick-label" x={l.x} y={l.y}>{label}</text>
              </g>
            );
          })}
          <circle className="limbo-target-pin" cx={pin.x} cy={pin.y} r={5.5} />
          <circle className="limbo-knob" ref={knobRef} cx={pt(0).x} cy={pt(0).y} r={8} />
        </svg>
        <div className="limbo-center">
          <span className="limbo-mult" ref={multRef} key={pops} data-pop={pops && full ? '' : undefined} aria-live="polite">
            {phase === 'done' && last ? fmtMult(last.result) : '1.00x'}
          </span>
          <span className="limbo-caption">{caption}</span>
        </div>
      </div>
      <div className="limbo-stats">
        <div className="limbo-stat">
          <span className="limbo-stat-label">{t('目標')}</span>
          <span className="limbo-stat-value">{fmtMult(target)}</span>
        </div>
        <div className="limbo-stat">
          <span className="limbo-stat-label">{t('勝率')}</span>
          <span className="limbo-stat-value">{fmtChance(chance)}</span>
        </div>
        <div className="limbo-stat">
          <span className="limbo-stat-label">{t('贏了回購')}</span>
          <span className="limbo-stat-value">{fmtMoney(payoutOf(bet.amount, target))}</span>
        </div>
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="limbo"
      maxPayoutMult={target}
      stage={stage}
      controls={
        <TargetSlider
          value={target}
          onChange={(v) => {
            setTarget(v);
            if (phase === 'done') setPhase('idle');
          }}
          min={LIMBO_TARGET_MIN}
          max={LIMBO_TARGET_MAX}
          disabled={busy}
          editable
        />
      }
      roundActive={busy}
      actions={[{ label: busy ? t('開獎中') : t('開始'), detail: t('贏了回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, target)) }), onPress: play, disabled: busy || !bet.valid }]}
      rules={
        <>
          <p>{t('先選一個目標倍率，按下開始會開出一個倍率；開出的數字達到目標就贏，回購 = 金額 × 目標倍率。')}</p>
          <p>{t('目標越高越難達到：勝率 = 99% ÷ 目標倍率，例如目標 2.00x 的勝率是 49.50%。目標最高 1,000,000.00x，可以拖動或直接輸入。')}</p>
          <p>{t('目標很高時，單局回購不能超過上限，可下的金額會跟著變小。')}</p>
          <p>{t('不論選哪個目標，長期回購率都是 99%。')}</p>
        </>
      }
    />
  );
}

