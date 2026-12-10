// 氣球開箱 scene animation. One requestAnimationFrame loop drives the plunger, the air bulge in
// the hose, the balloon (a spring with squash and stretch), the gauge needle and the big number
// through refs — no React state per frame. The multiplier follows one fixed accelerating curve
// for every round (it never hints where this balloon will stop) and surges with each pump stroke.
import { fmtMult } from '../../lib/format';
import { popSound, puffSound } from './sounds';

/* ---- Scene geometry (SVG user units) ---- */
export const VB_W = 380;
export const VB_H = 320;
/** Nozzle / balloon knot. */
export const NOZ_X = 200;
export const KNOT_Y = 256;
/** Fixed neck between the knot and the bottom of the balloon body (the scale origin). */
export const NECK = 12;
export const BASE_Y = KNOT_Y - NECK;
/** Body size at scale 1 (a 10.00x balloon). */
export const BODY_H = 224;
export const BODY_W = 92;
/** Body scale at 1.00x. */
export const S_MIN = 0.42;

const LN10 = Math.log(10);

/** 0 at 1.00x … 1 at 10.00x (log scale). */
export function progressFor(m: number): number {
  return Math.min(1, Math.max(0, Math.log(Math.max(1, m)) / LN10));
}

/** Balloon body scale for a multiplier. */
export function scaleFor(m: number): number {
  return S_MIN + (1 - S_MIN) * Math.pow(progressFor(m), 0.85);
}

/* ---- Timing ---- */
// ln(m) = A · τ^P: ≈ 0.5 s of pumping to 1.10x, 1.2 s to 2.00x, 2.0 s to 10.00x (plus one priming stroke).
const CURVE_A = 0.5;
const CURVE_P = 2.4;
const multAt = (tau: number) => Math.exp(CURVE_A * Math.pow(Math.max(0, tau), CURVE_P));
/** Share of a stroke spent pushing the handle down. */
const PUSH = 0.44;
/** Handle travel. */
const TRAVEL = 26;
/** Stroke period shortens as the balloon fills. */
const periodAt = (tau: number) => 0.42 - 0.22 * smooth(Math.min(1, tau / 2.1));

function smooth(x: number) {
  return x * x * (3 - 2 * x);
}
const easeInOut = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* ---- Refs ---- */
type Ref<T> = { current: T | null };

export interface RigRefs {
  world: Ref<HTMLDivElement>;
  num: Ref<HTMLSpanElement>;
  /** Balloon (neck, knot, body); hidden when it pops. */
  float: Ref<SVGGElement>;
  /** Balloon body scale group (origin = bottom of the body). */
  body: Ref<SVGGElement>;
  handle: Ref<SVGGElement>;
  needle: Ref<SVGGElement>;
  hose: Ref<SVGPathElement>;
  bulge: Ref<SVGGElement>;
  shadow: Ref<SVGGElement>;
  burstAt: Ref<SVGGElement>;
  burst: Ref<SVGGElement>;
  shreds: Ref<SVGGElement>[];
}

export const SHRED_COUNT = 10;

export function makeRigRefs(): RigRefs {
  const r = <T,>(): Ref<T> => ({ current: null });
  return {
    world: r(),
    num: r(),
    float: r(),
    body: r(),
    handle: r(),
    needle: r(),
    hose: r(),
    bulge: r(),
    shadow: r(),
    burstAt: r(),
    burst: r(),
    shreds: Array.from({ length: SHRED_COUNT }, () => r<SVGGElement>()),
  };
}

export interface PumpRun {
  /** Hand over the end of the round; resolves at the climax (target reached or balloon popped). */
  land(end: number, win: boolean): Promise<void>;
  /** The round could not start: back to a fresh balloon. */
  abort(): void;
}

export class PumpRig {
  private refs: RigRefs;
  private raf = 0;
  /** Body scale spring. */
  private x = S_MIN;
  private v = 0;
  /** Handle position 0 (up) … 1 (down). */
  private h = 0;
  private popped = false;
  private anims: Animation[] = [];
  private hoseLen = 0;

  constructor(refs: RigRefs) {
    this.refs = refs;
  }

  destroy() {
    this.stop();
    this.clearFx();
  }

  /** A fresh balloon at 1.00x. `animated`: it springs up from the nozzle. */
  rest(animated: boolean) {
    this.stop();
    this.clearFx();
    this.showBalloon();
    if (!animated) {
      this.x = S_MIN;
      this.v = 0;
      this.h = 0;
      this.draw(1);
      return;
    }
    this.x = 0.06;
    this.v = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = clamp((now - last) / 1000, 0, 0.034);
      last = now;
      this.h += (0 - this.h) * (1 - Math.exp(-dt * 14));
      this.spring(S_MIN, dt);
      this.draw(1);
      if (Math.abs(this.v) < 0.003 && Math.abs(this.x - S_MIN) < 0.0015 && this.h < 0.004) {
        this.raf = 0;
        return;
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** Start pumping now (inside the tap); call land() once the result is known. */
  pump(fresh: boolean): PumpRun {
    this.stop();
    this.clearFx();
    this.showBalloon();
    if (fresh) {
      this.x = 0.06;
      this.v = 0;
    }
    let phase = 0;
    let tau = 0;
    let stroking = true;
    let puffed = -1;
    let end: number | null = null;
    let win = false;
    let climax = false;
    let climaxAt = 0;
    let aborted = false;
    let onClimax: (() => void) | null = null;
    let m = 1;
    let last = performance.now();
    const len = this.hoseLength();
    puffSound(0);

    const frame = (now: number) => {
      const dt = clamp((now - last) / 1000, 0, 0.034);
      last = now;
      let f = 0;
      if (stroking) {
        const prev = Math.floor(phase);
        phase += dt / periodAt(tau);
        const k = Math.floor(phase);
        if (k !== prev) puffSound(progressFor(m));
        f = phase - k;
        this.h = f < PUSH ? easeInOut(f / PUSH) : 1 - easeOut((f - PUSH) / (1 - PUSH));
        // The air reaches the balloon about a third into the stroke: a puff of growth.
        if (f >= 0.34 && puffed < k) {
          puffed = k;
          this.v += 0.2 + 0.12 * this.x;
        }
        this.bulge(len, f < 0.36 ? f / 0.36 : -1);
      } else {
        this.h += (0 - this.h) * (1 - Math.exp(-dt * 14));
        this.bulge(len, -1);
      }
      // The count starts with the second stroke, once the result is in.
      if (end !== null && !climax && phase >= 1) {
        const surge = f > 0.1 && f < 0.6 ? Math.sin((Math.PI * (f - 0.1)) / 0.5) : 0;
        tau += dt * (0.5 + 1.6 * surge);
        m = Math.min(end, multAt(tau));
        if (m >= end) {
          climax = true;
          climaxAt = now;
          stroking = false;
          if (!win) this.pop();
          onClimax?.();
        }
      }
      if (!this.popped) this.spring(scaleFor(m), dt);
      this.draw(m);
      if (climax) {
        const settled = this.h < 0.004 && Math.abs(this.v) < 0.003 && Math.abs(this.x - scaleFor(m)) < 0.0015;
        if (settled || now - climaxAt > 1800) {
          this.raf = 0;
          return;
        }
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);

    return {
      land: (e, w) =>
        new Promise<void>((resolve) => {
          if (aborted) return resolve();
          end = e;
          win = w;
          onClimax = resolve;
        }),
      abort: () => {
        aborted = true;
        this.rest(true);
      },
    };
  }

  /** Reduced motion: no pumping; land() jumps to the result (the balloon fades out if it pops). */
  still(): PumpRun {
    this.rest(false);
    let aborted = false;
    return {
      land: (end, win) => {
        if (aborted) return Promise.resolve();
        this.x = scaleFor(end);
        this.v = 0;
        this.h = 0;
        if (!win) {
          this.popped = true;
          const fl = this.refs.float.current;
          if (fl) {
            fl.style.transition = 'opacity 200ms ease';
            fl.style.opacity = '0';
          }
          popSound();
        }
        this.draw(end);
        return new Promise<void>((r) => window.setTimeout(r, 160));
      },
      abort: () => {
        aborted = true;
        this.rest(false);
      },
    };
  }

  /* ---- internals ---- */

  private stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private clearFx() {
    for (const a of this.anims) a.cancel();
    this.anims = [];
    this.popped = false;
  }

  private showBalloon() {
    const fl = this.refs.float.current;
    if (fl) {
      fl.style.transition = '';
      fl.style.opacity = '';
    }
  }

  private hoseLength() {
    if (!this.hoseLen) {
      try {
        this.hoseLen = this.refs.hose.current?.getTotalLength() ?? 0;
      } catch {
        this.hoseLen = 0;
      }
    }
    return this.hoseLen;
  }

  private spring(target: number, dt: number) {
    const K = 420;
    const C = 19;
    const n = 4;
    const step = dt / n;
    for (let i = 0; i < n; i++) {
      const a = K * (target - this.x) - C * this.v;
      this.v += a * step;
      this.x += this.v * step;
    }
  }

  private draw(m: number) {
    const R = this.refs;
    // Stretch upward while air rushes in, squash on the rebound.
    const w = clamp(this.v * 0.16, -0.05, 0.065);
    const body = R.body.current;
    if (body) body.style.transform = `scale(${(this.x * (1 - w * 0.6)).toFixed(4)}, ${(this.x * (1 + w)).toFixed(4)})`;
    const sh = R.shadow.current;
    if (sh) {
      sh.style.transform = `scale(${this.x.toFixed(4)})`;
      sh.style.opacity = this.popped ? '0' : '';
    }
    const hd = R.handle.current;
    if (hd) hd.style.transform = `translateY(${(this.h * TRAVEL).toFixed(2)}px)`;
    const nd = R.needle.current;
    if (nd) nd.style.transform = `rotate(${(-118 + 236 * progressFor(m)).toFixed(1)}deg)`;
    const num = R.num.current;
    if (num) {
      const t = fmtMult(Math.floor(m * 100 + 1e-6) / 100);
      if (num.textContent !== t) num.textContent = t;
    }
  }

  /** A puff of air travelling through the hose; k 0…1 along it, < 0 hidden. */
  private bulge(len: number, k: number) {
    const b = this.refs.bulge.current;
    const hose = this.refs.hose.current;
    if (!b) return;
    if (k < 0 || k > 1 || !hose || !len) {
      b.style.opacity = '0';
      return;
    }
    const p = hose.getPointAtLength(len * easeInOut(k));
    b.style.opacity = Math.min(1, Math.sin(Math.PI * k) * 2.2).toFixed(3);
    b.style.transform = `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px)`;
  }

  private pop() {
    this.popped = true;
    popSound();
    const R = this.refs;
    const s = this.x;
    const cx = NOZ_X;
    const cy = BASE_Y - (BODY_H / 2) * s;
    const rx = BODY_W * s;
    const ry = (BODY_H / 2) * s;
    const fl = R.float.current;
    if (fl) {
      fl.style.transition = 'none';
      fl.style.opacity = '0';
    }
    R.burstAt.current?.setAttribute('transform', `translate(${cx.toFixed(1)} ${cy.toFixed(1)})`);
    const b = R.burst.current;
    if (b) {
      this.anims.push(
        b.animate(
          [
            { transform: `scale(${(rx * 0.0088).toFixed(3)})`, opacity: 1 },
            { transform: `scale(${(rx * 0.0142).toFixed(3)})`, opacity: 0 },
          ],
          { duration: 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' },
        ),
      );
    }
    // Rubber shreds: thrown out from the skin, slowed by the air, pulled down by gravity.
    const n = R.shreds.length;
    const G = 900;
    const DRAG = 1.7;
    const T = 0.85;
    R.shreds.forEach((ref, i) => {
      const el = ref.current;
      if (!el) return;
      const a = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const x0 = cx + Math.cos(a) * rx * 0.8;
      const y0 = cy + Math.sin(a) * ry * 0.8;
      const speed = 260 + Math.random() * 170;
      const vx = Math.cos(a) * speed;
      const vy = Math.sin(a) * speed - 140;
      const spin = (Math.random() < 0.5 ? -1 : 1) * (420 + Math.random() * 520);
      const r0 = Math.random() * 360;
      const sc = (0.8 + Math.random() * 0.5) * (0.65 + s * 0.6);
      const frames: Keyframe[] = [];
      const steps = 12;
      for (let k = 0; k <= steps; k++) {
        const t = (k / steps) * T;
        const d = (1 - Math.exp(-DRAG * t)) / DRAG;
        const x = x0 + vx * d;
        const y = y0 + vy * d + 0.5 * G * t * t;
        frames.push({
          transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(r0 + spin * t).toFixed(0)}deg) scale(${sc.toFixed(3)})`,
          opacity: k <= steps * 0.6 ? 1 : 1 - (k - steps * 0.6) / (steps * 0.4),
        });
      }
      this.anims.push(el.animate(frames, { duration: T * 1000, easing: 'linear', fill: 'forwards' }));
    });
    const w = R.world.current;
    if (w) {
      this.anims.push(
        w.animate(
          [
            { transform: 'translate(0, 0)' },
            { transform: 'translate(-5px, 2px)' },
            { transform: 'translate(4px, -2px)' },
            { transform: 'translate(-2px, 1px)' },
            { transform: 'translate(1px, 0)' },
            { transform: 'translate(0, 0)' },
          ],
          { duration: 320, easing: 'ease-out' },
        ),
      );
    }
  }
}
