# LMS-NITT — Institutional Learning Management System

Production-grade Learning Management System for **National Institute of Technology, Tiruchirappalli (NIT Trichy)**, strictly aligned with `SPEC.md`, `DESIGN.md`, and `server/prisma/schema.prisma`.

## Architecture (Phase 1: Identity, Scoped RBAC & Academic Master Data)
- **Server (`/server`):** Node.js, Express, TypeScript, Prisma ORM, PostgreSQL, Zod, bcrypt (cost 12), JWT (15m access + 7d HTTP-only refresh cookie), Helmet, CORS, rate limiting, Vitest + Supertest.
- **Client (`/client`):** React, Vite, TypeScript, Tailwind CSS, shadcn/ui primitives, TanStack Query, React Router, Framer Motion, Lucide icons.

## Quick Start

### 1. Environment Configuration
Copy `.env.example` to `.env` at the repository root and in `/server/.env` (or export `DATABASE_URL` and JWT secrets):
```bash
cp .env.example .env
cp .env.example server/.env
```

### 2. Install Dependencies
```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 3. Database Migration & NIT Trichy Seed
```bash
npm --prefix server run prisma:migrate
npm --prefix server run prisma:generate
npm --prefix server run prisma:seed
```

### 4. Run Development Servers
```bash
npm run dev
```
- API Server: `http://localhost:4000/api/v1`
- Web Client: `http://localhost:5173`

### 5. Run Verification Tests
```bash
npm --prefix server test
```

## Demo Accounts (Password: `Nitt@2026`)
| Email | Roles / Scopes |
| :--- | :--- |
| `admin@nitt.edu` | `ADMIN` (`INSTITUTE`) |
| `dean.acad@nitt.edu` | `DEAN_ACADEMICS` (`INSTITUTE`) |
| `hod.cse@nitt.edu` | `HOD` (`CSE`) + `FACULTY` (`CS301`) + `PHD_COMMITTEE` (`phd.cse@nitt.edu`) |
| `faculty.cse@nitt.edu` | `FACULTY` (`CS302`) + `PHD_COMMITTEE` (`phd.cse@nitt.edu`) |
| `student.cse@nitt.edu` | `STUDENT` (Enrolled in `CS301`, `CS302`) |
| `phd.cse@nitt.edu` | `STUDENT` (Ph.D. CSE Scholar) |

## Docker Compose Deployment
```bash
docker compose up --build -d
```
