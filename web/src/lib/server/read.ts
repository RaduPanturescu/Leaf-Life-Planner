import { drizzle } from 'drizzle-orm/d1';
import { sql } from 'drizzle-orm';
import { storageRate } from '../domain';
import type { Item, Member, AdminData, Account, Attachment } from '../model';
import { missingActivityColumn } from './auth';
/** Attachment IDs also serve as private object keys. Every download requires an owner check. */
export async function planner(db: D1Database, owner: string): Promise<Item[]> {
  const orm = drizzle(db);
  const [items, files] = await Promise.all([
    orm.all<Omit<Item, 'completed' | 'details' | 'files'> & { completed: number; details: string }>(
      sql`SELECT id,kind,title,date,priority,notes,completed,details,created_at,updated_at FROM items WHERE owner=${owner} ORDER BY created_at DESC`
    ),
    orm.all<Attachment & { item: string }>(
      sql`SELECT id,item,mime,bytes FROM files WHERE owner=${owner} AND item IS NOT NULL AND state='ready' ORDER BY position`
    )
  ]);
  const groups = new Map<string, Attachment[]>();
  for (const { item, ...file } of files) {
    if (!groups.has(item)) groups.set(item, []);
    groups.get(item)!.push(file);
  }
  return items.map((i) => ({
    ...i,
    completed: !!i.completed,
    details: JSON.parse(i.details),
    files: groups.get(i.id) || []
  }));
}
export async function administration(
  env: App.Platform['env'],
  user: Member
): Promise<AdminData | undefined> {
  if (!user.admin) return;
  const orm = drizzle(env.DB);
  const loadAccounts = (activity: ReturnType<typeof sql>) => orm.all<Account>(
    sql`SELECT u.id,u.email,u.admin,u.allowed,u.active,u.subject IS NOT NULL enrolled,${activity} AS lastActivity,coalesce(sum(f.bytes),0) bytes FROM users u LEFT JOIN files f ON f.owner=u.id GROUP BY u.id ORDER BY email`
  );
  let activityAvailable = true;
  let accounts: Account[];
  try {
    accounts = await loadAccounts(sql`u.last_activity`);
  } catch (error) {
    if (!missingActivityColumn(error)) throw error;
    activityAvailable = false;
    accounts = await loadAccounts(sql`NULL`);
  }
  const s = await orm.get<{
    registration: number;
    cap: number;
    reserved: number;
    writes: number;
    reads: number;
  }>(sql`SELECT registration,cap,
 (SELECT coalesce(sum(f.bytes),0) FROM files f WHERE f.state!='ready' OR
  (f.item IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.picture=f.id AND u.id=f.owner))) reserved,
 coalesce(writes,0) writes, coalesce(reads,0) reads FROM settings LEFT JOIN operations ON month=strftime('%Y-%m','now') WHERE id=1`);
  const { registration, ...usage } = s;
  return {
    activityAvailable,
    accounts: accounts.map((a) => ({
      id: a.id,
      email: a.email,
      admin: !!a.admin,
      active: !!a.active,
      allowed: !!a.allowed,
      enrolled: !!a.enrolled,
      lastActivity: a.lastActivity,
      bytes: a.bytes
    })),
    registration: !!registration,
    usage: {
      ...usage,
      used: accounts.reduce((v, a) => v + a.bytes, 0),
      rate: storageRate(env.R2_SUBSCRIBED_BEFORE_2027 === 'true')
    }
  };
}
