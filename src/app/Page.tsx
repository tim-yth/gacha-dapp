// Page layout: inline glass nav bar (scroll-edge effect) + optional large title
// that collapses into the bar on scroll. Every routed page renders one.
import { createContext, useContext, useEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { IconButton } from '../ui/Button';
import { back } from './nav';
import { t } from '../lib/i18n';

export interface ScreenInfo {
  /** Index in its tab stack (0 = tab root). */
  depth: number;
  tab: string;
  /** Tab bar is showing over this screen. */
  tabbar: boolean;
  /** Register a "scroll to top" handler (re-tapping the selected tab). */
  onScrollTop: (fn: () => void) => () => void;
}

export const ScreenContext = createContext<ScreenInfo>({ depth: 0, tab: 'home', tabbar: true, onScrollTop: () => () => {} });

export function useScreen(): ScreenInfo {
  return useContext(ScreenContext);
}

export interface PageProps {
  title: string;
  /** Large title that collapses into the bar on scroll. */
  large?: boolean;
  /** Shown centered in place of the large title text (the home page's brand on phones). */
  centerTitle?: ReactNode;
  /** Small line above the large title (e.g. today's date). */
  eyebrow?: ReactNode;
  /** Right of the large title (account avatar). */
  accessory?: ReactNode;
  /** Right side of the inline bar. */
  barTrailing?: ReactNode;
  /** Hide the back button even when pushed. */
  noBack?: boolean;
  children: ReactNode;
  className?: string;
  contentStyle?: CSSProperties;
  /** Content that sits outside the scroll view (bottom bars, overlays). */
  overlay?: ReactNode;
  /** Desktop column: 'wide' (default, up to ~1280px) or 'reading' (~760px, settings-style pages). */
  width?: 'wide' | 'reading';
}

export function Page({ title, large, centerTitle, eyebrow, accessory, barTrailing, noBack, children, className, contentStyle, overlay, width }: PageProps) {
  const screen = useScreen();
  const ref = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pushed = screen.depth > 0;
  const showBack = pushed && !noBack;

  useEffect(() => {
    const el = scrollRef.current;
    const page = ref.current;
    if (!el || !page) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const y = el.scrollTop;
      const bar = Math.min(1, Math.max(0, y / 18));
      const titleStart = large ? (eyebrow ? 48 : 30) : 0;
      const tp = large ? Math.min(1, Math.max(0, (y - titleStart) / 14)) : 1;
      page.style.setProperty('--bar-p', bar.toFixed(3));
      page.style.setProperty('--title-p', tp.toFixed(3));
      if (large) page.style.setProperty('--ls', y < 0 ? String(1 + Math.min(0.1, -y / 600)) : '1');
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    el.addEventListener('scroll', onScroll, { passive: true });
    const off = screen.onScrollTop(() => el.scrollTo({ top: 0, behavior: 'smooth' }));
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
      off();
    };
  }, [large, eyebrow, screen]);

  return (
    <div
      ref={ref}
      className={`page ${className ?? ''}`}
      data-tabbar={screen.tabbar ? '' : undefined}
      data-pushed={pushed ? '' : undefined}
      data-inline-title={large ? undefined : ''}
      data-width={width === 'reading' ? 'reading' : undefined}
    >
      <div ref={scrollRef} className="page-scroll">
        <div className="page-content" style={contentStyle}>
          {large ? (
            <header className="page-head">
              {eyebrow ? <div className="page-eyebrow">{eyebrow}</div> : null}
              <div className="page-large-row" data-center={centerTitle ? '' : undefined}>
                {centerTitle ? (
                  <h1 className="page-center-title" aria-label={title}>
                    {centerTitle}
                  </h1>
                ) : (
                  <h1 className="page-large-title" style={{ transform: 'scale(var(--ls, 1))' }}>
                    {title}
                  </h1>
                )}
                {accessory ? <div className="page-large-accessory">{accessory}</div> : null}
              </div>
            </header>
          ) : (
            <div className="page-head-spacer" />
          )}
          {children}
        </div>
      </div>
      <div className="page-bar">
        <div className="page-bar-bg" />
        <div className="page-bar-lead">{showBack ? <IconButton icon="chevron.left" label={t('返回')} onClick={() => back()} /> : null}</div>
        <div className="page-bar-title" aria-hidden={large ? true : undefined}>
          {title}
        </div>
        <div className="page-bar-trail">{barTrailing}</div>
      </div>
      {overlay}
    </div>
  );
}
