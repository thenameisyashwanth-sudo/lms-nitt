## Current LMS responsibilities (24 December 2026)

The React client and Express API use PostgreSQL. The common records in `server/src/services/campusRecords.ts` are local sample projections. The institute schema, credentials and live interfaces are pending. A stored decision is not a message sent to an external system.

| Area | Current responsibility |
| --- | --- |
| Identity | Admin manages accounts and appointments. The selected appointment limits the dashboard, reports, activity and data access. Director and Registrar logins remain disabled. |
| Courses | The 2025 catalogue separates 1,186 courses from 1,306 programme entries. Teaching and class lists use offerings and enrolments. |
| Materials | Assigned faculty uploads publish directly to enrolled students. Versioning and withdrawal remain available. |
| Attendance | Faculty select date and time and save present/absent drafts. Students see only their entries. Department HoDs have read-only access. No CR workflow. MIS holds the official register. |
| Results | Students and scholars see their own published current-term sample marks in development and tests. Production uses the Student MIS link until live integration. Local marks entry remains disabled. |
| Timetable | The Timetable team manages and publishes schedules. LMS displays sample published data by role and supports exports. Only the department HoD can move an entire working day locally. |
| Calendar | Dean Academics manages events and holidays. Other users see events for their scope. |
| Projects and Ph.D. | The HoD assigns UG/PG project guides only. The Ph.D. system owns doctoral guide and co-guide allotment, committees and research workflows. The LMS displays scoped registration, supervision, committee and timeline data from local samples pending common database access. No research stages, prescribed courses or evaluations are provided. |

## Historical worklist

The following notes describe earlier versions. The current responsibilities above take precedence where workflows changed. Legacy routes, tables and permission names may still exist for compatibility.

# LMS audit worklist

The original requested items below are retained for traceability. They describe the initial findings. Completion is recorded separately here.

## Implementation record

- Implemented student enrolment isolation, including search and explicit filters, and reused enrolment visibility for student directory queries. Added a same-department regression.
- Narrowed faculty directory and timetable offering and faculty queries. Field-level disclosure and delegated timetable cases require further verification.
- Fixed delegation list search composition and canonicalized permission aliases at write and context load. Batch 2A below adds grantor and resource checks for new delegations.
- Cleared cached queries on explicit login, logout and appointment changes. Concurrent refresh and account transitions still need testing.
- Shared CSV escaping across three route modules and changed audit IP collection to use Express proxy handling.
- Added delegation search, selected the active timetable semester by default, replaced the draft back icon and corrected the export-history description.
- Rebalanced profile sections, moved readable grouped account permissions to portal settings, simplified personal activity labels and identifying details, and removed the Admin schedule card.
- Verification of the initial backend changes: all 32 integration tests passed in an isolated PostgreSQL schema.
- All other items below remain open pending implementation, policy resolution or verification.

### Batch 2A

- Added an authorizing-officer selector and required an active direct assignment covering each new grant. Checked resource existence, blocked self-grants and the six listed governance permissions, and restricted recording/revocation to institute management scope.
- Missing resource scopes return 404. Course and programme edits validate both departments, and the write checks that the source department still matches.
- Limited institute-wide audit access to institute grants, constrained delegated academic audit reads by department, reduced faculty directory fields, handled authentication lookup errors and removed Prisma metadata from client errors.
- Server typecheck and client production build passed. Six integration suites passed (35 tests) on an isolated PostgreSQL schema. New coverage includes denied delegation cases, an allowed named grantor, unresolved course scope, directory field disclosure and empty roster grants. Existing delegation rows were not retroactively revoked. Follow-up integration tests cover direct course and programme transfer attempts and scoped academic audit searches. Both passed.

### Batch 2B

- Timetable publication now serializes by semester, rechecks approval, withdraws superseded departmental publications and recomputes conflicts before commit. Entry edits check the offering department and semester. Closed change requests reject further decisions. Conflict detection handles unlabelled batches in the same section, department and term.
- Calendar exports escape event text and include the Asia/Kolkata time zone. Regression coverage includes a term starting at local midnight when the UTC date is still the previous day.
- Assessment changes serialize allocation of component weights and check recorded marks before reducing the maximum. Mark entry, approval and publication recheck the applicable state inside their transactions. Project reviews use a 100-point scale. Published reviews and Ph.D. evaluations reject subsequent edits. Review panels and committee access require active academic roles.
- Department, programme, course, offering, enrolment, profile, user, delegation and portal settings mutations now commit their audit entries in the same transaction.
- Production startup validates JWT secrets. Refresh cookies rotate against stored session hashes, with replay and logout revocation. Password changes and account deactivation revoke refresh sessions. Uploads stage to disk after checking the offering or material permission and verify supported binary signatures before storage. Downloads include UTF-8 filenames. Avatar URLs accept HTTP and HTTPS.
- Verification: server typecheck and client production build passed. All 40 tests in six integration suites passed in an isolated, freshly migrated and seeded PostgreSQL schema, including competing publishes and simultaneous weight allocations. The refresh-session migration was also applied to the local development database. Existing users must sign in again when a pre-migration session next needs refreshing.

### Batch 3

- Added role-scoped backend academic visibility (`server/src/services/academicScope.ts`) across `/departments`, `/programmes`, `/courses`, and `/course-offerings` (strictly scoping Students to own department/programme/enrolments, Faculty to own department without headcounts and assigned courses only, and HoDs to assigned department only). Hid `/academic-data` from Student/Faculty UI (`canAccessAcademics`), guarded `/academic-data` and `/projects-phd` in `ProtectedRoute`, and replaced capped `limit=50/100` dropdown lookups with `fetchAllPages()`.
- Aligned `/api/v1/dashboard/summary` and `DashboardPage.tsx`: stripped class schedules from Admin responses (replaced with `systemSummary`), added role-specific 4-card metrics for all 5 roles including Faculty and Student, replaced raw HoD/Dean schedule dumps with a `Timetable Governance` card (preserving personal teaching schedule only when dual-hatted faculty classes exist), and restyled `Enrolled Courses`, `Assigned Courses`, and `Ph.D. Scholars` as padded sub-cards.
- Added semester filtering (`?semesterId=`) and unique user counts to `/api/v1/reports/administrative` and `ReportsPage.tsx`, added optional `semesterId`/`departmentId` filtering to `GET /api/v1/materials`, updated timetable export `reportType` (`TIMETABLE_STUDENT` / `TIMETABLE_FACULTY` / `TIMETABLE_DEPARTMENT` / `TIMETABLE_INSTITUTE`) so Student `.ics`/CSV exports no longer display as `Course Instructor`, and formatted `reportType` labels in Recent Exports History.
- Updated `TimetablePage.tsx` (department default for Dean/Admin, official print letterhead, and `@media print` `.dark` CSS variable resets in `client/src/index.css`), and added cascading Department + Semester selectors, course context banners, CSV bulk marks import, and `dirtyMarks` refetch/navigation guards to `AssessmentsPage.tsx` and `LearningMaterialsPage.tsx`.
- Unified active-appointment permission checks across `AuthContext`, `AppShell`, `CommandPalette`, and `ProtectedRoute`; synced silent `refreshAccessToken()` updates with an `authEpoch` guard in `api.ts`; added root `ErrorBoundary`, keyboard navigation in `CommandPalette`, `Escape` handling on notifications drawer, `htmlFor`/`id` label pairs, self-service `POST /api/v1/profile/change-password`, Admin Edit/Reset Password & Reactivate User controls, `?from`/`?to` audit-log date filters, and `POST /api/v1/enrolments/bulk` CSV roll-number import.
### Batch 3 review and Batch 4

- Audit-only delegations no longer grant academic catalogue governance. Departmental counts, project grading after appointment changes, and competing HoD decisions were reviewed. The grading route requires a current academic appointment for supervisor and panel authority, and HoD review claims a submitted draft atomically.
- Restricted system export history to the caller's exports and technical reports. Removed the preset password in the admin account creation form, restricted demo shortcuts to development builds, and removed duplicate refresh handling that could clear a newly signed-in session. Bulk marks import rejects invalid values, repeated rows and unknown roll numbers before modifying the grid.
- Replaced per-department reporting round trips with a parameterized SQL query. Authentication scope labels now load by resource type. Added query indexes, unique timetable versions, and unique active appointments. The migration succeeded on both a fresh database schema and the local development database.
- Route splitting and dependency cleanup brought the largest minified client chunk below 500 kB. The API health endpoint checks PostgreSQL. Compose persists the materials volume, requires secrets, and uses the same-origin API. Production builds exclude local environment files.
- Added an idempotent administrator bootstrap and GitHub Actions checks. Bootstrap passed twice against the same disposable schema. A combined database and file restore reproduced the stored SHA-256 for all four seeded material versions. The deployment guide includes duplicate checks before migration and recovery instructions.
- Final verification: server typecheck passed, all 44 integration tests across seven suites passed on a freshly seeded schema, and the client production build passed with a 371 kB largest chunk. The production bundle was checked for the demo password.
- Headless Chrome acceptance covered dashboard sign-in, dark mode and timetable print rendering for Student, Faculty, HoD, Dean and Admin, plus a Ph.D. scholar. Compose configuration was validated with the standalone Compose CLI. Production container startup and a hosted CI run remain unverified.

### 2025 curriculum and Ph.D. LMS regression review

- [x] Verified 10 undergraduate and Architecture programmes, five supporting departments, 1,186 imported courses, 1,306 curriculum entries and the five demo offerings. Two consecutive seeds preserved counts and relationships.
- [x] Verified coursework visibility, committee access, confidential drafts, publication and concurrent NPTEL limits. See [development log](DEVELOPMENT_LOG.md) for the nine-suite run.

Pending institutional confirmation

- [ ] Confirm the admission classification and funding mode for the demo scholar.
- [ ] Confirm which courses and credits qualify for doctoral coursework and how validated grades and admission route determine CGPA eligibility.
- [ ] Confirm whether an HoD joining a committee through self-appointment needs Dean approval.

## Original checklist

## PART 1 — Full Codebase Technical Audit Findings

### A. Critical Security & RBAC Fixes
1. **Student Department-Wide Enrolment Leak (`GET /api/v1/enrolments`)**
   - `ROLE_PERMISSIONS_MAP.STUDENT` includes `'enrolment:view'` (`server/src/rbac/permissions.ts:321`) and students are assigned `ScopeType.DEPARTMENT` (`server/prisma/seed.ts:577-588`).
   - In `server/src/routes/enrolments.routes.ts:43-66`, `getAuthorizedDepartments(auth, 'enrolment:view')` returns the student's department ID, allowing any student (UG/PG/Ph.D.) to enumerate all students' enrolments, roll numbers, and sections across their entire department.
   - **Fix:** Restrict `STUDENT` callers strictly to `studentId === auth.user.studentProfile.id`; exclude `STUDENT` assignments from department-wide enrolment scopes.

2. **Directory & Timetable Metadata PII Leaks**
   - `GET /api/v1/directory/faculty` (`server/src/routes/directory.routes.ts:67-102`) lets any user with `course_offering:view` (including `STUDENT`) list all faculty institute-wide (`email`, `employeeCode`, `designation`, `isActive`).
   - `GET /api/v1/directory/students` (`server/src/routes/directory.routes.ts:10-43`) checks un-scoped `permissionSet` and pulls `DEPARTMENT` assignments without verifying permission ownership.
   - `GET /api/v1/timetables/meta` (`server/src/routes/timetables.routes.ts:383-452`) only uses `authenticate` (no permission/role check) and exposes all `courseOfferings` and `facultyList` institute-wide.
   - **Fix:** Scope `/directory/*` and `/timetables/meta` strictly to authorized roles/departments/offerings.

3. **Delegation Authorization Bypass, Alias Mismatch & Escalation**
   - `GET /api/v1/delegations` (`server/src/routes/delegations.routes.ts:33-52`): Non-admin ownership `{ OR: [...] }` and `?search=` `{ OR: [...] }` are sibling keys on the same `where` object; supplying `?search=` overwrites the ownership restriction.
   - `POST /api/v1/delegations` (`server/src/routes/delegations.routes.ts:84-119`): Validates `resolveCanonicalPermissionCode(input.permissionCode)` but stores the raw alias string, while `server/src/middleware/auth.middleware.ts:123-125, 247, 373` matches `delegation.permissionCode` verbatim—so aliased delegations silently fail.
   - `POST /api/v1/delegations`: Allows setting arbitrary `delegatorId`, self-delegation, unvalidated `scopeId`, and delegating privileged permissions (`role:assign`, `delegation:manage`, `marks:publish`, etc.) without verifying the delegator holds them in that scope.

4. **Fail-Open `resolveScope` & Un-Scoped `permissionSet` Escalation**
   - `server/src/middleware/auth.middleware.ts:286-295`: When a route's `resolveScope` returns `null` (e.g., non-existent ID on `PATCH /programmes/:id`, `PATCH /courses/:id`, `POST/PATCH /course-offerings`, `POST/PATCH /enrolments`), `requiredScopes` stays `null` and `authorize` matches any scope instead of failing closed. Also `PATCH /programmes/:id` and `PATCH /courses/:id` allow changing `departmentId` without validating authority in the target department.
   - `loadAuthContext` (`auth.middleware.ts:117-125`) flattens all scoped permissions into a scope-less `permissionSet`. Routes checking `permissionSet.has(...)` directly (`auditLogs.routes.ts:42-79`, `directory.routes.ts:17-20`, `delegations.routes.ts:31`) let a department-scoped delegation escalate to institute scope.

5. **JWT Secrets, Refresh Token Replay & Auth Hardening**
   - `server/src/config/env.ts:22-36`: `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` have hardcoded `.default(...)` dev secrets even in `production`, and `COOKIE_SECURE` defaults to `false`. Fail fast in `NODE_ENV=production` if secrets are unset/weak/identical, and default `COOKIE_SECURE=true`.
   - `server/src/routes/auth.routes.ts:40-50, 171-192, 235-315`: Refresh tokens are stateless with no DB session/token-family revocation (replay possible after rotation/logout/password reset/role revocation); `jwt.verify` omits `algorithms: ['HS256']`; `clearCookie` omits cookie attributes; disabled accounts return `403` before `bcrypt.compare` and unknown emails skip `bcrypt.compare` (enumeration/timing side-channel).

6. **File Uploads, Download Headers, CSV/`.ics` Injection & Validation**
   - `server/src/lib/materialStorage.ts:45-129`: Uses `multer.memoryStorage()` before route authorization (any authenticated user can buffer up to `max_material_upload_mb` / 500 MB in heap before getting `403`), relies on synchronous `fs.writeFileSync`, and does not verify file magic bytes (`%PDF-`, `PK\x03\x04`, PNG/JPEG).
   - `Content-Disposition` (`materialStorage.ts:50`, `materials.routes.ts:1171-1173`): Needs RFC 5987 `filename*=UTF-8''...` and sanitization of `\`, `;`, and control chars (non-Latin-1 filenames currently throw `ERR_INVALID_CHAR` on download).
   - CSV formula injection: `csvEscape` in `reports.routes.ts:39-44`, `timetables.routes.ts:348-353`, and `assessments.routes.ts:171-176` must neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r`.
   - `.ics` export (`timetables.routes.ts:363-370, 1693-1727`): Escape newlines/commas/semicolons, avoid `getUTC*` date shifts on `semester.startDate`, and include `VTIMEZONE` for `Asia/Kolkata`.
   - `server/src/services/audit.service.ts:56-60`: Use `req.ip` (respecting `TRUST_PROXY`) instead of trusting `x-forwarded-for` unconditionally.
   - `profile.routes.ts:16` & `users.routes.ts:48`: Restrict `avatarUrl` to `http:`/`https:` schemes (reject `javascript:`/`data:`).

### B. Concurrency, State Machines & Data Integrity
- **Timetables (`timetables.routes.ts`, `timetableConflict.service.ts`):**
  - `POST /drafts/:id/publish`: Check `status === HOD_APPROVED` atomically inside `$transaction` (`updateMany`), serialize/re-check cross-dept room/faculty conflicts, and automatically mark any prior `PUBLISHED` draft for the same `(semesterId, departmentId)` as `WITHDRAWN` (currently `v1` and `v2` stay `PUBLISHED` simultaneously).
  - `PATCH /drafts/:id/entries/:entryId`: Enforce the same semester/department/entity checks as `POST`.
  - `PATCH /change-requests/:id`: Guard against reversing already `APPROVED`/`REJECTED` requests.
  - `isSameBatch` (`timetableConflict.service.ts:55-70`): Handle `BATCH_CLASH` when `batchLabel` is `null` within the same department/semester/section.
- **Assessments & Marks (`assessments.routes.ts`):**
  - Prevent weightage sum > 100% race under concurrent component creates/edits; block reducing `maxMarks` below existing `DRAFT` marks; lock/re-check `isLocked` and `status: 'DRAFT'` inside `$transaction` in `PUT /components/:componentId/marks`; add status predicates to `updateMany` in `/approve` and `/publish`.
- **Projects & Ph.D. (`projectsPhd.routes.ts`):**
  - Line 630 hardcodes `${input.marks} / 50` in notification while `gradeReviewSchema` (line 39) allows up to `100`.
  - Prevent overwriting/unpublishing already `PUBLISHED` project reviews or Ph.D. evaluations; validate `panelUserIds` against active academic users; verify `isCommitteeMember` (lines 727-730) holds an active `FACULTY` or `HOD` role.
- **Master Data & Middleware:**
  - Wrap mutation + `auditLog` in `$transaction` across `departments`, `programmes`, `courses`, `courseOfferings`, `enrolments`, `users`, `delegations`, `settings`, `profile`.
  - Wrap `loadAuthContext` in `authenticate` (`auth.middleware.ts:174`) in `try/catch` for Express 4; strip raw Prisma `err.meta` from `error.middleware.ts:40-65`.

### C. Performance, Database Indexes & Infrastructure
- Replace `1 + 14*N` N+1 count queries in `reports.routes.ts:97-196` and `resolveScopeLabel` N+1 queries in `auth.routes.ts:62-126`.
- Add missing Prisma indexes (`TimetableEntry.facultyId/courseOfferingId/dayOfWeek`, `TimetableDraft(status, departmentId)` + unique version, `FacultyCourseAssignment.courseOfferingId`, `MarkCorrectionRequest`, `Project.supervisorId` + GIN `panelUserIds`, `PhdScholarCommittee.facultyId`, active `UserRoleAssignment` unique constraint).
- **Docker & Nginx (`docker-compose.yml`, `server/Dockerfile`, `client/Dockerfile`, `client/nginx.conf`):**
  - Add persistent volume for `/app/storage/materials` on `server` (currently lost on container rebuild), add `TRUST_PROXY`, default `VITE_API_URL` to `/api/v1`, remove fallback dev JWT secrets, run `server` container as non-root without devDependencies, add `.dockerignore` in `server/` and `client/` (so `client/.env` with `VITE_SHOW_DEV_ACCOUNTS=true` cannot leak into Docker image).
  - Add `client_max_body_size 105M;`, gzip, asset caching, and security headers to `client/nginx.conf`.
  - Add DB readiness probe (`SELECT 1`) to `/api/v1/health`, untrack `client/tsconfig.tsbuildinfo` (`*.tsbuildinfo` in `.gitignore`), and fix hardcoded `--name init` in `server/package.json:13`.

### D. Frontend Architecture, Auth State & Accessibility
- Add `React.lazy()` + `<Suspense>` route splitting in `client/src/App.tsx` (currently a single ~782 KB JS bundle) and remove 5 unused `@radix-ui/*` dependencies from `client/package.json`.
- Call `queryClient.clear()` on `login`/`logout`/`activeAssignment` switch in `AuthContext.tsx`; unify active-role permission checks across `AppShell`, `ProtectedRoute`, `CommandPalette`, and pages; deduplicate `/auth/refresh` across `AuthContext.tsx` and `api.ts`.
- Add root `ErrorBoundary`, `isError` UI states on all pages, unsaved-changes guard on `AssessmentsPage` marks grid (prevent window-focus refetch from wiping edits), pagination/search on dropdowns currently capped at `limit=50/100`, `htmlFor`/`aria-label`/keyboard-row accessibility, `@media print` `.dark` CSS variable resets, and fix `client/src/index.css:142` hiding tab SVG icons (`.workspace .module-switcher button > svg { display: none; }`).
- Add institutional lifecycle features: self-service Change Password, Forgot/Reset Password, Admin Reset/Edit/Reactivate User, bulk CSV enrolment/marks import, Audit Log date-range filters, Delegations search input (hooked in `AdminUsersPage.tsx:62` but missing input), and GitHub Actions CI.

---

## PART 2 — Specific UI, Scoping & Role Questions Identified During Live QA

Please fix/improve every one of these role-scoping and UX issues discovered while reviewing screenshots of every role:

1. **Students (`student.cse@nitt.edu`) & Ph.D. Scholars (`phd.cse@nitt.edu`) Seeing Full `Academics` Section (`/academic-data`)**
   - Currently, `AppShell.tsx:151-155` shows **Academics** (Departments, Programmes, Years & Semesters, Courses & Offerings, Enrolments) to Students and Ph.D. scholars because `STUDENT` holds `department:view`, `programme:view`, `course:view`, `course_offering:view`, and `enrolment:view` (`permissions.ts:315-321`).
   - Backend `"Limited"` view in `departments.routes.ts` & `programmes.routes.ts` still returns all active departments/programmes across the whole college; `/courses` and `/course-offerings` return the entire college catalog; and `/enrolments` leaks all CSE student enrolments to any CSE student/Ph.D. scholar.
   - **Action needed:** Hide **Academics** (`/academic-data`) from `STUDENT` (UG/PG/Ph.D.) in the UI (their own department/programme is already on **My Profile** and enrolled courses on **Dashboard** / **Materials** / **Timetable** / **Assessments**), enforce strict own-`studentId` scoping on `GET /enrolments`, and restrict/scope `/departments`, `/programmes`, `/courses`, and `/course-offerings` for students.

2. **Faculty (`faculty.cse@nitt.edu`) Seeing Full `Academics` Catalog & College-Wide Dashboard Totals**
   - Faculty currently sees all 3 departments, all programmes, and all 5 courses across `CSE`, `ECE`, and `MCHE` (`CS301`, `CS303`, `EC301`, `ME301`) on **Academics → Courses & Offerings**, even though Dr. M. Brindha is only responsible for `CS302`.
   - On the Faculty Dashboard, the top 4 KPI cards show global college counts (`Departments: 3`, `Programmes: 4`, `Courses & Offerings: 5/5`) from `dashboard.routes.ts:114-117`.
   - **Action needed:** Hide the institute-wide **Academics** master-data page from `FACULTY` (or replace with a strictly scoped *My Courses & Roster* view), scope backend `GET /courses` and `/course-offerings` for `FACULTY` to assigned offerings only, and make the top 4 Dashboard KPI cards role-specific (e.g., *Assigned Courses*, *Enrolled Students*, *Pending Evaluations/Corrections*, *Today's Classes* for Faculty; *Enrolled Courses*, *Available Materials*, *Published Results*, *Today's Classes* for Students).

3. **HoD (`hod.cse@nitt.edu`) Seeing `ECE` & `MCHE` + Other Departments' Student/Faculty Counts in `Academics`**
   - In **Academics → Departments**, `HoD · CSE` sees `ECE` and `MCHE` AND their internal counts (`students · faculty`) because `departments.routes.ts:35-105` and `programmes.routes.ts:41-110` never filter by `getAuthorizedDepartments(...)` and set `fullView = true` whenever `audit:view_department` is present.
   - **Action needed:** Strictly scope `HOD` in `Academics` (Departments, Programmes, Courses & Offerings, Enrolments) to their assigned department (`CSE` only), while keeping `Years & Semesters` institute-wide.
   - *(Note: `Projects & Ph.D.` for HoD is already properly scoped to CSE: CSE projects + panel actions where HoD is on the panel, and CSE Ph.D. scholars with edit access only where HoD is on the doctoral committee vs `Department oversight (read-only)` otherwise.)*

4. **`Assigned Courses` Card Styling on Faculty Dashboard (`DashboardPage.tsx:424-468`)**
   - Because `CardHeader` (`card.tsx:16-23`) has `border-b` and `Assigned Courses` uses `CardContent className="p-0"` with `divide-y` rows at the exact same horizontal padding (`px-5`), the card title (`Assigned Courses`) visually looks like a column/row header of the course list itself.
   - **Action needed:** Restyle **Assigned Courses** (and **Enrolled Courses** / **Ph.D. Scholars**) either as padded nested sub-cards (matching *Today's Schedule*) or as a proper table with explicit column headers (`Course`, `Batch / Term`, `Section`, `Enrolled`).

5. **Faculty `Activity Logs` UX (`auditLogs.routes.ts:94-99`, `SPEC.md:40`)**
   - `SPEC.md` Table A specifies `Own relevant activity` (`audit:view_own`) for `FACULTY` (strictly isolated to Dr. Brindha's own actions, no `SYSTEM` logs). However, showing a sysadmin-style table with `IP Address (::1)` and record UUIDs in the main teaching sidebar feels out of place for Faculty.
   - **Action needed:** Move Faculty's personal activity history into **My Profile** (as a clean `"Recent Account & Teaching Activity"` section without IP/UUID noise) and reserve the main **Activity Logs** sidebar item for `HOD`, `DEAN_ACADEMICS`, and `ADMIN` (or rename to `My Activity` and hide IP/UUID columns for `audit:view_own` callers).

6. **Empty Space Under `Personal Information` on `ProfilePage.tsx:66-127` + Admin `Account permissions (42)` Box (`ProfilePage.tsx:230-247`)**
   - `ProfilePage.tsx:66` uses `lg:grid-cols-[minmax(0,1fr)_minmax(290px,.55fr)]` with `items-start`, placing 1 short card on the left and 2+ tall cards (`Institutional Affiliation` + `Appointments and roles` + `Account permissions (42)`) on the right, leaving large blank space under **Save Profile**.
   - Additionally, `Account permissions (42)` (`ADMIN` only) renders 42 raw internal strings (`course_offering:create`, `audit:view_system`) inside a cramped `max-h-40` scrollbox—and highlights that `ADMIN` currently holds academic write permissions (`academic_year:create`, `course:create`, etc.) overlapping with `DEAN_ACADEMICS`.
   - **Action needed:** Rebalance `ProfilePage` columns (e.g., move `Institutional Affiliation` under `Personal Information` in the left column, or stack balanced 2-column cards), remove raw permission code dumps from `My Profile` (move role-permission inspection to **Users & Settings** with module grouping and readable labels), and tighten `ADMIN` vs `DEAN_ACADEMICS` permission separation.

7. **`Today's Schedule` on Admin & Dean Dashboards (`dashboard.routes.ts:285-315`, `DashboardPage.tsx:794`)**
   - Currently `dashboard.routes.ts` returns an institute-wide list of today's classes for both `ADMIN` (`admin@nitt.edu`) and `DEAN_ACADEMICS` (`dean.acad@nitt.edu`), and `DashboardPage.tsx` renders **Today's Schedule** for them even though neither attends/teaches those classes (and on a 15-department campus an institute-wide slot list on the Dashboard does not scale).
   - **Action needed:**
     - **Hide `Today's Schedule`** from `ADMIN` Dashboard completely (replace with System Health / Storage / Operations summary).
     - For `HOD` and `DEAN_ACADEMICS`, replace raw lecture feeds with a **Timetable Governance Summary** card (published department count, drafts awaiting approval/publication, open change requests), showing personal `Today's Schedule` only if they hold a teaching `FACULTY` assignment.
     - Keep **Activity Logs** (`audit:view_academic`) for `DEAN_ACADEMICS` (`ACADEMIC_WORKFLOW` + `DEPARTMENT` scope, excluding `SYSTEM`/`OWN`), as the Dean genuinely needs academic workflow audit visibility per `SPEC.md` Table A.

8. **`Reports & Exports` (`ReportsPage.tsx`, `reports.routes.ts`) — Missing Semester Filter & Export History Cleanup**
   - **Missing Semester Filter (`reports.routes.ts:97-196`):** `buildDepartmentOrInstituteReport()` has no `semesterId` parameter, so `Enrolments`, `Timetables`, `Assessments`, `Published Marks`, and `Pending Corrections` aggregate across all semesters combined instead of per semester. **Action needed:** Add a Semester selector (defaulting to active semester) to `ReportsPage` & `/api/v1/reports/administrative*`, scope term-bound counts by `semesterId`, and display the selected Semester in the table, print letterhead, and CSV export.
   - **Admin `Faculty: 6` & `Recent Exports History` bugs:**
     - `buildSystemTechnicalReport()` counts active `UserRoleAssignment` rows (`6` for 2 dual-hatted faculty); display unique user count alongside active assignments for clarity.
     - `Recent Exports History` (`report_exports`) correctly excludes Sign In/Out/edits, but in `ADMIN` `SYSTEM` mode (`reports.routes.ts:481`) lists every student/faculty `.ics` download alongside admin reports, mislabels student timetable exports as Scope = **`Course Instructor`** (`timetables.routes.ts:1611-1616` fallback to `ScopeType.COURSE_OFFERING`), prints raw enum names (`ASSESSMENT_TECHNICAL_SUMMARY`, `ADMINISTRATIVE_SYSTEM`), and says `"Previous CSV downloads"` even for `.ics` rows.

9. **Timetable Page (`TimetablePage.tsx`) — Dean/HoD Defaults, `Back to All Drafts` Icon & `Request Change`**
   - **Default filters:** Despite the subtitle *"Select a semester and department to view the weekly timetable"*, `filterSemesterId` and `filterDeptId` default to `""` (`All Semesters` / `All Departments`), mixing all departments and all semesters into one grid for Dean (and all semesters for HoD). **Action needed:** Default to the active semester for all roles, require/default a specific department for `DEAN_ACADEMICS` / `ADMIN` (never dump all departments + all semesters into one weekly grid), and hide `Request Change` for `DEAN_ACADEMICS`.
   - **Icon bug:** `TimetablePage.tsx:747` uses `<RotateCcw />` (reload/undo icon) next to **`Back to All Drafts`** instead of `<ArrowLeft />`.
   - *(Note: Also verify `Print Schedule` adds a print header + landscape sizing and doesn't break under dark mode.)*

10. **`Assessments & Marks` (`AssessmentsPage.tsx:708-735`) & `Learning Materials` (`LearningMaterialsPage.tsx:104, 426-458, 523-550`)**
    - **Flat ungrouped course pills without Department / Semester / Section context:** `GET /assessments/courses-context` (`assessments.routes.ts:178-196`) already returns `course.department`, `semester`, `academicYear`, and `section`, yet `AssessmentsPage.tsx` (and `LearningMaterialsPage.tsx`) renders a flat row of pills showing only `CS301 · Operating Systems`. A Dean or HoD cannot tell which semester or department a course offering belongs to, and 500+ offerings won't fit in pills. **Action needed:** Add cascading **Department** (for Dean) + **Semester** (default active) + **Course Offering** selectors and show a clear `CSE · Odd 2026 (2026–27) · CS301 (Sec A)` context banner above components/materials.
    - **`LearningMaterialsPage` `Table | Cards` toggle:** Neither `SPEC.md` nor `DESIGN.md` requires both views; simplifying to **Cards-only** (or role-aware default without toggle) is completely spec-compliant and avoids narrow-screen table clipping.


---

## Batch 5 — V1 Production Hardening & UX Completeness (2026-12-10)

### 1. Immediate Bugs & Upload Fixes
- **Material Upload FormData Ordering (`client/src/pages/LearningMaterialsPage.tsx`):** Appended metadata fields (`courseOfferingId`, `title`, `category`, `changeNotes`) before `file` in upload/version mutations so Multer's course-level RBAC check sees `courseOfferingId` reliably; aligned dark-mode inputs to `bg-canvas-surface` and fixed mojibake punctuation (`App.tsx`, `AppShell.tsx`, `AssessmentsPage.tsx`, `DashboardPage.tsx`, `auth.routes.ts`).
- **Academic & Timetable Defaults (`dashboard.routes.ts`, `DashboardPage.tsx`):** Computed IST (`Asia/Kolkata`) day numbers consistently across server and client, scoped active semester enrolments/offerings, and ensured visible project/Ph.D. summary cards and 3-action role headers.

### 2. Auth Security, Password Recovery & OTP UX
- **Revocable JWTs & Partial Indexes (`schema.prisma`, `20261210000100_security_and_constraints`, `auth.middleware.ts`):** Added `User.tokenVersion` (`TOKEN_REVOKED` on mismatch after password reset/change/admin reset/deactivation) and partial unique DB indexes preventing multiple current academic years, active semesters, or pending correction requests per mark.
- **Forgot/Reset Password (`auth.routes.ts`, `passwordEmail.ts`, `LoginPage.tsx`):** Implemented `POST /api/v1/auth/forgot-password/code` (generic non-enumerating response) and `POST /api/v1/auth/forgot-password/reset` protected by `forgotPasswordLimiter`, 60s resend interval, and 5-attempt lockout.
- **Profile & Password OTP Flow (`profile.routes.ts`, `ProfilePage.tsx`, `PasswordChangeDialog.tsx`, `AuthContext.tsx`):** Lifted OTP dialog state to avoid cooling-timer traps, added visibility toggles, confirmed `minLength={8}`, surfaced `avatarUrl` previews, and refreshed profile state via `GET /api/v1/auth/me`. Also added `refreshLimiter`, `passwordOtpLimiter`, SMTP env pairing checks (`env.ts`), and JSON/CORS error mapping (`app.ts`, `error.middleware.ts`).

### 3. Scoped RBAC Integrity & Audit Privacy
- **Dual-Hat Context Accuracy (`AssessmentsPage.tsx`, `TimetablePage.tsx`, `ProjectsPhdPage.tsx`):** Derived UI role capabilities strictly from `activeAssignment?.roleCode`, auto-reset restricted tabs on context switch, and removed dual-hatted `ADMIN` lockouts in backend route helpers.
- **Strict Role-Scope Validation & Privacy (`users.routes.ts`, `auditLogs.routes.ts`, `enrolmentVisibility.ts`, `materials.routes.ts`, `reports.routes.ts`):** Validated `RoleCode` ↔ `ScopeType` & target existence on user/role creation; stripped `AuditScope.OWN` from HoD queries; extended `ADMIN` audit payload redaction across all academic modules (`LEARNING_MATERIALS`, `TIMETABLE`, `ASSESSMENT`, `PROJECTS`, `PHD`); enforced `INSTITUTE` scope on Dean/Admin checks and fixed `FacultyCourseAssignment` + delegated material scoping.

### 4. Concurrency Locks & Complete CRUD Workflows
- **Transactional Locks:** Added `SELECT ... FOR UPDATE` guards to assessment mark entry (`assessments.routes.ts`, including `null` clearing deletion instead of `0` coercion and `409 PENDING_CORRECTION_EXISTS`), material versioning (`materials.routes.ts`), timetable draft entries/submit/withdraw (`timetables.routes.ts`), and project review scheduling (`projectsPhd.routes.ts`).
- **Admin, Academics, Timetable, Projects & Ph.D. CRUD:** Added bulk user onboarding (`POST /users/bulk`), profile edits (`PATCH /users/:id`), Academic Year / Semester / Course / Offering instructor updates & enrolment reactivation (`courseOfferings.routes.ts`, `enrolments.routes.ts`, `AcademicDataPage.tsx`), Room management (`GET/POST/PATCH /timetables/rooms`, `TimetablePage.tsx`), Project panel editing (`PATCH /projects/:projectId`), and Ph.D. committee assignment/revocation + `REVISED` re-evaluation (`projectsPhd.routes.ts`, `ProjectsPhdPage.tsx`).
- **Department-Scoped Institute Reports (`reports.routes.ts`, `ReportsPage.tsx`):** Added `departmentId` filter and semester bounds filtering for Dean academic oversight.

### 5. UX Accessibility, Infra & Verification
- **Accessibility & Error Recovery:** Added `role="dialog" aria-modal="true"` + `Escape` dismissal across slide-over drawers (`AppShell.tsx`, `TimetablePage.tsx`, `ProjectsPhdPage.tsx`, `AssessmentsPage.tsx`), `isError` retry panels across async queries, and `aria-live="polite"`/`warning` variant in `ToastContext.tsx`.
- **Infra & Config Hardening (`client/index.html`, `client/nginx.conf`, `client/Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`, `DEPLOYMENT.md`):** Removed external Google Fonts stylesheet dependencies, switched client Nginx to non-root UID on port `8080` with CSP/Permissions-Policy + 120s upload timeouts, added Compose service healthchecks & log rotation, added `server run build` to CI, and documented SMTP/ACME/DB migration checks.
- **Automated Hardening Suite (`server/tests/v1-hardening.test.ts`):** Added integration tests covering bulk user import, role-scope rejection, forgot/reset password with JWT revocation, HoD `OWN` log isolation + Admin redaction, Room RBAC/CRUD, mark clearing (`null`) + duplicate correction conflict, project panel updates, Ph.D. committee sync + `REVISED` re-evaluation, and Dean report department filtering.

### Deferred Scope (v2 Roadmap — Intentionally Out of Scope for v1)
- Campus LDAP/SAML SSO, Attendance Register, Online Quizzes/Assignments, Relative Grading/SGPA-CGPA transcripts, Student Add/Drop, Multi-student Capstone/External Ph.D. Examiners, and S3/MinIO + ClamAV + Prometheus infrastructure remain scheduled for v2.
- [ ] Confirm the timetable change-request exception to SPEC.md Table C with the academic office. The Dean now reviews only. Students, faculty and HoDs submit requests for published schedules within their scope. Nobody may review their own request.
