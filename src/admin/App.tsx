// Dashboard shell: sign-in gate, sidebar (computers) / tab bar (phones), and the page router.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { ConfigDTO } from '../../shared/api-types';
import { AlertHost, BannerHost, Button, Icon, Switch, TextField } from '../ui';
import type { IconName } from '../ui';
import { saveKey, signOut, signOutReason, tryKey, useAdminKey } from './api';
import Games from './pages/Games';
import Live from './pages/Live';
import Money from './pages/Money';
import Overview from './pages/Overview';
import PlayerDetail from './pages/PlayerDetail';
import Players from './pages/Players';
import System from './pages/System';
import { navigate, usePath } from './router';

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

function Shell() {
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
          <Button tone="gray" size="small" icon="logout" onClick={() => signOut()}>
            登出
          </Button>
        </div>
      </aside>
      <main className="adm-main">{page(path)}</main>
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

function SignIn() {
  const [value, setValue] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(signOutReason);
  const submit = async () => {
    const k = value.trim();
    if (!k) {
      setError('請輸入管理金鑰。');
      return;
    }
    setBusy(true);
    setError(null);
    const problem = await tryKey(k);
    setBusy(false);
    if (problem) setError(problem);
    else saveKey(k, remember);
  };
  return (
    <main className="adm-login">
      <form
        className="adm-login-card"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="adm-brand-mark">星</div>
        <h1>星匣 營運後台</h1>
        <p>輸入管理金鑰後，就能看營收、玩家與資金狀況。</p>
        <TextField
          value={value}
          onChange={setValue}
          type="password"
          placeholder="管理金鑰"
          autoComplete="current-password"
          aria-label="管理金鑰"
          icon="key"
          autoFocus
        />
        <label className="adm-check">
          <span>
            記住這台裝置
            <span className="caption t2" style={{ display: 'block' }}>
              不勾的話，關掉分頁就要重新輸入
            </span>
          </span>
          <Switch checked={remember} onChange={setRemember} label="記住這台裝置" />
        </label>
        {error ? (
          <div className="adm-error" role="alert">
            {error}
          </div>
        ) : null}
        <Button type="submit" size="large" full loading={busy}>
          進入後台
        </Button>
      </form>
    </main>
  );
}

export default function AdminApp() {
  const key = useAdminKey();
  return (
    <>
      {key ? <Shell /> : <SignIn />}
      <AlertHost />
      <BannerHost />
    </>
  );
}
