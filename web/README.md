# NITT LMS

The learning management system for the National Institute of Technology, Tiruchirappalli. People sign in once and see a dashboard for their role. Students, courses, timetables and PhD milestones come from the common database that all projects share. Marks and official attendance stay in MIS, and the LMS links to its website. The LMS adds learning materials, an attendance assistant, the academic calendar, faculty attendance and administration.

All people and records in the demo data are fictional.

## Run it

You need Node.js 22 or later.

```
npm install
cp .env.example .env.local
npx auth secret
npm run dev
```

Open http://localhost:3000 and choose a demo user. This quick start needs no database: demo data is kept as JSON in `.data/`. To start again, delete `.data/lms.json` and `.data/mock-state.json`.

To run it on a real database, install PostgreSQL 15 or later, then:

```
npm run db:local
npm run dev
```

`db:local` starts a PostgreSQL only for this project (port 5433, files in `.data/postgres`), creates the tables, loads the demo data and points `.env.local` at it. Run it again after restarting the computer. `npm run db:stop` stops it.

 `docs/DEMO_SCRIPT.md` is a 12-minute walkthrough.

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
| `CAMPUS_DATABASE_URL` | Only if the shared data is on another server or read with another login |
| `STORAGE_DIR` | Folder for uploaded materials. Back it up with the database |
| `DATA_DIR` | Folder for development data. Default `.data` |
| `CAMPUS_MODE`, `TIMETABLE_MODE`, `PHD_MODE` | Where the data comes from: `mock`, `database` or `http` |
| `CAMPUS_BASE_URL`, `CAMPUS_API_KEY` and the same for the others | Address and key, for `http` only |
| `MIS_MODE` | `portal` (link to the website), or `mock` to show the screens with invented marks |
| `MIS_PORTAL_URL`, `TIMETABLE_PORTAL_URL`, `PHD_PORTAL_URL` | Websites the LMS links to. Blank hides the Timetable and PhD links |

## Connect the common database

[`docs/COMMON_DATABASE.md`](docs/COMMON_DATABASE.md) has the steps for the database team and every view the LMS reads. On our side:

1. Set `DATABASE_URL`, and set `CAMPUS_MODE`, `TIMETABLE_MODE` and `PHD_MODE` to `database`. Each one switches on its own.
2. Run `npm run db:check`. It names every view or column that is missing.
3. Run `npm run db:sync-users` to give an account to each student and faculty member. It never changes existing accounts. Create the first super user directly in `lms.users`.
4. Sign in as the super user and open **Integration status**. Each system should say "Responding".

Do not run `db:seed` or `db:campus-demo` on the real database: they load fictional people. Both refuse to run if data is already there.

Our tables are described in `prisma/schema.prisma`. After changing it, run `npm run docs:tables` to refresh `database/lms-tables.sql`. Prisma manages the `lms` schema only.

If a team offers an API instead, it serves the endpoints in [`docs/INTEGRATION_CONTRACTS.md`](docs/INTEGRATION_CONTRACTS.md), and you set its mode to `http`. If a system is down or sends something unexpected, only its panels show a message with a retry button.

## Check your work

```
npm run lint
npm run typecheck
npm test
npm run e2e
npm run build
```

The end-to-end tests start their own server on port 3200 with their own data. To run them on PostgreSQL, set `E2E_DATABASE_URL` to a test database that was just filled. `TEST_DATABASE_URL` does the same for `npm test`. Both change the data in it. The first time, run `npx playwright install chromium`. `npm run screenshots` retakes the pictures in `docs/screenshots/`.

## Deploy

```
npm run build
npm start
```

Set `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL` and the Google variables. Run `npm run db:push` once against the new database. Without `DATABASE_URL`, a production server refuses to start serving data.

## More

- [`docs/PLAN.md`](docs/PLAN.md): phases, decisions to confirm, and what is needed before going live
- [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md): folder layout and conventions

## Images

| File | Source |
|---|---|
| `public/brand/nitt-logo.png`, `src/app/icon.png` | Official emblem, from nitt.edu |
| `src/assets/administrative-building.jpg` | nitt.edu |
| `src/assets/old-library.jpg` | [Old library at NIT Trichy](https://commons.wikimedia.org/wiki/File:Old_library_at_NIT_Trichy.jpg) by fakepunju, resized, [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0) |

The emblem and the nitt.edu photograph belong to the institute. Get its approval before going live. To change the emblem everywhere, replace the two emblem files.
