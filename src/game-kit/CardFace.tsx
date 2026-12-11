// Collectible card visuals: face (art + rarity rim + holo that follows the finger),
// back (pack art). Pages reuse CardFace for the collection and card details.
import { useRef } from 'react';
import type { CSSProperties, PointerEvent as RPointerEvent } from 'react';
import { CARD_BY_ID, RARITY_LABEL } from '../../shared/cards';
import type { Rarity } from '../../shared/cards';
import { BrandMark } from '../ui/icons';
import { fullMotionNow } from '../lib/motion';
import './card.css';
import { t } from '../lib/i18n';

export interface CardFaceProps {
  /** Card face id (c01…c20). */
  cardId: string;
  rarity?: Rarity;
  /** Track the pointer for tilt + holo (detail views, reveal). */
  interactive?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Show the series / cert line. Default true. */
  meta?: boolean;
}

export function CardFace({ cardId, rarity, interactive = false, className, style, meta = true }: CardFaceProps) {
  const def = CARD_BY_ID[cardId];
  const r: Rarity = rarity ?? def?.rarity ?? 'N';
  const ref = useRef<HTMLDivElement>(null);
  const holo = r === 'SR' || r === 'SSR' || r === 'UR';

  const track = (e: RPointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || !interactive) return;
    const b = el.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
    const py = Math.min(1, Math.max(0, (e.clientY - b.top) / b.height));
    el.setAttribute('data-tracking', '');
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--glare-o', '0.9');
    if (fullMotionNow()) {
      el.style.setProperty('--ry', `${((px - 0.5) * 18).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - py) * 14).toFixed(2)}deg`);
    }
  };
  const settle = () => {
    const el = ref.current;
    if (!el) return;
    el.removeAttribute('data-tracking');
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--glare-o', '0.5');
  };

  return (
    <div
      ref={ref}
      className={`cf ${className ?? ''}`}
      data-rarity={r}
      style={{ ...(interactive ? { touchAction: 'none' } : null), ...style }}
      onPointerMove={interactive ? track : undefined}
      onPointerDown={interactive ? track : undefined}
      onPointerUp={interactive ? settle : undefined}
      onPointerLeave={interactive ? settle : undefined}
      onPointerCancel={interactive ? settle : undefined}
      role="img"
      aria-label={def ? `${r} ${t(RARITY_LABEL[r])} ${t(def.name)}` : r}
    >
      <div className="cf-art">
        {def ? <img src={def.art} alt="" draggable={false} decoding="async" /> : null}
      </div>
      <div className="cf-top">
        <span className="cf-tag" data-rarity={r}>
          {r}
        </span>
        {def?.backing === 'physical' ? <span className="cf-tag">{t('實體')}</span> : null}
      </div>
      <div className="cf-info">
        <div className="cf-name">{def ? t(def.name) : t('收藏卡')}</div>
        {meta && def ? (
          <div className="cf-meta">
            <span>{t(def.series)}</span>
            <span>{def.cert}</span>
          </div>
        ) : null}
      </div>
      {holo ? <div className="cf-holo" /> : null}
      <div className="cf-glare" />
    </div>
  );
}

export function CardBack({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <div className={`cf-back ${className ?? ''}`} style={style} aria-hidden="true">
      <div className="cf-back-mark">
        <PackMark />
        <span className="cf-back-word">{t('星匣')}</span>
      </div>
    </div>
  );
}

/** White sparkle-and-box mark used on packs and card backs. */
export function PackMark({ size = '26cqw' }: { size?: string }) {
  return (
    <svg viewBox="0 0 64 64" style={{ width: size, height: size }} aria-hidden="true">
      <path d="M17 32.5v13.2a3.3 3.3 0 0 0 3.3 3.3h23.4a3.3 3.3 0 0 0 3.3-3.3V32.5" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 32.5h12M39 32.5h12" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M32 11.5c.9 7.6 4.4 11.1 12 12-7.6.9-11.1 4.4-12 12-.9-7.6-4.4-11.1-12-12 7.6-.9 11.1-4.4 12-12z" fill="#fff" />
    </svg>
  );
}

/** Small square thumbnail of a card's art for list rows. */
export function CardThumb({ cardId, size = 44, rarity }: { cardId: string; size?: number; rarity?: Rarity }) {
  const def = CARD_BY_ID[cardId];
  const r = rarity ?? def?.rarity ?? 'N';
  const rim = r === 'UR' ? 'var(--rarity-ur)' : `var(--rarity-${r.toLowerCase()})`;
  return (
    <span
      style={{
        position: 'relative',
        display: 'block',
        width: size,
        height: size * 1.25,
        borderRadius: Math.round(size * 0.16),
        overflow: 'hidden',
        background: '#0b0b0f',
        flexShrink: 0,
      }}
      aria-hidden="true"
    >
      {def ? <img src={def.art} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} draggable={false} /> : null}
      <span style={{ position: 'absolute', inset: 0, borderRadius: 'inherit', boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${rim} 80%, transparent)` }} />
      {r === 'UR' ? (
        <span
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            padding: 1.5,
            background: 'var(--rarity-ur-gradient)',
            WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            WebkitMaskComposite: 'xor',
            maskComposite: 'exclude',
          }}
        />
      ) : null}
    </span>
  );
}

export { BrandMark };
