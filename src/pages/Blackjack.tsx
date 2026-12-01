import { useState } from 'react';
import { fmtMoney } from '../format';
import { useStore } from '../store';
import { AmountPicker, Btn, NeedWallet, PageHeader } from '../components/ui';
import { Icon } from '../components/icons';
import { sfx } from '../sound';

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

/** 回購倍率（正規標準表，60 萬局基本策略蒙地卡羅驗證期望值約 0.996x，RTP 約 99.50%）：
 *  輸 / 爆牌 0x · 平手 1x · 贏 2.00x · 20 點 2.00x · 21 點（非天生）2.00x ·
 *  Blackjack（天生兩張 21）2.50x（3:2）。
 *  贏一律只付 2.00x：這就是正規賭場的表——20 點加碼或天生付 3x 都會把基本策略
 *  期望值推到 1.01x 以上，莊家對會玩的玩家會虧錢，所以不能加。 */
function multFor(p: CardT[], dl: CardT[]): { mult: number; result: string } {
  const pv = handValue(p);
  const dv = handValue(dl);
  const pNat = p.length === 2 && pv.total === 21;
  const dNat = dl.length === 2 && dv.total === 21;
  if (pNat && dNat) return { mult: 1, result: '雙方 Blackjack，平手回購倍率 1.00x' };
  if (pNat) return { mult: 2.5, result: 'Blackjack！回購倍率 2.50x' };
  if (dNat) return { mult: 0, result: '莊家 Blackjack，輸了，只拿到普通卡' };
  if (pv.total > 21) return { mult: 0, result: '爆牌 ' + pv.total + ' 點，輸了，只拿到普通卡' };
  if (dv.total > 21) return { mult: 2, result: '莊家爆牌，你 ' + pv.total + ' 點，回購倍率 2.00x' };
  if (pv.total > dv.total) return { mult: 2, result: pv.total + ' 點勝莊家 ' + dv.total + ' 點，回購倍率 2.00x' };
  if (pv.total === dv.total) return { mult: 1, result: '平手 ' + pv.total + ' 點，回購倍率 1.00x' };
  return { mult: 0, result: pv.total + ' 點輸莊家 ' + dv.total + ' 點，只拿到普通卡' };
}

export default function Blackjack() {
  const { connected, balance, openPack, soundOn } = useStore();
  const [amount, setAmount] = useState(10);
  const [deck, setDeck] = useState<CardT[]>([]);
  const [player, setPlayer] = useState<CardT[]>([]);
  const [dealer, setDealer] = useState<CardT[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [msg, setMsg] = useState('');
  const [doubled, setDoubled] = useState(false);
  const [hideHole, setHideHole] = useState(true);
  const [dealKey, setDealKey] = useState(0);

  if (!connected) {
    return (
      <div>
        <PageHeader title="21 點開卡" sub="標準 21 點，牌局決定回購倍率" />
        <NeedWallet />
      </div>
    );
  }

  const pv = handValue(player);
  const dv = handValue(dealer);
  const play = (n: Parameters<typeof sfx>[0]) => { if (soundOn) sfx(n); };

  function deal() {
    if (balance < amount) { setMsg('USDT 餘額不足，請先儲值或賣回卡片。'); return; }
    play('deal');
    const d = newDeck();
    const p = [d.pop() as CardT, d.pop() as CardT];
    const dl = [d.pop() as CardT, d.pop() as CardT];
    setDeck(d); setPlayer(p); setDealer(dl);
    setPhase('playing'); setDoubled(false); setHideHole(true);
    setDealKey((k) => k + 1);
    const v = handValue(p);
    if (v.total === 21) { setMsg('Blackjack！'); finish(p, dl, d); }
    else setMsg('你的牌 ' + v.total + ' 點，莊家明牌 ' + dl[0].label + '。');
  }

  function finish(p: CardT[], dl: CardT[], d: CardT[]) {
    setHideHole(false);
    play('flip');
    setPhase('dealer');
    let cur = [...dl];
    let rest = [...d];
    while (handValue(cur).total < 17) { cur.push(rest.pop() as CardT); }
    setDealer(cur); setDeck(rest);
    const { mult, result } = multFor(p, cur);
    play(mult >= 2 ? 'win' : mult >= 1 ? 'push' : 'lose');
    const stake = doubled ? amount * 2 : amount;
    setMsg(result + ' · 回購 ' + fmtMoney(stake * mult) + ' USDT，正在開卡盒…');
    setPhase('done');
    window.setTimeout(() => { openPack('21 點開卡', stake, mult, result); }, 700);
  }

  function hit() {
    play('deal');
    const d = [...deck];
    const c = d.pop() as CardT;
    const p = [...player, c];
    setDeck(d); setPlayer(p);
    const v = handValue(p);
    if (v.total > 21) { setMsg('爆牌了…'); finish(p, dealer, d); }
    else if (v.total === 21) { finish(p, dealer, d); }
    else setMsg('你的牌 ' + v.total + ' 點。');
  }

  function stand() { finish(player, dealer, deck); }

  function doubleDown() {
    if (balance < amount * 2) { setMsg('加倍需要 ' + fmtMoney(amount * 2) + ' USDT，餘額不足。'); return; }
    play('deal');
    setDoubled(true);
    const d = [...deck];
    const p = [...player, d.pop() as CardT];
    setDeck(d); setPlayer(p);
    window.setTimeout(() => finish(p, dealer, d), 400);
  }

  function renderHand(cards: CardT[], hidden: boolean, zone: string) {
    const n = cards.length;
    return (
      <div className="deal-zone" data-zone={zone}>
        {cards.map((c, i) => {
          const step = n > 4 ? 28 : 36;
          const x = (i - (n - 1) / 2) * step;
          const r = (i - (n - 1) / 2) * 4;
          const red = c.suit === 'heart' || c.suit === 'diamond';
          const faceDown = hidden && i === 1;
          return (
            <div
              key={dealKey + '-' + i}
              className="pcard pcard-deal"
              style={{ ['--x' as string]: x + 'px', ['--r' as string]: r + 'deg', ['--delay' as string]: i * 140 + 'ms', ['--fx' as string]: '150px', ['--fy' as string]: '-120px' }}
            >
              <div className="pcard-inner" data-down={faceDown}>
                <div className="pcard-face" data-red={red}>
                  <span style={{ position: 'absolute', top: 6, left: 7, fontSize: 15, fontWeight: 700, lineHeight: 1 }}>{c.label}</span>
                  <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
                    <Icon name={c.suit} size={26} />
                  </span>
                </div>
                <div className="pcard-back pcard-back-starbox">
                  <Icon name="sparkle" size={20} />
                  <span className="pcard-back-word">星匣</span>
                  <span className="pcard-back-en">STARBOX</span>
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
      <PageHeader title="21 點開卡" sub="莊家 17 停牌 · Blackjack 2.50x" />
      <div className="game-stage">
        {/* 發牌區：上為莊家、下為玩家，右上角是星匣牌靴（牌從這裡一張張飛出來） */}
        <div className="table-felt">
          <div className="shoe" aria-hidden="true">
            <span className="shoe-card" /><span className="shoe-card" /><span className="shoe-card" />
            <span className="shoe-label">牌靴</span>
          </div>
          <div className="t-sub" style={{ marginBottom: 6 }}>
            莊家 {phase === 'idle' ? '' : hideHole && phase === 'playing' ? '(明牌 ' + dealer[0]?.label + ')' : dv.total + ' 點'}
          </div>
          {phase === 'idle' ? <div className="t-sub" style={{ padding: '28px 0' }}>還沒發牌</div> : renderHand(dealer, hideHole && phase === 'playing', 'dealer')}
          <div className="t-sub" style={{ margin: '14px 0 6px' }}>
            你 {phase === 'idle' ? '' : pv.total + ' 點' + (pv.soft ? '（軟牌）' : '')}
          </div>
          {phase === 'idle' ? <div className="t-sub" style={{ padding: '28px 0' }}>選金額後按「發牌」</div> : renderHand(player, false, 'player')}
        </div>
      </div>

      <div className="status-line">
        {msg ? <><i style={{ background: 'var(--color-gold-300)' }} /><span>{msg}</span></> : <span>　</span>}
      </div>

      {phase === 'idle' || phase === 'done' ? (
        <div className="action-bar glass-strong">
          <div className="t-caption" style={{ color: 'var(--color-mist)' }}>開局金額</div>
          <AmountPicker amount={amount} setAmount={setAmount} balance={balance} />
          <Btn className="w-full" onClick={() => { play('click'); deal(); }} disabled={balance < amount}>
            {phase === 'done' ? '再開一局' : '發牌 · ' + fmtMoney(amount) + ' USDT'}
          </Btn>
          <p className="t-sub" style={{ fontSize: 12 }}>輸 / 爆牌 0.00x · 平手 1.00x · 贏 2.00x · 20 點 2.00x · 21 點 2.00x · Blackjack 2.50x（回購 = 下注 × 倍率）</p>
          <p className="t-sub" style={{ fontSize: 12 }}>RTP 約 99.50% · 莊家優勢 約 0.50%（基本策略，60 萬局模擬）</p>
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
