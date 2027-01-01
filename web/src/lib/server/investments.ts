import { error } from '@sveltejs/kit';
import { z } from 'zod';

export const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-]{0,19}$/);
export const exchange = z.string().regex(/^(?:[A-Z0-9][A-Z0-9 ._\-]{0,39})?$/);
export const currency = z.string().regex(/^[A-Z]{3}$/);
const id = z.uuid();
const version = z.iso.datetime({ precision: 3 });
const sellableShares = (shares: number) => shares > 0 && shares <= 1e9 &&
  /^(?:0|[1-9]\d{0,9})(?:\.\d{1,6})?$/.test(String(shares));
const holding = z.strictObject({
  id: id.optional(), symbol, exchange, shares: z.number().finite().refine(sellableShares),
  averagePrice: z.number().finite().nonnegative().max(1e12), currency,
  updatedAt: version.optional()
}).refine((v) => !!v.id === !!v.updatedAt);
// Decimal strings avoid rounding at the API boundary and allow exact share subtraction.
const decimal = (places: number, max: bigint) => z.string().refine((s) => {
  if (!new RegExp(`^(?:0|[1-9]\\d{0,9})(?:\\.\\d{1,${places}})?$`).test(s)) return false;
  const [whole, fraction = ''] = s.split('.');
  const units = BigInt(whole) * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, '0'));
  return units > 0n && units <= max;
});
const sale = z.strictObject({
  action: z.literal('sell'), requestId: id, id, updatedAt: version,
  shares: decimal(6, 1000000000000000n),
  unitPrice: decimal(6, 1000000000000000n),
  totalEur: decimal(2, 100000000000n),
  // The server does not know the client's timezone; tomorrow UTC can already be today there.
  date: z.iso.date().refine((d) => !d.startsWith('0000') && d <= new Date(Date.now() + 86400000).toISOString().slice(0, 10))
});
export const investmentCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('save'), holding }),
  z.strictObject({ action: z.literal('delete'), id, updatedAt: version }),
  sale
]);
export type InvestmentCommand = z.infer<typeof investmentCommand>;

export async function holdings(db: D1Database, owner: string) {
  const rows = await db.prepare(
    `SELECT id,symbol,exchange,shares,average_price AS averagePrice,currency,updated_at AS updatedAt
     FROM investment_holdings WHERE owner=? ORDER BY symbol,exchange,id`
  ).bind(owner).all();
  return rows.results;
}

export async function changeHolding(db: D1Database, owner: string, command: InvestmentCommand) {
  if (command.action === 'sell') return sell(db, owner, command);
  let result: D1Result;
  if (command.action === 'delete') {
    result = await db.prepare('DELETE FROM investment_holdings WHERE owner=? AND id=? AND updated_at=?')
      .bind(owner, command.id, command.updatedAt).run();
  } else {
    const h = command.holding;
    if (h.id && h.updatedAt) {
      const next = new Date(Math.max(Date.now(), Date.parse(h.updatedAt) + 1)).toISOString();
      result = await db.prepare(
        `UPDATE investment_holdings SET symbol=?,exchange=?,shares=?,average_price=?,currency=?,updated_at=?
         WHERE owner=? AND id=? AND updated_at=?
           AND NOT EXISTS (SELECT 1 FROM investment_holdings
             WHERE owner=? AND symbol=? AND exchange=? AND currency=? AND id<>?)`
      ).bind(h.symbol, h.exchange, h.shares, h.averagePrice, h.currency, next, owner, h.id, h.updatedAt,
        owner, h.symbol, h.exchange, h.currency, h.id).run();
    } else {
      result = await db.prepare(
        `INSERT INTO investment_holdings(id,owner,symbol,exchange,shares,average_price,currency,updated_at)
         SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM investment_holdings WHERE owner=?)<200
          AND NOT EXISTS (SELECT 1 FROM investment_holdings WHERE owner=? AND symbol=? AND exchange=? AND currency=?)`
      ).bind(crypto.randomUUID(), owner, h.symbol, h.exchange, h.shares, h.averagePrice, h.currency,
        new Date().toISOString(), owner, owner, h.symbol, h.exchange, h.currency).run();
    }
  }
  if (!result.meta.changes) error(409, 'Holding changed, already exists, or the 200-holding limit was reached. Reload and check your portfolio.');
  return holdings(db, owner);
}

function shareUnits(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
}

async function sell(db: D1Database, owner: string, command: z.infer<typeof sale>) {
  const payload = JSON.stringify([command.id, command.updatedAt, command.shares,
    command.unitPrice, command.totalEur, command.date]);
  const prior = async () => db.prepare('SELECT owner,payload FROM investment_sales WHERE request_id=?')
    .bind(command.requestId).first<{ owner: string; payload: string }>();
  const existing = await prior();
  if (existing) {
    if (existing.owner !== owner || existing.payload !== payload) error(409, 'Sale request conflicts with an existing request.');
    return holdings(db, owner);
  }
  const h = await db.prepare(
    'SELECT symbol,exchange,currency,shares FROM investment_holdings WHERE owner=? AND id=? AND updated_at=?'
  ).bind(owner, command.id, command.updatedAt)
    .first<{ symbol: string; exchange: string; currency: string; shares: number }>();
  if (h) {
    const text = String(h.shares);
    // Older holdings can have arbitrary REAL precision; never round them to make a sale.
    if (!sellableShares(h.shares))
      error(409, 'Holding shares must be at most 1 billion with at most 6 decimal places to sell.');
    const available = shareUnits(text);
    const sold = shareUnits(command.shares);
    if (sold > available) error(409, 'Sale exceeds the holding.');
    const remaining = available - sold;
    const remainder = Number(`${remaining / 1000000n}.${String(remaining % 1000000n).padStart(6, '0')}`);
    const stamp = new Date(Math.max(Date.now(), Date.parse(command.updatedAt) + 1)).toISOString();
    const title = `Sale of ${command.shares} ${h.symbol}${h.exchange ? ` (${h.exchange})` : ''} at ${command.unitPrice} ${h.currency}`;
    const details = JSON.stringify({ budget_type: 'transaction', direction: 'income',
      category: 'custom:Investment sale', amount: command.totalEur });
    await db.prepare(
      `INSERT INTO investment_sales(request_id,owner,payload,holding_id,holding_version,original_shares,
         remaining_shares,item_id,title,sale_date,details,created_at)
       SELECT ?,?,?,?,?,?,?,?,?,?,?,?
       WHERE EXISTS (SELECT 1 FROM investment_holdings WHERE owner=? AND id=? AND updated_at=? AND shares=?)
         AND NOT EXISTS (SELECT 1 FROM investment_sales WHERE request_id=?)`
    ).bind(command.requestId, owner, payload, command.id, command.updatedAt, h.shares,
      remainder, crypto.randomUUID(), title, command.date, details, stamp,
      owner, command.id, command.updatedAt, h.shares, command.requestId).run();
  }
  // This also resolves races and retries after a response was lost.
  const recorded = await prior();
  if (!recorded || recorded.owner !== owner || recorded.payload !== payload)
    error(409, 'Holding changed or sale request conflicts. Reload and check your portfolio.');
  return holdings(db, owner);
}
