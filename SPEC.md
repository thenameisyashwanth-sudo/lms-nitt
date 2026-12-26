# LMS-NITT functional specification

This document describes the behaviour of the current React client and Express API. The [README](README.md) covers local setup and the [deployment guide](DEPLOYMENT.md) covers operating the application. The demonstration uses local PostgreSQL data. Live institute connections are pending.

## 1. System responsibilities

| Record | Responsible system | LMS behaviour |
| --- | --- | --- |
| Identity, teaching assignments and enrolments | Local records pending the common database | Resolve the active appointment and match users to classes. |
| Materials, attendance drafts, academic calendar and UG/PG guides | LMS | Store changes and show them to the permitted audience. |
| Official attendance and marks | MIS | Keep attendance drafts separate. Show published sample results in development and tests. Provide the Student MIS link for official records. |
| Weekly timetable | Timetable Management System | Display published sample schedules. Record a local exception when a department moves a whole working day. |
| Doctoral supervision and research | Ph.D. Scholar Lifecycle System | Display available sample registration, supervision, committee and timeline information. |

The [common records adapter](server/src/services/campusRecords.ts) reads local records. The [MIS results route](server/src/routes/misResults.ts) reads local marks only outside production. Neither establishes a connection to an institute service.

## 2. Access and academic records

### Table A. Accounts and appointments

| Active appointment | Main scope | Activity and reports |
| --- | --- | --- |
| Student, including Ph.D. scholar | Own profile, enrolments and personal academic records | No administrative reports or activity log by default |
| Faculty | Assigned teaching and supervision duties | Own activity |
| Department HoD | Assigned department | Department activity and reports |
| Dean (Academics) | Institute academic oversight | Academic activity and institute reports |
| System administrator | Accounts, appointments, delegations, settings and technical operations | System activity and administrative reports |

- An account can hold several appointments. A department HoD switches to a teaching appointment to upload material or mark attendance. A doctoral committee appointment limits the scholar list to the relevant assignments.
- The server checks permissions and record scope on each request, including downloads. Revoked or inactive appointments do not grant access. Delegations are subject to permission, scope and validity checks.
- Director and Registrar appointments are disabled. The student records API returns HTTP 403. There is no Class Representative attendance role.
- Personal activity views omit IP addresses, browser details and internal entity identifiers. Reports summarise authorised records and support semester filtering, printing and CSV export.

### Catalogue and enrolment

The 2025 workbook covers nine B.Tech. programmes and Architecture. Its 1,186 imported course codes correspond to 1,306 programme curriculum entries. Supporting units can own shared courses without having their own undergraduate programme.

A `Course` stores the canonical code, title, credits and department. A `ProgrammeCurriculumEntry` links the course to a programme and curriculum year and stores its category, recommended semester and prerequisites. For example, HSIR11 falls in semester one for Chemical Engineering and semester two for Computer Science and Engineering.

The catalogue supports search, pagination and filters for department, programme, year, category and semester. Only 2025 is currently available. A catalogue entry alone grants no class access. A semester offering identifies a particular class, and enrolments and teaching assignments determine who sees it.

## 3. Teaching and scheduling

### Table B. Learning materials and attendance

| Action | Who can perform it | Result |
| --- | --- | --- |
| Upload a file for an assigned class | Faculty | A successful upload publishes immediately to enrolled students. |
| Update a resource | Authorised faculty | Edit details, add a file version, inspect history, unpublish, republish or archive. |
| Download a published file | Enrolled students and authorised teaching faculty | The server checks access even for a copied link. |
| Record a session | Assigned faculty | Choose the course, date and time. Mark each student present or absent and save the draft. |
| Correct or export a register | Assigned faculty | Update or export the LMS draft. No submission to MIS occurs. |
| Read attendance | Student or department HoD | Students see only their own entries. HoDs have read-only departmental access. |

Materials have no draft or approval stage. The LMS prevents attendance entry for a future date. The date and time distinguish separate meetings of the same class.

### Table C. Timetable and academic calendar

| Operation | Responsibility |
| --- | --- |
| Create, approve, publish or revise a weekly timetable | Timetable team, outside the LMS |
| Allocate rooms, reschedule individual classes or request permanent changes | Outside the LMS |
| Read and export a published week | Students see enrolled classes, faculty see assigned teaching, HoDs see their department, and the Dean and administrator can browse departments. |
| Move a whole working day | Department HoD only, without Dean approval |
| Add, edit or remove calendar events and holidays | Dean (Academics) only |
| Propose a departmental calendar change | HoD submits a request for the Dean to review. |

**Working-day example.** The HoD selects the original date in Daily Schedule, enters the replacement date and a reason, and confirms the move. The affected classes appear on the new date. Faculty and students receive notifications, and their daily dashboards reflect the change. The following week keeps its original pattern. The API accepts only `FULL_DAY` at `POST /api/v1/timetables/one-day-alterations/direct`.

The weekly view separates departments, highlights the current weekday for the active semester and supports print, CSV and calendar export. The dashboard uses the dated schedule for upcoming classes. A calendar announcement alone does not move classes.

Calendar visibility follows the audience and appointment. Printing a month produces that month. Printing a full semester uses the selected semester.

## 4. Results, projects and research

### Table D. Academic record boundaries

| Area | Available in the LMS | Handled elsewhere or disabled |
| --- | --- | --- |
| Marks and results | Student and scholar access to their own published current-term sample marks in development and tests. Production provides the Student MIS link. | MIS handles assessment entry, calculation, corrections and publication. |
| UG and PG projects | Department HoDs record projects and assign or update guides. Students see their project and guide. Faculty see assigned projects. HoDs and the Dean can search within their scope. | Project review scheduling and grading are disabled. |
| Doctoral records | Scholars see their own record. Guides and co-guides see supervised scholars. Committee members use their committee appointment. HoDs and the Dean can search within their respective scopes. | The doctoral system manages guide and co-guide allotment, committees, coursework, examinations, progress reviews and decisions. |

The research timeline uses available registration and expected completion dates. It is a planning aid. Missing dates do not establish a deadline or an eligibility decision.

## 5. Implementation and verification

The [API mounts](server/src/app.ts) and [authentication middleware](server/src/middleware/auth.middleware.ts) determine access alongside each route. Historical database tables and permission names remain for compatibility. Their presence does not enable retired workflows.

- `GET /api/v1/mis-results/current` requires a student appointment and accepts no query parameters. Production returns an unavailable source. The local assessments API returns HTTP 403.
- `GET /api/v1/phd/scholars` provides the scoped doctoral view. Doctoral writes are blocked.
- Published timetable reads and exports remain available. Local draft, room management and change-request routes are blocked.

See [verification instructions](README.md#verification) and the [integration tests](server/tests). Before live use, confirm the common database identifiers, MIS permissions, timetable revision rules and doctoral visibility rules with the responsible teams. Compare records under each appointment against the approved source.
