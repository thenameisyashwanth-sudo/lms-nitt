# LMS-NITT — Master Technical & Functional Specification

**Target Deployment:** Production institutional Learning Management System for National Institute of Technology, Tiruchirappalli (NIT Trichy).  
**Stack:** React (Vite + TypeScript + Tailwind CSS + shadcn/ui + TanStack Query) · Node.js + Express (TypeScript) · Prisma ORM · PostgreSQL · Docker + Nginx.  
**Source of Truth:** Strictly aligned with the official `LMS-NITT.pdf` 6-layer architecture and Tables A–D permission matrix.

## 1. Core Architectural Principles (Non-Negotiable)

1. **Zero-Trust Server-Side Authorization:** Every Express route must enforce JWT authentication + Scoped RBAC + Delegation + Workflow Lock checks on the backend. Never rely on frontend UI hiding for security.
2. **Scoped Assignments & Dual-Hatting:** Roles are never checked in isolation (`role === 'HOD'` is forbidden). A single user can hold multiple active scoped assignments simultaneously (e.g., `HOD` for CSE + `FACULTY` for CS301 + `PHD_COMMITTEE` member for a scholar). Authorization evaluates the union of active scoped assignments and active non-expired delegations.
3. **Strict Separation of Duties (Admin ≠ Academic Superuser):** `ADMIN` is strictly technical/operational (accounts, role assignment, LMS settings, technical retention, system audit logs, technical reports). `ADMIN` has **no unrestricted access** to learning materials, timetables, or marks/assessments. `DEAN_ACADEMICS` holds institute-wide academic governance.
4. **Immutable State Machines:** Once assessments are locked or timetables/marks are published, direct edits are blocked at the API and database transaction level. Changes require formal request → review → authorized execution workflows.
5. **Immutable Audit Trail:** Every state-changing action (and sensitive read/export) writes an append-only record to `audit_logs` capturing `actorId`, `action`, `module`, `scopeType`, `scopeId`, `entityType`, `entityId`, `oldValue`, `newValue`, `ipAddress`, and `createdAt`.
6. **Institutional Scale:** All list endpoints use server-side pagination, filtering, and sorting. Sensitive multi-table writes (mark approval/publication, correction execution, timetable publication) run inside Prisma `$transaction(...)`.

## 2. Six-Layer System Architecture

1. **Identity & Authorization:** Users, Roles (`STUDENT`, `FACULTY`, `HOD`, `DEAN_ACADEMICS`, `ADMIN`), Permissions, Scoped Assignments, Explicit Delegations, Audit Logs.
2. **Academic Master Data:** Departments, Programmes, Academic Years, Semesters, Courses, Course Offerings, Students, Faculty, Enrolments.
3. **Learning Materials:** Immediate publication of assigned faculty uploads to enrolled students, immutable file versions (`v1`, `v2`...), publish/unpublish lifecycle, policy-driven archive/retention, authenticated downloads.
4. **Timetable Management:** The department HoD prepares and submits the timetable. The Dean (Academics) approves or returns it. Only the department HoD publishes after approval. The Dean handles withdrawals and change requests. Faculty, room and batch conflicts block submission and publication.
5. **Assessment, Projects & Ph.D. Viva:** Institute assessment configuration, course assessment components (editable before lock), marks entry, lock/approve/finalize, publication, post-publish correction request workflow, project review scheduling & panel grading, first-semester Ph.D. evaluation & comprehensive viva outcomes.
6. **Administration:** Event-driven notifications, LMS settings, scoped audit log viewer, scoped administrative & assessment report exports.

## 3. Authoritative Permission Matrix (Mapped 1-to-1 from `LMS-NITT.pdf`)

Legend: `V` View · `C` Create · `E` Edit · `D` Delete/Archive (policy) · `A` Approve/Reject · `P` Publish · `X` Export · `—` Denied by default.

### Table A: Core LMS & Academic Data

| Operation | Student | Faculty | HoD | Dean Academics | Admin |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Own profile | V | V | V | V | V |
| Edit own profile | Limited | Limited | Limited | Limited | E (Full) |
| View department/programme data | Limited | Limited | V | V | V |
| Manage programmes & departments | — | — | — | V / E | C / E / D |
| Manage user accounts | — | — | — | — | V / C / E / D |
| Assign & revoke roles | — | — | — | — | C / E |
| Configure LMS settings | — | — | — | — | V / C / E |
| View audit logs | — | Own relevant activity | Department scope | Academic workflow scope | System scope |
| Export administrative reports | — | — | Department scope | Institute scope | System scope |

### Table B: Learning Materials

| Operation | Student | Faculty | HoD | Dean Academics | Admin |
| :--- | :--- | :--- | :--- | :--- | :--- |
| View published materials | V: enrolled courses | V: assigned courses | V: authorized scope | V: authorized oversight | Technical support only (metadata/status, no content download) |
| Upload materials | — | C: assigned courses | Only if also assigned as faculty | — | — |
| Edit material metadata/file | — | E: own/authorized materials | If authorized | — | — |
| Delete/archive material | — | D: subject to policy | If authorized | — | Technical retention actions only |
| Publish/unpublish materials | — | P: assigned courses | If explicitly delegated | — | — |
| Export/download material | V: permitted files | V: authorized files | V: authorized files | V: authorized files | **No unrestricted content access** |

### Table C: Timetable Management

| Operation | Student | Faculty | HoD | Dean Academics | Admin |
| :--- | :--- | :--- | :--- | :--- | :--- |
| View published timetable | V: own schedule | V: teaching schedule | V: department | V: institute | Technical support |
| Create timetable draft | - | - | C: assigned department | - | - |
| Edit draft | - | - | E: assigned department | - | - |
| Submit timetable | - | - | Assigned department | - | - |
| Approve/reject timetable | - | - | - | A: institute | - |
| Publish timetable | - | - | P: assigned department after Dean approval | - | - |
| Request timetable change | C: request only | C: request only | C | Review only | - |
| Delete/withdraw published version | — | — | — | Authorized withdrawal | — |
| Export timetable | Own schedule | Own schedule | Department | Institute | Technical support |

### Table D: Assessments, Marks, Projects & Ph.D. Viva

| Operation | Student | Faculty | HoD | Dean Academics | Admin |
| :--- | :--- | :--- | :--- | :--- | :--- |
| View own published marks | V | — | — | — | — |
| View marks for assigned course | — | V | Department scope, if authorized | Academic oversight | — |
| Create assessment | — | C: assigned course | If authorized | C: institute configuration | — |
| Edit assessment definition | — | E: assigned course, **before lock** | If authorized | E: configuration | — |
| Enter/edit marks | — | E: assigned course (before lock) | If explicitly authorized | If delegated | — |
| Publish internal marks | Directly for assigned offerings | Only as assigned faculty | Only as assigned faculty | No | No |
| Approve/finalize end-semester marks | — | If delegated | A: authorized scope | A: authorized scope | — |
| Publish end-semester marks | — | If delegated | If delegated | P: according to policy | — |
| Correct published marks | Request only | Request only | Review, if authorized | Authorized correction workflow | — |
| View own project-review results | V | — | — | — | — |
| Schedule project reviews | — | If assigned/authorized | Department scope | Institute-level policy | — |
| Enter project-review results | — | Assigned panel/supervisor | If assigned/authorized | If delegated | — |
| Assign research guide | - | - | Own department | - | - |
| Propose doctoral panel | - | Assigned guide | Copy only unless assigned guide | Receive proposal | - |
| Constitute doctoral committee | - | - | No approval step | Select from submitted panel | - |
| View own Ph.D. evaluation status | V | — | — | — | — |
| Record first-semester Ph.D. evaluation | — | Assigned committee | Only if committee member | As prescribed | — |
| Record comprehensive viva outcome | — | Assigned committee | Only if committee member | As prescribed | — |
| Export assessment reports | Own results | Assigned courses | Department scope | Institute scope | Technical reports only |

## 4. Workflow State Machines

### 4.1 Learning Materials
- A new upload by assigned faculty is immediately `PUBLISHED` for students enrolled in that offering. No HoD or Dean approval is required. An HoD teaching the course uploads as assigned faculty.
- Faculty may unpublish and republish materials. Existing drafts and unpublished materials stay hidden until explicitly published. Uploading a version preserves the current visibility.
- Uploading a new file to an existing material increments `versionNumber` and keeps previous versions stored in `material_versions`.
- Downloads are streamed through `GET /api/materials/:id/versions/:versionId/download` after verifying enrolment/assignment/oversight (never via public static folder).

### 4.2 Timetable
- HoD creates a departmental draft (`DRAFT`) and submits it for Dean review (`SUBMITTED`).
- The Dean approves (`DEAN_APPROVED`) or returns it (`DEAN_REJECTED`) for revision and resubmission.
- Only the department HoD publishes (`PUBLISHED`). The Dean may withdraw a published timetable with a reason (`WITHDRAWN`).
- These drafting, submission, approval and publication duties cannot be delegated. The drafting setting may pause preparation and submission. It never transfers them to the Dean.
- Conflict Engine validates three clash types before submission: `FACULTY_CLASH`, `ROOM_CLASH`, `BATCH_CLASH`.
- Blocking conflicts prevent `SUBMITTED` or `PUBLISHED` transitions.

### 4.3 Semester Marks & Corrections
- **Assessment Component:** `OPEN` (editable by Faculty) → `LOCKED` (editing blocked).
- **Internal marks** go from `DRAFT` directly to `PUBLISHED` when assigned faculty publish. Publication locks the component and notifies students. Cycle tests, assignments, quizzes and other internal assessments have no separate lock or approval action.
- **End-semester marks:** `DRAFT` → `LOCKED` → `APPROVED` → `PUBLISHED`.
- **Post-Publish Correction:** `REQUESTED` (Student/Faculty) → `HOD_REVIEWED` (HoD) → `APPROVED` / `REJECTED` (Dean Academics). On `APPROVED`, a database transaction updates `student_marks`, logs the before/after delta in `audit_logs`, and notifies the student and faculty.

### 4.4 Project Reviews & Ph.D. Viva
- **Project Reviews:** `SCHEDULED` → `COMPLETED` (panel/supervisor enters marks & remarks) → `PUBLISHED` (visible to student).
- **Ph.D. Evaluations:** Two distinct milestone types (`FIRST_SEMESTER`, `COMPREHENSIVE_VIVA`) with outcome (`PENDING`, `PASS`, `REVISED`, `FAIL`). Only members of `phd_scholar_committees` for that scholar (or Dean Academics as prescribed) can record outcomes.

## 5. Security, API & Deployment Standards

- **API Prefix & Validation:** All routes under `/api/v1/*`, validated with `zod`, returning consistent JSON `{ success, data, meta, error }`.
- **Auth:** `bcrypt` password hashing (cost 12), short-lived JWT access token (15m) + HTTP-only secure refresh token cookie (7d), login rate limiting (`express-rate-limit`), `helmet`, strict env-configured `cors`.
- **File Upload Safety:** Strict MIME allowlist (`pdf`, `pptx`, `docx`, `xlsx`, `zip`, `png`, `jpg`, `txt`), configurable max file size (from `lms_settings`), randomized UUID storage keys outside web root, SHA-256 checksum recorded per version.
- **Repository Structure:** `/server` (Express + TS + Prisma + Vitest/Supertest), `/client` (React + Vite + TS + Tailwind + shadcn/ui), `docker-compose.yml`, `server/Dockerfile`, `client/Dockerfile`, `.env.example`, `DEPLOYMENT.md`.