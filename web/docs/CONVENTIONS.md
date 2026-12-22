# Conventions

An integration hub for NIT Tiruchirappalli: one sign-in, one dashboard per role. MIS, the Timetable system and the PhD system belong to other teams. We own the shell and a few modules: learning materials, attendance drafts, faculty attendance by CRs, the academic calendar, notifications, activity log, users and settings.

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
| `npm run docs:contracts` | Regenerates `docs/INTEGRATION_CONTRACTS.md` |
| `npm run db:push`, `npm run db:seed` | Create the tables, load demo data into an empty database |

## Stack

Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript strict, Tailwind 4, shadcn/ui on Radix, Auth.js 5, Prisma 7 with PostgreSQL, Zod, TanStack Table 9, react-hook-form, @react-pdf/renderer, SheetJS (writing only), Papa Parse, Vitest, Playwright.

## Layout

- `src/app/(app)/` pages behind sign-in. `src/app/actions/` server actions. `src/app/api/` downloads and search.
- `src/lib/permissions.ts` the role matrix. The only place that decides who can do what.
- `src/lib/session.ts` the signed-in viewer, page guards, their courses.
- `src/lib/integrations/` adapters for other teams' systems, each with `types`, `mock` and `http`.
- `src/lib/store/` our own data: PostgreSQL, or JSON files in `.data/` during development.
- `src/lib/services/` rules shared by pages and actions. `src/lib/exports/` PDF, Excel, CSV and image reports.
- `src/components/ui/` shadcn. `src/components/lms/` our building blocks. `src/components/shell/` sidebar and top bar.

## Conventions

- Every page starts with `requireAccess(module)` or `requireViewer()`. Every server action does the same, then validates with Zod, checks ownership, writes, and calls `logActivity`. Hiding a button is not access control.
- Never call another team's system directly. Use `mis`, `timetable` or `phd` from `@/lib/integrations`, inside `attempt()` or `IntegratedPanel`, so an outage breaks one panel only. Label the data with its source.
- Actions return `ActionResult` (`ok()` or `fail()`). Client components run them with `useAction()`.
- Dates go through `src/lib/dates.ts` (DD MMM YYYY, IST). "Now" comes from `src/lib/clock.ts`, never `new Date()`.
- Attendance screens always show the "Draft — official attendance is recorded in MIS" note.
- Colours come from tokens in `globals.css`. Brass is only for "now" and things that need attention. Never draw or invent a logo.
- Text is plain and in sentence case. Say what happened and what to do next.
- Parse uploaded spreadsheets with Papa Parse only. SheetJS 0.18.5 has known problems when reading files.
