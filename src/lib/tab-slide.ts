// Press-and-slide for the floating tab bar, the way the iOS 26 tab bar works.
//
// A tap is left to the buttons (the lens springs over by its CSS transition). Pressing and
// sliding picks the lens up: it tracks the finger one-to-one, written straight onto the lens
// every frame (no easing lag, and only the lens is restyled), lifts into a larger piece of glass
// that stretches with speed (--sx/--sy, read by the lens's ::before/::after), gives a little past
// either end, ticks at each tab, and the tab under it is marked [data-over] so it takes the tint.
// Letting go springs it into the tab under the finger (the CSS transition again) and opens that
// tab a frame later, so drawing the new page doesn't hold the lens up. Grabbing it again while it
// springs catches it where it is.
//
// Only pointer events and inline styles; no React state changes while the finger moves.

export interface TabSlideOptions {
  /** The tab buttons, in order. */
  items: () => HTMLElement[];
  /** Index of the selected tab, or -1. */
  activeIndex: () => number;
  /** Open the tab at this index (called a frame after the finger lets go). */
  select: (index: number) => void;
  /** A haptic tick. Called from inside the finger's move (iOS only plays it within the gesture). */
  tick: () => void;
  /** True when motion should be kept calm: no lift, stretch or catch-up. */
  reduced?: () => boolean;
  /** The custom property that places the lens in slots (set on the bar; default --lens-x). */
  slotVar?: string;
  /** True once the bar shows this tab as selected (default: the bar's slot property says so). */
  shows?: (index: number) => boolean;
}

interface Slide {
  id: number;
  x0: number;
  y0: number;
  top: number;
  height: number;
  left: number;
  pad: number;
  count: number;
  slot: number;
  active: number;
  tickAt: number;
  over: number;
  sliding: boolean;
  fingerX: number;
  x: number;
  px: number;
  v: number;
  lift: number;
  t: number;
  caught: boolean;
  calm: boolean;
  lastTransform: string;
  lastSx: string;
  lastSy: string;
}

const DRAG_START_PX = 6;

export function attachTabSlide(bar: HTMLElement, lens: HTMLElement, opts: TabSlideOptions): () => void {
  const slotVar = opts.slotVar ?? '--lens-x';
  let slide: Slide | null = null;
  let frameId = 0;
  // After a slide the finger's own click (if the browser sends one) must not open the tab the
  // slide started on; the next press clears this.
  let swallowUntil = 0;
  let disposed = false;

  const setOver = (index: number) => {
    opts.items().forEach((item, i) => {
      if (i === index) item.setAttribute('data-over', '');
      else item.removeAttribute('data-over');
    });
  };
  const endLook = () => {
    bar.removeAttribute('data-sliding');
    setOver(-1);
  };
  const clearLens = () => {
    lens.style.removeProperty('transform');
    lens.style.removeProperty('--sx');
    lens.style.removeProperty('--sy');
    lens.removeAttribute('data-lifted');
  };

  // Lens offset (px from the first tab's slot) for a finger at clientX, with a little give past
  // either end.
  const lensGoal = (s: Slide, clientX: number) => {
    const max = (s.count - 1) * s.slot;
    const x = clientX - s.left - s.pad - s.slot / 2;
    if (x < 0) return -Math.min(14, -x * 0.25);
    if (x > max) return max + Math.min(14, (x - max) * 0.25);
    return x;
  };
  const slotOf = (s: Slide, x: number) => Math.min(s.count - 1, Math.max(0, Math.round(x / s.slot)));
  const lensNow = (s: Slide) => {
    try {
      return new DOMMatrixReadOnly(getComputedStyle(lens).transform).m41;
    } catch {
      return Math.max(0, s.active) * s.slot;
    }
  };

  const render = (now: number) => {
    frameId = 0;
    const s = slide;
    if (!s || !s.sliding || disposed) return;
    const dt = s.t ? Math.min(48, Math.max(1, now - s.t)) : 16;
    s.t = now;
    const goal = lensGoal(s, s.fingerX);
    if (s.caught || s.calm) s.x = goal;
    else {
      // from where it was picked up, it catches the finger in a few frames, then stays on it
      s.x += (goal - s.x) * (1 - Math.exp(-dt / 40));
      if (Math.abs(goal - s.x) < 1) {
        s.x = goal;
        s.caught = true;
      }
    }
    s.v += ((s.x - s.px) / dt - s.v) * 0.35;
    s.px = s.x;
    s.lift = Math.min(1, s.lift + dt / 200);
    const grow = s.calm ? 1 : 1 + 0.12 * (1 - Math.pow(1 - s.lift, 3));
    const stretch = s.calm ? 0 : Math.min(0.2, Math.abs(s.v) * 0.09);
    const transform = `translate3d(${s.x.toFixed(1)}px, 0, 0)`;
    const sx = (grow * (1 + stretch)).toFixed(3);
    const sy = (grow * (1 - stretch * 0.4)).toFixed(3);
    if (transform !== s.lastTransform) lens.style.transform = s.lastTransform = transform;
    if (sx !== s.lastSx) lens.style.setProperty('--sx', (s.lastSx = sx));
    if (sy !== s.lastSy) lens.style.setProperty('--sy', (s.lastSy = sy));
    const over = slotOf(s, s.x);
    if (over !== s.over) {
      s.over = over;
      setOver(over);
    }
    frameId = requestAnimationFrame(render);
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return;
    swallowUntil = 0;
    const rect = bar.getBoundingClientRect();
    const count = opts.items().length;
    if (!count) return;
    const pad = parseFloat(getComputedStyle(bar).paddingLeft) || 0;
    const active = opts.activeIndex();
    slide = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      top: rect.top,
      height: rect.height,
      left: rect.left,
      pad,
      count,
      slot: (rect.width - 2 * pad) / count,
      active,
      tickAt: active,
      over: -1,
      sliding: false,
      fingerX: e.clientX,
      x: 0,
      px: 0,
      v: 0,
      lift: 0,
      t: 0,
      caught: false,
      calm: !!opts.reduced?.(),
      lastTransform: '',
      lastSx: '',
      lastSy: '',
    };
  };

  const cancel = () => {
    const s = slide;
    if (!s) return;
    slide = null;
    if (frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
    if (!s.sliding) return;
    lens.style.removeProperty(slotVar);
    clearLens();
    endLook();
  };

  const onMove = (e: PointerEvent) => {
    const s = slide;
    if (!s || s.id !== e.pointerId) return;
    // no button held any more (a release the page never heard, e.g. under a context menu)
    if (!(e.buttons & 1)) {
      cancel();
      return;
    }
    if (!s.sliding) {
      const dx = Math.abs(e.clientX - s.x0);
      const dy = Math.abs(e.clientY - s.y0);
      if (dx < DRAG_START_PX && dy < DRAG_START_PX) return;
      // a thumb moving up or down isn't picking a tab
      if (dy > dx) {
        slide = null;
        return;
      }
      s.sliding = true;
      try {
        bar.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is gone */
      }
      // pick the lens up where it is now, even halfway through a spring
      s.x = s.px = lensNow(s);
      s.lastTransform = `translate3d(${s.x.toFixed(1)}px, 0, 0)`;
      lens.style.transform = s.lastTransform;
      lens.setAttribute('data-lifted', '');
      bar.setAttribute('data-sliding', '');
    }
    s.fingerX = e.clientX;
    const near = slotOf(s, lensGoal(s, e.clientX));
    if (near !== s.tickAt) {
      s.tickAt = near;
      opts.tick();
    }
    if (!frameId) frameId = requestAnimationFrame(render);
  };

  const finish = (e: PointerEvent, open: boolean) => {
    const s = slide;
    if (!s || s.id !== e.pointerId) return;
    slide = null;
    if (frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
    if (!s.sliding) return;
    swallowUntil = Date.now() + 400;
    const near = slotOf(s, lensGoal(s, e.clientX));
    // let go well above the bar: the slide is called off
    const switching = open && e.clientY >= s.top - s.height && near !== s.active;
    // Let go: the lens leaves the finger and springs into its slot (the CSS transition), shrinking
    // back as it lands.
    if (switching) lens.style.setProperty(slotVar, String(near));
    else lens.style.removeProperty(slotVar);
    clearLens();
    if (!switching) {
      endLook();
      return;
    }
    requestAnimationFrame(() =>
      window.setTimeout(() => {
        if (disposed) return;
        opts.select(near);
        // hand the lens back to the bar once the new tab is drawn (the bar's slot then matches)
        let frames = 0;
        const settle = () => {
          if (disposed || (slide && slide.sliding)) return;
          const shown = opts.shows ? opts.shows(near) : bar.style.getPropertyValue(slotVar).trim() === String(near);
          if (shown || ++frames > 12) {
            lens.style.removeProperty(slotVar);
            endLook();
          } else requestAnimationFrame(settle);
        };
        requestAnimationFrame(settle);
      }, 0),
    );
  };

  const onUp = (e: PointerEvent) => finish(e, true);
  const onCancel = (e: PointerEvent) => finish(e, false);
  const onClickCapture = (e: MouseEvent) => {
    if (!e.isTrusted || Date.now() > swallowUntil) return;
    swallowUntil = 0;
    e.stopPropagation();
    e.preventDefault();
  };

  bar.addEventListener('pointerdown', onDown);
  bar.addEventListener('pointermove', onMove);
  bar.addEventListener('contextmenu', cancel);
  bar.addEventListener('click', onClickCapture, true);
  // On the window, so a mouse released outside the bar still ends the press.
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);

  return () => {
    disposed = true;
    cancel();
    bar.removeEventListener('pointerdown', onDown);
    bar.removeEventListener('pointermove', onMove);
    bar.removeEventListener('contextmenu', cancel);
    bar.removeEventListener('click', onClickCapture, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
  };
}
