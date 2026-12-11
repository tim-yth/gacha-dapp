// 龍虎鬥 screen: pick 龍 / 和 / 虎 → one card each, turned one at a time.
import { useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { DragonTigerSide, DragonTigerView } from '../../../shared/games/dragontiger';
import { DRAGON_TIGER_PAY, DRAGON_TIGER_SIDE_LABEL, rankLabel } from '../../../shared/games/dragontiger';
import { fmtMoney, payoutOf, fmtMult, GameScreen, sfx, useBet, useRound } from '../../game-kit';
import { Segmented } from '../../ui';
import { feltBackground, toneForMult, useAlive, wait } from '../_cards';
import { DragonTigerStage, EMPTY_DT } from './Stage';
import type { DtTable } from './Stage';
import { t, useLocale } from '../../lib/i18n';

type Phase = 'idle' | 'dealing' | 'settling';

const BACKGROUND = feltBackground('var(--sys-red)', 0.72);

function Rules() {
  return (
    <div className="cards-rules">
      <p>{t('龍和虎各發一張牌，比點數大小：A 最小，K 最大，花色不比。押中的一邊贏 1.98x。')}</p>
      <p>{t('兩張點數一樣是和局：押和贏 16.83x，押龍或押虎退回本金。每一局用一副重新洗好的 52 張牌。')}</p>
      <table className="cards-rules-table">
        <tbody>
          <tr><td>{t('押龍或押虎贏')}</td><td>{fmtMult(DRAGON_TIGER_PAY.dragon)}</td></tr>
          <tr><td>{t('押和中')}</td><td>{fmtMult(DRAGON_TIGER_PAY.tie)}</td></tr>
          <tr><td>{t('和局時押龍或押虎')}</td><td>{fmtMult(1)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

export default function DragonTigerScreen() {
  useLocale();
  const bet = useBet('dragontiger');
  const round = useRound<DragonTigerView>('dragontiger');
  const alive = useAlive();
  const [side, setSide] = useState<DragonTigerSide>('dragon');
  const [phase, setPhase] = useState<Phase>('idle');
  const [table, setTableState] = useState<DtTable>(EMPTY_DT);
  const tableRef = useRef(table);
  const setTable = (fn: (t: DtTable) => DtTable) => {
    tableRef.current = fn(tableRef.current);
    setTableState(tableRef.current);
  };

  async function play(r: RoundResponse<DragonTigerView>) {
    const v = r.view;
    if (tableRef.current.dragon) {
      setTable((t) => ({ ...t, clearing: true }));
      await wait(230);
    }
    setTable(() => EMPTY_DT);
    setTable((t) => ({ ...t, dragon: { id: 'dragon', card: null, faceUp: false, dealt: true } }));
    sfx('deal');
    await wait(240);
    setTable((t) => ({ ...t, tiger: { id: 'tiger', card: null, faceUp: false, dealt: true } }));
    sfx('deal');
    await wait(560);
    if (!alive.current) return;
    setTable((t) => ({ ...t, dragon: { ...t.dragon!, card: v.dragon, faceUp: true } }));
    sfx('flip');
    await wait(380);
    setTable((t) => ({ ...t, dragonRank: rankLabel(v.dragon.rank) }));
    await wait(420);
    if (!alive.current) return;
    setTable((t) => ({ ...t, tiger: { ...t.tiger!, card: v.tiger, faceUp: true } }));
    sfx('flip');
    await wait(380);
    const mult = v.payoutMult;
    const title = v.winner === 'tie' ? t('和局') : t('{side}贏', { side: t(DRAGON_TIGER_SIDE_LABEL[v.winner]) });
    setTable((t) => ({
      ...t,
      tigerRank: rankLabel(v.tiger.rank),
      winner: v.winner,
      dragon: { ...t.dragon!, emphasis: v.winner === 'dragon' || v.winner === 'tie' ? 'win' : null },
      tiger: { ...t.tiger!, emphasis: v.winner === 'tiger' || v.winner === 'tie' ? 'win' : null },
      result: { mult, title, tone: toneForMult(mult) },
    }));
    await wait(560);
  }

  async function start() {
    if (phase !== 'idle' || round.busy || !bet.valid) return;
    setPhase('dealing');
    let r: RoundResponse<DragonTigerView>;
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
  const pay = DRAGON_TIGER_PAY[side];
  const detail = side === 'tie' ? t('押和 · 中了回購 {amount}', { amount: fmtMoney(payoutOf(amount, pay)) }) : t('押{side} · 贏了回購 {amount}', { side: t(DRAGON_TIGER_SIDE_LABEL[side]), amount: fmtMoney(payoutOf(amount, pay)) });

  return (
    <GameScreen
      gameId="dragontiger"
      stage={<DragonTigerStage table={table} bet={side} />}
      controls={
        <Segmented
          label={t('押注')}
          value={side}
          onChange={setSide}
          disabled={phase !== 'idle'}
          options={[
            { value: 'dragon', label: t('龍 {mult}', { mult: fmtMult(DRAGON_TIGER_PAY.dragon) }) },
            { value: 'tie', label: t('和 {mult}', { mult: fmtMult(DRAGON_TIGER_PAY.tie) }) },
            { value: 'tiger', label: t('虎 {mult}', { mult: fmtMult(DRAGON_TIGER_PAY.tiger) }) },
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
