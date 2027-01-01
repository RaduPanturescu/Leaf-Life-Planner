import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { currency, exchange, symbol } from './investments';

export const watchlistName = z.string().trim().min(1).max(200).regex(/^[^\u0000-\u001f\u007f-\u009f]+$/u);
export const watchlistCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add'), symbol, exchange, currency, name: watchlistName }),
  z.strictObject({ action: z.literal('remove'), id: z.uuid(), updatedAt: z.iso.datetime({ precision: 3 }) })
]);
export type WatchlistCommand = z.infer<typeof watchlistCommand>;

export async function watchlist(db: D1Database, owner: string) {
  const rows = await db.prepare(
    `SELECT id,symbol,exchange,currency,name,updated_at AS updatedAt
     FROM investment_watchlist WHERE owner=? ORDER BY symbol,exchange,currency,id`
  ).bind(owner).all();
  return rows.results;
}

export async function changeWatchlist(db: D1Database, owner: string, command: WatchlistCommand) {
  const result = command.action === 'remove'
    ? await db.prepare('DELETE FROM investment_watchlist WHERE owner=? AND id=? AND updated_at=?')
      .bind(owner, command.id, command.updatedAt).run()
    : await db.prepare(
      `INSERT INTO investment_watchlist(id,owner,symbol,exchange,currency,name,updated_at)
       SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM investment_watchlist WHERE owner=?)<200
       AND NOT EXISTS (SELECT 1 FROM investment_watchlist WHERE owner=? AND symbol=? AND exchange=? AND currency=?)`
    ).bind(crypto.randomUUID(), owner, command.symbol, command.exchange, command.currency, command.name,
      new Date().toISOString(), owner, owner, command.symbol, command.exchange, command.currency).run();
  if (!result.meta.changes) error(409, 'Watchlist changed, already contains this instrument, or reached its 200-item limit.');
  return watchlist(db, owner);
}
