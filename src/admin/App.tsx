// Dashboard shell: Google sign-in gate, sidebar (computers) / tab bar (phones), and the page router.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { haptic } from '../lib/haptics';
import type { ConfigDTO } from '../../shared/api-types';
import { AlertHost, BannerHost, Button, Icon, IconButton, Segmented, showBanner } from '../ui';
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
import { setTheme, useTheme } from './theme';
import type { AdminTheme } from './theme';

const THEMES: { value: AdminTheme; label: string; icon: IconName }[] = [
  { value: 'dark', label: '深色', icon: 'moon' },
  { value: 'light', label: '淺色', icon: 'sun' },
  { value: 'auto', label: '跟著裝置', icon: 'appearance' },
];

/** Sidebar (computers): the three choices side by side. */
function ThemeSwitch() {
  const theme = useTheme();
  return (
    <Segmented<AdminTheme>
      size="small"
      value={theme}
      onChange={setTheme}
      label="外觀"
      options={THEMES.map((o) => ({ value: o.value, label: o.value === 'auto' ? '自動' : o.label }))}
    />
  );
}

/** Account bar (phones): one button that steps dark → light → device. */
function ThemeButton() {
  const theme = useTheme();
  const i = THEMES.findIndex((o) => o.value === theme);
  const next = THEMES[(i + 1) % THEMES.length];
  return (
    <IconButton
      icon={THEMES[i].icon}
      label={`外觀：${THEMES[i].label}，點一下換成${next.label}`}
      size="small"
      onClick={() => {
        setTheme(next.value);
        showBanner({ title: `外觀：${next.label}`, icon: next.icon });
      }}
    />
  );
}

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

/** Phone tab bar: a lens marks the page; drag along the bar to move it, let go to open that page
 *  (same feel as the game site's tab bar). */
function TabBar({ active }: { active: string }) {
  const index = Math.max(0, NAV.findIndex((n) => n.path === active));
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; x0: number; dragging: boolean; last: number } | null>(null);
  const suppress = useRef(false);

  useLayoutEffect(() => {
    ref.current?.style.setProperty('--lens-x', String(index));
  }, [index]);

  const posFromX = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const item = (r.width - 8) / NAV.length;
    return Math.min(NAV.length - 1, Math.max(0, (clientX - r.left - 4) / item - 0.5));
  };
  const settle = (to: number) => ref.current?.style.setProperty('--lens-x', String(to));

  return (
    <nav
      ref={ref}
      className="adm-tabs glass"
      aria-label="後台頁面"
      style={{ '--lens-x': index } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        drag.current = { id: e.pointerId, x0: e.clientX, dragging: false, last: index };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        if (!d.dragging) {
          if (Math.abs(e.clientX - d.x0) < 8) return;
          d.dragging = true;
          ref.current?.setPointerCapture(e.pointerId);
          ref.current?.setAttribute('data-dragging', '');
        }
        const pos = posFromX(e.clientX);
        ref.current?.style.setProperty('--lens-x', pos.toFixed(3));
        const near = Math.round(pos);
        if (near !== d.last) {
          d.last = near;
          haptic('selection');
        }
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || !d.dragging) return;
        ref.current?.removeAttribute('data-dragging');
        // The click that ends a drag must not also open the tab under the finger.
        suppress.current = true;
        window.setTimeout(() => (suppress.current = false), 0);
        const near = Math.round(posFromX(e.clientX));
        settle(near);
        const item = NAV[near];
        if (item && item.path !== active) navigate(item.path);
        else settle(index);
      }}
      onPointerCancel={() => {
        drag.current = null;
        ref.current?.removeAttribute('data-dragging');
        settle(index);
      }}
      onClickCapture={(e) => {
        if (suppress.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <span className="adm-tab-lens" aria-hidden="true" />
      {NAV.map((n) => (
        <NavLink key={n.path} item={n} active={active === n.path} className="adm-tab">
          <Icon name={n.icon} size={22} filled={active === n.path} />
          {n.short}
        </NavLink>
      ))}
    </nav>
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
          <ThemeSwitch />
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
          <ThemeButton />
          <Button tone="gray" size="small" icon="logout" onClick={signOutNow}>
            登出
          </Button>
        </div>
        {page(path)}
      </main>
      <TabBar active={active} />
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
