// Target multiplier picker for the bet panel (limbo, slide, pump, crash auto-collect).
// One row: caption + value on the left, a log-scale slider on the right. Values snap to
// friendly steps (0.01 below 2x, 0.05 below 5x, 0.1 below 10x, 0.5 above) so round numbers
// are easy to hit while every legacy value stays reachable by keyboard.
import type { ReactNode } from 'react';
import { Slider } from '../../ui/controls';
import { t } from '../../lib/i18n';
import './target.css';

const RES = 1000;

export function snapTarget(x: number, min: number, max: number): number {
  const step = x < 2 ? 0.01 : x < 5 ? 0.05 : x < 10 ? 0.1 : 0.5;
  const v = Math.round(Math.round(x / step) * step * 100) / 100;
  return Math.min(max, Math.max(min, v));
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
}

export function TargetSlider({ value, onChange, min, max, disabled, label = t('目標'), valueText, leading }: TargetSliderProps) {
  const span = Math.log(max / min);
  const pos = Math.round((Math.log(value / min) / span) * RES);
  return (
    <div className="tgt-row" data-disabled={disabled ? '' : undefined}>
      {leading}
      <div className="tgt-label">
        <span>{label}</span>
        <b>{valueText ?? value.toFixed(2) + 'x'}</b>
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
