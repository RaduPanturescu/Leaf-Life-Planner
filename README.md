# Leaf · personal life planner

Leaf brings your calendar, tasks, shopping lists, birthdays, documents, vehicles, pets, medication and finances into one private planner. Everyone opens the same URL. Each account owns its entries and files. Administrators manage admission and storage without browsing another person's planner.

**Use [web/](web/) for the SvelteKit application.** It runs on Cloudflare Workers with D1, private R2 Standard storage and Cloudflare Access using Google. Node.js is needed for development and deployment. The Rust server, PostgreSQL, Dockerfile and plain JavaScript client at the repository root remain available for [legacy installations](docs/legacy-rust.md). The optional legacy Neon MCP configuration is unnecessary for Leaf. Leave it disconnected.

- [Local setup](#run-locally)
- [Deploy on Cloudflare](#deploy-on-cloudflare)
- [Working on dev](#working-on-dev)
- [Administration and billing](#administration-and-billing)
- [Move an existing PostgreSQL planner](docs/import-postgres.md)
- [Tests and editor setup](#tests-and-editor-setup)
- [Troubleshooting](#troubleshooting)

## What is included

| Area | Workflows |
| --- | --- |
| Overview | Month grid, selected-day summary and hourly day panel, today ticker, category filters, task priority indicators (events have no visible priority), drag to reschedule and hold to complete a day or month |
| Daily planning | Events with time and location, grouped to-dos, completion and reopening, named shopping lists with empty lists, multiple quantity rows and bulk deletion, yearly birthdays with photos and gift ideas |
| Life admin | Document expiry and advance reminders, vehicle brands, pet colours and health status, upcoming and past activities, galleries and daily medication reminders with an optional end date |
| Flight Tracker | Optional private flight journal, airline shares, yearly counts and frequent routes |
| Finances | Manual euro transactions, expandable spending categories, interactive monthly cash flow, net worth history with a starting balance and credit cards with balances, limits and expiry reminders |
| Loans & mortgage | Guided setup, monthly costs, amortization, rental estimates, interactive principal and interest charts, calendar installments and payment tracking |
| Investments | Manually maintained holdings, recent stock-price charts and estimated unrealised gains or losses |
| Account | Display name and profile picture, Google sign-in through Access, sign-out, device theme, attachment management, mobile navigation and installable manifest |
| Administration | Exact email allowlist, enrollment switch, account suspension, shared upload cap, per-user storage totals, cost preview and file cleanup |

Dated activities and pet birthdays appear in the calendar. Pet birthdays repeat annually under the Anniversaries filter but do not appear on the Anniversaries page. A February 29 birthday appears on February 28 in ordinary years. Optional browser push reminders cover events, scheduled tasks, and upcoming birthdays; other reminders are calendar entries only. There is no offline synchronization, shared household data, or bank connection. Never enter payment credentials.

Use the palette button in **Overview** to preview calendar colours, enter hex values or restore defaults. Save to apply them to your account. Tasks and shopping share a colour. Anniversaries have a separate colour. Grid filters leave the selected day’s details visible. Clearing completes eligible dated items and scheduled task occurrences for the chosen day or month, leaving events, payments, recurring reminders, profiles and budget entries alone. Events have no completion or priority controls; existing stored values are retained.

On mobile, swipe the calendar grid to change months. Swipe inward from the left screen edge to open the menu, or from the right edge on the calendar to open the day panel. Swipe the panel back toward its edge to close it. Search fields filter tasks, birthdays, shopping lists and life-admin records as you type without changing saved data. Shopping lists have inline item and category controls; hold the bottom delete control to remove the list and its items.

Open a day to drag an event or task by its handle onto the hourly schedule. Dragged start times snap to 15-minute intervals; the arrow keys move a focused handle by 15 minutes (hold Shift for an hour). Drag a timed task's bottom edge to change its duration, or use the arrow keys on its resize handle; hold at the bottom of the panel to extend past midnight. Tasks can have an optional start time and an HH:MM duration from 15 minutes to 24 hours, in one-minute increments; individual ongoing-task occurrences can be edited down to one minute. An untimed task first placed on the schedule defaults to one hour. A task that crosses midnight appears on both days. Today's schedule shows a blue live current-time indicator. The **Any time** section appears only when there are untimed items.

Tasks without a due date are **ongoing tasks**. They appear in the overview and every day panel until completed. Drag the ongoing task's handle to schedule one-hour occurrences on any day. When there is more than one, occurrences are numbered across all days in chronological order. Open an occurrence to change its date, time or duration, or remove that occurrence without deleting the task. Complete each occurrence separately: the task is finalized only when all scheduled occurrences are complete. An ongoing task with no occurrences can be completed directly. Its general checkbox is disabled when the selected day has no occurrence or several; use the numbered occurrences instead. Completion retains past occurrences and removes future ones. Reopening a completed task reopens its last completed occurrence. A task's occurrence history is limited to 10,000 occurrences and 1 MB, whichever is reached first; the app reports when the limit is reached.

Enable **Time-sensitive task adjuster** under **Profile → Features** to record the elapsed time when individually completing a scheduled ongoing-task occurrence after it starts. Times use the device's local civil clock, including across midnight, at minute precision; completing in the start minute records one minute. Other unfinished occurrences starting after that occurrence and before completion move into sequence, keeping their durations; later occurrences also move if the sequence overlaps them. Earlier completions remain unchanged. After 24 hours, the task completes without adjustment and Leaf displays a notice. Clear day and Clear month do not adjust times. Leaf checks the account setting before completing a scheduled occurrence, so this action needs a connection even when the adjuster is off. Adjustments to several tasks save together; if the schedule changed elsewhere, reload and retry.

Tasks at least two days overdue can prompt you to dismiss the reminder for the local day or reschedule the task to today. Prompts are per task, including tasks with scheduled ongoing occurrences; rescheduling moves the oldest overdue occurrence. Dismissals sync across devices and require migration `0017_overdue_prompts.sql`.

Select a calendar day to open its day panel. Timed entries appear in chronological order across a 24-hour schedule; entries without a time appear under **Any time**. Birthdays show a cake and date alongside the name instead of a completion control. Use the sticky header to move between days, add an event, clear eligible items or filter categories. The panel filters also update the month grid. Open an entry to edit it or use its completion control. Close the panel with its close button, Escape or a click outside; reduced-motion settings disable its slide animation.

On **Anniversaries**, use **Birthday link** below the birthdays to show or hide the animated connection to the next birthday. The preference is stored in this browser on this device; the next-birthday highlight remains visible when the link is off.

Enable **Flight Tracker** under **Profile → Features** to add it to the Life admin menu. It is off by default; turning it off hides the menu entry without deleting your flights. When more than three features are available, expand **More features** to see the rest. Add each flight manually with its date, departure, destination and optional airline, flight number and notes. Edit individual flights or hold to delete them from the journal; assistive activation offers a confirmation prompt. Statistics count recorded flight segments, not trips; routes are directional, and unknown airlines are included in the airline-share chart. Use the colour button above the airline chart to preview, reset and save each airline's colour to your account. Hover or focus a chart segment to highlight its airline. Use consistent airport and airline names when entering flights. No flight details are sent to an external flight API, and distances, flying time and countries visited are not inferred from incomplete data. For context, [OpenFlights](https://openflights.org/faq.php) describes its distance calculations as great-circle estimates; [OurAirports](https://ourairports.com/help/data-dictionary.html) notes that an airport's served municipality need not be its physical location.

Drag a calendar entry with a mouse or finger and release it over the highlighted date. Press Escape to cancel, or open the entry and edit its date directly. Ongoing-task occurrences are moved in the day panel or their editor. Rolling counters respect the device's reduced motion setting.

The selected-day summary normally lists events, tasks, then ongoing tasks; ongoing tasks appear first when the day has no scheduled tasks. Task list labels such as Personal and Team are no longer displayed; legacy values remain stored. Details panels show capitalized priorities, with one exclamation mark for medium and two for high. Completion and Edit actions are grouped on the left, with delete on the right. Vehicle profiles show brand, model, year and mileage; pet profiles show breed, colour, birthday and health checks. Vehicle registration remains editable.

Adding a vehicle, pet or document uses a mobile-friendly wizard with one field per step, except that a pet's neutered and chipped checks share a step. Use **Back** to review entries or **Skip** to clear an optional field; skipping reminder days for a document with an expiry disables that reminder. Document attachments can be added in the last step. For a vehicle, choose a car or a motorcycle/scooter and enter its optional plate number; the matching icon appears next to its name. Older vehicles remain unclassified until you choose a type while editing their details.

Personal edits appear immediately. Leaf sends them in order and shows **Saving changes…** during longer saves. Keep the tab open until saving finishes. Pending changes and file previews live in that tab only. If a save fails, Leaf rolls back that change and dependent edits. Use **Review edit** when offered to recover the draft and files. If the connection dropped, check whether the item was saved before submitting it again. Administrative controls wait for server confirmation.

**Budget** lets you set a signed starting balance, inspect historical values and switch between monthly net flow and total net worth. Transaction amounts accept a dot or comma as the decimal separator. Swipe the card carousel on touch devices or use its arrows, dots or keyboard controls; outstanding debt is highlighted in red and reduces net worth. Use a nickname for each card. Only the balance, limit, brand and expiry month are needed. Card expiry appears on the final day of the month. Card repayments accept decimal amounts and offer **Max** to fill the outstanding balance. Edit a repayment's amount or date in transaction history; the amount cannot exceed the debt available at that point or invalidate later activity. Because historical credit limits are not stored, Leaf may refuse to reduce an older repayment when it cannot verify that the change is safe.

**Loans & mortgage** uses a fixed rate and your entered costs. The first date is used as entered. Subsequent installments use the selected day or the last day of a shorter month. The final payment includes the rounding remainder. Mark installments paid in order in the calendar. Dates alone do not advance the count. Marking one paid records its payment as a budget expense on the actual payment date, under Housing for mortgages or Loans for other loans. An installment's **Edit loan** action opens that loan's editor. Correct the paid count there; corrections do not delete existing transactions, and marking the same installment paid again does not create another transaction. The yield metrics include information buttons explaining the figures and whether higher or lower is better. After a payment, changes to schedule and recurring cost terms require a new loan, even if the count is reset to zero. Schedules are estimates.

**Investments** tracks manually entered shares and average purchase prices, not broker transactions. Search by ticker, add fractional shares or maintain a separate watchlist, and open a stock for its daily price history. Switch between USD and EUR for displayed values. The unrealised gain uses the current exchange rate for both cost and value, so it excludes historical currency gains, fees and dividends. Dividend yield is unavailable when the provider does not supply it; this does not mean the stock pays no dividend. Quotes and conversion rates may be delayed or cached; check their timestamps. Market data is not investment advice.

Portfolio history starts with actual observations when Investments is open; it does not reconstruct missing days. Each day's latest successful observation replaces earlier ones. Chart lines are lightly smoothed, while selected values remain the actual observations. It uses complete quote and FX data fetched within three hours, although provider timestamps may be older. Buying or selling changes the chart, which is not a cash-flow-adjusted return. Record a sale with its actual date, sale price and euro proceeds to reduce the holding and create an income transaction in Budget under Investment sale. Removing a holding is not a sale and creates no transaction. If a save's outcome is uncertain, reload and verify the portfolio and Budget before retrying.

Market data requires a server-side Twelve Data API key and a plan with the necessary rights for the intended use, display, exchanges and caching. The free tier's suitability for a shared or commercial dashboard must be confirmed with the provider. Stock symbols and exchange queries are sent to Twelve Data; share quantities and purchase prices are not. Keep the key out of source control and browser code. For local use, add `TWELVE_DATA_API_KEY` to an ignored `web/.dev.vars` file and restart Vite; without a key, holdings still work but prices are unavailable. For deployment, configure it as a Worker secret using Wrangler's secret management with your deployment configuration. Apply migrations separately in each target environment before using the feature. The provider's rate and daily limits apply across users; data may take time to refresh or become unavailable when the limit is reached.

For the deployment copy described below, run `npx wrangler secret put TWELVE_DATA_API_KEY --config wrangler.deploy.jsonc` from `web/` and enter the key at the prompt. Never paste the key into the configuration file or share it in support messages.

With the scheduled Worker configured, Leaf attempts to record one fresh USD/EUR rate per open US stock-market session. It checks both the planned NYSE calendar and the provider's market state; holidays, unexpected closures, unavailable data or exhausted quotas can leave a day without a recorded rate. Failed or stale observations are not recorded as successful.

For older loans Leaf saves estimated progress once when it can calculate a schedule. Entries missing required terms may need repair before progress can be saved. Check the original principal, first date and term carefully for incomplete or fractional-year loans imported from older versions.

Under **Profile → Browser reminders**, choose events, tasks and/or birthdays and enable notifications for each device. Each category defaults to 9:00 AM in that device's time zone; events and tasks notify on the day, while people and pet birthdays notify the day before. February 29 birthdays are observed on February 28 in ordinary years, with the reminder on February 27. Scheduled occurrences of ongoing tasks are included. On iOS/iPadOS 16.4 or newer, add Leaf to the Home Screen and open the installed app before enabling notifications. Permission must be granted in response to the button; system notification settings can also block delivery. Reopen Profile after changing the device time zone to update it on the server.

Push needs a configured deployment and an active authenticated session when the message reaches the device. Leaf rechecks the account and entry before displaying a notification without the person's or pet's name; it fails closed if the check cannot run. A queued notification can race with an edit, completion or account switch, and push services do not provide exactly-once delivery: retries are bounded and deduplicated on the device, but notifications can be missed or duplicated after interruptions. Push delivery may be delayed or suppressed by the OS, Focus, connectivity, or a suspended subscription. Do not rely on it for critical reminders.

Administrators can see the last recorded authenticated activity for each account. Activity updates are throttled to at most once every five minutes and do not indicate whether someone is currently online.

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

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). To try a normal user, stop Vite, change the email to `member@example.test` and restart it. For a temporary demo use [the preview route](http://127.0.0.1:5173/?preview=1). Preview loans and their recorded payment transactions persist in IndexedDB (`daymark-preview-loans`) in this browser on this device. Other demo changes disappear on reload. Clear site data to erase stored preview data. Use synthetic data.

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

Wrangler authenticates through a browser. Keep its credentials on the deployment machine. Leaf does not need a Cloudflare API token, a Google client secret, an R2 S3 access key or a PostgreSQL connection string at runtime. Optional push reminders require a server-only VAPID private key.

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
| `preview_urls` | Keep `false`. Preserve the Worker wrapper, asset output paths, cron trigger and compatibility flags. |

Keep the non-secret `vars` in the deployment copy consistent with dashboard changes before deploying; otherwise a deployment can replace the dashboard values. The Access audience is an application identifier, not an API key. Store API and VAPID keys as Worker secrets, and do not also define those names under `vars`.

In **R2 → leaf-private → Settings**, keep the public development URL disabled, add no custom domains and grant no public CORS access. Use a dedicated bucket. Only the Worker reads or writes files using its [R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/).

```powershell
npx wrangler d1 migrations apply DB --remote --config wrangler.deploy.jsonc
npx wrangler deploy --dry-run --config wrangler.deploy.jsonc
npx wrangler deploy --config wrangler.deploy.jsonc
```

Check the dry run for `DB`, `FILES` and the intended Worker name before deploying. Record the resulting `https://leaf.<account-subdomain>.workers.dev` URL. At this stage the app rejects data requests because the audience is empty. Do not enter real planner data yet.

### Scheduled jobs and browser push

Apply all pending migrations in order through `0019_birthday_reminders.sql` separately to each intended D1 environment before deploying this version. In particular, `0013_card_repayment_edit.sql` is required for repayment editing, `0014_last_activity.sql` for admin activity, `0015`–`0017` for reminders and daily exchange-rate tracking, `0018` for the time-sensitive task adjuster, and `0019` for birthday reminders. Preserve `"main": "src/cron-worker.js"` and the every-minute cron in the deployment configuration, and run `npm run build` before bundling or deploying. The adapter uses the tracked `wrangler.adapter.jsonc` to generate `.svelte-kit/cloudflare/_worker.js`; the separate custom wrapper imports it and runs both scheduled push and FX jobs. Do not point the adapter configuration's `main` at the custom wrapper: the adapter overwrites its output entry. Existing deployment copies made before this feature must be updated explicitly. Run `npm run test:worker-build` to check the build and bundled Worker entry. Cron invokes scheduling even when no browser is open.

Generate a VAPID key pair with a trusted Web Push tool (for example `npx web-push generate-vapid-keys`); keep the private key out of source control, browser code, logs and support tickets. Set `VAPID_PRIVATE_KEY` as a Worker secret and configure `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` (a contact `mailto:` or HTTPS URL) as server bindings or Worker secrets. Use separate stable keys per environment. Rotating keys requires users to turn off and re-enable their device subscriptions. Without all three values, opt-in is unavailable. For local testing, add synthetic values only to the ignored local secrets file; no provider call is needed for the automated tests.

Outbound push endpoints are restricted to HTTPS FCM, Mozilla and Apple push hosts; redirects are rejected. Permit those hosts through any deployment egress policy. Apple uses subdomains of `push.apple.com`. Subscription URLs and authentication keys are sensitive and must not be logged. Monitor generic Worker cron errors: rejected credentials and other permanent push failures are not marked sent, while expired subscriptions are removed. Transient failures receive bounded retries, not guaranteed delivery. Fixing a permanent error does not replay that day's failed reminders.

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

## Working on dev

The SvelteKit implementation on `dev` follows the planner in `main` at `7397582`. Keep using the local setup and tests above while developing. When the release branch contains the reviewed Svelte app, run the manual build and Wrangler deploy commands in step 5 from that checkout. This checkout has no GitHub deployment workflow.

The port uses existing D1 tables and private R2 objects. Profile pictures require migration `0004_profile_picture.sql`, which adds a nullable reference to users without changing existing items or files and protects pictures from older cleanup code. Installment transactions require migration `0005_loan_payments.sql` to track payment identities independently of their budget entries. Apply pending D1 migrations before deploying the updated app. During a rollback, older versions cannot display pictures and may report them as reserved storage or delay cleanup; they also do not create installment transactions. Extra details live in the existing item JSON. Older three-colour accounts inherit the default anniversary colour. Opening the planner can persist starting progress for older loans. Test a copy of existing data before rolling out. See [the navigation guide](.github/skills/leaf-navigation/SKILL.md) for entry points and tests.

**Installed icons** come from [the website mark](web/static/icon.svg). After changing the SVG, run `node scripts/icons.mjs` from `web/` with Playwright Chromium installed or `LEAF_BROWSER` set. Update the asset versions in the manifest and HTML, then run the calendar browser tests. See [installed icon guidance](docs/installed-icons.md) for retrieval checks and Access considerations. Existing installations may retain a cached icon until the browser refreshes the manifest or the user reinstalls the shortcut.

## Administration and billing

**Allow email** adds an exact address to D1. **Pause registration** blocks first-time enrollment. **Disable** suspends an account and **Remove** takes it off the in-app allowlist. Both retain data, and older Access assertions stay revoked after restoration. Re-allowing a disabled account also requires enabling it. For permanent removal, remove any outer policy allowance and [revoke Access sessions](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/). Access logout can affect other apps in the same organization.

**Storage and costs** starts at 8 decimal GB shared across both accounts. Administrators get an 80% warning and everyone sees a warning from 95%. A D1 reservation checks each incoming attachment before writing to R2. Concurrent uploads, replacements and pending deletions count against space. Under **My account → My attachments**, open the largest entries and remove unwanted files. Admins can retry cleanup. Interrupted reservations become eligible after 24 hours.

The administrator can set 1–1,000 GB. Increasing into paid storage requires acknowledgment. The estimate compares today's volume with the proposed maximum for a full month. Lowering a cap preserves files. Leaf limits its own uploads and downloads to 100,000 writes and 1 million reads per UTC calendar month.

**This is not a guaranteed billing cap.** [R2 Standard pricing](https://developers.cloudflare.com/r2/pricing/) includes 10 GB-month, 1 million Class A and 10 million Class B operations per month. Billing averages daily storage peaks and rounds to billing units. The estimator uses $0.015 per additional GB-month until the subscription's announced transition to $0.0185 on January 1 or March 15, 2027. It excludes operations, taxes, backups and other buckets. Check the rate in [domain.ts](web/src/lib/domain.ts) when pricing changes. [Workers spending limits](https://developers.cloudflare.com/billing/manage/spend-management/) exclude R2. Budget alerts send email and do not stop usage.

The browser optimizes images and eligible PDFs locally. Review legibility before saving or select the original. Signed, encrypted and form PDFs detected by the optimizer are preserved. Keep independent originals for important records. Limits include 1 MiB per account, anniversary or pet profile image, up to 20 files per entry, 3 MiB of encoded receipt images, 5 MB per PDF and 12 MB per save including form overhead. The server validates file headers and sizes. It does not scan for malware.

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
