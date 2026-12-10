// Wheel motion shared by the g3 wheels (lucky wheel, bar wheel, roulette head).
// One requestAnimationFrame loop per spinner; the owner renders through
// onFrame (set a transform on a ref — never React state per frame).
//
// Phases: drift (slow idle turn) → spinUp (ease to cruise speed) → cruise while
// the server answers → land (decelerate with v(t) = v0·(1 − t/T)², which leaves
// the most time for the last slow clicks, and stop exactly on the target).

export type FrameFn = (angle: number, velocity: number, dt: number) => void;

const TAU = 360;

function mod(a: number, m: number) {
  return ((a % m) + m) % m;
}

export class Spinner {
  /** Current angle in degrees, clockwise, unwrapped. */
  angle = 0;
  /** Degrees per second. */
  velocity = 0;
  private onFrame: FrameFn;
  private raf = 0;
  private last = 0;
  private mode: 'stopped' | 'drift' | 'accel' | 'cruise' | 'land' = 'stopped';
  private accel = { from: 0, to: 0, t: 0, dur: 1 };
  private landing: { from: number; dist: number; v0: number; t: number; dur: number; done: () => void } | null = null;
  private cruiseSince = 0;

  constructor(onFrame: FrameFn, startAngle = 0) {
    this.onFrame = onFrame;
    this.angle = startAngle;
  }

  private loop = (now: number) => {
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    if (this.mode === 'accel') {
      const a = this.accel;
      a.t += dt;
      const s = Math.min(1, a.t / a.dur);
      // ease-in-out for a natural push
      const k = s * s * (3 - 2 * s);
      this.velocity = a.from + (a.to - a.from) * k;
      this.angle += this.velocity * dt;
      if (s >= 1) {
        this.mode = 'cruise';
        this.cruiseSince = now;
      }
    } else if (this.mode === 'cruise' || this.mode === 'drift') {
      this.angle += this.velocity * dt;
    } else if (this.mode === 'land' && this.landing) {
      const L = this.landing;
      L.t += dt;
      const s = Math.min(1, L.t / L.dur);
      this.angle = L.from + L.dist * (1 - Math.pow(1 - s, 3));
      this.velocity = L.v0 * Math.pow(1 - s, 2);
      if (s >= 1) {
        this.velocity = 0;
        this.mode = 'stopped';
        this.landing = null;
        this.onFrame(this.angle, 0, dt);
        this.raf = 0;
        L.done();
        return;
      }
    }
    this.onFrame(this.angle, this.velocity, dt);
    if (this.mode !== 'stopped') this.raf = requestAnimationFrame(this.loop);
    else this.raf = 0;
  };

  private ensureLoop() {
    if (!this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  /** Slow idle rotation (degrees per second). */
  drift(speed: number) {
    if (this.mode === 'accel' || this.mode === 'cruise' || this.mode === 'land') return;
    this.mode = 'drift';
    this.velocity = speed;
    this.ensureLoop();
  }

  /** Ease up to cruise speed over `ms`. */
  spinUp(cruise = 720, ms = 500) {
    this.landing = null;
    this.accel = { from: this.velocity, to: cruise, t: 0, dur: ms / 1000 };
    this.mode = 'accel';
    this.cruiseSince = 0;
    this.ensureLoop();
  }

  /**
   * Decelerate and stop with `target` (degrees, any turn) under the pointer.
   * The landing lasts between minMs and minMs + one extra turn's worth, and
   * starts no earlier than `minCruiseMs` after reaching cruise speed.
   */
  land(target: number, minMs = 2200, minCruiseMs = 250): Promise<void> {
    return new Promise((resolve) => {
      const begin = () => {
        const v0 = Math.max(60, this.velocity);
        let dist = mod(target - this.angle, TAU);
        // T = 3·dist / v0 for v(t) = v0·(1 − t/T)²
        while ((3 * dist) / v0 < minMs / 1000) dist += TAU;
        this.landing = { from: this.angle, dist, v0, t: 0, dur: (3 * dist) / v0, done: resolve };
        this.mode = 'land';
        this.ensureLoop();
      };
      const waitCruise = () => {
        if (this.mode === 'accel' || (this.mode === 'cruise' && performance.now() - this.cruiseSince < minCruiseMs)) {
          window.setTimeout(waitCruise, 40);
          return;
        }
        begin();
      };
      waitCruise();
    });
  }

  /** Jump straight to an angle (reduced motion) and stop. */
  set(angle: number) {
    this.stop();
    this.angle = angle;
    this.velocity = 0;
    this.onFrame(angle, 0, 0);
  }

  /** Stop the loop where it is (keeps the angle). */
  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.mode = 'stopped';
    this.landing = null;
    this.velocity = 0;
  }

  get spinning() {
    return this.mode === 'accel' || this.mode === 'cruise' || this.mode === 'land';
  }
}

/**
 * For a wheel turned clockwise by `angle` with a pointer at 12 o'clock, the
 * wheel position under the pointer as a fraction of a turn (0…1) measured
 * clockwise from the wheel's own 0.
 */
export function underPointer(angle: number): number {
  return mod(-angle / TAU, 1);
}

/** Wheel angle that puts wheel fraction `at` under the pointer. */
export function angleFor(at: number): number {
  return mod(-at * TAU, TAU);
}

/** How many boundaries (fractions of a turn) passed the pointer between two angles. */
export function crossings(boundaries: readonly number[], prevAngle: number, angle: number): number {
  const a = -prevAngle / TAU;
  const b = -angle / TAU;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  let n = 0;
  for (const x of boundaries) n += Math.floor(hi - x) - Math.floor(lo - x);
  return n;
}

/** Degrees until the next boundary reaches the pointer while turning clockwise. */
export function degreesToNextPeg(boundaries: readonly number[], angle: number): number {
  const u = underPointer(angle);
  let best = 1;
  for (const x of boundaries) {
    const d = mod(u - x, 1);
    if (d < best) best = d;
  }
  return best * TAU;
}

/**
 * Pointer flapper: a damped spring pushed by pegs. Call step() every frame with
 * the distance (degrees) to the next peg and the wheel speed; read `angle`.
 */
export class Flapper {
  angle = 0;
  private v = 0;
  private maxDeflect: number;
  private reach: number;
  constructor(maxDeflect = 26, reach = 4.2) {
    this.maxDeflect = maxDeflect;
    this.reach = reach;
  }
  step(degToPeg: number, wheelVelocity: number, dt: number) {
    if (dt <= 0) return this.angle;
    // spring back toward rest (stiff, lightly damped), sub-stepped for stability
    const k = 900;
    const c = 22;
    const n = Math.ceil(dt / (1 / 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-k * this.angle - c * this.v) * h;
      this.angle += this.v * h;
    }
    // a peg in contact holds the tip at least as far as the peg itself
    if (wheelVelocity > 1 && degToPeg < this.reach) {
      const peg = -this.maxDeflect * (1 - degToPeg / this.reach);
      if (this.angle > peg) {
        this.angle = peg;
        this.v = Math.min(this.v, 0);
      }
    }
    return this.angle;
  }
}
