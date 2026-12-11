// Public win feed: recent settled rounds with mult ≥ 5 or payout ≥ 50 (flagged at settlement).
import type { WinFeedResponse } from '../shared/api-types';
import type { GameId } from '../shared/catalog';
import type { C } from './env';
import { displayName, requestLang } from './i18n';
import { usdt } from './util';

export async function winFeed(c: C): Promise<WinFeedResponse> {
  const { results } = await c.env.DB.prepare(
    `SELECT p.game, a.display_name, p.stake_cents, p.mult, p.payout_cents, p.settled_at
     FROM plays p JOIN accounts a ON a.id = p.account_id
     WHERE p.feed = 1 ORDER BY p.settled_at DESC LIMIT 20`,
  ).all<{ game: GameId; display_name: string; stake_cents: number; mult: number; payout_cents: number; settled_at: number }>();
  const lang = requestLang(c);
  return {
    ok: true,
    wins: results.map((r) => ({
      game: r.game,
      displayName: displayName(lang, r.display_name),
      stake: usdt(r.stake_cents),
      mult: r.mult,
      payout: usdt(r.payout_cents),
      at: r.settled_at,
    })),
  };
}
