// 儲值 sheet.
// - Test network: free test credits (claim + countdown).
// - On-chain money (config.money): 「從錢包儲值」 — pick the coin and amount, the signed-in wallet
//   sends it to the deposit address, and the sheet follows it until it is credited (see money.tsx);
//   recent deposits; on the test network, test coins straight to the wallet.
// - Guests (or wallets not allowed yet) get a short explanation and a sign-in button instead.
import { useEffect, useState } from 'react';
import type { MoneyConfigDTO, MoneyResponse, MoneyTokenDTO } from '../../shared/api-types';
import { Sheet } from '../ui/Sheet';
import { ActivityIndicator, Button } from '../ui/Button';
import { Icon } from '../ui/icons';
import { Badge } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { AmountField, Segmented } from '../ui/controls';
import { showBanner } from '../ui/feedback';
import { useAccount } from '../api/account';
import { claimFaucet } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { fmtCountdown, fmtMoney, fmtTime } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { bumpData, useNow } from '../lib/data';
import { WalletSheet } from './WalletSheet';
import { ensureChain, findProviderFor, isPhone, KNOWN, mintTestTokens, openInWallet, waitForReceipt } from './wallets';
import {
  abandonDeposit, copyText, depositAsking, explorerTxUrl, MoneyHero, MoneyNotice, openExternal, resetDepositFlow, shortAddress,
  showWalletError, startDeposit, TEST_BNB_URL, tokenNames, useDepositFlow, useMoney, usePoll, useTokenChoice,
} from './money';
import type { DepositFlow } from './money';

export function DepositSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { account, config, refresh } = useAccount();
  const state = useMoney(open);
  const money = state.money;
  const flow = useDepositFlow();
  const [token, setToken] = useTokenChoice(money);
  const [amount, setAmount] = useState<number | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [noWallet, setNoWallet] = useState(false);
  const [minting, setMinting] = useState(false);

  // ---- free test credits (test network) ----
  const [busy, setBusy] = useState(false);
  const [nextAt, setNextAt] = useState<number | null>(null);
  const now = useNow(1000);
  const testnet = config?.mode !== 'mainnet';
  const faucet = testnet ? (config?.faucet ?? null) : null;
  const readyAt = nextAt ?? account?.faucetNextAt ?? null;
  const waiting = readyAt !== null && readyAt > now;

  const claim = async (closeAfter: boolean) => {
    setBusy(true);
    try {
      const res = await claimFaucet();
      setNextAt(res.nextClaimAt);
      haptic('success');
      sfx('coin');
      showBanner({ title: `＋${fmtMoney(faucet?.amount ?? 0)} USDT`, subtitle: '測試額度已加到餘額', tone: 'win', icon: 'gift', iconColor: 'var(--win)' });
      bumpData();
      void refresh();
      if (closeAfter) onClose();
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

  // ---- deposit from the wallet ----
  const min = money?.minDeposit ?? 0;
  const value = Math.max(min, amount ?? Math.max(min, 10));
  const address = account?.kind === 'wallet' ? account.address : null;
  const ready = state.gate === 'ready' && !!money && !!token && !!address;
  // The list asks the server again while a deposit from earlier is still being checked.
  const checking = !!state.data?.pending.some((p) => p.status === 'pending');
  usePoll(open && ready && checking && flow.step !== 'sent', 5000, state.reload);

  const walletError = (e: unknown, symbol: string, fallback?: string) =>
    showWalletError(e, { address: address ?? '', money: money!, symbol, onNoWallet: () => setNoWallet(true), fallback });

  const deposit = async () => {
    if (!ready) return;
    try {
      await startDeposit({ address: address!, money: money!, token: token!, amount: value });
    } catch (e) {
      await walletError(e, token!.symbol);
    }
  };

  const mint = async () => {
    if (!ready || minting) return;
    setMinting(true);
    try {
      const w = await findProviderFor(address!);
      await ensureChain(w.provider, money!.chainId);
      const hash = await mintTestTokens(w.provider, address!, token!.address);
      showBanner({ title: `已送出，測試 ${token!.symbol} 馬上就到`, subtitle: '到了會再通知你', icon: 'drop', iconColor: 'var(--sys-teal)' });
      const result = await waitForReceipt(w.provider, hash, 90_000);
      if (result === 'success') {
        haptic('success');
        sfx('coin');
        showBanner({ title: `測試 ${token!.symbol} 已到你的錢包`, subtitle: '現在可以儲值了', tone: 'win', icon: 'checkmark', iconColor: 'var(--win)' });
      } else if (result === 'reverted') {
        haptic('error');
        showBanner({ title: '這次沒有領到', subtitle: '請稍後再試一次', tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
      } else {
        showBanner({ title: `測試 ${token!.symbol} 還在路上`, subtitle: '稍後就會到你的錢包', icon: 'clock', iconColor: 'var(--sys-teal)' });
      }
    } catch (e) {
      await walletError(e, token!.symbol, '沒有領到，請再試一次');
    } finally {
      setMinting(false);
    }
  };

  const showForm = ready && !noWallet;
  const footer = showForm ? (
    <DepositFooter
      flow={flow}
      label={`儲值 ${fmtMoney(value)} ${token!.symbol}`}
      explorer={money!.explorer}
      onDeposit={() => void deposit()}
      onClose={onClose}
      onAgain={resetDepositFlow}
      onAbandon={abandonDeposit}
    />
  ) : noWallet ? (
    <Button size="large" full tone="secondary" onClick={() => setNoWallet(false)}>
      返回
    </Button>
  ) : undefined;

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        onClosed={() => {
          setNoWallet(false);
          resetDepositFlow();
        }}
        detents={money ? ['fit', 'large'] : ['fit']}
        title="儲值"
        dismissible={!depositAsking(flow.step)}
        footer={footer}
      >
        {!money ? (
          <FreeCredits faucet={faucet} busy={busy} waiting={waiting} countdown={readyAt ? fmtCountdown(readyAt - now) : ''} onClaim={() => void claim(true)} onClose={onClose} />
        ) : noWallet && address ? (
          <NoWalletHere address={address} />
        ) : (
          <>
            {showForm ? (
              <MoneyHero
                icon="arrow.down"
                color="var(--tint)"
                badge={money.testTokens ? '測試網' : undefined}
                title="從錢包儲值"
                text={`把錢包裡的 ${tokenNames(money)} 存進星匣，網路確認後就會加到餘額。${money.tokens.length > 1 ? '每一種都以 1:1 算成 USDT。' : ''}`}
              />
            ) : (
              <MoneyNotice state={state} purpose="deposit" onSignIn={() => setWalletOpen(true)} />
            )}
            <List>
              {showForm ? (
                <DepositFields money={money} token={token!} value={value} min={min} locked={flow.step !== 'idle'} onToken={setToken} onAmount={setAmount} />
              ) : null}
              {showForm && state.data ? <DepositHistory data={state.data} flow={flow} explorer={money.explorer} /> : null}
              <TestNetwork
                money={money}
                token={showForm ? token : null}
                faucet={faucet}
                claimBusy={busy}
                waiting={waiting}
                countdown={readyAt ? fmtCountdown(readyAt - now) : ''}
                minting={minting}
                onClaim={() => void claim(false)}
                onMint={() => void mint()}
              />
            </List>
          </>
        )}
      </Sheet>
      <WalletSheet open={walletOpen} onClose={() => setWalletOpen(false)} />
    </>
  );
}

/** Money turned off: the free test credits (test network) or 「即將開放」. */
function FreeCredits({ faucet, busy, waiting, countdown, onClaim, onClose }: {
  faucet: { amount: number; cooldownMinutes: number } | null;
  busy: boolean;
  waiting: boolean;
  countdown: string;
  onClaim: () => void;
  onClose: () => void;
}) {
  return (
    <div style={{ padding: '4px 24px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 10 }}>
      <span style={{ width: 64, height: 64, borderRadius: 18, display: 'grid', placeItems: 'center', background: 'var(--win)', color: '#fff' }}>
        <Icon name="gift" size={34} weight={1.8} />
      </span>
      {faucet ? (
        <>
          <Badge color="var(--tint)">測試網</Badge>
          <div className="t-title2">免費領取測試額度</div>
          <p className="t-subhead t-2 t-pretty" style={{ maxWidth: 300 }}>
            目前是測試版本，餘額只能用來試玩，不能提領。每 {faucet.cooldownMinutes} 分鐘可以領一次 {fmtMoney(faucet.amount)} USDT。
          </p>
          <div style={{ width: '100%', marginTop: 10 }}>
            <Button size="large" full tone="success" loading={busy} disabled={waiting} onClick={onClaim} feedback={false}>
              {waiting ? `${countdown} 後可再領` : `領取 ${fmtMoney(faucet.amount)} USDT`}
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
  );
}

/** Coin, amount and where the money goes. */
function DepositFields({ money, token, value, min, locked, onToken, onAmount }: {
  money: MoneyConfigDTO;
  token: MoneyTokenDTO;
  value: number;
  min: number;
  locked: boolean;
  onToken: (symbol: string) => void;
  onAmount: (v: number) => void;
}) {
  return (
    <>
      {money.tokens.length > 1 ? (
        <Section header="幣別">
          <div className="money-pad">
            <Segmented value={token.symbol} onChange={onToken} options={money.tokens.map((t) => ({ value: t.symbol, label: t.symbol }))} label="幣別" disabled={locked} />
          </div>
        </Section>
      ) : null}
      <Section header="金額" footer={`最少 ${fmtMoney(min)} ${token.symbol}`}>
        <div className="money-pad">
          <AmountField value={value} onChange={onAmount} min={min} max={1_000_000} unit={token.symbol} disabled={locked} label="儲值金額" compact />
        </div>
      </Section>
      <Section header="存入地址" footer="請從你登入的錢包轉入。從交易所或其他錢包轉進來的，不會自動加到餘額。">
        <Row
          title={<span className="t-num">{shortAddress(money.depositAddress)}</span>}
          subtitle={money.chainName}
          trailing={<Icon name="copy" size={18} className="money-ext" />}
          onClick={() => void copyText(money.depositAddress)}
          ariaLabel={`存入地址 ${money.depositAddress}（${money.chainName}），點一下複製`}
        />
      </Section>
    </>
  );
}

/** Deposits being checked, failed ones and credited ones, newest first; each opens the transaction page. */
function DepositHistory({ data, flow, explorer }: { data: MoneyResponse; flow: DepositFlow; explorer: string }) {
  const amountOf = (hash: string) =>
    flow.hash && flow.hash.toLowerCase() === hash.toLowerCase() && flow.amount > 0 ? `${fmtMoney(flow.amount)} ${flow.symbol}` : '一筆儲值';
  const items = [
    ...data.pending.map((p) =>
      p.status === 'pending'
        ? { key: `p-${p.txHash}`, at: p.createdAt, hash: p.txHash, title: amountOf(p.txHash), sub: `等待網路確認 · ${fmtTime(p.createdAt)}`, icon: 'clock' as const, color: 'var(--tint)', busy: true }
        : { key: `p-${p.txHash}`, at: p.createdAt, hash: p.txHash, title: amountOf(p.txHash), sub: `沒有成功，錢還在錢包裡 · ${fmtTime(p.createdAt)}`, icon: 'exclamationmark.triangle' as const, color: 'var(--loss)', busy: false },
    ),
    ...data.deposits.map((d) =>
      d.status === 'credited'
        ? { key: d.id, at: d.createdAt, hash: d.txHash, title: `＋${fmtMoney(d.amount)} ${d.token}`, sub: `已入帳 · ${fmtTime(d.createdAt)}`, icon: 'arrow.down' as const, color: 'var(--win)', busy: false }
        : { key: d.id, at: d.createdAt, hash: d.txHash, title: `${fmtMoney(d.amount)} ${d.token}`, sub: `需要人工確認 · ${fmtTime(d.createdAt)}`, icon: 'clock' as const, color: 'var(--warning)', busy: false },
    ),
  ].sort((a, b) => b.at - a.at);
  if (items.length === 0) return null;
  return (
    <Section header="最近儲值">
      {items.slice(0, 10).map((it) => (
        <Row
          key={it.key}
          icon={it.icon}
          iconColor={it.color}
          title={it.title}
          subtitle={it.sub}
          wrap
          trailing={it.busy ? <ActivityIndicator size={16} /> : <Icon name="arrow.up.right" size={16} weight={2} className="money-ext" />}
          onClick={() => openExternal(explorerTxUrl(explorer, it.hash))}
          ariaLabel={`${it.title}，${it.sub}，查看交易`}
        />
      ))}
    </Section>
  );
}

/** Test network: free test credits (to the balance) and test coins (to the wallet, for trying a deposit). */
function TestNetwork({ money, token, faucet, claimBusy, waiting, countdown, minting, onClaim, onMint }: {
  money: MoneyConfigDTO;
  /** Set when the wallet may deposit. */
  token: MoneyTokenDTO | null;
  faucet: { amount: number; cooldownMinutes: number } | null;
  claimBusy: boolean;
  waiting: boolean;
  countdown: string;
  minting: boolean;
  onClaim: () => void;
  onMint: () => void;
}) {
  const coins = money.testTokens ? token : null;
  if (!faucet && !coins) return null;
  return (
    <Section
      header="測試網"
      footer={
        coins
          ? `測試網的錢沒有實際價值，只能用來試玩。把測試 ${coins.symbol} 領到錢包要付一點手續費（測試用 BNB），可以到 BNB Chain 官方網站免費領取。`
          : '測試網的錢沒有實際價值，只能用來試玩。'
      }
    >
      {faucet ? (
        <Row
          icon="gift"
          iconColor="var(--win)"
          title="免費測試額度"
          subtitle={`直接加到餘額，每 ${faucet.cooldownMinutes} 分鐘可領 ${fmtMoney(faucet.amount)} USDT`}
          wrap
          trailing={
            <Button size="small" tone="gray" loading={claimBusy} disabled={waiting} onClick={onClaim} feedback={false}>
              {waiting ? countdown : '領取'}
            </Button>
          }
        />
      ) : null}
      {coins ? (
        <>
          <Row
            icon="drop"
            iconColor="var(--sys-teal)"
            title={`領取測試 ${coins.symbol}`}
            subtitle="送到錢包，用來試儲值"
            wrap
            trailing={
              <Button size="small" tone="gray" loading={minting} onClick={onMint}>
                領取
              </Button>
            }
          />
          <Row
            icon="globe"
            iconColor="var(--sys-orange)"
            title="免費領測試用 BNB"
            subtitle="付手續費用"
            trailing={<Icon name="arrow.up.right" size={16} weight={2} className="money-ext" />}
            onClick={() => openExternal(TEST_BNB_URL)}
          />
        </>
      ) : null}
    </Section>
  );
}

/** No wallet in this browser holds the signed-in address. */
function NoWalletHere({ address }: { address: string }) {
  const phone = isPhone();
  return (
    <>
      <MoneyHero
        icon="wallet"
        color="var(--sys-gray)"
        title="在錢包裡打開星匣"
        text={`你是用 ${shortAddress(address)} 登入的，但這個瀏覽器裡找不到這個錢包。${
          phone ? '請用那個錢包的 App 打開星匣，登入同一個錢包後再儲值。' : '請在裝了這個錢包的瀏覽器打開星匣，或改用手機上的錢包 App。'
        }`}
      />
      {phone ? (
        <List>
          <Section header="用錢包 App 打開" footer="點選後會用錢包 App 打開星匣，接著在錢包裡確認登入。">
            {KNOWN.filter((k) => k.deepLink).map((k) => (
              <Row
                key={k.id}
                leading={<img src={k.icon} alt="" width={30} height={30} className="money-logo" />}
                title={k.name}
                chevron
                onClick={() => {
                  haptic('light');
                  void openInWallet(k, '/');
                }}
              />
            ))}
          </Section>
        </List>
      ) : null}
    </>
  );
}

/** After this long without an answer from the wallet, offer to start over. */
const WALLET_SILENT_MS = 20_000;

/** The deposit button, which turns into the step text while the wallet and the network work. */
function DepositFooter({ flow, label, explorer, onDeposit, onClose, onAgain, onAbandon }: {
  flow: DepositFlow;
  label: string;
  explorer: string;
  onDeposit: () => void;
  onClose: () => void;
  onAgain: () => void;
  onAbandon: () => void;
}) {
  const asking = depositAsking(flow.step);
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    setSilent(false);
    if (!asking) return;
    const t = window.setTimeout(() => setSilent(true), WALLET_SILENT_MS);
    return () => window.clearTimeout(t);
  }, [asking, flow.step]);
  const link = flow.hash ? (
    <button type="button" className="money-link" data-press="dim" onClick={() => openExternal(explorerTxUrl(explorer, flow.hash!))}>
      查看交易進度
    </button>
  ) : null;
  switch (flow.step) {
    case 'wallet':
    case 'confirm':
    case 'sent':
      return (
        <div className="money-foot" role="status">
          <div className="money-progress">
            <ActivityIndicator size={20} />
            {flow.step === 'sent' ? '已送出，等待網路確認…' : '請在錢包裡確認'}
          </div>
          {flow.step === 'sent' ? link : null}
          {asking && silent ? (
            <button type="button" className="money-link" data-press="dim" onClick={onAbandon}>
              錢包沒有反應？重新開始
            </button>
          ) : null}
        </div>
      );
    case 'done':
      return (
        <div className="money-foot">
          <div className="money-status" data-tone="win" role="status">
            <Icon name="checkmark.circle" size={20} weight={2} />
            已入帳 ＋{fmtMoney(flow.amount)} {flow.symbol}
          </div>
          <Button size="large" full onClick={onClose}>
            完成
          </Button>
        </div>
      );
    case 'held':
      return (
        <div className="money-foot">
          <div className="money-status" data-tone="warn" role="status">
            <Icon name="clock" size={20} weight={2} />
            這筆儲值需要人工確認，確認後會加到餘額
          </div>
          <Button size="large" full tone="secondary" onClick={onClose}>
            好
          </Button>
        </div>
      );
    case 'slow':
      return (
        <div className="money-foot">
          <div className="money-status" role="status">
            <Icon name="clock" size={20} weight={2} />
            還在等網路確認，完成後會自動加到餘額
          </div>
          {link}
          <Button size="large" full tone="secondary" onClick={onClose}>
            好
          </Button>
        </div>
      );
    case 'failed':
      return (
        <div className="money-foot">
          <div className="money-status" data-tone="error" role="status">
            <Icon name="exclamationmark.triangle" size={20} weight={2} />
            這筆轉帳沒有成功，錢還在你的錢包裡
          </div>
          {link}
          <Button size="large" full onClick={onAgain}>
            再試一次
          </Button>
        </div>
      );
    default:
      return (
        <Button size="large" full icon="arrow.down" onClick={onDeposit}>
          {label}
        </Button>
      );
  }
}
