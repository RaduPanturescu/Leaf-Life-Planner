# Seedly

A personal planning app with a Rust server and PostgreSQL. Each account has its own data. Open it in a browser on desktop or mobile; on supported devices, use the browser's **Install app** or **Add to Home Screen** option.

The budget records income and expenses in euros, shows monthly totals and manually tracks credit card debt and limits. It does not connect to banks or transfer money; never enter full card numbers or security codes. Loans & mortgage includes fixed-rate payment estimates, user-entered property costs, an amortization schedule, and optional rental indicators. Results are planning estimates, not lender quotes, valuations, tax advice, or financial advice.

Loan installments appear on the calendar and must be marked paid in schedule order; dates alone do not advance progress. Existing estimated progress is frozen as the initial paid count when the account is opened. Edit the loan's paid count to correct it; calendar bulk completion excludes installments. Once payments have been recorded, schedule and recurring cost terms are locked to protect paid history; create a new loan to model different terms. The principal/interest chart switches between the next payment and the full loan.

In preview, loans are stored in this browser on this device; other preview changes are temporary. If starting loan progress cannot be saved, its installment status is hidden until saving succeeds.

Known limitations: incomplete legacy loans may be blocked from editing when their starting progress cannot be calculated. Legacy loans with a term under one year cannot currently be saved in the editor, including when correcting their paid count.

Anniversaries repeat yearly from their original date. February 29 anniversaries appear on February 28 in non-leap years.

Vehicles, pets, and documents have separate profiles. Add dated activities to a profile to place them on the calendar; receipts can be attached to activities and document profiles. When an expiry date is set, the document's expiration and optional advance reminder are displayed on the calendar. Old flat entries remain available in their category. Shopping items are grouped by list name; calendar category colours are saved per account.

## Run locally

Install Rust and create a PostgreSQL database. Set environment variables before starting (or use an ignored `.env` file):

```powershell
$env:DATABASE_URL = "postgres://USER:PASSWORD@HOST:5432/DATABASE"
$env:COOKIE_SECURE = "false"
cargo run
```

Open `http://localhost:3000`. `COOKIE_SECURE=false` is for local HTTP development only. The server creates its tables on startup. Run tests with `cargo test` and `node --test tests\domain.test.js tests\budget.test.js tests\loans.test.js tests\todos.test.js`.

Select your account to change your display name or password. Password changes require the current password and sign out other sessions. Email-based password recovery is not available.

## Deploy for phone and desktop

Provision a managed PostgreSQL database and deploy the included Dockerfile to a hosting provider that supplies HTTPS. Set `DATABASE_URL` to the provider's connection string, including the TLS settings required by the provider. Set `PORT` if needed. Secure cookies are enabled by default and require HTTPS. Configure the provider to redirect HTTP to HTTPS; the app adds HSTS and basic browser security headers when secure cookies are enabled. Static files are gzip-compressed when supported by the browser. The app does not set up hosting or a database account automatically.

### Neon free PostgreSQL

Neon's [free plan](https://neon.com/pricing) is suitable for occasional use and does not require a credit card. Create a Neon project in a nearby region, select **Connect**, and copy its PostgreSQL connection string into your deployment provider's secret environment variable `DATABASE_URL`. Set `sslmode=verify-full` in the URL to verify the server certificate and hostname. Do not paste credentials into chat or commit them; use the placeholder-only [`.env.example`](.env.example) as a template. The Rust server uses PostgreSQL directly and creates its tables at startup.

Neon scales to zero when idle, so the first request after inactivity may take longer. Free-tier usage and storage are limited; receipt images consume database space. Free recovery history is short, so arrange independent, encrypted backups. A Neon database alone does not host this app: the Rust server also needs an HTTPS hosting provider before it can be used from your phone.

The workspace includes an optional Neon MCP configuration for development. It scopes access to this project, hides secrets in tool results, and uses browser sign-in. Review its permissions before authorizing it; use it only with development data. The project scope includes all branches, so select the intended branch explicitly. MCP setup does not configure the app's `DATABASE_URL`.

Configuration:

| Variable | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string | Required |
| `PORT` | Listening port | `3000` |
| `BIND_ADDRESS` | Listening IP address | `127.0.0.1` with insecure cookies; otherwise `0.0.0.0` |
| `COOKIE_SECURE` | Set to `false` only for local HTTP | `true` |
| `AUTH_REQUESTS_PER_MINUTE` | Login and registration attempts per connecting IP per instance | `10` |
| `ADMIN_EMAIL` | Email of the single bootstrap administrator | Unset |
| `ADMIN_BOOTSTRAP_PASSWORD` | Bootstrap administrator password (10–1024 bytes); required whenever `ADMIN_EMAIL` is set | Unset |
| `RUST_LOG` | Server logging filter | Unset |

The in-process rate limiter uses the actual connecting IP, not untrusted forwarding headers. Behind a reverse proxy, connections may share the proxy's IP; configure a rate limit at the trusted edge as well. The limiter is per instance and resets on restart. The application stores uploaded receipt images in the database; requests are limited to 4 MiB. Plan database storage and backups accordingly.

### Administration API

Set both administrator variables securely on **every instance** before starting the server. On first startup, the server normalizes the email and creates the admin account with an Argon2 password hash before accepting requests. If that email already belongs to a non-admin account, startup fails instead of promoting it; public registration never grants admin rights. Existing administrators must match the configured email and remain active, otherwise startup fails. Keep the variables configured on subsequent starts. The bootstrap password is used only when creating the account; changing it later does not change the stored password. Protect environment variables and deployment logs; do not commit credentials. With neither variable set and no existing administrator, the app runs without an admin.

After signing in, administrators can use **Admin** to manage registration and account access. `GET /api/admin` returns `{registration_open, users}` (each user has `id`, `email`, `is_active`, `is_admin`); `PUT /api/admin/registration` with `{"registration_open": false}` closes registration, and `PUT /api/admin/users/:id` with `{"is_active": false}` disables an account and revokes its sessions. Use `true` to reverse either setting. Administrator accounts cannot be enabled or disabled via the API. Settings persist in PostgreSQL. These APIs expose account metadata only; planner data remains scoped to its owner. `/api/me`, login, and registration responses include `is_admin`.

This is an initial release, not a medical reminder service: it does not send notifications, provide offline sync, or replace medical advice. Before hosting sensitive personal or medical information, arrange appropriate access controls, backups, privacy protections, monitoring, and a production security review.

For a visual-only demo without a database, run `python -m http.server 8765 --bind 127.0.0.1 --directory public` and open `http://127.0.0.1:8765/?preview=1`. The demo includes sample 2026 budget transactions. Demo changes are temporary and disappear when the page is reloaded. Do not enter real private information in the demo.
