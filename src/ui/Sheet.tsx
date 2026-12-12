import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { animate, motionValue } from 'motion/react';
import type { AnimationPlaybackControls } from 'motion/react';
import { IconButton } from './Button';
import { clamp, fullMotionNow, rubberband } from '../lib/motion';
import { safeArea } from '../lib/viewport';
import { useDesktop } from './breakpoints';
import './sheet.css';
import { tc } from '../lib/i18n';

/* ------------------------------------------------------------------ */
/* Presenting-view push-back (iOS: the view behind a large sheet       */
/* shrinks to ~0.92 with rounded corners). The app shell binds to it.  */
/* ------------------------------------------------------------------ */

/** 0 = normal, 1 = fully pushed back. */
export const pushBack = motionValue(0);
const pushOwners = new Map<number, number>();
function setPush(id: number, p: number) {
  if (p <= 0.001) pushOwners.delete(id);
  else pushOwners.set(id, p);
  let m = 0;
  for (const v of pushOwners.values()) m = Math.max(m, v);
  pushBack.set(m);
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-pushed', m > 0.005);
}

/* Background becomes inert while any modal layer is up. */
let lockCount = 0;
export function lockBackground(on: boolean) {
  lockCount = Math.max(0, lockCount + (on ? 1 : -1));
  const app = typeof document !== 'undefined' ? document.getElementById('app') : null;
  if (!app) return;
  if (lockCount > 0) app.setAttribute('inert', '');
  else app.removeAttribute('inert');
}

/* Escape closes the topmost layer only. */
const layerStack: number[] = [];
let layerSeq = 0;
export function useTopLayer(active: boolean, onEscape: () => void) {
  const id = useMemo(() => ++layerSeq, []);
  const cb = useRef(onEscape);
  cb.current = onEscape;
  useEffect(() => {
    if (!active) return;
    layerStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || layerStack[layerStack.length - 1] !== id) return;
      e.preventDefault();
      cb.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const i = layerStack.lastIndexOf(id);
      if (i >= 0) layerStack.splice(i, 1);
    };
  }, [active, id]);
  return id;
}

/* ------------------------------------------------------------------ */

export type Detent = 'medium' | 'large' | 'fit';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Allowed heights, default ['medium', 'large']. 'fit' = content height. */
  detents?: Detent[];
  initialDetent?: Detent;
  title?: ReactNode;
  /** Accessible name when there is no visible title. */
  label?: string;
  headerLeading?: ReactNode;
  /** Defaults to a close button; pass null for none. */
  headerTrailing?: ReactNode | null;
  /** Pinned under the scroll area (action buttons). */
  footer?: ReactNode;
  /** false: no drag-to-dismiss, no scrim tap (e.g. while waiting for a signature). */
  dismissible?: boolean;
  /** Large-detent background: grouped (default) or plain. */
  surface?: 'grouped' | 'plain';
  /** Called after the exit animation. */
  onClosed?: () => void;
  children: ReactNode;
}

/** Bottom sheet with detents, drag-to-dismiss (velocity aware) and push-back.
 *  On desktop/tablet (≥ 768px) the same sheet opens as a centred dialog. */
export function Sheet(props: SheetProps) {
  const [mounted, setMounted] = useState(props.open);
  const desktop = useDesktop();
  if (props.open && !mounted) setMounted(true);
  if (!mounted || typeof document === 'undefined') return null;
  const Impl = desktop ? DialogImpl : SheetImpl;
  return createPortal(
    <Impl
      {...props}
      onExited={() => {
        setMounted(false);
        props.onClosed?.();
      }}
    />,
    document.body,
  );
}

const FLOAT = 8;

function SheetImpl({
  open,
  onClose,
  detents = ['medium', 'large'],
  initialDetent,
  title,
  label,
  headerLeading,
  headerTrailing,
  footer,
  dismissible = true,
  surface = 'grouped',
  children,
  onExited,
}: SheetProps & { onExited: () => void }) {
  const id = useMemo(() => ++layerSeq + 1000, []);
  const rootRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const chromeRef = useRef<HTMLDivElement>(null);
  const solidRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const y = useMemo(() => motionValue(100000), []);
  const anim = useRef<AnimationPlaybackControls | null>(null);
  const geo = useRef({ vh: 800, Hl: 760, ys: { large: 0, medium: 380, fit: 380 } as Record<Detent, number>, order: [] as Detent[] });
  const current = useRef<Detent>(initialDetent ?? detents[0]);
  const closing = useRef(false);
  const ready = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const detentKey = detents.join(',');

  const hasLarge = detents.includes('large');

  const measure = () => {
    const vh = window.innerHeight;
    const top = Math.max(safeArea().top, 20) + 10;
    const Hl = Math.max(200, vh - top);
    const headerH = topRef.current?.offsetHeight ?? 60;
    const footerH = footerRef.current?.offsetHeight ?? 0;
    const naturalH = headerH + (contentRef.current?.scrollHeight ?? 0) + footerH;
    const ys: Record<Detent, number> = {
      large: 0,
      medium: Math.max(0, Hl - Math.min(Hl, Math.round(vh * 0.52))),
      fit: Math.max(0, Hl - Math.min(Hl, naturalH + FLOAT)),
    };
    const order = [...detents].sort((a, b) => ys[b] - ys[a]);
    geo.current = { vh, Hl, ys, order };
  };

  const progressAt = (yv: number) => {
    const g = geo.current;
    if (!hasLarge) return 0;
    const lower = g.order.find((d) => d !== 'large');
    const yLower = lower ? g.ys[lower] : g.Hl;
    return clamp((yLower - yv) / Math.max(1, yLower), 0, 1);
  };

  const setContentFor = (yTarget: number) => {
    const p = progressAt(yTarget);
    if (bodyRef.current) bodyRef.current.style.bottom = `${yTarget + FLOAT * (1 - p)}px`;
  };

  const apply = (yv: number) => {
    const g = geo.current;
    const sheet = sheetRef.current;
    if (!sheet) return;
    sheet.style.height = `${g.Hl}px`;
    sheet.style.transform = `translate3d(0, ${yv}px, 0)`;
    const p = progressAt(yv);
    const inset = FLOAT * (1 - p);
    const chrome = chromeRef.current!;
    chrome.style.left = `${inset}px`;
    chrome.style.right = `${inset}px`;
    chrome.style.bottom = `${inset}px`;
    const rb = 47 * (1 - p);
    chrome.style.borderRadius = `38px 38px ${rb}px ${rb}px`;
    // Clip content to the same rounded shape (paint-only, no layout).
    if (bodyRef.current) bodyRef.current.style.clipPath = `inset(0px ${inset}px 0px ${inset}px round 38px 38px ${rb}px ${rb}px)`;
    if (solidRef.current) solidRef.current.style.opacity = String(p);
    const lowest = g.ys[g.order[0]];
    const vis = clamp((g.Hl + 40 - yv) / Math.max(1, g.Hl + 40 - lowest), 0, 1);
    if (scrimRef.current) scrimRef.current.style.opacity = String(vis);
    setPush(id, hasLarge ? p * vis : 0);
  };

  useEffect(() => y.on('change', apply), []); // eslint-disable-line react-hooks/exhaustive-deps

  const settle = (target: Detent | 'closed', velocity = 0) => {
    anim.current?.stop();
    const g = geo.current;
    const from = y.get();
    const ty = target === 'closed' ? g.Hl + 40 : g.ys[target];
    if (target !== 'closed') {
      current.current = target;
      if (ty <= from) setContentFor(ty); // growing: enlarge the scroll area first
    }
    const done = () => {
      if (target === 'closed') {
        setPush(id, 0);
        onExited();
      } else setContentFor(ty);
    };
    if (!fullMotionNow()) {
      if (target === 'closed') {
        const root = rootRef.current;
        const from = root ? Number(root.style.opacity || 1) : 1;
        anim.current = animate(from, 0, {
          duration: 0.2,
          onUpdate: (v: number) => {
            if (root) root.style.opacity = String(v);
          },
          onComplete: done,
        });
        return;
      }
      anim.current = animate(y, ty, { type: 'tween', duration: 0.18, ease: 'easeOut', onComplete: done });
      return;
    }
    anim.current = animate(y, ty, { type: 'spring', visualDuration: 0.45, bounce: 0, velocity, onComplete: done });
  };

  const requestClose = (velocity = 0) => {
    if (closing.current) return;
    closing.current = true;
    settle('closed', velocity);
    onCloseRef.current();
  };

  // Mount: measure, place offscreen, animate in.
  useLayoutEffect(() => {
    measure();
    const g = geo.current;
    const target = current.current && detents.includes(current.current) ? current.current : g.order[0];
    current.current = target;
    if (fullMotionNow()) {
      y.set(g.Hl + 40);
      apply(g.Hl + 40);
    } else {
      y.set(g.ys[target]);
      apply(g.ys[target]);
      const root = rootRef.current;
      if (root) {
        root.style.opacity = '0';
        animate(0, 1, { duration: 0.2, onUpdate: (v: number) => (root.style.opacity = String(v)) });
      }
    }
    setContentFor(g.ys[target]);
    ready.current = true;
    requestAnimationFrame(() => settle(target));
    lockBackground(true);
    const prevFocus = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => sheetRef.current?.focus({ preventScroll: true }));
    return () => {
      lockBackground(false);
      setPush(id, 0);
      anim.current?.stop();
      prevFocus?.focus?.({ preventScroll: true });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Parent closed us.
  useEffect(() => {
    if (!open && !closing.current) {
      closing.current = true;
      settle('closed');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-measure on viewport or content size changes.
  useEffect(() => {
    let raf = 0;
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (closing.current) return;
        const before = geo.current.ys[current.current];
        measure();
        const after = geo.current.ys[current.current];
        if (anim.current?.state === 'running' && Math.abs(before - after) < 1) return;
        if (Math.abs(before - after) >= 1) settle(current.current);
        else apply(y.get());
      });
    };
    window.addEventListener('resize', onResize);
    const ro = new ResizeObserver(onResize);
    if (contentRef.current) ro.observe(contentRef.current);
    if (footerRef.current) ro.observe(footerRef.current);
    return () => {
      window.removeEventListener('resize', onResize);
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [detentKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useTopLayer(open, () => {
    if (dismissible) requestClose();
  });

  /* ---- dragging ---- */
  const drag = useRef<{ startY: number; y0: number; lastY: number; lastT: number; v: number } | null>(null);
  const begin = (clientY: number, t: number) => {
    anim.current?.stop();
    drag.current = { startY: clientY, y0: y.get(), lastY: clientY, lastT: t, v: 0 };
  };
  const move = (clientY: number, t: number) => {
    const d = drag.current;
    if (!d) return;
    const g = geo.current;
    let ny = d.y0 + (clientY - d.startY);
    const topY = g.ys[g.order[g.order.length - 1]];
    const lowY = g.ys[g.order[0]];
    if (ny < topY) ny = topY - rubberband(topY - ny, g.vh * 0.5);
    if (!dismissible && ny > lowY) ny = lowY + rubberband(ny - lowY, g.vh * 0.5);
    const dt = Math.max(1, t - d.lastT);
    const inst = ((clientY - d.lastY) / dt) * 1000;
    d.v = d.v * 0.3 + inst * 0.7;
    d.lastY = clientY;
    d.lastT = t;
    y.set(ny);
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const g = geo.current;
    const cur = y.get();
    const v = performance.now() - d.lastT > 80 ? 0 : d.v; // finger rested: no flick
    const proj = cur + v * 0.2;
    const lowY = g.ys[g.order[0]];
    if (dismissible && (proj > lowY + (g.Hl - lowY) * 0.45 || (v > 1100 && cur > lowY - 10))) {
      requestClose(v);
      return;
    }
    let best = g.order[0];
    let bestD = Infinity;
    for (const det of g.order) {
      const dd = Math.abs(g.ys[det] - proj);
      if (dd < bestD) {
        bestD = dd;
        best = det;
      }
    }
    settle(best, v);
  };

  // Content: take over vertical touches at the edges (pull down at top, pull up to grow).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let mode: 'idle' | 'sheet' | 'scroll' = 'idle';
    let x0 = 0;
    let y0 = 0;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        mode = 'scroll';
        return;
      }
      mode = 'idle';
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (mode === 'scroll' || closing.current) return;
      const t = e.touches[0];
      if (mode === 'idle') {
        const dx = t.clientX - x0;
        const dy = t.clientY - y0;
        if (dx === 0 && dy === 0) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          mode = 'scroll';
          return;
        }
        const g = geo.current;
        const topY = g.ys[g.order[g.order.length - 1]];
        const canGrow = y.get() > topY + 1;
        const atTop = el.scrollTop <= 0;
        if ((dy > 0 && atTop) || (dy < 0 && canGrow)) {
          mode = 'sheet';
          begin(y0, e.timeStamp);
        } else {
          mode = 'scroll';
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      move(t.clientY, e.timeStamp);
    };
    const onEnd = () => {
      if (mode === 'sheet') end();
      mode = 'idle';
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const trailing =
    headerTrailing === undefined ? <IconButton icon="xmark" label={tc('關閉', 'close')} size="regular" onClick={() => requestClose()} /> : headerTrailing;
  const showHeader = title != null || headerLeading != null || trailing != null;

  return (
    <div ref={rootRef} className="sheet-root">
      <div
        ref={scrimRef}
        className="sheet-scrim"
        onClick={() => {
          if (dismissible) requestClose();
        }}
      />
      <div
        ref={sheetRef}
        className="sheet in-glass"
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : label}
        tabIndex={-1}
        data-surface={surface}
        data-has-footer={footer ? '' : undefined}
      >
        <div ref={chromeRef} className="sheet-chrome">
          <div ref={solidRef} className="sheet-solid" />
        </div>
        <div ref={bodyRef} className="sheet-body">
          <div
            ref={topRef}
            className="sheet-top"
            onPointerDown={(e) => {
              if (e.button !== 0 || (e.target as Element).closest('button')) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              begin(e.clientY, e.timeStamp);
            }}
            onPointerMove={(e) => {
              if (drag.current) move(e.clientY, e.timeStamp);
            }}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <div className="sheet-grabber" aria-hidden="true" />
            {showHeader ? (
              <div className="sheet-header">
                <div>{headerLeading}</div>
                <div className="sheet-title">{title}</div>
                <div>{trailing}</div>
              </div>
            ) : (
              <div style={{ height: 14 }} />
            )}
          </div>
          <div ref={scrollRef} className="sheet-scroll">
            <div ref={contentRef} className="sheet-content">
              {children}
            </div>
          </div>
          <div ref={footerRef} className="sheet-footer">
            {footer}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Desktop / tablet: the sheet as a centred dialog (iPadOS form sheet). */
/* Scrim click and Esc close it (unless not dismissible); no push-back. */
/* ------------------------------------------------------------------ */

const DIALOG_IN = { type: 'spring' as const, visualDuration: 0.36, bounce: 0.1, opacity: { duration: 0.16 } };

function DialogImpl({
  open,
  onClose,
  title,
  label,
  headerLeading,
  headerTrailing,
  footer,
  dismissible = true,
  surface = 'grouped',
  children,
  onExited,
}: SheetProps & { onExited: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const anims = useRef<AnimationPlaybackControls[]>([]);
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const exitedRef = useRef(onExited);
  exitedRef.current = onExited;

  const run = (show: boolean) => {
    const box = boxRef.current;
    const scrim = scrimRef.current;
    if (!box || !scrim) return;
    anims.current.forEach((a) => a.stop());
    const full = fullMotionNow();
    const a1 = animate(scrim, { opacity: show ? 1 : 0 }, { duration: show ? 0.22 : 0.16, ease: 'easeOut' });
    const a2 = full
      ? animate(box, show ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.97, y: 6 }, show ? DIALOG_IN : { duration: 0.16, ease: 'easeIn' })
      : animate(box, { opacity: show ? 1 : 0 }, { duration: 0.18 });
    anims.current = [a1, a2];
    if (!show) void a2.then(() => exitedRef.current());
  };

  const requestClose = () => {
    if (closing.current) return;
    closing.current = true;
    run(false);
    onCloseRef.current();
  };

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box) {
      box.style.opacity = '0';
      if (fullMotionNow()) box.style.transform = 'translateY(14px) scale(0.94)';
    }
    const raf = requestAnimationFrame(() => run(true));
    lockBackground(true);
    const prevFocus = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => box?.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(raf);
      lockBackground(false);
      anims.current.forEach((a) => a.stop());
      prevFocus?.focus?.({ preventScroll: true });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Parent closed us.
  useEffect(() => {
    if (!open && !closing.current) {
      closing.current = true;
      run(false);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useTopLayer(open, () => {
    if (dismissible) requestClose();
  });

  const trailing =
    headerTrailing === undefined ? <IconButton icon="xmark" label={tc('關閉', 'close')} size="regular" onClick={() => requestClose()} /> : headerTrailing;
  const showHeader = title != null || headerLeading != null || trailing != null;

  return (
    <div className="sheet-root" data-dialog="">
      <div
        ref={scrimRef}
        className="sheet-scrim"
        onClick={() => {
          if (dismissible) requestClose();
        }}
      />
      <div
        ref={boxRef}
        className="dialog in-glass"
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : label}
        tabIndex={-1}
        data-surface={surface}
        data-has-footer={footer ? '' : undefined}
      >
        {showHeader ? (
          <div className="sheet-header">
            <div>{headerLeading}</div>
            <div className="sheet-title">{title}</div>
            <div>{trailing}</div>
          </div>
        ) : (
          <div style={{ height: 18 }} />
        )}
        <div className="sheet-scroll">
          <div className="sheet-content">{children}</div>
        </div>
        <div className="sheet-footer">{footer}</div>
      </div>
    </div>
  );
}
