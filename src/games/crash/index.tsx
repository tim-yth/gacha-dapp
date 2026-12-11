// 火箭: the multiplier climbs with the rocket; collect before it blows up.
// Timing follows the server clock (play.createdAt + serverNow offset); wait() learns the
// outcome while the curve runs locally; 領取 sends the multiplier on screen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import type { RoundResponse } from '../../../shared/api-types';
import { ApiFailure } from '../../api/client';
import { Switch } from '../../ui/controls';
import { TargetSlider } from '../limbo/TargetSlider';
import { CRASH_MAX, CRASH_TARGET_MAX, CRASH_TARGET_MIN, crashMsFor } from '../../../shared/games/crash';
import type { CrashView } from '../../../shared/games/crash';
import { Flight } from './flight';
import { t, useLocale } from '../../lib/i18n';
import './crash.css';

type Phase = 'idle' | 'igniting' | 'flying' | 'won' | 'lost';
type Round = RoundResponse<CrashView>;

// Behind the floating title and the bet panel: the same night sky as the stage, so the scene
// runs edge to edge and the glass panel picks up its colour.
const SKY =
  'linear-gradient(to bottom, light-dark(#14204d, #03050c) 0%, light-dark(#14204d, #03050c) 12%, light-dark(#6d7fc9, #1b2656) 62%, light-dark(#6d7fc9, #1b2656) 100%)';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/** Deterministic star field (fractions of the field). */
function makeStars(n: number) {
  let s = 1234567;
  const rnd = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  return Array.from({ length: n }, (_, i) => ({
    x: rnd() * 100,
    y: rnd() * 100,
    r: 0.8 + rnd() * 1.5,
    o: 0.35 + rnd() * 0.55,
    tw: i % 4 === 0,
    td: rnd() * 3,
    dur: 2 + rnd() * 2.5,
  }));
}

function Rocket() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="crash-flame-g" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#fff6c8" />
          <stop offset="0.35" stopColor="#ffc34d" />
          <stop offset="0.75" stopColor="#ff6a2b" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ff3b30" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="crash-body-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#e9ecf6" />
          <stop offset="1" stopColor="#bcc3db" />
        </linearGradient>
        <radialGradient id="crash-win-g" cx="0.35" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#9fd8ff" />
          <stop offset="0.5" stopColor="#2a64d8" />
          <stop offset="1" stopColor="#13306f" />
        </radialGradient>
      </defs>
      <g className="crash-flame">
        <path d="M15 32 C11 25.5 1 26 -16 32 C1 38 11 38.5 15 32 Z" fill="url(#crash-flame-g)" />
        <path d="M15 32 C12.5 29.4 7 29.6 0 32 C7 34.4 12.5 34.6 15 32 Z" fill="#fffbe6" opacity="0.9" />
      </g>
      <path d="M21 24.2 L14.5 15.5 C14 14.8 14.6 14 15.4 14.2 L27 18.8 Z" fill="#ff453a" />
      <path d="M21 39.8 L14.5 48.5 C14 49.2 14.6 50 15.4 49.8 L27 45.2 Z" fill="#d92d24" />
      <rect x="14.2" y="28" width="5" height="8" rx="1.6" fill="#6b7389" />
      <path d="M18.5 24 H41 C48.5 24 54.5 27.4 57.5 32 C54.5 36.6 48.5 40 41 40 H18.5 C17.4 40 16.5 39.1 16.5 38 V26 C16.5 24.9 17.4 24 18.5 24 Z" fill="url(#crash-body-g)" />
      <path d="M46 24.8 C51.2 26 55.4 28.6 57.5 32 C55.4 35.4 51.2 38 46 39.2 C47.4 37 48.2 34.6 48.2 32 C48.2 29.4 47.4 27 46 24.8 Z" fill="#ff453a" />
      <path d="M22 32 H30" stroke="#ff453a" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="37.5" cy="32" r="4.6" fill="#c9d0e6" />
      <circle cx="37.5" cy="32" r="3.5" fill="url(#crash-win-g)" />
      <circle cx="36.3" cy="30.8" r="1.1" fill="#fff" opacity="0.85" />
    </svg>
  );
}

const BITS = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.3;
  const d = 46 + (i % 4) * 14;
  return {
    dx: `${(Math.cos(a) * d).toFixed(1)}px`,
    dy: `${(Math.sin(a) * d + 26).toFixed(1)}px`,
    rot: `${(i * 67) % 360}deg`,
    c: ['#ffd27a', '#ff9f43', '#ff453a', '#ffffff'][i % 4],
  };
});

export default function Game() {
  useLocale();
  const bet = useBet('crash');
  const round = useRound<CrashView>('crash');
  const full = useFullMotion();
  const [phase, setPhase] = useState<Phase>('idle');
  const [auto, setAuto] = useState(false);
  const [target, setTarget] = useState(2);
  const [live, setLive] = useState(1);
  const [collected, setCollected] = useState<number | null>(null);
  const [cashingOut, setCashingOut] = useState(false);
  const [boom, setBoom] = useState<{ x: number; y: number; cp: number; key: number; lost: boolean } | null>(null);
  const [inFlight, setInFlight] = useState(false);
  const [history, setHistory] = useState<number[]>([]);
  const [caption, setCaption] = useState('');

  const stageRef = useRef<HTMLDivElement>(null);
  const curveRef = useRef<SVGPathElement>(null);
  const glowRef = useRef<SVGPathElement>(null);
  const areaRef = useRef<SVGPathElement>(null);
  const padRef = useRef<SVGRectElement>(null);
  const rocketRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLSpanElement>(null);
  const starsRef = useRef<HTMLDivElement>(null);
  const gridLineRefs = useRef<SVGLineElement[]>([]);
  const gridLabelRefs = useRef<SVGTextElement[]>([]);
  const puffRefs = useRef<HTMLDivElement[]>([]);
  const flight = useRef<Flight | null>(null);
  const alive = useRef(true);
  const playId = useRef<string | null>(null);
  const settled = useRef(false);
  const cashing = useRef(false);
  const resumed = useRef(false);
  const lastLabelAt = useRef(0);

  const stars = useMemo(() => makeStars(72), []);

  useLayoutEffect(() => {
    const f = new Flight({
      stage: stageRef.current!,
      curve: curveRef.current!,
      glow: glowRef.current!,
      area: areaRef.current!,
      pad: padRef.current!,
      rocket: rocketRef.current!,
      hero: heroRef.current!,
      stars: starsRef.current!,
      gridLines: gridLineRefs.current,
      gridLabels: gridLabelRefs.current,
      puffs: puffRefs.current,
    });
    flight.current = f;
    const el = stageRef.current!;
    const ro = new ResizeObserver(() => f.resize(el.clientWidth, el.clientHeight));
    ro.observe(el);
    f.resize(el.clientWidth, el.clientHeight);
    return () => {
      ro.disconnect();
      f.stop();
    };
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (flight.current) flight.current.motion = full;
  }, [full]);

  // Throttled label for the 領取 button (the hero number itself updates every frame).
  useEffect(() => {
    const f = flight.current!;
    f.onTick = (m) => {
      const now = performance.now();
      if (now - lastLabelAt.current > 90) {
        lastLabelAt.current = now;
        setLive(m);
      }
    };
  }, []);

  const flying = phase === 'igniting' || phase === 'flying';

  function begin(r: Round, clientMid: number) {
    const f = flight.current!;
    const tgt = r.view.target;
    f.start(r.play.createdAt, r.serverNow - clientMid, tgt !== null ? crashMsFor(tgt) : crashMsFor(CRASH_MAX));
    playId.current = r.play.id;
    settled.current = false;
    setPhase('flying');
    setCaption(tgt !== null ? t('到 {mult} 自動領取', { mult: `${tgt.toFixed(2)}x` }) : t('隨時按下領取'));
    void waitFor(r.play.id);
  }

  async function waitFor(id: string) {
    for (let tries = 0; tries < 8; tries++) {
      let w: Round;
      try {
        w = await round.wait();
      } catch {
        await sleep(800);
        continue;
      }
      if (!alive.current || playId.current !== id || settled.current) return;
      if (w.done) {
        settle(w);
        return;
      }
    }
  }

  function settle(r: Round) {
    if (settled.current || playId.current !== r.play.id) return;
    settled.current = true;
    const f = flight.current!;
    const v = r.view;
    const cp = v.crashPoint ?? 1;
    const won = v.cashedOutAt != null && v.cashedOutAt > 0;
    if (won) {
      const at = v.cashedOutAt!;
      sfx('cashout');
      f.freezeHero(at.toFixed(2) + 'x');
      setCollected(at);
      setPhase('won');
      setInFlight(true);
      setCaption(t('已領取 · 回購 {amount}', { amount: fmtMoney(r.play.payout ?? 0) }));
    }
    f.onArrive = () => explode(r, !won);
    f.flyTo(cp, won ? 1300 : 260);
  }

  function explode(r: Round, lost: boolean) {
    if (!alive.current) return;
    const f = flight.current!;
    const p = f.tip();
    const cp = r.view.crashPoint ?? 1;
    setInFlight(false);
    setHistory((h) => [cp, ...h].slice(0, 6));
    setBoom({ x: p.x, y: p.y, cp, key: Date.now(), lost });
    if (lost) {
      sfx('crash');
      f.freezeHero(cp.toFixed(2) + 'x');
      setPhase('lost');
      setCaption(cp <= 1 ? t('起飛就爆炸了') : t('爆炸了，沒來得及領取'));
    }
    void (async () => {
      await sleep(lost ? 820 : 700);
      if (!alive.current) return;
      await round.finish(r);
    })();
  }

  async function launch() {
    if (flying || inFlight || !bet.valid) return;
    haptic('medium');
    sfx('rocket');
    const f = flight.current!;
    f.reset();
    settled.current = false;
    setBoom(null);
    setCollected(null);
    setLive(1);
    setPhase('igniting');
    setCaption(t('點火中'));
    const t0 = Date.now();
    let r: Round;
    try {
      r = await round.start({ target: auto ? target : null });
    } catch {
      if (alive.current) {
        setPhase('idle');
        setCaption('');
      }
      return;
    }
    if (!alive.current) return;
    begin(r, (t0 + Date.now()) / 2);
  }

  async function cashout() {
    if (phase !== 'flying' || settled.current || cashing.current) return;
    cashing.current = true;
    // 點下去當下就停住：火箭、曲線、數字都停在這個倍率（不再跟伺服器時鐘往上飛），
    // 按鈕進 loading 不能再按，文案說明已送出。全部在 await round.act 之前同步做完。
    // 錢的結算仍以伺服器為準（server/rounds.ts crashAction 會用伺服器當下倍率封頂，
    // 過了 ends_at 就直接判爆），回來後 settle 從停住的位置飛到爆點。
    const f = flight.current!;
    f.hold();
    const at = f.shown();
    f.freezeHero(at.toFixed(2) + 'x');
    setCashingOut(true);
    haptic('heavy');
    setCaption(t('領取 {mult} 已送出，等伺服器確認…', { mult: `${at.toFixed(2)}x` }));
    try {
      const r = await round.act({ type: 'cashout', at });
      if (r.done) settle(r);
    } catch (e) {
      // Already over (the error carries the settled round) or a hiccup: wait() settles it.
      const over = e instanceof ApiFailure ? (e.body as { round?: Round } | null)?.round : undefined;
      if (over?.done) settle(over);
      // 還沒結算就回到伺服器時鐘：火箭直接追上真正的倍率，按鈕恢復可按。
      if (!settled.current && alive.current) {
        f.resume();
        setCaption(t('隨時按下領取'));
      }
    } finally {
      cashing.current = false;
      setCashingOut(false);
    }
  }

  // Resume a flight that was in progress when the screen opened.
  useEffect(() => {
    const rr = round.round;
    if (resumed.current || !rr || rr.done || rr.play.game !== 'crash' || phase !== 'idle') return;
    resumed.current = true;
    if (rr.view.target !== null) {
      setAuto(true);
      setTarget(rr.view.target);
    }
    begin(rr, Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round.round]);

  const shownLive = phase === 'flying' ? live : 1;
  const idleCaption = auto ? t('到 {mult} 自動領取 · 回購 {amount}', { mult: `${target.toFixed(2)}x`, amount: fmtMoney(payoutOf(bet.amount, target)) }) : t('倍率一路往上，爆炸前記得領取');
  const stageState = phase;

  const stage = (
    <div
      className="crash-stage"
      ref={stageRef}
      data-state={stageState}
      data-flight={inFlight ? '' : undefined}
      data-boom={boom ? '' : undefined}
      data-shake={boom?.lost && full ? '' : undefined}
      data-pop={phase === 'won' || phase === 'lost' ? '' : undefined}
    >
      <div className="crash-stars" ref={starsRef} aria-hidden="true">
        {stars.map((s, i) => (
          <span
            key={i}
            className="crash-star"
            data-tw={s.tw ? '' : undefined}
            style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.r, height: s.r, opacity: s.o, '--o': s.o, '--td': `${s.td}s`, '--tw': `${s.dur}s` } as CSSProperties}
          />
        ))}
      </div>
      <div className="crash-shaker">
        <svg className="crash-plot" aria-hidden="true">
          <defs>
            <linearGradient id="crash-area-g" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="crash-area-stop" stopOpacity="0.09" />
              <stop offset="0.85" className="crash-area-stop" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g className="crash-grid">
            {Array.from({ length: 6 }, (_, i) => (
              <g key={i}>
                <line ref={(el) => { if (el) gridLineRefs.current[i] = el; }} />
                <text ref={(el) => { if (el) gridLabelRefs.current[i] = el; }} textAnchor="end" />
              </g>
            ))}
          </g>
          <rect ref={padRef} className="crash-pad" width="32" height="4" rx="2" />
          <path ref={areaRef} fill="url(#crash-area-g)" />
          <path ref={glowRef} className="crash-curve-glow" />
          <path ref={curveRef} className="crash-curve" />
        </svg>
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className="crash-puff" ref={(el) => { if (el) puffRefs.current[i] = el; }} />
        ))}
        <div className="crash-rocket" ref={rocketRef}>
          <Rocket />
        </div>
        {boom ? (
          <div className="crash-boom" key={boom.key} style={{ transform: `translate(${boom.x}px, ${boom.y}px)` }}>
            <div className="crash-boom-smoke" />
            <div className="crash-boom-flash" />
            <div className="crash-boom-ring" />
            {BITS.map((b, i) => (
              <span key={i} className="crash-boom-bit" style={{ '--dx': b.dx, '--dy': b.dy, '--rot': b.rot, '--c': b.c } as CSSProperties} />
            ))}
          </div>
        ) : null}
        {boom ? (
          <div
            className="crash-tag"
            key={'t' + boom.key}
            style={{
              left: 0,
              top: 0,
              '--tx': `${Math.min(Math.max(boom.x - 44, 8), (stageRef.current?.clientWidth ?? 300) - 110)}px`,
              '--ty': `${Math.max(boom.y - 62, 8)}px`,
              transform: 'translate(var(--tx), var(--ty))',
            } as CSSProperties}
          >
            {t('爆在 {mult}', { mult: `${boom.cp.toFixed(2)}x` })}
          </div>
        ) : null}
      </div>
      {history.length ? (
        <div className="crash-history" aria-label={t('最近幾局的爆點')}>
          {history.map((h, i) => (
            <span key={i} className="crash-pill" data-hi={h >= 2 ? '' : undefined} data-lo={h < 1.2 ? '' : undefined}>{h.toFixed(2)}x</span>
          ))}
        </div>
      ) : null}
      <div className="crash-hud">
        <span className="crash-mult" ref={heroRef} aria-live="off">1.00x</span>
        <span className="crash-caption">{phase === 'idle' ? idleCaption : caption}</span>
      </div>
    </div>
  );

  const controls = (
    <TargetSlider
      value={target}
      onChange={setTarget}
      min={CRASH_TARGET_MIN}
      max={CRASH_TARGET_MAX}
      disabled={!auto || flying || inFlight}
      label={t('自動領取')}
      valueText={auto ? undefined : t('關閉')}
      leading={
        <span className="crash-auto-switch">
          <Switch checked={auto} onChange={setAuto} label={t('自動領取')} disabled={flying || inFlight} />
        </span>
      }
    />
  );

  const actions = flying
    ? [{
        label: cashingOut ? t('領取中…') : phase === 'igniting' ? t('點火中') : t('領取 {mult}', { mult: fmtMult(shownLive) }),
        detail: t('回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, shownLive)) }),
        tone: 'success' as const,
        onPress: cashout,
        loading: cashingOut,
        disabled: phase !== 'flying' || cashingOut,
      }]
    : inFlight
      ? [{ label: t('已領取 {mult}', { mult: fmtMult(collected ?? 0) }), detail: t('回購 {amount}', { amount: fmtMoney(bet.amount * (collected ?? 0)) }), tone: 'success' as const, onPress: () => {}, disabled: true }]
      : [{
          label: t('開始'),
          detail: auto ? t('到 {mult} 自動領取 · 回購 {amount}', { mult: `${target.toFixed(2)}x`, amount: fmtMoney(payoutOf(bet.amount, target)) }) : t('回購 = 金額 × 領取倍率'),
          onPress: launch,
          disabled: !bet.valid,
        }];

  return (
    <GameScreen
      gameId="crash"
      stage={stage}
      stageBackground={SKY}
      stageTone="dark"
      controls={controls}
      actions={actions}
      roundActive={flying || inFlight}
      rules={
        <>
          <p>{t('按下開始，火箭起飛，倍率從 1.00x 一路往上。在火箭爆炸前按「領取」，就用當下的倍率回購。')}</p>
          <p>{t('也可以打開「自動領取」設定倍率，飛到那裡就自動幫你領。')}</p>
          <p>{t('每一局的爆點在開始前就決定好了，最高 {max}；約 1% 的局會在起飛時就爆炸。不論在哪個倍率領取，長期回購率都是 99%。', { max: `${CRASH_MAX.toFixed(2)}x` })}</p>
        </>
      }
    />
  );
}
