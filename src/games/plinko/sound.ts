// Tiny local sounds for 彈珠掉落: a soft tick per peg and a muffled knock when the ball lands.
// Same rules as src/lib/sound: synthesized, short, quiet, and silent when the app is muted.
import { isMuted } from '../../lib/sound';

let ctx: AudioContext | null = null;

/** Create/resume the audio context inside the tap handler (iOS only allows it in a gesture). */
export function warmAudio(): void {
  if (isMuted()) return;
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

function blip(freq: number, dur: number, vol: number, type: OscillatorType, slideTo?: number): void {
  if (isMuted() || !ctx || ctx.state !== 'running') return;
  const t0 = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

/** Peg tick; the pitch climbs a little as the ball falls. */
export function pegTick(row: number, rows: number): void {
  blip(1180 + (520 * row) / Math.max(1, rows), 0.032, 0.03, 'sine');
}

/** The ball dropping into its slot. */
export function slotKnock(): void {
  blip(300, 0.11, 0.08, 'triangle', 190);
  blip(150, 0.14, 0.05, 'sine');
}
