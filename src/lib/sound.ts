// 音效：Web Audio 合成，無外部音檔。所有遊戲共用，靜音開關在「我的」頁。
// 參考 Stake Originals 的節奏：短、清脆、不搶戲；輸贏用不同音高區分。

let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(v: boolean) { muted = v; }
export function isMuted() { return muted; }

function createCtx(): AudioContext | null {
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    return ctx;
  } catch { return null; }
}

function ac(): AudioContext | null {
  if (muted) return null;
  const c = createCtx();
  if (c && c.state !== 'running') void c.resume().catch(() => {});
  return c;
}

/** The app's single AudioContext (games must not create their own: iOS only unlocks this one). */
export function sharedAudioContext(): AudioContext | null {
  const c = createCtx();
  if (c && c.state !== 'running') void c.resume().catch(() => {});
  return c;
}

/**
 * Browsers (iOS Safari strictly) only let audio start inside a user gesture, but
 * most game sounds play after a server reply. Start/resume the context on every
 * tap while it isn't running (first tap, and again after a call or app switch
 * interrupted it), priming it with one silent frame the way iOS expects.
 */
export function installAudioUnlock(): void {
  if (typeof window === 'undefined') return;
  const unlock = () => {
    const c = createCtx();
    if (!c || c.state === 'running') return;
    void c.resume().catch(() => {});
    try {
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, 22050);
      src.connect(c.destination);
      src.start(0);
    } catch { /* ignore */ }
  };
  for (const ev of ['pointerdown', 'touchend', 'keydown'] as const) {
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  }
}

let lastTickAt = 0;

/** Soft tap sound for UI controls, played alongside the matching haptic. */
export function uiTick(kind: 'selection' | 'light' | 'medium' | 'heavy'): void {
  const now = performance.now();
  if (now - lastTickAt < 45) return;
  lastTickAt = now;
  if (kind === 'selection') tone(1400, 0.025, 'sine', 0.035);
  else tone(kind === 'light' ? 880 : 620, 0.045, 'sine', kind === 'heavy' ? 0.08 : 0.055);
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slideTo?: number) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise(dur: number, vol: number, when = 0, lowpass = 1200) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + when;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = lowpass;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t0);
}

export type SfxName =
  | 'click' | 'deal' | 'flip' | 'win' | 'lose' | 'push'
  | 'tear' | 'reveal' | 'rare'
  | 'rocket' | 'cashout' | 'crash'
  | 'dice' | 'ping' | 'gem' | 'mine' | 'coin';

export function sfx(name: SfxName) {
  switch (name) {
    case 'click': tone(660, 0.06, 'sine', 0.08); break;
    case 'deal': noise(0.12, 0.12, 0, 2400); tone(320, 0.08, 'triangle', 0.05); break;
    case 'flip': noise(0.09, 0.1, 0, 3200); break;
    case 'win': tone(523, 0.12, 'sine', 0.12); tone(659, 0.12, 'sine', 0.12, 0.09); tone(784, 0.22, 'sine', 0.14, 0.18); break;
    case 'lose': tone(220, 0.18, 'sawtooth', 0.05, 0, 160); break;
    case 'push': tone(440, 0.1, 'sine', 0.08); tone(440, 0.1, 'sine', 0.08, 0.1); break;
    case 'tear': noise(0.22, 0.16, 0, 1800); break;
    case 'reveal': tone(392, 0.14, 'sine', 0.1); tone(523, 0.2, 'sine', 0.12, 0.1); break;
    case 'rare': tone(523, 0.15, 'sine', 0.12); tone(659, 0.15, 'sine', 0.12, 0.1); tone(784, 0.15, 'sine', 0.12, 0.2); tone(1047, 0.35, 'sine', 0.14, 0.3); break;
    case 'rocket': noise(0.5, 0.1, 0, 900); tone(120, 0.5, 'sawtooth', 0.04, 0, 320); break;
    case 'cashout': tone(784, 0.1, 'sine', 0.12); tone(1047, 0.25, 'sine', 0.13, 0.08); break;
    case 'crash': noise(0.4, 0.2, 0, 500); tone(180, 0.4, 'sawtooth', 0.08, 0, 60); break;
    case 'dice': noise(0.08, 0.12, 0, 3000); noise(0.08, 0.12, 0.12, 3000); noise(0.1, 0.12, 0.24, 3000); break;
    case 'ping': tone(880, 0.09, 'sine', 0.09); tone(1175, 0.12, 'sine', 0.07, 0.05); break;
    case 'gem': tone(988, 0.12, 'sine', 0.1); tone(1319, 0.18, 'sine', 0.08, 0.07); break;
    case 'mine': noise(0.35, 0.22, 0, 400); tone(90, 0.35, 'sine', 0.14, 0, 45); break;
    case 'coin': tone(988, 0.08, 'sine', 0.1); tone(1319, 0.14, 'sine', 0.1, 0.06); break;
  }
}
