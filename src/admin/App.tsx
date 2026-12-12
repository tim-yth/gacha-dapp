// Dashboard shell: Google sign-in gate, sidebar (computers) / tab bar (phones), and the page router.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { ConfigDTO } from '../../shared/api-types';
import { AlertHost, BannerHost, Button, Icon } from '../ui';
import type { IconName } from '../ui';
import Games from './pages/Games';
import Live from './pages/Live';
import Money from './pages/Money';
import Overview from './pages/Overview';
import PlayerDetail from './pages/PlayerDetail';
import Players from './pages/Players';
import System from './pages/System';
import { navigate, usePath } from './router';
import { signOutNow, useSession } from './session';
import SignIn, { Avatar } from './SignIn';

interface NavItem {
  path: string;
  label: string;
  short: string;
  icon: IconName;
}

const NAV: NavItem[] = [
  { path: '/admin', label: '總覽', short: '總覽', icon: 'chart' },
  { path: '/admin/games', label: '遊戲', short: '遊戲', icon: 'gamecontroller' },
  { path: '/admin/players', label: '玩家', short: '玩家', icon: 'person' },
  { path: '/admin/money', label: '資金', short: '資金', icon: 'banknote' },
  { path: '/admin/live', label: '即時動態', short: '動態', icon: 'bolt' },
  { path: '/admin/system', label: '系統', short: '系統', icon: 'slider' },
];

function activeItem(path: string): string {
  const hit = [...NAV].reverse().find((n) => (n.path === '/admin' ? path === '/admin' || path === '/admin/' : path.startsWith(n.path)));
  return hit?.path ?? '/admin';
}

function NavLink({ item, active, children, className }: { item: NavItem; active: boolean; children: ReactNode; className?: string }) {
  return (
    <a
      href={item.path}
      className={className}
      aria-current={active ? 'page' : undefined}
      data-press="dim"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(item.path);
      }}
    >
      {children}
    </a>
  );
}

function page(path: string): ReactNode {
  const p = path.replace(/\/+$/, '') || '/admin';
  const player = /^\/admin\/players\/([^/]+)$/.exec(p);
  if (player) return <PlayerDetail id={decodeURIComponent(player[1])} />;
  switch (p) {
    case '/admin/games':
      return <Games />;
    case '/admin/players':
      return <Players />;
    case '/admin/money':
      return <Money />;
    case '/admin/live':
      return <Live />;
    case '/admin/system':
      return <System />;
    default:
      return <Overview />;
  }
}

function useConfig(): ConfigDTO | null {
  const [config, setConfig] = useState<ConfigDTO | null>(null);
  useEffect(() => {
    let live = true;
    fetch('/api/config', { headers: { 'x-lang': 'zh-Hant' } })
      .then((r) => r.json())
      .then((d: { config?: ConfigDTO }) => live && d.config && setConfig(d.config))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return config;
}

function Shell({ email }: { email: string }) {
  const path = usePath();
  const active = activeItem(path);
  const config = useConfig();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  const mode = config ? (config.mode === 'mainnet' ? '正式網' : '測試網（測試用的錢）') : null;
  return (
    <>
      <aside className="adm-side">
        <div className="adm-brand">
          <div className="adm-brand-mark">星</div>
          <div>
            <b>星匣</b>
            <span>營運後台</span>
          </div>
        </div>
        <nav className="adm-nav" aria-label="後台頁面">
          {NAV.map((n) => (
            <NavLink key={n.path} item={n} active={active === n.path}>
              <Icon name={n.icon} size={20} />
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="adm-side-foot">
          {mode ? (
            <span className="adm-mode" data-live={config?.mode === 'mainnet' ? '' : undefined}>
              <i />
              {mode}
            </span>
          ) : null}
          <div className="adm-account" title={email}>
            <Avatar email={email} />
            <span className="adm-account-text">
              <span>已登入</span>
              <b>{email}</b>
            </span>
          </div>
          <Button tone="gray" size="small" icon="logout" onClick={signOutNow}>
            登出
          </Button>
        </div>
      </aside>
      <main className="adm-main">
        <div className="adm-account-bar">
          <Avatar email={email} />
          <b title={email}>{email}</b>
          <Button tone="gray" size="small" icon="logout" onClick={signOutNow}>
            登出
          </Button>
        </div>
        {page(path)}
      </main>
      <nav className="adm-tabs glass" aria-label="後台頁面">
        {NAV.map((n) => (
          <NavLink key={n.path} item={n} active={active === n.path} className="adm-tab">
            <Icon name={n.icon} size={22} filled={active === n.path} />
            {n.short}
          </NavLink>
        ))}
      </nav>
    </>
  );
}

export default function AdminApp() {
  const session = useSession();
  return (
    <>
      {session.phase === 'in' ? <Shell email={session.email} /> : <SignIn session={session} />}
      <AlertHost />
      <BannerHost />
    </>
  );
}
