// 餘額明細: every balance change, newest first, grouped by day (Wallet style).
import { useEffect, useState } from 'react';
import { Page } from '../app/Page';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { getLedger } from '../api/endpoints';
import type { LedgerEntryDTO } from '../../shared/api-types';
import { useResource } from '../lib/data';
import { dayKey, fmtClock, fmtDay, fmtMoney, fmtSigned } from '../lib/format';
import { ConnectionError, LoadingRows } from './parts';
import type { IconName } from '../ui/icons';
import { t } from '../lib/i18n';

const KIND: Record<LedgerEntryDTO['kind'], { label: string; icon: IconName; color: string }> = {
  grant: { label: '新帳號贈送', icon: 'gift', color: 'var(--sys-pink)' },
  faucet: { label: '領取測試額度', icon: 'plus.circle', color: 'var(--sys-blue)' },
  bet: { label: '開局', icon: 'gamecontroller', color: 'var(--sys-indigo)' },
  buyback: { label: '賣回', icon: 'banknote', color: 'var(--sys-green)' },
  adjust: { label: '調整', icon: 'slider', color: 'var(--sys-gray)' },
  deposit: { label: '儲值', icon: 'arrow.down', color: 'var(--sys-teal)' },
  withdraw: { label: '提領', icon: 'arrow.up', color: 'var(--sys-orange)' },
  withdraw_refund: { label: '提領退回', icon: 'arrow.uturn.left', color: 'var(--sys-purple)' },
};

export default function Ledger() {
  const res = useResource('ledger', (s) => getLedger(null, s));
  const [more, setMore] = useState<LedgerEntryDTO[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    setMore([]);
    setCursor(res.data?.nextCursor ?? null);
  }, [res.data]);

  const entries = [...(res.data?.entries ?? []), ...more];
  const groups: { key: string; title: string; items: LedgerEntryDTO[] }[] = [];
  for (const e of entries) {
    const k = dayKey(e.createdAt);
    let g = groups[groups.length - 1];
    if (!g || g.key !== k) groups.push((g = { key: k, title: fmtDay(e.createdAt), items: [] }));
    g.items.push(e);
  }

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const r = await getLedger(cursor);
      setMore((m) => [...m, ...r.entries]);
      setCursor(r.nextCursor);
    } catch {
      /* keep the button; try again */
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Page title={t('餘額明細')} width="reading">
      {res.error && !res.data ? <ConnectionError message={res.error} onRetry={res.reload} /> : null}
      {!res.data && !res.error ? <LoadingRows rows={6} icon={30} /> : null}
      {res.data && entries.length === 0 ? <EmptyState icon="list.bullet" title={t('還沒有明細')} message={t('開局、賣回和領取額度都會記在這裡。')} /> : null}

      {groups.length > 0 ? (
        <List>
          {groups.map((g) => (
            <Section key={g.key} header={g.title}>
              {g.items.map((e) => {
                const k = KIND[e.kind] ?? KIND.adjust;
                return (
                  <Row
                    key={e.id}
                    icon={k.icon}
                    iconColor={k.color}
                    title={t(k.label)}
                    subtitle={fmtClock(e.createdAt)}
                    wrap
                    trailing={
                      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 1 }}>
                        <span className="t-num t-headline" style={{ color: e.amount > 0 ? 'var(--win)' : 'var(--label)' }}>
                          {fmtSigned(e.amount)}
                        </span>
                        <span className="t-num t-footnote t-2">{t('餘額 {balance}', { balance: fmtMoney(e.balanceAfter) })}</span>
                      </span>
                    }
                  />
                );
              })}
            </Section>
          ))}
        </List>
      ) : null}

      {cursor ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0 24px' }}>
          <Button tone="gray" loading={loadingMore} onClick={() => void loadMore()}>
            {t('載入更多')}
          </Button>
        </div>
      ) : null}
    </Page>
  );
}
