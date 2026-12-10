// The road for 小雞過馬路: sidewalks, 8 lanes with a crosswalk, lane multipliers, ambient traffic,
// the chicken, and the imperative animations (hop, hit, celebrate) the screen drives.
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { fmtMult, haptic, sfx } from '../../game-kit';
import { CHICKEN_LANES, chickenMultipliers } from '../../../shared/games/chicken';
import type { ChickenDifficulty, ChickenView } from '../../../shared/games/chicken';
import { BOARD_UNITS, CAR_LEN, laneDir, laneTop, rowY } from './layout';
import { CarSprite, ChickenDefs, ChickenSprite, FeatherSprite, SparkleSprite } from './sprites';
import { Traffic } from './traffic';
import { honkSound, hopSound, popSound } from './sounds';

export interface BoardFx {
  /** Put the chicken on a row without animation (resume). */
  place(row: number): void;
  /** Bring the chicken back to the start sidewalk for a new round. */
  respawn(): void;
  /** Anticipation squash while the next lane is being decided. */
  crouch(): void;
  uncrouch(): void;
  /** Hop from one row to another (resolves after landing). */
  hop(from: number, to: number): Promise<void>;
  /** Hop into a lane and get hit by a car there. */
  hit(from: number, row: number): Promise<void>;
  /** Happy hops in place. */
  celebrate(): Promise<void>;
}

export interface BoardProps {
  difficulty: ChickenDifficulty;
  /** Lanes crossed = the row the chicken stands on. */
  lane: number;
  /** The next lane is highlighted (idle or playing). */
  showNext: boolean;
  /** Finished round (shows where the cars were). */
  result: ChickenView | null;
  /** Ambient traffic may run. */
  traffic: boolean;
  full: boolean;
  fxRef: RefObject<BoardFx | null>;
}

const LANES = [8, 7, 6, 5, 4, 3, 2, 1];
const SLOTS = 14;
const FEATHERS = 10;
const SPARKS = 8;
const GHOST_PAINTS = ['var(--sys-orange)', 'var(--sys-blue)', 'var(--sys-purple)', 'var(--sys-teal)', 'var(--sys-indigo)', 'var(--sys-yellow)', 'var(--sys-cyan)', 'var(--sys-pink)'];

type TagState = 'crossed' | 'next' | 'ahead' | 'hit' | 'car' | 'clear';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const tf = (y: number) => `translate3d(-50%, calc(${y.toFixed(2)}px - 50%), 0)`;

function play(el: Element | null | undefined, frames: Keyframe[], opts: KeyframeAnimationOptions): Promise<void> {
  if (!el) return Promise.resolve();
  return el.animate(frames, opts).finished.then(
    () => undefined,
    () => undefined,
  );
}

function CheckGlyph() {
  return (
    <svg className="chicken-tag-glyph" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.4 6.4 L5 8.9 L9.8 3.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CrossGlyph() {
  return (
    <svg className="chicken-tag-glyph" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3.2 3.2 L8.8 8.8 M8.8 3.2 L3.2 8.8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function Board({ difficulty, lane, showNext, result, traffic, full, fxRef }: BoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const actorRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const hitCarRef = useRef<HTMLDivElement>(null);
  const carEls = useRef<(HTMLDivElement | null)[]>([]);
  const featherEls = useRef<(HTMLSpanElement | null)[]>([]);
  const sparkEls = useRef<(HTMLSpanElement | null)[]>([]);
  const trafficRef = useRef<Traffic | null>(null);
  const crouchAnim = useRef<Animation | null>(null);
  const rowRef = useRef(0);
  const knocked = useRef(false);
  const fullRef = useRef(full);
  fullRef.current = full;

  const table = chickenMultipliers(difficulty);

  // Lanes with ambient traffic: only beyond the next lane, never once the round is decided.
  const lanes: number[] = [];
  if (traffic) for (let k = lane + 2; k <= CHICKEN_LANES; k++) lanes.push(k);
  const lanesKey = lanes.join(',');
  const lanesRef = useRef(lanes);
  lanesRef.current = lanes;

  useEffect(() => {
    if (!full || !boardRef.current) return;
    const t = new Traffic(boardRef.current, carEls.current.filter((e): e is HTMLDivElement => !!e));
    t.setActive(lanesRef.current);
    t.start();
    trafficRef.current = t;
    return () => {
      t.stop();
      trafficRef.current = null;
    };
  }, [full]);

  useEffect(() => {
    trafficRef.current?.setActive(lanesRef.current);
  }, [lanesKey]);

  useLayoutEffect(() => {
    setRow(rowRef.current);
  }, []);

  function setRow(row: number) {
    rowRef.current = row;
    actorRef.current?.style.setProperty('--cy', String(rowY(row)));
  }

  function unit() {
    const b = boardRef.current;
    return { u: (b?.clientHeight ?? 400) / BOARD_UNITS, W: b?.clientWidth ?? 360 };
  }

  function cancelAll() {
    const els = [actorRef.current, bodyRef.current, shadowRef.current, hitCarRef.current, ...featherEls.current, ...sparkEls.current];
    for (const el of els) el?.getAnimations().forEach((a) => a.cancel());
    crouchAnim.current = null;
    const car = hitCarRef.current;
    if (car) {
      car.style.transform = '';
      car.style.opacity = '';
    }
  }

  async function moveTo(from: number, to: number) {
    const actor = actorRef.current;
    const body = bodyRef.current;
    const shadow = shadowRef.current;
    if (!actor || !body || !shadow) return;
    if (to >= 1 && to <= CHICKEN_LANES) trafficRef.current?.clearLane(to);
    const crouched = !!crouchAnim.current;
    crouchAnim.current?.cancel();
    crouchAnim.current = null;
    if (!fullRef.current) {
      setRow(to);
      await play(body, [{ opacity: 0.15 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
      return;
    }
    hopSound();
    const { u } = unit();
    const y0 = rowY(from) * u;
    const y1 = rowY(to) * u;
    const D = 340;
    const lift = u * 0.42;
    const move = actor.animate([{ transform: tf(y0) }, { transform: tf(y1) }], {
      duration: D,
      easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)',
      fill: 'forwards',
    });
    body.animate(
      [
        { transform: crouched ? 'translateY(0px) scale(1.1, 0.86)' : 'translateY(0px) scale(1, 1)' },
        { transform: `translateY(${(-lift * 0.7).toFixed(1)}px) scale(0.93, 1.1)`, offset: 0.28 },
        { transform: `translateY(${(-lift).toFixed(1)}px) scale(1.1, 1.1)`, offset: 0.52 },
        { transform: 'translateY(0px) scale(1.02, 1.02)', offset: 0.86 },
        { transform: 'translateY(0px) scale(1.12, 0.86)' },
      ],
      { duration: D, easing: 'linear' },
    );
    shadow.animate(
      [
        { transform: 'scale(1)', opacity: 1 },
        { transform: 'scale(0.68)', opacity: 0.45, offset: 0.52 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: D, easing: 'ease-in-out' },
    );
    await move.finished.catch(() => undefined);
    setRow(to);
    move.cancel();
  }

  function landSquash() {
    return play(
      bodyRef.current,
      [
        { transform: 'scale(1.12, 0.86)' },
        { transform: 'scale(0.96, 1.05)', offset: 0.42 },
        { transform: 'scale(1.015, 0.99)', offset: 0.72 },
        { transform: 'scale(1, 1)' },
      ],
      { duration: 300, easing: 'ease-out' },
    );
  }

  function burst(els: (HTMLSpanElement | null)[], kind: 'feather' | 'spark', dir: number) {
    const { u } = unit();
    els.forEach((el, i) => {
      if (!el) return;
      const n = els.length;
      const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
      const r = (kind === 'feather' ? rand(0.55, 1.15) : rand(0.75, 1.25)) * u;
      const dx = Math.cos(a) * r + (kind === 'feather' ? dir * 0.35 * u : 0);
      const dy = Math.sin(a) * r * 0.85 - (kind === 'spark' ? 0.25 * u : 0);
      const rest = kind === 'feather' && i % 3 === 0;
      const fall = kind === 'feather' ? rand(0.2, 0.5) * u : 0;
      const rot = rand(-260, 260);
      const s0 = kind === 'spark' ? 0.2 : 0.4;
      el.animate(
        [
          { transform: `translate(-50%, -50%) translate(0px, 0px) rotate(0deg) scale(${s0})`, opacity: 0 },
          {
            transform: `translate(-50%, -50%) translate(${(dx * 0.72).toFixed(1)}px, ${(dy * 0.72 - 0.18 * u).toFixed(1)}px) rotate(${(rot * 0.5).toFixed(0)}deg) scale(1)`,
            opacity: 1,
            offset: kind === 'spark' ? 0.35 : 0.22,
          },
          {
            transform: `translate(-50%, -50%) translate(${dx.toFixed(1)}px, ${(dy + fall).toFixed(1)}px) rotate(${rot.toFixed(0)}deg) scale(${kind === 'spark' ? 0.3 : 0.85})`,
            opacity: rest ? 0.95 : 0,
          },
        ],
        {
          duration: kind === 'spark' ? rand(620, 820) : rand(850, 1300),
          delay: kind === 'spark' ? i * 18 : 0,
          easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)',
          fill: rest ? 'forwards' : 'none',
        },
      );
    });
  }

  useLayoutEffect(() => {
    fxRef.current = {
      place(row) {
        cancelAll();
        knocked.current = false;
        setRow(row);
      },
      respawn() {
        const home = rowRef.current === 0 && !knocked.current;
        cancelAll();
        knocked.current = false;
        setRow(0);
        if (home) return;
        const body = bodyRef.current;
        if (fullRef.current) {
          popSound();
          void play(
            body,
            [
              { transform: 'scale(0.3)', opacity: 0 },
              { transform: 'scale(1.1)', opacity: 1, offset: 0.55 },
              { transform: 'scale(0.97)', offset: 0.8 },
              { transform: 'scale(1)' },
            ],
            { duration: 460, easing: 'ease-out' },
          );
          void play(shadowRef.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
        } else {
          void play(body, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
        }
      },
      crouch() {
        if (!fullRef.current || !bodyRef.current) return;
        crouchAnim.current?.cancel();
        crouchAnim.current = bodyRef.current.animate([{ transform: 'scale(1, 1)' }, { transform: 'scale(1.1, 0.86)' }], {
          duration: 120,
          easing: 'cubic-bezier(0.3, 0, 0.2, 1)',
          fill: 'forwards',
        });
      },
      uncrouch() {
        const a = crouchAnim.current;
        crouchAnim.current = null;
        if (!a) return;
        a.cancel();
        void play(bodyRef.current, [{ transform: 'scale(1.1, 0.86)' }, { transform: 'scale(0.97, 1.04)', offset: 0.5 }, { transform: 'scale(1, 1)' }], {
          duration: 260,
          easing: 'ease-out',
        });
      },
      async hop(from, to) {
        await moveTo(from, to);
        if (fullRef.current) await landSquash();
      },
      async hit(from, row) {
        const body = bodyRef.current;
        const shadow = shadowRef.current;
        const car = hitCarRef.current;
        const board = boardRef.current;
        if (!body || !shadow || !car || !board) return;
        const dir = laneDir(row);
        const { u, W } = unit();
        const cw = CAR_LEN * u;
        const cx = W / 2;
        const xStart = dir > 0 ? -cw - 8 : W + 8;
        const xImpact = dir > 0 ? cx - 0.32 * u - cw : cx + 0.32 * u;
        const xStop = xImpact + dir * 1.1 * cw;
        car.style.top = `calc(${rowY(row)} * var(--u))`;
        car.dataset.dir = dir > 0 ? 'r' : 'l';
        if (!fullRef.current) {
          await moveTo(from, row);
          knocked.current = true;
          car.style.transform = `translate3d(${xStop.toFixed(1)}px, -50%, 0)`;
          sfx('crash');
          haptic('heavy');
          void play(car, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'forwards' });
          void play(body, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
          void play(shadow, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
          featherEls.current.forEach((el, i) => {
            if (!el || i % 3 !== 0) return;
            const a = (i / FEATHERS) * Math.PI * 2;
            el.animate(
              [
                { transform: `translate(-50%, -50%) translate(${(Math.cos(a) * 0.7 * u).toFixed(1)}px, ${(Math.sin(a) * 0.5 * u).toFixed(1)}px) rotate(${i * 40}deg)`, opacity: 0 },
                { transform: `translate(-50%, -50%) translate(${(Math.cos(a) * 0.7 * u).toFixed(1)}px, ${(Math.sin(a) * 0.5 * u).toFixed(1)}px) rotate(${i * 40}deg)`, opacity: 0.95 },
              ],
              { duration: 220, fill: 'forwards' },
            );
          });
          await sleep(240);
          return;
        }
        const hopping = moveTo(from, row).then(() => (knocked.current ? undefined : landSquash()));
        await sleep(130);
        honkSound();
        const approach = 270;
        const brake = 480;
        car.animate(
          [
            { transform: `translate3d(${xStart.toFixed(1)}px, -50%, 0)`, opacity: 1, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
            {
              transform: `translate3d(${xImpact.toFixed(1)}px, -50%, 0)`,
              opacity: 1,
              offset: approach / (approach + brake),
              easing: 'cubic-bezier(0.12, 0.6, 0.25, 1)',
            },
            { transform: `translate3d(${xStop.toFixed(1)}px, -50%, 0)`, opacity: 1 },
          ],
          { duration: approach + brake, fill: 'forwards' },
        );
        await sleep(approach);
        // impact
        knocked.current = true;
        body.getAnimations().forEach((a) => a.cancel());
        sfx('crash');
        haptic('heavy');
        body.animate(
          [
            { transform: 'translate(0px, 0px) rotate(0deg) scale(1.14, 0.82)', opacity: 1 },
            { transform: `translate(${(dir * 0.85 * u).toFixed(1)}px, ${(-0.9 * u).toFixed(1)}px) rotate(${dir * 220}deg) scale(1.05)`, opacity: 1, offset: 0.36 },
            { transform: `translate(${(dir * 2.1 * u).toFixed(1)}px, ${(-0.3 * u).toFixed(1)}px) rotate(${dir * 560}deg) scale(0.55)`, opacity: 0 },
          ],
          { duration: 760, easing: 'cubic-bezier(0.2, 0.65, 0.35, 1)', fill: 'forwards' },
        );
        shadow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
        burst(featherEls.current, 'feather', dir);
        board.animate(
          [
            { transform: 'translate(0px, 0px)' },
            { transform: `translate(${-dir * 5}px, 1px)` },
            { transform: `translate(${dir * 4}px, -1px)` },
            { transform: `translate(${-dir * 2}px, 0px)` },
            { transform: 'translate(0px, 0px)' },
          ],
          { duration: 360, easing: 'ease-out' },
        );
        await hopping;
        await sleep(brake + 60);
      },
      async celebrate() {
        if (!fullRef.current) return;
        const { u } = unit();
        hopSound();
        window.setTimeout(hopSound, 330);
        burst(sparkEls.current, 'spark', 0);
        void play(
          shadowRef.current,
          [
            { transform: 'scale(1)', opacity: 1 },
            { transform: 'scale(0.66)', opacity: 0.45, offset: 0.3 },
            { transform: 'scale(1)', opacity: 1, offset: 0.48 },
            { transform: 'scale(0.78)', opacity: 0.6, offset: 0.66 },
            { transform: 'scale(1)', opacity: 1, offset: 0.84 },
            { transform: 'scale(1)', opacity: 1 },
          ],
          { duration: 760, easing: 'ease-in-out' },
        );
        await play(
          bodyRef.current,
          [
            { transform: 'translateY(0px) scale(1, 1)' },
            { transform: 'translateY(0px) scale(1.12, 0.86)', offset: 0.1 },
            { transform: `translateY(${(-0.62 * u).toFixed(1)}px) scale(0.93, 1.1)`, offset: 0.3 },
            { transform: 'translateY(0px) scale(1.1, 0.88)', offset: 0.48 },
            { transform: `translateY(${(-0.38 * u).toFixed(1)}px) scale(0.97, 1.05)`, offset: 0.66 },
            { transform: 'translateY(0px) scale(1.06, 0.94)', offset: 0.84 },
            { transform: 'translateY(0px) scale(1, 1)' },
          ],
          { duration: 760, easing: 'ease-in-out' },
        );
      },
    };
  });

  const hitRow = result && result.hitLane != null ? result.hitLane + 1 : null;
  const tagState = (k: number): TagState => {
    if (result) {
      if (k === hitRow) return 'hit';
      if (k <= lane) return 'crossed';
      return result.hits?.[k - 1] ? 'car' : 'clear';
    }
    if (k <= lane) return 'crossed';
    if (showNext && k === lane + 1) return 'next';
    return 'ahead';
  };

  let ghostOrder = 0;

  return (
    <div className="chicken-board" ref={boardRef} data-done={result ? '' : undefined}>
      <ChickenDefs />
      <div className="chicken-walk" data-end="finish">
        <div className="chicken-finish" />
      </div>
      <div className="chicken-walk" data-end="start" />
      <div className="chicken-edge" style={{ '--top': laneTop(8) } as CSSProperties} />
      <div className="chicken-edge" data-bottom="" style={{ '--top': laneTop(0) } as CSSProperties} />
      {[1, 2, 3, 5, 6, 7].map((k) => (
        <div key={k} className="chicken-dash" style={{ '--top': laneTop(k) } as CSSProperties} />
      ))}
      <div className="chicken-center" style={{ '--top': laneTop(4) } as CSSProperties} />
      {LANES.map((k) => (
        <div key={k} className="chicken-xwalk" data-state={tagState(k)} style={{ '--top': laneTop(k) } as CSSProperties} />
      ))}

      {result?.hits?.map((h, i) => {
        if (!h || i + 1 === hitRow) return null;
        const order = ghostOrder++;
        return (
          <div
            key={i}
            className="chicken-ghost"
            data-dir={laneDir(i + 1) > 0 ? 'r' : 'l'}
            style={{ '--y': rowY(i + 1), '--d': `${120 + order * 70}ms`, '--car': GHOST_PAINTS[i % GHOST_PAINTS.length] } as CSSProperties}
          >
            <CarSprite />
          </div>
        );
      })}

      {Array.from({ length: SLOTS }, (_, i) => (
        <div
          key={i}
          className="chicken-car"
          ref={(el) => {
            carEls.current[i] = el;
          }}
        >
          <CarSprite />
        </div>
      ))}
      <div className="chicken-car chicken-hitcar" ref={hitCarRef}>
        <CarSprite />
      </div>

      <div className="chicken-actor" ref={actorRef}>
        <div className="chicken-shadow" ref={shadowRef} />
        <div className="chicken-body" ref={bodyRef}>
          <div className="chicken-idle">
            <ChickenSprite />
          </div>
        </div>
        <div className="chicken-fx">
          {Array.from({ length: FEATHERS }, (_, i) => (
            <span
              key={'f' + i}
              className="chicken-feather"
              ref={(el) => {
                featherEls.current[i] = el;
              }}
            >
              <FeatherSprite />
            </span>
          ))}
          {Array.from({ length: SPARKS }, (_, i) => (
            <span
              key={'s' + i}
              className="chicken-spark"
              ref={(el) => {
                sparkEls.current[i] = el;
              }}
            >
              <SparkleSprite />
            </span>
          ))}
        </div>
      </div>

      {LANES.map((k) => {
        const st = tagState(k);
        return (
          <div key={k} className="chicken-tag" data-state={st} style={{ '--y': rowY(k) } as CSSProperties}>
            {st === 'crossed' ? <CheckGlyph /> : st === 'hit' ? <CrossGlyph /> : null}
            <span>{fmtMult(table[k])}</span>
          </div>
        );
      })}
    </div>
  );
}
