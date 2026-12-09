# LMS-NITT — Institutional Learning Management System

**LMS-NITT** is the institutional Learning Management System for the **National Institute of Technology, Tiruchirappalli (NIT Trichy)**. Built around zero-trust, server-enforced, scope-aware Role-Based Access Control (RBAC), it unifies academic master data, versioned course resources, conflict-checked timetabling, assessments and post-publish mark governance, project and doctoral evaluations, and administrative reporting in a single portal.

---

## Core Modules

1. **Identity & Scoped RBAC**
   - Multi-role and dual-hatted appointments across `INSTITUTE`, `DEPARTMENT`, `COURSE_OFFERING`, `PROJECT_PANEL`, and `PHD_COMMITTEE` scopes (`ADMIN`, `DEAN_ACADEMICS`, `HOD`, `FACULTY`, `STUDENT`).
   - Time-bound, permission-scoped authority delegations, JWT access + HTTP-only refresh token rotation, and an immutable audit trail (`audit_logs`) for every mutation.

2. **Academic Master Data**
   - Institute hierarchy management for Departments, Programmes (UG / PG / Ph.D.), Academic Years, Semesters, Courses, Course Offerings, and Student Enrolments.

3. **Learning Materials with Versioning**
   - Private server-side storage outside public webroots with extension/MIME validation, configurable upload size caps, and SHA-256 file integrity checksums.
   - Multi-version uploads, Draft / Published / Unpublished / Archived lifecycle, retention enforcement, and strict scope-checked downloads.

4. **Timetable & Conflict Engine**
   - Departmental proposals and Dean timetable drafts with automated server-side detection of **Room**, **Faculty**, and **Student Batch** clashes (both intra-draft and against published schedules).
   - Submission blocking on unresolved conflicts, HoD review, Dean publication and withdrawal, faculty/student change requests, and scoped CSV, `.ics` calendar, and printable exports.

5. **Assessments, Marks, Corrections & Projects / Ph.D. Viva**
   - Institute assessment policies, weighted course evaluation components, and a strict four-stage marks workflow (`DRAFT` → `LOCKED` → HoD `APPROVED` → Dean `PUBLISHED`).
   - Formal post-publication mark correction requests with HoD endorsement and Dean atomic execution.
   - B.Tech./M.Tech. project review scheduling, panel grading, and publication alongside Ph.D. **First-Semester Evaluation** and **Comprehensive Viva** milestone tracking restricted to doctoral committee members and the Dean (Academics).

6. **Administration, Notifications & Reports**
   - Live in-app notification center with unread tracking and deep links across workflow events.
   - Scope-isolated administrative summary metrics and CSV/printable reports (Department scope for HoDs, Institute academic scope for Dean, and technical-only system metrics for System Administrators with zero access to student grades).
   - Portal configuration controls including upload limits, retention defaults, HoD timetable proposal toggles, and campus-wide notice banners.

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
npm run dev
```
- **Web Portal:** `http://localhost:5173`
- **REST API:** `http://localhost:4000/api/v1`

### 6. Run Verification Suite
Run all 7 integration test suites (44 tests covering RBAC isolation, materials, timetabling, marks & corrections, projects/Ph.D. viva, notifications, reports, and settings):

```bash
npm --prefix server test
```

Additional build and static checks:
```bash
npm --prefix server run typecheck
npm --prefix client run build
```

---

## Seeded Evaluation Accounts

All seeded accounts share the development password **`Nitt@2026`**:

| Email | Name | Role(s) & Scope(s) | Evaluation Focus |
| :--- | :--- | :--- | :--- |
| `admin@nitt.edu` | Dr. Ramesh Kannan | `ADMIN` (`INSTITUTE`) | User/role governance, delegations, portal settings, system-scope logs & technical reports (zero academic marks access) |
| `dean.acad@nitt.edu` | Prof. Lakshmi Narayanan | `DEAN_ACADEMICS` (`INSTITUTE`) | Institute timetable publication/withdrawal, mark publication & corrections, Ph.D./project oversight, institute reports |
| `hod.cse@nitt.edu` | Dr. S. Nickolas | **Dual-hatted:** `HOD` (`CSE`) + `FACULTY` (`CS301`) + `PHD_COMMITTEE` (`phd.cse@nitt.edu`) | Department proposals, HoD mark approval & correction review, CS301 teaching, doctoral committee on `phd.cse@nitt.edu` |
| `faculty.cse@nitt.edu` | Dr. M. Brindha | `FACULTY` (`CS302`) + `PHD_COMMITTEE` (`phd.cse@nitt.edu`, `phd2.cse@nitt.edu`) | Material uploads & versioning, CS302 marks entry, project supervision, doctoral evaluations for both Ph.D. scholars |
| `student.cse@nitt.edu` | Aravindh Subramanian | `STUDENT` (B.Tech. CSE · Roll `106124001`) | Course materials (`CS301`, `CS302`), class timetable, published marks & correction requests, project review status |
| `phd.cse@nitt.edu` | Karthikeyan Venkataraman | `STUDENT` (Ph.D. CSE · Roll `406125003`) | Ph.D. progress view (First-Semester Evaluation published `PASS`; Comprehensive Viva `Pending`) |
| `phd2.cse@nitt.edu` | Ananya Krishnan | `STUDENT` (Ph.D. CSE · Roll `406125004`) | Second Ph.D. scholar overseen exclusively by `faculty.cse@nitt.edu` (verifies committee-level HoD separation) |

---

## Documentation

- [**System Specification & Permission Matrix (`SPEC.md`)**](SPEC.md) — Canonical module architecture and role-capability tables.
- [**Permission Matrix Verification (`PERMISSION_MATRIX_VERIFICATION.md`)**](PERMISSION_MATRIX_VERIFICATION.md) — Verified endpoint-by-endpoint and UI enforcement mapping against automated tests.
- [**Production Deployment Guide (`DEPLOYMENT.md`)**](DEPLOYMENT.md) — Docker Compose, Nginx reverse proxy, PostgreSQL backups, TLS configuration, and environment hardening.
