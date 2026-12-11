// 拋硬幣: call 正面 or 反面; the coin is tossed and a correct call pays 1.98x.
import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import { Segmented } from '../../ui/controls';
import { COIN_LABEL, FLIP_MULT } from '../../../shared/games/flip';
import type { CoinSide, FlipView } from '../../../shared/games/flip';
import { t, useLocale } from '../../lib/i18n';
import './flip.css';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const LAYERS = 9;

function starPath(cx: number, cy: number, R: number, r: number) {
  let d = '';
  for (let k = 0; k < 10; k++) {
    const a = ((-90 + k * 36) * Math.PI) / 180;
    const rr = k % 2 === 0 ? R : r;
    d += `${k === 0 ? 'M' : 'L'}${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`;
  }
  return d + 'Z';
}
const STAR = starPath(100, 92, 42, 18);

function Face({ side }: { side: CoinSide }) {
  const id = useId().replace(/:/g, '');
  const heads = side === 'heads';
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}b`} cx="0.34" cy="0.28" r="0.9">
          <stop offset="0" stopColor="#fff3c2" />
          <stop offset="0.42" stopColor="#f5c84a" />
          <stop offset="1" stopColor="#c4850f" />
        </radialGradient>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffeaa6" />
          <stop offset="0.55" stopColor="#d9a12a" />
          <stop offset="1" stopColor="#9c6508" />
        </linearGradient>
        <radialGradient id={`${id}s`} cx="0.36" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#dfe3ec" />
          <stop offset="1" stopColor="#9aa3b6" />
        </radialGradient>
        <mask id={`${id}m`}>
          <rect width="200" height="200" fill="#fff" />
          <circle cx="117" cy="80" r="33" fill="#000" />
        </mask>
      </defs>
      <circle cx="100" cy="100" r="99" fill={`url(#${id}r)`} />
      <circle cx="100" cy="100" r="87" fill={heads ? `url(#${id}b)` : `url(#${id}r)`} />
      {heads ? null : <circle cx="100" cy="100" r="70" fill={`url(#${id}s)`} />}
      <circle cx="100" cy="100" r={heads ? 80 : 76} fill="none" stroke={heads ? 'rgba(150,96,8,0.5)' : 'rgba(255,240,200,0.7)'} strokeWidth="1.6" strokeDasharray="1.6 4.4" strokeLinecap="round" />
      {heads ? (
        <>
          <path d={STAR} fill="#b07a12" opacity="0.55" transform="translate(1.6 2.2)" strokeLinejoin="round" />
          <path d={STAR} fill="#ffe592" stroke="#c98d17" strokeWidth="2.4" strokeLinejoin="round" />
          <text x="100" y="166" textAnchor="middle" fontSize="30" fontWeight="800" fill="#9a6408" fontFamily="var(--font-rounded)">{t('正')}</text>
        </>
      ) : (
        <>
          <circle cx="98" cy="90" r="36" fill="#7d8698" opacity="0.5" mask={`url(#${id}m)`} transform="translate(1.4 2)" />
          <circle cx="98" cy="90" r="36" fill="#f6f8fc" stroke="#8d96aa" strokeWidth="2.2" mask={`url(#${id}m)`} />
          <circle cx="133" cy="63" r="4" fill="#8d96aa" />
          <circle cx="146" cy="88" r="2.6" fill="#8d96aa" />
          <text x="100" y="158" textAnchor="middle" fontSize="28" fontWeight="800" fill="#5e6678" fontFamily="var(--font-rounded)">{t('反')}</text>
        </>
      )}
      <ellipse cx="74" cy="52" rx="38" ry="18" fill="#fff" opacity="0.16" transform="rotate(-28 74 52)" />
    </svg>
  );
}

export default function Game() {
  useLocale();
  const bet = useBet('flip');
  const round = useRound<FlipView>('flip');
  const full = useFullMotion();
  const [side, setSide] = useState<CoinSide>('heads');
  const [phase, setPhase] = useState<'idle' | 'tossing' | 'done'>('idle');
  const [last, setLast] = useState<FlipView | null>(null);
  const [lands, setLands] = useState(0);
  const [history, setHistory] = useState<FlipView[]>([]);
  const coinRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const angle = useRef(0);
  const raf = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancelAnimationFrame(raf.current);
    };
  }, []);

  function pose(a: number, lift: number, transition?: string) {
    const coin = coinRef.current;
    const sh = shadowRef.current;
    if (!coin || !sh) return;
    angle.current = a;
    const size = coin.clientWidth || 200;
    coin.style.transition = transition ?? 'none';
    coin.style.transform = `translateY(${(-lift * size * 0.55).toFixed(1)}px) scale(${(1 + 0.3 * lift).toFixed(4)}) rotateX(${a.toFixed(2)}deg)`;
    sh.style.transition = transition ?? 'none';
    sh.style.transform = `scale(${(1 - 0.45 * lift).toFixed(4)})`;
    sh.style.opacity = (1 - 0.6 * lift).toFixed(3);
  }

  // Idle: the coin shows the side you picked.
  useEffect(() => {
    if (phase !== 'idle') return;
    const want = side === 'heads' ? 0 : 180;
    const cur = angle.current;
    let next = cur - (((cur % 360) + 360) % 360) + want;
    if (next < cur - 180) next += 360;
    pose(next, 0, full ? 'transform 520ms var(--spring-snappy)' : 'none');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, phase]);

  function toss(result: CoinSide): Promise<void> {
    cancelAnimationFrame(raf.current);
    const a0 = angle.current;
    const want = result === 'heads' ? 0 : 180;
    const mod = ((a0 % 360) + 360) % 360;
    const aF = a0 + 360 * 5 + ((want - mod + 360) % 360);
    if (!full) {
      pose(aF, 0);
      return Promise.resolve();
    }
    const dur = 1150;
    const t0 = performance.now();
    return new Promise((res) => {
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / dur);
        const lift = 4 * t * (1 - t);
        const spin = 1 - Math.pow(1 - t, 2.1);
        pose(a0 + (aF - a0) * spin, lift);
        if (t < 1) raf.current = requestAnimationFrame(tick);
        else {
          pose(aF, 0);
          res();
        }
      };
      raf.current = requestAnimationFrame(tick);
    });
  }

  const busy = phase === 'tossing';

  async function play() {
    if (busy || round.busy || !bet.valid) return;
    haptic('medium');
    setPhase('tossing');
    pose(angle.current, 0, full ? 'transform 160ms var(--ease-out)' : 'none');
    if (coinRef.current && full) coinRef.current.style.transform += ' scale(0.94)';
    let r;
    try {
      r = await round.start({ side });
    } catch {
      if (alive.current) setPhase(last ? 'done' : 'idle');
      return;
    }
    if (!alive.current) return;
    sfx('flip');
    await toss(r.view.result);
    if (!alive.current) return;
    sfx('coin');
    setLast(r.view);
    setPhase('done');
    setLands((n) => n + 1);
    setHistory((h) => [r.view, ...h].slice(0, 8));
    await sleep(full ? 420 : 120);
    if (!alive.current) return;
    await round.finish(r);
  }

  const result = phase === 'done' && last ? (last.win ? 'win' : 'lose') : undefined;
  let title = t(COIN_LABEL[side]);
  let caption = t('猜中拿 {mult}', { mult: fmtMult(FLIP_MULT) });
  if (phase === 'tossing') caption = t('硬幣飛起來了');
  else if (phase === 'done' && last) {
    title = t(COIN_LABEL[last.result]);
    caption = last.win ? t('猜中了 · 回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, FLIP_MULT)) }) : t('你猜{side}，沒猜中', { side: t(COIN_LABEL[last.side]) });
  }

  const stage = (
    <div className="flip-stage" data-phase={phase} data-result={result}>
      {history.length ? (
        <div className="flip-history" aria-label={t('最近幾次的結果')}>
          {history.map((h, i) => (
            <span key={history.length - i} className="flip-dot" data-side={h.result} data-lose={h.win ? undefined : ''}>{h.result === 'heads' ? t('正') : t('反')}</span>
          ))}
        </div>
      ) : null}
      <div className="flip-arena">
        <div className="flip-glow" />
        <div className="flip-shadow" ref={shadowRef} />
        <div className="flip-coin" ref={coinRef} data-landed={lands && full && phase === 'done' ? '' : undefined}>
          {Array.from({ length: LAYERS }, (_, i) => (
            <div
              key={i}
              className="flip-layer"
              style={{ transform: `translateZ(calc(var(--coin) * ${((i / (LAYERS - 1)) * 0.066 - 0.033).toFixed(4)}))`, '--rim': i % 2 ? '#c08a1c' : '#d39f2d' } as CSSProperties}
            />
          ))}
          <div className="flip-face" data-side="heads"><Face side="heads" /></div>
          <div className="flip-face" data-side="tails"><Face side="tails" /></div>
        </div>
      </div>
      <div className="flip-hero">
        <span className="flip-title" key={lands} data-pop={lands && full ? '' : undefined}>{title}</span>
        <span className="flip-caption" aria-live="polite">{caption}</span>
      </div>
      <div className="flip-stats">
        <div className="flip-stat">
          <span className="flip-stat-label">{t('你猜')}</span>
          <span className="flip-stat-value">{t(COIN_LABEL[side])}</span>
        </div>
        <div className="flip-stat">
          <span className="flip-stat-label">{t('倍率')}</span>
          <span className="flip-stat-value">{fmtMult(FLIP_MULT)}</span>
        </div>
        <div className="flip-stat">
          <span className="flip-stat-label">{t('猜中回購')}</span>
          <span className="flip-stat-value">{fmtMoney(payoutOf(bet.amount, FLIP_MULT))}</span>
        </div>
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="flip"
      stage={stage}
      controls={
        <Segmented
          value={side}
          onChange={(v) => {
            setSide(v);
            if (phase === 'done') setPhase('idle');
          }}
          options={[
            { value: 'heads', label: t('正面') },
            { value: 'tails', label: t('反面') },
          ]}
          size="large"
          label={t('猜正面或反面')}
          disabled={busy}
        />
      }
      roundActive={busy}
      actions={[{ label: busy ? t('拋硬幣中') : t('拋硬幣'), detail: t('猜中回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, FLIP_MULT)) }), onPress: play, disabled: busy || !bet.valid }]}
      rules={
        <>
          <p>{t('先選正面或反面，按下拋硬幣。猜中就回購 金額 × {mult}，沒猜中是 0。', { mult: fmtMult(FLIP_MULT) })}</p>
          <p>{t('正反面機會各一半，長期回購率 99%。')}</p>
        </>
      }
    />
  );
}
