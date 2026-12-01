// 搜尋: live filter from the bottom search field; featured games when empty.
import { Page } from '../app/Page';
import { useSearchQuery, setGamesCategory } from '../app/search';
import { switchTab } from '../app/nav';
import { AppIcon, EmptyState } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { CATEGORIES, GAMES } from '../../shared/catalog';
import type { GameMeta } from '../../shared/catalog';
import { GameRow, openGame } from './parts';

function matches(g: GameMeta, q: string): boolean {
  const cat = CATEGORIES.find((c) => c.id === g.category)?.name ?? '';
  const hay = `${g.name} ${g.pitch} ${cat} ${g.id}`.toLowerCase();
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

  return (
    <Page title="搜尋" large>
      {query ? (
        results.length ? (
          <>
            <p className="t-footnote t-2" style={{ padding: '4px 20px 8px' }}>
              {results.length} 款遊戲
            </p>
            <div className="surface" style={{ margin: '0 var(--gutter)', overflow: 'hidden', paddingBlock: 4 }}>
              {results.map((g) => (
                <GameRow key={g.id} game={g} />
              ))}
            </div>
          </>
        ) : (
          <EmptyState icon="magnifyingglass" title="沒有符合的遊戲" message={`找不到和「${query}」有關的遊戲，換個關鍵字試試。`} />
        )
      ) : (
        <div className="pg-stack">
          <section>
            <div className="shelf-head">
              <div className="shelf-title">精選</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '18px 12px', padding: '0 var(--gutter)' }}>
              {featured.map((g) => (
                <button key={g.id} type="button" data-press="soft" onClick={() => openGame(g.id)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <AppIcon src={g.coverSmall} srcLarge={g.cover} size={84} alt="" />
                  <span className="t-footnote t-emph t-clip" style={{ maxWidth: '100%' }}>
                    {g.name}
                  </span>
                </button>
              ))}
            </div>
          </section>
          <List>
            <Section header="分類">
              {CATEGORIES.map((c) => (
                <Row
                  key={c.id}
                  title={c.name}
                  subtitle={c.blurb}
                  detail={`${GAMES.filter((g) => g.category === c.id).length} 款`}
                  chevron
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
