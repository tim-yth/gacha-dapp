// 骰寶 — three dice under a glass dome, one bet per roll on a sic bo table.
// The shaker (Shaker.tsx) tumbles real 3D dice and settles them on the
// server's faces; the board shows what would have won.
import { useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { SicboBet, SicboView } from '../../../shared/games/sicbo';
import { SICBO_BIG_SMALL_PAY, SICBO_COUNTS, SICBO_TOTAL_PAY, SICBO_TOTALS, SICBO_TRIPLE_PAY, sameSicboBet, sicboLabel, sicboPay, sicboWays, sicboWins } from '../../../shared/games/sicbo';
import { fmtMoney, GameScreen, haptic, useBet, useFullMotion, useRound } from '../../game-kit';
import { ResultBadge } from '../roulette/g3/ResultBadge';
import { sleep, useAlive } from '../roulette/g3/util';
import '../roulette/g3/g3.css';
import { Shaker } from './Shaker';
import type { ShakerHandle } from './Shaker';
import './sicbo.css';

const INITIAL = [5, 2, 6];
const pct = (ways: number) => `${((ways / 216) * 100).toFixed(2)}%`;

function Rules() {
  return (
    <div className="sicbo-rules">
      <p>搖三顆骰子，每局押一個位置。大、小遇到三顆同點（圍骰）都不算中。</p>
      <table>
        <thead>
          <tr>
            <th>押法</th>
            <td>機率</td>
            <td>中了</td>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>小（總和 4–10）</th>
            <td>{pct(105)}</td>
            <td>{SICBO_BIG_SMALL_PAY.toFixed(2)}x</td>
          </tr>
          <tr>
            <th>大（總和 11–17）</th>
            <td>{pct(105)}</td>
            <td>{SICBO_BIG_SMALL_PAY.toFixed(2)}x</td>
          </tr>
          <tr>
            <th>圍骰（三顆同點，任一點數）</th>
            <td>{pct(6)}</td>
            <td>{SICBO_TRIPLE_PAY.toFixed(2)}x</td>
          </tr>
          {SICBO_TOTALS.map((t) => (
            <tr key={t}>
              <th>總和 {t}</th>
              <td>{pct(SICBO_COUNTS[t])}</td>
              <td>{SICBO_TOTAL_PAY[t].toFixed(2)}x</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>每種押法的長期回報在 98.96%–99.17% 之間。</p>
    </div>
  );
}

function Cell({ bet, choice, hit, locked, onPick, big, sub }: { bet: SicboBet; choice: SicboBet; hit: boolean; locked: boolean; onPick: (b: SicboBet) => void; big: string; sub: string }) {
  return (
    <button
      type="button"
      className="sicbo-cell"
      aria-pressed={sameSicboBet(bet, choice)}
      aria-label={`押${sicboLabel(bet)}，中了 ${sicboPay(bet).toFixed(2)}x`}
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
              <span className="sicbo-roll-note">{showResult.view.triple ? '圍骰' : showResult.view.sum >= 11 ? '大' : '小'}</span>
            </div>
            <ResultBadge
              reduced={!full}
              result={{
                key: showResult.id,
                mult: showResult.view.mult,
                caption: showResult.view.win ? `押${sicboLabel(choice)} · 回購 ${fmtMoney(bet.amount * showResult.view.mult)}` : `押${sicboLabel(choice)} · 沒有中`,
              }}
            />
          </div>
        ) : (
          <div className="sicbo-hint">
            <span className="sicbo-hint-title">押{sicboLabel(choice)}</span>
            <span className="g3-caption">
              機率 {pct(sicboWays(choice))} · 中了 {pay.toFixed(2)}x
            </span>
          </div>
        )}
      </div>
      <div className="sicbo-board" data-locked={running ? '' : undefined} role="radiogroup" aria-label="押注位置">
        <div className="sicbo-row sicbo-row-main">
          <Cell bet={{ kind: 'small' }} choice={choice} hit={wins({ kind: 'small' })} locked={running} onPick={pick} big="小" sub={`4–10 · ${SICBO_BIG_SMALL_PAY.toFixed(2)}x`} />
          <Cell bet={{ kind: 'triple' }} choice={choice} hit={wins({ kind: 'triple' })} locked={running} onPick={pick} big="圍骰" sub={`${SICBO_TRIPLE_PAY.toFixed(2)}x`} />
          <Cell bet={{ kind: 'big' }} choice={choice} hit={wins({ kind: 'big' })} locked={running} onPick={pick} big="大" sub={`11–17 · ${SICBO_BIG_SMALL_PAY.toFixed(2)}x`} />
        </div>
        {[SICBO_TOTALS.slice(0, 7), SICBO_TOTALS.slice(7)].map((row, i) => (
          <div key={i} className="sicbo-row sicbo-row-totals">
            {row.map((t) => {
              const b: SicboBet = { kind: 'total', total: t };
              const p = SICBO_TOTAL_PAY[t];
              return <Cell key={t} bet={b} choice={choice} hit={wins(b)} locked={running} onPick={pick} big={String(t)} sub={`${p.toFixed(2)}x`} />;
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
      actions={[{ label: '開始', onPress: () => void play(), disabled: running || !bet.valid, detail: `押${sicboLabel(choice)} · 中了回購 ${fmtMoney(bet.amount * pay)}` }]}
      roundActive={running}
      rules={<Rules />}
    />
  );
}
