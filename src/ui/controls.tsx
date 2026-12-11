import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, InputHTMLAttributes, KeyboardEvent, PointerEvent as RPointerEvent, ReactNode } from 'react';
import { Icon } from './icons';
import type { IconName } from './icons';
import { haptic } from '../lib/haptics';
import { cents, fmtMoney } from '../lib/format';
import './controls.css';
import { t } from '../lib/i18n';

/* ------------------------------------------------------------------ */
/* Segmented control                                                   */
/* ------------------------------------------------------------------ */

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
  icon?: IconName;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string | number> {
  value: T;
  onChange: (v: T) => void;
  options: SegmentedOption<T>[];
  size?: 'small' | 'regular' | 'large';
  full?: boolean;
  /** Accessible group name. */
  label?: string;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Size segments to their labels (long labels) instead of equal widths. */
  fit?: boolean;
}

/** Capsule segmented control with a sliding glass thumb you can also drag. */
export function Segmented<T extends string | number>({ value, onChange, options, size = 'regular', full = true, label, disabled, className, style, fit }: SegmentedProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const n = options.length;
  const rects = useRef<{ l: number; w: number }[]>([]);
  const drag = useRef<{ id: number; x0: number; held: boolean; dragging: boolean; last: number } | null>(null);
  const suppressClick = useRef(false);

  const measure = () => {
    const el = ref.current;
    if (!el || !fit) return;
    rects.current = Array.from(el.querySelectorAll<HTMLElement>('.seg-item')).map((b) => ({ l: b.offsetLeft, w: b.offsetWidth }));
  };
  const posFromX = (clientX: number) => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    if (fit && rects.current.length === n) {
      const x = clientX - r.left;
      const cs = rects.current.map((q) => q.l + q.w / 2);
      if (x <= cs[0]) return 0;
      for (let i = 0; i < n - 1; i++) if (x <= cs[i + 1]) return i + (x - cs[i]) / (cs[i + 1] - cs[i]);
      return n - 1;
    }
    const seg = (r.width - 4) / n;
    return Math.min(n - 1, Math.max(0, (clientX - r.left - 2) / seg - 0.5));
  };
  const setX = (x: number | null) => {
    const v = x ?? index;
    ref.current?.style.setProperty('--seg-x', String(v));
    if (fit && rects.current.length === n) {
      const a = rects.current[Math.floor(v)];
      const b = rects.current[Math.min(n - 1, Math.ceil(v))];
      const f = v - Math.floor(v);
      ref.current?.style.setProperty('--seg-l', `${a.l + (b.l - a.l) * f}px`);
      ref.current?.style.setProperty('--seg-w', `${a.w + (b.w - a.w) * f}px`);
    }
  };

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    const pos = posFromX(e.clientX);
    const held = Math.round(pos) === index;
    drag.current = { id: e.pointerId, x0: e.clientX, held, dragging: false, last: index };
    if (held) ref.current?.style.setProperty('--seg-scale', '0.95');
  };
  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !d.held) return;
    if (!d.dragging) {
      if (Math.abs(e.clientX - d.x0) < 6) return;
      d.dragging = true;
      ref.current?.setPointerCapture(e.pointerId);
      ref.current?.setAttribute('data-dragging', '');
    }
    const pos = posFromX(e.clientX);
    setX(pos);
    const near = Math.round(pos);
    if (near !== d.last) {
      d.last = near;
      haptic('selection');
    }
  };
  const finish = (e: RPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    ref.current?.style.removeProperty('--seg-scale');
    ref.current?.removeAttribute('data-dragging');
    if (d.dragging) {
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      const near = Math.round(posFromX(e.clientX));
      const opt = options[near];
      if (!cancelled && opt && !opt.disabled && opt.value !== value) onChange(opt.value);
      setX(null);
      // Settle on the committed value even when the parent doesn't change it.
      requestAnimationFrame(() => setX(null));
    }
  };

  useLayoutEffect(() => {
    measure();
    setX(null);
  });
  useEffect(() => {
    if (!fit || !ref.current) return;
    const ro = new ResizeObserver(() => {
      measure();
      setX(null);
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    let next = index;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(n - 1, index + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, index - 1);
    else return;
    e.preventDefault();
    const opt = options[next];
    if (opt && !opt.disabled && next !== index) {
      haptic('selection');
      onChange(opt.value);
    }
  };

  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={`seg ${className ?? ''}`}
      data-size={size}
      data-full={full ? '' : undefined}
      data-fit={fit ? '' : undefined}
      style={{ '--seg-n': n, '--seg-x': index, ...style } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      onKeyDown={onKey}
    >
      <span className="seg-thumb" aria-hidden="true" />
      {options.map((o, i) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={i === index}
          aria-selected={i === index}
          tabIndex={i === index ? 0 : -1}
          className="seg-item"
          disabled={disabled || o.disabled}
          onClick={() => {
            if (suppressClick.current || i === index) return;
            haptic('selection');
            onChange(o.value);
          }}
        >
          {o.icon ? <Icon name={o.icon} size={16} weight={2} /> : null}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Switch                                                              */
/* ------------------------------------------------------------------ */

export interface SwitchProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  /** Accessible name. */
  label: string;
  disabled?: boolean;
  className?: string;
}

/** iOS 26 switch: green track, capsule knob that stretches while held; drag or tap. */
export function Switch({ checked, onChange, label, disabled, className }: SwitchProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ id: number; x0: number; dragging: boolean; on: boolean } | null>(null);
  const suppress = useRef(false);

  const visual = (on: boolean | null) => {
    const el = ref.current;
    if (!el) return;
    if (on === null) el.setAttribute('aria-checked', String(checked));
    else el.setAttribute('aria-checked', String(on));
  };

  return (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch ${className ?? ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        drag.current = { id: e.pointerId, x0: e.clientX, dragging: false, on: checked };
        ref.current?.setAttribute('data-held', '');
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x0;
        if (!d.dragging && Math.abs(dx) > 6) {
          d.dragging = true;
          ref.current?.setPointerCapture(e.pointerId);
          ref.current?.setAttribute('data-dragging', '');
        }
        if (d.dragging) {
          const on = dx > 0 ? true : dx < 0 ? false : d.on;
          if (on !== d.on) {
            d.on = on;
            haptic('selection');
            visual(on);
          }
        }
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        ref.current?.removeAttribute('data-held');
        ref.current?.removeAttribute('data-dragging');
        if (d && d.id === e.pointerId && d.dragging) {
          suppress.current = true;
          window.setTimeout(() => (suppress.current = false), 0);
          if (d.on !== checked) onChange(d.on);
          else visual(null);
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        ref.current?.removeAttribute('data-held');
        ref.current?.removeAttribute('data-dragging');
        visual(null);
      }}
      onClick={() => {
        if (suppress.current) return;
        haptic('light');
        onChange(!checked);
      }}
    >
      <span className="switch-knob" />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Slider                                                              */
/* ------------------------------------------------------------------ */

export interface SliderProps {
  value: number;
  onChange: (v: number) => void;
  /** Called once when the finger lifts. */
  onChangeEnd?: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  disabled?: boolean;
  /** Fill colour (CSS), default tint. */
  color?: string;
  /** Text for assistive tech, e.g. '勝率 49.50%'. */
  valueText?: string;
  className?: string;
}

function snap(v: number, min: number, max: number, step: number) {
  const s = Math.round((v - min) / step) * step + min;
  const decimals = (String(step).split('.')[1] ?? '').length;
  return Math.min(max, Math.max(min, Number(s.toFixed(decimals))));
}

/** Thin track, tint fill, glass capsule thumb that grows while dragging. */
export function Slider({ value, onChange, onChangeEnd, min, max, step = 1, label, disabled, color, valueText, className }: SliderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const live = useRef(value);
  const drag = useRef<{ id: number; x0: number; y0: number; active: boolean } | null>(null);
  const p = max > min ? (value - min) / (max - min) : 0;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => el.style.setProperty('--slider-w', el.clientWidth + 'px');
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!drag.current) live.current = value;
  }, [value]);

  const fromX = (clientX: number) => {
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    const tw = 38;
    const t = (clientX - r.left - tw / 2) / Math.max(1, r.width - tw);
    return snap(min + Math.min(1, Math.max(0, t)) * (max - min), min, max, step);
  };
  const update = (v: number) => {
    if (v === live.current) return;
    const edge = v === min || v === max;
    live.current = v;
    ref.current?.style.setProperty('--p', String(max > min ? (v - min) / (max - min) : 0));
    if (edge) haptic('selection');
    onChange(v);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    let v = value;
    const big = Math.max(step, (max - min) / 10);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') v = value + step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') v = value - step;
    else if (e.key === 'PageUp') v = value + big;
    else if (e.key === 'PageDown') v = value - big;
    else if (e.key === 'Home') v = min;
    else if (e.key === 'End') v = max;
    else return;
    e.preventDefault();
    const s = snap(v, min, max, step);
    update(s);
    onChangeEnd?.(s);
  };

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      className={`slider ${className ?? ''}`}
      style={{ '--p': p, '--slider-color': color } as CSSProperties}
      onKeyDown={onKey}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, active: e.pointerType === 'mouse' };
        if (drag.current.active) {
          ref.current?.setPointerCapture(e.pointerId);
          ref.current?.setAttribute('data-dragging', '');
          update(fromX(e.clientX));
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        if (!d.active) {
          const dx = Math.abs(e.clientX - d.x0);
          const dy = Math.abs(e.clientY - d.y0);
          if (dx < 4 && dy < 4) return;
          if (dy > dx) {
            drag.current = null;
            return;
          }
          d.active = true;
          ref.current?.setPointerCapture(e.pointerId);
          ref.current?.setAttribute('data-dragging', '');
        }
        update(fromX(e.clientX));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        ref.current?.removeAttribute('data-dragging');
        if (!d) return;
        if (!d.active) update(fromX(e.clientX)); // a tap jumps to the spot
        onChangeEnd?.(live.current);
      }}
      onPointerCancel={() => {
        drag.current = null;
        ref.current?.removeAttribute('data-dragging');
      }}
    >
      <div className="slider-track">
        <div className="slider-fill" />
      </div>
      <div className="slider-thumb" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Press-and-hold repeat (stepper, amount ±)                           */
/* ------------------------------------------------------------------ */

export function useRepeatPress(fn: () => void, enabled = true) {
  const timer = useRef(0);
  const count = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = 0;
  }, []);
  useEffect(() => stop, [stop]);
  const fired = useRef(false);
  const handlers = {
    onPointerDown: (e: RPointerEvent) => {
      if (!enabled || e.button !== 0) return;
      count.current = 0;
      fired.current = false;
      const tick = () => {
        fired.current = true;
        count.current += 1;
        fnRef.current();
        haptic('selection');
        timer.current = window.setTimeout(tick, count.current > 8 ? 45 : 95);
      };
      timer.current = window.setTimeout(tick, 420);
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
  };
  /** true when the hold already fired, so the click should be ignored */
  const consumed = () => {
    const f = fired.current;
    fired.current = false;
    return f;
  };
  return { handlers, consumed };
}

/* ------------------------------------------------------------------ */
/* Stepper                                                             */
/* ------------------------------------------------------------------ */

export interface StepperProps {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  disabled?: boolean;
  className?: string;
}

/** − | + glass capsule; hold to repeat. */
export function Stepper({ value, onChange, min = -Infinity, max = Infinity, step = 1, label, disabled, className }: StepperProps) {
  const valRef = useRef(value);
  valRef.current = value;
  const dec = () => {
    const v = Math.max(min, cents(valRef.current - step));
    if (v !== valRef.current) onChange(v);
  };
  const inc = () => {
    const v = Math.min(max, cents(valRef.current + step));
    if (v !== valRef.current) onChange(v);
  };
  const decR = useRepeatPress(dec, !disabled && value > min);
  const incR = useRepeatPress(inc, !disabled && value < max);
  return (
    <div className={`stepper glass ${className ?? ''}`} role="group" aria-label={label}>
      <button
        type="button"
        className="stepper-btn"
        aria-label={t('減少{label}', { label })}
        disabled={disabled || value <= min}
        data-press="glass"
        {...decR.handlers}
        onClick={() => {
          if (decR.consumed()) return;
          haptic('light');
          dec();
        }}
      >
        <Icon name="minus" size={18} weight={2.2} />
      </button>
      <span className="stepper-div" aria-hidden="true" />
      <button
        type="button"
        className="stepper-btn"
        aria-label={t('增加{label}', { label })}
        disabled={disabled || value >= max}
        data-press="glass"
        {...incR.handlers}
        onClick={() => {
          if (incR.consumed()) return;
          haptic('light');
          inc();
        }}
      >
        <Icon name="plus" size={18} weight={2.2} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Amount field: − [ 10.00 USDT ] + ½ 2×                                */
/* ------------------------------------------------------------------ */

const LADDER = [0.1, 0.2, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 5000, 10000];

/** Next "nice" amount above/below v (chip-like steps). */
export function ladderStep(v: number, dir: 1 | -1): number {
  if (dir > 0) return LADDER.find((x) => x > v + 1e-9) ?? cents(v * 2);
  for (let i = LADDER.length - 1; i >= 0; i--) if (LADDER[i] < v - 1e-9) return LADDER[i];
  return v;
}

export interface AmountFieldProps {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  unit?: string;
  disabled?: boolean;
  invalid?: boolean;
  label?: string;
  /** Hide ½ and 2× (narrow layouts). */
  compact?: boolean;
}

export function AmountField({ value, onChange, min, max, unit = 'USDT', disabled, invalid, label = t('金額'), compact }: AmountFieldProps) {
  const [text, setText] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const valRef = useRef(value);
  valRef.current = value;

  const clampV = (v: number) => cents(Math.min(max, Math.max(min, v)));
  const set = (v: number) => {
    const c = clampV(v);
    if (c !== valRef.current) onChange(c);
    else if (v !== c) haptic('warning');
  };
  const dec = () => set(ladderStep(valRef.current, -1));
  const inc = () => set(ladderStep(valRef.current, 1));
  const decR = useRepeatPress(dec, !disabled && value > min);
  const incR = useRepeatPress(inc, !disabled && value < max);

  const commit = () => {
    if (text === null) return;
    const n = Number(text.replace(/,/g, ''));
    setText(null);
    if (!text.trim() || !Number.isFinite(n)) return;
    set(n);
  };

  return (
    <div className="amount" role="group" aria-label={label}>
      <button
        type="button"
        className="icon-btn glass"
        data-tone="glass"
        aria-label={t('減少金額')}
        disabled={disabled || value <= min}
        data-press="glass"
        {...decR.handlers}
        onClick={() => {
          if (decR.consumed()) return;
          haptic('light');
          dec();
        }}
      >
        <Icon name="minus" size={18} weight={2.2} />
      </button>
      <label className="amount-field" data-invalid={invalid ? '' : undefined} data-locked={disabled ? '' : undefined}>
        <span className="sr-only">{label}</span>
        <input
          ref={inputRef}
          className="amount-input"
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={text ?? fmtMoney(value)}
          onFocus={(e) => {
            setText(String(cents(value)));
            const el = e.currentTarget;
            requestAnimationFrame(() => el.select());
          }}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^\d.]/g, '');
            const [i, ...rest] = raw.split('.');
            const dec2 = rest.length ? '.' + rest.join('').slice(0, 2) : '';
            setText((i ?? '').slice(0, 7) + dec2);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit();
              inputRef.current?.blur();
            } else if (e.key === 'Escape') {
              setText(null);
              inputRef.current?.blur();
            }
          }}
        />
        <span className="amount-unit">{unit}</span>
      </label>
      <button
        type="button"
        className="icon-btn glass"
        data-tone="glass"
        aria-label={t('增加金額')}
        disabled={disabled || value >= max}
        data-press="glass"
        {...incR.handlers}
        onClick={() => {
          if (incR.consumed()) return;
          haptic('light');
          inc();
        }}
      >
        <Icon name="plus" size={18} weight={2.2} />
      </button>
      {compact ? null : (
        <>
          <button
            type="button"
            className="amount-chip glass"
            aria-label={t('金額減半')}
            disabled={disabled || value <= min}
            data-press="glass"
            onClick={() => {
              haptic('light');
              set(Math.floor((value / 2) * 100) / 100);
            }}
          >
            ½
          </button>
          <button
            type="button"
            className="amount-chip glass"
            aria-label={t('金額加倍')}
            disabled={disabled || value >= max}
            data-press="glass"
            onClick={() => {
              haptic('light');
              set(value * 2);
            }}
          >
            2×
          </button>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Text field                                                          */
/* ------------------------------------------------------------------ */

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: string;
  onChange: (v: string) => void;
  icon?: IconName;
  /** Show a clear button when not empty. */
  clearable?: boolean;
  fieldClassName?: string;
}

export function TextField({ value, onChange, icon, clearable = true, fieldClassName, ...rest }: TextFieldProps) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <label className={`field ${fieldClassName ?? ''}`}>
      {icon ? <Icon name={icon} size={18} weight={2} /> : null}
      <input ref={ref} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      {clearable && value ? (
        <button
          type="button"
          aria-label={t('清除')}
          className="field-clear"
          onClick={() => {
            onChange('');
            ref.current?.focus();
          }}
          style={{ display: 'grid', placeItems: 'center', width: 22, height: 22, borderRadius: 11, background: 'var(--label-3)', color: 'var(--bg)' }}
        >
          <Icon name="xmark" size={12} weight={3} />
        </button>
      ) : null}
    </label>
  );
}
