// URL → page. Tab roots load with the app; deeper pages and games load on demand.
import { Component, Suspense } from 'react';
import type { ComponentType, ErrorInfo, ReactNode } from 'react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/display';
import { lazyChunk } from '../lib/stale';
import { t } from '../lib/i18n';
import { ActivityIndicator } from '../ui/Button';
import { isGameId } from '../../shared/catalog';
import { GAME_SCREENS } from '../games/registry';
import { useGameScreenKey } from '../game-kit/resync';
import Home from '../pages/Home';
import Games from '../pages/Games';
import Search from '../pages/Search';
import Collection from '../pages/Collection';
import Activity from '../pages/Activity';
import NotFound from '../pages/NotFound';

const PlayDetail = lazyChunk(() => import('../pages/PlayDetail'));
const Account = lazyChunk(() => import('../pages/Account'));
const Ledger = lazyChunk(() => import('../pages/Ledger'));
const Limits = lazyChunk(() => import('../pages/Limits'));
const Fairness = lazyChunk(() => import('../pages/Fairness'));
const Help = lazyChunk(() => import('../pages/Help'));
const Kit = import.meta.env.DEV ? lazyChunk(() => import('../pages/Kit')) : null;
const KitGame = import.meta.env.DEV ? lazyChunk(() => import('../pages/KitGame')) : null;

export function Spinner() {
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
      <ActivityIndicator size={28} />
    </div>
  );
}

/** A screen that failed to load or crashed shows this instead of taking the whole app down. */
class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[screen]', error, info.componentStack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24 }}>
        <EmptyState
          icon="arrow.clockwise"
          title={t('畫面沒有載入成功')}
          message={t('可能是網站剛更新，重新整理一下就好。')}
          action={<Button onClick={() => location.reload()}>{t('重新整理')}</Button>}
        />
      </div>
    );
  }
}

function L({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
}

/** Full-screen routes hide the tab bar (games). */
export function isFullScreen(path: string): boolean {
  return /^\/games\/[a-z]+$/.test(path) || path === '/kit/game';
}

/** A game screen, rebuilt from the server when its round moved on elsewhere (see resyncGameScreen). */
function GameHost({ Screen }: { Screen: ComponentType }) {
  return <Screen key={useGameScreenKey()} />;
}

/** The screen for a URL, inside its own error view (a failure there never blanks the whole app). */
export function renderRoute(path: string): ReactNode {
  return <RouteBoundary key={path}>{screenFor(path)}</RouteBoundary>;
}

function screenFor(path: string): ReactNode {
  switch (path) {
    case '/':
      return <Home />;
    case '/games':
      return <Games />;
    case '/search':
      return <Search />;
    case '/collection':
      return <Collection />;
    case '/activity':
      return <Activity />;
    case '/account':
      return (
        <L>
          <Account />
        </L>
      );
    case '/account/ledger':
      return (
        <L>
          <Ledger />
        </L>
      );
    case '/account/limits':
      return (
        <L>
          <Limits />
        </L>
      );
    case '/fairness':
      return (
        <L>
          <Fairness />
        </L>
      );
    case '/help':
      return (
        <L>
          <Help />
        </L>
      );
  }
  if (Kit && path === '/kit')
    return (
      <L>
        <Kit />
      </L>
    );
  if (KitGame && path === '/kit/game')
    return (
      <L>
        <KitGame />
      </L>
    );
  const g = path.match(/^\/games\/([a-z]+)$/);
  if (g && isGameId(g[1])) {
    const Screen = GAME_SCREENS[g[1]];
    return (
      <L>
        <GameHost Screen={Screen} />
      </L>
    );
  }
  const a = path.match(/^\/activity\/([^/]+)$/);
  if (a)
    return (
      <L>
        <PlayDetail id={decodeURIComponent(a[1])} />
      </L>
    );
  return <NotFound />;
}
