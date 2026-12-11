import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Button } from './Button';
import { Icon } from './icons';
import type { IconName } from './icons';
import { lockBackground, useTopLayer } from './Sheet';
import { useFullMotion } from '../lib/motion';
import { safeArea, isStandalone } from '../lib/viewport';
import './sheet.css';
import './display.css';
import { t } from '../lib/i18n';

/* ------------------------------------------------------------------ */
/* Tiny external store helper                                          */
/* ------------------------------------------------------------------ */

function createStore<T>(initial: T) {
  let value = initial;
  const ls = new Set<() => void>();
  return {
    get: () => value,
    set: (v: T) => {
      value = v;
      ls.forEach((l) => l());
    },
    subscribe: (l: () => void) => {
      ls.add(l);
      return () => {
        ls.delete(l);
      };
    },
  };
}

/* ------------------------------------------------------------------ */
/* Alert                                                               */
/* ------------------------------------------------------------------ */

export interface AlertAction<T = string> {
  label: string;
  value: T;
  /** primary = tinted (preferred action), cancel = plain glass, destructive = red text. */
  tone?: 'primary' | 'cancel' | 'destructive';
}

export interface AlertOptions<T = string> {
  title: ReactNode;
  message?: ReactNode;
  actions?: AlertAction<T>[];
}

interface AlertEntry {
  id: number;
  opts: AlertOptions<unknown>;
  resolve: (v: unknown) => void;
}

const alerts = createStore<AlertEntry[]>([]);
let alertSeq = 0;

/** Show a centred alert; resolves with the chosen action's value (undefined on Escape). */
export function showAlert<T = string>(opts: AlertOptions<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    const entry: AlertEntry = { id: ++alertSeq, opts: opts as AlertOptions<unknown>, resolve: resolve as (v: unknown) => void };
    alerts.set([...alerts.get(), entry]);
  });
}

function closeAlert(id: number, value: unknown) {
  const list = alerts.get();
  const e = list.find((x) => x.id === id);
  if (!e) return;
  alerts.set(list.filter((x) => x.id !== id));
  e.resolve(value);
}

export function AlertHost() {
  const list = useSyncExternalStore(alerts.subscribe, alerts.get, alerts.get);
  const top = list[list.length - 1];
  const full = useFullMotion();
  useEffect(() => {
    if (!top) return;
    lockBackground(true);
    return () => lockBackground(false);
  }, [top]);
  useTopLayer(!!top, () => top && closeAlert(top.id, undefined));
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {top ? (
        <motion.div key={top.id} className="alert-root" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <div className="alert-scrim" />
          <motion.div
            className="alert glass glass-strong in-glass"
            role="alertdialog"
            tabIndex={-1}
            aria-modal="true"
            aria-labelledby={`alert-t-${top.id}`}
            initial={full ? { scale: 1.12, opacity: 0 } : { opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={full ? { scale: 0.96, opacity: 0 } : { opacity: 0 }}
            transition={full ? { type: 'spring', visualDuration: 0.32, bounce: 0.12 } : { duration: 0.18 }}
          >
            <div className="alert-title" id={`alert-t-${top.id}`}>
              {top.opts.title}
            </div>
            {top.opts.message ? <div className="alert-message">{top.opts.message}</div> : null}
            <AlertButtons entry={top} />
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

function AlertButtons({ entry }: { entry: AlertEntry }) {
  const actions = entry.opts.actions?.length ? entry.opts.actions : [{ label: t('好'), value: 'ok', tone: 'primary' as const }];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Focus the dialog itself (no focus ring on a touch screen); Tab reaches the buttons.
    ref.current?.closest<HTMLElement>('[role="alertdialog"]')?.focus({ preventScroll: true });
  }, []);
  const stack = actions.length > 2 || actions.some((a) => a.label.length > 6);
  return (
    <div ref={ref} className="alert-actions" data-stack={stack ? '' : undefined}>
      {actions.map((a) => (
        <Button
          key={a.label}
          tone={a.tone === 'primary' ? 'primary' : 'secondary'}
          style={a.tone === 'destructive' ? { color: 'var(--loss)' } : undefined}
          onClick={() => closeAlert(entry.id, a.value)}
          full
        >
          {a.label}
        </Button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dynamic Island banner                                               */
/* ------------------------------------------------------------------ */

export interface BannerOptions {
  title: string;
  subtitle?: string;
  /** Colours the title: win green, loss/error red. */
  tone?: 'neutral' | 'win' | 'loss' | 'error';
  icon?: IconName;
  /** Icon tile colour (CSS). */
  iconColor?: string;
  /** Small image (card art) instead of an icon. */
  image?: string;
  /** Right-hand value, e.g. '2.35x'. */
  trailing?: string;
  /** ms before it folds back. Default 2500. */
  duration?: number;
  onPress?: () => void;
}

interface BannerEntry extends BannerOptions {
  id: number;
}

const banners = createStore<BannerEntry | null>(null);
let bannerSeq = 0;

/** Expand a Dynamic-Island-style banner from the top centre. */
export function showBanner(opts: BannerOptions): void {
  banners.set({ ...opts, id: ++bannerSeq });
}

export function hideBanner(): void {
  banners.set(null);
}

const ISLAND = { w: 126, h: 37 };

export function BannerHost() {
  const cur = useSyncExternalStore(banners.subscribe, banners.get, banners.get);
  const full = useFullMotion();
  const [geo, setGeo] = useState({ top: 8, fromIsland: false, width: 360 });
  const drag = useRef<{ y0: number; moved: boolean } | null>(null);

  useEffect(() => {
    const measure = () => {
      const s = safeArea();
      const fromIsland = isStandalone() && s.top >= 47;
      setGeo({
        top: fromIsland ? 11 : s.top + 8,
        fromIsland,
        width: Math.min(window.innerWidth - 24, 380),
      });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  useEffect(() => {
    if (!cur) return;
    const t = window.setTimeout(() => {
      if (banners.get()?.id === cur.id) banners.set(null);
    }, cur.duration ?? 2500);
    return () => window.clearTimeout(t);
  }, [cur]);

  const h = cur?.subtitle ? 68 : 54;
  const spring = { type: 'spring' as const, visualDuration: 0.5, bounce: 0.28 };
  const collapse = { type: 'spring' as const, visualDuration: 0.38, bounce: 0.1 };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="island-layer" style={{ ['--island-top' as string]: `${geo.top}px` }}>
      <div className="sr-only" role="status" aria-live="polite">
        {cur ? (cur.subtitle ? t('{title}，{subtitle}', { title: cur.title, subtitle: cur.subtitle }) : cur.title) : ''}
      </div>
      <AnimatePresence>
        {cur ? (
          <motion.div
            key="island"
            className="island"
            initial={
              full
                ? { width: ISLAND.w, height: ISLAND.h, borderRadius: ISLAND.h / 2, opacity: geo.fromIsland ? 1 : 0, y: 0 }
                : { width: geo.width, height: h, borderRadius: 30, opacity: 0, y: 0 }
            }
            animate={{ width: geo.width, height: h, borderRadius: h >= 60 ? 34 : 27, opacity: 1, y: 0 }}
            exit={
              full
                ? {
                    width: ISLAND.w,
                    height: ISLAND.h,
                    borderRadius: ISLAND.h / 2,
                    opacity: geo.fromIsland ? 1 : 0,
                    transition: { ...collapse, opacity: { delay: 0.2, duration: 0.16 } },
                  }
                : { opacity: 0, transition: { duration: 0.2 } }
            }
            transition={full ? { ...spring, opacity: { duration: 0.12 } } : { duration: 0.2 }}
            onPointerDown={(e) => {
              drag.current = { y0: e.clientY, moved: false };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d && e.clientY - d.y0 < -14) {
                d.moved = true;
                drag.current = null;
                banners.set(null);
              }
            }}
            onPointerUp={() => {
              const d = drag.current;
              drag.current = null;
              if (!d || d.moved) return;
              cur.onPress?.();
              banners.set(null);
            }}
          >
            <AnimatePresence initial={true} mode="popLayout">
              <motion.div
                key={cur.id}
                className="island-content"
                initial={{ opacity: 0, filter: full ? 'blur(6px)' : 'none', scale: full ? 0.92 : 1 }}
                animate={{ opacity: 1, filter: 'blur(0px)', scale: 1, transition: { delay: full ? 0.08 : 0, duration: 0.22 } }}
                exit={{ opacity: 0, filter: full ? 'blur(4px)' : 'none', transition: { duration: 0.12 } }}
              >
                {cur.image ? (
                  <span className="island-lead">
                    <img src={cur.image} alt="" draggable={false} />
                  </span>
                ) : cur.icon ? (
                  <span className="island-lead" style={cur.iconColor ? { background: cur.iconColor } : undefined}>
                    <Icon name={cur.icon} size={22} weight={2} />
                  </span>
                ) : null}
                <span className="island-text">
                  <span className="island-title" data-tone={cur.tone}>
                    {cur.title}
                  </span>
                  {cur.subtitle ? <span className="island-sub">{cur.subtitle}</span> : null}
                </span>
                {cur.trailing ? (
                  <span className="island-trail" style={{ color: cur.tone === 'win' ? 'var(--win)' : undefined }}>
                    {cur.trailing}
                  </span>
                ) : null}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
