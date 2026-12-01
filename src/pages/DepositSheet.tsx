// 儲值 sheet: testnet faucet (claim + countdown); mainnet shows 「即將開放」.
import { useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { Badge } from '../ui/display';
import { showBanner } from '../ui/feedback';
import { useAccount } from '../api/account';
import { claimFaucet } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { fmtCountdown, fmtMoney } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { bumpData, useNow } from '../lib/data';

export function DepositSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { account, config, refresh } = useAccount();
  const [busy, setBusy] = useState(false);
  const [nextAt, setNextAt] = useState<number | null>(null);
  const now = useNow(1000);
  const testnet = config?.mode !== 'mainnet';
  const faucet = config?.faucet;
  const readyAt = nextAt ?? account?.faucetNextAt ?? null;
  const waiting = readyAt !== null && readyAt > now;

  const claim = async () => {
    setBusy(true);
    try {
      const res = await claimFaucet();
      setNextAt(res.nextClaimAt);
      haptic('success');
      sfx('coin');
      showBanner({ title: `＋${fmtMoney(faucet?.amount ?? 0)} USDT`, subtitle: '測試額度已加到餘額', tone: 'win', icon: 'gift', iconColor: 'var(--win)' });
      bumpData();
      void refresh();
      onClose();
    } catch (e) {
      haptic('error');
      if (e instanceof ApiFailure && e.code === 'COOLDOWN') {
        const body = e.body as { nextClaimAt?: number } | null;
        if (body?.nextClaimAt) setNextAt(body.nextClaimAt);
      }
      showBanner({ title: e instanceof ApiFailure ? e.message : '領取沒有完成，請再試一次', tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} detents={['fit']} title="儲值">
      <div style={{ padding: '4px 24px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 10 }}>
        <span style={{ width: 64, height: 64, borderRadius: 18, display: 'grid', placeItems: 'center', background: 'var(--win)', color: '#fff' }}>
          <Icon name="gift" size={34} weight={1.8} />
        </span>
        {testnet && faucet ? (
          <>
            <Badge color="var(--tint)">測試網</Badge>
            <div className="t-title2">免費領取測試額度</div>
            <p className="t-subhead t-2 t-pretty" style={{ maxWidth: 300 }}>
              目前是測試版本，餘額只能用來試玩，不能提領。每 {faucet.cooldownMinutes} 分鐘可以領一次 {fmtMoney(faucet.amount)} USDT。
            </p>
            <div style={{ width: '100%', marginTop: 10 }}>
              <Button size="large" full tone="success" loading={busy} disabled={waiting} onClick={claim} feedback={false}>
                {waiting ? `${fmtCountdown(readyAt! - now)} 後可再領` : `領取 ${fmtMoney(faucet.amount)} USDT`}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="t-title2">即將開放</div>
            <p className="t-subhead t-2 t-pretty" style={{ maxWidth: 300 }}>
              正式上線後就能從錢包把 USDT 存進來。
            </p>
            <div style={{ width: '100%', marginTop: 10 }}>
              <Button size="large" full tone="secondary" onClick={onClose}>
                好
              </Button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
