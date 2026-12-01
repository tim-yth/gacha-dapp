import { useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, Glass, NeedWallet, PageHeader } from '../components/ui';
import type { Rarity } from '../data';

interface CardT { v: number; label: string }

function newDeck(): CardT[] {
  const suits = ['♠', '♥', '♦', '♣'];
  const deck: CardT[] = [];
  for (const s of suits) {
    const ranks: [string, number][] = [
      ['A', 11], ['2', 2], ['3', 3], ['4', 4], ['5', 5], ['6', 6], ['7', 7],
      ['8', 8], ['9', 9], ['10', 10], ['J', 10], ['Q', 10], ['K', 10],
    ];
    for (const [r, v] of ranks) deck.push({ v, label: r + s });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = deck[i]; deck[i] = deck[j]; deck[j] = t;
  }
  return deck;
}

function handValue(cards: CardT[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) { total += c.v; if (c.label.startsWith('A')) aces++; }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}

type Phase = 'idle' | 'playing' | 'dealer' | 'done';

export default function Blackjack() {
  const { connected, balance, openPack } = useStore();
  const [amount, setAmount] = useState(10);
  const [deck, setDeck] = useState<CardT[]>([]);
  const [player, setPlayer] = useState<CardT[]>([]);
  const [dealer, setDealer] = useState<CardT[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [msg, setMsg] = useState('');
  const [doubled, setDoubled] = useState(false);
  const [hideHole, setHideHole] = useState(true);

  if (!connected) {
    return (
      <div>
        <PageHeader title="21 點開卡" sub="標準 21 點，牌局決定稀有度池" />
        <NeedWallet />
      </div>
    );
  }

  const pv = handValue(player);
  const dv = handValue(dealer);

  function deal() {
    if (balance < amount) { setMsg('試玩幣不足，請先重置或賣回卡片。'); return; }
    const d = newDeck();
    const p = [d.pop() as CardT, d.pop() as CardT];
    const dl = [d.pop() as CardT, d.pop() as CardT];
    setDeck(d); setPlayer(p); setDealer(dl);
    setPhase('playing'); setDoubled(false); setHideHole(true);
    const v = handValue(p);
    if (v.total === 21) { setMsg('Blackjack！直接進大獎池。'); finish(p, dl, d, true); }
    else setMsg('你的牌 ' + v.total + ' 點，莊家明牌 ' + dl[0].label + '。');
  }

  function finish(p: CardT[], dl: CardT[], d: CardT[], bj: boolean) {
    setHideHole(false);
    setPhase('dealer');
    let cur = [...dl];
    let rest = [...d];
    while (handValue(cur).total < 17) { cur.push(rest.pop() as CardT); }
    setDealer(cur); setDeck(rest);
    const pv2 = handValue(p);
    const dv2 = handValue(cur);
    let tier: Rarity;
    let result: string;
    if (bj) { tier = 'UR'; result = 'Blackjack！大獎池'; }
    else if (pv2.total > 21) { tier = 'N'; result = '爆牌 ' + pv2.total + ' 點 → 普通池'; }
    else if (dv2.total > 21) { tier = 'SR'; result = '莊家爆牌 ' + dv2.total + ' 點 → 平手池'; }
    else if (pv2.total === 21) { tier = 'UR'; result = '21 點！大獎池'; }
    else if (pv2.total === 20) { tier = 'SSR'; result = '20 點 → 雙倍池'; }
    else if (pv2.total >= 17) { tier = 'SR'; result = pv2.total + ' 點 → 平手池'; }
    else if (pv2.total > dv2.total) { tier = 'R'; result = pv2.total + ' 點勝莊家 ' + dv2.total + ' 點 → 稀有池'; }
    else if (pv2.total === dv2.total) { tier = 'SR'; result = '平手 ' + pv2.total + ' 點 → 平手池'; }
    else { tier = 'N'; result = pv2.total + ' 點輸莊家 ' + dv2.total + ' 點 → 普通池'; }
    setMsg(result + '，正在開卡…');
    setPhase('done');
    window.setTimeout(() => { openPack('21 點開卡', doubled ? amount * 2 : amount, tier, result); }, 600);
  }

  function hit() {
    const d = [...deck];
    const c = d.pop() as CardT;
    const p = [...player, c];
    setDeck(d); setPlayer(p);
    const v = handValue(p);
    if (v.total > 21) { setMsg('爆牌了…'); finish(p, dealer, d, false); }
    else if (v.total === 21) { finish(p, dealer, d, false); }
    else setMsg('你的牌 ' + v.total + ' 點。');
  }

  function stand() { finish(player, dealer, deck, false); }

  function doubleDown() {
    if (balance < amount * 2) { setMsg('加倍需要 ' + amount * 2 + ' 試玩幣，餘額不足。'); return; }
    setDoubled(true);
    const d = [...deck];
    const p = [...player, d.pop() as CardT];
    setDeck(d); setPlayer(p);
    window.setTimeout(() => finish(p, dealer, d, false), 350);
  }

  function renderHand(cards: CardT[], hidden: boolean) {
    return (
      <div className="flex gap-2 flex-wrap">
        {cards.map((c, i) => {
          const red = c.label.includes('♥') || c.label.includes('♦');
          const faceDown = hidden && i === 1;
          return (
            <div key={i} className={`w-14 h-20 rounded-xl flex items-center justify-center text-lg font-extrabold shadow ${faceDown ? 'bg-gradient-to-br from-amber-500 to-amber-700 text-white' : 'bg-white text-stone-800'} ${red && !faceDown ? 'text-red-600' : ''}`}>
              {faceDown ? '✦' : c.label}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="21 點開卡" sub={`莊家 17 停牌 · Blackjack 直接進大獎池 · 餘額 ${balance} 試玩幣`} />
      <Glass className="p-4 mb-3">
        <div className="text-sm font-bold mb-1">莊家 {phase === 'idle' ? '' : hideHole && phase === 'playing' ? '(明牌 ' + dealer[0]?.label + ')' : dv.total + ' 點'}</div>
        {phase === 'idle' ? <div className="text-stone-400 text-sm py-6">還沒發牌</div> : renderHand(dealer, hideHole && phase === 'playing')}
        <div className="text-sm font-bold mt-4 mb-1">你 {phase === 'idle' ? '' : pv.total + ' 點' + (pv.soft ? '（軟牌）' : '')}</div>
        {phase === 'idle' ? <div className="text-stone-400 text-sm py-6">選金額後按「發牌」</div> : renderHand(player, false)}
      </Glass>

      {msg ? <div className="glass rounded-2xl px-4 py-3 text-sm mb-3">{msg}</div> : null}

      {phase === 'idle' || phase === 'done' ? (
        <div>
          <div className="text-xs font-bold text-stone-500 mb-2">開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full mt-3" onClick={deal} disabled={balance < amount}>
            {phase === 'done' ? '再開一局' : '發牌 · ' + amount + ' 試玩幣'}
          </Btn>
          <p className="text-[11px] text-stone-500 mt-2">映射：爆牌→普通池 · 17–19 點→平手池 · 20 點→雙倍池 · 21 點/Blackjack→大獎池。牌局只決定池，不直接決定哪張卡。</p>
        </div>
      ) : (
        <div className="flex gap-2">
          <Btn className="flex-1" onClick={hit}>叫牌 Hit</Btn>
          <Btn variant="ghost" className="flex-1" onClick={stand}>停牌 Stand</Btn>
          <Btn variant="ghost" className="flex-1" onClick={doubleDown} disabled={player.length !== 2}>加倍 Double</Btn>
        </div>
      )}

      <div className="mt-4">
        <p className="text-[11px] text-stone-500">試玩版隨機為前端模擬；正式版發牌用 commit-reveal、抽卡用 Chainlink VRF，兩份證明都會列在紀錄裡。</p>
      </div>
    </div>
  );
}
