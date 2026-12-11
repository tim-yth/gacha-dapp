// 21 點 screen: deal → hit / stand / double / split → dealer plays → card reveal.
import { useEffect, useRef, useState } from 'react';
import type { ApiError, RoundResponse } from '../../../shared/api-types';
import type { BlackjackHandView, BlackjackResult, BlackjackView, Card } from '../../../shared/games/blackjack';
import { BLACKJACK_PAYOUTS, handTotal, SHOE_DECKS } from '../../../shared/games/blackjack';
import { r2 } from '../../../shared/engine';
import { ApiFailure } from '../../api/client';
import { fmtMoney, payoutOf, fmtMult, GameScreen, sfx, useBet, useRound } from '../../game-kit';
import type { GameAction } from '../../game-kit';
import { cardBoxOf, feltBackground, toneForMult, useAlive, wait } from '../_cards';
import type { HandSlot, ResultTone } from '../_cards';
import { BlackjackStage, EMPTY_TABLE } from './Stage';
import type { BjHand, BjTable } from './Stage';
import { t, useLocale } from '../../lib/i18n';

/** dealing: opening cards · playing: your move · acting: a move is resolving (incl. the dealer's turn). */
type Phase = 'idle' | 'dealing' | 'playing' | 'acting' | 'settling';
type Move = 'hit' | 'stand' | 'double' | 'split';

const BACKGROUND = feltBackground('var(--sys-green)');
const PARAMS = { decks: SHOE_DECKS };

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

/** Chip text: 18, 7 / 17 for a soft hand, Blackjack for a natural (never after a split). */
export function totalText(cards: readonly Card[], split = false): string {
  if (!cards.length) return '—';
  const { total, soft } = handTotal(cards);
  if (!split && cards.length === 2 && total === 21) return 'Blackjack';
  if (soft && total < 21) return `${total - 10} / ${total}`;
  return String(total);
}

/** Hands of a view (a round saved before split existed only has `player`). */
function handsOf(v: BlackjackView): BlackjackHandView[] {
  return v.hands ?? [{ cards: v.player, total: v.playerTotal, soft: v.playerSoft, doubled: v.doubled, result: v.result, payoutMult: v.payoutMult }];
}

/** Slot id of card j in hand i: p0, p1… before a split, a0… / b0… after (new ids so the cards glide to their new hand). */
function slotId(split: boolean, hand: number, j: number): string {
  return `${split ? 'ab'[hand] : 'p'}${j}`;
}

function slot(id: string, card: Card | null, faceUp: boolean, dealt: boolean, sideways = false): HandSlot {
  return { id, card, faceUp, dealt, sideways };
}

function handSlot(v: BlackjackView, hand: number, j: number, dealt: boolean): HandSlot {
  const h = handsOf(v)[hand];
  return slot(slotId(!!v.split, hand, j), h.cards[j], true, dealt, h.doubled && j === 2);
}

function restoreTable(v: BlackjackView): BjTable {
  const split = !!v.split;
  const hands: BjHand[] = handsOf(v).map((h, i) => ({
    slots: h.cards.map((_, j) => handSlot(v, i, j, false)),
    total: totalText(h.cards, split),
    tone: 'neutral',
  }));
  const dealer = v.dealer.map((c, i) => slot(`d${i}`, c, true, false));
  if (v.holeHidden) dealer.push(slot('d1', null, false, false));
  return { ...EMPTY_TABLE, hands, active: split && v.holeHidden ? v.active : null, dealer, dealerTotal: totalText(v.dealer) };
}

/** "一手贏、一手輸" for a split round. */
function splitTitle(tones: ResultTone[]): string {
  const [a, b] = tones;
  if (a === b) return a === 'push' ? t('兩手平手') : a === 'win' ? t('兩手都贏') : t('兩手都輸');
  const order: ResultTone[] = ['win', 'push', 'loss'];
  const [x, y] = order.indexOf(a) < order.indexOf(b) ? [a, b] : [b, a];
  return x === 'win' ? (y === 'push' ? t('一手贏、一手平') : t('一手贏、一手輸')) : t('一手平、一手輸');
}

function Rules() {
  return (
    <div className="cards-rules">
      <p>{t('比莊家更接近 21 點就贏，超過 21 點就爆牌。A 算 1 或 11，J、Q、K 算 10。')}</p>
      <p>{t('頭兩張就是 21 點叫 Blackjack，回購 2.50x；雙方都是 Blackjack 算平手。莊家發完牌會先看底牌，是 Blackjack 就直接開牌，你只輸這一注。')}</p>
      <p>{t('叫牌：再拿一張。停牌：不拿了，換莊家補牌。加倍：只在頭兩張時可以，下注加倍、只再拿一張。莊家 17 點以上停牌（A 當 11 的 17 點也停）。')}</p>
      <p>{t('分牌：頭兩張點數一樣（例如兩張 8，或 K 和 10）時，可以再下一注，把牌分成兩手，從左邊那手開始，各自補牌、各自跟莊家比。每局只能分一次，分開的兩手也可以加倍。分開的 A 各補一張就停。分牌後湊到 21 點不算 Blackjack，贏了是 2.00x。')}</p>
      <p>{t('每一局都用六副牌（312 張）重新洗牌，所以同一張牌可能出現兩次。')}</p>
      <table className="cards-rules-table">
        <tbody>
          {BLACKJACK_PAYOUTS.map((r) => (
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

export default function BlackjackScreen() {
  useLocale();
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
  const setHand = (i: number, fn: (h: BjHand) => BjHand) => setTable((t) => ({ ...t, hands: t.hands.map((h, k) => (k === i ? fn(h) : h)) }));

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
    if (tableRef.current.hands.length || tableRef.current.dealer.length) {
      setTable((t) => ({ ...t, clearing: true }));
      await wait(230);
    }
    setTable(() => ({ ...EMPTY_TABLE, hands: [{ slots: [], total: null, tone: 'neutral' }] }));
    const order: ['p' | 'd', number][] = [['p', 0], ['d', 0], ['p', 1], ['d', 1]];
    for (const [who, i] of order) {
      if (!alive.current) return;
      if (who === 'p') setHand(0, (h) => ({ ...h, slots: [...h.slots, handSlot(v, 0, i, true)] }));
      else setTable((t) => ({ ...t, dealer: [...t.dealer, i === 1 ? slot('d1', null, false, true) : slot('d0', v.dealer[0], true, true)] }));
      sfx('deal');
      await wait(230);
    }
    await wait(200);
    setHand(0, (h) => ({ ...h, total: totalText(handsOf(v)[0].cards) }));
    setTable((t) => ({ ...t, dealerTotal: totalText(v.dealer.slice(0, 1)) }));
  }

  /** The pair slides apart into two hands. */
  async function splitApart(v: BlackjackView) {
    const root = document.querySelector('.bj');
    const from = [cardBoxOf(root, 'p0'), cardBoxOf(root, 'p1')];
    const hands = handsOf(v);
    setTable((t) => ({
      ...t,
      active: 0,
      hands: [0, 1].map((i) => ({
        slots: [{ ...slot(slotId(true, i, 0), hands[i].cards[0], true, false), moveFrom: from[i] }],
        total: totalText(hands[i].cards.slice(0, 1), true),
        tone: 'neutral',
      })),
    }));
    sfx('deal');
    await wait(420);
  }

  /** Deal every card the view has that the table doesn't, hand by hand (the engine's order). */
  async function dealHands(v: BlackjackView) {
    const split = !!v.split;
    const hands = handsOf(v);
    for (let i = 0; i < hands.length; i++) {
      const have = tableRef.current.hands[i]?.slots.length ?? 0;
      if (have >= hands[i].cards.length) continue;
      if (split) setTable((t) => ({ ...t, active: i }));
      for (let j = have; j < hands[i].cards.length; j++) {
        if (!alive.current) return;
        setHand(i, (h) => ({ ...h, slots: [...h.slots, handSlot(v, i, j, true)] }));
        sfx('deal');
        await wait(380);
      }
      setHand(i, (h) => ({ ...h, total: totalText(hands[i].cards, split) }));
    }
    setTable((t) => ({ ...t, active: split && v.holeHidden ? v.active : null }));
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
      setTable((t) => ({ ...t, dealer: [...t.dealer, slot(`d${i}`, v.dealer[i], true, true)] }));
      sfx('deal');
      await wait(420);
      setTable((t) => ({ ...t, dealerTotal: totalText(v.dealer.slice(0, i + 1)) }));
    }
  }

  async function settle(r: RoundResponse<BlackjackView>) {
    const v = r.view;
    const hands = handsOf(v);
    // Shown as payout ÷ everything you put in (same as the card), so a doubled or split round reads like any other.
    const units = hands.reduce((n, h) => n + (h.doubled ? 2 : 1), 0);
    const mult = r2((v.payoutMult ?? 0) / units);
    const tone = toneForMult(mult);
    const handTones = hands.map((h) => toneForMult(h.payoutMult ?? 0, h.doubled ? 2 : 1));
    const chip = (t: ResultTone) => (t === 'win' ? 'win' : t === 'push' ? 'push' : 'loss');
    const resultTitle = v.split ? splitTitle(handTones) : t(RESULT_TITLE[v.result ?? 'lose']);
    setTable((t) => ({
      ...t,
      active: null,
      dealerTone: tone === 'loss' ? 'win' : tone === 'push' ? 'push' : 'neutral',
      result: { mult, title: resultTitle, tone },
      hands: t.hands.map((h, i) => ({
        ...h,
        tone: chip(handTones[i] ?? tone),
        slots: h.slots.map((s) => ({ ...s, emphasis: (handTones[i] ?? tone) === 'loss' ? 'dim' : null })),
      })),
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
      r = await round.start(PARAMS);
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

  async function act(type: Move) {
    if (phase !== 'playing' || round.busy) return;
    setPhase('acting');
    let r: RoundResponse<BlackjackView>;
    try {
      r = await round.act({ type });
    } catch (e) {
      if (!alive.current) return;
      // Finished elsewhere (another tab or device): show how it ended and get ready for a new deal.
      const over = e instanceof ApiFailure && e.code === 'ROUND_OVER' ? ((e.body as ApiError | null)?.round as RoundResponse<BlackjackView> | undefined) : undefined;
      if (over?.done) {
        setTable(() => restoreTable(over.view));
        setPhase('idle');
      } else setPhase('playing');
      return;
    }
    if (type === 'split') await splitApart(r.view);
    if (!alive.current) return;
    await dealHands(r.view);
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
      { label: t('叫牌'), onPress: () => void act('hit'), disabled: !live },
      { label: t('停牌'), tone: 'secondary', onPress: () => void act('stand'), disabled: !live },
      { label: t('加倍'), tone: 'secondary', detail: t('再下一注'), onPress: () => void act('double'), disabled: !live || !view?.canDouble },
      { label: t('分牌'), tone: 'secondary', detail: t('再下一注'), onPress: () => void act('split'), disabled: !live || !view?.canSplit },
    ];
  } else {
    actions = [
      {
        label: t('發牌'),
        detail: t('贏了回購 {amount}', { amount: fmtMoney(payoutOf(amount, 2)) }),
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
