// Card detail sheet: big interactive card face (holo follows the finger),
// round info, and sell back for cards still in the buyback window.
import { useRef, useState } from 'react';
import type { CardDTO } from '../../shared/api-types';
import { CARD_BY_ID, RARITY_LABEL } from '../../shared/cards';
import type { CardDef } from '../../shared/cards';
import { GAME_BY_ID } from '../../shared/catalog';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Badge, RarityBadge } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { showBanner } from '../ui/feedback';
import { sellCards } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { CardFace } from '../game-kit/CardFace';
import { bumpData, useNow } from '../lib/data';
import { fmtCountdown, fmtMoney, fmtMult, fmtTime } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { push } from '../app/nav';
import { t, tn } from '../lib/i18n';

const STATUS_LABEL: Record<CardDTO['status'], string> = {
  escrow: '可賣回',
  sold: '已賣回',
  kept: '已收藏',
  expired: '回購期已過，留在收藏',
};

export function CardSheet({ card: cardIn, def: defIn, owned, onClose }: { card?: CardDTO | null; def?: CardDef | null; owned?: number; onClose: () => void }) {
  const open = !!(cardIn || defIn);
  // Keep showing the last card while the sheet animates away.
  const last = useRef<{ card?: CardDTO | null; def?: CardDef | null }>({});
  if (open) last.current = { card: cardIn, def: defIn };
  const card = open ? cardIn : last.current.card;
  const def = open ? defIn : last.current.def;
  const d = def ?? (card ? CARD_BY_ID[card.cardId] : null);
  const now = useNow(1000);
  const [busy, setBusy] = useState(false);
  const canSell = !!card && card.status === 'escrow' && card.buyback > 0 && (!card.expiresAt || card.expiresAt > now);

  const sell = async () => {
    if (!card) return;
    setBusy(true);
    try {
      const res = await sellCards({ ids: [card.id] });
      sfx('coin');
      haptic('success');
      showBanner({ title: t('已賣回 ＋{v} USDT', { v: fmtMoney(res.total || card.buyback) }), subtitle: `${card.rarity} ${d ? t(d.name) : ''}`, tone: 'win', image: d?.art });
      bumpData();
      onClose();
    } catch (e) {
      haptic('error');
      showBanner({ title: e instanceof ApiFailure ? e.message : t('賣回沒有完成，請再試一次'), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      detents={['large']}
      title={d ? t(d.name) : undefined}
      footer={
        canSell ? (
          <Button size="large" tone="primary" full loading={busy} onClick={() => void sell()} feedback={false}>
            {t('賣回 {buyback} USDT', { buyback: fmtMoney(card!.buyback) })}
          </Button>
        ) : undefined
      }
    >
      {d ? (
        <>
          <div style={{ display: 'grid', placeItems: 'center', padding: '6px 0 24px' }}>
            <div className="cardsheet-face" style={{ width: 'min(68vw, 280px)' }}>
              <CardFace cardId={d.id} rarity={card?.rarity ?? d.rarity} interactive />
            </div>
          </div>
          <List>
            {card ? (
              <Section header={t('這張卡')}>
                <Row title={t('回購價')} detail={<span className="t-num">{fmtMoney(card.buyback)} USDT</span>} />
                <Row title={t('倍率')} detail={<span className="t-num" style={{ color: card.mult > 1 ? 'var(--win)' : undefined }}>{fmtMult(card.mult)}</span>} />
                <Row title={t('狀態')} detail={t(STATUS_LABEL[card.status])} />
                {canSell && card.expiresAt ? <Row title={t('自動賣回倒數')} detail={<span className="t-num">{fmtCountdown(card.expiresAt - now)}</span>} /> : null}
                <Row title={t('取得時間')} detail={fmtTime(card.obtainedAt)} />
                <Row title={t('來自')} detail={GAME_BY_ID[card.game] ? t(GAME_BY_ID[card.game].name) : undefined} chevron onClick={() => { onClose(); push(`/activity/${encodeURIComponent(card.playId)}`); }} />
              </Section>
            ) : null}
            <Section header={t('卡片資料')} footer={d.backing === 'physical' ? t('這是實體卡，兌換實體在正式上線後開放。') : undefined}>
              <Row title={t('稀有度')} trailing={<RarityBadge rarity={d.rarity} />} />
              <Row title={t('系列')} detail={t(d.series)} />
              <Row title={t('編號')} detail={<span className="t-num">{d.cert}</span>} />
              <Row title={t('參考價')} detail={<span className="t-num">{fmtMoney(d.refBuyback)} USDT</span>} />
              {owned !== undefined ? <Row title={t('我擁有')} detail={tn('{owned} 張', owned, { owned })} /> : null}
              {d.backing === 'physical' ? <Row title={t('類型')} trailing={<Badge color="var(--sys-indigo)">{t('實體')}</Badge>} /> : null}
            </Section>
            <p className="t-footnote t-2 t-pretty" style={{ padding: '0 20px' }}>
              {t('參考價是下注 10 USDT 時的大約回購價；實際回購價等於那一局的下注乘以倍率。{rarity}卡由那一局的倍率決定。', { rarity: t(RARITY_LABEL[d.rarity]) })}
            </p>
          </List>
        </>
      ) : null}
    </Sheet>
  );
}
