# LMS-NITT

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
The 14 integration suites cover role boundaries, course access, scheduling, attendance and guide allotment. Run migrations, seed and tests against the same disposable PostgreSQL database or schema. Tests write audit logs, sessions and report history.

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

## Local demonstration

Run `npm --prefix server run demo:setup` only with an isolated loopback database and a disposable schema named `departments_qa_<suffix>`. This runs migrations, seeds demo accounts and verifies them. Use the development account picker for the corresponding role. Never use sample credentials in production.

See [SPEC.md](SPEC.md) for the current scope and [DEPLOYMENT.md](DEPLOYMENT.md) for infrastructure notes.
