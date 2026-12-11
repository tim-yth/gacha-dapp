// 滑軌: pick a target; a puck is flicked along a 1x–10x rail and wins the target when it
// stops at or beyond the flag.
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import { SLIDE_TARGET_MAX, SLIDE_TARGET_MIN, slideRailPosition } from '../../../shared/games/slide';
import type { SlideView } from '../../../shared/games/slide';
import { targetWinChance } from '../../../shared/games/limbo';
import { TargetSlider } from '../limbo/TargetSlider';
import { t, useLocale } from '../../lib/i18n';
import './slide.css';

const MAJOR = [1, 2, 3, 5, 10];
const MINOR = [1.25, 1.5, 1.75, 2.5, 4, 6, 7, 8, 9];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
/** Ease-out with a small overshoot, for the puck only. */
const easeOutBack = (t: number) => {
  const c1 = 0.7;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

export default function Game() {
  useLocale();
  const bet = useBet('slide');
  const round = useRound<SlideView>('slide');
  const full = useFullMotion();
  const [target, setTarget] = useState(2);
  const [phase, setPhase] = useState<'idle' | 'rolling' | 'done'>('idle');
  const [last, setLast] = useState<SlideView | null>(null);
  const [pops, setPops] = useState(0);
  const [history, setHistory] = useState<SlideView[]>([]);
  const moverRef = useRef<HTMLDivElement>(null);
  const trailRef = useRef<HTMLDivElement>(null);
  const multRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancelAnimationFrame(raf.current);
    };
  }, []);

  function place(p: number, value: number | null, trail = 0) {
    if (moverRef.current) moverRef.current.style.transform = `translateX(${(Math.min(1, Math.max(0, p)) * 100).toFixed(3)}%)`;
    if (trailRef.current) trailRef.current.style.width = `${trail.toFixed(1)}px`;
    if (value !== null && multRef.current) multRef.current.textContent = fmtMult(value);
  }

  function slideTo(result: number): Promise<void> {
    cancelAnimationFrame(raf.current);
    const pf = slideRailPosition(result);
    if (!full) {
      place(pf, result);
      return Promise.resolve();
    }
    const dur = 620 + 520 * pf;
    const w = trackRef.current?.clientWidth ?? 300;
    const t0 = performance.now();
    return new Promise((res) => {
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / dur);
        const speed = (3 * Math.pow(1 - t, 2) * pf * w) / dur; // px per ms
        const shown = Math.min(result, Math.floor(Math.pow(10, pf * easeOutCubic(t)) * 100) / 100);
        place(pf * easeOutBack(t), shown, Math.min(120, speed * 70));
        if (t < 1) raf.current = requestAnimationFrame(tick);
        else {
          place(pf, result, 0);
          res();
        }
      };
      raf.current = requestAnimationFrame(tick);
    });
  }

  useEffect(() => {
    if (phase === 'idle') place(0, 1);
  }, [phase]);

  const busy = phase === 'rolling';
  const chance = targetWinChance(target);

  async function play() {
    if (busy || round.busy || !bet.valid) return;
    haptic('light');
    sfx('click');
    setPhase('rolling');
    place(0, 1);
    let r;
    try {
      r = await round.start({ target });
    } catch {
      if (alive.current) setPhase(last ? 'done' : 'idle');
      return;
    }
    if (!alive.current) return;
    sfx('flip');
    await slideTo(r.view.result);
    if (!alive.current) return;
    setLast(r.view);
    setPhase('done');
    setPops((n) => n + 1);
    setHistory((h) => [r.view, ...h].slice(0, 7));
    await sleep(full ? 360 : 120);
    if (!alive.current) return;
    await round.finish(r);
  }

  const shownTarget = phase === 'done' && last ? last.target : target;
  const ft = slideRailPosition(shownTarget);
  const result = phase === 'done' && last ? (last.win ? 'win' : 'lose') : undefined;
  let caption = t('停在 {mult} 或更遠就贏', { mult: fmtMult(target) });
  if (phase === 'rolling') caption = t('滑動中');
  else if (phase === 'done' && last) caption = last.win ? t('停在 {mult}，贏了', { mult: fmtMult(last.result) }) : t('停在 {mult}，沒到 {target}', { mult: fmtMult(last.result), target: fmtMult(last.target) });

  const stage = (
    <div className="slide-stage" data-phase={phase} data-result={result} style={{ '--ft': ft } as CSSProperties}>
      {history.length ? (
        <div className="slide-history" aria-label={t('最近幾局')}>
          {history.map((h, i) => (
            <span key={history.length - i} className="slide-pill" data-win={h.win ? '' : undefined}>{fmtMult(h.result)}</span>
          ))}
        </div>
      ) : null}
      <div className="slide-hero">
        <span className="slide-mult" ref={multRef} key={pops} data-pop={pops && full ? '' : undefined} aria-live="polite">
          {phase === 'done' && last ? fmtMult(last.result) : '1.00x'}
        </span>
        <span className="slide-caption">{caption}</span>
      </div>
      <div className="slide-rail-wrap">
        <div className="slide-flag" aria-hidden="true">
          <span className="slide-flag-pill">{t('目標 {mult}', { mult: fmtMult(shownTarget) })}</span>
        </div>
        <div className="slide-rail" ref={trackRef}>
          <div className="slide-zone" />
          <div className="slide-ruler" aria-hidden="true">
            {MINOR.map((v) => <span key={v} className="slide-tick" style={{ left: `${slideRailPosition(v) * 100}%` }} />)}
            {MAJOR.map((v) => <span key={v} className="slide-tick" data-major="" style={{ left: `${slideRailPosition(v) * 100}%` }} />)}
          </div>
        </div>
        <div className="slide-puck-track" style={{ position: 'absolute', left: 26, right: 26, top: 0, height: 0 }} aria-hidden="true">
          <div ref={moverRef} style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: 0, willChange: 'transform' }}>
            <div className="slide-puck" style={{ left: 0 }}>
              <div className="slide-trail" ref={trailRef} />
              <div className="slide-puck-body" />
            </div>
          </div>
        </div>
        <div className="slide-labels" aria-hidden="true">
          {MAJOR.map((v) => <span key={v} style={{ left: `${slideRailPosition(v) * 100}%` }}>{v}x</span>)}
        </div>
      </div>
      <div className="slide-stats">
        <div className="slide-stat">
          <span className="slide-stat-label">{t('目標')}</span>
          <span className="slide-stat-value">{fmtMult(target)}</span>
        </div>
        <div className="slide-stat">
          <span className="slide-stat-label">{t('勝率')}</span>
          <span className="slide-stat-value">{(chance * 100).toFixed(2)}%</span>
        </div>
        <div className="slide-stat">
          <span className="slide-stat-label">{t('贏了回購')}</span>
          <span className="slide-stat-value">{fmtMoney(payoutOf(bet.amount, target))}</span>
        </div>
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="slide"
      stage={stage}
      controls={
        <TargetSlider
          value={target}
          onChange={(v) => {
            setTarget(v);
            if (phase === 'done') setPhase('idle');
          }}
          min={SLIDE_TARGET_MIN}
          max={SLIDE_TARGET_MAX}
          disabled={busy}
        />
      }
      roundActive={busy}
      actions={[{ label: busy ? t('滑動中') : t('開始'), detail: t('贏了回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, target)) }), onPress: play, disabled: busy || !bet.valid }]}
      rules={
        <>
          <p>{t('先選目標倍率，按下開始後圓盤會沿著滑軌滑出去；停在目標旗子上或更遠就贏，回購 = 金額 × 目標倍率。')}</p>
          <p>{t('滑軌從 1.00x 到 10.00x。勝率 = 99% ÷ 目標倍率，例如目標 2.00x 的勝率是 49.50%。')}</p>
          <p>{t('不論選哪個目標，長期回購率都是 99%。')}</p>
        </>
      }
    />
  );
}
