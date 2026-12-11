// 紅狗 screen: two cards set the gap; the third card wins if it lands strictly between.
import { useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { RedDogView } from '../../../shared/games/reddog';
import { RED_DOG_TABLE } from '../../../shared/games/reddog';
import { fmtMoney, payoutOf, fmtMult, GameScreen, sfx, useBet, useRound } from '../../game-kit';
import { feltBackground, rankLabel, toneForMult, useAlive, wait } from '../_cards';
import { EMPTY_RD, RedDogStage } from './Stage';
import type { RdTable } from './Stage';
import { t, useLocale } from '../../lib/i18n';

type Phase = 'idle' | 'dealing' | 'settling';

const BACKGROUND = feltBackground('var(--sys-brown)');

function Rules() {
  return (
    <div className="cards-rules">
      <p>{t('先翻開兩張牌，A 最小，K 最大。兩張牌中間隔了幾種點數，就決定這一局的倍率；接著發第三張，點數落在兩張牌中間（不含兩端）就贏。')}</p>
      <p>{t('兩張一樣（對子）或剛好相連（連號），不發第三張，直接退回本金。每一局用一副重新洗好的 52 張牌。')}</p>
      <table className="cards-rules-table">
        <tbody>
          {RED_DOG_TABLE.map((r) => (
            <tr key={r.label}>
              <td>{t(r.label)}</td>
              <td>{fmtMult(r.mult)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function RedDogScreen() {
  useLocale();
  const bet = useBet('reddog');
  const round = useRound<RedDogView>('reddog');
  const alive = useAlive();
  const [phase, setPhase] = useState<Phase>('idle');
  const [table, setTableState] = useState<RdTable>(EMPTY_RD);
  const tableRef = useRef(table);
  const setTable = (fn: (t: RdTable) => RdTable) => {
    tableRef.current = fn(tableRef.current);
    setTableState(tableRef.current);
  };

  async function play(r: RoundResponse<RedDogView>) {
    const v = r.view;
    if (tableRef.current.first) {
      setTable((t) => ({ ...t, clearing: true }));
      await wait(230);
    }
    setTable(() => EMPTY_RD);
    setTable((t) => ({ ...t, first: { id: 'a', card: v.first, faceUp: true, dealt: true } }));
    sfx('deal');
    await wait(300);
    setTable((t) => ({ ...t, second: { id: 'b', card: v.second, faceUp: true, dealt: true } }));
    sfx('deal');
    await wait(620);
    if (!alive.current) return;
    const lo = Math.min(v.first.rank, v.second.rank);
    const hi = Math.max(v.first.rank, v.second.rank);
    setTable((t) => ({ ...t, spread: { kind: v.kind, lo, hi, gap: v.spread, pay: v.pay } }));
    await wait(v.kind === 'spread' ? 640 : 420);
    if (v.third && alive.current) {
      setTable((t) => ({ ...t, third: { id: 'c', card: null, faceUp: false, dealt: true } }));
      sfx('deal');
      await wait(640);
      setTable((t) => ({ ...t, third: { ...t.third!, card: v.third, faceUp: true } }));
      sfx('flip');
      await wait(420);
    }
    if (!alive.current) return;
    const mult = v.payoutMult;
    const title =
      v.kind === 'pair' ? t('對子，退回本金') : v.kind === 'consecutive' ? t('連號，退回本金') : v.win ? t('{rank} 落在中間', { rank: rankLabel(v.third!.rank) }) : t('{rank} 沒落在中間', { rank: rankLabel(v.third!.rank) });
    setTable((t) => ({
      ...t,
      thirdRank: v.third ? v.third.rank : null,
      win: v.kind === 'spread' ? v.win : null,
      third: t.third ? { ...t.third, emphasis: v.win ? 'win' : null } : null,
      result: { mult, title, tone: toneForMult(mult) },
    }));
    await wait(560);
  }

  async function start() {
    if (phase !== 'idle' || round.busy || !bet.valid) return;
    setPhase('dealing');
    let r: RoundResponse<RedDogView>;
    try {
      r = await round.start({});
    } catch {
      if (alive.current) setPhase('idle');
      return;
    }
    await play(r);
    if (!alive.current) return;
    setPhase('settling');
    await round.finish(r);
    if (alive.current) setPhase('idle');
  }

  const amount = bet.amount;
  return (
    <GameScreen
      gameId="reddog"
      stage={<RedDogStage table={table} />}
      actions={[
        {
          label: t('發牌'),
          detail: t('最高回購 {amount}', { amount: fmtMoney(payoutOf(amount, 6.95)) }),
          onPress: () => void start(),
          disabled: !bet.valid || phase !== 'idle',
          loading: phase === 'dealing',
        },
      ]}
      roundActive={phase !== 'idle'}
      rules={<Rules />}
      stageBackground={BACKGROUND}
    />
  );
}
