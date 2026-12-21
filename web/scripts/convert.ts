/** Offline conversion only. No Cloudflare credentials or database connections are used. */
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { draft, colors } from '../src/lib/server/validation';
import { address } from '../src/lib/server/auth';
import { validateFile, checkAttachments } from '../src/lib/server/storage';
import type { Attachment } from '../src/lib/model';
const input = process.argv[2];
if (!input) throw new Error('Provide the JSON lines export path.');
const output = 'private/import';
mkdirSync('private', { recursive: true });
mkdirSync(output);
const sql: string[] = [];
const owners = new Set<string>(),
  ids = new Set<string>();
const manifests: {
  id: string;
  sha256: string;
  item: string;
  bytes: number;
  owner: string;
  position: number;
}[] = [];
let total = 0,
  line = 0,
  settings = false,
  admin = false;
function quote(v: string) {
  return "'" + v.replaceAll("'", "''") + "'";
}
function insert(table: string, values: Record<string, string | number | null>) {
  const statement = `INSERT INTO ${table}(${Object.keys(values).join(',')}) VALUES(${Object.values(
    values
  )
    .map((v) => (v === null ? 'NULL' : typeof v === 'string' ? quote(v) : v))
    .join(',')});`;
  if (Buffer.byteLength(statement) > 99000) throw new Error('Statement too long');
  sql.push(statement);
}
try {
  for await (const raw of createInterface({ input: createReadStream(input), crlfDelay: Infinity })) {
    line++;
    if (!raw.startsWith('{') && ['', 'BEGIN', 'COMMIT'].includes(raw.trim())) continue;
    const r = JSON.parse(raw);
    if (r.type === 'settings') {
      settings = true;
      sql.push(
        'UPDATE settings SET registration=' + Number(z.boolean().parse(r.registration)) + ' WHERE id=1;'
      );
      continue;
    }
    const id = z.uuid().parse(r.id);
    if (r.type === 'account') {
      if (owners.has(id) || (r.admin && admin)) throw new Error();
      const role = z.boolean().parse(r.admin);
      if (role) admin = true;
      owners.add(id);
      insert('users', {
        id,
        email: address.parse(r.email),
        name: z.string().parse(r.name),
        admin: +role,
        active: +z.boolean().parse(r.active),
        allowed: +role,
        colors: r.colors ? JSON.stringify(colors.parse(r.colors)) : null
      });
      continue;
    }
    if (r.type !== 'item' || !owners.has(r.owner) || ids.has(id)) throw new Error();
    ids.add(id);
    const { photo, receipts, ...details } = r.draft.details;
    // The Rust exporter used JSON booleans. Leaf stores detail values as strings.
    if (r.draft.kind === 'pet')
      for (const key of ['neutered', 'chipped'])
        if (typeof details[key] === 'boolean') details[key] = String(details[key]);
    const i = draft.parse({ ...r.draft, details });
    if (details.parent_id && !ids.has(details.parent_id)) throw new Error();
    insert('items', {
      id,
      owner: r.owner,
      ...i,
      details: JSON.stringify(i.details),
      completed: +i.completed,
      created_at: z.string().parse(r.created),
      updated_at: z.string().parse(r.updated)
    });
    const attachments: Attachment[] = [];
    for (const [position, data] of [...(photo ? [photo] : []), ...(receipts ?? [])].entries()) {
      const match = /^data:(image\/(?:png|webp|jpeg));base64,([A-Za-z0-9+/]+=*)$/.exec(data);
      if (!match) throw new Error();
      const mime = match[1],
        buffer = Buffer.from(match[2], 'base64');
      if (buffer.toString('base64') !== match[2]) throw new Error();
      await validateFile(new File([new Uint8Array(buffer)], 'import', { type: mime }));
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      const key = crypto.randomUUID();
      const bytes = buffer.length;
      total += bytes;
      attachments.push({ id: key, mime, bytes });
      writeFileSync(output + '/' + key, buffer, { flag: 'wx' });
      manifests.push({ id: key, sha256, bytes, item: id, owner: r.owner, position });
      insert('files', {
        id: key,
        owner: r.owner,
        item: id,
        mime,
        bytes,
        created: Math.floor(Date.now() / 1000),
        position,
        state: 'ready'
      });
    }
    checkAttachments(i, attachments);
  }
  if (!settings || total > 8e9) throw new Error();
} catch {
  throw new Error(
    `Export failed validation at line ${line}. Check schema, IDs, file limits, account data and 8 GB quota. No cloud writes performed.`
  );
}
writeFileSync(output + '/manifest.json', JSON.stringify(manifests, null, 2));
writeFileSync(output + '/leaf.sql', sql.join('\n') + '\n');
console.log({ accounts: owners.size, admin, items: ids.size, files: manifests.length, bytes: total });
