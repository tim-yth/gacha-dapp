// 儲值 sheet.
// - Test network: free test credits (claim + countdown).
// - On-chain money (config.money): 「從錢包儲值」 — pick the coin and amount, the signed-in wallet
//   sends it to the deposit address, and the sheet follows it until it is credited (see money.tsx);
//   recent deposits; on the test network, test coins straight to the wallet.
// - Guests (or wallets not allowed yet) get a short explanation and a sign-in button instead.
// - No wallet here holds the signed-in address (e.g. signed in with WalletConnect, then disconnected
//   in the wallet): connect it again through WalletConnect, or open StarBox inside the wallet app.
// - Phones with WalletConnect: while the wallet app is asked, 「打開 MetaMask」 brings it to the front.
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
import {
  canUseWalletConnect, connectWalletConnect, ensureChain, findProviderFor, isPhone, KNOWN, mintTestTokens, openInWallet, useWalletAppPrompt, waitForReceipt,
} from './wallets';
import type { Known, WalletAppPrompt } from './wallets';
import {
  abandonDeposit, copyText, depositAsking, explorerTxUrl, MoneyHero, MoneyNotice, openExternal, resetDepositFlow, shortAddress,
  showWalletError, startDeposit, TEST_BNB_URL, tokenNames, useDepositFlow, useMoney, usePoll, useTokenChoice,
} from './money';
import type { DepositFlow } from './money';
import { t, tc } from '../lib/i18n';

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
  const prompt = useWalletAppPrompt();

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
      showBanner({ title: t('＋{v} USDT', { v: fmtMoney(faucet?.amount ?? 0) }), subtitle: t('測試額度已加到餘額'), tone: 'win', icon: 'gift', iconColor: 'var(--win)' });
      bumpData();
      void refresh();
      if (closeAfter) onClose();
    } catch (e) {
      haptic('error');
      if (e instanceof ApiFailure && e.code === 'COOLDOWN') {
        const body = e.body as { nextClaimAt?: number } | null;
        if (body?.nextClaimAt) setNextAt(body.nextClaimAt);
      }
      showBanner({ title: e instanceof ApiFailure ? e.message : t('領取沒有完成，請再試一次'), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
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
      showBanner({ title: t('已送出，測試 {symbol} 馬上就到', { symbol: token!.symbol }), subtitle: t('到了會再通知你'), icon: 'drop', iconColor: 'var(--sys-teal)' });
      const result = await waitForReceipt(w.provider, hash, 90_000);
      if (result === 'success') {
        haptic('success');
        sfx('coin');
        showBanner({ title: t('測試 {symbol} 已到你的錢包', { symbol: token!.symbol }), subtitle: t('現在可以儲值了'), tone: 'win', icon: 'checkmark', iconColor: 'var(--win)' });
      } else if (result === 'reverted') {
        haptic('error');
        showBanner({ title: t('這次沒有領到'), subtitle: t('請稍後再試一次'), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
      } else {
        showBanner({ title: t('測試 {symbol} 還在路上', { symbol: token!.symbol }), subtitle: t('稍後就會到你的錢包'), icon: 'clock', iconColor: 'var(--sys-teal)' });
      }
    } catch (e) {
      await walletError(e, token!.symbol, t('沒有領到，請再試一次'));
    } finally {
      setMinting(false);
    }
  };

  const showForm = ready && !noWallet;
  const footer = showForm ? (
    <DepositFooter
      flow={flow}
      label={t('儲值 {value} {symbol}', { value: fmtMoney(value), symbol: token!.symbol })}
      explorer={money!.explorer}
      prompt={prompt}
      onDeposit={() => void deposit()}
      onClose={onClose}
      onAgain={resetDepositFlow}
      onAbandon={abandonDeposit}
    />
  ) : noWallet ? (
    <Button size="large" full tone="secondary" onClick={() => setNoWallet(false)}>
      {t('返回')}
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
        title={t('儲值')}
        dismissible={!depositAsking(flow.step)}
        footer={footer}
      >
        {!money ? (
          <FreeCredits faucet={faucet} busy={busy} waiting={waiting} countdown={readyAt ? fmtCountdown(readyAt - now) : ''} onClaim={() => void claim(true)} onClose={onClose} />
        ) : noWallet && address ? (
          <NoWalletHere
            address={address}
            onConnected={() => setNoWallet(false)}
            onError={(e) => walletError(e, token?.symbol ?? 'USDT', t('沒有連上錢包，請再試一次。'))}
          />
        ) : (
          <>
            {showForm ? (
              <MoneyHero
                icon="arrow.down"
                color="var(--tint)"
                badge={money.testTokens ? t('測試網') : undefined}
                title={t('從錢包儲值')}
                text={t('把錢包裡的 {tokenNames} 存進星匣，網路確認後就會加到餘額。{v}', { tokenNames: tokenNames(money), v: money.tokens.length > 1 ? t('每一種都以 1:1 算成 USDT。') : '' })}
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
                prompt={minting ? prompt : null}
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
          <Badge color="var(--tint)">{t('測試網')}</Badge>
          <div className="t-title2">{t('免費領取測試額度')}</div>
          <p className="t-subhead t-2 t-pretty" style={{ maxWidth: 300 }}>
            {t('目前是測試版本，餘額只能用來試玩，不能提領。每 {cooldownMinutes} 分鐘可以領一次 {amount} USDT。', { cooldownMinutes: faucet.cooldownMinutes, amount: fmtMoney(faucet.amount) })}
          </p>
          <div style={{ width: '100%', marginTop: 10 }}>
            <Button size="large" full tone="success" loading={busy} disabled={waiting} onClick={onClaim} feedback={false}>
              {waiting ? t('{countdown} 後可再領', { countdown }) : t('領取 {amount} USDT', { amount: fmtMoney(faucet.amount) })}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="t-title2">{t('即將開放')}</div>
          <p className="t-subhead t-2 t-pretty" style={{ maxWidth: 300 }}>
            {t('正式上線後就能從錢包把 USDT 存進來。')}
          </p>
          <div style={{ width: '100%', marginTop: 10 }}>
            <Button size="large" full tone="secondary" onClick={onClose}>
              {t('好')}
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
        <Section header={t('幣別')}>
          <div className="money-pad">
            <Segmented value={token.symbol} onChange={onToken} options={money.tokens.map((t) => ({ value: t.symbol, label: t.symbol }))} label={t('幣別')} disabled={locked} />
          </div>
        </Section>
      ) : null}
      <Section header={t('金額')} footer={t('最少 {min} {symbol}', { min: fmtMoney(min), symbol: token.symbol })}>
        <div className="money-pad">
          <AmountField value={value} onChange={onAmount} min={min} max={1_000_000} unit={token.symbol} disabled={locked} label={t('儲值金額')} compact />
        </div>
      </Section>
      <Section header={t('存入地址')} footer={t('請從你登入的錢包轉入。從交易所或其他錢包轉進來的，不會自動加到餘額。')}>
        <Row
          title={<span className="t-num">{shortAddress(money.depositAddress)}</span>}
          subtitle={money.chainName}
          trailing={<Icon name="copy" size={18} className="money-ext" />}
          onClick={() => void copyText(money.depositAddress)}
          ariaLabel={t('存入地址 {depositAddress}（{chainName}），點一下複製', { depositAddress: money.depositAddress, chainName: money.chainName })}
        />
      </Section>
    </>
  );
}

/** Deposits being checked, failed ones and credited ones, newest first; each opens the transaction page. */
function DepositHistory({ data, flow, explorer }: { data: MoneyResponse; flow: DepositFlow; explorer: string }) {
  const amountOf = (hash: string) =>
    flow.hash && flow.hash.toLowerCase() === hash.toLowerCase() && flow.amount > 0 ? `${fmtMoney(flow.amount)} ${flow.symbol}` : t('一筆儲值');
  const items = [
    ...data.pending.map((p) =>
      p.status === 'pending'
        ? { key: `p-${p.txHash}`, at: p.createdAt, hash: p.txHash, title: amountOf(p.txHash), sub: t('等待網路確認 · {createdAt}', { createdAt: fmtTime(p.createdAt) }), icon: 'clock' as const, color: 'var(--tint)', busy: true }
        : { key: `p-${p.txHash}`, at: p.createdAt, hash: p.txHash, title: amountOf(p.txHash), sub: t('沒有成功，錢還在錢包裡 · {createdAt}', { createdAt: fmtTime(p.createdAt) }), icon: 'exclamationmark.triangle' as const, color: 'var(--loss)', busy: false },
    ),
    ...data.deposits.map((d) =>
      d.status === 'credited'
        ? { key: d.id, at: d.createdAt, hash: d.txHash, title: t('＋{amount} {token}', { amount: fmtMoney(d.amount), token: d.token }), sub: t('已入帳 · {createdAt}', { createdAt: fmtTime(d.createdAt) }), icon: 'arrow.down' as const, color: 'var(--win)', busy: false }
        : { key: d.id, at: d.createdAt, hash: d.txHash, title: `${fmtMoney(d.amount)} ${d.token}`, sub: t('需要人工確認 · {createdAt}', { createdAt: fmtTime(d.createdAt) }), icon: 'clock' as const, color: 'var(--warning)', busy: false },
    ),
  ].sort((a, b) => b.at - a.at);
  if (items.length === 0) return null;
  return (
    <Section header={t('最近儲值')}>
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
          ariaLabel={t('{title}，{sub}，查看交易', { title: it.title, sub: it.sub })}
        />
      ))}
    </Section>
  );
}

/** Test network: free test credits (to the balance) and test coins (to the wallet, for trying a deposit). */
function TestNetwork({ money, token, faucet, claimBusy, waiting, countdown, minting, prompt, onClaim, onMint }: {
  money: MoneyConfigDTO;
  /** Set when the wallet may deposit. */
  token: MoneyTokenDTO | null;
  faucet: { amount: number; cooldownMinutes: number } | null;
  claimBusy: boolean;
  waiting: boolean;
  countdown: string;
  minting: boolean;
  /** The wallet app is being asked for the test coins (phones, WalletConnect): a row opens it. */
  prompt: WalletAppPrompt | null;
  onClaim: () => void;
  onMint: () => void;
}) {
  const coins = money.testTokens ? token : null;
  if (!faucet && !coins) return null;
  return (
    <Section
      header={t('測試網')}
      footer={
        coins
          ? t('測試網的錢沒有實際價值，只能用來試玩。把測試 {symbol} 領到錢包要付一點手續費（測試用 BNB），可以到 BNB Chain 官方網站免費領取。', { symbol: coins.symbol })
          : t('測試網的錢沒有實際價值，只能用來試玩。')
      }
    >
      {faucet ? (
        <Row
          icon="gift"
          iconColor="var(--win)"
          title={t('免費測試額度')}
          subtitle={t('直接加到餘額，每 {cooldownMinutes} 分鐘可領 {amount} USDT', { cooldownMinutes: faucet.cooldownMinutes, amount: fmtMoney(faucet.amount) })}
          wrap
          trailing={
            <Button size="small" tone="gray" loading={claimBusy} disabled={waiting} onClick={onClaim} feedback={false}>
              {waiting ? countdown : tc('領取', 'faucet')}
            </Button>
          }
        />
      ) : null}
      {coins ? (
        <>
          <Row
            icon="drop"
            iconColor="var(--sys-teal)"
            title={t('領取測試 {symbol}', { symbol: coins.symbol })}
            subtitle={t('送到錢包，用來試儲值')}
            wrap
            trailing={
              <Button size="small" tone="gray" loading={minting} onClick={onMint}>
                {tc('領取', 'faucet')}
              </Button>
            }
          />
          {prompt ? (
            <Row
              icon="arrow.up.right"
              iconColor="var(--tint)"
              title={t('打開 {name}', { name: prompt.name })}
              subtitle={t('請在 {name} 裡確認，完成後回到這裡', { name: prompt.name })}
              wrap
              onClick={prompt.open}
            />
          ) : null}
          <Row
            icon="globe"
            iconColor="var(--sys-orange)"
            title={t('免費領測試用 BNB')}
            subtitle={t('付手續費用')}
            trailing={<Icon name="arrow.up.right" size={16} weight={2} className="money-ext" />}
            onClick={() => openExternal(TEST_BNB_URL)}
          />
        </>
      ) : null}
    </Section>
  );
}

/**
 * No wallet in this browser holds the signed-in address: connect it here through WalletConnect
 * (phones: the wallet app; computers: a QR Code), or, for a wallet without it, open StarBox in its app.
 */
function NoWalletHere({ address, onConnected, onError }: { address: string; onConnected: () => void; onError: (e: unknown) => Promise<void> }) {
  const phone = isPhone();
  const [busy, setBusy] = useState(false);
  const wallets = KNOWN.filter((k) => canUseWalletConnect(k) || (phone && k.deepLink));
  const pick = async (k: Known) => {
    haptic('light');
    if (!canUseWalletConnect(k)) {
      void openInWallet(k, '/');
      return;
    }
    setBusy(true);
    try {
      await connectWalletConnect(k, address);
      haptic('success');
      showBanner({ title: t('已連接 {name}', { name: k.name }), subtitle: t('現在可以儲值了'), tone: 'win', icon: 'wallet', iconColor: 'var(--tint)' });
      onConnected();
    } catch (e) {
      await onError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <MoneyHero
        icon="wallet"
        color="var(--sys-gray)"
        title={t('連接你登入的錢包')}
        text={t('你是用 {address} 登入的，但這個瀏覽器還沒連上這個錢包。{v}', {
          address: shortAddress(address),
          v: phone ? t('選擇錢包 App，確認後回到這裡就能儲值。') : t('可以用手機上的錢包掃描 QR Code 連接，或在裝了這個錢包的瀏覽器打開星匣。'),
        })}
      />
      <List>
        <Section header={t('選擇錢包')} footer={t('請選擇你登入時用的那個錢包。')}>
          {wallets.map((k) => (
            <Row
              key={k.id}
              leading={<img src={k.icon} alt="" width={30} height={30} className="money-logo" />}
              title={k.name}
              chevron={!busy}
              disabled={busy}
              onClick={() => void pick(k)}
            />
          ))}
        </Section>
      </List>
    </>
  );
}

/** After this long without an answer from the wallet, offer to start over. */
const WALLET_SILENT_MS = 20_000;

/** The deposit button, which turns into the step text while the wallet and the network work. */
function DepositFooter({ flow, label, explorer, prompt, onDeposit, onClose, onAgain, onAbandon }: {
  flow: DepositFlow;
  label: string;
  explorer: string;
  /** Phones with WalletConnect: the wallet app is being asked. */
  prompt: WalletAppPrompt | null;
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
      {t('查看交易進度')}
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
            {flow.step === 'sent' ? t('已送出，等待網路確認…') : t('請在錢包裡確認')}
          </div>
          {flow.step === 'sent' ? link : null}
          {asking && prompt ? (
            <Button size="large" full tone="secondary" icon="arrow.up.right" onClick={prompt.open}>
              {t('打開 {name}', { name: prompt.name })}
            </Button>
          ) : null}
          {asking && silent ? (
            <button type="button" className="money-link" data-press="dim" onClick={onAbandon}>
              {t('錢包沒有反應？重新開始')}
            </button>
          ) : null}
        </div>
      );
    case 'done':
      return (
        <div className="money-foot">
          <div className="money-status" data-tone="win" role="status">
            <Icon name="checkmark.circle" size={20} weight={2} />
            {t('已入帳 ＋{amount} {symbol}', { amount: fmtMoney(flow.amount), symbol: flow.symbol })}
          </div>
          <Button size="large" full onClick={onClose}>
            {t('完成')}
          </Button>
        </div>
      );
    case 'held':
      return (
        <div className="money-foot">
          <div className="money-status" data-tone="warn" role="status">
            <Icon name="clock" size={20} weight={2} />
            {t('這筆儲值需要人工確認，確認後會加到餘額')}
          </div>
          <Button size="large" full tone="secondary" onClick={onClose}>
            {t('好')}
          </Button>
        </div>
      );
    case 'slow':
      return (
        <div className="money-foot">
          <div className="money-status" role="status">
            <Icon name="clock" size={20} weight={2} />
            {t('還在等網路確認，完成後會自動加到餘額')}
          </div>
          {link}
          <Button size="large" full tone="secondary" onClick={onClose}>
            {t('好')}
          </Button>
        </div>
      );
    case 'failed':
      return (
        <div className="money-foot">
          <div className="money-status" data-tone="error" role="status">
            <Icon name="exclamationmark.triangle" size={20} weight={2} />
            {t('這筆轉帳沒有成功，錢還在你的錢包裡')}
          </div>
          {link}
          <Button size="large" full onClick={onAgain}>
            {t('再試一次')}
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
