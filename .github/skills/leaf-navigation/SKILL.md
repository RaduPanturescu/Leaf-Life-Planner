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
| Loans | `LoanFields.svelte` → `loanEstimate` for live totals. `Loans.svelte` → `loanCalculate` for schedules → `tests/loans.test.ts` |
| Calendar colours | `Calendar.svelte` → `colors` command → `e2e/colors.spec.ts` |
| Editors | `Editor.svelte` → `fields` → `Draft` → `validDetails` |
| Changes | `Command` → `Planner.send` → `routes/action/+server.ts` → `command` → `mutate` |
| Optimistic edits | `Planner.enqueue` → `changes.ts` → `Planner.flush` → `SaveReceipt` or `splitAfterFailure` → `tests/changes.test.ts`. Admin changes await confirmation. |
| Interaction | `Calendar.svelte` pointer handlers, `Odometer.svelte` rolling digits and `Attachments.svelte` local previews → `e2e/motion.spec.ts` |
| Login | `hooks.server.ts` → `identity` → `authenticate` → `planner` and `administration` in `server/read.ts` |
| Attachments | `Attachments.svelte` → `optimize.worker.ts` → `stage` → SQL quota trigger → `routes/file/[id]/+server.ts` |
| Admin | `Admin.svelte` → `mutate` and `administration` → `tests/bindings.test.ts` |

Keep owner predicates even for admins. Reservations and failed deletes count toward capacity. Never expose a database row by spreading it into public account data. Check `npm run check` and `npm test`. Use the README's local browser setup for UI changes. Avoid reading credentials, database exports, generated chunks, or entire lockfiles.
