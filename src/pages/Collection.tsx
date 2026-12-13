// 收藏: 可賣回 (countdowns, swipe actions, 全部賣回) · 已收藏 (card gallery) · 圖鑑 (all 20 cards).
import { useState } from 'react';
import { Page } from '../app/Page';
import { AccountButton } from '../app/Avatar';
import { switchTab } from '../app/nav';
import { Segmented } from '../ui/controls';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { showAlert, showBanner } from '../ui/feedback';
import { getCardSummary, listCards, sellCards } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import type { CardDTO } from '../../shared/api-types';
import { CARDS, CARD_BY_ID, RARITY_LABEL } from '../../shared/cards';
import type { CardDef } from '../../shared/cards';
import { GAME_BY_ID } from '../../shared/catalog';
import { CardFace, CardThumb } from '../game-kit/CardFace';
import { bumpData, useNow, useResource } from '../lib/data';
import { fmtCountdown, fmtMoney, fmtMult } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { CardSheet } from './CardSheet';
import { useDesktop } from '../ui/breakpoints';
import { ConnectionError, CountdownChip, LoadingRows } from './parts';
import { t, tn } from '../lib/i18n';

type Tab = 'escrow' | 'kept' | 'dex';

function fail(e: unknown) {
  haptic('error');
  showBanner({ title: e instanceof ApiFailure ? e.message : t('沒有完成，請再試一次'), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
}

export default function Collection() {
  const [tab, setTab] = useState<Tab>('escrow');
  const [card, setCard] = useState<CardDTO | null>(null);
  const [def, setDef] = useState<CardDef | null>(null);
  const summary = useResource('cards/summary', (s) => getCardSummary(s));
  return (
    <Page title={t('收藏')} large accessory={<AccountButton />}>
      <div className="collection-tabs" style={{ padding: '6px var(--gutter) 14px' }}>
        <Segmented<Tab>
          label={t('收藏分類')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'escrow', label: summary.data?.escrow.count ? t('可賣回 {count}', { count: summary.data.escrow.count }) : t('可賣回') },
            { value: 'kept', label: t('已收藏') },
            { value: 'dex', label: t('圖鑑') },
          ]}
        />
      </div>
      {tab === 'escrow' ? <EscrowList onOpen={setCard} /> : tab === 'kept' ? <KeptGrid onOpen={setCard} /> : <Dex owned={summary.data?.owned ?? {}} onOpen={setDef} />}
      <CardSheet card={card} def={def} owned={def ? (summary.data?.owned[def.id] ?? 0) : undefined} onClose={() => { setCard(null); setDef(null); }} />
    </Page>
  );
}

function EscrowList({ onOpen }: { onOpen: (c: CardDTO) => void }) {
  const res = useResource('cards/escrow', (s) => listCards({ status: 'escrow', limit: 200 }, s));
  const now = useNow(1000);
  const cards = (res.data?.cards ?? []).filter((c) => !c.expiresAt || c.expiresAt > now).sort((a, b) => (a.expiresAt ?? 0) - (b.expiresAt ?? 0));
  const total = cards.reduce((s, c) => s + c.buyback, 0);
  const soonest = cards[0]?.expiresAt ?? null;
  const desktop = useDesktop();

  const sell = async (ids: string[] | 'all') => {
    try {
      const r = await sellCards(ids === 'all' ? { all: true } : { ids });
      sfx('coin');
      haptic('success');
      showBanner({ title: t('已賣回 ＋{total} USDT', { total: fmtMoney(r.total) }), subtitle: tn('{sold} 張卡', r.sold, { sold: r.sold }), tone: 'win', icon: 'banknote', iconColor: 'var(--win)' });
      res.mutate((d) => (d ? { ...d, cards: d.cards.filter((c) => (ids === 'all' ? false : !ids.includes(c.id))) } : d));
      bumpData();
    } catch (e) {
      fail(e);
    }
  };

  if (res.error) return <ConnectionError message={res.error} onRetry={res.reload} />;
  if (!res.data) return <LoadingRows rows={4} />;
  if (!cards.length)
    return (
      <EmptyState
        icon="tray"
        title={t('沒有可賣回的卡')}
        message={t('每玩一局都會開出一張卡，72 小時內可以照回購價賣回，時間到會自動賣回。')}
        action={<Button tone="gray" onClick={() => switchTab('games', { popToRoot: true })}>{t('去玩一局')}</Button>}
      />
    );

  return (
    <List className="escrow-layout">
      <div className="sum-card">
        <div>
          <div className="t-footnote t-2">{t('可賣回合計')}</div>
          <div className="sum-amount">
            {fmtMoney(total)}
            <small>USDT</small>
          </div>
          <div className="t-footnote t-2" style={{ marginTop: 2 }}>
            {tn('{count} 張', cards.length, { count: cards.length })}{soonest ? t(' · 最快 {v} 後自動賣回', { v: fmtCountdown(soonest - now) }) : ''}
          </div>
        </div>
        <Button
          size="large"
          full
          onClick={async () => {
            const ok = await showAlert({
              title: t('全部賣回？'),
              message: tn('{length} 張卡合計 {total} USDT 會回到餘額。', cards.length, { length: cards.length, total: fmtMoney(total) }),
              actions: [
                { label: t('取消'), value: false, tone: 'cancel' },
                { label: t('全部賣回'), value: true, tone: 'primary' },
              ],
            });
            if (ok) await sell('all');
          }}
          feedback={false}
        >
          {t('全部賣回')}
        </Button>
      </div>
      <Section footer={desktop ? t('點一張卡可以看詳情或賣回。72 小時內沒賣回的卡，時間到會自動照回購價賣回餘額。') : t('左滑可以直接賣回。72 小時內沒賣回的卡，時間到會自動照回購價賣回餘額。')}>
        {cards.map((c) => {
          const d = CARD_BY_ID[c.cardId];
          return (
            <Row
              key={c.id}
              leading={<CardThumb cardId={c.cardId} rarity={c.rarity} size={40} />}
              leadingSize={40}
              title={`${c.rarity} ${d ? t(d.name) : ''}`}
              subtitle={t('回購價 {buyback} · {mult} · {v}', { buyback: fmtMoney(c.buyback), mult: fmtMult(c.mult), v: GAME_BY_ID[c.game] ? t(GAME_BY_ID[c.game].name) : '' })}
              trailing={<CountdownChip expiresAt={c.expiresAt} now={now} />}
              wrap
              onClick={() => onOpen(c)}
              swipeActions={[
                { label: t('賣回'), icon: 'banknote', color: 'var(--win)', onAction: () => void sell([c.id]) },
              ]}
            />
          );
        })}
      </Section>
    </List>
  );
}

function KeptGrid({ onOpen }: { onOpen: (c: CardDTO) => void }) {
  const kept = useResource('cards/kept', (s) => listCards({ status: 'kept', limit: 200 }, s));
  if (kept.error) return <ConnectionError message={kept.error} onRetry={kept.reload} />;
  if (!kept.data) return <LoadingRows rows={3} />;
  const cards = kept.data.cards;
  if (!cards.length) return <EmptyState icon="bookmark" title={t('還沒有收藏的卡')} message={t('沒中獎的卡會留在這裡。')} />;
  return (
    <div className="card-grid">
      {cards.map((c) => (
        <button key={c.id} type="button" className="card-tile" data-press="soft" onClick={() => onOpen(c)}>
          <CardFace cardId={c.cardId} rarity={c.rarity} meta={false} />
          <span className="card-tile-cap">
            {t(RARITY_LABEL[c.rarity])} · {GAME_BY_ID[c.game] ? t(GAME_BY_ID[c.game].name) : null}
          </span>
        </button>
      ))}
    </div>
  );
}

function Dex({ owned, onOpen }: { owned: Record<string, number>; onOpen: (d: CardDef) => void }) {
  const have = CARDS.filter((c) => (owned[c.id] ?? 0) > 0).length;
  return (
    <>
      <p className="t-footnote t-2" style={{ padding: '0 20px 12px' }}>
        {t('已收集 {have} / {length} 張 · 稀有度由每一局的倍率決定', { have, length: CARDS.length })}
      </p>
      <div className="card-grid" data-cols="3">
        {CARDS.map((c) => {
          const n = owned[c.id] ?? 0;
          return (
            <button key={c.id} type="button" className="card-tile" data-press="soft" data-missing={n ? undefined : ''} onClick={() => onOpen(c)}>
              <CardFace cardId={c.id} meta={false} />
              {n > 1 ? <span className="owned-badge">×{n}</span> : null}
              <span className="card-tile-cap">
                {c.rarity} · {t(c.name)}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}
