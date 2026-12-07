# LMS-NITT — Authoritative Permission Matrix Verification (Tables A–D)

Every row of **Tables A, B, C, and D** from `SPEC.md` (`LMS-NITT.pdf`) is enforced server-side with zero-trust RBAC, scoped assignments, explicit delegations, workflow locks, and immutable audit logging, and verified by automated Vitest + Supertest integration tests.

---

## Table A: Core LMS & Academic Data

| Operation | Backend Route(s) | Automated Verification |
| :--- | :--- | :--- |
| Own profile (View / Limited Edit / Full Edit Admin) | `GET /api/v1/profile`, `PATCH /api/v1/profile` | [phase1-rbac.test.ts](server/tests/phase1-rbac.test.ts) (Test 5) |
| View department/programme data | `GET /api/v1/departments`, `GET /api/v1/programmes`, `GET /api/v1/courses`, `GET /api/v1/course-offerings` | [phase1-rbac.test.ts](server/tests/phase1-rbac.test.ts) |
| Manage programmes & departments | `POST/PATCH/DELETE /api/v1/departments`, `POST/PATCH/DELETE /api/v1/programmes` | [phase1-rbac.test.ts](server/tests/phase1-rbac.test.ts) (Test 2 & 5) |
| Manage user accounts | `GET/POST/PATCH/DELETE /api/v1/users` | [phase1-rbac.test.ts](server/tests/phase1-rbac.test.ts) (Test 1, 2 & 5) |
| Assign & revoke roles (incl. Dual-Hatting) | `POST /api/v1/users/:id/roles`, `DELETE /api/v1/users/:id/roles/:assignmentId`, `GET /api/v1/auth/me` | [phase1-rbac.test.ts](server/tests/phase1-rbac.test.ts) (Test 1 & 4) |
| Configure LMS settings | `GET /api/v1/settings`, `PUT/PATCH /api/v1/settings` | [phase1-rbac.test.ts](server/tests/phase1-rbac.test.ts) (Test 1), [phase6-admin-reports.test.ts](server/tests/phase6-admin-reports.test.ts) (Test 5) |
| View audit logs (Scoped: Own / Dept / Academic / System) | `GET /api/v1/audit-logs` | [phase1-rbac.test.ts](server/tests/phase1-rbac.test.ts) (Test 1 & 3) |
| Export administrative reports (Dept / Institute / System) | `GET /api/v1/reports/administrative`, `GET /api/v1/reports/administrative/export`, `GET /api/v1/reports/history` | [phase6-admin-reports.test.ts](server/tests/phase6-admin-reports.test.ts) (Test 2, 3 & 4) |

---

## Table B: Learning Materials

| Operation | Backend Route(s) | Automated Verification |
| :--- | :--- | :--- |
| View published materials (Admin: technical metadata only) | `GET /api/v1/materials`, `GET /api/v1/materials/:id` | [phase2-materials.test.ts](server/tests/phase2-materials.test.ts) (Test 1 & 4) |
| Upload materials (Assigned Faculty / Dual-Hatted HoD only) | `POST /api/v1/materials` | [phase2-materials.test.ts](server/tests/phase2-materials.test.ts) (Test 1 & 2) |
| Edit material metadata / upload new version | `PATCH /api/v1/materials/:id`, `POST /api/v1/materials/:id/versions` | [phase2-materials.test.ts](server/tests/phase2-materials.test.ts) (Test 5) |
| Delete / archive material (Admin: technical retention only) | `POST /api/v1/materials/:id/archive` | [phase2-materials.test.ts](server/tests/phase2-materials.test.ts) (Test 4) |
| Publish / unpublish materials (Faculty / Delegated HoD) | `PATCH /api/v1/materials/:id/publish` | [phase2-materials.test.ts](server/tests/phase2-materials.test.ts) (Test 1, 2 & 3) |
| Export / download material (Admin denied `403`) | `GET /api/v1/materials/:id/versions/:versionId/download` | [phase2-materials.test.ts](server/tests/phase2-materials.test.ts) (Test 1, 4 & 5) |

---

## Table C: Timetable Management

| Operation | Backend Route(s) | Automated Verification |
| :--- | :--- | :--- |
| View published timetable (Scoped) | `GET /api/v1/timetables/published` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 5) |
| Create timetable draft / HoD proposal (LMS setting gated) | `POST /api/v1/timetables/drafts` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 1, 2 & 6) |
| Edit draft & run automated conflict detection | `POST/PATCH/DELETE /api/v1/timetables/drafts/:id/entries` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 1, 2 & 6) |
| Submit timetable (blocked if empty or clashes exist) | `POST /api/v1/timetables/drafts/:id/submit` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 1 & 3) |
| Approve / reject timetable (HoD or delegated Dean) | `POST /api/v1/timetables/drafts/:id/review` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 3) |
| Publish timetable (Dean Academics only) | `POST /api/v1/timetables/drafts/:id/publish` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 3, 4 & 6) |
| Request timetable change & Dean review | `GET/POST /api/v1/timetables/change-requests`, `PATCH /api/v1/timetables/change-requests/:id` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 5 & 6) |
| Withdraw published timetable (Dean Academics only) | `POST /api/v1/timetables/drafts/:id/withdraw` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 4 & 6) |
| Export timetable (Scoped CSV & `.ics`) | `GET /api/v1/timetables/export?format=csv\|ics` | [phase3-timetable.test.ts](server/tests/phase3-timetable.test.ts) (Test 5) |

---

## Table D: Assessments, Marks, Projects & Ph.D. Viva

| Operation | Backend Route(s) | Automated Verification |
| :--- | :--- | :--- |
| View own published marks (Student only, no leaks) | `GET /api/v1/assessments/my-marks` | [phase4-assessments.test.ts](server/tests/phase4-assessments.test.ts) (Test 1) |
| View marks for course (Student & Admin `403`) | `GET /api/v1/assessments/courses/:courseOfferingId/marks` | [phase4-assessments.test.ts](server/tests/phase4-assessments.test.ts) (Test 1 & 5) |
| Create & edit assessment config / components before lock | `GET/POST/PATCH /api/v1/assessments/configs`, `POST/PATCH /api/v1/assessments/components`, `POST /lock` | [phase4-assessments.test.ts](server/tests/phase4-assessments.test.ts) (Test 2) |
| Enter / edit marks before lock | `PUT /api/v1/assessments/components/:componentId/marks` | [phase4-assessments.test.ts](server/tests/phase4-assessments.test.ts) (Test 2 & 5) |
| Approve / finalize marks (HoD / Dean / delegated) | `POST /api/v1/assessments/components/:componentId/approve` | [phase4-assessments.test.ts](server/tests/phase4-assessments.test.ts) (Test 2, 3 & 5) |
| Publish marks (Dean / delegated) | `POST /api/v1/assessments/components/:componentId/publish` | [phase4-assessments.test.ts](server/tests/phase4-assessments.test.ts) (Test 3, 4 & 5) |
| Correct published marks (Request → HoD Review → Dean Decide) | `POST /corrections`, `PATCH /corrections/:id/hod-review`, `PATCH /corrections/:id/decide` | [phase4-assessments.test.ts](server/tests/phase4-assessments.test.ts) (Test 1, 3, 4 & 5) |
| View own project-review results (Published only) | `GET /api/v1/projects` | [phase5-projects-phd.test.ts](server/tests/phase5-projects-phd.test.ts) (Test 1 & 5) |
| Schedule project reviews | `POST /api/v1/projects/:projectId/reviews` | [phase5-projects-phd.test.ts](server/tests/phase5-projects-phd.test.ts) (Test 1 & 2) |
| Enter project-review results (Supervisor / Panel / Delegated) | `PATCH /api/v1/projects/reviews/:reviewId/results` | [phase5-projects-phd.test.ts](server/tests/phase5-projects-phd.test.ts) (Test 1 & 2) |
| View own Ph.D. evaluation status (Published only) | `GET /api/v1/phd/scholars` | [phase5-projects-phd.test.ts](server/tests/phase5-projects-phd.test.ts) (Test 4 & 5) |
| Record first-semester Ph.D. evaluation & comprehensive viva | `PUT /api/v1/phd/scholars/:studentId/evaluations/:evaluationType` | [phase5-projects-phd.test.ts](server/tests/phase5-projects-phd.test.ts) (Test 3, 4 & 5) |
| Export assessment reports (Admin: technical summary only) | `GET /api/v1/assessments/export?format=csv` | [phase4-assessments.test.ts](server/tests/phase4-assessments.test.ts) (Test 5) |
