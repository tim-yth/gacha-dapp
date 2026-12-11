// 安達巴哈 screen: pick 安達 / 巴哈 → middle card, then cards alternate until one matches.
import { useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { AndarBaharSide, AndarBaharView } from '../../../shared/games/andarbahar';
import { ANDAR_BAHAR_PAY, ANDAR_BAHAR_SIDE_LABEL, rankLabel } from '../../../shared/games/andarbahar';
import { fmtMoney, payoutOf, fmtMult, GameScreen, sfx, useBet, useRound } from '../../game-kit';
import { Segmented } from '../../ui';
import { feltBackground, toneForMult, useAlive, wait } from '../_cards';
import type { HandSlot } from '../_cards';
import { AndarBaharStage, EMPTY_AB } from './Stage';
import type { AbTable } from './Stage';
import { t, useLocale } from '../../lib/i18n';

type Phase = 'idle' | 'dealing' | 'settling';

const BACKGROUND = feltBackground('var(--sys-purple)', 0.66);

function Rules() {
  return (
    <div className="cards-rules">
      <p>{t('先翻開一張中間牌，接著從安達開始，安達、巴哈輪流各發一張。哪一邊先出現和中間牌同點數的牌（花色不限），那一邊就贏。')}</p>
      <p>{t('安達先拿牌，所以贏的機會稍高（約 51.50%），賠率也比較低。每一局用一副重新洗好的 52 張牌。')}</p>
      <table className="cards-rules-table">
        <tbody>
          <tr><td>{t('押安達贏')}</td><td>{fmtMult(ANDAR_BAHAR_PAY.andar)}</td></tr>
          <tr><td>{t('押巴哈贏')}</td><td>{fmtMult(ANDAR_BAHAR_PAY.bahar)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

export default function AndarBaharScreen() {
  useLocale();
  const bet = useBet('andarbahar');
  const round = useRound<AndarBaharView>('andarbahar');
  const alive = useAlive();
  const [side, setSide] = useState<AndarBaharSide>('andar');
  const [phase, setPhase] = useState<Phase>('idle');
  const [table, setTableState] = useState<AbTable>(EMPTY_AB);
  const tableRef = useRef(table);
  const setTable = (fn: (t: AbTable) => AbTable) => {
    tableRef.current = fn(tableRef.current);
    setTableState(tableRef.current);
  };

  async function play(r: RoundResponse<AndarBaharView>) {
    const v = r.view;
    if (tableRef.current.joker) {
      setTable((t) => ({ ...t, clearing: true }));
      await wait(230);
    }
    setTable(() => EMPTY_AB);
    setTable((t) => ({ ...t, joker: { id: 'joker', card: v.joker, faceUp: true, dealt: true } }));
    sfx('deal');
    await wait(560);
    setTable((t) => ({ ...t, jokerRank: rankLabel(v.joker.rank) }));
    await wait(320);
    // Alternate andar, bahar … faster as the rows grow (whole deal stays around 3 s).
    const total = v.dealt;
    for (let i = 0; i < total; i++) {
      if (!alive.current) return;
      const who = i % 2 === 0 ? 'andar' : 'bahar';
      const k = Math.floor(i / 2);
      const card = v[who][k];
      const s: HandSlot = { id: `${who}${k}`, card, faceUp: true, dealt: true };
      setTable((t) => ({ ...t, [who]: [...t[who], s] }));
      if (i < 8 || i % 2 === 0) sfx('deal');
      const last = i === total - 1;
      await wait(last ? 620 : Math.max(70, 250 - i * 18));
    }
    if (!alive.current) return;
    const mult = v.payoutMult;
    const winRow = v.winner;
    const winTitle = t('{side}先配對，第 {n} 張', { side: t(ANDAR_BAHAR_SIDE_LABEL[winRow]), n: v.dealt });
    setTable((t) => ({
      ...t,
      winner: winRow,
      joker: t.joker ? { ...t.joker, emphasis: 'win' } : t.joker,
      [winRow]: t[winRow].map((s, i, a) => (i === a.length - 1 ? { ...s, emphasis: 'win' } : s)),
      result: { mult, title: winTitle, tone: toneForMult(mult) },
    }));
    await wait(560);
  }

  async function start() {
    if (phase !== 'idle' || round.busy || !bet.valid) return;
    setPhase('dealing');
    let r: RoundResponse<AndarBaharView>;
    try {
      r = await round.start({ side });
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
  const detail = t('押{side} · 贏了回購 {amount}', { side: t(ANDAR_BAHAR_SIDE_LABEL[side]), amount: fmtMoney(payoutOf(amount, ANDAR_BAHAR_PAY[side])) });

  return (
    <GameScreen
      gameId="andarbahar"
      stage={<AndarBaharStage table={table} bet={side} />}
      controls={
        <Segmented
          label={t('押注')}
          value={side}
          onChange={setSide}
          disabled={phase !== 'idle'}
          options={[
            { value: 'andar', label: t('安達 {mult}', { mult: fmtMult(ANDAR_BAHAR_PAY.andar) }) },
            { value: 'bahar', label: t('巴哈 {mult}', { mult: fmtMult(ANDAR_BAHAR_PAY.bahar) }) },
          ]}
        />
      }
      actions={[{ label: t('發牌'), detail, onPress: () => void start(), disabled: !bet.valid || phase !== 'idle', loading: phase === 'dealing' }]}
      roundActive={phase !== 'idle'}
      rules={<Rules />}
      stageBackground={BACKGROUND}
    />
  );
}
