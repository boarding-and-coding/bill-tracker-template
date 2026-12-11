# Bill Tracker (template)

A personal bill forecaster you host yourself on Firebase. Give it your pay schedule (for example,
every other Friday) and your recurring bills. It sorts each bill into the paycheck that has to cover
it and shows the total due in each upcoming pay period.

It tracks bills only. It does not track income or leftover money.

Stack: Vue 3 + TypeScript + Vite, Firebase Auth (Google sign-in), Firestore, and Firebase Hosting.
It runs on Firebase's free **Spark** plan. It has no Cloud Functions and needs no billing account.

## Features

- **Pay-period forecast.** You enter one payday and the number of days between paychecks. The app
  generates the upcoming pay periods and assigns every bill occurrence to one of them.
- **Due dates and payment windows.** A bill can have a single due day, or a window (for example,
  a mortgage payable from the 1st to the 15th). Window bills follow a rule: the latest paycheck,
  the earliest one, or the least-loaded one.
- **Monthly, quarterly, and yearly bills**, plus one-time bills.
- **Move a bill** to a different paycheck, as long as that payday is on or before the deadline.
- **Mark paid**, and see unpaid bills from earlier periods listed as past due.
- **Variable bills.** Set the billed amount when the statement arrives. Until then, the estimate is
  the same month last year, or else the average of the previous 12 months.
- **Bill pages** with price history: latest amount, change from last time and from a year ago,
  a 12-month average, and a monthly chart.
- **Works offline.** Firestore's local cache makes the app load instantly and sync in the background.
- **Private.** Only the Google accounts you list in `firestore.rules` can read or write data.

## Set up your own

### What you need

- A Google account.
- Node.js 22.18+ or 24.12+.
- The Firebase CLI: `npm install -g firebase-tools`.

### 1. Create the Firebase project

1. Go to <https://console.firebase.google.com> and click **Create a project**. This also creates
   the Google Cloud project. You don't need Google Analytics. Leave the project on the free Spark
   plan.
2. **Build → Authentication → Get started → Sign-in method → Google → Enable.**
3. **Build → Firestore Database → Create database.** Choose **production mode** and a location
   near you (for example, `nam5` or `us-central1`). You can't change the location later.
4. **Project settings (gear icon) → General → Your apps → Web (`</>`).** Register an app. You don't
   need to set up Firebase Hosting on this screen. Keep the `firebaseConfig` values for the next
   step.

### 2. Configure the app

Click **Use this template** on GitHub to make your own copy, then:

```sh
git clone https://github.com/<you>/<your-repo>.git bill-tracker
cd bill-tracker
npm install
cp .env.example .env.local
```

1. Fill in `.env.local` with the `firebaseConfig` values from step 1.4. These values aren't secret:
   they ship in the browser bundle, and the Firestore rules protect your data. `.env.local` is
   gitignored.
2. Edit `firestore.rules` and replace `YOUR_GOOGLE_ACCOUNT@gmail.com` with the Google account you'll
   sign in with. To allow more than one person, add more addresses to the list. Each account gets
   its own separate data. Anyone not on the list can't read or write anything.

### 3. Deploy with the Firebase CLI

```sh
firebase login
firebase use --add                 # pick your project; alias it "default"
npm run build                      # type-check and build into dist/
firebase deploy --only hosting,firestore
```

`npm run deploy` runs the last two commands for you.

The app is then live at `https://<project-id>.web.app`. Sign in with the Google account you put in
`firestore.rules`, open **Settings**, enter a recent payday, then add your bills.

Run `npm run deploy` again whenever you change the code or the rules. To deploy only one part:

```sh
firebase deploy --only firestore:rules   # just the security rules
firebase deploy --only hosting           # just the web app (run npm run build first)
```

### Custom domain (optional)

In the Firebase console, go to **Hosting → Add custom domain** and follow the DNS steps. Then add
the domain under **Authentication → Settings → Authorized domains** so Google sign-in works there.

## Development

```sh
npm run dev          # http://localhost:5173, using the Firebase project in .env.local
npm test             # unit tests, once
npm run test:unit    # unit tests, in watch mode
npm run lint         # oxlint, then eslint (both with --fix)
npm run type-check
```

To work against local emulators instead of your live project, set `VITE_USE_EMULATORS=true` in
`.env.local` and run `npm run emulators` alongside `npm run dev`. The Firestore emulator needs
Java 11 or newer.

## How it works

| Piece | Where |
|---|---|
| Forecast engine (pure, unit tested) | `src/lib/forecast.ts` |
| Price history and stats | `src/lib/history.ts` |
| Date helpers (`YYYY-MM-DD` strings, UTC math) | `src/lib/dates.ts` |
| Firestore subscriptions and writes | `src/stores/budget.ts` |
| Screens | `src/views/` |
| Access control | `firestore.rules` |

All data lives under `users/{uid}/` in Firestore: `settings/profile`, `bills/{id}`, `payments/`,
`statements/`, and `overrides/`. See `CLAUDE.md` for more on the forecast rules and the data model.

## License

MIT. See [LICENSE](LICENSE).
