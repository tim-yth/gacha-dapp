// Dev-only sample game (/kit/game): exercises GameScreen, the bet panel and the
// card reveal with a fake local round (no server, no balance change).
import { useState } from 'react';
import { GameScreen, revealCard, useBet, fmtMoney, payoutOf, fmtMult, sfx, haptic } from '../game-kit';
import { Segmented } from '../ui';
import { cardForMult } from '../../shared/cards';
import type { CardDTO } from '../../shared/api-types';

const DEMO_MULTS = [0, 0.4, 0.8, 1, 1.5, 2.2, 4.5, 12];

export default function KitGame() {
  const bet = useBet('dice');
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [mult, setMult] = useState<number | null>(null);
  const [pick, setPick] = useState<'random' | 'win' | 'big'>('random');

  async function play() {
    setPhase('running');
    sfx('click');
    await new Promise((r) => setTimeout(r, 450));
    const pool = pick === 'big' ? [4.5, 12] : pick === 'win' ? [1.5, 2.2] : DEMO_MULTS;
    const m = pool[Math.floor(Math.random() * pool.length)];
    setMult(m);
    setPhase('done');
    haptic(m > 1 ? 'medium' : 'light');
    const def = cardForMult(m);
    const buyback = Math.round(bet.amount * m * 100) / 100;
    const card: CardDTO = {
      id: `demo-${Date.now()}`,
      cardId: def.id,
      rarity: def.rarity,
      buyback,
      status: buyback > 0 ? 'escrow' : 'kept',
      obtainedAt: Date.now(),
      expiresAt: buyback > 0 ? Date.now() + 72 * 3600_000 : null,
      soldAt: null,
      playId: 'demo',
      game: 'dice',
      stake: bet.amount,
      mult: m,
    };
    await new Promise((r) => setTimeout(r, 350));
    await revealCard(card, null, { demo: true });
  }

  const tone = mult === null ? 'var(--label-3)' : mult > 1 ? 'var(--win)' : mult === 1 ? 'var(--label)' : 'var(--loss)';
  return (
    <GameScreen
      gameId="dice"
      stage={
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
          <div>
            <div className="t-num" style={{ fontSize: '22cqh', lineHeight: 1, fontWeight: 700, color: tone, transition: 'color 300ms' }}>
              {mult === null ? '—' : fmtMult(mult)}
            </div>
            <div className="t-subhead t-2" style={{ marginTop: 12 }}>
              {phase === 'running' ? '開獎中…' : mult === null ? '示範用的假局，不會扣款' : `回購價 ${fmtMoney(payoutOf(bet.amount, mult))} USDT`}
            </div>
          </div>
        </div>
      }
      controls={
        <Segmented
          label="結果"
          size="small"
          value={pick}
          onChange={setPick}
          options={[
            { value: 'random', label: '隨機' },
            { value: 'win', label: '贏' },
            { value: 'big', label: '大獎' },
          ]}
        />
      }
      actions={[{ label: '開始', onPress: play, loading: phase === 'running', detail: `下注 ${fmtMoney(bet.amount)} USDT` }]}
      rules={
        <>
          <p>這是元件總覽用的示範遊戲。按「開始」會隨機開出一個倍率，接著開卡。</p>
          <p>不會連到伺服器，也不會改變餘額。</p>
        </>
      }
    />
  );
}
