// Read-only routes behind the operator dashboard (/admin). Each one checks the admin key
// (server/admin.ts requireAdmin, which also locks out an IP after too many wrong keys).
import type { Hono } from 'hono';
import { requireAdmin } from './admin';
import { adminPlayer, adminPlayers, adminPlays } from './admin-players';
import { adminGames, adminOverview, adminSeries } from './admin-stats';
import { adminSystem } from './admin-system';
import type { AppEnv } from './env';

export function mountAdminRoutes(app: Hono<AppEnv, any, any>): void {
  /** Who is signed in to the dashboard. */
  app.get('/admin/me', async (c) => c.json({ ok: true, who: await requireAdmin(c) }));

  app.get('/admin/overview', async (c) => {
    await requireAdmin(c);
    return c.json(await adminOverview(c));
  });

  app.get('/admin/series', async (c) => {
    await requireAdmin(c);
    return c.json(await adminSeries(c));
  });

  app.get('/admin/games', async (c) => {
    await requireAdmin(c);
    return c.json(await adminGames(c));
  });

  app.get('/admin/players', async (c) => {
    await requireAdmin(c);
    return c.json(await adminPlayers(c));
  });

  app.get('/admin/players/:id', async (c) => {
    await requireAdmin(c);
    return c.json(await adminPlayer(c));
  });

  app.get('/admin/plays', async (c) => {
    await requireAdmin(c);
    return c.json(await adminPlays(c));
  });

  app.get('/admin/system', async (c) => {
    await requireAdmin(c);
    return c.json(await adminSystem(c));
  });
}
