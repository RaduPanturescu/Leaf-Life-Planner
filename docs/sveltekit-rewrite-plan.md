# Leaf rewrite plan

**Historical design.** See the [current setup and implementation](../README.md) for what shipped on this branch. Production uses a D1 email allowlist inside Leaf and Google sign-in through Access. No group-management token is used. The file conversion command targets a fresh database. The live-session, billing and migration rehearsals below are release criteria rather than completed tests.

This is a proposed migration from revision `9974c26`, updated for the UI changes in `173e1fd`. Keep the Rust/PostgreSQL app running as the reference until both people can use the replacement and the data checks pass. The goal is to preserve every planner workflow on desktop and phone. Google and Cloudflare Access will replace local credentials.

## One address, two private planners

Both people bookmark the same address, for example `https://leaf.<account>.workers.dev`. They can even open the same path, such as `/budget`, and see different totals. Each request gets its owner from the signed-in identity. No user-specific subdomains or account IDs in links are needed.

1. **Google** verifies the chosen Google account. Set up one [Google OAuth client for Access](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/). Keep its secret in Cloudflare's identity provider configuration. Personal Gmail accounts work.
2. **Cloudflare Access** offers Google as the sole choice on the [Access login page](https://developers.cloudflare.com/cloudflare-one/reusable-components/custom-pages/access-login-page/). It admits the exact addresses approved in Leaf, initially two. Protect [production and preview URLs](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), including assets and file routes. Disable unused alternate entry points. Access handles sign-in redirects and browser sessions.
3. **Leaf** verifies the Access assertion, checks current allowlist membership, resolves an active local user, and enforces ownership on every read and write. Administrators can see account metadata and usage totals. Their role grants no access to anyone else's files or planner contents.

With [direct Google sign-in](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token), Leaf or its auth library would verify Google credentials, establish a session, enforce admissions and protect the routes. Direct Google works well for public signup or a custom login screen. Access fits this private deployment because the entire site can be gated before the app runs. It adds a Cloudflare dependency and a policy to maintain. Both approaches still require authorization inside Leaf.

### Account behavior to preserve or replace

| Existing behavior | Planned behavior |
| --- | --- |
| Login, registration and registration switch | Google sign-in. Keep the admin registration switch in D1 to control first-time enrollment of Access-approved users. Closing it must leave existing accounts usable. Opening it cannot admit anyone outside the allowlist. |
| Profile and preferences | Keep read-only email, editable display name, avatar initial and account-specific calendar colors. Retain the device theme preference where the origin permits. |
| Admin dashboard and account suspension | Keep the user list, admin-only controls, active status, protection against admin lockout and immediate denial of disabled accounts, even with an existing token. Require Access session revocation before restoring a suspended account. |
| Password changes and session controls | Google manages passwords and recovery. Replace the password form with account security guidance and sign-out. Use [Access logout and revocation](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/). Explain that Access logout can affect other apps in the same organization. Changing a Google password does not promise immediate Access revocation. |
| Bootstrap admin | Seed the existing admin ID and its explicitly approved identity in a controlled migration. For an empty installation, pre-provision the designated admin. Never promote the first visitor. |

These are intentional changes to credential management and public signup. Review them before retiring the old login. Keep the local `?preview=1` demo with temporary sample data, isolated from production bindings. A query parameter must never bypass authentication to real data.

### Admin → Allowed emails

The admin edits one list in Leaf. A returning member with a valid session goes straight to their dashboard. Otherwise they choose **Sign in with Google** on the Access-hosted page and select their account. A rejected visitor can try another account without seeing the allowlist. There is no separate Leaf signup or password screen.

1. Provision the admin in D1 and a dedicated [Access rule group](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/groups/) before enabling the policy. Configure only this group for production admission. Isolate test identities and preview policies. Protect the admin against self-removal and empty-group lockout.
2. On **Add email**, trim and normalize a single exact address. Reject duplicates, domains and wildcards. Save a pending change in D1. A server-only sync process updates the fixed Leaf group using the narrowest available account permission (`Access: Groups Write`). Keep the secret outside the browser. Restrict changes to this group in code and treat this credential as sensitive across the account.
3. Confirm the new group membership before marking the address allowed. Show pending, allowed, suspended and failed states, with retry. Serialize changes, reconcile the latest revision and log who changed what. A failed sync cannot grant access. Check the registration switch on first enrollment. Bind the verified identity once and check it on subsequent requests.
4. On removal or suspension, deny subsequent Leaf requests immediately in D1 even with an existing token. Remove the address from the group and follow the session revocation procedure. Preserve records and ownership. Re-adding an address must never transfer data silently.

## Delivery order

Each phase ends with a working check. Keep one SvelteKit project in `web/` alongside the existing app during migration. The old server remains the only production writer until cutover.

| Phase | Deliverable | Ready when |
| --- | --- | --- |
| 1. Capture the baseline | Turn the [current screens](../public/index.html), [domain rules](../public/domain.js), [server validation](../src/model.rs) and [ownership rules](../src/main.rs) into test fixtures. Inventory existing users, versions of records, attachment sizes and external API consumers, if any. | Two synthetic owners, including an admin, cover every row in the checklist below. Record the current results before changing behavior. |
| 2. Prove the deployment | Scaffold SvelteKit, Svelte 5, strict TypeScript, [Cloudflare adapter](https://svelte.dev/docs/kit/adapter-cloudflare) and Wrangler. Separate local, staging and production resources. Build one protected task flow plus a private image upload and download using disposable staging data. | Both authorized accounts can use the same URL. A third is denied. Neither user can read or mutate the other's task or image. Sign-in, expiry and sign-out work in a browser and an installed app. |
| 3. Build the foundation | Add versioned D1 migrations, typed queries, shared validators, profile, preferences, allowed emails, private attachments, local compression and the storage limit editor. Build responsive navigation, themes, accessible editors, confirmations and feedback. | A clean local database and a repeat import work. Ownership, concurrent edits, policy sync, suspension, quota and upload failure tests pass. |
| 4. Port the planner | Deliver overview, events and tasks first, then shopping, anniversaries and medication. Add vehicle, pet and document profiles with activities and galleries. Finish budget and loans. Each feature includes its calendar integration and tests. | The checklist passes against both implementations with the same fixtures, including older records. |
| 5. Rehearse migration | Run a read-only export and a resumable import into isolated resources. Verify every account, parent link, balance and object. Rehearse restore and compare mobile and desktop behavior. | No unexplained differences, missing files, duplicate imports or unassigned users. Usage fits free allowances with room to grow. |
| 6. Switch over | Follow the cutover procedure below, update runbooks and onboarding, and archive the old deployment only after acceptance. | Both users verify their own data and can save changes. Backups and rollback have been tested. |

## Feature acceptance checklist

- [ ] **Common editors** — create, inspect, edit, complete or reopen where supported, and delete all ten item kinds. Preserve notes, priorities, date validation, category-specific fields, legacy editors, hold-to-delete with keyboard confirmation, error recovery and save feedback.
- [ ] **Overview and events** — Monday-first calendar, adjacent dates, Today and month navigation, daily selection and quick add, time/location, overflow, priority and due-soon indicators. Match distinct monthly item counts, open tasks and today through day seven. Support drag rescheduling and a keyboard/touch alternative. Keep derived reminders fixed.
- [ ] **Tasks** — list names, today, sorted future groups including empty tomorrow where applicable, overdue, undated and completed groups. Complete with one click, celebrate only after success, restore keyboard focus, retry on failure and allow reopening.
- [ ] **Shopping** — named and default lists, quantities, remaining counts, quick add, edit and cross off. Bulk deletion must target only the displayed IDs still in the same owner's list. Report changed or missing items.
- [ ] **Anniversaries** — person, photo or initial, gift ideas and notes. Repeat yearly from the original year. Use February 28 for leap-day anniversaries in ordinary years. Preserve the original year on drag and reject invalid dates.
- [ ] **Vehicles, pets and documents** — keep all [profile fields and activity types](../public/records.js), expandable upcoming and past sections, completion, gallery ordering, document images, expiry and advance reminders. Keep flat records editable and flag missing parents. Block removing or changing the kind or type of a parent with linked activities.
- [ ] **Medication** — dosage, doses per day, dates, priority, notes and completion. Preserve calendar display. The current app does not send notifications.
- [ ] **Budget** — exact euro cents, income, expenses, categories, monthly net, recent entries, six-month chart and breakdown. Preserve legacy amounts and unclassified or undated entries. Keep manual card debt, limits, available credit, swipe, arrows, shuffle and editing. Never collect card credentials.
- [ ] **Loans** — principal, rate, term, zero-interest and fixed-rate calculations, live estimate and existing exclusions.
- [ ] **Shell and accounts** — test all behaviors in the account table, light/dark mode, calendar colors, mobile navigation, manifest and icons, standalone launch, temporary demo, dialog focus, screen-reader feedback and reduced motion. Check narrow phone, tablet and desktop layouts. Preserve navigation and editor transitions without delaying input.
- [ ] **New admin controls** — test first enrollment, failed group updates, revocation during a session, admin lockout prevention, estimated costs, stale prices, two simultaneous uploads competing for the last bytes, partial failures and cap changes. Verify that only admins can raise limits or edit allowed emails.
- [ ] **New file handling** — test small and oversized photos, rotated receipts, scans, searchable PDFs, forms, signed documents and interrupted uploads on a phone. Compare legibility, page count, text and the stored byte size. Existing attachments must survive migration byte for byte.

## Implementation decisions

### Request handling

Use `src/hooks.server.ts` inside the new project to [validate the Access JWT](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) from `Cf-Access-Jwt-Assertion` with a maintained library, trusted signing keys, issuer, environment-specific audience and time checks. Reject missing or invalid assertions and non-user tokens. [Static asset routing can omit ctx.access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/). Never trust a plain client email header.

Resolve the verified issuer and [Access subject](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/) to a stable local UUID in `event.locals`. Require explicit review if a subject changes after removal and re-enrollment. Keep the identity provider details out of the planner code.

Use server loads and form actions for pages, with server routes for binary transfers. Keep database and bucket bindings in server-only modules. Scope every query by owner. Check active status and role server-side, protect mutations against cross-origin requests, keep private responses out of caches, and redact tokens and planner contents from logs. Handle expired sessions without silently replaying saves.

### D1 and R2

| Store | Contents and constraints |
| --- | --- |
| D1 users and settings | Preserve IDs, roles, active flags, profile names, preferences and registration state. Add a unique identity mapping. Exclude password hashes and old session tokens. |
| D1 items | Preserve UUIDs, owner, kind, title, local calendar date, priority, notes, completion and timestamps. Use validated JSON text for variable details, explicit entity and parent columns, and integer cents for money. Index by owner with date, kind and parent. |
| D1 attachments | Store owner, item, role, position, private object key, type, byte count, checksum and lifecycle state. Enforce owner and item together with a composite foreign key. |
| Private R2 bucket | Store the selected file under an opaque key. Preserve original bytes for migrated files. Disable public bucket access. Authorize reads through Leaf and stream files on demand. Keep file bytes out of calendar and list payloads. |

Use Drizzle for typed D1 queries and generate reviewed SQL migrations applied through Wrangler. Replace PostgreSQL row locks and JSONB operations with constrained writes, foreign keys, triggers where necessary and [transactional D1 batches](https://developers.cloudflare.com/d1/worker-api/d1-database/). Enforce same-owner, same-kind record parents even under concurrent edits. Test the existing 10,000-item shopping delete with a bound JSON list and SQLite `json_each` to avoid [D1's 100-parameter limit](https://developers.cloudflare.com/d1/platform/limits/).

### On-device compression and uploads

1. **Prepare on the user's device.** Process one file at a time with memory and pixel limits, progress and cancel. For images, honor orientation, resize oversized photos and [encode a smaller image](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob) when legibility permits. Show a zoomable preview, original size, upload size and savings. Keep the original when smaller. Never send the source to a third-party compressor.
2. **Add PDF support for documents and receipts.** Use a local PDF optimizer in a browser worker. Compress eligible streams and offer image downsampling for scans. Keep searchable text, links and page structure. Skip rewriting [signed PDFs](https://helpx.adobe.com/acrobat/kb/edit-signed-PDF.html), encrypted files, forms and unsupported documents. Offer the unchanged file if permitted, with an explicit size warning if it cannot fit. Never silently flatten, discard pages or overwrite the user's local file.
3. **Validate on the server.** Keep PNG, JPEG and WebP support, the 1 MiB anniversary photo limit and the existing 20-image and 3 MiB encoded receipt rules for compatibility. Start with a proposed 5 MB per PDF. Validate the actual uploaded type, length, permissions and count. Serve PDFs as private downloads with content sniffing disabled. Send only the selected version and count actual stored bytes against capacity.
4. **Reserve before writing.** In one conditional D1 write reserve the full incoming size against the current app cap, accounting for stored and in-flight bytes. Use an idempotency key and enforce the reservation against the received stream. Reject oversized requests before writing to R2. Count pending replacements alongside originals. Publish after verification, settle the reservation once and retain the old object until success.
5. **Recover safely.** Count staged and orphaned objects until confirmed deleted. Reconcile abandoned reservations, object sizes and deletion retries. D1 and R2 cannot commit together. Pause uploads if accounting is unavailable. Apply the same controls to imports, thumbnails and retries.

### Admin → Storage and costs

**Proposed default** — one shared 8 GB upload limit, with warnings at 80% and 95%. Reserve headroom under R2 Standard's account-wide 10 GB-month allowance. Include staging, other buckets and backups in the estimate where measured. Label unknown usage. Protect against consuming the buffer silently. Use decimal GB for billing and exact bytes for admission.

| Situation | What Leaf does |
| --- | --- |
| File would exceed available space | Block before upload. Show how much space is needed. Offer **Free up space** for the owner's own files. Members can ask the admin to increase the limit. Keep the form and allow saving without a new attachment. |
| Admin opens **Change limit** | Show stored and reserved bytes, available space, current cap, proposed cap, monthly cost at current usage and at the proposed maximum, plus the difference. Show the unit price and effective date. |
| New cap permits paid storage | Require a separate acknowledgment of possible Cloudflare charges. Recheck usage, pricing and settings revision on the server before saving. Only the admin can confirm. Record old and new caps, actor, time and rate. Never enable unlimited uploads. |
| Cap lowered below usage | Retain every file. Pause additions until usage falls enough. Allow authorized reads and cleanup. Deleting files frees quota after storage deletion succeeds. It cannot reverse earlier billable peaks. |

Use the [R2 Standard rate card](https://developers.cloudflare.com/r2/pricing/) with versioned effective dates and the account's subscription start date. Display USD before taxes. For a full month at constant usage, estimate storage as `max(0, ceil(account GB) - 10) × rate`. Substitute the proposed cap for Leaf's current stored bytes in the second estimate, keeping other account usage unchanged. Raising a cap alone incurs no charge. When current usage exceeds a lowered cap, label the second estimate as achievable only after cleanup.

For the current billing period, distinguish the estimated bill from these two scenarios. Cloudflare averages daily storage peaks over the billing period. Use actual aggregate usage when available. Show storage separately from Class A and B operations, each rounded up to billing units after free allowances. Flag stale or missing pricing before allowing an increase into paid usage. Avoid promising a maximum invoice.

Track operation counts independently, including reconciliation, reads, retries and writes. Reserve headroom for cleanup. Apply operation budgets, rate limiting and [billing alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/). The [Workers spending limit](https://developers.cloudflare.com/billing/manage/spend-management/) excludes R2. No Leaf setting caps spend by other Cloudflare clients.

## Data migration and release

1. **Inventory and back up.** If the installation is empty, test with fixtures and skip the live import. Otherwise take an encrypted PostgreSQL snapshot and verify restoration. Review the mapping of every old UUID to its intended Google identity. Preserve disabled and unmapped accounts without granting access. Never automatically merge accounts by matching email alone.
2. **Transform offline.** Use a local migration command outside the Worker. Import users, preferences, settings and parents before children. Preserve date-only values without UTC shifts. Decode `details.receipts[]` and `details.photo` into private R2 objects before inserting rows. Some original payloads exceed D1's 2 MB row limit. Record a resumable manifest keyed by owner, source item, role, position and checksum.
3. **Reconcile.** Compare per-owner counts by kind and completion, names, flags, colors, dates, notes, monthly totals in cents, parent links and ordered image checksums. Compare normalized records field by field. Report malformed data privately and resolve it before switching. Run the import twice and verify stable counts.
4. **Freeze and switch.** Pause legacy writes, take a final snapshot and repeat the verified import into clean production resources. Check read-only data with both users before enabling writes. Retire alternate legacy entry points. A changed origin may require reinstalling a home-screen shortcut and reselecting a device theme.
5. **Roll back safely.** Before new writes, revert to the frozen legacy app if checks fail. After new writes, freeze Leaf, preserve D1 and R2, then reconcile changes including deletions and attachment replacements back into PostgreSQL before reopening it. Rehearse this with fixtures and keep only one writable system at a time.

### Release checks and cost controls

- Start with `node --test tests/domain.test.js tests/budget.test.js tests/todos.test.js` and `cargo test` with a dedicated disposable `TEST_DATABASE_URL` for the database-backed tests. Port the cases to TypeScript. Add browser tests, local D1/R2 integration tests and a protected staging smoke test.
- Exercise missing, expired and wrong-audience tokens, disabled accounts, non-admin requests, mixed-owner bulk edits, guessed file IDs, failed uploads and stale tabs after logout. Check cross-device consistency and account switching.
- Measure [Worker CPU and requests](https://developers.cloudflare.com/workers/platform/limits/) with realistic histories. Track [D1 usage](https://developers.cloudflare.com/d1/platform/pricing/) against 500 MB per free database, 5 million rows read and 100,000 rows written daily. Test export and restore of both D1 and the corresponding R2 objects. D1's seven-day recovery window cannot restore deleted files.
- Use [R2 Standard](https://developers.cloudflare.com/r2/pricing/), upload quotas, usage alerts and operation monitoring. The 10 GB-month free allowance and included operations can be exceeded. Budget for backups and staging in the same account. R2 overages can generate charges even if the Worker and D1 remain free.
