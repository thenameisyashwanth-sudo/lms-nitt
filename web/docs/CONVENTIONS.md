# Conventions

An integration hub for NIT Tiruchirappalli: one sign-in, one dashboard per role. Students, courses, timetables and PhD milestones come from the common database, which other teams fill. We have no access to MIS data, so those screens open the MIS website. We own the shell and a few modules: learning materials, attendance drafts, faculty attendance by CRs, the academic calendar, notifications, activity log, users and settings, plus the decisions made here: guide allotments, moved working days, changes to single classes and timetable approvals.

## How we work

- Commit after each working step using Conventional Commits messages. Work on a feature branch, never on `main`.
- When using a default for an open question, mark it `// TODO(confirm)` and keep going.
- At phase end run `npm run lint`, `npm run typecheck`, `npm test`, `npm run e2e` and `npm run build`.
- At phase end run `npm run screenshots` (1440px and 390px), look at the pictures and fix layout problems.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with demo login and mock systems |
| `npm test` | Unit and contract tests (Vitest) |
| `npm run e2e` | Playwright tests on their own server (port 3200) with fresh data |
| `npm run screenshots` | Retakes `docs/screenshots/` |
| `npm run docs:contracts` | Regenerates the documents and the SQL template for other teams |
| `npm run docs:tables` | Regenerates `database/lms-tables.sql` after a Prisma schema change |
| `npm run db:local`, `npm run db:stop` | Start and stop a PostgreSQL for this project, filled with demo data |
| `npm run db:check` | Checks the `campus` views against what the LMS reads |
| `npm run db:sync-users` | Adds LMS accounts for people in the common database |
| `npm run db:push`, `npm run db:seed` | Create the tables, load demo data into an empty database |

## Stack

Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript strict, Tailwind 4, shadcn/ui on Radix, Auth.js 5, Prisma 7 with PostgreSQL, Zod, TanStack Table 9, react-hook-form, @react-pdf/renderer, SheetJS (writing only), Papa Parse, Vitest, Playwright.

## Layout

- `src/app/(app)/` pages behind sign-in. `src/app/actions/` server actions. `src/app/api/` downloads and search.
- `src/lib/permissions.ts` the role matrix. The only place that decides who can do what.
- `src/lib/session.ts` the signed-in viewer, page guards, their courses.
- `src/lib/integrations/` adapters for other teams' systems, each with `types`, `mock`, `database` and `http`. `campus/contract.ts` lists every view we read. MIS has `portal` instead of `database`.
- `src/lib/store/` our own data: PostgreSQL, or JSON files in `.data/` during development.
- `src/lib/services/` rules shared by pages and actions. `src/lib/exports/` PDF, Excel, CSV and image reports.
- `src/components/ui/` shadcn. `src/components/lms/` our building blocks. `src/components/shell/` sidebar and top bar.

## Conventions

- Every page starts with `requireAccess(module)` or `requireViewer()`. Every server action does the same, then validates with Zod, checks ownership, writes, and calls `logActivity`. Hiding a button is not access control.
- Never call another team's system directly. Use `campus`, `timetable`, `phd` or `mis` from `@/lib/integrations`, inside `attempt()` or `IntegratedPanel`, so an outage breaks one panel only. Label the data with its source.
- We write only to the `lms` schema. Never write to `campus` or to another team's tables. A new column we need from others goes into `campus/contract.ts` first, then run `npm run docs:contracts`.
- Actions return `ActionResult` (`ok()` or `fail()`). Client components run them with `useAction()`.
- Dates go through `src/lib/dates.ts` (DD MMM YYYY, IST). "Now" comes from `src/lib/clock.ts`, never `new Date()`.
- Attendance screens always show the "Draft — official attendance is recorded in MIS" note.
- Colours come from tokens in `globals.css`. Maroon (`primary`) is the only colour for actions and for the page you are on, brass is only for "now" and things that need attention, and every other surface is a neutral grey. No blue. Dark mode is black. One typeface everywhere: Source Sans 3, self-hosted. Text is near black; `muted-foreground` is for secondary lines and stays dark. The sidebar is maroon in light mode and uses the `sidebar-*` tokens; soft maroon fills on the page use `tint`. Boxes use `Panel`, which carries the shadow; photographs use `shadow-photo` and `vignette`. The emblem is `public/brand/nitt-logo.png`: never redraw it.
- Text is plain and in sentence case. Say what happened and what to do next.
- Parse uploaded spreadsheets with Papa Parse only. SheetJS 0.18.5 has known problems when reading files.
