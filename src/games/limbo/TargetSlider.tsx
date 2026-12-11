// Target multiplier picker for the bet panel (limbo, slide, pump, crash auto-collect).
// One row: caption + value on the left, a log-scale slider on the right. Values snap to
// friendly steps (0.01 below 2x, 0.05 below 5x, 0.1 below 10x, 0.5 below 100x, then two
// significant digits) so round numbers are easy to hit while every legacy value stays
// reachable by keyboard. `editable` turns the value into a field for exact targets (limbo
// goes up to 1,000,000x, too wide for a slider alone).
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Slider } from '../../ui/controls';
import { fmtMult } from '../../lib/format';
import { t } from '../../lib/i18n';
import './target.css';

const RES = 1000;

export function snapTarget(x: number, min: number, max: number): number {
  const step = x < 2 ? 0.01 : x < 5 ? 0.05 : x < 10 ? 0.1 : x < 100 ? 0.5 : 10 ** (Math.floor(Math.log10(x)) - 1);
  const v = Math.round(Math.round(x / step) * step * 100) / 100;
  return Math.min(max, Math.max(min, v));
}

/** Typed target → 2 decimals within [min, max]; null when it isn't a number. */
export function parseTargetText(text: string, min: number, max: number): number | null {
  const n = Number(text.replace(/[\s,，x×]/gi, ''));
  if (!text.trim() || !Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

export interface TargetSliderProps {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  disabled?: boolean;
  /** Caption, default 目標. */
  label?: string;
  /** Replaces the value text (e.g. when auto-collect is off). */
  valueText?: ReactNode;
  /** Optional leading element (e.g. a switch). */
  leading?: ReactNode;
  /** Let the player type an exact target. */
  editable?: boolean;
}

function TargetField({ value, onChange, min, max, disabled, label }: { value: number; onChange: (v: number) => void; min: number; max: number; disabled?: boolean; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? fmtMult(value);
  const commit = () => {
    if (draft === null) return;
    const v = parseTargetText(draft, min, max);
    setDraft(null);
    if (v !== null && v !== value) onChange(v);
  };
  return (
    <input
      className="tgt-field"
      type="text"
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      spellCheck={false}
      aria-label={t('{label}倍率，可直接輸入', { label })}
      disabled={disabled}
      value={shown}
      style={{ width: `${Math.max(5, shown.length) + 0.6}ch` }}
      onFocus={(e) => {
        setDraft(String(value));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        else if (e.key === 'Escape') {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function TargetSlider({ value, onChange, min, max, disabled, label = t('目標'), valueText, leading, editable }: TargetSliderProps) {
  const span = Math.log(max / min);
  const pos = Math.round((Math.log(value / min) / span) * RES);
  return (
    <div className="tgt-row" data-disabled={disabled ? '' : undefined}>
      {leading}
      <div className="tgt-label">
        <span>{label}</span>
        {valueText !== undefined || !editable ? (
          <b>{valueText ?? value.toFixed(2) + 'x'}</b>
        ) : (
          <TargetField value={value} onChange={onChange} min={min} max={max} disabled={disabled} label={label} />
        )}
      </div>
      <Slider
        value={Math.min(RES, Math.max(0, pos))}
        onChange={(p) => onChange(snapTarget(min * Math.exp((p / RES) * span), min, max))}
        min={0}
        max={RES}
        step={1}
        label={label}
        valueText={t('{label} {value} 倍', { label, value: value.toFixed(2) })}
        disabled={disabled}
      />
    </div>
  );
}
