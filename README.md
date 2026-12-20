# Story Points Planning Online

A story points estimation tool for your team. It's minimal and real-time, and runs entirely on Firebase's free Spark plan.

**Live:** https://storypoints-planning.web.app

## Features
- One person creates a room and shares the link. Everyone else joins by entering a name, with no accounts needed.
- The room creator (the host) adds tickets, picks the one being estimated, reveals the votes, starts a re-vote, and saves a final estimate. Saving moves on to the next ticket that has no estimate.
- Everyone votes with a Fibonacci deck (0, 1, 2, 3, 5, 8, 13, 21, ?, ☕). Until the reveal, others see only a check mark.
- After the reveal you get the average, the range, a consensus note, and a suggested estimate.
- Firebase security rules enforce all of this, so nobody can read others' votes before the reveal, even with browser dev tools.
- Rooms close 7 days after they are created: nobody can read or change them after that. The host can also end a room at any time, which deletes it.

## Tech
React + TypeScript + Vite, plus Firebase Realtime Database, anonymous sign-in and Hosting. There is no server code.

## Run your own copy

1. **Create a Firebase project** at https://console.firebase.google.com, then:
   - Add a **Web app** and copy its config values.
   - Authentication → Sign-in method → turn on **Anonymous**.
   - Create a **Realtime Database** (locked mode is fine; the rules get deployed next).
2. **Configure locally:**
   ```bash
   cp .env.example .env.local   # fill in your Firebase web app values
   npm install
   npm run dev
   ```
   Set your project ID in `.firebaserc` as well.
3. **Deploy by hand** (optional if you use the GitHub Actions below):
   ```bash
   npm run build
   npx firebase-tools login
   npx firebase-tools deploy --only hosting,database
   ```

The Firebase web config values are not secrets, since every Firebase web app ships them to the browser. The database security rules in `database.rules.json` are what protect the data.

## Tests
```bash
npm test             # run once
npx vitest           # watch mode while developing
```
Unit tests use [Vitest](https://vitest.dev) and React Testing Library.
- `src/logic.test.ts` covers the vote maths, ticket order, room IDs and input cleanup.
- `src/Home.test.tsx` and `src/Room.test.tsx` render the pages against an in-memory fake of the Firebase database (`src/test/fakeDatabase.ts`), so they need no network or Firebase project.

The security rules have their own tests in `rules/database.rules.test.ts`, run against the Firebase database emulator (it needs Java 21 or later):
```bash
npm run test:rules
```
CI runs both. Any change to `database.rules.json` should come with a test there.

## Deployment pipelines (GitHub Actions)

| Workflow | Runs on | What it does |
|---|---|---|
| `ci.yml` | every PR and push to `master` | Lint, unit tests, type-check and build, and check the rules file is valid JSON. **Must pass before a PR can merge.** |
| `deploy.yml` | push to `master`, or run by hand | Lint, test and build, then deploy Hosting and database rules to production |
| `preview.yml` | PRs from this repo | Deploy to a temporary preview URL (expires in 7 days) and comment it on the PR |

Previews use the live database with its current rules. Rule changes in a PR only take effect once merged.

### Required repository settings

Under **Settings → Secrets and variables → Actions**:

**Secrets**
| Name | Value |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | The full JSON key of a Google Cloud service account that can deploy to the project (see below) |

**Variables** (not secret; they end up in the public site anyway)
| Name | Example |
|---|---|
| `VITE_FIREBASE_API_KEY` | `AIza…` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `your-project.firebaseapp.com` |
| `VITE_FIREBASE_DATABASE_URL` | `https://your-project-default-rtdb.<region>.firebasedatabase.app` |
| `VITE_FIREBASE_PROJECT_ID` | `your-project` |
| `VITE_FIREBASE_APP_ID` | `1:…:web:…` |
| `VITE_FIREBASE_APPCHECK_SITE_KEY` | Optional. A reCAPTCHA Enterprise site key; turns on App Check (see below) |

### Creating the service account
1. Open https://console.cloud.google.com/iam-admin/serviceaccounts and select your Firebase project.
2. **Create service account**, for example named `github-deploy`.
3. Give it the role **Firebase Admin**. This is the simplest option. For a tighter setup, use **Firebase Hosting Admin**, **Firebase Realtime Database Admin** and **API Keys Viewer** instead.
4. Open the account → **Keys** → **Add key** → **JSON**. Paste the whole downloaded file into the `FIREBASE_SERVICE_ACCOUNT` secret, then delete the file.

## Data layout
```
rooms/{roomId}/meta          { hostId, createdAt, revealed, currentTicketId }
rooms/{roomId}/participants  {uid}: { name, online, joinedAt }
rooms/{roomId}/tickets       {tid}: { title, createdAt, estimate? }
rooms/{roomId}/voted         {tid}/{uid}: true      (anyone in the room can read it)
rooms/{roomId}/votes         {tid}/{uid}: "5"       (only your own vote is readable until reveal)
```

## License
[MIT](LICENSE)

### Turning on App Check

App Check makes the database accept only requests from your site, so nobody can script anonymous sign-ins and use up the free plan's limits.

1. In the Firebase console, open **App Check**, register your web app with **reCAPTCHA Enterprise**, and create a site key for your domains.
2. Add the site key as the `VITE_FIREBASE_APPCHECK_SITE_KEY` repository variable (and in `.env.local` for local development), then deploy.
3. Check the App Check metrics for a few days. When nearly all requests are verified, click **Enforce** for Realtime Database.
4. For local development, register the debug token that the browser console prints under **App Check → Manage debug tokens**.

While enforcement is off, unverified requests still work, so steps 1 and 2 are safe to do first.
