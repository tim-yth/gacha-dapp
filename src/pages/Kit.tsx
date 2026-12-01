// Dev-only gallery of every UI primitive and state (/kit).
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  AmountField,
  AppIcon,
  Badge,
  Button,
  EmptyState,
  GlassSurface,
  ICON_NAMES,
  Icon,
  IconButton,
  List,
  NumberTicker,
  RarityBadge,
  Row,
  Section,
  Segmented,
  Sheet,
  Skeleton,
  SkeletonText,
  Slider,
  Stepper,
  Switch,
  TextField,
  showAlert,
  showBanner,
} from '../ui';
import type { Detent } from '../ui';
import { setSetting, useSettings } from '../lib/settings';
import type { GlassPref, ThemePref } from '../lib/settings';
import { fmtMoney } from '../lib/format';
import { GAMES } from '../../shared/catalog';

function Block({ title, children, pad = true }: { title: string; children: ReactNode; pad?: boolean }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 className="t-title3" style={{ padding: '0 20px' }}>
        {title}
      </h2>
      <div style={pad ? { padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 12 } : undefined}>{children}</div>
    </section>
  );
}

function Wrap({ children, gap = 10 }: { children: ReactNode; gap?: number }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap }}>{children}</div>;
}

export default function Kit({ extra }: { extra?: ReactNode }) {
  const s = useSettings();
  const [seg, setSeg] = useState('all');
  const [seg2, setSeg2] = useState(1);
  const [sw, setSw] = useState(true);
  const [sw2, setSw2] = useState(false);
  const [sl, setSl] = useState(49.5);
  const [st, setSt] = useState(3);
  const [amt, setAmt] = useState(10);
  const [txt, setTxt] = useState('');
  const [sheet, setSheet] = useState<Detent[] | null>(null);
  const [num, setNum] = useState(1234.5);
  const [loading, setLoading] = useState(false);

  return (
    <div style={{ position: 'absolute', inset: 0, overflowY: 'auto', background: 'var(--bg-grouped)' }}>
      <div style={{ padding: 'calc(var(--safe-top) + 12px) 0 calc(var(--safe-bottom) + 60px)', display: 'flex', flexDirection: 'column', gap: 32 }}>
        <header style={{ padding: '0 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h1 className="t-large-title">元件</h1>
          <IconButton icon="info" label="說明" onClick={() => showAlert({ title: '元件總覽', message: '這頁只在開發時出現。' })} />
        </header>

        <Block title="外觀">
          <Segmented<ThemePref>
            label="外觀"
            value={s.theme}
            onChange={(v) => setSetting('theme', v)}
            options={[
              { value: 'auto', label: '自動' },
              { value: 'light', label: '淺色' },
              { value: 'dark', label: '深色' },
            ]}
          />
          <Segmented<GlassPref>
            label="玻璃效果"
            value={s.glass}
            onChange={(v) => setSetting('glass', v)}
            options={[
              { value: 'clear', label: '清透' },
              { value: 'default', label: '預設' },
              { value: 'tinted', label: '霧面' },
            ]}
          />
        </Block>

        <Block title="字級">
          <div className="t-large-title">大標題 Large 34</div>
          <div className="t-title1">標題一 Title 28</div>
          <div className="t-title2">標題二 Title 22</div>
          <div className="t-title3">標題三 Title 20</div>
          <div className="t-headline">重點 Headline 17</div>
          <div className="t-body">內文 Body 17：每一局都會開出一張收藏卡。</div>
          <div className="t-callout">說明 Callout 16</div>
          <div className="t-subhead t-2">副標 Subhead 15</div>
          <div className="t-footnote t-2">註腳 Footnote 13</div>
          <div className="t-caption1 t-2">說明文字 Caption 12</div>
          <div className="t-caption2 t-3">最小 Caption 11</div>
          <div className="t-num t-title1">1,234.50 USDT · 2.35x</div>
        </Block>

        <Block title="按鈕">
          <Wrap>
            <Button size="large">開始</Button>
            <Button size="large" tone="secondary">
              再來一局
            </Button>
          </Wrap>
          <Wrap>
            <Button tone="success">領取 2.35x</Button>
            <Button tone="destructive">放棄</Button>
            <Button tone="gray" size="small">
              開始
            </Button>
            <Button tone="plain">全部</Button>
          </Wrap>
          <Wrap>
            <Button icon="plus" size="small">
              儲值
            </Button>
            <Button tone="secondary" size="small" icon="list.bullet">
              明細
            </Button>
            <Button size="small" disabled>
              不可用
            </Button>
            <Button
              loading={loading}
              onClick={() => {
                setLoading(true);
                window.setTimeout(() => setLoading(false), 1500);
              }}
            >
              載入中示範
            </Button>
          </Wrap>
          <Button size="large" full detail="下注 10.00 USDT">
            開始
          </Button>
          <Wrap>
            <IconButton icon="chevron.left" label="返回" />
            <IconButton icon="info" label="資訊" />
            <IconButton icon="xmark" label="關閉" />
            <IconButton icon="checkmark" label="完成" tone="primary" />
            <IconButton icon="ellipsis" label="更多" size="small" />
            <IconButton icon="magnifyingglass" label="搜尋" size="large" />
          </Wrap>
        </Block>

        <Block title="玻璃">
          <div
            style={{
              position: 'relative',
              height: 190,
              borderRadius: 26,
              overflow: 'hidden',
              background: `url(${GAMES[1].cover}) center/cover`,
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <GlassSurface radius={999} style={{ padding: '12px 22px', display: 'flex', gap: 14, alignItems: 'center' }}>
              <Icon name="house" filled size={24} style={{ color: 'var(--tint)' }} />
              <Icon name="gamecontroller" size={24} />
              <Icon name="cards" size={24} />
              <Icon name="clock" size={24} />
            </GlassSurface>
            <div style={{ position: 'absolute', bottom: 12, right: 12, display: 'flex', gap: 8 }}>
              <IconButton icon="chevron.left" label="返回" />
              <Button>開始</Button>
            </div>
          </div>
        </Block>

        <Block title="分段控制">
          <Segmented
            label="分類"
            value={seg}
            onChange={setSeg}
            options={[
              { value: 'all', label: '全部' },
              { value: 'originals', label: '快玩' },
              { value: 'ladder', label: '闖關' },
              { value: 'cards', label: '紙牌' },
            ]}
          />
          <Segmented
            label="風險"
            size="small"
            value={seg2}
            onChange={setSeg2}
            options={[
              { value: 0, label: '低' },
              { value: 1, label: '中' },
              { value: 2, label: '高' },
            ]}
          />
        </Block>

        <Block title="開關、滑桿、步進">
          <Wrap gap={16}>
            <Switch checked={sw} onChange={setSw} label="音效" />
            <Switch checked={sw2} onChange={setSw2} label="快速開卡" />
            <Switch checked={false} onChange={() => {}} label="停用" disabled />
            <Stepper value={st} onChange={setSt} min={1} max={9} label="排數" />
            <span className="t-num t-headline">{st}</span>
          </Wrap>
          <div>
            <div className="t-footnote t-2" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>勝率</span>
              <span className="t-num">{sl.toFixed(2)}%</span>
            </div>
            <Slider value={sl} onChange={setSl} min={2} max={98} step={0.5} label="勝率" valueText={`勝率 ${sl}%`} />
          </div>
        </Block>

        <Block title="金額">
          <AmountField value={amt} onChange={setAmt} min={0.1} max={1000} />
          <AmountField value={amt} onChange={setAmt} min={0.1} max={1000} disabled />
          <TextField value={txt} onChange={setTxt} icon="magnifyingglass" placeholder="搜尋遊戲" />
        </Block>

        <Block title="清單" pad={false}>
          <List>
            <Section header="偏好" footer="關掉後所有動畫都改成淡入淡出。">
              <Row icon="appearance" iconColor="var(--sys-blue)" title="外觀" detail="自動" chevron onClick={() => {}} />
              <Row icon="speaker.wave" iconColor="var(--sys-pink)" title="音效" trailing={<Switch checked={sw} onChange={setSw} label="音效" />} />
              <Row icon="haptics" iconColor="var(--sys-orange)" title="觸感回饋" trailing={<Switch checked={sw2} onChange={setSw2} label="觸感回饋" />} />
              <Row icon="slowmo" iconColor="var(--sys-indigo)" title="減少動態" subtitle="切換畫面時只淡入淡出" trailing={<Switch checked={false} onChange={() => {}} label="減少動態" />} />
            </Section>
            <Section header="可賣回">
              {GAMES.slice(0, 3).map((g, i) => (
                <Row
                  key={g.id}
                  leading={<AppIcon src={g.coverSmall} size={44} />}
                  leadingSize={44}
                  title={g.name}
                  subtitle={`回購價 ${fmtMoney(12.4 * (i + 1))} USDT`}
                  trailing={<Badge color={i === 0 ? 'var(--loss)' : 'var(--warning)'}>{i === 0 ? '0:42' : '5 小時'}</Badge>}
                  onClick={() => showBanner({ title: g.name, subtitle: '點了一列' })}
                  swipeActions={[
                    { label: '賣回', icon: 'banknote', color: 'var(--win)', onAction: () => showBanner({ title: `＋${fmtMoney(12.4)} USDT`, subtitle: '已賣回', tone: 'win', icon: 'banknote', iconColor: 'var(--win)' }) },
                    { label: '收藏', icon: 'bookmark', color: 'var(--sys-indigo)', onAction: () => showBanner({ title: '已收藏', subtitle: g.name, icon: 'bookmark' }) },
                  ]}
                />
              ))}
            </Section>
            <Section>
              <Row title="中斷連接" tone="destructive" onClick={() => {}} />
            </Section>
          </List>
        </Block>

        <Block title="面板、提示、橫幅">
          <Wrap>
            <Button tone="secondary" onClick={() => setSheet(['medium', 'large'])}>
              中／大面板
            </Button>
            <Button tone="secondary" onClick={() => setSheet(['large'])}>
              大面板
            </Button>
            <Button tone="secondary" onClick={() => setSheet(['fit'])}>
              內容高度
            </Button>
          </Wrap>
          <Wrap>
            <Button
              tone="secondary"
              onClick={async () => {
                const v = await showAlert({
                  title: '全部賣回？',
                  message: '3 張卡合計 37.20 USDT 會回到餘額。',
                  actions: [
                    { label: '取消', value: 'no', tone: 'cancel' },
                    { label: '全部賣回', value: 'yes', tone: 'primary' },
                  ],
                });
                if (v === 'yes') showBanner({ title: '＋37.20 USDT', subtitle: '已賣回 3 張', tone: 'win', icon: 'banknote', iconColor: 'var(--win)' });
              }}
            >
              提示
            </Button>
            <Button tone="secondary" onClick={() => showBanner({ title: '＋24.50 USDT', subtitle: 'SR 霜月兔', tone: 'win', image: '/assets/cards/c06.svg', trailing: '2.45x' })}>
              贏
            </Button>
            <Button tone="secondary" onClick={() => showBanner({ title: '這局沒中', subtitle: 'N 石頭蟹 · 已放進收藏', tone: 'loss', image: '/assets/cards/c14.svg' })}>
              輸
            </Button>
            <Button tone="secondary" onClick={() => showBanner({ title: '餘額不足', subtitle: '先到儲值領取測試額度', tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' })}>
              錯誤
            </Button>
          </Wrap>
        </Block>

        <Block title="圖示、徽章、讀取">
          <Wrap>
            {GAMES.slice(0, 4).map((g, i) => (
              <AppIcon key={g.id} src={g.coverSmall} srcLarge={g.cover} size={[40, 52, 64, 88][i]} alt={g.name} />
            ))}
          </Wrap>
          <Wrap>
            <RarityBadge rarity="N" />
            <RarityBadge rarity="R" />
            <RarityBadge rarity="SR" />
            <RarityBadge rarity="SSR" />
            <RarityBadge rarity="UR" />
          </Wrap>
          <Wrap>
            <Badge color="var(--tint)">測試網</Badge>
            <Badge color="var(--sys-indigo)">實體</Badge>
            <Badge color="var(--win)" dot>
              可賣回
            </Badge>
            <Badge color="var(--warning)" variant="filled" size="small">
              5 小時
            </Badge>
            <ActivityIndicator />
            <ActivityIndicator size={28} />
          </Wrap>
          <Wrap>
            <span className="t-num t-large-title">
              <NumberTicker value={num} format={fmtMoney} />
            </span>
            <Button size="small" tone="secondary" onClick={() => setNum((n) => n + 24.5)}>
              ＋
            </Button>
            <Button size="small" tone="secondary" onClick={() => setNum((n) => Math.max(0, n - 10))}>
              －
            </Button>
          </Wrap>
        </Block>

        <Block title="空白與載入">
          <div className="surface">
            <EmptyState icon="tray" title="還沒有卡片" message="玩一局，開出你的第一張收藏卡。" action={<Button tone="gray">去玩一局</Button>} />
          </div>
          <div className="surface" style={{ padding: 16, display: 'flex', gap: 12, alignItems: 'center' }}>
            <Skeleton width={52} height={52} radius={12} />
            <div style={{ flex: 1 }}>
              <SkeletonText lines={2} />
            </div>
          </div>
        </Block>

        <Block title="圖示">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))', gap: 10 }}>
            {ICON_NAMES.map((n) => (
              <div key={n} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Icon name={n} size={26} />
                  {['house', 'gamecontroller', 'cards', 'clock', 'checkmark.circle', 'star', 'bolt', 'bookmark', 'exclamationmark.triangle', 'person'].includes(n) ? (
                    <Icon name={n} size={26} filled style={{ color: 'var(--tint)' }} />
                  ) : null}
                </div>
                <span className="t-caption2 t-3" style={{ textAlign: 'center' }}>
                  {n}
                </span>
              </div>
            ))}
          </div>
        </Block>

        {extra}
      </div>

      <Sheet
        open={!!sheet}
        onClose={() => setSheet(null)}
        detents={sheet ?? ['medium']}
        title={sheet?.includes('fit') ? '連接錢包' : '玩法說明'}
        footer={sheet?.includes('fit') ? <Button full size="large" onClick={() => setSheet(null)}>完成</Button> : undefined}
      >
        <List>
          <Section header="內容">
            {Array.from({ length: sheet?.includes('fit') ? 3 : 14 }, (_, i) => (
              <Row key={i} title={`第 ${i + 1} 列`} detail="說明" chevron onClick={() => {}} />
            ))}
          </Section>
        </List>
      </Sheet>
    </div>
  );
}
