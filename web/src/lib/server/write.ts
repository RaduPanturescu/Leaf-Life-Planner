import { loanPaymentEntry, loanPrepareUpdate } from '../loans';
import { shoppingItems } from '../shopping';
import type { Draft } from '../model';
import { error, isHttpError } from '@sveltejs/kit';
import type { Attachment, Command, Member } from '../model';
import { GB, storageRate, cents } from '../domain';
import { cardBalance, cardEntry, editedRepaymentBalance, openingCard, repaymentLimitVerified } from '../credit';
import { checkAttachments, cleanup, cleanupAfterMutation, stage, validateFile } from './storage';
type Env = App.Platform['env'];
/** Store a complete draft, retaining only this owner's explicitly selected attachments. */
async function save(env: Env, user: Member, c: Extract<Command, { op: 'save' }>, uploads: File[]) {
  const db = env.DB,
    owner = user.id,
    // A client-generated UUID is only used for INSERT. Never upsert or change the owner's ID.
    id = c.id ?? c.createId ?? crypto.randomUUID();
  let i = c.item;
  const prior = c.id
    ? (
        await db
          .prepare("SELECT id,mime,bytes,position FROM files WHERE owner=? AND item=? AND state='ready'")
          .bind(owner, id)
          .all<Attachment & { position: number }>()
      ).results
    : [];
  const retained = prior.filter((f) => c.keep.includes(f.id));
  if (retained.length !== c.keep.length) error(400, 'Invalid attachments.');
  const current = c.id
    ? await db
        .prepare(
          'SELECT kind,title,date,priority,notes,completed,details FROM items WHERE owner=? AND id=? AND updated_at=?'
        )
        .bind(owner, id, c.version ?? '')
        .first<Omit<Draft, 'completed' | 'details'> & { completed: number; details: string }>()
    : null;
  if (c.id && (!current || current.kind !== i.kind))
    error(409, 'This entry changed. Reload before editing.');
  const previousDetails = current ? (JSON.parse(current.details) as Draft['details']) : undefined;
  let loanExpense: Draft | undefined;
  if (i.kind === 'budget') {
    if (i.details.budget_type === 'card_entry' || previousDetails?.budget_type === 'card_entry')
      error(400, 'Card ledger entries cannot be edited.');
    if (!current && i.details.budget_type === 'card')
      error(400, 'Create cards using the credit card action.');
    if ((i.details.budget_type === 'card') !== (previousDetails?.budget_type === 'card'))
      error(400, 'A card cannot be converted to another entry type.');
    if (i.details.budget_type === 'card' && previousDetails) {
      if (cents(i.details.debt) !== cents(previousDetails.debt))
        error(400, 'Change debt using card actions.');
      const limit = cents(i.details.limit)!;
      if (limit < cents(previousDetails.debt)! && limit < cents(previousDetails.limit)!)
        error(400, 'The credit limit cannot be lowered below the outstanding debt.');
    }
  }
  if (i.kind === 'loan') {
    try {
      i = loanPrepareUpdate(
        current
          ? { ...current, completed: !!current.completed, details: JSON.parse(current.details) }
          : undefined,
        i,
        c.installment
      );
      if (c.installment !== undefined) {
        if (!current || !c.id || !c.paymentDate) error(400, 'Invalid installment payment.');
        loanExpense = loanPaymentEntry(
          { ...current, completed: !!current.completed, details: JSON.parse(current.details) },
          c.installment,
          c.paymentDate
        );
      }
    } catch (e) {
      if (isHttpError(e)) throw e;
      error(409, (e as Error).message);
    }
  }
  const added = uploads.map((file) => ({ id: crypto.randomUUID(), mime: file.type, bytes: file.size }));
  checkAttachments(i, [...retained, ...added]);
  for (const f of uploads) await validateFile(f);
  await stage(env, owner, uploads, added);
  const stamp = new Date(Math.max(Date.now(), (Date.parse(c.version || '') || 0) + 1)).toISOString();
  const args = [
    i.kind,
    i.title,
    i.date,
    i.priority,
    i.notes,
    +i.completed,
    JSON.stringify(i.details),
    stamp
  ];
  const batch = c.id
    ? [
        db
          .prepare(
            'UPDATE items SET kind=?,title=?,date=?,priority=?,notes=?,completed=?,details=?,updated_at=? WHERE id=? AND owner=? AND updated_at=?'
          )
          .bind(...args, id, owner, c.version!),
        db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0"),
        db
          .prepare(
            "UPDATE files SET item=NULL,state='trash' WHERE owner=? AND item=? AND id NOT IN (SELECT value FROM json_each(?))"
          )
          .bind(owner, id, JSON.stringify(c.keep))
      ]
    : [
        db
          .prepare(
            'INSERT INTO items(kind,title,date,priority,notes,completed,details,updated_at,id,owner,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
          )
          .bind(...args, id, owner, stamp)
      ];
  if (c.requireAdjusterDisabled) {
    batch.unshift(
      db.prepare(`INSERT INTO write_guard SELECT 'conflict' WHERE EXISTS (
        SELECT 1 FROM time_sensitive_settings WHERE owner=? AND enabled=1
      )`).bind(owner)
    );
  }
  if (loanExpense && c.installment !== undefined) {
    const entry = loanExpense;
    batch.push(
      db.prepare('INSERT OR IGNORE INTO loan_payments(owner,loan,installment) VALUES(?,?,?)')
        .bind(owner, id, c.installment),
      db.prepare(
        `INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
         SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE changes()=1`
      ).bind(crypto.randomUUID(), owner, entry.kind, entry.title, entry.date, entry.priority,
        entry.notes, +entry.completed, JSON.stringify(entry.details), stamp, stamp)
    );
  }
  // Check inside the same transaction so two tabs cannot create competing starting balances.
  if (i.kind === 'budget' && i.details.budget_type === 'net_worth') {
    batch.unshift(
      db
        .prepare(
          `INSERT INTO write_guard SELECT 'conflict' WHERE EXISTS (
      SELECT 1 FROM items WHERE owner=? AND kind='budget' AND id!=?
      AND json_extract(details,'$.budget_type')='net_worth')`
        )
        .bind(owner, id)
    );
  }
  // Removing a file leaves a gap. Append after the last retained position.
  const nextPosition = retained.reduce((n, file) => Math.max(n, file.position + 1), 0);
  for (const [idx, file] of added.entries()) {
    batch.push(
      db
        .prepare(
          "UPDATE files SET item=?,state='ready',position=? WHERE id=? AND owner=? AND state='pending'"
        )
        .bind(id, nextPosition + idx, file.id, owner),
      db.prepare("INSERT INTO write_guard SELECT 'expired' WHERE changes()=0")
    );
  }
  try {
    await db.batch(batch);
  } catch (e) {
    if (added.length)
      await db
        .prepare(
          "UPDATE files SET state='trash' WHERE owner=? AND state='pending' AND id IN (SELECT value FROM json_each(?))"
        )
        .bind(owner, JSON.stringify(added.map((f) => f.id)))
        .run();
    throw e;
  }
  if (prior.length !== retained.length) await cleanupAfterMutation(env);
  return { id, updated_at: stamp, added };
}
async function cardMutation(
  env: Env,
  user: Member,
  c: Extract<Command, { op: 'card_create' | 'card_action' }>
) {
  const db = env.DB;
  const now = new Date().toISOString();
  const insert = (id: string, item: Draft, stamp: string) =>
    db
      .prepare(
        'INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
      )
      .bind(
        id,
        user.id,
        item.kind,
        item.title,
        item.date,
        item.priority,
        item.notes,
        +item.completed,
        JSON.stringify(item.details),
        stamp,
        stamp
      );
  if (c.op === 'card_create') {
    try {
      openingCard(c.item);
    } catch (e) {
      error(400, (e as Error).message);
    }
    const id = c.createId;
    const batch = [
      db
        .prepare("INSERT INTO write_guard SELECT 'conflict' WHERE EXISTS (SELECT 1 FROM items WHERE id=?)")
        .bind(id),
      insert(id, c.item, now)
    ];
    if (cents(c.item.details.debt))
      batch.push(
        insert(
          crypto.randomUUID(),
          cardEntry({ id, title: c.item.title }, 'charge', c.item.details.debt!, c.date),
          now
        )
      );
    await db.batch(batch);
    return;
  }
  const current = await db
    .prepare(
      "SELECT kind,title,date,priority,notes,completed,details FROM items WHERE owner=? AND id=? AND updated_at=? AND kind='budget' AND json_extract(details,'$.budget_type')='card'"
    )
    .bind(user.id, c.id, c.version)
    .first<Omit<Draft, 'completed' | 'details'> & { completed: number; details: string }>();
  if (!current) error(409, 'This card changed. Reload before continuing.');
  const card: Draft = {
    ...current,
    completed: !!current.completed,
    details: JSON.parse(current.details)
  };
  let debt: string;
  try {
    debt = cardBalance(card, c.action, c.amount);
  } catch (e) {
    error(400, (e as Error).message);
  }
  const stamp = new Date(Math.max(Date.now(), (Date.parse(c.version) || 0) + 1)).toISOString();
  await db.batch([
    db
      .prepare('UPDATE items SET details=?,updated_at=? WHERE owner=? AND id=? AND updated_at=?')
      .bind(JSON.stringify({ ...card.details, debt }), stamp, user.id, c.id, c.version),
    db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0"),
    insert(
      crypto.randomUUID(),
      cardEntry({ id: c.id, title: card.title }, c.action, c.amount, c.date),
      stamp
    )
  ]);
}
type CardRow = Omit<import('../model').Item, 'details' | 'completed' | 'files'> & {
  details: string; completed: number;
};
function cardRow(row: CardRow): import('../model').Item {
  return { ...row, details: JSON.parse(row.details), completed: !!row.completed, files: [] };
}
async function plannerCardItems(db: Env['DB'], owner: string, id: string) {
  const result = await db.prepare(
    'SELECT id,kind,title,date,priority,notes,completed,details,created_at,updated_at FROM items WHERE owner=? AND id=?'
  ).bind(owner, id).all<CardRow>();
  return result.results;
}
async function editCardRepayment(
  env: Env, user: Member, c: Extract<Command, { op: 'card_repayment_edit' }>
) {
  const db = env.DB;
  const entryRow = (await plannerCardItems(db, user.id, c.id))[0];
  const entry = entryRow && cardRow(entryRow);
  if (!entry || entry.updated_at !== c.version || entry.details.budget_type !== 'card_entry' ||
      entry.details.direction !== 'transfer' || !entry.details.card_id)
    error(409, 'This repayment changed or is unavailable. Reload before editing.');
  const cardSnapshot = (await plannerCardItems(db, user.id, entry.details.card_id))[0];
  const card = cardSnapshot && cardRow(cardSnapshot);
  if (!card || card.details.budget_type !== 'card')
    error(409, 'The linked card no longer exists. This repayment cannot be edited.');
  const revision = await db.prepare(
    'SELECT CAST(revision AS TEXT) AS revision FROM card_ledger_revisions WHERE owner=? AND card=?'
  ).bind(user.id, card.id).first<{ revision: string }>();
  if (!revision) error(409, 'Card history unavailable. Reload before editing.');
  const later: Pick<import('../model').Item, 'kind' | 'details' | 'created_at'>[] = [];
  let cursor: { created_at: string; id: string } | undefined;
  for (;;) {
    const page = await db.prepare(
      `SELECT id,created_at,json_extract(details,'$.amount') AS amount,
       json_extract(details,'$.direction') AS direction FROM items
       WHERE owner=? AND kind='budget' AND json_extract(details,'$.budget_type')='card_entry'
       AND json_extract(details,'$.card_id')=? AND created_at>=? AND id!=?
       AND (? IS NULL OR created_at>? OR (created_at=? AND id>?))
       ORDER BY created_at,id LIMIT 256`
    ).bind(user.id, card.id, entry.created_at, entry.id, cursor?.created_at ?? null,
      cursor?.created_at ?? null, cursor?.created_at ?? null, cursor?.id ?? null)
      .all<{ id: string; created_at: string; amount: unknown; direction: unknown }>();
    for (const row of page.results) {
      if (typeof row.amount !== 'string' || (row.direction !== 'expense' && row.direction !== 'transfer'))
        error(409, 'Card history is invalid. Repayment cannot be edited.');
      later.push({ kind: 'budget', created_at: row.created_at, details: {
        budget_type: 'card_entry', card_id: card.id, amount: row.amount, direction: row.direction
      } });
    }
    if (page.results.length < 256) break;
    cursor = page.results[page.results.length - 1];
  }
  let debt: string;
  try {
    debt = editedRepaymentBalance(card, entry, later, c.amount);
  } catch (e) {
    error(400, (e as Error).message);
  }
  const stamp = new Date(Math.max(Date.now(), (Date.parse(card.updated_at) || 0) + 1,
    (Date.parse(entry.updated_at) || 0) + 1)).toISOString();
  const details = { ...entry.details, amount: c.amount };
  if (repaymentLimitVerified(card, entry, later)) details.repayment_limit_verified = entry.created_at;
  else delete details.repayment_limit_verified;
  await db.batch([
    db.prepare(`INSERT INTO write_guard SELECT 'conflict' WHERE NOT EXISTS (
      SELECT 1 FROM card_ledger_revisions WHERE owner=? AND card=? AND CAST(revision AS TEXT)=?)`)
      .bind(user.id, card.id, revision.revision),
    db.prepare('UPDATE items SET details=?,updated_at=? WHERE owner=? AND id=? AND updated_at=? AND details=?')
      .bind(JSON.stringify({ ...card.details, debt }), stamp, user.id, card.id, card.updated_at, cardSnapshot.details),
    db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0"),
    db.prepare('UPDATE items SET date=?,details=?,updated_at=? WHERE owner=? AND id=? AND updated_at=? AND created_at=? AND date IS ? AND details=?')
      .bind(c.date, JSON.stringify(details), stamp, user.id, entry.id, c.version, entry.created_at, entryRow.date, entryRow.details),
    db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0")
  ]);
}
async function profilePicture(
  env: Env,
  user: Member,
  c: Extract<Command, { op: 'profile_picture' }>,
  uploads: File[]
) {
  if (uploads.length !== (c.action === 'upload' ? 1 : 0))
    error(400, 'Choose exactly one image to upload.');
  const file = uploads[0];
  if (file) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1048576)
      error(400, 'Choose a PNG, JPEG or WebP image up to 1 MiB.');
    await validateFile(file);
  }
  const db = env.DB;
  const previous = await db
    .prepare('SELECT picture FROM users WHERE id=?')
    .bind(user.id)
    .first<{ picture: string | null }>();
  if (!previous) error(409, 'Account unavailable. Reload and retry.');
  const added = file ? [{ id: crypto.randomUUID(), mime: file.type, bytes: file.size }] : [];
  await stage(env, user.id, uploads, added);
  const next = added[0]?.id ?? null;
  const batch: D1PreparedStatement[] = [];
  if (next) {
    batch.push(
      db
        .prepare(
          "UPDATE files SET state='ready' WHERE id=? AND owner=? AND item IS NULL AND state='pending'"
        )
        .bind(next, user.id),
      db.prepare("INSERT INTO write_guard SELECT 'expired' WHERE changes()=0")
    );
  }
  batch.push(
    db
      .prepare('UPDATE users SET picture=? WHERE id=? AND picture IS ?')
      .bind(next, user.id, previous.picture),
    db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0")
  );
  if (previous.picture) {
    batch.push(
      db
        .prepare(
          "UPDATE files SET state='trash' WHERE id=? AND owner=? AND item IS NULL AND state='ready'"
        )
        .bind(previous.picture, user.id),
      db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0")
    );
  }
  try {
    await db.batch(batch);
  } catch (e) {
    if (next) {
      await db
        .prepare("UPDATE files SET state='trash' WHERE id=? AND owner=? AND state='pending'")
        .bind(next, user.id)
        .run();
      await cleanupAfterMutation(env);
    }
    throw e;
  }
  if (previous.picture) await cleanupAfterMutation(env);
  user.picture = added[0] ?? null;
}
/** Every command runs after the Access hook. The account ID is never accepted as an owner. */
export async function mutate(env: Env, user: Member, c: Command, uploads: File[] = []) {
  const db = env.DB;
  try {
    if (uploads.length && c.op !== 'save' && c.op !== 'profile_picture') error(400, 'Unexpected files.');
    switch (c.op) {
      case 'save':
        return await save(env, user, c, uploads);
      case 'card_create':
      case 'card_action':
        return await cardMutation(env, user, c);
      case 'card_repayment_edit':
        return await editCardRepayment(env, user, c);
      case 'task_adjust': {
        const scheduled = JSON.stringify(c.schedule);
        const statements: D1PreparedStatement[] = [
          db.prepare(`INSERT INTO write_guard SELECT 'conflict' WHERE NOT EXISTS (
            SELECT 1 FROM time_sensitive_settings WHERE owner=? AND enabled=1
          )`).bind(user.id),
          db.prepare(`
          INSERT INTO write_guard SELECT 'conflict' WHERE EXISTS (
            SELECT id,updated_at FROM items WHERE owner=? AND kind='todo' AND date IS NULL
              AND json_extract(details,'$.task_slots') IS NOT NULL
            EXCEPT SELECT json_extract(value,'$.id'),json_extract(value,'$.version') FROM json_each(?)
          ) OR EXISTS (
            SELECT json_extract(value,'$.id'),json_extract(value,'$.version') FROM json_each(?)
            EXCEPT SELECT id,updated_at FROM items WHERE owner=? AND kind='todo' AND date IS NULL
              AND json_extract(details,'$.task_slots') IS NOT NULL
          )`).bind(user.id, scheduled, scheduled, user.id)
        ];
        for (const { id, version, item } of c.items) {
          const stamp = new Date(Math.max(Date.now(), (Date.parse(version) || 0) + 1)).toISOString();
          statements.push(
            db.prepare(`UPDATE items SET details=?,completed=?,updated_at=?
              WHERE owner=? AND id=? AND updated_at=? AND kind='todo' AND date IS NULL`)
              .bind(JSON.stringify(item.details), +item.completed, stamp, user.id, id, version),
            db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0")
          );
        }
        await db.batch(statements);
        return;
      }
      case 'profile_picture':
        return await profilePicture(env, user, c, uploads);
      case 'shopping': {
        // Guard and insert the marker and all quantity rows in one atomic D1 batch.
        const items = shoppingItems(c);
        await db.batch([
          db
            .prepare(
              `INSERT INTO write_guard SELECT 'conflict' WHERE EXISTS (
            SELECT 1 FROM items WHERE owner=? AND kind='shopping'
            AND coalesce(nullif(trim(json_extract(details,'$.list')),''),'Shopping list')=?)`
            )
            .bind(user.id, c.list),
          db
            .prepare(
              `INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
            SELECT json_extract(value,'$.id'),?,'shopping',json_extract(value,'$.title'),NULL,'medium','',0,
            json_extract(value,'$.details'),?,? FROM json_each(?)`
            )
            .bind(user.id, items[0].created_at, items[0].updated_at, JSON.stringify(items))
        ]);
        return;
      }
      case 'delete': {
        const target = await db
          .prepare('SELECT kind,details FROM items WHERE owner=? AND id=?')
          .bind(user.id, c.id)
          .first<{ kind: string; details: string }>();
        if (target?.kind === 'budget') {
          const details = JSON.parse(target.details) as Draft['details'];
          if (details.budget_type === 'card_entry') error(400, 'Card ledger entries cannot be deleted.');
          if (details.budget_type === 'card' && cents(details.debt) !== 0)
            error(400, 'Repay the outstanding debt before deleting this card.');
        }
        const statements: D1PreparedStatement[] = [];
        if (c.emptyListId) {
          // A legacy list may consist entirely of groceries without a separate marker.
          const list = "coalesce(nullif(trim(json_extract(details,'$.list')),''),'Shopping list')";
          const now = new Date().toISOString();
          statements.push(
            db
              .prepare(
                `INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
          SELECT ?,owner,'shopping','Shopping list',NULL,'medium','',0,json_object('entity_type','list','list',${list}),?,?
          FROM items i WHERE owner=? AND id=? AND kind='shopping' AND json_extract(details,'$.entity_type') IS NULL
          AND NOT EXISTS(SELECT 1 FROM items WHERE owner=i.owner AND kind='shopping' AND id!=i.id AND ${list}=${list.replace('details', 'i.details')})`
              )
              .bind(c.emptyListId, now, now, user.id, c.id)
          );
        }
        statements.push(
          db
            .prepare(
              `DELETE FROM items WHERE owner=? AND id=? AND (kind!='loan' OR updated_at=?)
              AND (kind!='budget' OR coalesce(json_extract(details,'$.budget_type'),'')!='card_entry')
              AND (kind!='budget' OR coalesce(json_extract(details,'$.budget_type'),'')!='card'
                OR (updated_at=? AND CAST(json_extract(details,'$.debt') AS REAL)=0))`
            )
            .bind(user.id, c.id, c.version ?? '', c.version ?? ''),
          db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0")
        );
        await db.batch(statements);
        await cleanupAfterMutation(env);
        return;
      }
      case 'clear': {
        const r = await db
          .prepare(
            `DELETE FROM items WHERE owner=? AND kind='shopping' AND coalesce(nullif(trim(json_extract(details,'$.list')),''),'Shopping list')=? AND id IN (SELECT value FROM json_each(?))`
          )
          .bind(user.id, c.list, JSON.stringify(c.ids))
          .run();
        return r.meta.changes === c.ids.length
          ? ''
          : 'Some items had already changed. The list has been refreshed.';
      }
      case 'profile':
        await db.prepare('UPDATE users SET name=? WHERE id=?').bind(c.name, user.id).run();
        user.name = c.name;
        return;
      case 'colors':
        await db
          .prepare('UPDATE users SET colors=? WHERE id=?')
          .bind(JSON.stringify(c.colors), user.id)
          .run();
        user.colors = c.colors;
        return;
    }
    if (!user.admin) error(403, 'Administrator access required.');
    let stmt: D1PreparedStatement;
    switch (c.op) {
      case 'allow':
        stmt = db
          .prepare(
            `INSERT INTO users(id,email) VALUES(?,?) ON CONFLICT(email) DO UPDATE SET allowed=1 WHERE admin=0 AND allowed=0`
          )
          .bind(crypto.randomUUID(), c.email);
        break;
      case 'account':
        stmt = db
          .prepare(
            `UPDATE users SET ${c.action === 'remove' ? 'allowed=0' : 'active=?'} WHERE id=? AND admin=0 AND id<>? AND allowed=1`
          )
          .bind(...(c.action === 'remove' ? [] : [+(c.action === 'enable')]), c.id, user.id);
        break;
      case 'registration':
        stmt = db.prepare('UPDATE settings SET registration=? WHERE id=1').bind(+c.open);
        break;
      case 'cap':
        if (
          (c.gb > 10 && c.gb * GB > c.previous && !c.confirmed) ||
          c.rate !== storageRate(env.R2_SUBSCRIBED_BEFORE_2027 === 'true')
        )
          error(400, 'Review current prices and confirm the new storage limit.');
        stmt = db.prepare('UPDATE settings SET cap=? WHERE id=1 AND cap=?').bind(c.gb * GB, c.previous);
        break;
      case 'cleanup':
        return await cleanup(env);
    }
    await db.batch([
      stmt,
      db.prepare("INSERT INTO write_guard SELECT 'conflict' WHERE changes()=0"),
      db.prepare('INSERT INTO changes(actor,action) VALUES(?,?)').bind(user.id, JSON.stringify(c))
    ]);
  } catch (e) {
    if (isHttpError(e)) throw e;
    if (String(e).includes('FOREIGN KEY'))
      error(409, 'Remove linked activities before deleting this profile.');
    if (/invalid parent|immutable relation|stale_write/.test(String(e)))
      error(409, 'Entry unavailable, duplicate or changed. Reload and retry.');
    throw e;
  }
}
