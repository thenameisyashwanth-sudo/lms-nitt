# LMS-NITT development log

## 2026-12-14 — Access controls and regression checks

- Restricted delegation of privileged permissions, checked academic appointments, protected scholar lookups and scoped audit records, and tightened office account access to LMS routes. Preserved literal wildcard escaping in student searches after checking PostgreSQL behaviour.
- Updated keyboard navigation, role and delegation forms, doctoral notifications, dashboard requests, loading states and record labels. Added development-only fictional student portraits.
- Deployed migrations and seeded an isolated schema. Server typecheck, server and client builds, and all 71 integration tests across ten suites passed. Chrome checks covered role defaults, delegation selections, doctoral dashboard requests and the Director command palette. Compose YAML parsed locally. Docker CLI was unavailable.

## 14 December 2026 — Student lookup

Director and Registrar search cards and history now show the profile photo when available, with a labelled initials fallback. Extended student-records tests for identical names, distinct roll numbers and record selection. Server typecheck, client build and all three student-records tests passed in isolation. Checked both logins in Chrome across desktop and mobile widths using a simulated image for the photo check.

## 2026-12-14 — Director and Registrar student record lookup

- Reviewed NIT Tiruchirappalli's published Director and Registrar responsibilities and Transcript Section guidance. They do not establish blanket LMS access. Both local office roles use the same provisional read-only view. Production access is disabled pending approval.
- Updated Prisma schema and migration, role permissions, account scope validation and local provisioning in `server/prisma/demo-offices.ts`. Created separate local accounts. Both now use the shared development password. Kept addresses in a separate relation to avoid exposing them via normal student profile queries.
- Added `studentRecords.routes.ts`, `StudentRecords.tsx`, login, home, navigation, role labels and types. Search covers names, roll numbers, email, departments, programmes and courses. Record access includes available contact information, enrolments, published results, projects and doctoral history. Issued PDFs are separate from LMS marks. Updated Compose, environment example and README.
- Ran Prisma generation, deployment, local demo provisioning, server typecheck, both builds and integration tests. All 70 tests in ten suites passed, including `student-records.test.ts` for access, revocation, confidentiality, audit and PDF retrieval. Chrome checked Director at 1366×768 and Registrar at 390×844. Removed temporary QA resources. No live MIS connection, addresses or official PDFs were supplied.

## 2026-12-13 — Cross-role acceptance testing

- Used two temporary local PostgreSQL schemas, one for acceptance and one for regression. Ran Prisma deploy and seed once per schema. Used temporary Playwright Core and Chrome against isolated API and Vite servers. Removed the schemas, servers, automation directory and nine test material files after verification.
- Browser checks covered sign-in, navigation, notifications and sign-out for Admin, Dean, HoD, Faculty, UG, a temporary M.Tech. student and both Ph.D. scholars. Checked HoD role switching, PG download and profile persistence, CSV and iCalendar downloads, account creation and a new student's profile.
- Used authenticated HTTP requests for the connected CSPC51 workflow. The Dean created an offering with faculty and two enrolments. The HoD submitted and approved a schedule, the Dean published it, and Faculty uploaded notes and entered marks. Draft scores remained hidden. Verified locking, approval, publication, correction from 14 to 16 with the other student's 18 unchanged, unrelated scholar isolation and denied actions. Checked project results, viva and seminar confidentiality, publication and notification read state.
- Fixed three client issues in `client/src/pages/`. `TimetablePage.tsx` no longer defaults institute views to Architecture. Verified all departments, ECE and CSE, required draft department and successful creation. `ReportsPage.tsx` waits for the selected report before printing or exporting. Delayed responses produced the correct institute, department and system filenames. `AdminUsersPage.tsx` clears stale programmes on department changes in creation and editing. Verified creation required a fresh choice and the new login showed B.Tech. CSE. Cross-department choices remain available.
- Passed `npm --prefix server test` (67/67 across nine suites), server typecheck, server build, client build and `git diff --check`. Vite warned about the main chunk size and Git reported an existing line-ending warning. These were local tests without live institutional email delivery or production infrastructure.

## 2026-12-12 — Institutional interface and browser verification

- In `client/src/index.css`, `components/layout/AppShell.tsx` and `components/ui/{button,card,dialog,input,skeleton}.tsx`, aligned the portal with the navy and slate palette, refined spacing, keyboard focus, dialog sizing and pagination. Kept the existing login design.
- In `pages/AcademicDataPage.tsx`, added result counts, filter reset, expandable shared course entries and offering lookup feedback. The catalogue remains separate from running classes.
- In `pages/DashboardPage.tsx` and `pages/ResearchRecord.tsx`, balanced summary columns, wrapped panel headings and visualized recorded course completion separately from eligibility. No academic rules or API changes.
- Chrome revealed translucent messages over mobile content. Updated `context/ToastContext.tsx` and verified an opaque dark background and dismissal at 390 px.
- Used temporary Playwright Core with Chrome at 1366×768, 768×1024 and 390×844 in both themes. Checked dashboard and module navigation across Admin, Dean, HoD, Faculty, undergraduate and doctoral logins. No persistent page overflow found. No distinct postgraduate demo account was available. Fresh sessions returned the expected 401 on initial refresh before sign-in.
- Exercised combined programme, year, category, semester and text filters (four matches), HSIR11 expansion, empty results, reset, next page, offering creation search and edit dialog, notifications, mobile profile navigation and keyboard dismissal. No form submissions changing academic records.
- Ran `npm --prefix server run typecheck`, `npm --prefix server run build`, `npm --prefix client run build` and `npm --prefix server test`. All passed, including 67 tests in nine suites. Rebuilt the client after the toast fix. Used one disposable schema with deploy and seed for test isolation, then removed it, its temporary materials and the browser tooling. No development database reseed. Browser sign-ins create normal sessions and audit events.

## 2026-12-12 — Curriculum and Ph.D. LMS regression verification

Reviewed all nine integration suites. Retained 63 existing cases and added four. No application, schema, seed or permission changes were needed in this pass.

### Test changes

- `server/tests/phase1-rbac.test.ts` adds catalogue totals and programme ownership checks, plus combined filters with pagination and an empty page. Restore the student phone after the profile audit check.
- `server/tests/phd-lms-lifecycle.test.ts` adds Dean seminar publication and isolation checks, plus invalid committee roles, denied mutations and missing records. Extended checks for profile readback, coursework changes, audit records, notification recipients and enrolled resources.
- `server/tests/v1-hardening.test.ts` checks committee role changes on one membership.
- `server/tests/phase5-projects-phd.test.ts` restores the prior viva and cleans up test notifications.
- `server/tests/phase3-timetable.test.ts` restores withdrawal details as well as publication status. A database comparison after the first run exposed stale withdrawal metadata.
- Updated `README.md` and `AUDIT_WORKLIST.md` with catalogue figures, test guidance and the three pending institutional confirmations. Kept the existing active committee member or Dean rule for both evaluations and progress reviews.

### Verification

Used a fresh local PostgreSQL schema for migrations, seed and integration tests. Reused the existing curriculum manifest. No workbook rebuild or repeat source reconciliation.

| Command | Result |
| --- | --- |
| `npm --prefix server run prisma:deploy` | Seven migrations applied |
| `npm --prefix server run prisma:seed` | Ran twice successfully |
| `npm --prefix server run typecheck` | Passed |
| `npm --prefix server run build` | Passed |
| `npm --prefix client run build` | Passed, 2,144 modules |
| `npm --prefix server test` | Both runs passed 67/67 across nine suites. Final run took 72.47 seconds |
| `git diff --check` | Passed with a line-ending warning for server/vitest.config.ts |

Compared counts and sorted fingerprints of IDs, relationships and selected academic fields across 41 application tables. Both seeds matched, including 15 departments, 12 programmes, 1,191 courses (1,186 imported and five demo), 1,306 entries, five offerings, four enrolments and seven accounts. This comparison excludes changing timestamps and credential hashes.

After the rerun only audit logs, material access logs, refresh sessions and report exports differed from seed. Removed the disposable schema and its four material files. Confirmed the schema was absent, the development schema fingerprints matched the initial snapshot and the original storage filenames were unchanged.

### 15 December 2026 - Timetable review and publication

- Dean drafts go to the department HoD for review. An independent Dean with a valid approval delegation can cover that review. When HoD proposals are enabled, the department submits to the Dean for review. The Dean publishes after approval. Creators and submitters cannot review their own drafts.
- Faculty confirmation pending. Direct Dean review of HoD proposals is a proposed exception to SPEC Table C, which normally requires delegated authority for Dean approval.
- Migration 20261215000100_timetable_cohorts preserves historical department-wide schedules. New schedules can target a programme, batch and section within a semester and department. Publishing withdraws only the matching version. A title alone never sets the scope.
- Timetable routes, conflict checks, reports, dashboard counts, draft forms, notifications and approval labels updated. Active enrolments determine programme matches. Empty offerings use explicit degree prefixes when available. Generic unassigned batches still require coordinator verification.
- Phase 3 integration coverage includes independent review, rejection, resubmission and replacement of a programme schedule alongside a department schedule. Checked the CSE batch picker in Chrome as Dean and HoD.

### 15 December 2026 - Revised timetable authority confirmed by faculty

This supersedes the earlier two-path proposal. Only the department HoD drafts and submits. The Dean approves or returns the submission. Only the department HoD publishes. The Dean retains withdrawal and change-request review. The existing drafting switch can pause submissions.

- Updated SPEC Table C and section 4.2, README, permissions, delegation restrictions, timetable API, dashboard and reports, timetable controls, admin settings copy and demo fixtures.
- Applied 20261215000200_hod_timetable_publication with prisma:deploy to the isolated test schema and local development database. Historical published records retain their original actors. Earlier Dean drafts are reference-only.
- Revised phase3-timetable.test.ts to verify office boundaries, independent review, notification recipients, publication actors, revision and cross-department concurrency. Server typecheck, both builds and server tests passed (74/74 in ten suites). Chrome verified CSE 304 review controls for Dean and HoD and the read-only CSE Phd draft. No live decision was submitted.

### 15 December 2026 - Direct learning material publication

- Updated materials.routes.ts and LearningMaterialsPage.tsx. New uploads by assigned instructors publish in one step. Existing drafts and unpublished files stay private. Old clients explicitly requesting draft storage receive a validation error. Oversight and manual visibility permissions remain unchanged.
- Updated SPEC.md and README.md. Extended phase2-materials.test.ts to check immediate student listing and download, faculty unpublish and republish, and denied Dean and outdated draft submissions.
- Server typecheck, server build, client build and 75 tests across 10 suites passed. Verified the faculty upload dialog in Chrome. Upload tests ran in the isolated QA schema.

### 16 December 2026 — Internal assessment publication

- Added isInternal in schema.prisma and migration 20261216000100_internal_assessments. Ran prisma:generate and prisma:deploy. All 85 local cycle tests were classified without publishing drafts. Updated seed.ts and demo-departments.ts to preserve publication on reseed.
- Updated assessments.routes.ts, AssessmentsPage.tsx, types/lms.ts, SPEC.md and README.md. Assigned faculty publish saved internal marks directly. Publication locks the component. End-semester approvals and corrections remain separate.
- Extended phase4-assessments.test.ts for cycle tests, assignments and quizzes, including concurrent publication, access checks, notifications and audit records. Server typecheck, server build, client build and all 10 integration suites passed in local verification. Chrome confirmed the faculty action and its absence for HoD and Dean without publishing demo marks.

### 16 December 2026 — Doctoral committee formation

- Added DoctoralPanel in schema.prisma and migration 20261216000200_doctoral_panels. Generated the Prisma client and applied the migration locally and in the separate QA schema.
- doctoralPanel.ts and projectsPhd.routes.ts now support HoD guide assignment, direct supervisor submission, a read-only HoD copy, Dean return or selection, and atomic five-member appointments. Existing multi-member records remain intact. Legacy direct maintenance is limited to the Dean for older committees with evaluation history and no panel record.
- Updated DoctoralPanel.tsx, ProjectsPhdPage.tsx, AppShell.tsx, lms.ts, SPEC.md and README.md. Added panelFixture.ts and doctoral-panel.test.ts and updated v1-hardening.test.ts. Other departments are available for allied nominations, with suitability determined by the guide and Dean.
- Server typecheck and build, client build and all 80 tests across 11 suites passed. Chrome on the isolated QA schema verified HoD assignment, mobile guide submission, HoD copy, Dean selection, five-member scholar view and appointed member access. No live committee was submitted.

### 16 December 2026 — Cross-role verification

- Checked direct internal publication through Chrome using a temporary CS302 cycle test. Two saved drafts remained private, the instructor released them without approval and the student saw 17/20. Also verified direct material publication, HoD drafting versus Dean review controls, and doctoral committee formation. Temporary QA records were removed.
- Updated AssessmentsPage, LearningMaterialsPage, ProjectsPhdPage, DashboardPage, TimetablePage and audit labels in lib/utils. Separated teaching controls from HoD mode, clarified published totals, surfaced pending committee status, corrected doctoral links, labelled inputs and suppressed export controls for empty schedules. End-semester policy unchanged.
- Server typecheck and build, client build, 80 tests across 11 suites and git diff --check passed. Chrome checked 65 account/page combinations at widths 1366 and 390 in both themes. Repeated reloads reached the development refresh limit. Restarted the local API without changing limits and repeated authenticated scans using isolated QA plus local Director and Registrar demo logins.

## 24 December 2026 — LMS scope and handoffs

- Updated client navigation, dashboard, attendance, calendar, timetable, projects, doctoral records, reports and MIS link. Updated API routes, authentication permissions, campusRecords, demo setup and department checks. See README and SPEC for boundaries.
- Replaced tests of withdrawn local workflows with checks for denied operations and the current handoffs. Added previous-term timetable/export coverage, return after approval, and HoD-only guide lookup. Earlier test totals are not directly comparable.
- Disposable local PostgreSQL schemas only. npm --prefix server run typecheck, npm --prefix server run build and npm --prefix client run build passed (Vite chunk-size warning). npm --prefix server test passed 84/84 across 13 suites. node --import tsx prisma/verify-departments.ts checked 108 logins in ten departments.
- Browser walkthrough covered 70 page visits across eight representative accounts, notifications, sign-out, role switching and request dialogs. No live MIS session or external system tested. Final guide lookup restrictions and schedule label checked in code/build and API suite after walkthrough.

## 25 December 2026 — Current semester results

MisPage and the mis-results/current route display published sample marks for the active student and current term only. Staff retain the MIS link while approval for staff access is pending. Production never serves sample scores. Updated dashboard and navigation labels. Server typecheck, both builds and three targeted MIS tests passed. Checked six primary logins in Chrome at desktop and mobile widths.

## 25 December 2026 — Read-only research information

Removed local Ph.D. management routes and controls, retired review calendar entries, notifications and evaluation totals. Scoped profiles show registration, guides and committee details. The sample 2025 intake uses an illustrative completion date pending the common database. UG/PG project supervision is unchanged. Updated API tests, including no local guide appointment and no published review feed. Both builds passed. npm --prefix server test passed 87 tests across 14 suites in an isolated schema. Verified seven browser accounts, committee switching, mobile width and department search. Final internship report deferred.

### 25 December 2026 - Published timetable access
- Retired local timetable editing, review, publication, room management and change requests. Updated role permissions, dashboards, reports, notifications and timetable views. Published schedule data still comes from local samples. HoDs retain full working-day moves.
- Replaced obsolete management tests with denial checks and checked student and faculty notifications after a move. Server typecheck and both builds passed. Server tests passed 83/83 across 14 files. demo:setup verified 108 logins across ten departments. Browser checks covered seven accounts, including two scholars.
- PostgreSQL reported disk exhaustion on C during the rerun. Used a temporary PostgreSQL 18 instance on D for the successful final run and removed it afterwards. Free space on the development machine before a demo.
