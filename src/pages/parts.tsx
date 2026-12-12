// Reusable page parts: game rows / shelves, connection states, countdown chips.
import type { CSSProperties, ReactNode } from 'react';
import type { GameMeta } from '../../shared/catalog';
import { AppIcon, Badge, EmptyState, Skeleton } from '../ui/display';
import { Button } from '../ui/Button';
import { push } from '../app/nav';
import { haptic } from '../lib/haptics';
import { fmtCountdown } from '../lib/format';
import { useAccount } from '../api/account';
import './pages.css';
import { t } from '../lib/i18n';

export function openGame(id: string) {
  haptic('light');
  push(`/games/${id}`);
}

/** App Store row: icon, name, pitch, RTP, 「開始」 capsule. */
export function GameRow({ game, icon = 64, showRtp = true }: { game: GameMeta; icon?: number; showRtp?: boolean }) {
  return (
    <div className="game-row" style={{ '--gr-icon': `${icon}px` } as CSSProperties}>
      <button type="button" className="row-hit" data-press="soft" onClick={() => openGame(game.id)} aria-label={t(game.name)}>
        <AppIcon src={game.coverSmall} srcLarge={game.cover} size={icon} alt="" />
        <span className="game-row-main">
          <span className="game-row-name">{t(game.name)}</span>
          <span className="game-row-pitch">{t(game.pitch)}</span>
          {showRtp ? <span className="game-row-rtp">{shortRtp(t(game.rtpLabel))}</span> : null}
        </span>
      </button>
      <button type="button" className="get-btn" data-press="strong" onClick={() => openGame(game.id)} aria-label={t('開始 {name}', { name: t(game.name) })}>
        {t('開始')}
      </button>
    </div>
  );
}

/** First clause of the RTP label for compact lists. */
export function shortRtp(label: string): string {
  return label.split(' · ')[0];
}

/** Horizontal App Store shelf: columns of three games. */
export function GameShelf({ games }: { games: GameMeta[] }) {
  const cols: GameMeta[][] = [];
  for (let i = 0; i < games.length; i += 3) cols.push(games.slice(i, i + 3));
  return (
    <div className="shelf">
      {cols.map((col, i) => (
        <div className="shelf-col" key={i}>
          {col.map((g) => (
            <div className="shelf-item" key={g.id}>
              <button type="button" className="row-hit" data-press="soft" onClick={() => openGame(g.id)} aria-label={t(g.name)}>
                <AppIcon src={g.coverSmall} srcLarge={g.cover} size={56} alt="" />
                <span className="game-row-main">
                  <span className="game-row-name">{t(g.name)}</span>
                  <span className="game-row-pitch">{t(g.pitch)}</span>
                </span>
              </button>
              <button type="button" className="get-btn" data-press="strong" onClick={() => openGame(g.id)} aria-label={t('開始 {name}', { name: t(g.name) })}>
                {t('開始')}
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Desktop shelf / list: cover tiles in a responsive grid (4–6 columns). */
export function GameGrid({ games, showRtp = false }: { games: GameMeta[]; showRtp?: boolean }) {
  return (
    <div className="game-grid">
      {games.map((g) => (
        <button key={g.id} type="button" className="game-tile" data-press="soft" onClick={() => openGame(g.id)} aria-label={t(g.name)}>
          <span className="game-tile-art">
            <img src={g.cover} alt="" loading="lazy" decoding="async" draggable={false} />
            <span className="game-tile-play" aria-hidden="true">
              {t('開始')}
            </span>
          </span>
          <span className="game-tile-name">{t(g.name)}</span>
          <span className="game-tile-pitch">{t(g.pitch)}</span>
          {showRtp ? <span className="game-tile-rtp">{shortRtp(t(g.rtpLabel))}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Designed error state with a retry button. */
export function ConnectionError({ message, onRetry, compact }: { message?: string | null; onRetry?: () => void; compact?: boolean }) {
  const { refresh } = useAccount();
  return (
    <EmptyState
      icon="wifi.slash"
      title={t('暫時連不上')}
      message={message || t('請確認網路連線，稍後再試一次。')}
      style={compact ? { padding: '28px 24px' } : undefined}
      action={
        <Button
          tone="gray"
          onClick={() => {
            void refresh();
            onRetry?.();
          }}
        >
          {t('再試一次')}
        </Button>
      }
    />
  );
}

/** Placeholder rows while a list loads. */
export function LoadingRows({ rows = 4, icon = 44 }: { rows?: number; icon?: number }) {
  return (
    <div className="surface" style={{ margin: '0 var(--gutter)', padding: '6px 0' }} aria-busy="true" aria-label={t('載入中')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px' }}>
          <Skeleton width={icon} height={icon} radius={Math.round(icon * 0.22)} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Skeleton width="55%" height={12} radius={6} />
            <Skeleton width="35%" height={10} radius={5} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Countdown chip: orange under 6 hours, red under 1 hour. */
export function CountdownChip({ expiresAt, now }: { expiresAt: number | null; now: number }) {
  if (!expiresAt) return null;
  const left = expiresAt - now;
  const color = left < 3600_000 ? 'var(--loss)' : left < 6 * 3600_000 ? 'var(--warning)' : 'var(--label-2)';
  return (
    <Badge color={color} variant="tinted">
      <span className="t-num">{fmtCountdown(left)}</span>
    </Badge>
  );
}

export function SectionTitle({ title, sub, action }: { title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="shelf-head">
      <div style={{ minWidth: 0 }}>
        <div className="shelf-title">{title}</div>
        {sub ? <div className="shelf-sub">{sub}</div> : null}
      </div>
      {action}
    </div>
  );
}
