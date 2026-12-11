// Imperative renderer for the crash flight: curve, rocket, exhaust, grid and star parallax.
// Driven by requestAnimationFrame; React only sets coarse states around it.
import { CRASH_K, CRASH_MAX, crashMsFor, crashMultAt } from '../../../shared/games/crash';

export interface FlightEls {
  stage: HTMLDivElement;
  curve: SVGPathElement;
  glow: SVGPathElement;
  area: SVGPathElement;
  pad: SVGRectElement;
  rocket: HTMLDivElement;
  hero: HTMLSpanElement;
  stars: HTMLDivElement;
  gridLines: SVGLineElement[];
  gridLabels: SVGTextElement[];
  puffs: HTMLDivElement[];
}

type Mode = 'rest' | 'live' | 'ff' | 'hold';

const PAD_L = 44;
const PAD_R = 46;
const PAD_B = 60;
const PUFF_LIFE = 650;

export class Flight {
  els: FlightEls;
  w = 1;
  h = 1;
  mode: Mode = 'rest';
  createdAt = 0;
  offset = 0;
  displayMs = 0;
  holdMs = Infinity;
  endMs = 0;
  speed = 1;
  heroFollows = true;
  motion = true;
  private raf = 0;
  private lastNow = 0;
  private lastShown = -1;
  private lastPuff = 0;
  private puffBirth: number[] = [];
  private gridText: string[] = [];
  onTick: (shown: number) => void = () => {};
  onArrive: () => void = () => {};

  constructor(els: FlightEls) {
    this.els = els;
    this.puffBirth = els.puffs.map(() => -1e9);
    this.gridText = els.gridLabels.map(() => '');
  }

  resize(w: number, h: number) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.draw(performance.now());
  }

  /** Rocket back on the pad. */
  reset() {
    this.stop();
    this.mode = 'rest';
    this.displayMs = 0;
    this.heroFollows = true;
    this.lastShown = -1;
    this.puffBirth.fill(-1e9);
    this.draw(performance.now());
  }

  /** Follow the server clock: elapsed = now + offset − createdAt. */
  start(createdAt: number, offset: number, holdMs: number) {
    this.createdAt = createdAt;
    this.offset = offset;
    this.holdMs = holdMs;
    this.mode = 'live';
    this.heroFollows = true;
    this.loop();
  }

  /** Round settled: fly (fast) to the crash point, then call onArrive. */
  flyTo(crashPoint: number, maxMs: number) {
    this.endMs = crashMsFor(crashPoint);
    const remaining = this.endMs - this.displayMs;
    if (remaining <= 0) {
      this.displayMs = this.endMs;
      this.mode = 'hold';
      this.draw(performance.now());
      this.onArrive();
      return;
    }
    this.speed = Math.max(1, remaining / maxMs);
    this.mode = 'ff';
    this.loop();
  }

  freezeHero(text: string) {
    this.heroFollows = false;
    this.els.hero.textContent = text;
  }

  /** Cash-out tapped: stop following the server clock and hold the rocket where it is. */
  hold() {
    if (this.mode !== 'live') return;
    this.stop();
    this.mode = 'hold';
    const now = performance.now();
    this.draw(now);
    // Only to let exhaust puffs fade out; displayMs doesn't move in 'hold'.
    if (this.puffsAlive(now)) this.loop();
  }

  /** Cash-out request failed before the server settled: rejoin the server clock (catches up at once). */
  resume() {
    this.heroFollows = true;
    if (this.mode !== 'hold') return;
    this.stop();
    this.mode = 'live';
    this.loop();
  }

  /** Multiplier currently shown (what a cash-out right now asks for). */
  shown(): number {
    return crashMultAt(this.displayMs);
  }

  tip(): { x: number; y: number } {
    const g = this.geom(this.displayMs);
    return { x: g.tipX, y: g.tipY };
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private loop() {
    if (this.raf) return;
    this.lastNow = performance.now();
    const tick = (now: number) => {
      this.raf = 0;
      const dt = Math.min(64, now - this.lastNow);
      this.lastNow = now;
      if (this.mode === 'live') {
        let e = Date.now() + this.offset - this.createdAt;
        e = Math.min(Math.max(0, e), this.holdMs, crashMsFor(CRASH_MAX));
        if (e > this.displayMs) this.displayMs = e;
      } else if (this.mode === 'ff') {
        this.displayMs = Math.min(this.endMs, this.displayMs + dt * this.speed);
      }
      this.draw(now);
      if (this.mode === 'ff' && this.displayMs >= this.endMs) {
        this.mode = 'hold';
        this.onArrive();
      }
      if (this.mode === 'live' || this.mode === 'ff' || this.puffsAlive(now)) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private puffsAlive(now: number) {
    return this.motion && this.puffBirth.some((b) => now - b < PUFF_LIFE);
  }

  private geom(e: number) {
    const m = Math.exp(CRASH_K * e);
    const xMax = Math.max(6000, e / 0.8);
    const yMax = Math.max(1.8, 1 + (m - 1) / 0.72);
    const x0 = PAD_L;
    const y0 = this.h - PAD_B;
    const plotW = this.w - PAD_L - PAD_R;
    const plotH = Math.max(40, y0 - this.h * 0.3);
    const X = (t: number) => x0 + (t / xMax) * plotW;
    const Y = (v: number) => y0 - ((v - 1) / (yMax - 1)) * plotH;
    const vx = plotW / xMax;
    const vy = -((CRASH_K * m) / (yMax - 1)) * plotH;
    return { m, xMax, yMax, x0, y0, plotW, plotH, X, Y, tipX: X(e), tipY: Y(m), angle: Math.atan2(vy, vx) };
  }

  draw(now: number) {
    const e = this.displayMs;
    const g = this.geom(e);
    const { els } = this;

    // Curve and area
    if (e > 0) {
      const n = 44;
      let d = `M${g.x0.toFixed(1)} ${g.y0.toFixed(1)}`;
      for (let i = 1; i <= n; i++) {
        const t = (e * i) / n;
        d += `L${g.X(t).toFixed(1)} ${g.Y(Math.exp(CRASH_K * t)).toFixed(1)}`;
      }
      els.curve.setAttribute('d', d);
      els.glow.setAttribute('d', d);
      els.area.setAttribute('d', `${d}L${g.tipX.toFixed(1)} ${g.y0.toFixed(1)}Z`);
    } else {
      els.curve.setAttribute('d', '');
      els.glow.setAttribute('d', '');
      els.area.setAttribute('d', '');
    }
    els.pad.setAttribute('x', String(g.x0 - 16));
    els.pad.setAttribute('y', String(g.y0 + 13));

    // Rocket rides the tip, nose along the tangent
    els.rocket.style.transform = `translate3d(${g.tipX.toFixed(1)}px, ${g.tipY.toFixed(1)}px, 0) rotate(${g.angle.toFixed(4)}rad)`;

    // Hero number
    const shown = crashMultAt(e);
    if (shown !== this.lastShown) {
      this.lastShown = shown;
      if (this.heroFollows) els.hero.textContent = shown.toFixed(2) + 'x';
      this.onTick(shown);
    }

    // Grid: 3–5 friendly lines inside the visible range
    const range = g.yMax - 1;
    const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5].find((s) => range / s <= 4.2) ?? 5;
    for (let i = 0; i < els.gridLines.length; i++) {
      // Friendly multiples of the step above 1.00x (1.2, 1.4… · 2, 3… · 5, 10, 15…).
      const v = (Math.floor(1 / step + 1e-9) + 1 + i) * step;
      const line = els.gridLines[i];
      const label = els.gridLabels[i];
      if (v > g.yMax + 1e-9) {
        line.style.opacity = '0';
        label.style.opacity = '0';
        continue;
      }
      const y = g.Y(v).toFixed(1);
      line.setAttribute('x1', String(g.x0));
      line.setAttribute('x2', String(this.w - 8));
      line.setAttribute('y1', y);
      line.setAttribute('y2', y);
      line.style.opacity = '1';
      label.setAttribute('x', String(this.w - 10));
      label.setAttribute('y', String(+y - 5));
      label.style.opacity = '1';
      const txt = (Number.isInteger(+v.toFixed(2)) ? v.toFixed(0) : String(+v.toFixed(2))) + 'x';
      if (this.gridText[i] !== txt) {
        this.gridText[i] = txt;
        label.textContent = txt;
      }
    }

    if (!this.motion) return;

    // Stars drift down as the rocket climbs
    els.stars.style.transform = `translate3d(0, ${Math.min(this.h, Math.log(g.m) * this.h * 0.42).toFixed(1)}px, 0)`;

    // Exhaust puffs
    const flying = this.mode === 'live' || this.mode === 'ff';
    if (flying && e > 60 && now - this.lastPuff > 55) {
      this.lastPuff = now;
      const i = this.puffBirth.indexOf(Math.min(...this.puffBirth));
      this.puffBirth[i] = now;
      const back = 24;
      const px = g.tipX - Math.cos(g.angle) * back + (Math.random() - 0.5) * 5;
      const py = g.tipY - Math.sin(g.angle) * back + (Math.random() - 0.5) * 5;
      els.puffs[i].dataset.x = px.toFixed(1);
      els.puffs[i].dataset.y = py.toFixed(1);
    }
    for (let i = 0; i < els.puffs.length; i++) {
      const age = now - this.puffBirth[i];
      const p = els.puffs[i];
      if (age > PUFF_LIFE || age < 0) {
        if (p.style.opacity !== '0') p.style.opacity = '0';
        continue;
      }
      const k = age / PUFF_LIFE;
      p.style.opacity = (0.75 * (1 - k)).toFixed(3);
      p.style.transform = `translate3d(${p.dataset.x}px, ${(+p.dataset.y! + k * 10).toFixed(1)}px, 0) scale(${(0.5 + k * 1.6).toFixed(3)})`;
    }
  }
}
