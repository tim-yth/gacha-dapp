// Number picker for a straight bet: the classic table layout (0 on top, 1–36 in
// three columns) in a sheet.
import { colorOf } from '../../../shared/games/roulette';
import { Sheet } from '../../ui';
import { t } from '../../lib/i18n';

export function NumberSheet({ open, value, onPick, onClose }: { open: boolean; value: number | null; onPick: (n: number) => void; onClose: () => void }) {
  const rows = Array.from({ length: 12 }, (_, r) => [r * 3 + 1, r * 3 + 2, r * 3 + 3]);
  const cell = (n: number) => (
    <button
      key={n}
      type="button"
      className="roul-cell"
      data-color={colorOf(n)}
      aria-pressed={value === n}
      aria-label={t('押 {n} 號', { n })}
      data-press="dim"
      onClick={() => onPick(n)}
    >
      <span>{n}</span>
    </button>
  );
  return (
    <Sheet open={open} onClose={onClose} title={t('選一個號碼')} detents={['large']} initialDetent="large" surface="plain">
      <div className="roul-board">
        <p className="roul-board-note">{t('押中單號回購 36.00x · 機率 2.70%')}</p>
        <div className="roul-board-zero">{cell(0)}</div>
        <div className="roul-board-grid">{rows.map((r) => r.map(cell))}</div>
      </div>
    </Sheet>
  );
}
