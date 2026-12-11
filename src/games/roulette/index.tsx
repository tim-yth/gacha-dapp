// 輪盤 — European single zero, one bet per spin. The wheel is the hero; bets are
// picked from a chip strip in the bet panel (numbers through a sheet).
import { useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { RouletteBet, RouletteView } from '../../../shared/games/roulette';
import { betChance, betCovers, betLabel, betPay, colorOf, sameBet } from '../../../shared/games/roulette';
import { fmtMoney, payoutOf, GameScreen, haptic, useBet, useFullMotion, useRound } from '../../game-kit';
import { NumberSheet } from './NumberSheet';
import { RouletteWheel } from './RouletteWheel';
import type { RouletteWheelHandle } from './RouletteWheel';
import { ResultBadge } from '../_shared/ResultBadge';
import { sleep, useAlive } from '../_shared/util';
import { t, useLocale } from '../../lib/i18n';
import '../_shared/g3.css';
import './roulette.css';

const CHIPS: { bet: RouletteBet; label: string; dot?: string }[] = [
  { bet: { kind: 'red' }, label: '紅', dot: 'red' },
  { bet: { kind: 'black' }, label: '黑', dot: 'black' },
  { bet: { kind: 'odd' }, label: '單' },
  { bet: { kind: 'even' }, label: '雙' },
  { bet: { kind: 'low' }, label: '1–18' },
  { bet: { kind: 'high' }, label: '19–36' },
  { bet: { kind: 'dozen', dozen: 1 }, label: '第 1 打' },
  { bet: { kind: 'dozen', dozen: 2 }, label: '第 2 打' },
  { bet: { kind: 'dozen', dozen: 3 }, label: '第 3 打' },
];

const COLOR_NAME = { red: '紅', black: '黑', green: '綠' } as const;

/** The bet's name in the current language (shared betLabel() is Traditional Chinese only). */
function betName(b: RouletteBet): string {
  if (b.kind === 'dozen') return t('第 {n} 打', { n: b.dozen });
  if (b.kind === 'straight') return t('單號 {n}', { n: b.num });
  return t(betLabel(b));
}

function Pocket({ n, size = 'regular' }: { n: number; size?: 'regular' | 'small' }) {
  return (
    <span className="roul-pocket" data-color={colorOf(n)} data-size={size}>
      {n}
    </span>
  );
}

function Rules() {
  return (
    <div className="roul-rules">
      <p>{t('歐式輪盤有 0 到 36 共 37 格，球停在每一格的機率都一樣。每局押一個位置，押中就照下表回購。')}</p>
      <table>
        <tbody>
          <tr><th>{t('紅／黑、單／雙、1–18／19–36')}</th><td>2.00x</td><td>{t('機率 {pct}', { pct: '48.65%' })}</td></tr>
          <tr><th>{t('第 1、2、3 打（每打 12 個號碼）')}</th><td>3.00x</td><td>{t('機率 {pct}', { pct: '32.43%' })}</td></tr>
          <tr><th>{t('單號（0 到 36 任選一個）')}</th><td>36.00x</td><td>{t('機率 {pct}', { pct: '2.70%' })}</td></tr>
        </tbody>
      </table>
      <p>{t('開出 0 時，紅黑、單雙、大小與各打都不算中。每一種押法的長期回報都是 97.30%。')}</p>
    </div>
  );
}

export default function RouletteGame() {
  useLocale();
  const bet = useBet('roulette');
  const round = useRound<RouletteView>('roulette');
  const full = useFullMotion();
  const alive = useAlive();
  const wheel = useRef<RouletteWheelHandle>(null);
  const [choice, setChoice] = useState<RouletteBet>({ kind: 'red' });
  const [running, setRunning] = useState(false);
  const [last, setLast] = useState<{ id: string; view: RouletteView } | null>(null);
  const [recent, setRecent] = useState<number[]>([]);
  const [sheet, setSheet] = useState(false);

  const pay = betPay(choice);
  const showResult = last && sameBet(last.view.bet, choice) ? last : null;

  const choose = (b: RouletteBet) => {
    if (running) return;
    haptic('selection');
    setChoice(b);
  };

  const play = async () => {
    if (running || !bet.valid) return;
    setRunning(true);
    setLast(null);
    if (full) wheel.current?.spinUp();
    let r: RoundResponse<RouletteView>;
    try {
      r = await round.start(choice);
    } catch {
      wheel.current?.cancel();
      if (alive.current) setRunning(false);
      return;
    }
    if (full) await wheel.current?.land(r.view.number);
    else wheel.current?.place(r.view.number);
    if (!alive.current) return;
    setLast({ id: r.play.id, view: r.view });
    setRecent((xs) => [r.view.number, ...xs].slice(0, 10));
    await sleep(full ? 520 : 200);
    if (!alive.current) return;
    await round.finish(r);
    if (alive.current) setRunning(false);
  };

  const straight = choice.kind === 'straight' ? choice.num : null;
  const coverCount = betCovers(choice).length;
  const coverText =
    choice.kind === 'dozen' ? `${choice.dozen * 12 - 11}–${choice.dozen * 12}` : coverCount === 1 ? t('1 個號碼') : t('{n} 個號碼', { n: coverCount });

  const stage = (
    <div className="g3-stage roul-stage">
      <div className="roul-recent" aria-label={t('最近開出')}>
        {recent.length ? (
          <>
            <span className="roul-recent-label">{t('最近')}</span>
            {recent.map((n, i) => (
              <span key={`${i}-${n}`} className="roul-recent-item" style={{ opacity: 1 - i * 0.07 }}>
                <Pocket n={n} size="small" />
              </span>
            ))}
          </>
        ) : null}
      </div>
      <div className="roul-wheel-area">
        <RouletteWheel ref={wheel} winner={last ? last.view.number : null} />
      </div>
      <div className="roul-info">
        {showResult ? (
          <div className="roul-outcome">
            <div className="roul-outcome-pocket">
              <Pocket n={showResult.view.number} />
              <span className="roul-outcome-name">
                {t(COLOR_NAME[showResult.view.color])} {showResult.view.number}
              </span>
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
          <div className="roul-preview" data-dim={running ? '' : undefined}>
            <span className="roul-preview-title">{t('押{bet}', { bet: betName(choice) })}</span>
            <span className="g3-caption">
              {coverText} · {t('機率 {pct}', { pct: `${(betChance(choice) * 100).toFixed(2)}%` })} · {t('中了 {mult}', { mult: `${pay.toFixed(2)}x` })}
            </span>
          </div>
        )}
      </div>
    </div>
  );

  const chip = (c: (typeof CHIPS)[number]) => (
    <button
      key={c.label}
      type="button"
      role="radio"
      className="g3-chip"
      aria-checked={sameBet(c.bet, choice)}
      aria-pressed={sameBet(c.bet, choice)}
      disabled={running}
      onClick={() => choose(c.bet)}
    >
      {c.dot ? <span className="g3-chip-dot" data-color={c.dot} /> : null}
      {t(c.label)}
    </button>
  );

  // Every bet is visible at once: even-money bets on the first row, the three
  // dozens and the single-number picker on the second.
  const controls = (
    <div className="roul-bets" role="radiogroup" aria-label={t('押注位置')}>
      <div className="roul-bets-row" data-cols="6">{CHIPS.slice(0, 6).map(chip)}</div>
      <div className="roul-bets-row" data-cols="4">
        {CHIPS.slice(6).map(chip)}
        <button
          type="button"
          role="radio"
          className="g3-chip"
          aria-checked={straight !== null}
          aria-pressed={straight !== null}
          aria-haspopup="dialog"
          disabled={running}
          onClick={() => {
            haptic('light');
            setSheet(true);
          }}
        >
          {straight !== null ? t('號碼 {n}', { n: straight }) : t('號碼')}
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <GameScreen
        gameId="roulette"
        stage={stage}
        controls={controls}
        actions={[
          {
            label: t('開始'),
            onPress: () => void play(),
            disabled: running || !bet.valid,
            detail: t('押{bet} · 中了回購 {amount}', { bet: betName(choice), amount: fmtMoney(payoutOf(bet.amount, pay)) }),
          },
        ]}
        roundActive={running}
        rules={<Rules />}
      />
      <NumberSheet
        open={sheet}
        value={straight}
        onClose={() => setSheet(false)}
        onPick={(n) => {
          haptic('selection');
          setChoice({ kind: 'straight', num: n });
          setSheet(false);
        }}
      />
    </>
  );
}
