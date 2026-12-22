# NITT LMS

The learning management system for the National Institute of Technology, Tiruchirappalli. People sign in once and see a dashboard for their role. Marks, official attendance and timetables come from systems other teams own. The LMS adds learning materials, an attendance assistant, the academic calendar, faculty attendance and administration.

All people and records in the demo data are fictional.

## Run it

You need Node.js 22 or later.

```
npm install
cp .env.example .env.local
npx auth secret
npm run dev
```

Open http://localhost:3000 and choose a demo user. No database is needed: demo data is kept as JSON in `.data/`. Delete that folder to start again. `docs/DEMO_SCRIPT.md` is a 12-minute walkthrough.

## Environment variables

| Variable | Meaning |
|---|---|
| `AUTH_SECRET` | Signs the session cookie. Required. Create it with `npx auth secret` |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google Workspace sign-in. The callback address is `/api/auth/callback/google` |
| `AUTH_ALLOWED_DOMAIN` | Email domain that may sign in. Default `nitt.edu` |
| `AUTH_TRUST_HOST` | `true` behind the institute's reverse proxy |
| `AUTH_URL` | The public address, in production |
| `DEMO_LOGIN` | `true` shows demo users. A production build ignores it and leaves the demo login out |
| `DEMO_DATE` | Fixes "now" for demos, in IST. Ignored in production |
| `DATABASE_URL` | PostgreSQL address. Required in production |
| `STORAGE_DIR` | Folder for uploaded materials. Back it up with the database |
| `DATA_DIR` | Folder for development data. Default `.data` |
| `MIS_MODE`, `TIMETABLE_MODE`, `PHD_MODE` | `mock` or `http`, one for each system |
| `MIS_BASE_URL`, `MIS_API_KEY` and the same for the others | Address and key of the live system |
| `MIS_PORTAL_URL` | Where "Update attendance in MIS" goes |

## Use PostgreSQL

```
npm run db:push
npm run db:seed
```

Set `DATABASE_URL` first. `db:seed` loads the demo data and only works on an empty database, so leave it out for a real one. Create the first super user directly in the `User` table, then add everyone else under **Users and roles**.

## Connect another team's system

Each system switches on its own, so MIS can be live while the Timetable system is still mocked.

1. The team serves the endpoints in [`docs/INTEGRATION_CONTRACTS.md`](docs/INTEGRATION_CONTRACTS.md), including `GET /health`.
2. Set its three variables, for example `MIS_MODE=http`, `MIS_BASE_URL=https://…` and `MIS_API_KEY=…`, and restart.
3. Sign in as the super user and open **Integration status**. It should say "Responding".

Every answer is checked against the contract. If a system is down or sends something unexpected, only its panels show a message with a retry button. If the real API has another shape, change that system's `http.ts` in `src/lib/integrations/`. No page needs to change.

The PhD system works in page mode: it returns an address and the LMS shows that page in its own layout. Serve it from a different host name than the LMS.

## Check your work

```
npm run lint
npm run typecheck
npm test
npm run e2e
npm run build
```

The end-to-end tests start their own server on port 3200 with their own data. The first time, run `npx playwright install chromium`. `npm run screenshots` retakes the pictures in `docs/screenshots/`.

## Deploy

```
npm run build
npm start
```

Set `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL` and the Google variables. Run `npm run db:push` once against the new database. Without `DATABASE_URL`, a production server refuses to start serving data.

## More

- [`docs/PLAN.md`](docs/PLAN.md): phases, decisions to confirm, and what is needed before going live
- [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md): folder layout and conventions

The institute logo is not included. Place the official file at `public/brand/nitt-logo.svg`.
