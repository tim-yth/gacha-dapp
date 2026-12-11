// 百家樂 screen: pick 閒 / 和 / 莊 → the coup is dealt and turned like a real table.
import { useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { BaccaratSide, BaccaratView, Card } from '../../../shared/games/baccarat';
import { BACCARAT_PAY, BACCARAT_SIDE_LABEL, baccaratPoints } from '../../../shared/games/baccarat';
import { fmtMoney, payoutOf, fmtMult, GameScreen, sfx, useBet, useRound } from '../../game-kit';
import { Segmented } from '../../ui';
import { feltBackground, toneForMult, useAlive, wait } from '../_cards';
import type { HandSlot } from '../_cards';
import { BaccaratStage, EMPTY_BAC } from './Stage';
import type { BacSide, BacTable } from './Stage';
import { t, useLocale } from '../../lib/i18n';

type Phase = 'idle' | 'dealing' | 'settling';

const BACKGROUND = feltBackground('var(--sys-blue)', 0.8);

function Rules() {
  return (
    <div className="cards-rules">
      <p>{t('押閒、押莊或押和。閒家和莊家各拿兩張牌，點數加總只看個位數，最接近 9 的一方贏。A 算 1，10、J、Q、K 算 0。')}</p>
      <p>{t('任一方頭兩張是 8 或 9 點就直接比牌。否則閒家 0–5 點補一張、6–7 點停牌；莊家照標準補牌表決定要不要補第三張。')}</p>
      <p>{t('和局時押閒或押莊的退回本金。使用 8 副牌，每一局重新洗牌。')}</p>
      <table className="cards-rules-table">
        <tbody>
          <tr><td>{t('押閒贏')}</td><td>{fmtMult(BACCARAT_PAY.player)}</td></tr>
          <tr><td>{t('押莊贏（已扣 5% 佣金）')}</td><td>{fmtMult(BACCARAT_PAY.banker)}</td></tr>
          <tr><td>{t('押和中')}</td><td>{fmtMult(BACCARAT_PAY.tie)}</td></tr>
          <tr><td>{t('和局時押閒或押莊')}</td><td>{fmtMult(1)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

const slot = (id: string, card: Card | null, faceUp: boolean, dealt: boolean): HandSlot => ({ id, card, faceUp, dealt });

export default function BaccaratScreen() {
  useLocale();
  const bet = useBet('baccarat');
  const round = useRound<BaccaratView>('baccarat');
  const alive = useAlive();
  const [side, setSide] = useState<BaccaratSide>('player');
  const [phase, setPhase] = useState<Phase>('idle');
  const [table, setTableState] = useState<BacTable>(EMPTY_BAC);
  const tableRef = useRef(table);
  const setTable = (fn: (t: BacTable) => BacTable) => {
    tableRef.current = fn(tableRef.current);
    setTableState(tableRef.current);
  };
  const patchSide = (who: 'player' | 'banker', fn: (s: BacSide) => BacSide) => setTable((t) => ({ ...t, [who]: fn(t[who]) }));

  async function play(r: RoundResponse<BaccaratView>) {
    const v = r.view;
    if (tableRef.current.player.cards.length) {
      setTable((t) => ({ ...t, clearing: true }));
      await wait(230);
    }
    setTable(() => EMPTY_BAC);
    // Opening four cards, face down: P1, B1, P2, B2.
    const opening: ['player' | 'banker', number][] = [['player', 0], ['banker', 0], ['player', 1], ['banker', 1]];
    for (const [who, i] of opening) {
      if (!alive.current) return;
      patchSide(who, (s) => ({ ...s, cards: [...s.cards, slot(`${who}${i}`, null, false, true)] }));
      sfx('deal');
      await wait(200);
    }
    await wait(380);
    // Turn the player's cards, then the banker's.
    for (const who of ['player', 'banker'] as const) {
      if (!alive.current) return;
      const hand = v[who];
      patchSide(who, (s) => ({ ...s, cards: s.cards.map((c, i) => (i < 2 ? { ...c, card: hand[i], faceUp: true } : c)) }));
      sfx('flip');
      await wait(420);
      patchSide(who, (s) => ({ ...s, points: baccaratPoints(hand.slice(0, 2)) }));
      await wait(260);
    }
    // Third cards by the tableau (player first).
    for (const who of ['player', 'banker'] as const) {
      const hand = v[who];
      if (hand.length < 3 || !alive.current) continue;
      await wait(260);
      patchSide(who, (s) => ({ ...s, cards: [...s.cards, slot(`${who}2`, hand[2], true, true)] }));
      sfx('deal');
      await wait(560);
      patchSide(who, (s) => ({ ...s, points: baccaratPoints(hand) }));
      await wait(200);
    }
    if (!alive.current) return;
    const mult = v.payoutMult;
    const tone = toneForMult(mult);
    const title = v.winner === 'tie' ? t('和局 {n} 點', { n: v.playerPoints }) : t('{side}贏 {high} 比 {low}', { side: t(BACCARAT_SIDE_LABEL[v.winner]), high: Math.max(v.playerPoints, v.bankerPoints), low: Math.min(v.playerPoints, v.bankerPoints) });
    const stateFor = (who: 'player' | 'banker'): BacSide['state'] => (v.winner === 'tie' ? 'tie' : v.winner === who ? 'win' : 'lose');
    setTable((t) => ({
      ...t,
      player: { ...t.player, state: stateFor('player') },
      banker: { ...t.banker, state: stateFor('banker') },
      result: { mult, title, tone },
    }));
    await wait(560);
  }

  async function start() {
    if (phase !== 'idle' || round.busy || !bet.valid) return;
    setPhase('dealing');
    let r: RoundResponse<BaccaratView>;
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
  const pay = BACCARAT_PAY[side];
  const detail = side === 'tie' ? t('押和 · 中了回購 {amount}', { amount: fmtMoney(payoutOf(amount, pay)) }) : t('押{side} · 贏了回購 {amount}', { side: t(BACCARAT_SIDE_LABEL[side]), amount: fmtMoney(payoutOf(amount, pay)) });

  return (
    <GameScreen
      gameId="baccarat"
      stage={<BaccaratStage table={table} bet={side} />}
      controls={
        <Segmented
          label={t('押注')}
          value={side}
          onChange={setSide}
          disabled={phase !== 'idle'}
          options={[
            { value: 'player', label: t('閒 {mult}', { mult: fmtMult(BACCARAT_PAY.player) }) },
            { value: 'tie', label: t('和 {mult}', { mult: fmtMult(BACCARAT_PAY.tie) }) },
            { value: 'banker', label: t('莊 {mult}', { mult: fmtMult(BACCARAT_PAY.banker) }) },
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
