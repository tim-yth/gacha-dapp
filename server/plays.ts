// Round history: list and detail.
import type { PlayDetailResponse, PlaysResponse } from '../shared/api-types';
import { isGameId } from '../shared/catalog';
import type { CardRow, PlayRow } from './db';
import { CARD_COLS, PLAY_SELECT } from './db';
import { cardDto, playDto } from './dto';
import type { C } from './env';
import { fail, MSG } from './errors';
import { loadPlay, settleDue } from './rounds';
import { parseJson } from './util';
import { playAnchors } from './anchor/proof';

export async function listPlays(c: C, accountId: string): Promise<PlaysResponse> {
  const game = c.req.query('game') || undefined;
  if (game !== undefined && !isGameId(game)) fail(400, 'BAD_INPUT', MSG.gameNotFound);
  const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 30));
  const cursor = c.req.query('cursor') || null;
  await settleDue(c, accountId);
  const where = ['p.account_id = ?'];
  const binds: unknown[] = [accountId];
  if (game) {
    where.push('p.game = ?');
    binds.push(game);
  }
  if (cursor) {
    where.push('p.id < ?');
    binds.push(cursor);
  }
  const { results } = await c.env.DB.prepare(`${PLAY_SELECT} WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ?`)
    .bind(...binds, limit + 1)
    .all<PlayRow>();
  const page = results.slice(0, limit);
  return { ok: true, plays: page.map(playDto), nextCursor: results.length > limit ? page[page.length - 1].id : null };
}

export async function playDetail(c: C, accountId: string, playId: string): Promise<PlayDetailResponse> {
  await settleDue(c, accountId);
  const play = await loadPlay(c.env.DB, accountId, playId);
  if (!play) fail(404, 'NOT_FOUND', MSG.playNotFound);
  const card = await c.env.DB.prepare(`SELECT ${CARD_COLS} FROM cards WHERE play_id = ?`).bind(play.id).first<CardRow>();
  return {
    ok: true,
    play: playDto(play),
    actions: parseJson<unknown[]>(play.actions_json, []),
    view: parseJson(play.view_json, null),
    card: card ? cardDto(card, c.var.deps.now()) : null,
    ...(await playAnchors(c.env, play)),
  };
}
