// Small building blocks shared by the dashboard pages.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { GAME_BY_ID, isGameId } from '../../shared/catalog';
import { ActivityIndicator } from '../ui';
import type { Polled } from './api';
import { fmtClock, gameName } from './format';

// ---------- layout ----------

const WIDE = '(min-width: 900px)';

/** Computer layout (sidebar, tables) vs phone layout (tab bar, rows). */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/** Re-render every `ms` (for "5 分鐘前" texts). */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

// ---------- icons the UI kit doesn't have ----------

export function RefreshIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4v4.5h-4.5" />
    </svg>
  );
}

export function ChevronIcon({ dir = 'right', size = 14 }: { dir?: 'left' | 'right'; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'right' ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'} />
    </svg>
  );
}

export function AlertIcon({ size = 18, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.5 22 20.5H2z" />
      <path d="M12 10v4.5" />
      <path d="M12 17.6v.1" />
    </svg>
  );
}

export function CheckIcon({ size = 18, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8 12.3l2.8 2.8L16.2 9.5" />
    </svg>
  );
}

// ---------- page header ----------

export function PageHead({ title, polled, tools, back }: { title: string; polled?: Polled<unknown>; tools?: ReactNode; back?: ReactNode }) {
  return (
    <>
      {back}
      <header className="adm-head">
        <div className="adm-head-title">
          <h1>{title}</h1>
          {polled ? (
            <div className="adm-head-sub">
              {polled.updatedAt ? <span>最後更新 {fmtClock(polled.updatedAt)} · 每 30 秒自動更新</span> : <span>讀取中…</span>}
            </div>
          ) : null}
        </div>
        {tools ? <div className="adm-head-tools">{tools}</div> : null}
        {polled ? (
          <button
            type="button"
            className="adm-refresh"
            aria-label="重新整理"
            title="重新整理"
            data-press="dim"
            data-spin={polled.loading ? '' : undefined}
            onClick={polled.refresh}
          >
            <RefreshIcon />
          </button>
        ) : null}
      </header>
      {polled?.error ? (
        <div className="adm-note" data-tone="bad" style={{ marginBottom: 16 }}>
          <AlertIcon />
          <span>
            {polled.error}
            {polled.data ? ' 畫面上是上一次的資料。' : ''}
          </span>
        </div>
      ) : null}
    </>
  );
}

/** First load: a spinner instead of empty numbers. */
export function Loading({ polled }: { polled: Polled<unknown> }) {
  if (polled.data || polled.error) return null;
  return (
    <div style={{ display: 'grid', placeItems: 'center', padding: '80px 0' }}>
      <ActivityIndicator />
    </div>
  );
}

// ---------- pieces ----------

export type Tone = 'good' | 'bad' | 'warn' | 'tint' | undefined;

export function Tile({ label, value, unit, note, tone }: { label: string; value: ReactNode; unit?: string; note?: ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className="adm-tile" data-tone={tone}>
      <div className="adm-tile-label">{label}</div>
      <div className="adm-tile-value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      {note ? <div className="adm-tile-note">{note}</div> : null}
    </div>
  );
}

export function Chip({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="adm-chip" data-tone={tone}>
      <i />
      {children}
    </span>
  );
}

/** Which network a row is on (「Polygon」): a plain label, not a status. */
export function NetTag({ children }: { children: ReactNode }) {
  return <span className="adm-tag">{children}</span>;
}

export function Note({ tone, children }: { tone?: 'warn' | 'bad'; children: ReactNode }) {
  return (
    <div className="adm-note" data-tone={tone}>
      {tone ? <AlertIcon color={tone === 'bad' ? 'var(--bad-text)' : 'var(--sys-orange)'} /> : null}
      <div>{children}</div>
    </div>
  );
}

export function Card({ title, sub, children, tools }: { title?: ReactNode; sub?: ReactNode; children: ReactNode; tools?: ReactNode }) {
  return (
    <section className="adm-card">
      {title || tools ? (
        <div className="adm-card-title">
          <div>
            {title ? <h2>{title}</h2> : null}
            {sub ? <p>{sub}</p> : null}
          </div>
          {tools}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function GameCell({ id, sub }: { id: string; sub?: ReactNode }) {
  const meta = isGameId(id) ? GAME_BY_ID[id] : null;
  return (
    <span className="adm-game">
      {meta ? <img src={meta.coverSmall} alt="" loading="lazy" /> : null}
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block' }}>{gameName(id)}</span>
        {sub ? <span className="small t2" style={{ display: 'block' }}>{sub}</span> : null}
      </span>
    </span>
  );
}

export function GameIcon({ id }: { id: string }) {
  const meta = isGameId(id) ? GAME_BY_ID[id] : null;
  return meta ? <img src={meta.coverSmall} alt="" loading="lazy" /> : null;
}

export function ExtLink({ href, children }: { href: string | null; children: ReactNode }) {
  if (!href) return <>{children}</>;
  return (
    <a className="link" href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}
