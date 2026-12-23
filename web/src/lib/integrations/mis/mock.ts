import "server-only";
import { nowIso, today } from "@/lib/clock";
import { addDays } from "@/lib/dates";
import { guideOf, isTeammate, projectTitleOf } from "../campus/mock";
import type { Student } from "../campus/types";
import { FACULTY, OFFERINGS, SEMESTERS, STUDENTS, facultyById, hash, heldDates, studentByRoll } from "../mock/world";
import type { MisAdapter, Project } from "./types";

const offeringsOfClass = (classId: string | null) => OFFERINGS.filter((o) => o.classId === classId);

function attendance(s: Student) {
  return offeringsOfClass(s.classId).filter((o) => o.current).map((o) => {
    const held = heldDates(o.id, addDays(today(), -1)).length;
    // The demo student is deliberately short in one course so the warning is visible.
    const rate = s.rollNo === "106124007" && o.code === "CSPE51" ? 0.69 : 0.74 + (hash(`${s.rollNo}${o.id}`) % 26) / 100;
    return { offeringId: o.id, code: o.code, name: o.name, facultyName: o.facultyName, held, attended: Math.round(held * rate), updatedOn: addDays(today(), -1) };
  });
}

function project(s: Student): Project | null {
  const isMtech = s.programme === "MTECH" && s.semester >= 3;
  if (!isMtech && !(s.programme === "BTECH" && s.semester >= 7)) return null;
  const guide = facultyById.get(guideOf(s) ?? "") ?? null;
  const team = isMtech ? [s] : STUDENTS.filter((x) => isTeammate(x, s));
  const title = projectTitleOf(s)!;
  const panel = FACULTY.filter((f) => f.departmentId === s.departmentId && f.id !== guide?.id).slice(1, 4).map((f) => f.name);
  return {
    rollNo: s.rollNo, kind: isMtech ? "MTech project" : "Major project", title,
    abstract: "The work studies the problem on institute data, compares two established methods with a proposed one, and reports accuracy, cost and practical limits.",
    status: "In progress", guide: guide?.name ?? "Not allotted", guideEmail: guide?.email ?? "", coGuide: isMtech ? "Dr. Nandini Iyer" : null, allotmentStatus: guide ? "Guide allotted" : "Awaiting allotment",
    team: team.map((t) => ({ rollNo: t.rollNo, name: t.name })),
    phases: isMtech ? [{ name: "Project Phase I", semester: 3, title, status: "In progress" }, { name: "Project Phase II", semester: 4, title: "To be registered", status: "Not started" }] : [],
    reviews: [
      { name: "Zeroth review", date: "2026-08-21", panel, marks: 18, max: 20, remarks: "Problem is well scoped. Add a baseline from recent literature." },
      { name: "First review", date: "2026-09-25", panel, marks: 25, max: 30, remarks: "Good progress. Report variance across runs." },
      { name: "Second review", date: "2026-10-30", panel, marks: null, max: 30, remarks: null },
      { name: "Final review", date: isMtech ? "2027-04-23" : "2026-11-20", panel, marks: null, max: 20, remarks: null },
    ],
    submissions: [
      { name: "Progress report 1", dueDate: "2026-09-18", status: "Submitted", submittedOn: "2026-09-17" }, { name: "Progress report 2", dueDate: "2026-10-23", status: "Due", submittedOn: null },
      ...(isMtech ? (["Plagiarism report", "Draft thesis", "Final thesis"].map((name, i) => ({ name, dueDate: `2027-0${4 + (i > 0 ? 1 : 0)}-${10 + i * 7}`, status: "Not started" as const, submittedOn: null }))) : [{ name: "Final report", dueDate: "2026-11-16", status: "Not started" as const, submittedOn: null }]),
    ],
    viva: isMtech ? { date: null, examiners: [], result: null } : null,
    publications: isMtech ? [{ title: `A baseline study: ${title.toLowerCase()}`, venue: "National student research symposium", status: "Under review" }] : [],
    internships: isMtech ? [{ organisation: "Regional research laboratory", period: "May 2026 to Jul 2026", role: "Research intern" }] : [],
    assistantship: isMtech ? { duty: "Tutor, Data Structures Laboratory", hoursPerWeek: 8, supervisor: "Dr. Imran Sheikh", hoursThisMonth: 14 } : null,
  };
}

/** Invented records, for showing what the screens would look like with MIS data. Set MIS_MODE=mock to use them. */
export const mockMis: MisAdapter = {
  health: async () => ({ ok: true, checkedAt: nowIso(), message: "Mock data, always available" }),
  getMarks: async (roll) => {
    const s = studentByRoll.get(roll);
    return offeringsOfClass(s?.classId ?? null).map((o) => {
      const sem = SEMESTERS.find((x) => x.id === o.semesterId)!;
      const score = (name: string, max: number, week: number) => {
        const date = addDays(sem.startDate, week * 7 + 2);
        return { name, max, date, scored: date <= today() ? Math.round(max * (0.58 + (hash(`${roll}${o.id}${name}`) % 40) / 100)) : null };
      };
      const components = o.type === "Lab" ? [score("Lab record", 40, 12), score("Lab exam", 60, 16)] : [score("Cycle test 1", 20, 6), score("Cycle test 2", 20, 11), score("Assignment", 10, 14), score("End semester exam", 50, 18)];
      const total = components.reduce((t, c) => t + (c.scored ?? 0), 0);
      return { offeringId: o.id, code: o.code, name: o.name, credits: o.credits, semesterId: o.semesterId, semesterLabel: o.semesterLabel, current: o.current, components, grade: o.current ? null : total >= 88 ? "S" : total >= 78 ? "A" : total >= 68 ? "B" : total >= 58 ? "C" : "D" };
    });
  },
  getAttendance: async (roll) => {
    const s = studentByRoll.get(roll);
    return s ? attendance(s) : [];
  },
  getClassAttendance: async (classId, threshold) => STUDENTS.filter((s) => s.classId === classId).map((s) => {
    const rows = attendance(s);
    const sum = (k: "held" | "attended") => rows.reduce((t, r) => t + r[k], 0);
    return { rollNo: s.rollNo, name: s.name, held: sum("held"), attended: sum("attended"), coursesBelow: rows.filter((r) => r.held && (r.attended / r.held) * 100 < threshold).map((r) => r.code) };
  }),
  getProject: async (roll) => {
    const s = studentByRoll.get(roll);
    return s ? project(s) : null;
  },
};
