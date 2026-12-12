// 紀錄: rounds grouped by day (Wallet style), filter by game, load more.
import { useEffect, useState } from 'react';
import { Page } from '../app/Page';
import { AccountButton } from '../app/Avatar';
import { push, switchTab } from '../app/nav';
import { Button } from '../ui/Button';
import { AppIcon, EmptyState } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/icons';
import { listPlays } from '../api/endpoints';
import type { PlayDTO } from '../../shared/api-types';
import { GAMES, GAME_BY_ID } from '../../shared/catalog';
import type { GameId } from '../../shared/catalog';
import { useResource } from '../lib/data';
import { dayKey, fmtClock, fmtDay, fmtMoney, fmtMult } from '../lib/format';
import { ConnectionError, LoadingRows } from './parts';
import { getLocale, t } from '../lib/i18n';

function Amounts({ p }: { p: PlayDTO }) {
  const active = p.status === 'active';
  const mult = p.mult ?? 0;
  const color = active ? 'var(--label-2)' : mult > 1 ? 'var(--win)' : mult === 1 ? 'var(--label)' : 'var(--loss)';
  return (
    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 1 }}>
      <span className="t-num t-headline" style={{ color }}>
        {active ? t('進行中') : fmtMult(mult)}
      </span>
      <span className="t-num t-footnote t-2">{active ? t('下注 {stake}', { stake: fmtMoney(p.stake) }) : `${fmtMoney(p.stake)} → ${fmtMoney(p.payout ?? 0)}`}</span>
    </span>
  );
}

export function PlayRow({ p }: { p: PlayDTO }) {
  const g = GAME_BY_ID[p.game];
  return (
    <Row
      leading={g ? <AppIcon src={g.coverSmall} size={40} alt="" /> : null}
      leadingSize={40}
      title={g ? t(g.name) : p.game}
      subtitle={`${fmtClock(p.createdAt)}${p.summary && getLocale() === 'zh-Hant' ? ` · ${p.summary}` : ''}`}
      trailing={<Amounts p={p} />}
      onClick={() => push(`/activity/${encodeURIComponent(p.id)}`)}
    />
  );
}

export default function Activity() {
  const [game, setGame] = useState<GameId | null>(null);
  const [picker, setPicker] = useState(false);
  const [more, setMore] = useState<PlayDTO[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const res = useResource(`plays/${game ?? 'all'}`, (s) => listPlays({ game: game ?? undefined, limit: 50 }, s));

  useEffect(() => {
    setMore([]);
    setCursor(res.data?.nextCursor ?? null);
  }, [res.data]);

  const plays = [...(res.data?.plays ?? []), ...more];
  const groups: { key: string; title: string; items: PlayDTO[] }[] = [];
  for (const p of plays) {
    const k = dayKey(p.createdAt);
    let g = groups[groups.length - 1];
    if (!g || g.key !== k) groups.push((g = { key: k, title: fmtDay(p.createdAt), items: [] }));
    g.items.push(p);
  }

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const r = await listPlays({ game: game ?? undefined, cursor, limit: 50 });
      setMore((m) => [...m, ...r.plays]);
      setCursor(r.nextCursor);
    } catch {
      /* the button stays; try again */
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Page title={t('紀錄')} large accessory={<AccountButton />}>
      <div style={{ padding: '4px var(--gutter) 14px', display: 'flex' }}>
        <Button size="small" tone="gray" onClick={() => setPicker(true)}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {game ? t(GAME_BY_ID[game].name) : t('全部遊戲')}
            <Icon name="chevron.down" size={14} weight={2.4} />
          </span>
        </Button>
      </div>
      {res.error ? (
        <ConnectionError message={res.error} onRetry={res.reload} />
      ) : !res.data ? (
        <LoadingRows rows={6} icon={40} />
      ) : plays.length === 0 ? (
        <EmptyState
          icon="clock"
          title={game ? t('這款遊戲還沒有紀錄') : t('還沒有紀錄')}
          message={t('玩過的每一局都會出現在這裡，也能逐局驗證結果。')}
          action={<Button tone="gray" onClick={() => switchTab('games', { popToRoot: true })}>{t('去玩一局')}</Button>}
        />
      ) : (
        <List className="pg-narrow">
          {groups.map((g) => (
            <Section key={g.key} header={g.title}>
              {g.items.map((p) => (
                <PlayRow key={p.id} p={p} />
              ))}
            </Section>
          ))}
          {cursor ? (
            <Button tone="gray" full loading={loadingMore} onClick={loadMore}>
              {t('載入更早的紀錄')}
            </Button>
          ) : null}
        </List>
      )}
      <Sheet open={picker} onClose={() => setPicker(false)} title={t('篩選遊戲')} detents={['medium', 'large']}>
        <List>
          <Section>
            <Row title={t('全部遊戲')} trailing={game === null ? <Icon name="checkmark" size={18} weight={2.4} style={{ color: 'var(--tint)' }} /> : null} onClick={() => { setGame(null); setPicker(false); }} />
            {GAMES.map((g) => (
              <Row
                key={g.id}
                leading={<AppIcon src={g.coverSmall} size={30} alt="" />}
                title={t(g.name)}
                trailing={game === g.id ? <Icon name="checkmark" size={18} weight={2.4} style={{ color: 'var(--tint)' }} /> : null}
                onClick={() => {
                  setGame(g.id);
                  setPicker(false);
                }}
              />
            ))}
          </Section>
        </List>
      </Sheet>
    </Page>
  );
}
