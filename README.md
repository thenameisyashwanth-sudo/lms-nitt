# LMS-NITT — Institutional Learning Management System

**LMS-NITT** is the institutional Learning Management System for the **National Institute of Technology, Tiruchirappalli (NIT Trichy)**. Built around zero-trust, server-enforced, scope-aware Role-Based Access Control (RBAC), it unifies academic master data, versioned course resources, conflict-checked timetabling, assessments and post-publish mark governance, project and doctoral evaluations, and administrative reporting in a single portal.

## Two versions, side by side

| Folder | What it is | Run it |
| :--- | :--- | :--- |
| `web/` | The redesigned LMS. It connects to the common database, MIS and the other teams' apps | `npm run dev` in this folder, then open http://localhost:3000. The first run installs everything and takes a few minutes. No database needed for the demo. See [web/README.md](web/README.md) |
| `client/` and `server/` | The first version, unchanged. Everything below describes it | `npm run dev:old`, after the setup in Quick Start |

They share no code, no database tables and no ports, so either one can be changed or removed without touching the other. Features move from the first version to `web/` one pull request at a time.

---

## Core Modules

1. **Identity & Scoped RBAC**
   - Multi-role and dual-hatted appointments across `INSTITUTE`, `DEPARTMENT`, `COURSE_OFFERING`, `PROJECT_PANEL`, and `PHD_COMMITTEE` scopes (`ADMIN`, `DEAN_ACADEMICS`, `HOD`, `FACULTY`, `STUDENT`).
   - Time-bound, permission-scoped authority delegations, JWT access + HTTP-only refresh token rotation, and an immutable audit trail (`audit_logs`) for every mutation.

2. **Academic Master Data**
   - The 2025 catalogue links 1,186 canonical courses to ten undergraduate and Architecture programmes through 1,306 `ProgrammeCurriculumEntry` records. Category, recommended semester and prerequisites belong to the programme entry. Only actual offerings and enrolments determine coursework access.
   - Institute hierarchy management for Departments, Programmes (UG / PG / Ph.D.), Academic Years, Semesters, Courses, Course Offerings, and Student Enrolments.

3. **Learning Materials with Versioning**
   - Private server-side storage outside public webroots with extension/MIME validation, configurable upload size caps, and SHA-256 file integrity checksums.
   - Assigned faculty publish new files directly to enrolled students in one step. No approval is required. Versioning, unpublishing, archiving, retention and course-scoped downloads remain available.

4. **Timetable & Conflict Engine**
   - HoD timetable drafts with automated server-side detection of **Room**, **Faculty**, and **Student Batch** clashes (both intra-draft and against published schedules).
   - Submission blocking on unresolved conflicts, Dean review, HoD publication, Dean withdrawal, faculty/student/HoD change requests, and scoped CSV, `.ics` calendar, and printable exports.

5. **Assessments, Marks, Corrections & Projects / Ph.D. Viva**
   - Assigned faculty save internal marks privately and publish directly to enrolled students. Cycle tests, assignments and quizzes need no separate approval. Publication locks the component. End-semester exams retain the approval and publication workflow.
   - Formal post-publication mark correction requests with HoD endorsement and Dean atomic execution.
   - B.Tech./M.Tech. project review scheduling, panel grading, and publication alongside Ph.D. **First-Semester Evaluation** and **Comprehensive Viva** milestone tracking restricted to active members of the scholar’s Doctoral Committee and the Dean (Academics).
   - The Ph.D. module tracks research profiles, prescribed coursework, NPTEL courses, progress reports and seminars. Delegation alone cannot authorize evaluations or reviews. Scholars see published reviews only.

6. **Administration, Notifications & Reports**
   - Live in-app notification center with unread tracking and deep links across workflow events.
   - Scope-isolated administrative summary metrics and CSV/printable reports (Department scope for HoDs, Institute academic scope for Dean, and technical-only system metrics for System Administrators with zero access to student grades).
   - Portal configuration controls including upload limits, retention defaults, HoD timetable drafting controls, and campus-wide notice banners.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, Vite, TypeScript, Tailwind CSS, shadcn/ui primitives, TanStack Query, React Router, Lucide Icons |
| **Backend** | Node.js, Express, TypeScript, Prisma ORM, PostgreSQL, Zod, bcrypt, JWT (Access + HTTP-only Refresh Cookie), Helmet, Multer |
| **Testing & Quality** | Vitest, Supertest, TypeScript strict typechecking |
| **Deployment** | Docker, Docker Compose, Nginx |

---

## Quick Start

### 1. Prerequisites
- Node.js 20+ (Node 22 LTS recommended)
- PostgreSQL 15+ running locally (default database: `lms_nitt`)

### 2. Environment Configuration
Copy `.env.example` to `.env` at the repository root and in `server/.env`, then configure `DATABASE_URL` and JWT secrets:

```bash
cp .env.example .env
cp .env.example server/.env
```

Example PostgreSQL connection string in `.env` and `server/.env`:
```env
DATABASE_URL="postgresql://postgres:<password>@localhost:5432/lms_nitt?schema=public"
```

### 3. Install Dependencies
```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 4. Database Migration & Institutional Seed
For development or evaluation, create the `lms_nitt` PostgreSQL database, then apply migrations and load the sample data.

```bash
npm --prefix server run prisma:generate
npm --prefix server run prisma:migrate
npm --prefix server run prisma:seed
```

For production initialization, apply migrations with `npm --prefix server run prisma:deploy`, then run `npm --prefix server run prisma:bootstrap` from a built release. See the [deployment guide](DEPLOYMENT.md) for the administrator environment variables.

### 5. Start Development Servers
```bash
npm run dev:old
```
- **Web Portal:** `http://localhost:5173`
- **REST API:** `http://localhost:4000/api/v1`

### 6. Run Verification Suite
The ten integration suites contain 70 tests, including curriculum filters, Ph.D. academic access and student records. Run migrations, seed and tests against the same disposable PostgreSQL database or schema. Tests write audit logs, sessions and report history.

```bash
npm --prefix server test
```

Additional build and static checks:
```bash
npm --prefix server run typecheck
npm --prefix server run build
npm --prefix client run build
```

---

## Director and Registrar demonstrations

After local migration and seed, run `npm --prefix server run prisma:demo-offices`. New office demo accounts use `Nitt@2026` like the other development accounts. Quick sign-in fills both fields. Existing addresses are skipped. Use only with local demo data.

For a local departmental demonstration, run `npm --prefix server run prisma:demo-departments` after the base seed. Each department has a five-member doctoral committee example. Three additional scholars start at different steps under **Projects & Ph.D. → Ph.D. Scholars**.

| Scholar | Next action | Demo login |
| --- | --- | --- |
| Tara Menon (ARCH) | Assign the guide | `hod.arch@nitt.edu` |
| Ravi Anand (MECH) | Propose the committee | `faculty.mech@nitt.edu` |
| Nila Raman (ECE) | Select members | `dean.acad@nitt.edu` |

Submitting a proposal sends it directly to the Dean. Rerunning the demo command preserves progress, so opening and closing a form without submitting keeps the example ready for another demonstration.

Each office has read-only access to individual student records. Search by name, email, roll number, department, programme or course. Opening a record shows available contact details, enrolments and published assessments, project reviews and doctoral results. Searches, detail views and document requests are audited. This view does not issue or certify transcripts.

Addresses come from `student_addresses`. For approved local integration, only issued documents belong under `server/storage/issued-marksheets/<student-profile-uuid>/semester-<number>.pdf`. This directory is private, mounted read-only in Compose and must be included in any institutional backup plan. No live MIS connection is configured.

Production access defaults to disabled. Keep `STUDENT_RECORDS_ENABLED=false` until each office's rights, data sources and provisioning process are approved. Only a direct institute appointment qualifies. Ordinary account management and delegated permissions cannot grant these roles.

## Seeded Evaluation Accounts

All seeded accounts share the development password **`Nitt@2026`**:

| Email | Name | Role(s) & Scope(s) | Evaluation Focus |
| :--- | :--- | :--- | :--- |
| `admin@nitt.edu` | Dr. Ramesh Kannan | `ADMIN` (`INSTITUTE`) | User/role governance, delegations, portal settings, system-scope logs & technical reports (zero academic marks access) |
| `dean.acad@nitt.edu` | Prof. Lakshmi Narayanan | `DEAN_ACADEMICS` (`INSTITUTE`) | Institute timetable approval and withdrawal, mark publication & corrections, Ph.D./project oversight, institute reports |
| `hod.cse@nitt.edu` | Dr. S. Nickolas | **Dual-hatted:** `HOD` (`CSE`) + `FACULTY` (`CS301`) + `PHD_COMMITTEE` (`phd.cse@nitt.edu`) | Department timetable preparation and publication, HoD mark approval & correction review, CS301 teaching, doctoral committee on `phd.cse@nitt.edu` |
| `faculty.cse@nitt.edu` | Dr. M. Brindha | `FACULTY` (`CS302`) + `PHD_COMMITTEE` (`phd.cse@nitt.edu`, `phd2.cse@nitt.edu`) | Material uploads & versioning, CS302 marks entry, project supervision, doctoral evaluations for both Ph.D. scholars |
| `student.cse@nitt.edu` | Aravindh Subramanian | `STUDENT` (B.Tech. CSE · Roll `106124001`) | Course materials (`CS301`, `CS302`), class timetable, published marks & correction requests, project review status |
| `phd.cse@nitt.edu` | Karthikeyan Venkataraman | `STUDENT` (Ph.D. CSE · Roll `406125003`) | Ph.D. progress view (First-Semester Evaluation published `PASS`; Comprehensive Viva `Pending`) |
| `phd2.cse@nitt.edu` | Ananya Krishnan | `STUDENT` (Ph.D. CSE · Roll `406125004`) | Second Ph.D. scholar overseen exclusively by `faculty.cse@nitt.edu` (verifies committee-level HoD separation) |

---

## Documentation

- [**System Specification & Permission Matrix (`SPEC.md`)**](SPEC.md) — Canonical module architecture and role-capability tables.
- [**Permission Matrix Verification (`PERMISSION_MATRIX_VERIFICATION.md`)**](PERMISSION_MATRIX_VERIFICATION.md) — Verified endpoint-by-endpoint and UI enforcement mapping against automated tests.
- [**Production Deployment Guide (`DEPLOYMENT.md`)**](DEPLOYMENT.md) — Docker Compose, Nginx reverse proxy, PostgreSQL backups, TLS configuration, and environment hardening.

### Doctoral committee appointments

Open **Projects & Ph.D. > Ph.D. Scholars**. The department HoD assigns an eligible guide to a new scholar. The guide nominates one institute Professor as chair, three faculty from the scholar's department and two faculty from other departments. The guide submits directly to the Dean (Academic). The HoD receives an information copy and has no approval step.

The Dean can return the panel to the guide with comments or select two internal and one allied member. Constitution adds the four appointments alongside the guide in one transaction. Only appointed members receive committee access. A guide-only record can start at proposal, including the seeded second CSE scholar. Older committees with other members retain their appointments. This flow covers the five-member case without an external member or co-guide.
