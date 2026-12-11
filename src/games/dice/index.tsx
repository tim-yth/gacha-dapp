// 骰子: pick a win chance, roll 0–99, win when the roll is below the chance.
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import { Slider } from '../../ui/controls';
import { DICE_CHANCE_MAX, DICE_CHANCE_MIN, diceMultiplier, diceRtp } from '../../../shared/games/dice';
import type { DiceView } from '../../../shared/games/dice';
import { t, useLocale } from '../../lib/i18n';
import './dice.css';

const MIN_SPIN_MS = 380;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const DIGITS = Array.from({ length: 40 }, (_, i) => i % 10);

/** Slot-style digit reel driven imperatively (no React state per frame). */
class Reel {
  el: HTMLDivElement;
  constructor(el: HTMLDivElement) {
    this.el = el;
  }
  private h() {
    return this.el.parentElement!.getBoundingClientRect().height || 1;
  }
  show(d: number) {
    this.el.style.animation = 'none';
    this.el.style.transition = 'none';
    this.el.style.transform = `translateY(${-d}em)`;
  }
  spin(periodMs: number) {
    this.el.style.transition = 'none';
    this.el.style.transform = '';
    this.el.style.animation = `dice-spin ${periodMs}ms linear infinite`;
  }
  /** Decelerate from the current spin onto digit d; resolves when settled. */
  land(d: number, ms: number): Promise<void> {
    const h = this.h();
    const y = new DOMMatrixReadOnly(getComputedStyle(this.el).transform).m42;
    this.el.style.animation = 'none';
    this.el.style.transform = `translateY(${y}px)`;
    void this.el.offsetHeight;
    const cur = -y / h;
    const final = Math.ceil((cur + 9 - d) / 10) * 10 + d;
    this.el.style.transition = `transform ${ms}ms cubic-bezier(0.22, 0.55, 0.3, 1.07)`;
    this.el.style.transform = `translateY(${-final}em)`;
    return new Promise((res) => {
      window.setTimeout(() => {
        this.show(d);
        res();
      }, ms + 20);
    });
  }
}

export default function Game() {
  useLocale();
  const bet = useBet('dice');
  const round = useRound<DiceView>('dice');
  const full = useFullMotion();
  const [chance, setChance] = useState(50);
  const [phase, setPhase] = useState<'idle' | 'rolling' | 'done'>('idle');
  const [last, setLast] = useState<DiceView | null>(null);
  const tensRef = useRef<HTMLDivElement>(null);
  const onesRef = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reels = () => [new Reel(tensRef.current!), new Reel(onesRef.current!)] as const;
  useEffect(() => {
    const [t, o] = reels();
    t.show(0);
    o.show(0);
  }, []);

  const mult = diceMultiplier(chance);
  const busy = phase === 'rolling';

  async function roll() {
    if (busy || round.busy || !bet.valid) return;
    setPhase('rolling');
    sfx('dice');
    const [tens, ones] = reels();
    const t0 = performance.now();
    if (full) {
      tens.spin(360);
      ones.spin(260);
    }
    let r;
    try {
      r = await round.start({ chance });
    } catch {
      if (alive.current) {
        tens.show(last ? Math.floor(last.roll / 10) : 0);
        ones.show(last ? last.roll % 10 : 0);
        setPhase(last ? 'done' : 'idle');
      }
      return;
    }
    if (!alive.current) return;
    const { roll: value } = r.view;
    if (full) {
      await sleep(MIN_SPIN_MS - (performance.now() - t0));
      const a = tens.land(Math.floor(value / 10), 620);
      await sleep(170);
      await Promise.all([a, ones.land(value % 10, 640)]);
    } else {
      tens.show(Math.floor(value / 10));
      ones.show(value % 10);
    }
    if (!alive.current) return;
    setLast(r.view);
    setPhase('done');
    haptic(r.view.win ? 'medium' : 'light');
    await sleep(full ? 620 : 200); // let the marker glide before the card reveal
    if (!alive.current) return;
    await round.finish(r);
  }

  const result = phase === 'done' && last ? (last.win ? 'win' : 'lose') : undefined;
  const pos = last ? (last.roll + 0.5) / 100 : chance / 100;
  const zone = phase === 'done' && last ? last.chance : chance;
  let caption = t('擲出小於 {chance} 就贏', { chance });
  if (phase === 'rolling') caption = t('擲骰中');
  else if (phase === 'done' && last) caption = last.win ? t('擲出 {roll}，贏了', { roll: last.roll }) : t('擲出 {roll}，沒有小於 {chance}', { roll: last.roll, chance: last.chance });

  const stage = (
    <div className="dice-stage" data-phase={phase} data-result={result} data-marker={last ? '' : undefined} style={{ '--chance': zone } as CSSProperties}>
      <div className="dice-hero">
        <div className="dice-reels" aria-hidden="true">
          <div className="dice-reel">
            <div className="dice-strip" ref={tensRef}>
              {DIGITS.map((d, i) => <span key={i}>{d}</span>)}
            </div>
          </div>
          <div className="dice-reel">
            <div className="dice-strip" ref={onesRef}>
              {DIGITS.map((d, i) => <span key={i}>{d}</span>)}
            </div>
          </div>
        </div>
        <div className="dice-caption" aria-live="polite">{caption}</div>
      </div>
      <div className="dice-track-wrap" aria-hidden="true">
        <div className="dice-marker" style={{ '--pos': pos } as CSSProperties}>
          <div className="dice-bubble">{last ? last.roll : ''}</div>
        </div>
        <div className="dice-track">
          <div className="dice-track-win" />
        </div>
        <div className="dice-ticks">
          {[0, 25, 50, 75, 100].map((t) => (
            <span key={t} style={{ left: `${t}%`, opacity: Math.abs(t - zone) < 13 ? 0 : 1 }}>{t}</span>
          ))}
        </div>
        <div className="dice-threshold">{t('小於 {zone}', { zone })}</div>
      </div>
      <div className="dice-stats">
        <div className="dice-stat">
          <span className="dice-stat-label">{t('倍率')}</span>
          <span className="dice-stat-value">{fmtMult(mult)}</span>
        </div>
        <div className="dice-stat">
          <span className="dice-stat-label">{t('勝率')}</span>
          <span className="dice-stat-value">{chance}%</span>
        </div>
        <div className="dice-stat">
          <span className="dice-stat-label">{t('贏了回購')}</span>
          <span className="dice-stat-value">{fmtMoney(payoutOf(bet.amount, mult))}</span>
        </div>
      </div>
    </div>
  );

  const controls = (
    <div className="dice-control">
      <div className="dice-control-label">
        <span>{t('勝率')}</span>
        <b>{chance}%</b>
      </div>
      <Slider
        value={chance}
        onChange={(v) => {
          setChance(v);
          if (phase === 'done') setPhase('idle');
        }}
        min={DICE_CHANCE_MIN}
        max={DICE_CHANCE_MAX}
        step={1}
        label={t('勝率')}
        valueText={t('勝率 {chance}%，倍率 {mult}', { chance, mult: fmtMult(mult) })}
        disabled={busy}
      />
    </div>
  );

  return (
    <GameScreen
      gameId="dice"
      stage={stage}
      controls={controls}
      roundActive={busy}
      actions={[{ label: busy ? t('擲骰中') : t('擲骰'), detail: t('贏了回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, mult)) }), onPress: roll, disabled: busy || !bet.valid }]}
      rules={
        <>
          <p>{t('拖動勝率，擲出 0 到 99 的數字；數字小於勝率就贏。')}</p>
          <p>{t('倍率 = 0.99 ÷ 勝率，勝率越低倍率越高。例如勝率 50% 贏了是 {mult50}，勝率 10% 是 {mult10}。', { mult50: fmtMult(diceMultiplier(50)), mult10: fmtMult(diceMultiplier(10)) })}</p>
          <p>{t('目前設定的長期回購率：{rtp}%。', { rtp: (diceRtp(chance) * 100).toFixed(2) })}</p>
        </>
      }
    />
  );
}
