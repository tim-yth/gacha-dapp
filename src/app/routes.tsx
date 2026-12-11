// URL → page. Tab roots load with the app; deeper pages and games load on demand.
import { Suspense, lazy } from 'react';
import type { ComponentType, ReactNode } from 'react';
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

const PlayDetail = lazy(() => import('../pages/PlayDetail'));
const Account = lazy(() => import('../pages/Account'));
const Ledger = lazy(() => import('../pages/Ledger'));
const Limits = lazy(() => import('../pages/Limits'));
const Fairness = lazy(() => import('../pages/Fairness'));
const Help = lazy(() => import('../pages/Help'));
const Kit = import.meta.env.DEV ? lazy(() => import('../pages/Kit')) : null;
const KitGame = import.meta.env.DEV ? lazy(() => import('../pages/KitGame')) : null;

export function Spinner() {
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
      <ActivityIndicator size={28} />
    </div>
  );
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

export function renderRoute(path: string): ReactNode {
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
