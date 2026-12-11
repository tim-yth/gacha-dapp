// 猜拳連勝 — multi-step. 開始 charges the bet, then each throw is one action;
// ties throw again, wins climb the ladder (×1.98 each), a loss ends at 0.
// 領取 takes the current multiplier after at least one win. An active round is
// restored from the kit's resumed round on mount.
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { RoundResponse } from '../../../shared/api-types';
import type { Hand, RpsResult, RpsView } from '../../../shared/games/rps';
import { HAND_NAMES, HANDS, RPS_LADDER, RPS_MAX_WINS } from '../../../shared/games/rps';
import { fmtMoney, payoutOf, fmtMult, GameScreen, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import { HandArt, HandDefs } from './Hand';
import { ResultBadge } from '../_shared/ResultBadge';
import { chime } from '../_shared/audio';
import { sleep, useAlive } from '../_shared/util';
import { t, useLocale } from '../../lib/i18n';
import '../_shared/g3.css';
import './rps.css';

interface Reveal {
  you: Hand;
  opp: Hand;
  result: RpsResult;
  n: number;
}

function Ladder({ wins, done }: { wins: number; done: boolean }) {
  return (
    <div className="rps-ladder" aria-label={t('連勝 {n} 局', { n: wins })}>
      {Array.from({ length: RPS_MAX_WINS }, (_, i) => (
        <span key={i} className="rps-step" data-on={i < wins ? '' : undefined} data-next={!done && i === wins ? '' : undefined} />
      ))}
    </div>
  );
}

function Rules() {
  return (
    <div className="rps-rules">
      <p>{t('按「開始」下注後出拳，對手每次都從石頭、剪刀、布裡隨機出一種。')}</p>
      <ul>
        <li>{t('贏了：倍率 ×1.98，可以繼續出拳或按「領取」。')}</li>
        <li>{t('平手：不算輸贏，再出一次。')}</li>
        <li>{t('輸了：這一局結束，回購 0。')}</li>
        <li>{t('最多連勝 10 局，第 10 勝自動領取。')}</li>
      </ul>
      <table>
        <tbody>
          {RPS_LADDER.slice(1).map((m, i) => (
            <tr key={i}>
              <th>{t('連勝 {n} 局', { n: i + 1 })}</th>
              <td>{m.toFixed(2)}x</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{t('每一次分出勝負，贏的機會是一半；每一步的長期回報是 99.00%。')}</p>
    </div>
  );
}

export default function RpsGame() {
  useLocale();
  const bet = useBet('rps');
  const round = useRound<RpsView>('rps');
  const full = useFullMotion();
  const alive = useAlive();
  const [view, setView] = useState<RpsView | null>(null);
  const [busy, setBusy] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [final, setFinal] = useState<{ id: string; view: RpsView } | null>(null);
  const seq = useRef(0);

  // Restore an active round the kit resumed on mount.
  const resumed = round.round && !round.round.done ? round.round : null;
  // Also covers 開始 answering "a round is still open" (the kit hands us that round).
  useEffect(() => {
    if (!resumed || view || busy) return;
    setFinal(null);
    setView(resumed.view);
    const t = resumed.view.throws[resumed.view.throws.length - 1];
    setReveal(t ? { ...t, n: ++seq.current } : null);
  }, [resumed?.play.id, busy]);

  // The round was settled somewhere else (another tab): show how it ended.
  const over = round.round?.done ? round.round : null;
  useEffect(() => {
    if (!over || !view || busy) return;
    setView(null);
    setFinal({ id: over.play.id, view: over.view });
  }, [over?.play.id, busy]);

  const start = async () => {
    if (busy || view || !bet.valid) return;
    setBusy(true);
    setFinal(null);
    setReveal(null);
    try {
      const r = await round.start({});
      if (!alive.current) return;
      sfx('deal');
      setView(r.view);
    } catch {
      /* the kit shows the error */
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const settle = async (r: RoundResponse<RpsView>) => {
    setView(null);
    setFinal({ id: r.play.id, view: r.view });
    await sleep(full ? (r.view.status === 'lost' ? 1000 : 760) : 240);
    if (!alive.current) return;
    await round.finish(r);
  };

  const throwHand = async (h: Hand) => {
    if (!view || busy) return;
    setBusy(true);
    haptic('light');
    sfx('click');
    setReveal(null);
    if (full) setShaking(true);
    const minWait = sleep(full ? 660 : 120);
    let r: RoundResponse<RpsView>;
    try {
      r = await round.act({ type: 'throw', hand: h });
    } catch {
      if (alive.current) {
        setShaking(false);
        setBusy(false);
      }
      return;
    }
    await minWait;
    if (!alive.current) return;
    setShaking(false);
    const t = r.view.throws[r.view.throws.length - 1];
    setReveal({ ...t, n: ++seq.current });
    if (t.result === 'win' && !r.done) {
      chime(Math.min(r.view.wins, 9));
      haptic('success');
    } else if (t.result === 'tie') {
      sfx('push');
      haptic('selection');
    }
    if (r.done) await settle(r);
    else setView(r.view);
    if (alive.current) setBusy(false);
  };

  const cashout = async () => {
    if (!view || busy || view.wins === 0) return;
    setBusy(true);
    try {
      const r = await round.act({ type: 'cashout' });
      if (!alive.current) return;
      await settle(r);
    } catch {
      /* the kit shows the error */
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const active = view !== null;
  const wins = active ? view.wins : final ? final.view.wins : 0;
  const status: string = (() => {
    if (shaking) return t('剪刀、石頭、布…');
    if (final) {
      const s = final.view.status;
      if (s === 'lost') return wins ? t('連勝 {n} 局後輸了', { n: wins }) : t('這一局輸了');
      if (s === 'maxed') return t('10 連勝，自動領取');
      return t('連勝 {n} 局，已領取', { n: wins });
    }
    if (!active) return t('按「開始」後出拳');
    if (!reveal) return t('出拳吧');
    if (reveal.result === 'tie') return t('平手，再出一次');
    if (reveal.result === 'win') return t('你贏了 · 連勝 {n} 局', { n: view.wins });
    return t('出拳吧');
  })();

  const youShape: Hand = shaking || !reveal ? 'rock' : reveal.you;
  const oppShape: Hand = shaking || !reveal ? 'rock' : reveal.opp;
  const outcome = shaking || !reveal ? undefined : reveal.result;
  const next = active && view.next !== null ? view.next : null;

  const stage = (
    <div className="g3-stage rps-stage" data-outcome={outcome}>
      <HandDefs />
      <div className="rps-side rps-opp" data-shake={shaking ? '' : undefined}>
        <span className="rps-who">{t('對手')}</span>
        <motion.div
          key={`o-${reveal?.n ?? 0}-${oppShape}`}
          className="rps-hand-wrap"
          initial={reveal && full ? { scale: 0.82, opacity: 0.4 } : false}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', visualDuration: 0.32, bounce: 0.35 }}
        >
          <HandArt shape={oppShape} side="opp" />
        </motion.div>
      </div>

      <div className="rps-mid">
        <Ladder wins={wins} done={!active} />
        <div className="rps-center">
          {final ? (
            <ResultBadge
              reduced={!full}
              result={{
                key: final.id,
                mult: final.view.mult,
                caption: final.view.mult > 0 ? t('回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, final.view.mult)) }) : t('回購 {amount}', { amount: '0.00' }),
              }}
            />
          ) : (
            <div className="rps-mult" data-zero={!active || view.wins === 0 ? '' : undefined}>
              {active && view.wins > 0 ? fmtMult(view.mult) : fmtMult(RPS_LADDER[1])}
            </div>
          )}
        </div>
        <div className="rps-status" aria-live="polite">
          <span>{status}</span>
          {next !== null && !shaking ? <span className="rps-next">{t('下一勝 {mult}', { mult: fmtMult(next) })}</span> : null}
        </div>
      </div>

      <div className="rps-side rps-you" data-shake={shaking ? '' : undefined}>
        <motion.div
          key={`y-${reveal?.n ?? 0}-${youShape}`}
          className="rps-hand-wrap"
          initial={reveal && full ? { scale: 0.82, opacity: 0.4 } : false}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', visualDuration: 0.32, bounce: 0.35 }}
        >
          <HandArt shape={youShape} side="you" />
        </motion.div>
        <span className="rps-who">{t('你')}</span>
      </div>
    </div>
  );

  const controls = (
    <div className="rps-throws" role="group" aria-label={t('出拳')}>
      {HANDS.map((h) => (
        <button key={h} type="button" className="rps-throw glass" data-press="glass" disabled={!active || busy} onClick={() => void throwHand(h)} aria-label={t('出{hand}', { hand: t(HAND_NAMES[h]) })}>
          <HandArt shape={h} side="you" className="rps-throw-art" />
          <span>{t(HAND_NAMES[h])}</span>
        </button>
      ))}
    </div>
  );

  const actions = active
    ? [
        {
          label: view.wins ? t('領取 {mult}', { mult: fmtMult(view.mult) }) : t('領取'),
          tone: 'success' as const,
          onPress: () => void cashout(),
          disabled: busy || view.wins === 0,
          detail: view.wins ? t('回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, view.mult)) }) : t('先贏一局才能領取'),
        },
      ]
    : [
        {
          label: t('開始'),
          onPress: () => void start(),
          disabled: busy || !bet.valid,
          loading: busy && !active,
          detail: t('每贏一局 ×1.98 · 平手重出'),
        },
      ];

  return <GameScreen gameId="rps" stage={stage} controls={controls} actions={actions} roundActive={active || busy} rules={<Rules />} />;
}
