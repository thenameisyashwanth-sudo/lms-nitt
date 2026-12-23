# Brief: common database, Timetable, PhD and MIS

This brief replaces the parts of the original plan that assumed we could read MIS.

## What changed

1. Every CDI internship project had its own database. One team now builds a **common database** (about 70 tables) that replaces them all. The LMS data must live there too, and the next batch will continue from it.
2. We will **not** get access to MIS data. Marks, official attendance and project reviews cannot be shown inside the LMS.
3. The LMS is the front door: Timetable, PhD and MIS are reached from it.

## What to build

1. **Our tables in the common database.** All LMS tables sit in their own PostgreSQL schema, `lms`, with plain `snake_case` names, so they cannot clash with anyone else's tables.
2. **Shared data from the common database.** Students, staff, classes, courses, timetables and PhD milestones are read from a schema called `campus`. It holds views with agreed names and columns. The database team points the views at their real tables, so our code does not change when their tables do.
3. **MIS as a link.** Wherever a page needs MIS data, it says so in one line and opens https://misreg.nitt.edu/STUDENTREG in a new tab. No made-up marks or attendance.
4. **Timetable and PhD** read from the common database, with a link to open each team's own app. An HTTP mode stays available for a team that prefers an API.
5. **A prototype anyone can run**, with one command that starts a local PostgreSQL holding stand-in data.

## Rules

- Each team writes only to its own schema and reads the others through views. The LMS has read-only access to `campus`.
- What the LMS decides (guide allotments, moved working days, changes to single classes, timetable approvals) is saved in `lms`. Other teams read it from there.
- The roll number identifies a student, and the faculty id identifies a member of staff, in every system.
- Ask only for what we show. We do not request date of birth, blood group, address, guardian or CGPA.
- If one system is down, only its own panel shows an error.
- Our database commands must never change a table outside `lms`.

## Done when

- The app runs on PostgreSQL with shared data, timetable and PhD milestones all read from the database.
- Every former MIS screen leads to the MIS website.
- A moved working day, a timetable approval and a guide allotment are saved to the database and shown again after a restart.
- Lint, type check, unit tests, browser tests and the build pass.
- `docs/TEAM_MEETINGS.md` says what to ask each team and what to give them.
