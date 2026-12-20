# Moving a planner from PostgreSQL

Use this only for an existing installation. Start with a snapshot, freeze legacy writes for the final export and keep the original service available for rollback. Use a new D1 database and an empty private R2 bucket. Keep the Worker closed until you have verified the imported accounts.

The converter reads UTF-8 JSON lines, preserves local IDs, roles, active status, settings, colors, dates and links, and extracts receipt and anniversary images into individual files. It excludes passwords and sessions. It creates a new import directory and intentionally refuses to overwrite an existing one. It never contacts Cloudflare.

## Rehearse offline

Run from `web/` with dependencies installed. Store the working copy on encrypted storage. The files under `private/` contain real personal data. They are ignored by Git. Never place them in `static/`, CI output, a shared drive or a support request.

1. Take a separate encrypted database backup and verify that it restores. Configure a read-only PostgreSQL connection using a local service file and password manager or a protected password file. Set the normal PostgreSQL environment options, including certificate verification. Keep connection secrets off the command line.
2. Run the exporter against the old database. The example uses a previously configured PostgreSQL service called `leaf_readonly`.

```powershell
New-Item -ItemType Directory -Force private
$env:PGCLIENTENCODING = "UTF8"
psql "service=leaf_readonly" -XAtq -v ON_ERROR_STOP=1 -f scripts/export.sql -o private/planner.jsonl
npx tsx scripts/convert.ts private/planner.jsonl
```

3. Compare output counts and `private/import/manifest.json` with the source. The manifest maps each object ID to an item, owner, position, size and SHA-256 checksum. The tool stops on unsupported rows, invalid data, missing parents, oversized SQL or more than 8 GB of files. Resolve rejected rows explicitly. Archive a partial directory securely before retrying.
4. Review the identity mapping in `private/import/leaf.sql` before exposing the app. Legacy signups did not verify email addresses. Confirm ownership independently. Only the imported administrator is allowed initially. If no admin existed, provision one using the README with a new verified email. If an imported address is wrong, correct it by the approved user UUID before first sign-in.
5. For a rehearsal use an empty local D1/R2 state in a separate checkout with no demo seed. Run `npm run db:local`, then the following commands. Use the bucket name in your local Wrangler file.

```powershell
node scripts/objects.mjs --local leaf-private
npx wrangler d1 execute DB --local --file=private/import/leaf.sql
```

The object tool uploads via Wrangler and reads back each object to check the checksum. Rerunning against the same manifest overwrites the same keys. SQL inserts are for a fresh target and intentionally stop on duplicates. Do not mix local identities or the demo seed into a production import.

## Cut over

After a successful rehearsal, freeze the old service, make a final snapshot and repeat conversion in a clean working directory. Apply D1 migrations as in the README. Check the Cloudflare account with `npx wrangler whoami`. Replace the bucket placeholder with the matching private bucket from `wrangler.deploy.jsonc`.

```powershell
node scripts/objects.mjs --remote YOUR-PRIVATE-BUCKET
npx wrangler d1 execute DB --remote --config wrangler.deploy.jsonc --file=private/import/leaf.sql
```

These commands write to Cloudflare and consume operations. If an import is interrupted, keep the target closed. Check for uploaded objects before trying again. Never delete or overwrite another installation to retry.

Compare counts in both databases. In D1 use the following queries.

```sql
SELECT owner, kind, completed, count(*) FROM items GROUP BY owner, kind, completed;
SELECT owner, count(*), sum(bytes) FROM files GROUP BY owner;
SELECT count(*) FROM items AS child LEFT JOIN items AS parent
  ON child.parent=parent.id AND parent.owner=child.owner
  WHERE child.parent IS NOT NULL AND parent.id IS NULL;
PRAGMA foreign_key_check;
```

The orphan count must be zero and the foreign key check should return no rows. Compare monthly totals, calendar dates, activity history, attachment order and colors. Use Administration to allow the verified members, then have both accounts review their data. If enrollment was paused, open it only for the initial links and pause again afterward.

Before new writes you can roll back by disabling the Worker and reopening the frozen legacy app. After new writes, suspend access, preserve D1 and R2 together and reconcile any changes first. There is no automated reverse importer. Securely archive or dispose of the local export after validation.
