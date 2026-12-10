// Reel motion for the slot cabinet. One requestAnimationFrame loop drives five
// virtual reels; each reel recycles five DOM cells (one above, three visible,
// one below), so symbols are assigned only as cells scroll in from the top.
// The server's three symbols are written to cells that are still off-screen
// when a reel starts to stop, so a result never shows before it lands.
//
// Phases per reel: rest → windup (small upward kick) → accel → cruise →
// decel (constant deceleration onto the stop) → settle (spring detent) → rest.
import { SLOT_WEIGHTS } from '../../../shared/games/slot';
import { uiRandom } from '../roulette/g3/util';
import { symHref } from './symbols';

export type CellMark = 'win' | 'dim' | null;

export interface ReelHooks {
  /** A reel reached its stop (thunk + haptic). */
  onStop?(reel: number): void;
  /** Mean spin speed, 0…1, each frame while anything moves. */
  onSpeed?(level: number): void;
}

const CELLS = 5;
/** Cylinder look: radians of drum per cell, and the radius that keeps rows on a 1-cell grid. */
const ALPHA = 0.3;
const RADIUS = 1 / Math.sin(ALPHA);
const WIND_T = 0.13;
const WIND_D = 0.2;
const ACC_T = 0.3;
/** Cells per second at full speed. */
export const CRUISE = 22;
const BLUR_V = 9;
/** Shortest braking distance (cells); must stay above 3 so the stop cells are still hidden. */
const DEC_D = 3.35;
/** Speed when the reel meets its stop; the detent spring absorbs it. */
const ARRIVE_V = 5.4;
const OMEGA = 19;
const ZETA = 0.42;

type Phase = 'rest' | 'windup' | 'accel' | 'cruise' | 'decel' | 'settle';

interface Cell {
  el: HTMLElement;
  use: SVGUseElement;
  art: SVGSVGElement;
  k: number;
  sym: number;
  blur: boolean;
  tf: string;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Decorative symbol with the real symbol weights (never decides a result). */
function decoSymbol(): number {
  let x = uiRandom() * 100;
  for (let i = 0; i < SLOT_WEIGHTS.length; i++) {
    x -= SLOT_WEIGHTS[i];
    if (x < 0) return i;
  }
  return 0;
}

class Reel {
  cells: Cell[];
  pos = 0;
  v = 0;
  phase: Phase = 'rest';
  t = 0;
  p0 = 0;
  startAt = 0;
  stopAt = Infinity;
  target = 0;
  decel = 0;
  blur = false;
  final: number[] | null = null;
  private syms = new Map<number, number>();

  constructor(el: HTMLElement) {
    this.cells = Array.from(el.querySelectorAll<HTMLElement>('.slot-cell')).map((c) => ({
      el: c,
      use: c.querySelector('use') as SVGUseElement,
      art: c.querySelector('svg') as SVGSVGElement,
      k: Number.NaN,
      sym: -1,
      blur: false,
      tf: '',
    }));
  }

  /** Show a column at rest (top, middle, bottom). */
  show(col: readonly number[]) {
    this.phase = 'rest';
    this.v = 0;
    this.pos = 0;
    this.blur = false;
    this.final = null;
    this.stopAt = Infinity;
    this.syms.clear();
    this.syms.set(2, col[0]);
    this.syms.set(1, col[1]);
    this.syms.set(0, col[2]);
    for (const c of this.cells) c.k = Number.NaN;
    this.render();
  }

  private symFor(k: number): number {
    let s = this.syms.get(k);
    if (s === undefined) {
      s = decoSymbol();
      this.syms.set(k, s);
    }
    return s;
  }

  startSpin(at: number) {
    this.phase = 'windup';
    this.t = 0;
    this.p0 = this.pos;
    this.startAt = at;
    this.stopAt = Infinity;
    this.final = null;
    // forget symbols far below the window
    for (const k of this.syms.keys()) if (k < Math.floor(this.pos) - 3) this.syms.delete(k);
  }

  scheduleStop(col: readonly number[], at: number) {
    this.final = [...col];
    this.stopAt = at;
  }

  /** Advance one frame; returns true when the reel just hit its stop. */
  step(now: number, dt: number): boolean {
    switch (this.phase) {
      case 'rest':
        return false;
      case 'windup': {
        if (now < this.startAt) return false;
        this.t += dt;
        const s = Math.min(1, this.t / WIND_T);
        const prev = this.pos;
        this.pos = this.p0 - WIND_D * (1 - (1 - s) * (1 - s));
        this.v = dt > 0 ? (this.pos - prev) / dt : 0;
        if (s >= 1) {
          this.phase = 'accel';
          this.t = 0;
          this.v = 0;
        }
        return false;
      }
      case 'accel': {
        this.t += dt;
        const s = Math.min(1, this.t / ACC_T);
        this.v = CRUISE * s * s;
        this.pos += this.v * dt;
        if (s >= 1) this.phase = 'cruise';
        return false;
      }
      case 'cruise': {
        this.v = CRUISE;
        this.pos += this.v * dt;
        if (this.final && now >= this.stopAt) this.beginStop();
        return false;
      }
      case 'decel': {
        this.v = Math.max(ARRIVE_V, this.v - this.decel * dt);
        this.pos += this.v * dt;
        if (this.pos >= this.target) {
          this.phase = 'settle';
          return true;
        }
        return false;
      }
      case 'settle': {
        // damped spring around the stop, sub-stepped for stability
        let x = this.pos - this.target;
        let v = this.v;
        const n = Math.max(1, Math.ceil(dt / (1 / 240)));
        const h = dt / n;
        for (let i = 0; i < n; i++) {
          v += (-OMEGA * OMEGA * x - 2 * ZETA * OMEGA * v) * h;
          x += v * h;
        }
        this.v = v;
        this.pos = this.target + x;
        if (Math.abs(x) < 0.0015 && Math.abs(v) < 0.03) {
          this.pos = this.target;
          this.v = 0;
          this.phase = 'rest';
        }
        return false;
      }
    }
  }

  private beginStop() {
    const col = this.final!;
    const P = Math.ceil(this.pos + DEC_D);
    this.target = P;
    this.syms.set(P + 2, col[0]);
    this.syms.set(P + 1, col[1]);
    this.syms.set(P, col[2]);
    const dist = P - this.pos;
    this.decel = (this.v * this.v - ARRIVE_V * ARRIVE_V) / (2 * dist);
    this.phase = 'decel';
  }

  render() {
    const blur = Math.abs(this.v) > BLUR_V;
    const blurChanged = blur !== this.blur;
    this.blur = blur;
    const base = Math.floor(this.pos);
    for (let k = base - 1; k <= base + 3; k++) {
      const c = this.cells[mod(k, CELLS)];
      if (c.k !== k) {
        c.k = k;
        c.sym = this.symFor(k);
        c.blur = blur;
        c.use.setAttribute('href', symHref(c.sym, blur));
      } else if (blurChanged || c.blur !== blur) {
        c.blur = blur;
        c.use.setAttribute('href', symHref(c.sym, blur));
      }
      // centre of cell k, measured from the window centre, wrapped onto the drum
      const d = this.pos + 1 - k;
      const th = d * ALPHA;
      const yc = 1.5 + RADIUS * Math.sin(th);
      const sy = Math.max(0.05, Math.cos(th));
      const tf = `translate3d(0,${((yc - 0.5) * 100).toFixed(2)}%,0) scaleY(${sy.toFixed(4)})`;
      if (tf !== c.tf) {
        c.tf = tf;
        c.el.style.transform = tf;
      }
    }
  }

  /** Visible cell for a row (0 top … 2 bottom) while at rest. */
  cellAt(row: number): Cell {
    const P = Math.round(this.pos);
    return this.cells[mod(P + 2 - row, CELLS)];
  }
}

export class SlotReels {
  private reels: Reel[];
  private hooks: ReelHooks;
  private raf = 0;
  private last = 0;
  private landing: { resolve: () => void } | null = null;

  constructor(reelEls: HTMLElement[], hooks: ReelHooks = {}) {
    this.reels = reelEls.map((el) => new Reel(el));
    this.hooks = hooks;
  }

  setHooks(hooks: ReelHooks) {
    this.hooks = hooks;
  }

  get spinning() {
    return this.reels.some((r) => r.phase !== 'rest');
  }

  /** Static grid[reel][row], no motion. */
  show(grid: readonly (readonly number[])[]) {
    this.stopLoop();
    this.reels.forEach((r, i) => r.show(grid[i]));
    this.clearMarks();
  }

  /** Kick every reel off, left to right. */
  spin(staggerMs = 70) {
    this.clearMarks();
    const now = performance.now();
    this.reels.forEach((r, i) => r.startSpin(now + i * staggerMs));
    this.ensureLoop();
  }

  /** Stop on grid[reel][row]; stopAt holds each reel's brake time (performance.now()). */
  land(grid: readonly (readonly number[])[], stopAt: readonly number[]): Promise<void> {
    this.reels.forEach((r, i) => r.scheduleStop(grid[i], stopAt[i]));
    this.ensureLoop();
    return new Promise((resolve) => {
      this.landing = { resolve };
    });
  }

  private ensureLoop() {
    if (!this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  private stopLoop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private tick = (now: number) => {
    const dt = this.last ? Math.min(1 / 30, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    let moving = false;
    let speed = 0;
    this.reels.forEach((r, i) => {
      if (r.step(now, dt)) this.hooks.onStop?.(i);
      r.render();
      if (r.phase !== 'rest') moving = true;
      speed += Math.abs(r.v);
    });
    this.hooks.onSpeed?.(Math.min(1, speed / (this.reels.length * CRUISE)));
    if (moving) {
      this.raf = requestAnimationFrame(this.tick);
    } else {
      this.raf = 0;
      const l = this.landing;
      this.landing = null;
      l?.resolve();
    }
  };

  /** Mark visible cells (grid of marks [reel][row]); null clears. */
  mark(marks: readonly (readonly CellMark[])[] | null) {
    this.reels.forEach((r, i) => {
      for (let row = 0; row < 3; row++) {
        const c = r.cellAt(row);
        const m = marks ? marks[i][row] : null;
        if (m) c.el.dataset.mark = m;
        else delete c.el.dataset.mark;
      }
    });
  }

  clearMarks() {
    for (const r of this.reels) for (const c of r.cells) delete c.el.dataset.mark;
  }

  /** Little hop of one visible symbol. */
  bounce(reel: number, row: number, delay = 0) {
    const art = this.reels[reel]?.cellAt(row).art;
    if (!art || typeof art.animate !== 'function') return;
    art.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.16)', offset: 0.34 },
        { transform: 'scale(0.97)', offset: 0.7 },
        { transform: 'scale(1)' },
      ],
      { duration: 560, delay, easing: 'ease-out' },
    );
  }

  /** Stop everything now (errors, unmount). */
  halt(grid?: readonly (readonly number[])[]) {
    this.stopLoop();
    if (grid) this.reels.forEach((r, i) => r.show(grid[i]));
    else for (const r of this.reels) {
      r.phase = 'rest';
      r.v = 0;
    }
    this.hooks.onSpeed?.(0);
    const l = this.landing;
    this.landing = null;
    l?.resolve();
  }

  destroy() {
    this.halt();
  }
}
