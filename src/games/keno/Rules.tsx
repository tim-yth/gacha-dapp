// Rules for the info sheet: how to play and the pay table with the chance of
// each hit count (exact, from the engine).
import { KENO_PAY, kenoChance } from '../../../shared/games/keno';
import { fmtMult } from '../../lib/format';
import { t } from '../../lib/i18n';

const ROWS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

function chance(p: number): string {
  if (p >= 0.001) return `${(p * 100).toFixed(2)}%`;
  return t('約 1/{n}', { n: Math.round(1 / p).toLocaleString('en-US') });
}

export function Rules() {
  return (
    <div className="keno-rules">
      <p>{t('從 1 到 40 選 10 個號碼，每局開出 10 個號碼。你選的號碼被開出越多個，回購越高。')}</p>
      <table className="keno-rules-table">
        <thead>
          <tr>
            <th>{t('中幾個')}</th>
            <th>{t('倍率')}</th>
            <th>{t('機率')}</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((k) => {
            const m = KENO_PAY[k] ?? 0;
            return (
              <tr key={k} data-tier={m > 1 ? 'win' : m > 0 ? 'part' : 'none'}>
                <td>{t('{n} 個', { n: k })}</td>
                <td>{fmtMult(m)}</td>
                <td>{chance(kenoChance(k))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>{t('中 0 到 2 個沒有回購；中 3 或 4 個會拿回一部分；中 5 個以上回購超過下注。選好的號碼會留到下一局，也可以按「隨機選號」一次選好 10 個。')}</p>
    </div>
  );
}
