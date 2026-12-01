import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { cents } from './format';
import type { ReactNode } from 'react';
import { drawCardForMult, fakeHash, tierForMult, uid } from './data';
import type { GameCard, Rarity } from './data';

export type Page =
  | 'lobby' | 'games' | 'blackjack' | 'crash' | 'dice' | 'mines' | 'plinko'
  | 'flip' | 'limbo' | 'slide' | 'pump' | 'hilo' | 'chicken' | 'tower' | 'rps' | 'bars' | 'wheel'
  | 'andarbahar' | 'dragontiger' | 'baccarat' | 'reddog' | 'sicbo' | 'keno' | 'diamonds' | 'roulette' | 'videopoker' | 'slot'
  | 'pool' | 'collection' | 'records' | 'verify' | 'help' | 'me';

export interface CollectedCard {
  uid: string;
  card: GameCard;
  status: 'escrow' | 'kept' | 'sold' | 'redeeming';
  obtainedAt: number;
  expiresAt: number;
  playId: string;
  amount: number;
  /** 實際賣回金額 = 下注 × 該局遊戲倍率（見 data.ts 賠付模型） */
  buyback: number;
  /** 該局遊戲倍率（買回價 ÷ 下注） */
  mult: number;
  game: string;
}

export interface PlayRecord {
  id: string;
  game: string;
  amount: number;
  tier: Rarity;
  mult: number;
  cardName: string;
  buyback: number;
  txHash: string;
  vrf: string;
  seed: string;
  time: number;
  result: string;
}

export interface Pnl {
  /** 已實現淨盈虧 = 已回購 − 已投入（綠正 / 紅負） */
  net: number;
  /** 勝率 = 回購 > 下注的局數 ÷ 總局數 */
  winRate: number;
  /** 持有卡未實現價值（託管中 + 已保留的回購價合計） */
  unrealized: number;
}

interface Store {
  page: Page;
  go: (p: Page) => void;
  connected: boolean;
  walletName: string;
  address: string;
  chain: string;
  setChain: (c: string) => void;
  connect: (name: string) => void;
  disconnect: () => void;
  balance: number;
  spent: number;
  earned: number;
  plays: number;
  pnl: Pnl;
  collection: CollectedCard[];
  records: PlayRecord[];
  reveal: CollectedCard | null;
  setReveal: (c: CollectedCard | null) => void;
  animOn: boolean;
  setAnimOn: (v: boolean) => void;
  soundOn: boolean;
  setSoundOn: (v: boolean) => void;
  /** 開包：mult = 該局遊戲倍率，買回價 = 下注 × mult；卡面依 mult 選最接近的卡 */
  openPack: (game: string, amount: number, mult: number, result: string) => CollectedCard | null;
  sellBack: (uidStr: string) => void;
  keepCard: (uidStr: string) => void;
  redeem: (uidStr: string) => void;
}

const Ctx = createContext<Store | null>(null);

const LS_KEY = 'starbox-v2';

interface Persisted {
  balance: number;
  spent: number;
  earned: number;
  plays: number;
  collection: CollectedCard[];
  records: PlayRecord[];
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw) as Persisted;
  } catch {
    // ignore
  }
  return { balance: 100, spent: 0, earned: 0, plays: 0, collection: [], records: [] };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<Page>('lobby');
  const [connected, setConnected] = useState(false);
  const [walletName, setWalletName] = useState('');
  const [chain, setChain] = useState('bsc');
  const [animOn, setAnimOn] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [reveal, setReveal] = useState<CollectedCard | null>(null);
  const [state, setState] = useState<Persisted>(load);

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  const pnl: Pnl = useMemo(() => {
    const wins = state.records.filter((r) => r.buyback > r.amount).length;
    const unrealized = state.collection
      .filter((c) => c.status === 'escrow' || c.status === 'kept')
      .reduce((s, c) => s + c.buyback, 0);
    return {
      net: Math.round((state.earned - state.spent) * 100) / 100,
      winRate: state.plays > 0 ? Math.round((wins / state.plays) * 1000) / 10 : 0,
      unrealized: Math.round(unrealized * 100) / 100,
    };
  }, [state]);

  const store = useMemo<Store>(() => ({
    page,
    go: setPage,
    connected,
    walletName,
    address: '0x7a3f…9c2E',
    chain,
    setChain,
    connect: (name: string) => { setWalletName(name); setConnected(true); },
    disconnect: () => { setConnected(false); setWalletName(''); },
    balance: state.balance,
    spent: state.spent,
    earned: state.earned,
    plays: state.plays,
    pnl,
    collection: state.collection,
    records: state.records,
    reveal,
    setReveal,
    animOn,
    setAnimOn,
    soundOn,
    setSoundOn: (v: boolean) => { setSoundOn(v); },
    openPack: (game, amount, mult, result) => {
      if (state.balance < amount) return null;
      const buyback = Math.round(amount * mult * 100) / 100;
      const tier = tierForMult(mult);
      const card = drawCardForMult(mult, amount);
      const playId = uid('PLAY');
      const item: CollectedCard = {
        uid: uid('CARD'),
        card,
        status: 'escrow',
        obtainedAt: Date.now(),
        expiresAt: Date.now() + 72 * 3600 * 1000,
        playId,
        amount,
        buyback,
        mult,
        game,
      };
      const rec: PlayRecord = {
        id: playId,
        game,
        amount,
        tier,
        mult,
        cardName: card.name,
        buyback,
        txHash: fakeHash(playId),
        vrf: '0xVRF-' + fakeHash(playId + 'vrf').slice(2, 10),
        seed: fakeHash(playId + 'seed').slice(0, 18),
        time: Date.now(),
        result,
      };
      setState((s) => ({
        ...s,
        balance: cents(s.balance - amount),
        spent: s.spent + amount,
        plays: s.plays + 1,
        collection: [item, ...s.collection],
        records: [rec, ...s.records],
      }));
      setReveal(item);
      return item;
    },
    sellBack: (uidStr) => {
      setState((s) => {
        const item = s.collection.find((c) => c.uid === uidStr);
        if (!item || item.status !== 'escrow') return s;
        return {
          ...s,
          balance: cents(s.balance + item.buyback),
          earned: cents(s.earned + item.buyback),
          collection: s.collection.map((c) => (c.uid === uidStr ? { ...c, status: 'sold' as const } : c)),
        };
      });
      setReveal(null);
    },
    keepCard: (uidStr) => {
      setState((s) => ({
        ...s,
        collection: s.collection.map((c) => (c.uid === uidStr ? { ...c, status: 'kept' as const } : c)),
      }));
      setReveal(null);
    },
    redeem: (uidStr) => {
      setState((s) => ({
        ...s,
        collection: s.collection.map((c) => (c.uid === uidStr ? { ...c, status: 'redeeming' as const } : c)),
      }));
    },
  }), [page, connected, walletName, chain, state, reveal, animOn, soundOn, pnl]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore must be used inside StoreProvider');
  return s;
}

export function fmtCountdown(expiresAt: number): string {
  const ms = Math.max(0, expiresAt - Date.now());
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h + 'h ' + String(m).padStart(2, '0') + 'm';
}
