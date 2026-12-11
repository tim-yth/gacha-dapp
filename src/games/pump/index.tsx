// 氣球: pick a target; the balloon is pumped up from 1.00x and wins the target if it
// reaches it before bursting. The scene is driven by PumpRig (rig.ts) through refs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, useBet, useFullMotion, useRound } from '../../game-kit';
import { PUMP_TARGET_MAX, PUMP_TARGET_MIN } from '../../../shared/games/pump';
import type { PumpView } from '../../../shared/games/pump';
import { targetWinChance } from '../../../shared/games/limbo';
import { TargetSlider } from '../limbo/TargetSlider';
import { BASE_Y, BODY_H, KNOT_Y, NOZ_X, PumpRig, SHRED_COUNT, VB_H, VB_W, makeRigRefs, progressFor } from './rig';
import type { PumpRun } from './rig';
import { primePumpAudio } from './sounds';
import { t, useLocale } from '../../lib/i18n';
import './pump.css';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

// Balloon body at scale 1: bottom at BASE_Y, top at BASE_Y − BODY_H, half-width 92.
const TOP = BASE_Y - BODY_H;
const BODY = `M${NOZ_X} ${BASE_Y} C${NOZ_X - 52} ${BASE_Y - 8} ${NOZ_X - 92} ${BASE_Y - 60} ${NOZ_X - 92} ${BASE_Y - 116} C${NOZ_X - 92} ${TOP + 44} ${NOZ_X - 50} ${TOP} ${NOZ_X} ${TOP} C${NOZ_X + 50} ${TOP} ${NOZ_X + 92} ${TOP + 44} ${NOZ_X + 92} ${BASE_Y - 116} C${NOZ_X + 92} ${BASE_Y - 60} ${NOZ_X + 52} ${BASE_Y - 8} ${NOZ_X} ${BASE_Y} Z`;
const HOSE = `M86 284 C 126 312, 178 304, ${NOZ_X} 276`;
const GAUGE = { x: 318, y: 238, r: 30 };

function gaugePoint(p: number, r: number) {
  const a = ((-118 + 236 * p - 90) * Math.PI) / 180;
  return { x: GAUGE.x + r * Math.cos(a), y: GAUGE.y + r * Math.sin(a) };
}

export default function Game() {
  useLocale();
  const bet = useBet('pump');
  const round = useRound<PumpView>('pump');
  const full = useFullMotion();
  const [target, setTarget] = useState(2);
  const [phase, setPhase] = useState<'idle' | 'pumping' | 'done'>('idle');
  const [last, setLast] = useState<PumpView | null>(null);
  const [pops, setPops] = useState(0);
  const refs = useMemo(() => makeRigRefs(), []);
  const rig = useRef<PumpRig | null>(null);
  const run = useRef<PumpRun | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const r = new PumpRig(refs);
    rig.current = r;
    r.rest(false);
    return () => {
      alive.current = false;
      r.destroy();
    };
  }, [refs]);

  const busy = phase === 'pumping';
  const chance = targetWinChance(target);

  async function play() {
    if (busy || round.busy || !bet.valid) return;
    primePumpAudio();
    haptic('medium');
    const fresh = phase === 'done';
    setPhase('pumping');
    setLast(null);
    run.current = full ? rig.current!.pump(fresh) : rig.current!.still();
    let r;
    try {
      r = await round.start({ target });
    } catch {
      run.current.abort();
      if (alive.current) setPhase('idle');
      return;
    }
    if (!alive.current) return;
    const v = r.view;
    await run.current.land(v.win ? v.target : v.burst, v.win);
    if (!alive.current) return;
    haptic(v.win ? 'medium' : 'heavy');
    setLast(v);
    setPhase('done');
    setPops((n) => n + 1);
    await sleep(full ? 650 : 150);
    if (!alive.current) return;
    await round.finish(r);
  }

  const result = phase === 'done' && last ? (last.win ? 'win' : 'lose') : undefined;
  const shownTarget = phase === 'done' && last ? last.target : target;
  const tp = progressFor(shownTarget);
  const tIn = gaugePoint(tp, GAUGE.r - 12);
  const tOut = gaugePoint(tp, GAUGE.r - 2);
  let caption = t('撐到 {mult} 就贏', { mult: fmtMult(target) });
  if (phase === 'pumping') caption = t('充氣中');
  else if (phase === 'done' && last) caption = last.win ? t('撐到 {target} 沒爆，這顆會在 {burst} 爆', { target: fmtMult(last.target), burst: fmtMult(last.burst) }) : t('在 {burst} 爆了，沒撐到 {target}', { burst: fmtMult(last.burst), target: fmtMult(last.target) });

  const stage = (
    <div className="pump-stage" data-phase={phase} data-result={result}>
      <div className="pump-hero">
        <span className="pump-mult" ref={refs.num} key={pops} data-pop={pops && full ? '' : undefined} aria-live="polite">
          {phase === 'done' && last ? fmtMult(last.win ? last.target : last.burst) : '1.00x'}
        </span>
        <span className="pump-caption">{caption}</span>
      </div>
      <div className="pump-world" ref={refs.world}>
        <svg className="pump-scene" viewBox={`0 0 ${VB_W} ${VB_H}`} aria-hidden="true">
          <defs>
            <radialGradient id="pump-rubber" cx="0.36" cy="0.3" r="0.82">
              <stop offset="0" stopColor="#ff9aac" />
              <stop offset="0.38" stopColor="#ff375f" />
              <stop offset="1" stopColor="#b0102f" />
            </radialGradient>
            <linearGradient id="pump-metal" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#9aa1ae" />
              <stop offset="0.35" stopColor="#eef1f6" />
              <stop offset="0.7" stopColor="#c9ced8" />
              <stop offset="1" stopColor="#8d94a2" />
            </linearGradient>
            <radialGradient id="pump-face" cx="0.4" cy="0.35" r="0.8">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="1" stopColor="#e4e7ee" />
            </radialGradient>
          </defs>

          {/* floor */}
          <ellipse className="pump-floor" cx="190" cy="300" rx="176" ry="10" />
          <g ref={refs.shadow} className="pump-shadow" style={{ transformOrigin: `${NOZ_X}px 298px` }}>
            <ellipse cx={NOZ_X} cy="298" rx="64" ry="7" />
          </g>

          {/* hose + air puff */}
          <path ref={refs.hose} d={HOSE} className="pump-hose" />
          <g ref={refs.bulge} className="pump-bulge" style={{ opacity: 0 }}>
            <circle r="6.5" />
          </g>

          {/* pump */}
          <rect x="22" y="288" width="82" height="10" rx="5" className="pump-foot" />
          <g ref={refs.handle}>
            <rect x="60" y="120" width="6" height="64" rx="3" className="pump-rod" />
            <rect x="30" y="112" width="66" height="14" rx="7" className="pump-grip" />
          </g>
          <rect x="42" y="168" width="42" height="122" rx="10" fill="url(#pump-metal)" />
          <rect x="42" y="214" width="42" height="12" fill="var(--sys-blue)" opacity="0.85" />
          <rect x="38" y="164" width="50" height="10" rx="5" className="pump-cap" />

          {/* nozzle */}
          <rect x={NOZ_X - 7} y={KNOT_Y + 2} width="14" height="20" rx="4" className="pump-nozzle" />

          {/* gauge */}
          <g className="pump-gauge">
            <rect x={GAUGE.x - 4} y={GAUGE.y + 26} width="8" height={298 - GAUGE.y - 26} rx="3" className="pump-stand" />
            <circle cx={GAUGE.x} cy={GAUGE.y} r={GAUGE.r + 5} className="pump-bezel" />
            <circle cx={GAUGE.x} cy={GAUGE.y} r={GAUGE.r} fill="url(#pump-face)" />
            {Array.from({ length: 11 }, (_, i) => {
              const a = gaugePoint(i / 10, GAUGE.r - 3);
              const b = gaugePoint(i / 10, GAUGE.r - (i % 5 === 0 ? 9 : 6));
              return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="pump-gauge-tick" />;
            })}
            <line x1={tIn.x} y1={tIn.y} x2={tOut.x} y2={tOut.y} className="pump-gauge-target" />
            <g ref={refs.needle} style={{ transformOrigin: `${GAUGE.x}px ${GAUGE.y}px` }}>
              <path d={`M${GAUGE.x - 2} ${GAUGE.y + 4} L${GAUGE.x} ${GAUGE.y - GAUGE.r + 5} L${GAUGE.x + 2} ${GAUGE.y + 4} Z`} className="pump-needle" />
            </g>
            <circle cx={GAUGE.x} cy={GAUGE.y} r="3.5" className="pump-pivot" />
          </g>

          {/* balloon */}
          <g ref={refs.float} className="pump-float">
            <path d={`M${NOZ_X - 6} ${KNOT_Y + 3} L${NOZ_X} ${BASE_Y - 1} L${NOZ_X + 6} ${KNOT_Y + 3} Z`} fill="#c4163a" />
            <g ref={refs.body} style={{ transformOrigin: `${NOZ_X}px ${BASE_Y}px` }}>
              <path d={BODY} fill="url(#pump-rubber)" />
              <ellipse cx={NOZ_X - 40} cy={TOP + 62} rx="20" ry="36" fill="#fff" opacity="0.38" transform={`rotate(24 ${NOZ_X - 40} ${TOP + 62})`} />
              <ellipse cx={NOZ_X - 27} cy={TOP + 26} rx="7" ry="9" fill="#fff" opacity="0.7" />
            </g>
          </g>

          {/* burst */}
          <g ref={refs.burstAt}>
            <g ref={refs.burst} className="pump-burst" style={{ opacity: 0 }}>
              {Array.from({ length: 12 }, (_, i) => {
                const a = (i / 12) * Math.PI * 2;
                return <line key={i} x1={Math.cos(a) * 42} y1={Math.sin(a) * 42} x2={Math.cos(a) * 70} y2={Math.sin(a) * 70} />;
              })}
            </g>
          </g>
          {Array.from({ length: SHRED_COUNT }, (_, i) => (
            <g key={i} ref={refs.shreds[i]} className="pump-shred" style={{ opacity: 0 }}>
              <path d={i % 2 ? 'M-7 -3 C-3 -7 4 -6 7 -1 C4 3 -2 5 -7 -3 Z' : 'M-6 -4 C0 -6 6 -2 5 3 C1 6 -5 3 -6 -4 Z'} />
            </g>
          ))}
        </svg>
      </div>
      <div className="pump-stats">
        <div className="pump-stat">
          <span className="pump-stat-label">{t('目標')}</span>
          <span className="pump-stat-value">{fmtMult(target)}</span>
        </div>
        <div className="pump-stat">
          <span className="pump-stat-label">{t('勝率')}</span>
          <span className="pump-stat-value">{(chance * 100).toFixed(2)}%</span>
        </div>
        <div className="pump-stat">
          <span className="pump-stat-label">{t('贏了回購')}</span>
          <span className="pump-stat-value">{fmtMoney(payoutOf(bet.amount, target))}</span>
        </div>
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="pump"
      stage={stage}
      controls={
        <TargetSlider
          value={target}
          onChange={(v) => {
            setTarget(v);
            if (phase === 'done') {
              setPhase('idle');
              rig.current?.rest(full);
            }
          }}
          min={PUMP_TARGET_MIN}
          max={PUMP_TARGET_MAX}
          disabled={busy}
        />
      }
      roundActive={busy}
      actions={[{ label: busy ? t('充氣中') : t('充氣'), detail: t('贏了回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, target)) }), onPress: play, disabled: busy || !bet.valid }]}
      rules={
        <>
          <p>{t('先選目標倍率，按下充氣後氣球會一路變大，倍率從 1.00x 往上。氣球撐到目標還沒爆就贏，回購 = 金額 × 目標倍率；提早爆掉就是 0。')}</p>
          <p>{t('每顆氣球會在哪裡爆，在開始前就決定好了。勝率 = 99% ÷ 目標倍率，例如目標 2.00x 的勝率是 49.50%。')}</p>
          <p>{t('不論選哪個目標，長期回購率都是 99%。')}</p>
        </>
      }
    />
  );
}

