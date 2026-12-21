---
name: leaf-navigation
description: Locate Leaf SvelteKit features, follow typed commands across client and server, and select focused tests for planner, Access, D1 and R2 changes.
---

Work from `web/`. Run `npm ci` if dependencies are missing, then `npm run sync` for generated SvelteKit types. Use the Svelte editor extension for components and the workspace TypeScript version for TS. Stdio clients can launch `npm run --silent lsp:svelte` and `npm run --silent lsp:ts` with this directory as the workspace root.

Prefer Go to Definition, Hover and Find References. Without an LSP client, `npm run --silent context -- storage` returns relevant declarations and line numbers. For a command variant use `rg -n "op: 'cap'|case 'cap'" src`. Open only the matching handler and test.

| Topic | Follow these symbols |
| --- | --- |
| UI | `routes/+page.svelte` → named view in `lib/` → `Planner` in `planner.svelte.ts` |
| Theme | `static/appearance.js` → `+page.svelte` → `src/style.css` imports the feature styles from `src/theme/` in order. Check `e2e/theme.spec.ts`. |
| Dates and money | `model.ts` → `domain.ts` → `tests/domain.test.ts` |
| Budget | `Budget.svelte` → `BudgetAmount`, `BudgetFlow`, `BudgetWorth`, `BudgetCards`. Check `BudgetEditor.svelte` → `budget.ts` → `tests/budget.test.ts`, `e2e/budget.spec.ts` |
| Loans | `LoanEditor.svelte` → `LoanWizard.svelte` and `loans-wizard.ts` for creation, `LoanFields.svelte` for corrections. `loanCalculate` feeds `Loans.svelte` and `LoanChart.svelte` |
| Payments | `LoanSync.svelte` → `loanBaseline`, `loanOccurrences` → `LoanPayment.svelte` → `loanPrepareUpdate` in client and server. Check `tests/loans.test.ts`, `tests/loans-bindings.ts`, `e2e/finance.spec.ts` |
| Preview | Local loopback only. `+page.server.ts` → `budgetPreview.ts`. `Planner.simulate` and `loans-preview.ts` keep only preview loans across reloads |
| Overview | `Calendar.svelte` → `calendarEntries`, `completable`, `OverviewStats.svelte`, `TodayTicker.svelte` → `e2e/calendar.spec.ts`. Palette → `colors` command → `e2e/colors.spec.ts` |
| Shopping | `Lists.svelte` → `Shopping.svelte` and `ShoppingDialog.svelte` → `shoppingItems` → `mutate` atomic batch. Empty lists use a hidden marker. Check `e2e/records.spec.ts` |
| Life admin | `Records.svelte` → `ItemFields.svelte` and `fields.ts` → `Details`, `validDetails`. Activities reference an owned parent. Check `e2e/features.spec.ts` and `e2e/records.spec.ts` |
| Installed icons | `static/icon.svg` → `scripts/icons.mjs` → PNGs, `static/manifest.webmanifest` and `src/app.html`. Check `e2e/calendar.spec.ts` |
| Editors | `Editor.svelte` → `ItemEditor.svelte`, `BudgetEditor.svelte` or `LoanEditor.svelte` → `Showcase.svelte` → `Draft` → `validDetails` |
| Changes | `Command` → `Planner.send` → `routes/action/+server.ts` → `command` → `mutate` |
| Optimistic edits | `Planner.enqueue` → `changes.ts` → `Planner.flush` → `SaveReceipt` or `splitAfterFailure` → `tests/changes.test.ts`. Admin changes await confirmation. |
| Interaction | `motion.ts` for feed, dialogs and pills, `Hold.svelte` for destructive controls, `Calendar.svelte` pointer handlers, `Odometer.svelte` rolling digits and `Attachments.svelte` local previews → `e2e/motion.spec.ts` |
| Login | `hooks.server.ts` → `identity` → `authenticate` → `planner` and `administration` in `server/read.ts` |
| Attachments | `Attachments.svelte` → `optimize.worker.ts` → `stage` → SQL quota trigger → `routes/file/[id]/+server.ts` |
| Admin | `Admin.svelte` → `mutate` and `administration` → `tests/bindings.test.ts` |

Theme reference is `main` commit `7397582` under `public/*.css`. Keep the import order in `src/style.css`. Check both themes at phone and desktop sizes and with reduced motion. For a small context window try `npm run --silent context -- loanPrepareUpdate` or `npm run --silent context -- BudgetWorth.svelte`.

Keep owner predicates even for admins. Reservations and failed deletes count toward capacity. Never expose a database row by spreading it into public account data. Check `npm run check` and `npm test`. Use the README's local browser setup for UI changes. Avoid reading credentials, database exports, generated chunks, or entire lockfiles.
