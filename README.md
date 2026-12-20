# Leaf · personal life planner

Leaf brings your calendar, tasks, shopping lists, birthdays, documents, vehicles, pets, medication and finances into one private planner. Everyone opens the same URL. Each account owns its entries and files. Administrators manage admission and storage without browsing another person's planner.

**Use [web/](web/) for the SvelteKit application.** It runs on Cloudflare Workers with D1, private R2 Standard storage and Cloudflare Access using Google. Node.js is needed for development and deployment. The Rust server, PostgreSQL, Dockerfile and plain JavaScript client at the repository root remain available for [legacy installations](docs/legacy-rust.md). The optional legacy Neon MCP configuration is unnecessary for Leaf. Leave it disconnected.

- [Local setup](#run-locally)
- [Deploy on Cloudflare](#deploy-on-cloudflare)
- [Automatic production deployments](#automatic-production-deployments)
- [Administration and billing](#administration-and-billing)
- [Move an existing PostgreSQL planner](docs/import-postgres.md)
- [Tests and editor setup](#tests-and-editor-setup)
- [Troubleshooting](#troubleshooting)

## What is included

| Area | Workflows |
| --- | --- |
| Overview | Month grid, selected day with tasks and events, counts, priority highlights, calendar colors, drag to reschedule and date editing |
| Daily planning | Events with time and location, grouped to-dos, completion and reopening, named shopping lists with quantity and bulk deletion, yearly birthdays with photos and gift ideas |
| Life admin | Document expiry and advance reminders, vehicle and pet profiles, upcoming and past activities, galleries, medication dosage and start dates |
| Finances | Manual euro transactions, categories, monthly totals, income and spending bars with a net line over 3, 6 or 12 months, manual credit card debt |
| Loans & mortgage | Mortgage, auto and personal loans, down payment, extra principal, monthly cost breakdown, payment schedule, progress and optional rental analysis |
| Account | Display name, Google sign-in through Access, sign-out, device theme, attachment management, mobile navigation and installable manifest |
| Administration | Exact email allowlist, enrollment switch, account suspension, shared upload cap, per-user storage totals, cost preview and file cleanup |

Dated activities appear in the calendar. A February 29 anniversary appears on February 28 in ordinary years. Reminders are calendar entries only. There are no scheduled notifications, offline synchronization, shared household data, bank connections or automatic medication schedules. Never enter payment credentials.

Use the palette button in **Overview** to preview calendar colours, enter hex values or restore defaults. Save to apply them to your account. Tasks and shopping share a colour.

Drag a calendar entry with a mouse or finger and release it over the highlighted date. Press Escape to cancel, or open the entry and edit its date directly. Rolling counters respect the device's reduced motion setting.

Personal edits appear immediately. Leaf sends them in order and shows **Saving changes…** during longer saves. Keep the tab open until saving finishes. Pending changes and file previews live in that tab only. If a save fails, Leaf rolls back that change and dependent edits. Use **Review edit** when offered to recover the draft and files. If the connection dropped, check whether the item was saved before submitting it again. Administrative controls wait for server confirmation.

**Loans & mortgage** uses a fixed rate and the costs you supply. Leave payments made empty to estimate progress from due dates, or enter a count including zero. The first date is used as entered. Subsequent payments use the selected day or the last day of a shorter month. The final payment includes any rounding remainder. Older loans without a date use the first of next month until you save a date. Rental indicators are estimates based on the entered rent and costs. Loan schedules do not post transactions automatically.

## Run locally

Use Node.js 24 LTS and npm. Commands below use PowerShell and start at the repository root. Wrangler is installed by the lockfile. Local D1 and R2 run through Cloudflare's development runtime. No Cloudflare login or API key is required for local testing.

```powershell
Set-Location web
npm ci
npm run db:local
npm run db:seed
$env:LEAF_DEV_EMAIL = "admin@example.test"
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). To try a normal user, stop Vite, change the email to `member@example.test` and restart it. For a temporary demo use [the preview route](http://127.0.0.1:5173/?preview=1). Refreshing discards demo changes. Use synthetic data.

Local login needs both SvelteKit development mode and a loopback host. Do not expose the dev server through a tunnel, shared proxy or public network. Keep the local binding configuration separate from production. The production build ignores `LEAF_DEV_EMAIL` and the demo switch. Without valid Access configuration it denies requests. After local use, run `Remove-Item Env:LEAF_DEV_EMAIL -ErrorAction SilentlyContinue` to clear the shell setting.

## Deploy on Cloudflare

Run all commands in **web/**. Complete the steps separately for test and production environments, with distinct names, D1 IDs, private buckets, Access policies and audiences. Do not point a preview deployment at live data.

### 1. Prepare the account and CLI

1. Create a Cloudflare account with multifactor authentication, enable Workers Free and select your free `workers.dev` subdomain. A paid domain is optional.
2. Open Cloudflare Zero Trust and create a Free organization. Record the team slug from **Zero Trust → Settings → Team name and domain**. For `family.cloudflareaccess.com` the slug is `family`.
3. Enable [R2](https://developers.cloudflare.com/r2/get-started/) and review the subscription and overage terms. R2 can incur charges. Set [billing alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/) before storing real data.
4. Sign in with the local Wrangler CLI. Check the displayed account before any remote command. If you have several accounts, set `CLOUDFLARE_ACCOUNT_ID` locally to the intended account ID.

```powershell
npm ci
npx wrangler login
npx wrangler whoami
npm run check
npm test
npm run build
```

Wrangler authenticates through a browser. Keep its credentials on the deployment machine. Leaf does not need a Cloudflare API token, a Google client secret, an R2 S3 access key, a signing private key or a PostgreSQL connection string at runtime.

### 2. Create and bind the database and bucket

For a fresh deployment run these commands once. Adjust the resource names if needed. If Wrangler offers to edit the tracked configuration, decline and edit the ignored deployment copy instead.

```powershell
Copy-Item wrangler.jsonc wrangler.deploy.jsonc
npx wrangler d1 create leaf-db
npx wrangler r2 bucket create leaf-private
```

Edit `web/wrangler.deploy.jsonc`. Keep `web/wrangler.jsonc` as the local template. Do not put credentials in either file.

| Setting | Value |
| --- | --- |
| `name` | Worker name, for example `leaf` |
| `d1_databases[0].binding` | `DB` |
| `d1_databases[0].database_name` and `database_id` | Name and UUID returned by D1. Replace the all-zero ID. |
| `r2_buckets[0].binding` and `bucket_name` | `FILES` and the private bucket's exact name |
| `vars.ACCESS_TEAM` | Team slug only, without protocol or suffix |
| `vars.ACCESS_AUD` | Leave empty for the first locked deployment. Fill in the Access application audience in step 5. |
| `vars.R2_SUBSCRIBED_BEFORE_2027` | String `"true"` only if this R2 subscription started before January 1, 2027. Used for cost estimates. |
| `preview_urls` | Keep `false`. Preserve the adapter-generated output paths and compatibility flags. |

In **R2 → leaf-private → Settings**, keep the public development URL disabled, add no custom domains and grant no public CORS access. Use a dedicated bucket. Only the Worker reads or writes files using its [R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/).

```powershell
npx wrangler d1 migrations apply DB --remote --config wrangler.deploy.jsonc
npx wrangler deploy --dry-run --config wrangler.deploy.jsonc
npx wrangler deploy --config wrangler.deploy.jsonc
```

Check the dry run for `DB`, `FILES` and the intended Worker name before deploying. Record the resulting `https://leaf.<account-subdomain>.workers.dev` URL. At this stage the app rejects data requests because the audience is empty. Do not enter real planner data yet.

### 3. Connect personal Google accounts to Access

Follow [Cloudflare's Google identity provider guide](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/). A Google Workspace subscription is unnecessary.

1. In Google Cloud Console create a project. Open **Google Auth Platform** and configure Branding, support contact and an **External** audience. If the project is in Testing, add the two Google accounts as test users.
2. Create an OAuth client of type **Web application**. Replace `TEAM` with the slug from step 1. The origin and callback belong to Cloudflare Access.

```text
Authorized JavaScript origin
https://TEAM.cloudflareaccess.com

Authorized redirect URI
https://TEAM.cloudflareaccess.com/cdn-cgi/access/callback
```

3. In **Cloudflare Zero Trust → Integrations → Identity providers**, add **Google**. Enter the OAuth client ID and secret directly in Cloudflare's secure configuration screen. Test the integration and save. Keep the secret out of this project, chat, source control, frontend environment variables and deployment logs.
4. The provider setup and OAuth exchanges use HTTPS. The browser will see ordinary authentication redirects, a public client identifier and session cookies. The Google client secret remains with the identity provider configuration. Use the same team slug for the app's issuer check.

### 4. Protect the entire Worker

1. In **Workers & Pages → Leaf → Access**, select **Protect this Worker behind Access**. Cover production and any preview routes. If the dashboard uses the hostname workflow instead, protect the entire `workers.dev` hostname with no path restriction. Check for additional domains and remove any bypass. See [Workers Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).
2. Open that application in **Zero Trust → Access controls → Applications**. Select Google as the sole login method. Disable other login providers for this application, including one-time PIN. Verify the login page displays Google. Choose a session duration, for example 24 hours.
3. Create a single **Allow** policy. For a private two-person deployment, choose **Include → Emails** and enter the exact two addresses. Remove automatically created broad policies. Do not use Bypass or a wildcard email domain. Review [policy evaluation](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/).
4. Leaf also checks the administrator's D1 list on every request. With the two-address policy, adding a third person requires updating both lists. For a single list managed exclusively inside Leaf, an alternative is an Access policy permitting authenticated users of the configured Google login method. In that mode other Google users can pass the outer sign-in gate and potentially consume Access seats. Leaf still denies them all planner data until approved. Keep registration closed during setup.

**Why two controls?** Access authenticates the visitor. Leaf owns admission, account suspension, data ownership and admin rights. Leaf never calls Cloudflare's management API to rewrite a policy. This keeps management credentials out of the Worker.

### 5. Configure the audience and first administrator

Copy the **Application Audience (AUD) Tag** from this Access application. Paste the exact tag into `vars.ACCESS_AUD` in `wrangler.deploy.jsonc`. Use the application audience, not the Google client ID or Cloudflare account ID.

For a migration, follow [the import guide](docs/import-postgres.md) now instead of seeding an account. For an empty installation open **Storage & databases → D1 → leaf-db → Console**. Replace the example email with your actual verified Google address and replace the example ID with a fresh UUID generated using `node -p "crypto.randomUUID()"`. Run once.

```sql
INSERT INTO users (id,email,name,admin)
VALUES ('00000000-0000-4000-8000-000000000003','owner@example.com','Owner',1);
```

The database allows one administrator. Signing in first cannot grant that role. Never run `scripts/dev.sql` remotely. Finish deployment with the same config used to provision the resources.

```powershell
npm run build
npx wrangler deploy --config wrangler.deploy.jsonc
```

The [server hook](web/src/hooks.server.ts) checks the Access assertion with [Cloudflare's public signing keys](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), issuer, audience, type and timestamp checks. It binds the verified subject to the pre-approved account at first enrollment. A later subject change requires manual recovery. No provider token is returned in page data. Mutations check the origin and reject stale tabs signed in as another account.

### 6. Verify before real use

- In a private browser, open the common Worker URL. Expect Access first. Sign in with the designated administrator. Confirm **Administration** is visible.
- In **Administration → Allowed emails**, add the second exact email and allow enrollment. Sign in as that person in another browser profile. Pause registration after setup if desired. Existing enrolled users still work.
- Create different sample tasks for each person. Try the other person's attachment URL. Expect a denial or 404. Confirm a third account cannot access Leaf and a member cannot access admin controls.
- Disable the test member. Their next request should be denied. Re-enable, sign out of Access and authenticate again. Confirm the original data remains.
- Test PDF download, phone navigation, calendar dates, a failed upload and a second sign-in after session expiry. Check the network inspector locally for same-origin Leaf calls. Never share raw HAR files, session cookies or JWTs.
- Inspect Worker metrics, usage and errors with realistic data. Use the browser's install or add-to-home-screen command on supported devices. Test Access login in standalone mode separately.

## Automatic production deployments

The [GitHub Actions workflow](.github/workflows/production.yml) runs only on pushes to `production`, including merged pull requests. Finish the manual Cloudflare setup and verification above first. Use the same Worker name to keep the existing URL and Access application. Avoid a second build trigger in Cloudflare for the same Worker.

1. In Cloudflare, follow the [Workers GitHub Actions guide](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) to create a dedicated **Edit Cloudflare Workers** token. Restrict its resources to the intended account. Keep the token out of source, Wrangler files, frontend variables, and logs.
2. On GitHub, open **Settings → Secrets and variables → Actions**. In **Secrets**, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as [repository secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets). Only the final Wrangler step in this workflow receives them. No Google secret, global API key or R2 access key is needed.
3. In **Variables**, add the following repository variables using the working values from your local `web/wrangler.deploy.jsonc`. Paste each value without quotation marks. These resource identifiers can appear in the Actions log.

| GitHub variable | Config field |
| --- | --- |
| `LEAF_WORKER_NAME` | `name` |
| `LEAF_D1_NAME` | `d1_databases[0].database_name` |
| `LEAF_D1_ID` | `d1_databases[0].database_id` |
| `LEAF_R2_BUCKET` | `r2_buckets[0].bucket_name` |
| `LEAF_ACCESS_TEAM` | `vars.ACCESS_TEAM` |
| `LEAF_ACCESS_AUD` | `vars.ACCESS_AUD` |
| `LEAF_R2_SUBSCRIBED_BEFORE_2027` | `vars.R2_SUBSCRIBED_BEFORE_2027`, defaults to `false` |

4. Limit repository write access to trusted maintainers. Someone who can change workflows can also access repository secrets. Protect `production` and review workflow and dependency changes. Where supported, you can further restrict deployment by [creating a GitHub environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) limited to the `production` branch, adding `environment: production` under `jobs.deploy`, and moving both secrets to that environment.
5. To release for the first time, create the `production` branch on GitHub from the **reviewed commit containing the SvelteKit app and workflow**. This branch creation triggers a deployment. For subsequent releases merge reviewed changes into `production`. Work on `main` and `refactor/svelte-revamp` can continue independently.
6. Watch **Actions → Deploy Leaf to Cloudflare**. The job installs locked dependencies, runs type, binding and Chromium tests, builds and audits the client, generates a temporary Wrangler config and performs a dry run before deployment. Verify the app through Access after the run. To roll back application code, revert the release on `production` and check schema compatibility.

The workflow never applies remote migrations or seeds a live database. For releases that require schema changes, back up D1 and R2, review the migration and apply compatible migrations manually using the [step 2 migration command](#2-create-and-bind-the-database-and-bucket) before merging. Changes to custom domains, bindings, or compatibility settings outside the table must also be reflected in the tracked template or [config generator](web/scripts/production-config.mjs).

## Administration and billing

**Allow email** adds an exact address to D1. **Pause registration** blocks first-time enrollment. **Disable** suspends an account and **Remove** takes it off the in-app allowlist. Both retain data, and older Access assertions stay revoked after restoration. Re-allowing a disabled account also requires enabling it. For permanent removal, remove any outer policy allowance and [revoke Access sessions](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/). Access logout can affect other apps in the same organization.

**Storage and costs** starts at 8 decimal GB shared across both accounts. Administrators get an 80% warning and everyone sees a warning from 95%. A D1 reservation checks each incoming attachment before writing to R2. Concurrent uploads, replacements and pending deletions count against space. Under **My account → My attachments**, open the largest entries and remove unwanted files. Admins can retry cleanup. Interrupted reservations become eligible after 24 hours.

The administrator can set 1–1,000 GB. Increasing into paid storage requires acknowledgment. The estimate compares today's volume with the proposed maximum for a full month. Lowering a cap preserves files. Leaf limits its own uploads and downloads to 100,000 writes and 1 million reads per UTC calendar month.

**This is not a guaranteed billing cap.** [R2 Standard pricing](https://developers.cloudflare.com/r2/pricing/) includes 10 GB-month, 1 million Class A and 10 million Class B operations per month. Billing averages daily storage peaks and rounds to billing units. The estimator uses $0.015 per additional GB-month until the subscription's announced transition to $0.0185 on January 1 or March 15, 2027. It excludes operations, taxes, backups and other buckets. Check the rate in [domain.ts](web/src/lib/domain.ts) when pricing changes. [Workers spending limits](https://developers.cloudflare.com/billing/manage/spend-management/) exclude R2. Budget alerts send email and do not stop usage.

The browser optimizes images and eligible PDFs locally. Review legibility before saving or select the original. Signed, encrypted and form PDFs detected by the optimizer are preserved. Keep independent originals for important records. Limits include 1 MiB per anniversary image, up to 20 files per entry, 3 MiB of encoded receipt images, 5 MB per PDF and 12 MB per save including form overhead. The server validates file headers and sizes. It does not scan for malware.

## Tests and editor setup

```powershell
npm run check
npm test
npx playwright install chromium
npm run test:e2e
npm run build
npx wrangler deploy --dry-run
```

The integration tests exercise disposable bindings. Browser tests use separate local storage in `.wrangler/browser-db`. To use an existing Edge or Chromium installation, set `LEAF_BROWSER` to its executable path instead of downloading Chromium. Build checks scan for known sensitive markers in client assets. Review any new server-to-client return values as part of code review.

Open this repository in VS Code, install the suggested Svelte extension and select the workspace TypeScript version. For a quick symbol index use `npm run --silent context -- authenticate` or `npm run --silent context -- storage`. See [AGENTS.md](AGENTS.md) and the [Copilot skill](.github/skills/leaf-navigation/SKILL.md) for language servers and feature-specific entry points.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| 403 before Leaf opens | Check the correct Access application, production hostname, Google test audience and exact policy emails. |
| 403 from Leaf | Verify the team slug, AUD tag, enrollment switch, D1 address, active flag and whether Access needs a fresh session. Inspect identity metadata privately. Never paste an assertion into an online debugger. |
| Google redirect mismatch | Match the configured team URL and callback path exactly. |
| Local sign-in fails | Run local migrations and seed, set the dev email before starting Vite and use the loopback address. |
| Database unavailable | Check that the selected deployment config binds the migrated D1 database as `DB`. |
| Attachment upload fails | Check the private `FILES` binding, file and operation limits, remaining capacity and pending cleanup. |
| Costs look different | Compare account-wide usage and billing dates to Leaf's storage-only estimates. Check all projects and backups. |

For updates run tests and build, back up D1 and the matching R2 objects, review new migrations, then apply them and redeploy with the same ignored config. Practice restoring both stores. [D1 Time Travel](https://developers.cloudflare.com/d1/platform/limits/) alone cannot restore deleted R2 objects. Avoid live credentials and user data in staging, telemetry, screenshots or bug reports.
