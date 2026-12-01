import { useEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from './icons';
import type { IconName } from './icons';
import { haptic } from '../lib/haptics';
import { fullMotionNow } from '../lib/motion';
import './list.css';

/** Vertical stack of inset grouped sections. */
export function List({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={`list ${className ?? ''}`} style={style}>
      {children}
    </div>
  );
}

export interface SectionProps {
  header?: ReactNode;
  /** Right side of the header (e.g. a 「全部」 link). */
  headerAction?: ReactNode;
  footer?: ReactNode;
  /** Large bold header (App Store style) instead of the small gray one. */
  prominent?: boolean;
  /** Rows without the grouped background (custom content). */
  plain?: boolean;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  style?: CSSProperties;
}

export function Section({ header, headerAction, footer, prominent, plain, children, className, bodyClassName, style }: SectionProps) {
  return (
    <section className={`section ${className ?? ''}`} style={style}>
      {header != null || headerAction != null ? (
        <header className="section-header" data-prominent={prominent ? '' : undefined}>
          <h2>{header}</h2>
          {headerAction}
        </header>
      ) : null}
      <div className={`section-body ${bodyClassName ?? ''}`} data-plain={plain ? '' : undefined}>
        {children}
      </div>
      {footer != null ? <p className="section-footer">{footer}</p> : null}
    </section>
  );
}

export interface SwipeAction {
  label: string;
  icon?: IconName;
  /** Background colour (CSS), e.g. 'var(--win)'. */
  color: string;
  onAction: () => void;
}

export interface RowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Value on the right (gray), Settings style. */
  detail?: ReactNode;
  /** Custom trailing content (switch, badge, button). */
  trailing?: ReactNode;
  /** Custom leading content (app icon, avatar). */
  leading?: ReactNode;
  /** Width of the custom leading content, for the separator inset. Default 30. */
  leadingSize?: number;
  /** Settings-style coloured tile with a white glyph. */
  icon?: IconName;
  /** Tile colour (CSS). */
  iconColor?: string;
  chevron?: boolean;
  onClick?: () => void;
  tone?: 'tint' | 'destructive';
  /** Trailing swipe actions; the first one is outermost and runs on a full swipe. */
  swipeActions?: SwipeAction[];
  compact?: boolean;
  /** Let title/subtitle wrap instead of truncating. */
  wrap?: boolean;
  disabled?: boolean;
  className?: string;
  /** Accessible label when the visible title is not enough. */
  ariaLabel?: string;
}

let closeOpenRow: (() => void) | null = null;

const ACTION_W = 76;

export function Row(props: RowProps) {
  const { title, subtitle, detail, trailing, leading, leadingSize = 30, icon, iconColor, chevron, onClick, tone, swipeActions, compact, wrap, disabled, className, ariaLabel } = props;
  const interactive = !!onClick && !disabled;
  const hasLeading = !!(leading || icon);
  const style = { '--row-leading': `${leadingSize}px` } as CSSProperties;

  const content = (
    <>
      {icon ? (
        <span className="row-leading">
          <span className="row-tile" style={{ '--tile': iconColor } as CSSProperties}>
            <Icon name={icon} size={19} weight={2} />
          </span>
        </span>
      ) : leading ? (
        <span className="row-leading">{leading}</span>
      ) : null}
      <span className="row-main">
        <span className="row-title" data-tone={tone}>
          {title}
        </span>
        {subtitle != null ? <span className="row-subtitle">{subtitle}</span> : null}
      </span>
      {detail != null ? <span className="row-detail">{detail}</span> : null}
      {trailing != null ? <span className="row-trailing">{trailing}</span> : null}
      {chevron ? <Icon name="chevron.right" size={15} weight={2.4} className="row-chevron" /> : null}
    </>
  );

  if (swipeActions && swipeActions.length) {
    return (
      <SwipeRow {...props} actions={swipeActions} style={style} hasLeading={hasLeading}>
        {content}
      </SwipeRow>
    );
  }

  const common = {
    className: `row ${className ?? ''}`,
    'data-compact': compact ? '' : undefined,
    'data-wrap': wrap ? '' : undefined,
    'data-has-leading': hasLeading ? '' : undefined,
    style,
  };
  if (interactive) {
    return (
      <button type="button" {...common} data-press="fill" aria-label={ariaLabel} onClick={onClick}>
        {content}
      </button>
    );
  }
  return (
    <div {...common} aria-label={ariaLabel} aria-disabled={disabled || undefined}>
      {content}
    </div>
  );
}

function SwipeRow({
  children,
  actions,
  onClick,
  compact,
  wrap,
  className,
  style,
  hasLeading,
  ariaLabel,
  disabled,
}: RowProps & { actions: SwipeAction[]; children: ReactNode; style: CSSProperties; hasLeading: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLButtonElement>(null);
  const actsRef = useRef<HTMLDivElement>(null);
  const st = useRef({ offset: 0, open: false, full: false });
  const drag = useRef<{ id: number; x0: number; y0: number; start: number; decided: boolean; horizontal: boolean; lastX: number; lastT: number; v: number } | null>(null);
  const suppress = useRef(false);
  const W = actions.length * ACTION_W;

  const paint = (offset: number, animate: boolean) => {
    const row = rowRef.current;
    const acts = actsRef.current;
    if (!row || !acts) return;
    const motion = animate && fullMotionNow();
    row.style.transition = motion ? 'transform var(--spring-smooth-ms) var(--spring-smooth)' : animate ? 'transform 180ms ease' : 'none';
    row.style.transform = offset ? `translateX(${offset}px)` : '';
    acts.style.transition = row.style.transition.replace('transform', 'width');
    acts.style.width = `${Math.max(W, -offset)}px`;
    const full = st.current.full;
    acts.querySelectorAll<HTMLElement>('.row-action').forEach((el, i) => {
      el.style.flex = full ? (i === actions.length - 1 ? '1 0 auto' : '0 0 0px') : '1 0 auto';
      el.style.overflow = 'hidden';
    });
  };

  const close = () => {
    st.current = { offset: 0, open: false, full: false };
    paint(0, true);
    if (closeOpenRow === close) closeOpenRow = null;
  };
  const open = () => {
    if (closeOpenRow && closeOpenRow !== close) closeOpenRow();
    st.current = { offset: -W, open: true, full: false };
    paint(-W, true);
    closeOpenRow = close;
  };

  // Close when tapping anywhere else.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!st.current.open) return;
      if (wrapRef.current?.contains(e.target as Node)) return;
      close();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      if (closeOpenRow === close) closeOpenRow = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = (a: SwipeAction) => {
    haptic('medium');
    close();
    a.onAction();
  };

  // actions[0] is outermost: render reversed so it sits at the far right.
  const ordered = [...actions].reverse();

  return (
    <div
      ref={wrapRef}
      className="row-wrap"
      onPointerDown={(e) => {
        if (disabled || e.button !== 0 || (e.target as Element).closest('.row-actions')) return;
        drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, start: st.current.offset, decided: false, horizontal: false, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x0;
        const dy = e.clientY - d.y0;
        if (!d.decided) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          d.decided = true;
          d.horizontal = Math.abs(dx) > Math.abs(dy) * 1.2;
          if (!d.horizontal) {
            drag.current = null;
            return;
          }
          wrapRef.current?.setPointerCapture(e.pointerId);
          if (closeOpenRow && closeOpenRow !== close) closeOpenRow();
        }
        const dt = Math.max(1, e.timeStamp - d.lastT);
        d.v = ((e.clientX - d.lastX) / dt) * 1000 * 0.6 + d.v * 0.4;
        d.lastX = e.clientX;
        d.lastT = e.timeStamp;
        const width = wrapRef.current?.clientWidth ?? 360;
        let off = d.start + dx;
        if (off > 0) off = off * 0.2; // resist dragging the wrong way
        const fullAt = -Math.max(W + 60, width * 0.62);
        const full = off < fullAt;
        if (full !== st.current.full) {
          st.current.full = full;
          haptic('medium');
        }
        st.current.offset = off;
        paint(off, false);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.id !== e.pointerId || !d.horizontal) return;
        suppress.current = true;
        window.setTimeout(() => (suppress.current = false), 0);
        if (st.current.full) {
          const width = wrapRef.current?.clientWidth ?? 360;
          st.current.offset = -width;
          paint(-width, true);
          const a = actions[0];
          window.setTimeout(() => run(a), 180);
          return;
        }
        const off = st.current.offset;
        if (d.v < -350 || (off < -W / 2 && d.v < 350)) open();
        else close();
      }}
      onPointerCancel={() => {
        if (drag.current?.horizontal) {
          if (st.current.offset < -W / 2) open();
          else close();
        }
        drag.current = null;
      }}
    >
      <div ref={actsRef} className="row-actions" style={{ width: W }} aria-hidden={!st.current.open}>
        {ordered.map((a) => (
          <button key={a.label} type="button" className="row-action" style={{ '--action-bg': a.color } as CSSProperties} onClick={() => run(a)} tabIndex={-1}>
            {a.icon ? <Icon name={a.icon} size={20} weight={2} /> : null}
            <span>{a.label}</span>
          </button>
        ))}
      </div>
      <button
        ref={rowRef}
        type="button"
        className={`row ${className ?? ''}`}
        data-compact={compact ? '' : undefined}
        data-wrap={wrap ? '' : undefined}
        data-has-leading={hasLeading ? '' : undefined}
        data-press={onClick ? 'fill' : undefined}
        style={style}
        aria-label={ariaLabel}
        onClick={() => {
          if (suppress.current) return;
          if (st.current.open) {
            close();
            return;
          }
          onClick?.();
        }}
      >
        {children}
      </button>
      {/* Keyboard / screen-reader access to the swipe actions */}
      <span className="sr-only">
        {actions.map((a) => (
          <button key={a.label} type="button" onClick={() => a.onAction()}>
            {a.label}
          </button>
        ))}
      </span>
    </div>
  );
}
