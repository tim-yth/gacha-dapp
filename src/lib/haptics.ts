// Haptic feedback. iOS 18+ Safari has no vibration API, but toggling a native
// <input type="checkbox" switch> plays the system haptic — it must happen
// inside a user gesture (call haptic() synchronously from the tap handler).
// Android uses navigator.vibrate. Everything else is a silent no-op.
import { uiTick } from './sound';
import { getSettings } from './settings';

export type HapticKind = 'selection' | 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error';

const VIBRATE: Record<HapticKind, number | number[]> = {
  selection: 5,
  light: 9,
  medium: 15,
  heavy: 24,
  success: [12, 70, 18],
  warning: [18, 90, 18],
  error: [22, 60, 22, 60, 22],
};

/** iOS gives one kind of tick; patterns are approximated by repeating it. */
const IOS_TICKS: Record<HapticKind, number> = {
  selection: 1,
  light: 1,
  medium: 1,
  heavy: 1,
  success: 2,
  warning: 2,
  error: 3,
};

function detectIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iP(hone|od|ad)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

const isIOS = detectIOS();
let switchLabel: HTMLLabelElement | null = null;
let lastAt = 0;

function iosTick() {
  if (typeof document === 'undefined') return;
  if (!switchLabel) {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.head.appendChild(label);
    switchLabel = label;
  }
  switchLabel.click();
}

/** Play a system-style haptic. Respects the in-app setting. */
export function haptic(kind: HapticKind = 'light'): void {
  // Taps and selections also click softly (wins, losses and errors have their own sounds).
  if (kind === 'selection' || kind === 'light' || kind === 'medium' || kind === 'heavy') uiTick(kind);
  if (!getSettings().haptics) return;
  const now = performance.now();
  // Avoid buzzing on rapid-fire selection changes (sliders, drags).
  if (kind === 'selection' && now - lastAt < 45) return;
  lastAt = now;
  try {
    if (isIOS) {
      iosTick();
      for (let i = 1; i < IOS_TICKS[kind]; i++) window.setTimeout(iosTick, i * 110);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(VIBRATE[kind]);
    }
  } catch {
    /* unsupported: ignore */
  }
}
