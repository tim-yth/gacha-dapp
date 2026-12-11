// 高塔攀爬: nine floors, four tiles each, one trap per floor. Pick a tile to climb; collect
// any time after the first floor; floor 9 collects automatically; a trap loses everything.
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, sfx, useBet, useFullMotion, useRound } from '../../game-kit';
import type { GameAction } from '../../game-kit';
import { TOWER_COLUMNS, TOWER_FLOORS, towerMultiplier } from '../../../shared/games/tower';
import type { TowerView } from '../../../shared/games/tower';
import type { RoundResponse } from '../../../shared/api-types';
import { Bomb, Star } from './art';
import { t, useLocale } from '../../lib/i18n';
import './tower.css';

type Phase = 'idle' | 'active' | 'done';
type Mark = 'star' | 'trap' | 'ghost' | undefined;
type RowState = 'future' | 'current' | 'cleared' | 'hit';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const FLOORS = Array.from({ length: TOWER_FLOORS }, (_, i) => i);
const COLS = Array.from({ length: TOWER_COLUMNS }, (_, i) => i);
const TOP_MULT = towerMultiplier(TOWER_FLOORS);
const SHAKE: Keyframe[] = [0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` }));

export default function Game() {
  useLocale();
  const bet = useBet('tower');
  const round = useRound<TowerView>('tower');
  const full = useFullMotion();
  const [phase, setPhase] = useState<Phase>('idle');
  const [view, setView] = useState<TowerView | null>(null);
  const [sending, setSending] = useState<number | null>(null);
  const [pops, setPops] = useState(0);
  const rowsRef = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Adopt an unfinished climb from the server (resume on entry, or the round the
  // server points to when another one is still open).
  const rr = round.round;
  useEffect(() => {
    if (!rr || rr.done || rr.play.game !== 'tower') return;
    setView(rr.view);
    setPhase('active');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rr?.play.id, rr?.done]);

  const floor = view?.floor ?? 0;
  const busy = round.busy || sending !== null;
  const active = phase === 'active';

  async function begin() {
    if (busy || active || !bet.valid) return;
    haptic('light');
    sfx('deal');
    let r: RoundResponse<TowerView>;
    try {
      r = await round.start({});
    } catch {
      return;
    }
    if (!alive.current) return;
    setView(r.view);
    setPhase('active');
  }

  async function settle(r: RoundResponse<TowerView>) {
    setView(r.view);
    setPhase('done');
    setPops((n) => n + 1);
    const lost = r.view.hitFloor != null;
    if (lost) {
      sfx('mine');
      if (full) rowsRef.current?.animate(SHAKE, { duration: 420, easing: 'ease-out' });
    } else {
      sfx('cashout');
    }
    await sleep(full ? (lost ? 1100 : 800) : 300);
    if (!alive.current) return;
    await round.finish(r);
  }

  async function pick(column: number) {
    if (!active || busy) return;
    haptic('light');
    setSending(column);
    let r: RoundResponse<TowerView>;
    try {
      r = await round.act({ type: 'pick', column });
    } catch {
      if (alive.current) setSending(null);
      return;
    }
    if (!alive.current) return;
    setSending(null);
    if (r.done) {
      if (r.view.hitFloor != null) haptic('error');
      await settle(r);
      return;
    }
    sfx('gem');
    haptic('selection');
    setView(r.view);
    setPops((n) => n + 1);
  }

  async function cashout() {
    if (!active || busy || floor < 1) return;
    haptic('medium');
    let r: RoundResponse<TowerView>;
    try {
      r = await round.act({ type: 'cashout' });
    } catch {
      return;
    }
    if (!alive.current || !r.done) return;
    await settle(r);
  }

  function rowState(f: number): RowState {
    if (!view || phase === 'idle') return 'future';
    if (f < view.picks.length) return 'cleared';
    if (phase === 'done') return view.hitFloor === f ? 'hit' : 'future';
    return f === floor ? 'current' : 'future';
  }

  function tileMark(f: number, c: number): Mark {
    if (!view || phase === 'idle') return undefined;
    if (f < view.picks.length && view.picks[f] === c) return 'star';
    if (phase === 'done' && view.traps && view.traps[f] === c) return view.hitFloor === f ? 'trap' : 'ghost';
    return undefined;
  }

  const lost = phase === 'done' && view?.hitFloor != null;
  const result = phase === 'done' && view ? (lost ? 'lose' : 'win') : undefined;
  const mult = phase === 'idle' || !view ? 1 : view.multiplier;
  // The highlight capsule: the floor to pick now, the floor collected at, or the trap floor.
  const cursor = !view || phase === 'idle' ? -1 : active ? Math.min(floor, TOWER_FLOORS - 1) : lost ? view.hitFloor! : Math.max(0, view.floor - 1);

  let caption = t('每層 4 格有 1 個陷阱，爬越高倍率越高');
  if (active) caption = floor === 0 ? t('選第 1 層的一格開始爬') : t('已爬 {n} 層 · 下一層 {mult}', { n: floor, mult: fmtMult(view?.next ?? TOP_MULT) });
  else if (phase === 'done' && view) {
    const payout = t('回購 {amount} USDT', { amount: fmtMoney(round.round?.card?.buyback ?? payoutOf(bet.amount, mult)) });
    if (lost) caption = t('第 {n} 層踩到陷阱', { n: view.hitFloor! + 1 });
    else if (view.floor >= TOWER_FLOORS) caption = t('{n} 層登頂 · {payout}', { n: TOWER_FLOORS, payout });
    else caption = t('爬了 {n} 層 · {payout}', { n: view.floor, payout });
  }

  const stage = (
    <div className="tower-stage" data-phase={phase} data-result={result} data-still={full ? undefined : ''}>
      <div className="tower-hud">
        <span className="tower-mult" key={pops} data-pop={pops > 0 && full ? '' : undefined}>
          {fmtMult(mult)}
        </span>
        <span className="tower-caption" aria-live="polite">
          {caption}
        </span>
      </div>
      <div className="tower-body">
        <div className="tower-rows" ref={rowsRef}>
          <div className="tower-cursor" data-tone={result ?? 'tint'} data-hidden={cursor < 0 ? '' : undefined} style={{ '--i': Math.max(cursor, 0) } as CSSProperties} aria-hidden="true" />
          {FLOORS.map((f) => {
            const state = rowState(f);
            const current = state === 'current';
            return (
              <div key={f} className="tower-row" data-state={state} style={{ '--f': f } as CSSProperties}>
                <span className="tower-no">{f + 1}</span>
                {COLS.map((c) => {
                  const mark = tileMark(f, c);
                  return (
                    <button
                      key={c}
                      type="button"
                      className="tower-tile"
                      disabled={!current || busy}
                      data-sending={current && sending === c ? '' : undefined}
                      aria-label={t('第 {floor} 層第 {col} 格', { floor: f + 1, col: c + 1 })}
                      onClick={() => void pick(c)}
                    >
                      <span className="tower-face" data-mark={mark}>
                        {mark === 'star' ? <Star /> : mark ? <Bomb hit={mark === 'trap'} /> : null}
                      </span>
                    </button>
                  );
                })}
                <span className="tower-row-mult">{fmtMult(towerMultiplier(f + 1))}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  const actions: GameAction[] = active
    ? [
        // The player's own pick, made for them: not an outcome (the traps are set on the server).
        { label: t('隨機選一格'), tone: 'secondary', onPress: () => void pick(Math.floor(Math.random() * TOWER_COLUMNS)), disabled: busy },
        {
          label: floor < 1 ? t('先爬一層') : t('領取 {mult}', { mult: fmtMult(mult) }),
          detail: floor < 1 ? undefined : t('回購 {amount} USDT', { amount: fmtMoney(payoutOf(bet.amount, mult)) }),
          tone: 'success',
          onPress: () => void cashout(),
          disabled: busy || floor < 1,
        },
      ]
    : [{ label: t('開始'), detail: t('最高 {mult}', { mult: fmtMult(TOP_MULT) }), onPress: () => void begin(), disabled: busy || !bet.valid }];

  return (
    <GameScreen
      gameId="tower"
      stage={stage}
      actions={actions}
      roundActive={active}
      rules={
        <>
          <p>{t('高塔有 {floors} 層，每層 4 格裡有 1 格是陷阱。從第 1 層開始，每層選一格往上爬，選到安全格就上一層，倍率也跟著變高。', { floors: TOWER_FLOORS })}</p>
          <p>{t('爬過第 1 層後隨時可以按「領取」；爬到第 {floors} 層會自動領取 {mult}。踩到陷阱這局就是 0。', { floors: TOWER_FLOORS, mult: fmtMult(TOP_MULT) })}</p>
          <p>{t('每層倍率 = 0.99 × (4/3) 的層數次方，長期回報率約 99%。陷阱位置在你下注前就決定好了。')}</p>
        </>
      }
    />
  );
}
