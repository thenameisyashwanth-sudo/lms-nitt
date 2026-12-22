# Build plan

Each phase ends with lint, type check, tests, a build and screenshots at 1440px and 390px.

| Phase | What it covers | State |
|---|---|---|
| 1. Foundation | Design tokens, shell, demo login, permission matrix with tests, adapters with mock data, contracts | Done |
| 2. Common features | Dashboards, calendar and editor, timetable, reports, activity, notifications, search | Done |
| 3. Attendance assistant | Four ways to mark, autosave, drafts, pending MIS list, exports | Done |
| 4. Learning materials | Upload, versions, publish, archive, filters, class-only downloads | Done |
| 5. Academics | Courses, marks, official attendance, projects, PhD workspace | Done |
| 6. Governance | HOD department view and rescheduling, Dean overview and guide allotment, CR marking, administration | Done |
| 7. Polish | End-to-end and accessibility tests, performance, README, demo script | Done, except that the student dashboard scores 84 in Lighthouse on a simulated phone (goal 90) |

## Decisions made with a default

These are marked `TODO(confirm)` in the code.

| Question | What we did | Where |
|---|---|---|
| Names of matrix rows 5 and 6 | "Course Material" and "Guide / Project Allotment" | `src/lib/permissions.ts` |
| CR login | Same login as the student, with an extra role | `src/lib/permissions.ts` |
| Does the HOD create timetables? | No. The HOD approves, asks for changes and publishes | `department/timetables` |
| Who builds rescheduling? | We do, through `TimetableAdapter.rescheduleDay()` | `department/reschedule` |
| Projects item when there is no project | Always visible, with "No project assigned yet" | `projects` |
| How systems connect | REST for MIS and Timetable, an embedded page for PhD | `docs/INTEGRATION_CONTRACTS.md` |
| MIS bulk attendance format | CSV with `roll_no,status` | `src/lib/exports/reports.ts` |
| Sign-in | Google Workspace, `nitt.edu` only | `src/auth.ts` |
| Where the Dean's guide allotments go | Saved in MIS, then the PhD system is told | `src/app/actions/department.ts` |
| MTech project items | All listed items are shown | `projects` |
| Semester dates | Owned by MIS, read only in the LMS | `admin/settings` |

## Before going live

1. The institute logo file, placed at `public/brand/nitt-logo.svg`. Until then a neutral slot shows.
2. A Google Workspace OAuth client, from the institute's IT team.
3. A PostgreSQL database and a place for uploads. Local disk works for one server; use another `StorageAdapter` for more.
4. Answers from the MIS, Timetable and PhD teams on the contracts.
5. User accounts. A person must exist under Users and roles before they can sign in.
