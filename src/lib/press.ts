// Global press feedback. Any element with a `data-press` attribute gets a
// `data-pressed` attribute while a finger/mouse is down on it (CSS in
// index.css scales it). One delegated listener, no React re-renders.
// Movement over ~10px or a scroll cancels the pressed look, like UIKit.

let current: Element | null = null;
let startX = 0;
let startY = 0;
let releaseTimer = 0;

function release() {
  if (!current) return;
  const el = current;
  current = null;
  window.clearTimeout(releaseTimer);
  el.removeAttribute('data-pressed');
}

function isDisabled(el: Element): boolean {
  return (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';
}

export function installPressFeedback(): void {
  if (typeof document === 'undefined' || (window as unknown as { __pressInstalled?: boolean }).__pressInstalled) return;
  (window as unknown as { __pressInstalled?: boolean }).__pressInstalled = true;

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      const el = (e.target as Element | null)?.closest?.('[data-press]');
      release();
      if (!el || isDisabled(el)) return;
      current = el;
      startX = e.clientX;
      startY = e.clientY;
      el.setAttribute('data-pressed', '');
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (!current) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) release();
    },
    { capture: true, passive: true },
  );
  const end = () => {
    if (!current) return;
    // Keep the pressed state a beat so quick taps still show feedback.
    const el = current;
    window.clearTimeout(releaseTimer);
    releaseTimer = window.setTimeout(() => {
      if (current === el) release();
    }, 70);
  };
  document.addEventListener('pointerup', end, { capture: true, passive: true });
  document.addEventListener('pointercancel', release, { capture: true, passive: true });
  window.addEventListener('scroll', release, { capture: true, passive: true });
  window.addEventListener('blur', release);
  // Make :active work on iOS for third-party markup as well.
  document.addEventListener('touchstart', () => {}, { passive: true });
}
