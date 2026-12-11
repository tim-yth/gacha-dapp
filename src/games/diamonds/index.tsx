// 鑽石連線 — single step. The server deals 7 gems (6 kinds); the largest group of
// one kind pays 3 → 1.48x … 7 → 100x. Gems pop into a 4-over-3 tray one by one,
// the paytable tracks the largest group as they land, then the paying gems lift
// and glow together.
import { useState } from 'react';
import { motion } from 'motion/react';
import type { RoundResponse } from '../../../shared/api-types';
import { DIAMOND_ODDS, DIAMOND_PAY, GEM_COUNT, GEM_NAMES, GEM_KINDS } from '../../../shared/games/diamonds';
import type { DiamondsView } from '../../../shared/games/diamonds';
import { fmtMoney, payoutOf, fmtMult, GameScreen, haptic, useBet, useFullMotion, useRound } from '../../game-kit';
import { chime, pop, whoosh } from '../_shared/audio';
import { ResultBadge } from '../_shared/ResultBadge';
import type { ResultInfo } from '../_shared/ResultBadge';
import { sleep, useAlive } from '../_shared/util';
import { Gem, GEM_TONES } from './Gem';
import { t, useLocale } from '../../lib/i18n';
import '../_shared/g3.css';
import './diamonds.css';

const ROWS = [3, 4, 5, 6, 7] as const;
const DEAL_MS = 150;
/** Hex flower in deal order: 2 on top, 3 across the middle, 2 below. */
const SPOTS: readonly [number, number][] = [
  [-0.5, -1],
  [0.5, -1],
  [-1, 0],
  [0, 0],
  [1, 0],
  [-0.5, 1],
  [0.5, 1],
];
/** Each kind gets its own pitch so a growing group sounds like it. */
const PITCH = [1, 1.12, 1.26, 1.33, 1.5, 1.68];

const pct = (p: number) => `${(p * 100).toFixed(p < 0.001 ? 4 : 2)}%`;

function bestOf(gems: readonly number[]): number {
  const c = new Array<number>(GEM_KINDS).fill(0);
  for (const g of gems) c[g]++;
  return gems.length ? Math.max(...c) : 0;
}

function Rules() {
  return (
    <div className="dia-rules">
      <p>{t('按「開始」發 7 顆寶石，每顆都是 6 種之一、機會一樣。看同一種最多有幾顆：3 顆以上就中，越多倍率越高。')}</p>
      <div className="dia-rules-gems">
        {GEM_NAMES.map((n, k) => (
          <div key={k}>
            <Gem kind={k} className="dia-gem" />
            {t(n)}
          </div>
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th>{t('同一種最多')}</th>
            <td>{t('倍率')}</td>
            <td>{t('機率')}</td>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((n) => (
            <tr key={n}>
              <th>{t('{n} 顆', { n })}</th>
              <td>{DIAMOND_PAY[n].toFixed(2)}x</td>
              <td>{pct(DIAMOND_ODDS[n])}</td>
            </tr>
          ))}
          <tr>
            <th>{t('2 顆以下')}</th>
            <td>0.00x</td>
            <td>{pct(DIAMOND_ODDS[1] + DIAMOND_ODDS[2])}</td>
          </tr>
        </tbody>
      </table>
      <p>{t('兩種各 3 顆時一樣算 3 顆。長期回報約 98.93%。')}</p>
    </div>
  );
}

interface Deal {
  id: string;
  view: DiamondsView;
}

export default function DiamondsGame() {
  useLocale();
  const bet = useBet('diamonds');
  const round = useRound<DiamondsView>('diamonds');
  const full = useFullMotion();
  const alive = useAlive();
  const [running, setRunning] = useState(false);
  const [deal, setDeal] = useState<Deal | null>(null);
  const [shown, setShown] = useState(0);
  const [done, setDone] = useState(false);
  const [result, setResult] = useState<ResultInfo | null>(null);

  const play = async () => {
    if (running || !bet.valid) return;
    setRunning(true);
    setDone(false);
    setResult(null);
    setDeal(null);
    setShown(0);
    if (full) whoosh(0.05);
    let r: RoundResponse<DiamondsView>;
    try {
      r = await round.start({});
    } catch {
      if (alive.current) setRunning(false);
      return;
    }
    if (!alive.current) return;
    const v = r.view;
    setDeal({ id: r.play.id, view: v });
    if (full) {
      for (let i = 0; i < GEM_COUNT; i++) {
        if (!alive.current) return;
        setShown(i + 1);
        const so = v.gems.slice(0, i + 1).filter((g) => g === v.gems[i]).length;
        pop(PITCH[v.gems[i]] * (so >= 3 ? 1.12 : 1), 0.07);
        haptic('selection');
        await sleep(i === GEM_COUNT - 1 ? 260 : DEAL_MS);
      }
    } else {
      setShown(GEM_COUNT);
      await sleep(120);
    }
    if (!alive.current) return;
    setDone(true);
    if (v.mult > 0) chime(Math.min(8, v.best + 1), 0.08);
    const top = v.topKinds[0];
    setResult({
      key: r.play.id,
      mult: v.mult,
      caption:
        v.mult > 0
          ? t('{gem} {n} 顆 · 回購 {amount}', { gem: t(GEM_NAMES[top]), n: v.best, amount: fmtMoney(r.card?.buyback ?? payoutOf(bet.amount, v.mult)) })
          : t('最多 {n} 顆相同', { n: v.best }),
    });
    await sleep(full ? (v.mult > 0 ? 900 : 550) : 200);
    if (!alive.current) return;
    await round.finish(r);
    if (alive.current) setRunning(false);
  };

  const v = deal?.view;
  const dealt = v ? v.gems.slice(0, shown) : [];
  const liveBest = bestOf(dealt);
  const won = done && !!v && v.mult > 0;
  const hitSet = new Set(done && v ? v.matched : []);
  const waiting = running && !deal;

  const head = result ? (
    <ResultBadge result={result} reduced={!full} />
  ) : running ? (
    <div className="dia-hint">
      <span className="dia-hint-title g3-num">{liveBest >= 2 ? t('最多 {n} 顆相同', { n: liveBest }) : t('發寶石中')}</span>
      <span className="dia-hint-sub">{t('3 顆相同就中')}</span>
    </div>
  ) : (
    <div className="dia-hint">
      <span className="dia-hint-title">{t('3 顆相同就中')}</span>
      <span className="dia-hint-sub">{t('發 7 顆寶石，同一種越多倍率越高')}</span>
    </div>
  );

  const stage = (
    <div className="g3-stage dia-stage" data-wait={waiting ? '' : undefined} data-done={done ? '' : undefined} data-won={won ? '' : undefined}>
      <div className="dia-head">{head}</div>
      <div className="dia-tray" role="img" aria-label={v && done ? t('寶石：{gems}', { gems: v.gems.map((g) => t(GEM_NAMES[g])).join(t('、')) }) : t('寶石盤')}>
        {Array.from({ length: GEM_COUNT }, (_, i) => {
          const g = v && i < shown ? v.gems[i] : null;
          const k = v ? v.matched.indexOf(i) : -1;
          return (
            <div key={i} className="dia-slot" style={{ ['--i' as string]: i, ['--k' as string]: Math.max(0, k), ['--x' as string]: SPOTS[i][0], ['--y' as string]: SPOTS[i][1] }} data-hit={hitSet.has(i) ? '' : undefined} data-gem={g === null ? undefined : GEM_TONES[g]}>
              <span className="dia-socket" />
              {g !== null && deal ? (
                <motion.div
                  key={`${deal.id}-${i}`}
                  className="dia-pos"
                  initial={full ? { scale: 0.25, opacity: 0, rotate: -24, y: 10 } : { opacity: 0 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0, y: 0 }}
                  transition={full ? { type: 'spring', visualDuration: 0.36, bounce: 0.42 } : { duration: 0.2 }}
                >
                  <div className="dia-lift">
                    <span className="dia-halo" />
                    <Gem kind={g} className="dia-gem" />
                  </div>
                </motion.div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="dia-pay" aria-label={t('賠付表')}>
        {ROWS.map((n) => (
          <div key={n} className="dia-pay-cell" data-at={!done && running && liveBest === n ? '' : undefined} data-hit={won && v?.best === n ? '' : undefined}>
            <span className="dia-pay-n">{t('{n} 顆', { n })}</span>
            <span className="dia-pay-m">{fmtMult(DIAMOND_PAY[n])}</span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="diamonds"
      stage={stage}
      actions={[
        {
          label: t('開始'),
          onPress: () => void play(),
          disabled: running || !bet.valid,
          detail: t('7 顆全同 {amount}', { amount: fmtMoney(payoutOf(bet.amount, DIAMOND_PAY[7])) }),
        },
      ]}
      roundActive={running}
      rules={<Rules />}
    />
  );
}
