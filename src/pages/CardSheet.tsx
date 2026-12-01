// Card detail sheet: big interactive card face (holo follows the finger),
// round info, and sell back / keep for cards still in the buyback window.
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
import { keepCards, sellCards } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { CardFace } from '../game-kit/CardFace';
import { bumpData, useNow } from '../lib/data';
import { fmtCountdown, fmtMoney, fmtMult, fmtTime } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { push } from '../app/nav';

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
  const [busy, setBusy] = useState<null | 'sell' | 'keep'>(null);
  const canSell = !!card && card.status === 'escrow' && card.buyback > 0 && (!card.expiresAt || card.expiresAt > now);

  const act = async (kind: 'sell' | 'keep') => {
    if (!card) return;
    setBusy(kind);
    try {
      if (kind === 'sell') {
        const res = await sellCards({ ids: [card.id] });
        sfx('coin');
        haptic('success');
        showBanner({ title: `已賣回 ＋${fmtMoney(res.total || card.buyback)} USDT`, subtitle: `${card.rarity} ${d?.name ?? ''}`, tone: 'win', image: d?.art });
      } else {
        await keepCards([card.id]);
        haptic('light');
        showBanner({ title: '已收藏', subtitle: `${card.rarity} ${d?.name ?? ''}`, image: d?.art });
      }
      bumpData();
      onClose();
    } catch (e) {
      haptic('error');
      showBanner({ title: e instanceof ApiFailure ? e.message : '沒有完成，請再試一次', tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      detents={['large']}
      title={d?.name}
      footer={
        canSell ? (
          <div style={{ display: 'flex', gap: 10 }}>
            <Button size="large" tone="primary" style={{ flex: 1.6 }} loading={busy === 'sell'} disabled={busy === 'keep'} onClick={() => act('sell')} feedback={false}>
              賣回 {fmtMoney(card!.buyback)} USDT
            </Button>
            <Button size="large" tone="secondary" style={{ flex: 1 }} loading={busy === 'keep'} disabled={busy === 'sell'} onClick={() => act('keep')}>
              收藏
            </Button>
          </div>
        ) : undefined
      }
    >
      {d ? (
        <>
          <div style={{ display: 'grid', placeItems: 'center', padding: '6px 0 24px' }}>
            <div style={{ width: 'min(68vw, 280px)' }}>
              <CardFace cardId={d.id} rarity={card?.rarity ?? d.rarity} interactive />
            </div>
          </div>
          <List>
            {card ? (
              <Section header="這張卡">
                <Row title="回購價" detail={<span className="t-num">{fmtMoney(card.buyback)} USDT</span>} />
                <Row title="倍率" detail={<span className="t-num" style={{ color: card.mult > 1 ? 'var(--win)' : undefined }}>{fmtMult(card.mult)}</span>} />
                <Row title="狀態" detail={STATUS_LABEL[card.status]} />
                {canSell && card.expiresAt ? <Row title="剩餘時間" detail={<span className="t-num">{fmtCountdown(card.expiresAt - now)}</span>} /> : null}
                <Row title="取得時間" detail={fmtTime(card.obtainedAt)} />
                <Row title="來自" detail={GAME_BY_ID[card.game]?.name} chevron onClick={() => { onClose(); push(`/activity/${encodeURIComponent(card.playId)}`); }} />
              </Section>
            ) : null}
            <Section header="卡片資料" footer={d.backing === 'physical' ? '這是實體卡，兌換實體在正式上線後開放。' : undefined}>
              <Row title="稀有度" trailing={<RarityBadge rarity={d.rarity} />} />
              <Row title="系列" detail={d.series} />
              <Row title="編號" detail={<span className="t-num">{d.cert}</span>} />
              <Row title="參考價" detail={<span className="t-num">{fmtMoney(d.refBuyback)} USDT</span>} />
              {owned !== undefined ? <Row title="我擁有" detail={`${owned} 張`} /> : null}
              {d.backing === 'physical' ? <Row title="類型" trailing={<Badge color="var(--sys-indigo)">實體</Badge>} /> : null}
            </Section>
            <p className="t-footnote t-2 t-pretty" style={{ padding: '0 20px' }}>
              參考價是下注 10 USDT 時的大約回購價；實際回購價等於那一局的下注乘以倍率。{RARITY_LABEL[d.rarity]}卡由那一局的倍率決定。
            </p>
          </List>
        </>
      ) : null}
    </Sheet>
  );
}
