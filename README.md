# LMS-NITT

Learning Management System for the National Institute of Technology Tiruchirappalli

LMS-NITT brings course materials, attendance drafts, academic dates and published schedules into one portal. Users who hold more than one appointment can switch roles. The server checks the selected appointment before returning records or accepting changes.

**Project status** - The portal runs locally with sample data. Live connections to institute systems are pending. The [integration requirements](#institute-integrations) explain what each team still needs to provide.

[Local setup](#local-setup) - [Verification](#verification) - [Current scope](SPEC.md) - [Deployment guide](DEPLOYMENT.md)

## What users can do

| User | Main tasks |
| --- | --- |
| Students and Ph.D. scholars | Download materials, check personal attendance drafts, view classes and academic dates, and open published results. Scholars can also view their research timeline, supervisors and committee. |
| Faculty | Publish materials directly to enrolled students, manage file versions and mark each student present or absent for a class session. View assigned classes, projects and supervised scholars. |
| Head of Department | Review departmental attendance drafts, assign undergraduate and postgraduate project guides, request calendar changes and move a full working day. |
| Dean (Academics) | Manage calendar events and holidays, review calendar requests and compare published schedules and reports across departments. |
| System administrator | Manage accounts, appointments, access settings and system activity logs. |

Director and Registrar logins are disabled. Attendance drafts are prepared by faculty. There is no Class Representative attendance workflow.

### Curriculum and enrolment

The 2025 syllabus import covers ten undergraduate and Architecture programmes. It links **1,186 distinct imported courses** to **1,306 programme curriculum entries**. A shared course can have a different recommended semester in each programme. Teaching assignments and enrolments determine which classes appear for each user.

## Institute integrations

| Source | Current behaviour | Pending work |
| --- | --- | --- |
| Common PostgreSQL database | Local records link students, staff, course offerings and enrolments. | Complete the database migration and confirm the shared schema, identifiers and test access. |
| MIS | Development and test accounts show students their own published current-semester sample marks. Production provides the Student MIS link. MIS holds official attendance. Saving an LMS draft does not submit it to MIS. | Obtain permission to read published marks and confirm publication rules. Any attendance transfer needs separate approval. |
| Timetable Management System | The Timetable team owns preparation, approval, publication and revisions. The LMS displays sample schedules by role and supports printing, CSV and calendar export. | Complete the timetable website and agree how to read published schedules and later revisions. |
| Ph.D. Scholar Lifecycle System | The LMS displays sample registration, supervision and committee details. Doctoral guide allocation, committee formation and evaluations belong to the external system. | Complete the doctoral website and confirm data fields and role-specific access. |

**Working-day moves** are the local timetable exception. A department HoD can move an entire department day without Dean approval. The daily schedule and notifications reflect the move while the recurring weekly timetable stays unchanged.

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, Vite, TypeScript, Tailwind CSS, shadcn/ui primitives, TanStack Query, React Router, Lucide Icons |
| **Backend** | Node.js, Express, TypeScript, Prisma ORM, PostgreSQL, Zod, bcrypt, JWT (Access + HTTP-only Refresh Cookie), Helmet, Multer |
| **Testing & Quality** | Vitest, Supertest, TypeScript strict typechecking |
| **Deployment** | Docker, Docker Compose, Nginx |

---

## Local setup

### 1. Prerequisites
- Node.js 22 with npm (matches CI and the Docker builds)
- PostgreSQL 15+ running locally (default database: `lms_nitt`)

### 2. Environment Configuration
For a new local checkout, copy the example and configure `DATABASE_URL` and distinct JWT secrets. Keep existing files if already configured. The API reads `server/.env` before the root file.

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
npm ci
npm --prefix server ci
npm --prefix client ci
```

### 4. Apply migrations and load sample data
For development or evaluation, create the `lms_nitt` PostgreSQL database, then apply migrations and load the sample data.

```bash
npm --prefix server run prisma:generate
npm --prefix server run prisma:deploy
npm --prefix server run prisma:seed
```

For production initialization, apply migrations with `npm --prefix server run prisma:deploy`, then run `npm --prefix server run prisma:bootstrap` from a built release. See the [deployment guide](DEPLOYMENT.md) for the administrator environment variables.

### 5. Start development servers

To display the optional account picker, set `VITE_SHOW_DEV_ACCOUNTS=true` in `client/.env.local` before starting Vite. The picker is available only in development.

```bash
npm run dev
```
- **Web Portal:** `http://localhost:5173`
- **REST API:** `http://localhost:4000/api/v1`

## Verification

The 25 December 2026 verification run passed **83 tests across 14 suites**, the server type check and both builds. A separate demonstration check verified 108 sample logins across ten departments. Browser checks covered seven representative accounts. These checks used local data.

Set `DATABASE_URL` to a disposable PostgreSQL database or schema before running these commands. Tests write audit logs, sessions and report history.

```bash
npm --prefix server run prisma:deploy
npm --prefix server run prisma:seed
npm --prefix server test -- --no-file-parallelism
```

Additional build and static checks:
```bash
npm --prefix server run typecheck
npm --prefix server run build
npm --prefix client run build
```

---

### Ten-department demonstration

Run `npm --prefix server run demo:setup` only with an isolated loopback database and a disposable schema named `departments_qa_<suffix>`. This runs migrations, seeds the base data, adds department examples and verifies the accounts. Start the development API against the same disposable schema to browse them. Use the development account picker for the corresponding role. Never use sample credentials in production.

See [SPEC.md](SPEC.md) for the current scope and [DEPLOYMENT.md](DEPLOYMENT.md) for infrastructure notes.
