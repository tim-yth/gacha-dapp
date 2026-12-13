// 提領 sheet: send part of the balance to the signed-in wallet or a usable address from the address
// book (WithdrawAddresses.tsx; wallet and Google accounts) on the chosen network (「網路」, when there
// is more than one; each network has its own address book, the signed-in wallet is on every one).
// Deposits must be played through first (wagerDue). Small amounts are paid automatically within
// minutes; larger ones (or over the 24-hour total) wait for a person to check them first. Recent
// withdrawals (every network) refresh while one is on its way; 取消 until it is being paid.
// TRON: no 「我的錢包」 (wallets keep TRON under another key) — always a saved "T…" address.
import { useEffect, useRef, useState } from 'react';
import type { WithdrawAddressDTO, WithdrawalDTO, WithdrawalStatus } from '../../shared/api-types';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { Badge, NumberTicker } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { AmountField, Segmented } from '../ui/controls';
import { showAlert, showBanner } from '../ui/feedback';
import { useAccount } from '../api/account';
import { addWithdrawAddress, cancelWithdrawal, removeWithdrawAddress, requestWithdrawal } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { fmtMoney, fmtTime } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { bumpData, useNow } from '../lib/data';
import { WalletSheet } from './WalletSheet';
import {
  canCancelWithdrawal, explorerTxUrl, isTron, MoneyHero, MoneyNotice, networkOf, NetworkPicker, networkState, networkSuffix, openExternal, shortAddress,
  useMoney, useNetworkChoice, usePoll, useTokenChoice, withAddresses, WITHDRAW_STATUS, withdrawalInProgress,
} from './money';
import { AddAddressSheet, addressFits, AddressPicker, addressName, fmtDelay, sameAddress } from './WithdrawAddresses';
import { t } from '../lib/i18n';

const NONE: WithdrawalDTO[] = [];
const NO_ADDRESSES: WithdrawAddressDTO[] = [];

/** LIMIT / BAD_INPUT explain themselves (shown in full); anything else is a short banner. */
function showMoneyError(e: unknown, title: string, fallback: string): void {
  if (e instanceof ApiFailure && (e.code === 'LIMIT' || e.code === 'BAD_INPUT')) {
    void showAlert({ title, message: e.message, actions: [{ label: t('好'), value: true, tone: 'primary' }] });
    return;
  }
  showBanner({ title: e instanceof ApiFailure ? e.message : fallback, tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
}

/** Banner when a withdrawal on its way arrives or is refunded while the sheet is open. */
function useStatusNotices(open: boolean, list: WithdrawalDTO[]): void {
  const seen = useRef<Map<string, WithdrawalStatus> | null>(null);
  useEffect(() => {
    if (!open) {
      seen.current = null;
      return;
    }
    const before = seen.current;
    seen.current = new Map(list.map((w) => [w.id, w.status]));
    if (!before) return;
    for (const w of list) {
      const was = before.get(w.id);
      if (!was || was === w.status || !withdrawalInProgress({ ...w, status: was })) continue;
      if (w.status === 'done') {
        haptic('success');
        sfx('coin');
        showBanner({ title: t('已到帳 {amount} {token}', { amount: fmtMoney(w.amount), token: w.token }), subtitle: t('提領已轉到你的錢包'), tone: 'win', icon: 'checkmark', iconColor: 'var(--win)' });
      } else if (w.status === 'failed' || w.status === 'rejected') {
        haptic('error');
        showBanner({
          title: w.status === 'failed' ? t('提領沒有成功') : t('提領未通過'),
          subtitle: t('{amount} {token} 已退回餘額', { amount: fmtMoney(w.amount), token: w.token }),
          tone: 'error',
          icon: 'arrow.uturn.left',
          iconColor: 'var(--loss)',
        });
        bumpData();
      }
    }
  }, [open, list]);
}

export function WithdrawSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { account, config } = useAccount();
  const state = useMoney(open);
  const { money, data, mutate, reload } = state;
  const [network, setNetwork] = useNetworkChoice(money, 'withdraw', open);
  const [token, setToken] = useTokenChoice(network);
  const [amount, setAmount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const now = useNow(1000);

  const balance = account?.balance ?? 0;
  const min = money?.minWithdraw ?? 0;
  const all = Math.floor(balance * 100 + 1e-6) / 100;
  const max = Math.max(min, all);
  const enough = all > 0 && all >= min;
  const value = Math.min(max, Math.max(min, amount ?? Math.min(max, Math.max(min, 10))));
  const ready = state.gate === 'ready' && !!money && !!network && !!token;
  const withdrawals = data?.withdrawals ?? NONE;
  // The address book of the chosen network.
  const book = (money && network ? networkState(data, money, network.chainId)?.withdrawAddresses : undefined) ?? NO_ADDRESSES;
  const usable = book.filter((a) => a.activeAt <= now);
  // The chosen address while it is still usable, else the first usable one (the own wallet first).
  const dest = (picked ? usable.find((a) => sameAddress(a.address, picked)) : undefined) ?? usable[0] ?? null;
  const due = data?.wagerDue ?? 0;
  const tron = isTron(network);
  const canSubmit = enough && !!dest && due <= 0;
  usePoll(open && ready && withdrawals.some(withdrawalInProgress), 5000, reload);
  useStatusNotices(open && ready, withdrawals);

  const submit = async () => {
    if (!ready || busy || !canSubmit || !dest) return;
    const symbol = token!.symbol;
    const net = network!;
    // Never send a 0x address on TRON or a T… one elsewhere (the server refuses it too).
    if (!addressFits(net.family, dest.address)) {
      haptic('error');
      showMoneyError(null, t('沒辦法提領'), t('這個地址不是 {chainName}的地址，請換一個收款地址。', { chainName: net.chainName }));
      return;
    }
    const reviewed = value > money!.autoWithdrawMax;
    const v = reviewed ? t('金額較大，可能需要多等一下才會到帳。') : t('通常幾分鐘內到帳。');
    const ok = await showAlert({
      title: t('提領 {value} {symbol}？', { value: fmtMoney(value), symbol }),
      message: dest.own
        ? t('會轉到你登入的錢包 {address}（{chainName}）。{v}', { address: shortAddress(dest.address), chainName: net.chainName, v })
        : t('會轉到「{name}」{address}（{chainName}）。{v}', { name: addressName(dest), address: shortAddress(dest.address), chainName: net.chainName, v }),
      actions: [
        { label: t('取消'), value: false, tone: 'cancel' },
        { label: t('提領'), value: true, tone: 'primary' },
      ],
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await requestWithdrawal({ chainId: net.chainId, token: symbol, amount: value, toAddress: dest.address });
      const w = res.withdrawal;
      haptic('success');
      mutate((d) => (d ? { ...d, balance: res.balance, withdrawals: [w, ...d.withdrawals.filter((x) => x.id !== w.id)] } : d));
      showBanner({
        title: t('已送出提領 {amount} {token}', { amount: fmtMoney(w.amount), token: w.token }),
        subtitle: w.status === 'review' ? t('等待確認，確認後就會出款') : t('出款中，通常幾分鐘內到帳'),
        icon: 'arrow.up',
        iconColor: 'var(--tint)',
      });
      setAmount(null);
      bumpData();
    } catch (e) {
      haptic('error');
      showMoneyError(e, t('沒辦法提領'), t('提領沒有送出，請再試一次'));
      if (e instanceof ApiFailure && (e.code === 'FORBIDDEN' || e.code === 'INSUFFICIENT_FUNDS')) {
        reload();
        bumpData();
      }
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (w: WithdrawalDTO) => {
    const ok = await showAlert({
      title: t('取消這筆提領？'),
      message: t('{amount} {token} 會退回餘額。', { amount: fmtMoney(w.amount), token: w.token }),
      actions: [
        { label: t('不要'), value: false, tone: 'cancel' },
        { label: t('取消提領'), value: true, tone: 'destructive' },
      ],
    });
    if (!ok) return;
    setCancelling(w.id);
    try {
      const res = await cancelWithdrawal(w.id);
      mutate((d) => (d ? { ...d, balance: res.balance, withdrawals: d.withdrawals.map((x) => (x.id === res.withdrawal.id ? res.withdrawal : x)) } : d));
      haptic('success');
      showBanner({ title: t('已取消提領'), subtitle: t('{amount} {token} 已退回餘額', { amount: fmtMoney(w.amount), token: w.token }), icon: 'arrow.uturn.left', iconColor: 'var(--tint)' });
      bumpData();
    } catch (e) {
      haptic('error');
      showMoneyError(e, t('沒辦法取消'), t('沒有取消成功，請再試一次'));
      reload();
    } finally {
      setCancelling(null);
    }
  };

  const saveAddress = async (address: string, label: string): Promise<boolean> => {
    if (!money || !network) return false;
    const chainId = network.chainId;
    try {
      const res = await addWithdrawAddress(label ? { address, label, chainId } : { address, chainId });
      mutate((d) => (d ? withAddresses(d, money, res.chainId ?? chainId, res.addresses) : d));
      haptic('success');
      showBanner({
        title: t('已新增提領地址'),
        subtitle: t('{delay}後可以使用', { delay: fmtDelay(money.withdrawAddressDelayMinutes) }),
        icon: 'clock',
        iconColor: 'var(--tint)',
      });
      return true;
    } catch (e) {
      haptic('error');
      showMoneyError(e, t('沒辦法新增這個地址'), t('沒有新增成功，請再試一次'));
      return false;
    }
  };

  const removeAddress = async (a: WithdrawAddressDTO) => {
    if (!money || !network) return;
    const chainId = network.chainId;
    const ok = await showAlert({
      title: t('移除這個提領地址？'),
      message: t('{name}（{address}）。之後想再用，要重新新增，並再等 {delay}。', { name: addressName(a), address: shortAddress(a.address), delay: fmtDelay(money.withdrawAddressDelayMinutes) }),
      actions: [
        { label: t('取消'), value: false, tone: 'cancel' },
        { label: t('移除'), value: true, tone: 'destructive' },
      ],
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await removeWithdrawAddress(a.address, chainId);
      mutate((d) => (d ? withAddresses(d, money, res.chainId ?? chainId, res.addresses) : d));
      haptic('success');
      showBanner({ title: t('已移除提領地址'), subtitle: shortAddress(a.address), icon: 'checkmark', iconColor: 'var(--tint)' });
    } catch (e) {
      haptic('error');
      showMoneyError(e, t('沒辦法移除'), t('沒有移除成功，請再試一次'));
      reload();
    } finally {
      setSaving(false);
    }
  };

  // Why the button is off, most important first.
  const blocker = due > 0
    ? t('還要下注 {due} USDT 才能提領', { due: fmtMoney(due) })
    : !enough
      ? t('餘額至少要有 {min} USDT 才能提領', { min: fmtMoney(min) })
      : !dest
        ? book.length === 0
          ? tron
            ? account?.kind === 'wallet'
              ? t('TRON 不能提領到你登入的錢包，請先新增一個 TRON 收款地址')
              : t('先新增一個 TRON 收款地址，就能提領')
            : t('先新增一個提領地址，就能提領')
          : t('新地址可以使用後就能提領')
        : null;
  const footer = ready ? (
    <div className="money-foot">
      {blocker ? (
        <div className="money-status" role="status" data-tone={due > 0 ? 'warn' : undefined}>
          {blocker}
        </div>
      ) : null}
      {book.length === 0 && due <= 0 ? (
        <Button size="large" full icon="plus" disabled={saving} onClick={() => setAddOpen(true)}>
          {t('新增提領地址')}
        </Button>
      ) : (
        <Button size="large" full icon="arrow.up" loading={busy} disabled={!canSubmit || saving} onClick={() => void submit()} feedback={false}>
          {canSubmit ? t('提領 {value} {symbol}', { value: fmtMoney(value), symbol: token!.symbol }) : t('提領')}
        </Button>
      )}
    </div>
  ) : undefined;

  const testnet = config?.mode !== 'mainnet';

  return (
    <>
      <Sheet open={open} onClose={onClose} detents={['fit', 'large']} title={t('提領')} footer={footer} dismissible={!busy}>
        {!money ? (
          <MoneyHero
            icon="arrow.up"
            color="var(--sys-gray)"
            title={t('目前不能提領')}
            text={testnet ? t('現在是測試版本，餘額是測試額度，只能用來試玩。') : t('提領功能正式上線後開放。')}
          >
            <Button size="large" full tone="secondary" onClick={onClose}>
              {t('好')}
            </Button>
          </MoneyHero>
        ) : !ready ? (
          <MoneyNotice state={state} purpose="withdraw" onSignIn={() => setWalletOpen(true)} />
        ) : (
          <>
            <div className="money-hero">
              {network.testTokens ? <Badge color="var(--tint)">{t('測試網')}</Badge> : null}
              <div className="t-subhead t-2">{due > 0 ? t('餘額') : t('可提領')}</div>
              <div className="money-balance">
                <NumberTicker value={balance} format={fmtMoney} />
                <small>USDT</small>
              </div>
            </div>
            {due > 0 ? (
              <div className="money-due" role="note">
                <Icon name="exclamationmark.triangle" size={18} weight={2.2} />
                <div>
                  <strong>{t('還要下注 {due} USDT 才能提領', { due: fmtMoney(due) })}</strong>
                  <span>{money.rollover > 1 ? t('儲值的錢要先在遊戲裡下注滿 {n} 倍才能提領，每次下注都會算進去。', { n: money.rollover }) : t('儲值的錢要先在遊戲裡下注一輪才能提領，每次下注都會算進去。')}</span>
                </div>
              </div>
            ) : null}
            <List>
              <NetworkPicker
                money={money}
                network={network}
                onChange={setNetwork}
                disabled={busy || saving}
                footer={
                  tron
                    ? t('錢會在 TRON 上轉出，收款的錢包或交易所也要選 TRON（TRC-20）。')
                    : t('錢會在你選的網路上轉出，收款的錢包或交易所也要用同一個網路。')
                }
              />
              {network.tokens.length > 1 ? (
                <Section header={t('幣別')} footer={t('不管領哪一種，都從 USDT 餘額 1:1 扣除。')}>
                  <div className="money-pad">
                    <Segmented value={token!.symbol} onChange={setToken} options={network.tokens.map((t) => ({ value: t.symbol, label: t.symbol }))} label={t('幣別')} disabled={busy} />
                  </div>
                </Section>
              ) : null}
              <Section
                header={t('金額')}
                footer={t('最少 {min} USDT。通常幾分鐘內到帳，金額較大時可能需要多等一下。', { min: fmtMoney(min) })}
              >
                <div className="money-pad">
                  <div className="money-amount">
                    <AmountField value={value} onChange={setAmount} min={min} max={max} unit={token!.symbol} disabled={!enough || busy} label={t('提領金額')} compact />
                    <button
                      type="button"
                      className="amount-chip glass"
                      data-press="glass"
                      disabled={!enough || busy || value >= max}
                      onClick={() => {
                        haptic('light');
                        setAmount(max);
                      }}
                    >
                      {t('全部')}
                    </button>
                  </div>
                </div>
              </Section>
              <AddressPicker
                money={money}
                network={network}
                list={book}
                selected={dest?.address ?? null}
                now={now}
                busy={busy || saving}
                onSelect={setPicked}
                onAdd={() => setAddOpen(true)}
                onRemove={(a) => void removeAddress(a)}
              />
              {withdrawals.length > 0 ? (
                <Section header={t('最近提領')}>
                  {withdrawals.slice(0, 10).map((w) => {
                    const s = WITHDRAW_STATUS[w.status] ?? WITHDRAW_STATUS.queued;
                    const cancellable = canCancelWithdrawal(w);
                    const view = !cancellable && w.txHash ? () => openExternal(explorerTxUrl(networkOf(money, w.chainId), w.txHash!)) : undefined;
                    const where = networkSuffix(money, w.chainId);
                    return (
                      <Row
                        key={w.id}
                        icon={s.icon}
                        iconColor={s.color}
                        title={`${fmtMoney(w.amount)} ${w.token}`}
                        subtitle={
                          <>
                            <span style={{ color: s.color }}>{t(s.label)}</span> · {fmtTime(w.createdAt)}
                            {where}
                          </>
                        }
                        trailing={
                          cancellable ? (
                            <Button size="small" tone="gray" loading={cancelling === w.id} disabled={cancelling !== null && cancelling !== w.id} onClick={() => void cancel(w)}>
                              {t('取消')}
                            </Button>
                          ) : view ? (
                            <Icon name="arrow.up.right" size={16} weight={2} className="money-ext" />
                          ) : null
                        }
                        onClick={view}
                        ariaLabel={t('{amount} {token}，{label}{v}', { amount: fmtMoney(w.amount), token: w.token, label: t(s.label) + where, v: view ? t('，查看交易') : '' })}
                      />
                    );
                  })}
                </Section>
              ) : null}
            </List>
          </>
        )}
      </Sheet>
      <WalletSheet open={walletOpen} onClose={() => setWalletOpen(false)} />
      {money && network ? <AddAddressSheet open={addOpen} money={money} network={network} onClose={() => setAddOpen(false)} onSubmit={saveAddress} /> : null}
    </>
  );
}
