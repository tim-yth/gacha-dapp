// 遊戲: category segmented control + App Store style rows with 「開始」.
import { Page } from '../app/Page';
import { AccountButton } from '../app/Avatar';
import { useGamesCategory } from '../app/search';
import { Segmented } from '../ui/controls';
import { CATEGORIES, GAMES } from '../../shared/catalog';
import { GameGrid, GameRow } from './parts';
import { useDesktop } from '../ui/breakpoints';
import { t } from '../lib/i18n';

const OPTIONS = [{ value: 'all', label: '全部' }, ...CATEGORIES.map((c) => ({ value: c.id as string, label: c.name }))];

export default function Games() {
  const [cat, setCat] = useGamesCategory();
  const list = cat === 'all' ? GAMES : GAMES.filter((g) => g.category === cat);
  const blurb = CATEGORIES.find((c) => c.id === cat)?.blurb;
  const desktop = useDesktop();
  return (
    <Page title={t('遊戲')} large accessory={<AccountButton />}>
      <div className="games-tabs" style={{ padding: '6px var(--gutter) 0' }}>
        <Segmented label={t('分類')} size="small" fit value={cat} onChange={setCat} options={OPTIONS.map((o) => ({ ...o, label: t(o.label) }))} />
      </div>
      <p className="t-footnote t-2" style={{ padding: '10px 20px 8px', minHeight: 36 }}>
        {blurb ? t(blurb) : t('{length} 款遊戲，每一局都會開出一張收藏卡', { length: GAMES.length })}
      </p>
      {desktop ? (
        <GameGrid games={list} showRtp />
      ) : (
        <div className="surface" style={{ margin: '0 var(--gutter)', overflow: 'hidden', paddingBlock: 4 }}>
          {list.map((g) => (
            <GameRow key={g.id} game={g} />
          ))}
        </div>
      )}
    </Page>
  );
}
