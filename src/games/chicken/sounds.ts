// Small game-specific sounds for 小雞過馬路 (Web Audio, synthesized, respects the app mute switch).
import { isMuted } from '../../lib/sound';

let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (isMuted()) return null;
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function blip(c: AudioContext, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, when = 0, lowpass?: number) {
  const t0 = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lowpass) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lowpass;
    o.connect(f).connect(g).connect(c.destination);
  } else {
    o.connect(g).connect(c.destination);
  }
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

/** Springy little hop. */
export function hopSound() {
  const c = ac();
  if (!c) return;
  blip(c, 'sine', 360, 820, 0.11, 0.07);
  blip(c, 'triangle', 720, 1240, 0.08, 0.025, 0.01);
}

/** Short double car horn. */
export function honkSound() {
  const c = ac();
  if (!c) return;
  for (const [when, len] of [[0, 0.09], [0.12, 0.16]] as const) {
    blip(c, 'square', 415, 405, len, 0.035, when, 1500);
    blip(c, 'square', 523, 512, len, 0.03, when, 1500);
  }
}

/** Soft "pop" for the chicken reappearing at the start. */
export function popSound() {
  const c = ac();
  if (!c) return;
  blip(c, 'sine', 520, 980, 0.07, 0.05);
}
