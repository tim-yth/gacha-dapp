// Ambient traffic for 小雞過馬路. Purely decorative and never tied to the round: cars glide only
// through lanes ahead of the chicken's next lane. One requestAnimationFrame loop writes transforms
// straight to a fixed pool of elements (no React state per frame).
import { BOARD_UNITS, CAR_LEN, laneDir, rowY } from './layout';

const PAINTS = [
  'var(--sys-blue)',
  'var(--sys-orange)',
  'var(--sys-yellow)',
  'var(--sys-teal)',
  'var(--sys-purple)',
  'var(--sys-indigo)',
  '#f4f4f6',
  'var(--sys-cyan)',
];

interface Slot {
  el: HTMLElement;
  lane: number;
  x: number;
  on: boolean;
  boost: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Traffic {
  private board: HTMLElement;
  private slots: Slot[];
  private active = new Set<number>();
  private speed: number[] = [];
  private nextAt: number[] = [];
  private raf = 0;
  private last = 0;
  private running = false;
  private paint = Math.floor(Math.random() * PAINTS.length);

  constructor(board: HTMLElement, els: HTMLElement[]) {
    this.board = board;
    this.slots = els.map((el) => ({ el, lane: 0, x: 0, on: false, boost: 1 }));
    for (let k = 0; k <= 8; k++) {
      // board widths per second; neighbouring lanes differ so the road feels alive
      this.speed[k] = rand(0.2, 0.36);
      this.nextAt[k] = 0;
    }
    for (const s of this.slots) this.hide(s);
  }

  setActive(lanes: number[]) {
    const was = this.active;
    this.active = new Set(lanes);
    if (!this.running) return;
    const now = performance.now();
    // lanes that just opened get a car soon, staggered
    for (const k of this.active) if (!was.has(k)) this.nextAt[k] = now + rand(150, 1400);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.seed();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    for (const s of this.slots) this.hide(s);
  }

  /** Quickly fade any car in a lane the chicken is about to step into. */
  clearLane(lane: number) {
    for (const s of this.slots) {
      if (!s.on || s.lane !== lane) continue;
      s.on = false;
      const el = s.el;
      el.style.transition = 'opacity 140ms ease-out';
      el.style.opacity = '0';
      window.setTimeout(() => {
        if (!s.on) this.hide(s);
      }, 170);
    }
  }

  private dims() {
    const W = this.board.clientWidth || 1;
    const u = (this.board.clientHeight || 1) / BOARD_UNITS;
    return { W, cw: CAR_LEN * u };
  }

  private seed() {
    const { W, cw } = this.dims();
    const now = performance.now();
    for (const k of this.active) {
      if (Math.random() < 0.7) this.spawn(k, rand(0.04, 0.86) * (W - cw));
      this.nextAt[k] = now + rand(600, 3000);
    }
  }

  private spawn(lane: number, x: number): boolean {
    const s = this.slots.find((q) => !q.on);
    if (!s) return false;
    const dir = laneDir(lane);
    s.on = true;
    s.lane = lane;
    s.x = x;
    s.boost = 1;
    const el = s.el;
    el.style.transition = '';
    el.style.top = `calc(${rowY(lane)} * var(--u))`;
    el.dataset.dir = dir > 0 ? 'r' : 'l';
    this.paint = (this.paint + 1 + Math.floor(Math.random() * 3)) % PAINTS.length;
    el.style.setProperty('--car', PAINTS[this.paint]);
    el.style.transform = `translate3d(${x.toFixed(1)}px, -50%, 0)`;
    el.style.opacity = '1';
    return true;
  }

  private trySpawn(lane: number, W: number, cw: number, now: number) {
    const dir = laneDir(lane);
    const edge = dir > 0 ? -cw : W;
    // keep a comfortable gap behind the previous car in this lane
    for (const s of this.slots) {
      if (!s.on || s.lane !== lane) continue;
      const gap = dir > 0 ? s.x - edge : edge - s.x;
      if (gap < cw + W * 0.32) {
        this.nextAt[lane] = now + 400;
        return;
      }
    }
    this.spawn(lane, edge);
    this.nextAt[lane] = now + rand(1500, 4200);
  }

  private hide(s: Slot) {
    s.on = false;
    const el = s.el;
    el.style.transition = '';
    el.style.opacity = '0';
    el.style.transform = 'translate3d(-9999px, -50%, 0)';
  }

  private tick = (t: number) => {
    if (!this.running) return;
    const dt = Math.min(0.05, Math.max(0, (t - this.last) / 1000));
    this.last = t;
    const { W, cw } = this.dims();
    for (const k of this.active) if (t >= this.nextAt[k]) this.trySpawn(k, W, cw, t);
    for (const s of this.slots) {
      if (!s.on) continue;
      const dir = laneDir(s.lane);
      // lanes that closed speed their cars away instead of popping them
      const target = this.active.has(s.lane) ? 1 : 5;
      s.boost += (target - s.boost) * Math.min(1, dt * 5);
      s.x += dir * this.speed[s.lane] * W * s.boost * dt;
      if ((dir > 0 && s.x > W + 4) || (dir < 0 && s.x < -cw - 4)) {
        this.hide(s);
        continue;
      }
      s.el.style.transform = `translate3d(${s.x.toFixed(1)}px, -50%, 0)`;
    }
    this.raf = requestAnimationFrame(this.tick);
  };
}
