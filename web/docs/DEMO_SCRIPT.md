# Demo script

About 13 minutes. Run `npm run dev`, open http://localhost:3000 and use the demo users on the sign-in page. The clock is fixed at Thursday, 15 Oct 2026, 10:40, so a class is always in progress. To show it on a real database, run `npm run db:local` first.

1. **Faculty, Dr. Meena Raghavan (4 minutes).** The dashboard opens on the class that is running now. Choose **Take attendance**. Type `007, 15, 99` in quick entry: two students light up and 99 is flagged. Press Enter, clear the box, then **Save draft**. Point out the note that official attendance is in MIS. Reload to show nothing is lost. Open **Pending MIS updates** and mark one session as entered.
2. **Learning materials (1 minute).** Still as faculty, upload any PDF to CSPC51, Section A, and publish it.
3. **Student, Ananya Krishnan (2 minutes).** The bell shows the new material. **Marks and attendance in MIS** opens the MIS website, because the LMS has no access to those records. Press Ctrl+K and search for "subnetting".
4. **Class Representative, Rahul Verma (1 minute).** **Mark today's classes** shows only classes that have started. Mark one as taken by a substitute.
5. **HOD, Dr. S. Venkatesh (2 minutes).** Switch from **My Teaching** to **Department**. Open **Reschedule a working day**, move Friday 23 Oct to Sunday 25 Oct, preview, and confirm. Approve a timetable under **Department timetables**.
6. **Dean, Prof. Lakshmi Narayanan (1 minute).** Upload the academic calendar PDF, check the days the LMS read from it, and publish. Sign in as a student to see it and download the PDF. Allot a guide to a PhD scholar.
7. **PhD scholar, Arvind Ramanathan (1 minute).** **PhD workspace** shows the milestones from the PhD team.
8. **Super user (1 minute).** The **Full activity log** lists everything you just did. **Integration status** shows where each system's data comes from.

To show access control, copy the address of `/admin/users` and open it as a student.
