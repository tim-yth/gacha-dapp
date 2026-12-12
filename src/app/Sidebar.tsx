// Desktop/tablet sidebar (≥ 768px, iPadOS / macOS style): brand, game search,
// the four sections, and the account card with quick top-up / withdraw.
// Phones use the floating tab bar instead (Shell renders one or the other).
import { useRef, useState } from 'react';
import { Icon } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { AppIcon } from '../ui/display';
import { Button } from '../ui/Button';
import { haptic } from '../lib/haptics';
import { fmtMoney } from '../lib/format';
import { useAccount } from '../api/account';
import { DepositSheet } from '../pages/DepositSheet';
import { WithdrawSheet } from '../pages/WithdrawSheet';
import { Avatar } from './Avatar';
import { TABS, currentEntry, getNav, popToRoot, push, switchTab, useNav } from './nav';
import type { TabId } from './nav';
import { setSearchQuery, useSearchQuery } from './search';
import './sidebar.css';
import { t } from '../lib/i18n';

const ITEMS: Record<Exclude<TabId, 'search'>, { label: string; icon: IconName }> = {
  home: { label: '首頁', icon: 'house' },
  games: { label: '遊戲', icon: 'gamecontroller' },
  collection: { label: '收藏', icon: 'cards' },
  activity: { label: '紀錄', icon: 'clock' },
};

function go(tab: TabId) {
  const nav = getNav();
  if (nav.tab === 'search' && tab !== 'search') setSearchQuery('');
  if (tab === nav.tab) {
    if (nav.stacks[tab].length > 1) popToRoot();
    else window.dispatchEvent(new CustomEvent('sb:scrolltop', { detail: tab }));
    return;
  }
  switchTab(tab);
}

export function Sidebar() {
  const nav = useNav();
  const top = currentEntry(nav).path;
  const onAccount = top === '/account' || top.startsWith('/account/');
  const { account, config } = useAccount();
  const [deposit, setDeposit] = useState(false);
  const [withdraw, setWithdraw] = useState(false);

  return (
    <aside className="sidebar-wrap">
      <nav className="sidebar glass" aria-label={t('分頁')}>
        <div className="sidebar-brand">
          <AppIcon src="/icons/icon-192.png" size={30} alt="" />
          <span>{t('星匣')}</span>
          {config && config.mode !== 'mainnet' ? <span className="sidebar-net">{t('測試網')}</span> : null}
        </div>

        <SidebarSearch active={nav.tab === 'search'} />

        <ul className="sidebar-list" role="list">
          {TABS.map((tab) => {
            const m = ITEMS[tab as Exclude<TabId, 'search'>];
            const sel = nav.tab === tab && !onAccount;
            return (
              <li key={tab}>
                <button
                  type="button"
                  className="sidebar-item"
                  aria-current={sel ? 'page' : undefined}
                  data-press="soft"
                  onClick={() => {
                    haptic('selection');
                    go(tab);
                  }}
                >
                  <Icon name={m.icon} filled={sel} size={22} />
                  <span>{t(m.label)}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="sidebar-spacer" />

        <div className="sidebar-foot">
          <button
            type="button"
            className="sidebar-account"
            aria-current={onAccount ? 'page' : undefined}
            aria-label={t('帳戶')}
            data-press="soft"
            onClick={() => {
              haptic('light');
              if (top !== '/account') push('/account');
            }}
          >
            <Avatar seed={account?.id} size={40} />
            <span className="sidebar-account-main">
              <span className="sidebar-account-name">{account?.displayName ?? t('帳戶')}</span>
              <span className="sidebar-account-balance t-num">{account ? `${fmtMoney(account.balance)} USDT` : '—'}</span>
            </span>
            <Icon name="chevron.right" size={14} weight={2.5} />
          </button>
          <div className="sidebar-money">
            <Button size="small" icon="plus" tone="primary" onClick={() => setDeposit(true)}>
              {t('儲值')}
            </Button>
            {config?.money ? (
              <Button size="small" icon="arrow.up" tone="gray" onClick={() => setWithdraw(true)}>
                {t('提領')}
              </Button>
            ) : null}
          </div>
        </div>
      </nav>
      <DepositSheet open={deposit} onClose={() => setDeposit(false)} />
      <WithdrawSheet open={withdraw} onClose={() => setWithdraw(false)} />
    </aside>
  );
}

function SidebarSearch({ active }: { active: boolean }) {
  const query = useSearchQuery();
  const ref = useRef<HTMLInputElement>(null);
  const open = () => {
    if (getNav().tab !== 'search') switchTab('search');
  };
  return (
    <label className="sidebar-search" data-active={active ? '' : undefined}>
      <Icon name="magnifyingglass" size={17} weight={2} />
      <input
        ref={ref}
        type="search"
        enterKeyHint="search"
        placeholder={t('搜尋遊戲')}
        aria-label={t('搜尋遊戲')}
        value={query}
        onFocus={open}
        onChange={(e) => {
          open();
          setSearchQuery(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            setSearchQuery('');
            ref.current?.blur();
            const nav = getNav();
            if (nav.tab === 'search') switchTab(nav.lastTab);
          }
        }}
      />
      {query ? (
        <button
          type="button"
          className="sidebar-search-clear"
          aria-label={t('清除')}
          onClick={() => {
            setSearchQuery('');
            ref.current?.focus();
          }}
        >
          <Icon name="xmark" size={10} weight={3} />
        </button>
      ) : null}
    </label>
  );
}
