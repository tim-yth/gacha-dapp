// Imperative motion rig for the g3w wheels (幸運轉盤, 酒吧轉盤): one Spinner turns
// a disc element and pushes a flapper pointer through refs — no React state per
// frame. Peg crossings are reported through onTick (sound + haptic live in the
// screen). Also used by src/games/bars.
import { useEffect, useRef } from 'react';
import { Flapper, Spinner, angleFor, crossings, degreesToNextPeg } from '../roulette/g3/spin';

export interface RigOptions {
  /** Peg positions as fractions of a turn, clockwise from the wheel's own 0. */
  boundaries: readonly number[];
  /** Cruise speed while the result is on its way (deg/s). */
  cruise: number;
  spinUpMs: number;
  /** Shortest landing (the v0·(1 − t/T)² glide). */
  minLandMs: number;
  /** Idle drift speed (deg/s). */
  drift: number;
  /** Flapper: largest deflection (deg) and how far a peg drags it (deg of wheel). */
  flapMax: number;
  flapReach: number;
  /** A peg passed the pointer while spinning (not while drifting). */
  onTick?: (velocity: number) => void;
}

type Styled = { style: CSSStyleDeclaration };

export class WheelRig {
  readonly spinner: Spinner;
  private o: RigOptions;
  private flapper: Flapper;
  private disc: Styled | null = null;
  private flap: Styled | null = null;
  private prev: number;
  private settleRaf = 0;
  private ticking = false;
  private landing = false;

  constructor(o: RigOptions, startAngle = 0) {
    this.o = o;
    this.flapper = new Flapper(o.flapMax, o.flapReach);
    this.prev = startAngle;
    this.spinner = new Spinner(this.frame, startAngle);
  }

  setOptions(o: RigOptions) {
    this.o = o;
  }

  /** Current wheel angle (degrees, clockwise, unwrapped). */
  get angle() {
    return this.spinner.angle;
  }

  get busy() {
    return this.spinner.spinning;
  }

  /** Bind the rotating disc and the flapper (either may be null). Idempotent. */
  attach(disc: Styled | null, flap: Styled | null) {
    this.disc = disc;
    this.flap = flap;
    this.paint(this.spinner.angle);
    if (this.flap) this.flap.style.transform = `rotate(${this.flapper.angle.toFixed(2)}deg)`;
  }

  private paint(angle: number) {
    if (this.disc) this.disc.style.transform = `rotate(${angle.toFixed(3)}deg)`;
  }

  private frame = (angle: number, velocity: number, dt: number) => {
    this.paint(angle);
    if (this.ticking && angle !== this.prev && crossings(this.o.boundaries, this.prev, angle) > 0) this.o.onTick?.(velocity);
    this.prev = angle;
    this.stepFlap(angle, velocity, dt);
  };

  private stepFlap(angle: number, velocity: number, dt: number) {
    // A peg drags the flapper while it travels from the pointer line to `reach`
    // degrees past it (the wheel turns clockwise, so pegs leave to the right and
    // push the tip right — a negative Flapper angle with the pivot on top).
    const toPeg = degreesToNextPeg(this.o.boundaries, angle - this.o.flapReach);
    const a = this.flapper.step(toPeg, velocity, dt);
    if (this.flap) this.flap.style.transform = `rotate(${a.toFixed(2)}deg)`;
  }

  /** Let the flapper spring back after the wheel stopped (Spinner stops calling onFrame). */
  private settleFlap() {
    cancelAnimationFrame(this.settleRaf);
    let last = 0;
    let frames = 0;
    const loop = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      frames++;
      this.stepFlap(this.spinner.angle, 0, dt);
      if (frames < 90 && (dt === 0 || Math.abs(this.flapper.angle) > 0.05)) {
        this.settleRaf = requestAnimationFrame(loop);
      } else {
        this.flapper.angle = 0;
        if (this.flap) this.flap.style.transform = 'rotate(0deg)';
        this.settleRaf = 0;
      }
    };
    this.settleRaf = requestAnimationFrame(loop);
  }

  /** Slow idle turn (silent). Ignored while a spin or landing is in progress. */
  idle(on: boolean) {
    if (this.spinner.spinning || this.landing) return;
    if (on) {
      cancelAnimationFrame(this.settleRaf);
      this.ticking = false;
      this.spinner.drift(this.o.drift);
    } else {
      this.spinner.stop();
      this.settleFlap();
    }
  }

  spinUp() {
    cancelAnimationFrame(this.settleRaf);
    this.prev = this.spinner.angle;
    this.ticking = true;
    this.spinner.spinUp(this.o.cruise, this.o.spinUpMs);
  }

  /** Glide to rest with wheel fraction `at` exactly under the pointer. */
  async land(at: number): Promise<void> {
    this.landing = true;
    try {
      await this.spinner.land(angleFor(at), this.o.minLandMs);
    } finally {
      this.landing = false;
      this.ticking = false;
    }
    this.settleFlap();
  }

  /** Reduced motion: put `at` under the pointer without movement. */
  jump(at: number) {
    this.ticking = false;
    this.landing = false;
    this.spinner.set(angleFor(at));
    this.prev = this.spinner.angle;
    this.settleFlap();
  }

  /** The round failed: coast to a quick stop where it is (about 0.6 s). */
  async halt(): Promise<void> {
    if (!this.spinner.spinning) {
      this.ticking = false;
      return;
    }
    this.landing = true;
    const v = Math.max(60, this.spinner.velocity);
    try {
      await this.spinner.land(this.spinner.angle + v * 0.2 + 1, 400, 0);
    } finally {
      this.landing = false;
      this.ticking = false;
    }
    this.settleFlap();
  }

  /** Stop every loop (unmount). The rig can be attached and used again. */
  stop() {
    cancelAnimationFrame(this.settleRaf);
    this.settleRaf = 0;
    this.spinner.stop();
    this.ticking = false;
    this.landing = false;
  }
}

/** One rig per screen; options stay current; loops stop on unmount. */
export function useWheelRig(options: RigOptions, startAngle = 0): WheelRig {
  const ref = useRef<WheelRig | null>(null);
  if (!ref.current) ref.current = new WheelRig(options, startAngle);
  ref.current.setOptions(options);
  useEffect(() => {
    const rig = ref.current!;
    return () => rig.stop();
  }, []);
  return ref.current;
}
