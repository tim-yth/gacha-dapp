// 搜尋: live filter from the bottom search field; featured games when empty.
import { Page } from '../app/Page';
import { useSearchQuery, setGamesCategory } from '../app/search';
import { switchTab } from '../app/nav';
import { AppIcon, EmptyState } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { CATEGORIES, GAMES } from '../../shared/catalog';
import type { GameMeta } from '../../shared/catalog';
import { GameGrid, GameRow, openGame } from './parts';
import { useDesktop } from '../ui/breakpoints';
import { t, tn } from '../lib/i18n';

function matches(g: GameMeta, q: string): boolean {
  const cat = CATEGORIES.find((c) => c.id === g.category)?.name ?? '';
  // Matches the names in the chosen language as well as the original ones.
  const hay = `${g.name} ${g.pitch} ${cat} ${t(g.name)} ${t(g.pitch)} ${cat ? t(cat) : ''} ${g.id}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

export default function Search() {
  const query = useSearchQuery().trim();
  const results = query ? GAMES.filter((g) => matches(g, query)) : [];
  const featured = GAMES.filter((g) => g.featured);
  const desktop = useDesktop();

  return (
    <Page title={t('搜尋')} large>
      {query ? (
        results.length ? (
          <>
            <p className="t-footnote t-2" style={{ padding: '4px 20px 8px' }}>
              {tn('{count} 款遊戲', results.length, { count: results.length })}
            </p>
            {desktop ? (
              <GameGrid games={results} showRtp />
            ) : (
              <div className="surface" style={{ margin: '0 var(--gutter)', overflow: 'hidden', paddingBlock: 4 }}>
                {results.map((g) => (
                  <GameRow key={g.id} game={g} />
                ))}
              </div>
            )}
          </>
        ) : (
          <EmptyState icon="magnifyingglass" title={t('沒有符合的遊戲')} message={t('找不到和「{query}」有關的遊戲，換個關鍵字試試。', { query })} />
        )
      ) : (
        <div className="pg-stack">
          <section>
            <div className="shelf-head">
              <div className="shelf-title">{t('精選')}</div>
            </div>
            {desktop ? (
              <GameGrid games={featured} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '18px 12px', padding: '0 var(--gutter)' }}>
                {featured.map((g) => (
                  <button key={g.id} type="button" data-press="soft" onClick={() => openGame(g.id)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <AppIcon src={g.coverSmall} srcLarge={g.cover} size={84} alt="" />
                    <span className="t-footnote t-emph t-clip" style={{ maxWidth: '100%' }}>
                      {t(g.name)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
          <List className="pg-narrow">
            <Section header={t('分類')}>
              {CATEGORIES.map((c) => (
                <Row
                  key={c.id}
                  title={t(c.name)}
                  subtitle={t(c.blurb)}
                  detail={t('{length} 款', { length: GAMES.filter((g) => g.category === c.id).length })}
                  chevron
                  wrap
                  onClick={() => {
                    setGamesCategory(c.id);
                    switchTab('games', { popToRoot: true });
                  }}
                />
              ))}
            </Section>
          </List>
        </div>
      )}
    </Page>
  );
}
