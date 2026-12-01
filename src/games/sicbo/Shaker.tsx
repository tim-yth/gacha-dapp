// The sic bo shaker: a felt tray under a glass dome with three ivory dice.
// Dice are CSS 3D cubes on a tilted floor plane, moved by a small physics sim
// (physics.ts) and lit per face; the tray and dome are SVG drawn with the same
// projection (scene.ts). Everything per frame goes through refs, never state.
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { haptic } from '../../lib/haptics';
import { clack, thunk, whoosh } from '../roulette/g3/audio';
import { uiRandom } from '../roulette/g3/util';
import { DiceWorld, SIM_DT, TIDY, finalRoll, kick, labelingFor, mat, restingDie, sample } from './physics';
import type { Quat, Track, V3 } from './physics';
import { BOX, COS, DOME_BOX, PATHS, PERSP, SIN, TILT_DEG } from './scene';

export interface ShakerHandle {
  /** Lift and shake; the dice start tumbling. */
  shake(): void;
  /** Set the shaker down and let the dice settle on these faces. */
  land(dice: readonly number[]): Promise<void>;
  /** Stop shaking without a result (the round could not start). */
  abort(): Promise<void>;
}

interface Props {
  /** false → no movement: the dice fade out and back in on the result. */
  full: boolean;
  /** Faces shown before the first roll. */
  initial: readonly number[];
}

const MIN_SHAKE_MS = 650;
const DROP_MS = 170;

function norm3(x: number, y: number, z: number): V3 {
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}
const LIGHT = norm3(-0.42, -0.8, 0.45);
const HALF = norm3(LIGHT[0], LIGHT[1], LIGHT[2] + 1);
const MAT = new Float64Array(9);
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const r2 = (v: number) => Math.round(v * 100) / 100;

interface DieDom {
  el: HTMLDivElement;
  shadow: HTMLDivElement;
  faces: HTMLDivElement[];
  shade: HTMLElement[];
  spec: HTMLElement[];
}

class ShakerEngine {
  full = true;
  private world: DiceWorld;
  private labels: number[][];
  private u = 40;
  private mode: 'idle' | 'shake' | 'drop' | 'land' = 'idle';
  private raf = 0;
  private last = 0;
  private acc = 0;
  private shakeAt = 0;
  private nextKick = 0;
  private dropAt = 0;
  private track: Track | null = null;
  private trackAt = 0;
  private hitIdx = 0;
  private pending: readonly number[] | null = null;
  private done: (() => void) | null = null;
  private lastClack = 0;
  private lastBuzz = 0;
  private ro: ResizeObserver;
  private box: HTMLDivElement;
  private body: HTMLDivElement;
  private ground: SVGSVGElement;
  private dice: DieDom[];

  constructor(box: HTMLDivElement, body: HTMLDivElement, ground: SVGSVGElement, dice: DieDom[], initial: readonly number[]) {
    this.box = box;
    this.body = body;
    this.ground = ground;
    this.dice = dice;
    this.world = new DiceWorld(TIDY.map((t) => restingDie(t.x, t.y, t.yaw)));
    this.labels = initial.map((v) => labelingFor(4, v));
    this.labels.forEach((l, i) => this.applyLabels(i, l));
    this.ro = new ResizeObserver(() => this.measure());
    this.ro.observe(box);
    this.measure();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro.disconnect();
    this.done?.();
    this.done = null;
  }

  private measure() {
    const w = this.box.clientWidth;
    if (!w) return;
    this.u = w / BOX.w;
    this.box.style.setProperty('--u', `${r2(this.u)}px`);
    if (this.mode === 'idle') this.drawWorld();
  }

  private applyLabels(i: number, l: number[]) {
    this.labels[i] = l;
    const faces = this.dice[i]?.faces;
    if (faces) for (let f = 0; f < 6; f++) faces[f].dataset.v = String(l[f]);
  }

  /* ---------- drawing ---------- */

  private drawDie(i: number, p: V3, q: Quat) {
    const d = this.dice[i];
    if (!d) return;
    const u = this.u;
    const m = mat(q, MAT);
    d.el.style.transform = `matrix3d(${r4(m[0])},${r4(m[3])},${r4(m[6])},0,${r4(m[1])},${r4(m[4])},${r4(m[7])},0,${r4(m[2])},${r4(m[5])},${r4(m[8])},0,${r2(p[0] * u)},${r2(p[1] * u)},${r2(p[2] * u)},1)`;
    const h = Math.max(0, p[2] - 0.5);
    d.shadow.style.transform = `translate3d(${r2((p[0] + 0.1 + h * 0.2) * u)}px,${r2((p[1] + 0.14 + h * 0.22) * u)}px,0.5px) scale(${r4(1 + h * 0.32)})`;
    d.shadow.style.opacity = String(r4(Math.max(0.1, 1 - h / 2)));
    for (let f = 0; f < 6; f++) {
      const a = f >> 1;
      const s = f & 1 ? -1 : 1;
      const nx = s * m[a];
      const ny = s * m[3 + a];
      const nz = s * m[6 + a];
      const cy = ny * COS - nz * SIN;
      const cz = ny * SIN + nz * COS;
      if (cz <= 0) continue; // faces away from the camera (hidden)
      const lit = Math.max(0, nx * LIGHT[0] + cy * LIGHT[1] + cz * LIGHT[2]);
      const sp = Math.max(0, nx * HALF[0] + cy * HALF[1] + cz * HALF[2]);
      d.shade[f].style.opacity = String(r4(0.5 * Math.pow(1 - lit, 1.6)));
      d.spec[f].style.opacity = String(r4(Math.pow(sp, 36) * 0.7));
    }
  }

  private drawWorld() {
    this.world.dice.forEach((d, i) => this.drawDie(i, d.p, d.q));
  }

  /** Lift + jitter of the whole shaker; env 0 = resting on the table. */
  private drawBody(t: number, env: number, lift: number) {
    const W = this.box.clientWidth;
    const H = this.box.clientHeight;
    const w1 = 2 * Math.PI * 7.4;
    const x = env * (Math.sin(t * w1) * 0.85 + Math.sin(t * 2 * Math.PI * 12.3 + 1.1) * 0.3) * W * 0.024;
    const y = -lift * H * 0.05 + env * Math.sin(t * 2 * Math.PI * 14.8 + 0.5) * H * 0.012;
    const r = env * Math.sin(t * w1 + 0.9) * 2.4;
    this.body.style.transform = `translate(${r2(x)}px,${r2(y)}px) rotate(${r2(r)}deg) scale(${r4(1 + 0.03 * lift)})`;
    this.ground.style.opacity = String(r4(1 - 0.5 * lift));
    this.ground.style.transform = `scale(${r4(1 - 0.07 * lift)})`;
  }

  private sound(kind: 'floor' | 'wall' | 'die', j: number, now: number, buzz: boolean) {
    if (now - this.lastClack > 42) {
      this.lastClack = now;
      clack(Math.min(0.11, 0.022 + j * (kind === 'die' ? 0.014 : 0.009)));
    }
    if (buzz && kind === 'floor' && j > 3.5 && now - this.lastBuzz > 120) {
      this.lastBuzz = now;
      haptic('light');
    }
  }

  /* ---------- loop ---------- */

  private ensureLoop() {
    if (!this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  private loop = (now: number) => {
    this.raf = 0;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    if (this.mode === 'shake' || this.mode === 'drop') {
      const shaking = this.mode === 'shake';
      const t = (now - this.shakeAt) / 1000;
      // envelope: quick lift in, then (drop) fall back to the table
      let env = Math.min(1, t / 0.14);
      env = 1 - (1 - env) * (1 - env);
      let lift = env;
      if (!shaking) {
        const k = Math.min(1, (now - this.dropAt) / DROP_MS);
        env *= 1 - k;
        lift *= (1 - k) * (1 - k);
      }
      const w = this.world;
      w.onHit = (h) => this.sound(h.kind, h.j, now, false);
      this.acc += dt;
      let n = 0;
      while (this.acc >= SIM_DT && n < 16) {
        const st = w.t;
        w.shake = [env * 95 * Math.sin(st * 2 * Math.PI * 7.4), env * 40 * Math.sin(st * 2 * Math.PI * 5.1 + 0.7), 0];
        if (shaking && st >= this.nextKick) {
          kick(w, 0.9);
          this.nextKick = st + 0.075 + uiRandom() * 0.06;
        }
        w.step();
        this.acc -= SIM_DT;
        n++;
      }
      w.onHit = null;
      this.drawWorld();
      this.drawBody(t, env, lift);
      if (!shaking && now - this.dropAt >= DROP_MS) this.impact(now);
    } else if (this.mode === 'land' && this.track) {
      const tr = this.track;
      const t = (now - this.trackAt) / 1000;
      for (let i = 0; i < this.world.dice.length; i++) {
        const s = sample(tr, i, t);
        this.drawDie(i, s.p, s.q);
      }
      while (this.hitIdx < tr.hits.length && tr.hits[this.hitIdx].t <= t) {
        const h = tr.hits[this.hitIdx++];
        this.sound(h.kind, h.j, now, true);
      }
      // small settle bounce of the tray after the impact
      const k = Math.min(1, t / 0.32);
      const bounce = Math.sin(k * Math.PI) * (1 - k) * 0.012;
      this.body.style.transform = `translateY(${r2(bounce * this.box.clientHeight)}px)`;
      if (t >= tr.duration) {
        for (let i = 0; i < this.world.dice.length; i++) {
          const s = sample(tr, i, tr.duration);
          const d = this.world.dice[i];
          d.p = s.p;
          d.q = s.q;
          d.v = [0, 0, 0];
          d.w = [0, 0, 0];
          d.rest = true;
        }
        this.body.style.transform = '';
        this.track = null;
        this.mode = 'idle';
        const fin = this.done;
        this.done = null;
        fin?.();
      }
    }
    if (this.mode !== 'idle') this.raf = requestAnimationFrame(this.loop);
  };

  private impact(now: number) {
    thunk(0.13);
    const tr = finalRoll(this.world);
    const want = this.pending;
    if (want) for (let i = 0; i < tr.up.length; i++) this.applyLabels(i, labelingFor(tr.up[i], want[i]));
    this.track = tr;
    this.trackAt = now;
    this.hitIdx = 0;
    this.mode = 'land';
    this.ground.style.opacity = '';
    this.ground.style.transform = '';
  }

  /* ---------- public ---------- */

  shake() {
    this.done?.();
    this.done = null;
    if (!this.full) {
      this.box.classList.add('is-rolling');
      return;
    }
    whoosh(0.05);
    this.mode = 'shake';
    this.shakeAt = performance.now();
    this.acc = 0;
    this.nextKick = this.world.t;
    for (const d of this.world.dice) d.rest = false;
    this.ensureLoop();
  }

  land(dice: readonly number[] | null): Promise<void> {
    return new Promise((resolve) => {
      if (!this.full || this.mode !== 'shake') {
        // no motion: show the result in tidy spots and fade the dice back in
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.mode = 'idle';
        this.body.style.transform = '';
        this.ground.style.opacity = '';
        this.ground.style.transform = '';
        const faces = dice ?? this.labels.map((l) => l[4]);
        this.world = new DiceWorld(TIDY.map((t) => restingDie(t.x, t.y, t.yaw)));
        faces.forEach((v, i) => this.applyLabels(i, labelingFor(4, v)));
        this.drawWorld();
        this.box.classList.remove('is-rolling');
        window.setTimeout(resolve, 220);
        return;
      }
      this.pending = dice;
      this.done = resolve;
      const wait = Math.max(0, MIN_SHAKE_MS - (performance.now() - this.shakeAt));
      window.setTimeout(() => {
        if (this.mode !== 'shake') return;
        this.mode = 'drop';
        this.dropAt = performance.now();
        this.ensureLoop();
      }, wait);
    });
  }
}

/* ---------------- markup ---------------- */

const PIPS = ['tl', 'tr', 'ml', 'c', 'mr', 'bl', 'br'];

function DieMarkup({ refDie, refShadow }: { refDie: (el: HTMLDivElement | null) => void; refShadow: (el: HTMLDivElement | null) => void }) {
  return (
    <>
      <div className="sicbo-dshadow" ref={refShadow} />
      <div className="sicbo-die" ref={refDie}>
        {[0, 1, 2, 3, 4, 5].map((f) => (
          <div key={f} className="sicbo-face" data-f={f}>
            {PIPS.map((p) => (
              <i key={p} className={`sicbo-pip sicbo-pip-${p}`} />
            ))}
            <i className="sicbo-shade" />
            <i className="sicbo-spec" />
          </div>
        ))}
      </div>
    </>
  );
}

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
const ORIGIN = { x: pct(BOX.cx, BOX.w), y: pct(BOX.cy, BOX.h) };
const D = DOME_BOX;

export const Shaker = forwardRef<ShakerHandle, Props>(function Shaker({ full, initial }, ref) {
  const boxRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const groundRef = useRef<SVGSVGElement>(null);
  const dieRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shadowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const engine = useRef<ShakerEngine | null>(null);
  const initialRef = useRef(initial);

  useLayoutEffect(() => {
    const dice: DieDom[] = dieRefs.current.map((el, i) => {
      const faces = [...el!.querySelectorAll<HTMLDivElement>('.sicbo-face')];
      return {
        el: el!,
        shadow: shadowRefs.current[i]!,
        faces,
        shade: faces.map((f) => f.querySelector<HTMLElement>('.sicbo-shade')!),
        spec: faces.map((f) => f.querySelector<HTMLElement>('.sicbo-spec')!),
      };
    });
    const e = new ShakerEngine(boxRef.current!, bodyRef.current!, groundRef.current!, dice, initialRef.current);
    engine.current = e;
    return () => {
      e.destroy();
      engine.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (engine.current) engine.current.full = full;
  }, [full]);

  useImperativeHandle(
    ref,
    () => ({
      shake: () => engine.current?.shake(),
      land: (dice) => engine.current?.land(dice) ?? Promise.resolve(),
      abort: () => engine.current?.land(null) ?? Promise.resolve(),
    }),
    [],
  );

  const style = {
    '--sicbo-aspect': `${BOX.w} / ${BOX.h}`,
    '--sicbo-ratio': (BOX.w / BOX.h).toFixed(4),
    '--sicbo-ox': ORIGIN.x,
    '--sicbo-oy': ORIGIN.y,
    '--sicbo-persp': PERSP,
    '--sicbo-tilt': `${TILT_DEG}deg`,
  } as CSSProperties;

  return (
    <div className="sicbo-shaker" ref={boxRef} style={style} aria-hidden="true">
      <svg className="sicbo-layer sicbo-ground" ref={groundRef} viewBox={BOX.viewBox}>
        <defs>
          <radialGradient id="sicbo-g-ground">
            <stop offset="0" className="sicbo-s-ground-a" />
            <stop offset="0.62" className="sicbo-s-ground-b" />
            <stop offset="1" className="sicbo-s-ground-c" />
          </radialGradient>
        </defs>
        <path d={PATHS.tableShadow} fill="url(#sicbo-g-ground)" />
      </svg>
      <div className="sicbo-body" ref={bodyRef}>
        <svg className="sicbo-layer" viewBox={BOX.viewBox}>
          <defs>
            <radialGradient id="sicbo-g-felt" cx="0.46" cy="0.4" r="0.66">
              <stop offset="0" className="sicbo-s-felt-a" />
              <stop offset="0.62" className="sicbo-s-felt-b" />
              <stop offset="1" className="sicbo-s-felt-c" />
            </radialGradient>
            <linearGradient id="sicbo-g-wall" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="sicbo-s-wall-a" />
              <stop offset="1" className="sicbo-s-wall-b" />
            </linearGradient>
            <linearGradient id="sicbo-g-brass" gradientUnits="userSpaceOnUse" x1={-BOX.cx} y1={-BOX.cy} x2={BOX.w - BOX.cx} y2={-BOX.cy + BOX.h * 0.35}>
              <stop offset="0" className="sicbo-s-brass-a" />
              <stop offset="0.28" className="sicbo-s-brass-b" />
              <stop offset="0.55" className="sicbo-s-brass-c" />
              <stop offset="0.8" className="sicbo-s-brass-b" />
              <stop offset="1" className="sicbo-s-brass-d" />
            </linearGradient>
            <filter id="sicbo-f-noise" x="0" y="0" width="1" height="1">
              <feTurbulence type="fractalNoise" baseFrequency="9" numOctaves="2" seed="7" result="n" />
              <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.55 0" result="a" />
              <feComposite in="a" in2="SourceGraphic" operator="in" />
            </filter>
          </defs>
          <path d={PATHS.felt} fill="url(#sicbo-g-felt)" />
          <path d={PATHS.felt} filter="url(#sicbo-f-noise)" className="sicbo-felt-grain" />
          <path d={PATHS.innerWallFar} fill="url(#sicbo-g-wall)" />
          <path d={PATHS.rimFar} fill="url(#sicbo-g-brass)" />
          <path d={PATHS.rimInnerFar} className="sicbo-rim-edge" />
          <path d={PATHS.domeRingFar} className="sicbo-dome-ring-far" />
        </svg>
        <div className="sicbo-cam">
          <div className="sicbo-floor">
            {[0, 1, 2].map((i) => (
              <DieMarkup key={i} refDie={(el) => void (dieRefs.current[i] = el)} refShadow={(el) => void (shadowRefs.current[i] = el)} />
            ))}
          </div>
        </div>
        <svg className="sicbo-layer" viewBox={BOX.viewBox}>
          <defs>
            <linearGradient id="sicbo-g-lacquer" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="sicbo-s-lac-a" />
              <stop offset="0.45" className="sicbo-s-lac-b" />
              <stop offset="1" className="sicbo-s-lac-c" />
            </linearGradient>
            <radialGradient id="sicbo-g-glass" cx="0.5" cy="0.62" r="0.62">
              <stop offset="0" className="sicbo-s-glass-a" />
              <stop offset="0.72" className="sicbo-s-glass-b" />
              <stop offset="1" className="sicbo-s-glass-c" />
            </radialGradient>
            <linearGradient id="sicbo-g-rimlight" x1="0.1" y1="0" x2="0.9" y2="1">
              <stop offset="0" className="sicbo-s-rl-a" />
              <stop offset="0.5" className="sicbo-s-rl-b" />
              <stop offset="1" className="sicbo-s-rl-c" />
            </linearGradient>
            <radialGradient id="sicbo-g-hl">
              <stop offset="0" className="sicbo-s-hl-a" />
              <stop offset="1" className="sicbo-s-hl-b" />
            </radialGradient>
            <clipPath id="sicbo-c-dome">
              <path d={PATHS.dome} />
            </clipPath>
          </defs>
          <path d={PATHS.outerWallNear} fill="url(#sicbo-g-lacquer)" />
          <path d={PATHS.rimNear} fill="url(#sicbo-g-brass)" />
          <path d={PATHS.rimLipNear} className="sicbo-rim-lip" />
          <path d={PATHS.dome} fill="url(#sicbo-g-glass)" />
          <g clipPath="url(#sicbo-c-dome)">
            <ellipse
              cx={D.x + D.w * 0.3}
              cy={D.y + D.h * 0.19}
              rx={D.w * 0.25}
              ry={D.h * 0.075}
              transform={`rotate(-27 ${D.x + D.w * 0.3} ${D.y + D.h * 0.19})`}
              fill="url(#sicbo-g-hl)"
            />
            <ellipse
              cx={D.x + D.w * 0.235}
              cy={D.y + D.h * 0.165}
              rx={D.w * 0.05}
              ry={D.h * 0.02}
              transform={`rotate(-30 ${D.x + D.w * 0.235} ${D.y + D.h * 0.165})`}
              className="sicbo-glint"
            />
            <path
              d={`M${D.x + D.w * 0.885} ${D.y + D.h * 0.2}Q${D.x + D.w * 0.975} ${D.y + D.h * 0.4} ${D.x + D.w * 0.93} ${D.y + D.h * 0.6}`}
              className="sicbo-streak"
            />
          </g>
          <path d={PATHS.dome} fill="none" stroke="url(#sicbo-g-rimlight)" className="sicbo-dome-edge" />
          <path d={PATHS.domeRingNear} className="sicbo-dome-ring" />
        </svg>
      </div>
    </div>
  );
});
