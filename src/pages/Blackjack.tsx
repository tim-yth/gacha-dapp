import { useState } from 'react';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { Icon } from '../components/icons';
import type { Rarity } from '../data';

interface CardT { v: number; label: string; suit: 'spade' | 'heart' | 'diamond' | 'club' }

function newDeck(): CardT[] {
  const suits: CardT['suit'][] = ['spade', 'heart', 'diamond', 'club'];
  const deck: CardT[] = [];
  for (const s of suits) {
    const ranks: [string, number][] = [
      ['A', 11], ['2', 2], ['3', 3], ['4', 4], ['5', 5], ['6', 6], ['7', 7],
      ['8', 8], ['9', 9], ['10', 10], ['J', 10], ['Q', 10], ['K', 10],
    ];
    for (const [r, v] of ranks) deck.push({ v, label: r, suit: s });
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
    if (balance < amount) { setMsg('USDT 餘額不足，請先儲值或賣回卡片。'); return; }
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
    if (balance < amount * 2) { setMsg('加倍需要 ' + amount * 2 + ' USDT，餘額不足。'); return; }
    setDoubled(true);
    const d = [...deck];
    const p = [...player, d.pop() as CardT];
    setDeck(d); setPlayer(p);
    window.setTimeout(() => finish(p, dealer, d, false), 350);
  }

  function renderHand(cards: CardT[], hidden: boolean) {
    const n = cards.length;
    return (
      <div style={{ position: 'relative', height: 90 }}>
        {cards.map((c, i) => {
          const x = (i - (n - 1) / 2) * 36;
          const r = (i - (n - 1) / 2) * 4;
          const suit = c.suit;
          const red = suit === 'heart' || suit === 'diamond';
          const faceDown = hidden && i === 1;
          return (
            <div
              key={i}
              className="pcard pcard-deal"
              style={{ ['--x' as string]: x + 'px', ['--r' as string]: r + 'deg', ['--delay' as string]: i * 80 + 'ms' }}
            >
              <div className="pcard-inner" data-down={faceDown}>
                <div className="pcard-face" data-red={red}>
                  <span style={{ position: 'absolute', top: 6, left: 7, fontSize: 15, fontWeight: 700, lineHeight: 1 }}>{c.label}</span>
                  <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
                    <Icon name={suit} size={26} />
                  </span>
                </div>
                <div className="pcard-back">
                  <Icon name="sparkle" size={20} />
                </div>
              </div>
            </div>
          );
        })}
        {n === 0 ? <div className="pcard-slot" /> : null}
      </div>
    );
  }

  return (
    <div className="game">
      <PageHeader title="21 點開卡" sub={`莊家 17 停牌 · Blackjack 直接進大獎池 · 餘額 ${balance} USDT`} />
      <div className="game-stage">
        <div className="t-sub" style={{ marginBottom: 6 }}>
          莊家 {phase === 'idle' ? '' : hideHole && phase === 'playing' ? '(明牌 ' + dealer[0]?.label + ')' : dv.total + ' 點'}
        </div>
        {phase === 'idle' ? <div className="t-sub" style={{ padding: '28px 0' }}>還沒發牌</div> : renderHand(dealer, hideHole && phase === 'playing')}
        <div className="t-sub" style={{ margin: '14px 0 6px' }}>
          你 {phase === 'idle' ? '' : pv.total + ' 點' + (pv.soft ? '（軟牌）' : '')}
        </div>
        {phase === 'idle' ? <div className="t-sub" style={{ padding: '28px 0' }}>選金額後按「發牌」</div> : renderHand(player, false)}
      </div>

      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>

      {phase === 'idle' || phase === 'done' ? (
        <div className="action-bar glass-strong">
          <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full" onClick={deal} disabled={balance < amount}>
            {phase === 'done' ? '再開一局' : '發牌 · ' + amount + ' USDT'}
          </Btn>
          <p className="t-sub" style={{ fontSize: 12 }}>爆牌→普通池 · 17–19 點→平手池 · 20 點→雙倍池 · 21 點→大獎池</p>
        </div>
      ) : (
        <div className="action-bar glass-strong">
          <div className="flex gap-2">
            <Btn className="flex-1" onClick={hit}><Icon name="hand" size={18} />叫牌</Btn>
            <Btn variant="ghost" className="flex-1" onClick={stand}>停牌</Btn>
            <Btn variant="ghost" className="flex-1" onClick={doubleDown} disabled={player.length !== 2}><Icon name="double" size={18} />加倍</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
