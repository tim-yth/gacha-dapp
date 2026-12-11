// 幸運轉盤 — 54 segments, each drawn as wide as its chance. One tap spins;
// the wheel lands exactly on the server's resting point.
import { useEffect, useMemo, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { WheelView } from '../../../shared/games/wheel';
import { WHEEL_GEOMETRY, WHEEL_ODDS } from '../../../shared/games/wheel';
import { fmtMoney, payoutOf, GameScreen, haptic, useBet, useFullMotion, useRound } from '../../game-kit';
import { pegTick, whoosh } from '../_shared/audio';
import { ResultBadge } from '../_shared/ResultBadge';
import type { ResultInfo } from '../_shared/ResultBadge';
import { sleep, useAlive } from '../_shared/util';
import '../_shared/g3.css';
import { LuckyWheel, toneOf } from './LuckyWheel';
import { useWheelRig } from './rig';
import { t, useLocale } from '../../lib/i18n';
import './wheel.css';

const BOUNDARIES = WHEEL_GEOMETRY.map((g) => g.start);
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

function Rules() {
  return (
    <div className="wheel-rules">
      <p>{t('轉盤共 54 格，停在哪一格就拿那一格的倍率。')}</p>
      <table>
        <thead>
          <tr>
            <th>{t('倍率')}</th>
            <td>{t('機率')}</td>
            <td>{t('格數')}</td>
          </tr>
        </thead>
        <tbody>
          {[...WHEEL_ODDS].reverse().map((o) => (
            <tr key={o.mult}>
              <th>
                <span className="wheel-legend-dot" data-tone={toneOf(o.mult)} />
                {o.mult.toFixed(2)}x
              </th>
              <td>{pct(o.chance)}</td>
              <td>{t('{n} 格', { n: o.segments })}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{t('每一格畫成和它的機率一樣寬，你看到的就是真實的機會。長期回報 98.75%。')}</p>
    </div>
  );
}

export default function WheelGame() {
  useLocale();
  const bet = useBet('wheel');
  const round = useRound<WheelView>('wheel');
  const full = useFullMotion();
  const alive = useAlive();
  const [running, setRunning] = useState(false);
  const [landed, setLanded] = useState<number | null>(null);
  const [result, setResult] = useState<ResultInfo | null>(null);

  const rig = useWheelRig(
    useMemo(
      () => ({
        boundaries: BOUNDARIES,
        cruise: 600,
        spinUpMs: 450,
        minLandMs: 2400,
        drift: 4,
        flapMax: 24,
        flapReach: 3.4,
        onTick: (v: number) => {
          pegTick(Math.min(0.11, 0.05 + v / 9000), 1);
          haptic('selection');
        },
      }),
      [],
    ),
  );

  // slow idle turn while nothing is showing
  useEffect(() => {
    rig.idle(full && !running && landed === null);
  }, [rig, full, running, landed]);

  const play = async () => {
    if (running || !bet.valid) return;
    setRunning(true);
    setResult(null);
    setLanded(null);
    if (full) {
      whoosh(0.06);
      rig.spinUp();
    }
    let r: RoundResponse<WheelView>;
    try {
      r = await round.start({});
    } catch {
      await rig.halt();
      if (alive.current) setRunning(false);
      return;
    }
    if (full) await rig.land(r.view.at);
    else rig.jump(r.view.at);
    if (!alive.current) return;
    setLanded(r.view.segment);
    setResult({ key: r.play.id, mult: r.view.mult, caption: r.view.mult > 0 ? t('回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, r.view.mult)) }) : t('沒有中') });
    await sleep(full ? 650 : 200);
    if (!alive.current) return;
    await round.finish(r);
    if (alive.current) setRunning(false);
  };

  const landedMult = landed === null ? null : WHEEL_GEOMETRY[landed].mult;
  const hub = result ? (
    <ResultBadge result={result} reduced={!full} />
  ) : (
    <div className="wheel-hub-idle" data-dim={running ? '' : undefined}>
      <span className="wheel-hub-cap">{t('最高')}</span>
      <span className="wheel-hub-max">50x</span>
    </div>
  );

  const stage = (
    <div className="g3-stage wheel-stage">
      <LuckyWheel rig={rig} landed={landed} hub={hub} still={!full} />
      <div className="wheel-legend" data-landed={landedMult !== null ? '' : undefined}>
        {WHEEL_ODDS.map((o) => (
          <div key={o.mult} className="wheel-legend-item" data-on={landedMult === o.mult ? '' : undefined}>
            <span className="wheel-legend-top">
              <span className="wheel-legend-dot" data-tone={toneOf(o.mult)} />
              {o.mult.toFixed(2)}x
            </span>
            <span className="wheel-legend-pct">{pct(o.chance)}</span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="wheel"
      stage={stage}
      actions={[{ label: t('開始'), onPress: () => void play(), disabled: running || !bet.valid, detail: t('最高回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, 50)) }) }]}
      roundActive={running}
      rules={<Rules />}
    />
  );
}
