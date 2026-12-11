// 視訊撲克 screen: deal five → tap the cards to keep → draw → pay table result.
import { useEffect, useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { Card, VideoPokerView } from '../../../shared/games/videopoker';
import { VIDEO_POKER_PAYTABLE } from '../../../shared/games/videopoker';
import { fmtMoney, payoutOf, fmtMult, GameScreen, haptic, sfx, useBet, useRound } from '../../game-kit';
import { feltBackground, toneForMult, useAlive, wait } from '../_cards';
import type { HandSlot } from '../_cards';
import { EMPTY_VP, VideoPokerStage } from './Stage';
import type { VpPosition, VpTable } from './Stage';
import { t, useLocale } from '../../lib/i18n';

type Phase = 'idle' | 'dealing' | 'holding' | 'drawing' | 'settling';

const BACKGROUND = feltBackground('var(--sys-indigo)', 0.72);
const NONE = [false, false, false, false, false];

function Rules() {
  return (
    <div className="cards-rules">
      <p>{t('先發五張牌。點選想留下的牌（可以全留、也可以全換），再按「換牌」，沒留的牌會換成新牌。換完的五張牌照下面的牌型付回購倍率。')}</p>
      <p>{t('一對要 J、Q、K 或 A 才算數。每一局用一副重新洗好的 52 張牌，換來的牌不會和手上的牌重複。')}</p>
      <table className="cards-rules-table">
        <tbody>
          {VIDEO_POKER_PAYTABLE.map((r) => (
            <tr key={r.id}>
              <td>{t(r.name)}</td>
              <td>{fmtMult(r.mult)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function hintFor(v: VideoPokerView): VpTable['hint'] {
  return v.handId === 'none' ? { text: '點牌選擇要保留的牌' } : { text: '目前是{hand}，點牌選擇要保留的牌', hand: v.handName };
}

function position(i: number, gen: number, card: Card | null, faceUp: boolean, dealt: boolean): VpPosition {
  const top: HandSlot = { id: `c${i}-${gen}`, card, faceUp, dealt };
  return { top };
}

export default function VideoPokerScreen() {
  useLocale();
  const bet = useBet('videopoker');
  const round = useRound<VideoPokerView>('videopoker');
  const alive = useAlive();
  const [phase, setPhase] = useState<Phase>('idle');
  const [table, setTableState] = useState<VpTable>(EMPTY_VP);
  const tableRef = useRef(table);
  const setTable = (fn: (t: VpTable) => VpTable) => {
    tableRef.current = fn(tableRef.current);
    setTableState(tableRef.current);
  };

  // Resume a dealt hand that was never drawn (on open, or handed back when a start was refused).
  const shownPlay = useRef<string | null>(null);
  useEffect(() => {
    const r = round.round;
    if (!r || r.done || phase !== 'idle' || shownPlay.current === r.play.id) return;
    shownPlay.current = r.play.id;
    const v = r.view;
    setTable(() => ({ ...EMPTY_VP, positions: v.hand.map((c, i) => position(i, 0, c, true, false)), handId: v.handId === 'none' ? null : v.handId, hint: hintFor(v) }));
    setPhase('holding');
  }, [round.round, phase]);

  async function dealOpening(v: VideoPokerView) {
    if (tableRef.current.positions.length) {
      setTable((t) => ({ ...t, clearing: true }));
      await wait(230);
    }
    setTable(() => ({ ...EMPTY_VP, hint: { text: '' } }));
    for (let i = 0; i < 5; i++) {
      if (!alive.current) return;
      setTable((t) => ({ ...t, positions: [...t.positions, position(i, 0, v.hand[i], true, true)] }));
      sfx('deal');
      await wait(120);
    }
    await wait(420);
    setTable((t) => ({ ...t, handId: v.handId === 'none' ? null : v.handId, hint: hintFor(v) }));
  }

  async function drawCards(r: RoundResponse<VideoPokerView>, hold: boolean[]) {
    const v = r.view;
    const swap = hold.map((h) => !h);
    if (swap.some(Boolean)) {
      // Turn the discards face down, then deal the new cards on top of them.
      setTable((t) => ({ ...t, handId: null, positions: t.positions.map((p, i) => (swap[i] ? { top: { ...p.top, faceUp: false } } : p)) }));
      sfx('flip');
      await wait(300);
      for (let i = 0; i < 5; i++) {
        if (!swap[i] || !alive.current) continue;
        setTable((t) => ({
          ...t,
          positions: t.positions.map((p, k) => (k === i ? { under: p.top, top: { id: `c${i}-1`, card: v.hand[i], faceUp: true, dealt: true } } : p)),
        }));
        sfx('deal');
        await wait(150);
      }
      await wait(520);
      setTable((t) => ({ ...t, positions: t.positions.map((p) => ({ top: p.top })) }));
    }
    if (!alive.current) return;
    const mult = v.payoutMult ?? 0;
    const paid = mult > 0;
    setTable((t) => ({
      ...t,
      final: true,
      handId: paid ? v.handId : null,
      held: NONE,
      positions: t.positions.map((p, i) => ({ top: { ...p.top, emphasis: paid ? (v.scoring[i] ? 'win' : 'dim') : null } })),
      result: { mult, title: paid ? v.handName : '沒有成牌', tone: toneForMult(mult) },
    }));
    await wait(560);
  }

  async function start() {
    if (phase !== 'idle' || round.busy || !bet.valid) return;
    setPhase('dealing');
    let r: RoundResponse<VideoPokerView>;
    try {
      r = await round.start({});
    } catch {
      if (alive.current) setPhase('idle');
      return;
    }
    shownPlay.current = r.play.id;
    await dealOpening(r.view);
    if (alive.current) setPhase('holding');
  }

  async function draw() {
    if (phase !== 'holding' || round.busy) return;
    const hold = tableRef.current.held.slice();
    setPhase('drawing');
    let r: RoundResponse<VideoPokerView>;
    try {
      r = await round.act({ type: 'draw', hold });
    } catch {
      if (alive.current) setPhase('holding');
      return;
    }
    await drawCards(r, hold);
    if (!alive.current) return;
    setPhase('settling');
    await round.finish(r);
    if (alive.current) setPhase('idle');
  }

  function toggle(i: number) {
    if (phase !== 'holding') return;
    haptic('selection');
    sfx('click');
    setTable((t) => ({ ...t, held: t.held.map((h, k) => (k === i ? !h : h)) }));
  }

  const amount = bet.amount;
  const kept = table.held.filter(Boolean).length;
  const holding = phase === 'holding' || phase === 'drawing';

  return (
    <GameScreen
      gameId="videopoker"
      stage={<VideoPokerStage table={table} amount={amount} canHold={phase === 'holding'} onToggle={toggle} />}
      actions={
        holding
          ? [
              {
                label: t('換牌'),
                detail: kept === 0 ? t('五張全換') : kept === 5 ? t('五張全留') : t('保留 {kept} 張，換 {swap} 張', { kept, swap: 5 - kept }),
                onPress: () => void draw(),
                disabled: phase !== 'holding',
                loading: phase === 'drawing',
              },
            ]
          : [
              {
                label: t('發牌'),
                detail: t('最高回購 {amount}', { amount: fmtMoney(payoutOf(amount, 800)) }),
                onPress: () => void start(),
                disabled: !bet.valid || phase !== 'idle',
                loading: phase === 'dealing',
              },
            ]
      }
      roundActive={phase !== 'idle'}
      rules={<Rules />}
      stageBackground={BACKGROUND}
    />
  );
}
