// 骰寶 — three dice under a glass dome, one bet per roll on a sic bo table.
// The shaker (Shaker.tsx) tumbles real 3D dice and settles them on the
// server's faces; the board shows what would have won.
import { useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { SicboBet, SicboView } from '../../../shared/games/sicbo';
import { SICBO_BIG_SMALL_PAY, SICBO_COUNTS, SICBO_TOTAL_PAY, SICBO_TOTALS, SICBO_TRIPLE_PAY, sameSicboBet, sicboLabel, sicboPay, sicboWays, sicboWins } from '../../../shared/games/sicbo';
import { fmtMoney, payoutOf, GameScreen, haptic, useBet, useFullMotion, useRound } from '../../game-kit';
import { ResultBadge } from '../_shared/ResultBadge';
import { sleep, useAlive } from '../_shared/util';
import '../_shared/g3.css';
import { Shaker } from './Shaker';
import type { ShakerHandle } from './Shaker';
import { t, useLocale } from '../../lib/i18n';
import './sicbo.css';

const INITIAL = [5, 2, 6];
const pct = (ways: number) => `${((ways / 216) * 100).toFixed(2)}%`;
/** sicboLabel() in the current language (the shared one builds 總和 {n} in Chinese). */
const betName = (b: SicboBet) => (b.kind === 'total' ? t('總和 {n}', { n: b.total }) : t(sicboLabel(b)));

function Rules() {
  return (
    <div className="sicbo-rules">
      <p>{t('搖三顆骰子，每局押一個位置。大、小遇到三顆同點（圍骰）都不算中。')}</p>
      <table>
        <thead>
          <tr>
            <th>{t('押法')}</th>
            <td>{t('機率')}</td>
            <td>{t('中了')}</td>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>{t('小（總和 4–10）')}</th>
            <td>{pct(105)}</td>
            <td>{SICBO_BIG_SMALL_PAY.toFixed(2)}x</td>
          </tr>
          <tr>
            <th>{t('大（總和 11–17）')}</th>
            <td>{pct(105)}</td>
            <td>{SICBO_BIG_SMALL_PAY.toFixed(2)}x</td>
          </tr>
          <tr>
            <th>{t('圍骰（三顆同點，任一點數）')}</th>
            <td>{pct(6)}</td>
            <td>{SICBO_TRIPLE_PAY.toFixed(2)}x</td>
          </tr>
          {SICBO_TOTALS.map((total) => (
            <tr key={total}>
              <th>{t('總和 {n}', { n: total })}</th>
              <td>{pct(SICBO_COUNTS[total])}</td>
              <td>{SICBO_TOTAL_PAY[total].toFixed(2)}x</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{t('每種押法的長期回報在 98.96%–99.17% 之間。')}</p>
    </div>
  );
}

function Cell({ bet, choice, hit, locked, onPick, big, sub }: { bet: SicboBet; choice: SicboBet; hit: boolean; locked: boolean; onPick: (b: SicboBet) => void; big: string; sub: string }) {
  return (
    <button
      type="button"
      className="sicbo-cell"
      aria-pressed={sameSicboBet(bet, choice)}
      aria-label={t('押{bet}，中了 {mult}', { bet: betName(bet), mult: `${sicboPay(bet).toFixed(2)}x` })}
      data-hit={hit ? '' : undefined}
      data-press={locked ? undefined : 'soft'}
      disabled={locked}
      onClick={() => onPick(bet)}
    >
      <span className="sicbo-cell-big">{big}</span>
      <span className="sicbo-cell-sub">{sub}</span>
    </button>
  );
}

export default function SicboGame() {
  useLocale();
  const bet = useBet('sicbo');
  const round = useRound<SicboView>('sicbo');
  const full = useFullMotion();
  const alive = useAlive();
  const shaker = useRef<ShakerHandle>(null);
  const [choice, setChoice] = useState<SicboBet>({ kind: 'big' });
  const [running, setRunning] = useState(false);
  const [last, setLast] = useState<{ id: string; view: SicboView } | null>(null);

  const pick = (b: SicboBet) => {
    if (running) return;
    haptic('selection');
    setChoice(b);
  };

  const play = async () => {
    if (running || !bet.valid) return;
    setRunning(true);
    setLast(null);
    shaker.current?.shake();
    let r: RoundResponse<SicboView>;
    try {
      r = await round.start(choice);
    } catch {
      await shaker.current?.abort();
      if (alive.current) setRunning(false);
      return;
    }
    await shaker.current?.land(r.view.dice);
    if (!alive.current) return;
    setLast({ id: r.play.id, view: r.view });
    await sleep(full ? 600 : 200);
    if (!alive.current) return;
    await round.finish(r);
    if (alive.current) setRunning(false);
  };

  const dice = last?.view.dice ?? null;
  const wins = (b: SicboBet) => dice !== null && sicboWins(b, dice);
  const showResult = last && sameSicboBet(last.view.bet, choice) ? last : null;
  const pay = sicboPay(choice);

  const stage = (
    <div className="g3-stage sicbo-stage">
      <div className="sicbo-shaker-wrap">
        <Shaker ref={shaker} full={full} initial={INITIAL} />
      </div>
      <div className="sicbo-info">
        {showResult ? (
          <div className="sicbo-outcome">
            <div className="sicbo-roll">
              <span className="sicbo-roll-dice">
                {[...showResult.view.dice].sort((a, b) => a - b).join('・')} = {showResult.view.sum}
              </span>
              <span className="sicbo-roll-note">{showResult.view.triple ? t('圍骰') : showResult.view.sum >= 11 ? t('大') : t('小')}</span>
            </div>
            <ResultBadge
              reduced={!full}
              result={{
                key: showResult.id,
                mult: showResult.view.mult,
                caption: showResult.view.win
                  ? t('押{bet} · 回購 {amount}', { bet: betName(choice), amount: fmtMoney(payoutOf(bet.amount, showResult.view.mult)) })
                  : t('押{bet} · 沒有中', { bet: betName(choice) }),
              }}
            />
          </div>
        ) : (
          <div className="sicbo-hint">
            <span className="sicbo-hint-title">{t('押{bet}', { bet: betName(choice) })}</span>
            <span className="g3-caption">
              {t('機率 {pct} · 中了 {mult}', { pct: pct(sicboWays(choice)), mult: `${pay.toFixed(2)}x` })}
            </span>
          </div>
        )}
      </div>
      <div className="sicbo-board" data-locked={running ? '' : undefined} role="radiogroup" aria-label={t('押注位置')}>
        <div className="sicbo-row sicbo-row-main">
          <Cell bet={{ kind: 'small' }} choice={choice} hit={wins({ kind: 'small' })} locked={running} onPick={pick} big={t('小')} sub={`4–10 · ${SICBO_BIG_SMALL_PAY.toFixed(2)}x`} />
          <Cell bet={{ kind: 'triple' }} choice={choice} hit={wins({ kind: 'triple' })} locked={running} onPick={pick} big={t('圍骰')} sub={`${SICBO_TRIPLE_PAY.toFixed(2)}x`} />
          <Cell bet={{ kind: 'big' }} choice={choice} hit={wins({ kind: 'big' })} locked={running} onPick={pick} big={t('大')} sub={`11–17 · ${SICBO_BIG_SMALL_PAY.toFixed(2)}x`} />
        </div>
        {[SICBO_TOTALS.slice(0, 7), SICBO_TOTALS.slice(7)].map((row, i) => (
          <div key={i} className="sicbo-row sicbo-row-totals">
            {row.map((total) => {
              const b: SicboBet = { kind: 'total', total };
              const p = SICBO_TOTAL_PAY[total];
              return <Cell key={total} bet={b} choice={choice} hit={wins(b)} locked={running} onPick={pick} big={String(total)} sub={`${p.toFixed(2)}x`} />;
            })}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="sicbo"
      stage={stage}
      actions={[{ label: t('開始'), onPress: () => void play(), disabled: running || !bet.valid, detail: t('押{bet} · 中了回購 {amount}', { bet: betName(choice), amount: fmtMoney(payoutOf(bet.amount, pay)) }) }]}
      roundActive={running}
      rules={<Rules />}
    />
  );
}
