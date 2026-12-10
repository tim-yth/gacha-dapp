// Game sounds for the g3 games (Web Audio, no files): wheel pegs, ball roll and
// rattle, reel stops, ball drops, chimes. Short and quiet; silent when the app's
// sound setting is off. Shared by roulette, wheel, bars, slot, keno, sicbo,
// diamonds and rps.
import { isMuted } from '../../../lib/sound';

let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

function ac(): AudioContext | null {
  if (typeof window === 'undefined' || isMuted()) return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function noise(c: AudioContext): AudioBuffer {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    const len = c.sampleRate;
    noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

function burst(c: AudioContext, t: number, dur: number, vol: number, freq: number, q = 1, type: BiquadFilterType = 'bandpass') {
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t, Math.random() * 0.8, dur + 0.02);
}

function tone(c: AudioContext, t: number, freq: number, dur: number, vol: number, type: OscillatorType = 'sine', slideTo?: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.03);
}

let lastTick = 0;
/** A peg hitting the pointer. Rate-limited so fast spins sound like a clatter, not a buzz. */
export function pegTick(vol = 0.09, pitch = 1) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  if (t - lastTick < 0.028) return;
  lastTick = t;
  burst(c, t, 0.028, vol, 3600 * pitch, 2.5);
  tone(c, t, 2100 * pitch, 0.025, vol * 0.35, 'triangle');
}

/** Ball bouncing between pocket frets. */
export function clack(vol = 0.1) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  burst(c, t, 0.04, vol, 2600 + Math.random() * 1200, 3);
  tone(c, t, 1300 + Math.random() * 300, 0.03, vol * 0.3, 'triangle');
}

/** Reel or object coming to rest. */
export function thunk(vol = 0.12) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  tone(c, t, 170, 0.09, vol, 'sine', 90);
  burst(c, t, 0.05, vol * 0.5, 900, 0.8, 'lowpass');
}

/** Ball dropping into a slot / rail. pitch scales the note. */
export function pop(pitch = 1, vol = 0.1) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  tone(c, t, 520 * pitch, 0.12, vol, 'sine', 380 * pitch);
  burst(c, t, 0.03, vol * 0.4, 2400, 1.5);
}

/** Bright chime; step raises the note along a major scale. */
export function chime(step = 0, vol = 0.08) {
  const c = ac();
  if (!c) return;
  const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  const f = 784 * Math.pow(2, scale[Math.min(step, scale.length - 1)] / 12);
  const t = c.currentTime;
  tone(c, t, f, 0.22, vol, 'sine');
  tone(c, t + 0.01, f * 2, 0.12, vol * 0.25, 'sine');
}

/** Soft whoosh when something starts moving. */
export function whoosh(vol = 0.07) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 0.9;
  f.frequency.setValueAtTime(500, t);
  f.frequency.exponentialRampToValueAtTime(2200, t + 0.25);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.08);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t, 0, 0.4);
}

/** Continuous rolling noise (roulette ball, spinning reels). level 0…1 follows speed. */
export class Roller {
  private src: AudioBufferSourceNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private gain: GainNode | null = null;
  private base: number;
  private vol: number;
  constructor(base = 700, vol = 0.05) {
    this.base = base;
    this.vol = vol;
  }
  start() {
    const c = ac();
    if (!c || this.src) return;
    const src = c.createBufferSource();
    src.buffer = noise(c);
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.7;
    f.frequency.value = this.base;
    const g = c.createGain();
    g.gain.value = 0.0001;
    src.connect(f).connect(g).connect(c.destination);
    src.start();
    this.src = src;
    this.filter = f;
    this.gain = g;
  }
  set(level: number) {
    if (!this.gain || !this.filter || !ctx) return;
    const l = Math.max(0, Math.min(1, level));
    const t = ctx.currentTime;
    this.gain.gain.setTargetAtTime(Math.max(0.0001, this.vol * l), t, 0.05);
    this.filter.frequency.setTargetAtTime(this.base * (0.5 + l), t, 0.05);
  }
  stop() {
    if (!this.src || !this.gain || !ctx) return;
    const t = ctx.currentTime;
    this.gain.gain.setTargetAtTime(0.0001, t, 0.06);
    const s = this.src;
    window.setTimeout(() => {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }, 300);
    this.src = null;
    this.filter = null;
    this.gain = null;
  }
}
