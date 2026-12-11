# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```sh
npm run dev                       # Vite dev server (talks to the Firebase project in .env.local)
npm test                          # vitest run (all tests once)
npx vitest run src/lib/__tests__/forecast.spec.ts -t "flexible"   # single file / test name
npm run lint                      # oxlint then eslint, both with --fix
npm run type-check                # vue-tsc --build
npm run build                     # type-check + vite build
npm run emulators                 # Auth + Firestore emulators (needs Java; set VITE_USE_EMULATORS=true)
npm run deploy                    # build, then firebase deploy --only hosting,firestore
```

Before deploying, run `npm run lint`, `npm run type-check`, and `npm test`, and fix any failures.
Deploying also publishes `firestore.rules`, so a rules change is live as soon as it is deployed.

## Architecture

Single-user personal budget app: Vue 3 + TS SPA, Firebase Auth (Google), Firestore, Firebase Hosting.
Cost goal is $0. There are no Cloud Functions, so it stays on the Spark plan. Keep it that way unless
a feature requires functions.

- `src/lib/forecast.ts` is the core and is **pure** (no Firestore, no clock; `today` is passed in).
  It generates pay periods from an anchor payday plus interval, expands bills into occurrences, and assigns
  each to a period. Assignment precedence: (1) a user **Override** (moved to a specific payday, valid
  only if that payday ≤ the deadline); (2) paid → period containing `paidOn`, clamped to candidates;
  (3) single due date → period containing it; (4) payment window → the bill's `paycheckRule`
  (`latest` by default; or `earliest`; or `balance`, the least-committed candidate, placed last).
  Unpaid occurrences ending before the current period are reported in `pastDue`. An occurrence's
  amount is its payment, else its billed **Statement**, else the fixed amount, else `estimateAmount`
  (variable bills: same month last year, else the average of the previous 12 months, else the bill's
  amount). Each occurrence carries its `estimate` basis so the UI can explain the number. The app
  deliberately does **not** track income or leftover money, only bill totals per period.
  Change behavior here and cover it in `src/lib/__tests__/`.
- `src/lib/history.ts` (pure, tested) builds each bill's price history from its payments: latest
  amount, change vs. previous and vs. a year ago, 12-month average, a fixed-price mismatch flag, and a
  continuous 12–24 month series for the chart. **Payments plus statements are the history**
  (`knownAmounts()`; a payment wins over a statement for the same occurrence). "Set amount" on a pay
  period row writes `statements/`; marking paid writes `payments/`; "Add amount" on the bill page writes
  a payment when a paid date is given (or the month is past) and a statement otherwise.
- Bill pages (`/bills/:id`, `BillDetailView.vue`) show the stats, a hand-rolled SVG column chart
  (`AmountChart.vue`, no chart library), and an editable history table. Bills going up is shown as bad
  (red ▲) and down as good (green ▼); always pair the color with the arrow.
- `src/lib/dates.ts`: all dates are `'YYYY-MM-DD'` strings with UTC math. Never use local-time
  `Date` arithmetic for due dates. Only `todayISO()` reads the local clock.
- `src/stores/budget.ts`: Pinia store holding live `onSnapshot` subscriptions for the signed-in user
  and the computed `forecast`. All Firestore writes go through its actions.
- Firestore layout, all under `users/{uid}/`: `settings/profile`, `bills/{id}`,
  `payments/{billId}_{dueStart}`, `statements/{billId}_{dueStart}` (billed amount before paying), and
  `overrides/{billId}_{dueStart}` (`{ payday }`). Payment, statement and
  override ids are derived from the occurrence (`paymentId()`), so marking paid or moving a bill is an
  idempotent `setDoc`, and undoing it is a delete. Changing a bill's `dueDay`
  orphans payments and overrides for old occurrences, which is acceptable.
- Bill docs are normalized on read by spreading over `newBill()` defaults, so new optional fields
  don't need a migration.
- `firestore.rules` restricts access to the owner's subtree **and** an email allowlist. Keep both checks.

Firebase web config comes from `VITE_FIREBASE_*` env vars in `.env.local` (gitignored; template in
`.env.example`). These values are public by design; the Firestore rules protect the data.
