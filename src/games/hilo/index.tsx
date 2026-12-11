// 猜大小 screen: first card → guess higher / lower (same rank redraws) → cash out any time after a win.
import { useEffect, useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { HiloView } from '../../../shared/games/hilo';
import { HILO_MAX_MULT, hiloStepMult } from '../../../shared/games/hilo';
import { fmtMoney, payoutOf, fmtMult, fmtPct, GameScreen, sfx, useBet, useRound } from '../../game-kit';
import type { GameAction } from '../../game-kit';
import { Button } from '../../ui/Button';
import { feltBackground, toneForMult, useAlive, wait } from '../_cards';
import { EMPTY_HILO, HiloStage } from './Stage';
import type { HiloTable } from './Stage';
import { t, useLocale } from '../../lib/i18n';

type Phase = 'idle' | 'dealing' | 'playing' | 'busy' | 'settling';

const BACKGROUND = feltBackground('var(--sys-teal)', 0.74);

function Rules() {
  const rows = [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
  return (
    <div className="cards-rules">
      <p>{t('翻開一張牌後，猜下一張的點數比它大還是小（A 最小，K 最大，花色不算）。猜對倍率就乘上這一步的倍率，可以繼續猜，也可以按「領取」帶走目前的倍率；猜錯這一局就結束。')}</p>
      <p>{t('下一張和目前點數一樣時不算輸贏，直接換這張繼續猜。每一張都從完整的一副 52 張牌抽出。至少猜對一次才能領取；倍率到 {max} 會自動領取。', { max: `${HILO_MAX_MULT.toFixed(2)}x` })}</p>
      <p>{t('不想猜這張牌，可以按「跳過這張牌」換一張，倍率不變、不用付費，每局最多跳 52 次。因為每張牌都是重新抽的，跳過不會改變之後猜對的機率。')}</p>
      <p>{t('每一步的倍率 = 0.99 ÷ 猜對的機率（同點數重抽，所以機率以另外 12 種點數計）。')}</p>
      <table className="cards-rules-table">
        <tbody>
          {rows.map((k) => (
            <tr key={k}>
              <td>{t('有 {k} 種點數算猜對（勝率 {pct}）', { k, pct: fmtPct((k / 12) * 100) })}</td>
              <td>{fmtMult(hiloStepMult(13 - k, 'hi'))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function tableFromView(v: HiloView, dealt: boolean): HiloTable {
  const n = v.history.length;
  return {
    ...EMPTY_HILO,
    top: { id: `h${n}`, card: v.card, faceUp: true, dealt },
    rank: v.card.rank,
    mult: v.mult,
    level: v.level,
    history: v.history.slice(0, -1),
  };
}

export default function HiloScreen() {
  useLocale();
  const bet = useBet('hilo');
  const round = useRound<HiloView>('hilo');
  const alive = useAlive();
  const [phase, setPhase] = useState<Phase>('idle');
  const [table, setTableState] = useState<HiloTable>(EMPTY_HILO);
  const tableRef = useRef(table);
  const setTable = (fn: (t: HiloTable) => HiloTable) => {
    tableRef.current = fn(tableRef.current);
    setTableState(tableRef.current);
  };
  /** Steps seen so far, used to key each new card. */
  const steps = useRef(0);

  // Resume a round that is still in progress (on open, or handed back when a start was refused).
  const shownPlay = useRef<string | null>(null);
  useEffect(() => {
    const r = round.round;
    if (!r || r.done || phase !== 'idle' || shownPlay.current === r.play.id) return;
    shownPlay.current = r.play.id;
    steps.current = r.view.history.length;
    setTable(() => tableFromView(r.view, false));
    setPhase('playing');
  }, [round.round, phase]);

  async function settle(r: RoundResponse<HiloView>) {
    const v = r.view;
    const mult = v.payoutMult ?? 0;
    const title = v.end === 'lose' ? t('猜錯了') : v.end === 'limit' ? t('到達最高倍率，自動領取') : t('連對 {n} 次，領取', { n: v.level });
    setTable((t) => ({ ...t, history: v.history.slice(0, -1), result: { mult, title, tone: toneForMult(mult) } }));
    await wait(520);
    if (!alive.current) return;
    setPhase('settling');
    await round.finish(r);
    if (alive.current) setPhase('idle');
  }

  async function start() {
    if (phase !== 'idle' || round.busy || !bet.valid) return;
    setPhase('dealing');
    let r: RoundResponse<HiloView>;
    try {
      r = await round.start({});
    } catch {
      if (alive.current) setPhase('idle');
      return;
    }
    shownPlay.current = r.play.id;
    if (tableRef.current.top) {
      setTable((t) => ({ ...t, clearing: true }));
      await wait(230);
    }
    steps.current = r.view.history.length;
    setTable(() => ({ ...tableFromView(r.view, true), rank: null }));
    sfx('deal');
    await wait(620);
    if (!alive.current) return;
    setTable((t) => ({ ...t, rank: r.view.card.rank }));
    setPhase('playing');
  }

  async function act(type: 'hi' | 'lo' | 'skip' | 'cashout') {
    if (phase !== 'playing' || round.busy) return;
    setPhase('busy');
    let r: RoundResponse<HiloView>;
    try {
      r = await round.act({ type });
    } catch {
      if (alive.current) setPhase('playing');
      return;
    }
    const v = r.view;
    if (type !== 'cashout') {
      const last = v.history[v.history.length - 1];
      steps.current += 1;
      // The new card comes face down onto the current one, then turns over.
      setTable((t) => ({ ...t, flash: null, under: t.top ? { ...t.top, dealt: false } : null, top: { id: `h${steps.current}`, card: null, faceUp: false, dealt: true } }));
      sfx('deal');
      await wait(470);
      if (!alive.current) return;
      setTable((t) => ({ ...t, top: t.top ? { ...t.top, card: v.card, faceUp: true } : t.top }));
      sfx('flip');
      await wait(360);
      setTable((t) => ({
        ...t,
        under: null,
        rank: v.card.rank,
        mult: last.result === 'lose' ? t.mult : v.mult,
        level: v.level,
        flash: last.result === 'start' || last.result === 'skip' ? null : last.result,
        history: v.history.slice(0, -1),
        top: t.top ? { ...t.top, emphasis: last.result === 'lose' ? 'dim' : last.result === 'win' ? 'win' : null } : t.top,
      }));
      if (last.result === 'win') sfx('ping');
      await wait(last.result === 'win' ? 380 : 260);
      setTable((t) => ({ ...t, top: t.top ? { ...t.top, emphasis: last.result === 'lose' ? 'dim' : null } : t.top }));
    }
    if (!alive.current) return;
    if (r.done) await settle(r);
    else setPhase('playing');
  }

  const amount = bet.amount;
  const view = round.round && !round.round.done ? round.round.view : null;
  let actions: GameAction[];
  if (phase === 'idle' || phase === 'settling' || (phase === 'dealing' && !view)) {
    actions = [{ label: t('發牌'), detail: t('猜對越多次，倍率越高'), onPress: () => void start(), disabled: !bet.valid || phase !== 'idle', loading: phase === 'dealing' }];
  } else {
    const live = phase === 'playing' && !!view;
    const hi = view?.hi ?? null;
    const lo = view?.lo ?? null;
    actions = [
      { label: t('猜大'), tone: 'secondary', detail: hi ? `${fmtPct(hi.chance * 100)} · ${fmtMult(hi.stepMult)}` : t('已經最大'), onPress: () => void act('hi'), disabled: !live || !hi },
      { label: t('猜小'), tone: 'secondary', detail: lo ? `${fmtPct(lo.chance * 100)} · ${fmtMult(lo.stepMult)}` : t('已經最小'), onPress: () => void act('lo'), disabled: !live || !lo },
      { label: t('領取'), tone: 'success', detail: view && view.level > 0 ? t('回購 {amount}', { amount: fmtMoney(payoutOf(amount, view.mult)) }) : t('猜對後可領'), onPress: () => void act('cashout'), disabled: !live || !view?.canCashOut },
    ];
  }

  const skipsLeft = view?.skipsLeft ?? 0;
  const controls =
    view && phase !== 'idle' && phase !== 'settling' ? (
      <Button
        tone="gray"
        size="small"
        full
        disabled={phase !== 'playing' || skipsLeft <= 0}
        onClick={() => void act('skip')}
      >
        {skipsLeft > 0 ? t('跳過這張牌 · 倍率不變（還能跳 {n} 次）', { n: skipsLeft }) : t('這一局不能再跳過了')}
      </Button>
    ) : undefined;

  return (
    <GameScreen
      gameId="hilo"
      stage={<HiloStage table={table} />}
      controls={controls}
      actions={actions}
      roundActive={phase !== 'idle'}
      rules={<Rules />}
      stageBackground={BACKGROUND}
    />
  );
}
