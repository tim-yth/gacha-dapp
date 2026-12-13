// Coinbase sign-in through Coinbase's own connect window (@coinbase/wallet-sdk, loaded only when
// used): a Coinbase Smart Wallet with a passkey (no app needed, computers and phones alike) or the
// Coinbase Wallet app. Smart wallets sign as a contract (ERC-1271, ERC-6492 before the account is
// deployed); the server checks those on the network named in the message (server/signin-check.ts).
//
// Browsers only open a window straight from a tap: startCoinbaseSignIn asks to connect before any
// await (the module must already be loaded: preloadCoinbase), and the signing step, which comes
// after talking to our server, waits for another tap when the first one has worn off.
import { createCoinbaseWalletSDK } from '@coinbase/wallet-sdk';
import type { AccountDTO } from '../../shared/api-types';
import { requestSignInMessage } from '../api/endpoints';
import { signIn } from '../api/account';
import { showAlert } from '../ui/feedback';
import { t } from '../lib/i18n';
import { chainOf, utf8Hex } from './wallets';
import type { Eip1193, SignInStep } from './wallets';

/** Networks the server can check a smart wallet's signature on (server/signin-check.ts SIGN_IN_CHAINS). */
const SIGN_IN_CHAINS = new Set([8453, 1, 56, 97]);
const BASE = 8453;

type CoinbaseProvider = Eip1193 & { disconnect(): Promise<void> };

let provider: CoinbaseProvider | null = null;

function getProvider(): CoinbaseProvider {
  if (!provider) {
    const sdk = createCoinbaseWalletSDK({
      appName: 'Voxa Bet',
      appLogoUrl: `${window.location.origin}/icons/apple-touch-icon.png`,
      appChainIds: [BASE],
      preference: { options: 'all' },
    });
    provider = sdk.getProvider() as unknown as CoinbaseProvider;
  }
  return provider;
}

/** The tap is still fresh enough to open a window (unknown = assume not). */
function canOpenWindow(): boolean {
  return (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive === true;
}

class Cancelled extends Error {
  code = 4001;
  constructor() {
    super('User rejected the request.');
  }
}

/**
 * Connect (Coinbase's window opens right away: call this straight from the tap), then sign the
 * sign-in message and log in. Throws like signInWithWallet.
 */
export function startCoinbaseSignIn(onStep: (s: SignInStep) => void): Promise<AccountDTO> {
  onStep('connecting');
  const p = getProvider();
  const connected = p.request({ method: 'eth_requestAccounts' }) as Promise<string[]>;
  return finish(p, connected, onStep);
}

async function finish(p: CoinbaseProvider, connected: Promise<string[]>, onStep: (s: SignInStep) => void): Promise<AccountDTO> {
  const address = (await connected)?.[0];
  if (!address) throw new Error('no account');
  let chainId = await chainOf(p);
  if (chainId === null || !SIGN_IN_CHAINS.has(chainId)) {
    // A smart wallet signs for the network it's on: move it to one the server can check.
    await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${BASE.toString(16)}` }] }).catch(() => {});
    chainId = (await chainOf(p)) ?? BASE;
  }
  const { message } = await requestSignInMessage({ address, chainId });
  onStep('signing');
  if (!canOpenWindow()) {
    const go = await showAlert({
      title: t('還差一步'),
      message: t('按「簽名登入」，在 Coinbase 視窗裡確認就完成了，不會產生任何費用。'),
      actions: [
        { label: t('取消'), value: false, tone: 'cancel' },
        { label: t('簽名登入'), value: true, tone: 'primary' },
      ],
    });
    if (!go) throw new Cancelled();
  }
  const signature = (await p.request({ method: 'personal_sign', params: [utf8Hex(message), address] })) as string;
  onStep('checking');
  return signIn(message, signature);
}

/** Logout: forget the Coinbase connection, so the next sign-in can pick another account. */
export async function disconnectCoinbase(): Promise<void> {
  const p = provider ?? getProvider();
  await p.disconnect();
}
