// 氣球開箱 local sounds: a soft air puff per pump stroke and the balloon pop.
// Web Audio synthesis like src/lib/sound.ts; silent when the app is muted.
import { isMuted } from '../../lib/sound';

let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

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

function noise(c: AudioContext): AudioBuffer {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    const len = Math.floor(c.sampleRate * 0.6);
    noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** Call inside the tap handler so the audio context may start on iOS. */
export function primePumpAudio() {
  ac();
}

/** Soft air puff; `level` 0–1 raises the pitch as the balloon fills. */
export function puffSound(level: number) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.6;
  bp.frequency.setValueAtTime(520 + 700 * level, t0);
  bp.frequency.exponentialRampToValueAtTime(980 + 1300 * level, t0 + 0.13);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(0.07, t0 + 0.035);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
  src.connect(bp).connect(g).connect(c.destination);
  src.start(t0, Math.random() * 0.3);
  src.stop(t0 + 0.2);
}

/** Balloon pop: a sharp crack plus a low thump. */
export function popSound() {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 900;
  const g = c.createGain();
  g.gain.setValueAtTime(0.32, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
  src.connect(hp).connect(g).connect(c.destination);
  src.start(t0);
  src.stop(t0 + 0.12);

  const o = c.createOscillator();
  const og = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(160, t0);
  o.frequency.exponentialRampToValueAtTime(48, t0 + 0.16);
  og.gain.setValueAtTime(0, t0);
  og.gain.linearRampToValueAtTime(0.24, t0 + 0.006);
  og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
  o.connect(og).connect(c.destination);
  o.start(t0);
  o.stop(t0 + 0.24);
}
