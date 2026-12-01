// 21 點開卡 screen: deal → hit / stand / double → dealer plays → card reveal.
import { useEffect, useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { BlackjackResult, BlackjackView, Card } from '../../../shared/games/blackjack';
import { BLACKJACK_PAYOUTS, handTotal } from '../../../shared/games/blackjack';
import { fmtMoney, fmtMult, GameScreen, sfx, useBet, useRound } from '../../game-kit';
import type { GameAction } from '../../game-kit';
import { feltBackground, toneForMult, useAlive, wait } from '../_cards';
import type { HandSlot } from '../_cards';
import { BlackjackStage, EMPTY_TABLE } from './Stage';
import type { BjTable } from './Stage';

/** dealing: opening cards · playing: your move · acting: a move is resolving (incl. the dealer's turn). */
type Phase = 'idle' | 'dealing' | 'playing' | 'acting' | 'settling';

const BACKGROUND = feltBackground('var(--sys-green)');

const RESULT_TITLE: Record<BlackjackResult, string> = {
  blackjack: 'Blackjack！',
  bothBlackjack: '雙方都是 Blackjack',
  dealerBlackjack: '莊家 Blackjack',
  bust: '爆牌了',
  dealerBust: '莊家爆牌，你贏了',
  win: '你贏了',
  push: '平手',
  lose: '莊家贏了',
};

/** Chip text: 18, 7 / 17 for a soft hand, Blackjack for a natural. */
export function totalText(cards: readonly Card[]): string {
  if (!cards.length) return '—';
  const { total, soft } = handTotal(cards);
  if (cards.length === 2 && total === 21) return 'Blackjack';
  if (soft && total < 21) return `${total - 10} / ${total}`;
  return String(total);
}

function slot(prefix: 'p' | 'd', i: number, card: Card | null, faceUp: boolean, dealt: boolean, sideways = false): HandSlot {
  return { id: `${prefix}${i}`, card, faceUp, dealt, sideways };
}

function restoreTable(v: BlackjackView): BjTable {
  const player = v.player.map((c, i) => slot('p', i, c, true, false, v.doubled && i === 2));
  const dealer = v.dealer.map((c, i) => slot('d', i, c, true, false));
  if (v.holeHidden) dealer.push(slot('d', 1, null, false, false));
  return { ...EMPTY_TABLE, player, dealer, playerTotal: totalText(v.player), dealerTotal: totalText(v.dealer) };
}

function Rules() {
  return (
    <div className="cards-rules">
      <p>比莊家更接近 21 點就贏，超過 21 點就爆牌。A 算 1 或 11，J、Q、K 算 10。</p>
      <p>頭兩張就是 21 點叫 Blackjack，回購 2.50x；雙方都是 Blackjack 算平手。莊家發完牌會先看底牌，是 Blackjack 就直接開牌，你只輸這一注。</p>
      <p>叫牌：再拿一張。停牌：不拿了，換莊家補牌。加倍：只在頭兩張時可以，下注加倍、只再拿一張。莊家 17 點以上停牌（A 當 11 的 17 點也停）。</p>
      <p>每一局都用一副重新洗好的 52 張牌。</p>
      <table className="cards-rules-table">
        <tbody>
          {BLACKJACK_PAYOUTS.map((r) => (
            <tr key={r.label}>
              <td>{r.label}</td>
              <td>{fmtMult(r.mult)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function BlackjackScreen() {
  const bet = useBet('blackjack');
  const round = useRound<BlackjackView>('blackjack');
  const alive = useAlive();
  const [phase, setPhase] = useState<Phase>('idle');
  const [table, setTableState] = useState<BjTable>(EMPTY_TABLE);
  const tableRef = useRef(table);
  const setTable = (fn: (t: BjTable) => BjTable) => {
    tableRef.current = fn(tableRef.current);
    setTableState(tableRef.current);
  };

  // Resume a round that is still in progress (on open, or handed back when a start was refused).
  const shownPlay = useRef<string | null>(null);
  useEffect(() => {
    const r = round.round;
    if (!r || r.done || phase !== 'idle' || shownPlay.current === r.play.id) return;
    shownPlay.current = r.play.id;
    setTable(() => restoreTable(r.view));
    setPhase('playing');
  }, [round.round, phase]);

  async function dealOpening(v: BlackjackView) {
    if (tableRef.current.player.length || tableRef.current.dealer.length) {
      setTable((t) => ({ ...t, clearing: true }));
      await wait(230);
    }
    setTable(() => EMPTY_TABLE);
    const order: ['p' | 'd', number][] = [['p', 0], ['d', 0], ['p', 1], ['d', 1]];
    for (const [who, i] of order) {
      if (!alive.current) return;
      if (who === 'p') setTable((t) => ({ ...t, player: [...t.player, slot('p', i, v.player[i], true, true)] }));
      else setTable((t) => ({ ...t, dealer: [...t.dealer, i === 1 ? slot('d', 1, null, false, true) : slot('d', 0, v.dealer[0], true, true)] }));
      sfx('deal');
      await wait(230);
    }
    await wait(200);
    setTable((t) => ({ ...t, playerTotal: totalText(v.player), dealerTotal: totalText(v.dealer.slice(0, 1)) }));
  }

  async function dealPlayer(v: BlackjackView) {
    for (let i = tableRef.current.player.length; i < v.player.length; i++) {
      if (!alive.current) return;
      setTable((t) => ({ ...t, player: [...t.player, slot('p', i, v.player[i], true, true, v.doubled && i === 2)] }));
      sfx('deal');
      await wait(380);
    }
    setTable((t) => ({ ...t, playerTotal: totalText(v.player) }));
  }

  async function revealDealer(v: BlackjackView) {
    const hole = tableRef.current.dealer[1];
    if (hole && !hole.faceUp && v.dealer[1]) {
      await wait(240);
      setTable((t) => ({ ...t, dealer: t.dealer.map((s, i) => (i === 1 ? { ...s, card: v.dealer[1], faceUp: true } : s)) }));
      sfx('flip');
      await wait(460);
      setTable((t) => ({ ...t, dealerTotal: totalText(v.dealer.slice(0, 2)) }));
    }
    for (let i = tableRef.current.dealer.length; i < v.dealer.length; i++) {
      if (!alive.current) return;
      await wait(180);
      setTable((t) => ({ ...t, dealer: [...t.dealer, slot('d', i, v.dealer[i], true, true)] }));
      sfx('deal');
      await wait(420);
      setTable((t) => ({ ...t, dealerTotal: totalText(v.dealer.slice(0, i + 1)) }));
    }
  }

  async function settle(r: RoundResponse<BlackjackView>) {
    const v = r.view;
    const mult = v.payoutMult ?? 0;
    const units = v.doubled ? 2 : 1;
    const tone = toneForMult(mult, units);
    const pTone = tone === 'win' ? 'win' : tone === 'push' ? 'push' : 'loss';
    const dTone = tone === 'loss' ? 'win' : tone === 'push' ? 'push' : 'neutral';
    setTable((t) => ({
      ...t,
      playerTone: pTone,
      dealerTone: dTone,
      result: { mult, title: RESULT_TITLE[v.result ?? 'lose'], tone },
      player: t.player.map((s) => ({ ...s, emphasis: tone === 'loss' ? 'dim' : null })),
      dealer: t.dealer.map((s) => ({ ...s, emphasis: tone === 'win' ? 'dim' : null })),
    }));
    await wait(520);
    if (!alive.current) return;
    setPhase('settling');
    await round.finish(r);
    if (alive.current) setPhase('idle');
  }

  async function start() {
    if (phase !== 'idle' || round.busy || !bet.valid) return;
    setPhase('dealing');
    let r: RoundResponse<BlackjackView>;
    try {
      r = await round.start({});
    } catch {
      if (alive.current) setPhase('idle');
      return;
    }
    shownPlay.current = r.play.id;
    await dealOpening(r.view);
    if (!alive.current) return;
    if (r.done) {
      await revealDealer(r.view);
      await settle(r);
    } else setPhase('playing');
  }

  async function act(type: 'hit' | 'stand' | 'double') {
    if (phase !== 'playing' || round.busy) return;
    setPhase('acting');
    let r: RoundResponse<BlackjackView>;
    try {
      r = await round.act({ type });
    } catch {
      if (alive.current) setPhase('playing');
      return;
    }
    await dealPlayer(r.view);
    if (!alive.current) return;
    if (r.done) {
      await revealDealer(r.view);
      await settle(r);
    } else setPhase('playing');
  }

  const view = round.round && !round.round.done ? round.round.view : null;
  const amount = bet.amount;
  let actions: GameAction[];
  if (phase === 'playing' || phase === 'acting') {
    const live = phase === 'playing';
    actions = [
      { label: '叫牌', onPress: () => void act('hit'), disabled: !live },
      { label: '停牌', tone: 'secondary', onPress: () => void act('stand'), disabled: !live },
      { label: '加倍', tone: 'secondary', detail: `再下 ${fmtMoney(amount)}`, onPress: () => void act('double'), disabled: !live || !view?.canDouble },
    ];
  } else {
    actions = [
      {
        label: '發牌',
        detail: `贏了回購 ${fmtMoney(amount * 2)}`,
        onPress: () => void start(),
        disabled: !bet.valid || phase !== 'idle',
        loading: phase === 'dealing',
      },
    ];
  }

  return (
    <GameScreen
      gameId="blackjack"
      stage={<BlackjackStage table={table} />}
      actions={actions}
      roundActive={phase !== 'idle'}
      rules={<Rules />}
      stageBackground={BACKGROUND}
    />
  );
}
