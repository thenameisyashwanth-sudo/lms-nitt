import "server-only";
import { forbidden, notFound } from "next/navigation";
import { nowIst } from "@/lib/clock";
import { DAY_NAMES, fmtDate, fmtDateTime, fmtRange, isIsoDate } from "@/lib/dates";
import { campus, mis, timetable } from "@/lib/integrations";
import type { Timetable, TimetableTarget } from "@/lib/integrations/timetable/types";
import { can } from "@/lib/permissions";
import { filterActivity, filterCrRecords, filterDrafts } from "@/lib/services/queries";
import { getCalendar } from "@/lib/services/calendar";
import { getSettings } from "@/lib/services/settings";
import { hasRole, myOfferings, myTimetable, type Viewer } from "@/lib/session";
import { store } from "@/lib/store";

export interface ReportSection { heading?: string; note?: string; columns: string[]; rows: (string | number)[][]; /** Relative column widths */ widths?: number[] }
export interface Report { title: string; subtitle: string; file: string; landscape?: boolean; sections: ReportSection[]; timetable?: Timetable }
export type Params = Record<string, string | undefined>;
export const REPORT_KINDS = ["calendar", "timetable", "attendance", "syllabus", "course-plan", "attendance-draft", "pending-mis", "faculty-attendance", "my-activity", "department-activity", "audit-log"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const allow = (yes: boolean) => { if (!yes) forbidden(); };

/** May this viewer open this timetable? Own class or own teaching; the HOD's department; everyone for Dean and admin. */
export async function canSeeTimetable(v: Viewer, t: TimetableTarget): Promise<boolean> {
  const mine = await myTimetable(v);
  if (mine && mine.scope === t.scope && mine.id === t.id) return true;
  if (hasRole(v, "DEAN") || hasRole(v, "SUPER_USER")) return true;
  if (!hasRole(v, "HOD") || !v.departmentId) return false;
  const list = t.scope === "class" ? await campus.listClasses(v.departmentId) : await campus.listFaculty(v.departmentId);
  return list.some((x) => x.id === t.id);
}

export function timetableGrid(t: Timetable): ReportSection {
  return {
    columns: ["Day", ...t.slots.map((s) => `${s.start} to ${s.end}`)], widths: [1.1, ...t.slots.map(() => 1.4)],
    rows: [1, 2, 3, 4, 5].map((d) => [DAY_NAMES[d], ...t.slots.map((s) => t.entries.filter((e) => e.day === d && e.slot === s.index).map((e) => `${e.code}\n${e.room}`).join("\n") || "")]),
  };
}

/** One definition per report. The screen, the PDF and the spreadsheet all come from here. */
export async function buildReport(v: Viewer, kind: ReportKind, p: Params): Promise<Report> {
  switch (kind) {
    case "calendar": {
      allow(can(v, "calendar", "read"));
      const { events, version } = await getCalendar();
      const rows = events.filter((e) => (!p.type || e.type === p.type) && (!p.from || e.endDate >= p.from) && (!p.to || e.startDate <= p.to));
      return { title: "Academic calendar", subtitle: version ? `Version ${version.version}, published ${fmtDate(version.publishedAt)}` : "Not published yet", file: "academic-calendar", sections: [{ columns: ["Date", "Event", "Type", "Details"], widths: [1.7, 2.2, 0.8, 2.3], rows: rows.map((e) => [fmtRange(e.startDate, e.endDate), e.title, e.type, e.description]) }] };
    }
    case "timetable": {
      allow(can(v, "timetable", "read"));
      const target: TimetableTarget | null = p.id && (p.scope === "class" || p.scope === "faculty") ? { scope: p.scope, id: p.id } : await myTimetable(v);
      if (!target) notFound();
      allow(await canSeeTimetable(v, target));
      const t = await timetable.getTimetable(target, p.version);
      if (!t) notFound();
      const courses = [...new Map(t.entries.map((e) => [e.offeringId, e])).values()];
      return { title: `Timetable: ${t.title}`, subtitle: `${t.version.semesterLabel}, in force from ${fmtDate(t.version.effectiveFrom)}${t.version.effectiveTo ? ` to ${fmtDate(t.version.effectiveTo)}` : ""}`, file: `timetable-${target.id}-${t.version.id}`.toLowerCase(), landscape: true, timetable: t, sections: [timetableGrid(t), { heading: "Courses", columns: ["Code", "Course", "Faculty", "Class"], widths: [1, 3, 2, 3], rows: courses.map((e) => [e.code, e.name, e.facultyName, e.classLabel]) }] };
    }
    case "attendance": {
      const { lowAttendance } = await getSettings();
      allow(can(v, "studentAttendance", "read"));
      if (hasRole(v, "STUDENT") && v.misId) {
        const rows = (await mis.getAttendance(v.misId)).filter((r) => !p.course || r.code === p.course);
        return { title: "Attendance report", subtitle: `${v.name}, ${v.misId}. Official record from MIS.`, file: "attendance-report", sections: [{ columns: ["Code", "Course", "Faculty", "Held", "Attended", "Percent", "Status"], widths: [1, 2.6, 1.8, 0.7, 0.9, 0.8, 1.1], rows: rows.map((r) => [r.code, r.name, r.facultyName, r.held, r.attended, pct(r.attended, r.held), pct(r.attended, r.held) < lowAttendance ? `Below ${lowAttendance}%` : "Good"]) }] };
      }
      if (hasRole(v, "FACULTY")) {
        const rows = await filterDrafts(v, p);
        return { title: "Attendance drafts", subtitle: "Draft. Official attendance is recorded in MIS.", file: "attendance-drafts", sections: [{ columns: ["Date", "Time", "Course", "Class", "Present", "Absent", "Total", "Status"], widths: [1.1, 1.2, 0.9, 2.6, 0.7, 0.7, 0.6, 1.2], rows: rows.map((d) => [fmtDate(d.date), `${d.startTime} to ${d.endTime}`, d.courseCode, d.classLabel, d.total - d.absentees.length, d.absentees.length, d.total, d.status]) }] };
      }
      const classes = await campus.listClasses(v.departmentId ?? "none");
      const cls = p.class ? classes.find((c) => c.id === p.class) : classes[0];
      if (!cls) notFound();
      const rows = await mis.getClassAttendance(cls.id, lowAttendance);
      return { title: "Class attendance summary", subtitle: `${cls.label}. Official record from MIS.`, file: `attendance-${cls.id}`.toLowerCase(), sections: [{ columns: ["Roll number", "Name", "Held", "Attended", "Percent", `Courses below ${lowAttendance}%`], widths: [1.2, 2, 0.7, 0.9, 0.8, 2.2], rows: rows.map((r) => [r.rollNo, r.name, r.held, r.attended, pct(r.attended, r.held), r.coursesBelow.join(", ") || "None"]) }] };
    }
    case "syllabus":
    case "course-plan": {
      allow(can(v, "courses", "read"));
      if (!(await myOfferings(v)).some((o) => o.id === p.id)) notFound();
      const o = await campus.getOffering(p.id!);
      if (!o) notFound();
      const base = { subtitle: `${o.code} ${o.name}, ${o.credits} credits, ${o.classLabel}`, file: `${kind}-${o.code}`.toLowerCase() };
      return kind === "syllabus"
        ? { ...base, title: "Syllabus", sections: [{ note: o.objectives, columns: ["Unit", "Title", "Topics", "Hours"], widths: [0.5, 1.8, 4, 0.6], rows: o.syllabus.map((u) => [u.unit, u.title, u.topics, u.hours]) }, { heading: "Books", columns: ["Title"], rows: o.textbooks.map((t) => [t]) }] }
        : { ...base, title: "Course plan", sections: [{ columns: ["Week", "Starts", "Topic", "Unit", "Assessment"], widths: [0.6, 1.1, 3.4, 0.5, 1.2], rows: o.coursePlan.map((w) => [w.week, fmtDate(w.startDate), w.topic, w.unit, w.assessment ?? ""]) }] };
    }
    case "attendance-draft": {
      allow(can(v, "studentAttendance", "write"));
      const d = p.id ? await store.attendanceDraft.get(p.id) : null;
      if (!d || d.facultyId !== v.misId) notFound();
      const roster = await campus.getRoster(d.offeringId);
      const absent = new Set(d.absentees);
      // TODO(confirm): MIS bulk upload format. Default is roll_no,status.
      return { title: "Draft attendance", subtitle: `${d.courseCode} ${d.courseName}, ${d.classLabel}, ${fmtDate(d.date)}, ${d.startTime} to ${d.endTime}. Draft: official attendance is recorded in MIS.`, file: `attendance-${d.courseCode}-${d.date}-${d.startTime.replace(":", "")}`.toLowerCase(), sections: [{ columns: p.format === "csv" ? ["roll_no", "status"] : ["Roll number", "Register number", "Name", "Status"], rows: roster.map((s) => { const status = absent.has(s.rollNo) ? "Absent" : "Present"; return p.format === "csv" ? [s.rollNo, status] : [s.rollNo, s.registerNo, s.name, status]; }) }] };
    }
    case "pending-mis": {
      allow(can(v, "studentAttendance", "write"));
      const rows = await store.attendanceDraft.find({ facultyId: v.misId ?? "", status: "Not yet in MIS" }, { orderBy: "date" });
      return { title: "Pending MIS updates", subtitle: "Draft attendance that is not yet in MIS", file: "pending-mis-updates", sections: [{ columns: ["Date", "Time", "Course", "Class", "Absent", "Total", "Absentee roll numbers"], widths: [1, 1.2, 0.8, 2, 0.6, 0.5, 3], rows: rows.map((d) => [fmtDate(d.date), `${d.startTime} to ${d.endTime}`, d.courseCode, d.classLabel, d.absentees.length, d.total, d.absentees.join(", ") || "None"]) }] };
    }
    case "faculty-attendance": {
      allow(can(v, "facultyAttendance", "read"));
      const rows = await filterCrRecords(v, p);
      return { title: "Faculty attendance", subtitle: "Recorded by Class Representatives", file: "faculty-attendance", landscape: true, sections: [{ columns: ["Date", "Time", "Course", "Class", "Faculty", "Status", "Substitute", "Remark"], widths: [1, 1.1, 0.9, 2.3, 1.6, 1, 1.4, 1.7], rows: rows.map((r) => [fmtDate(r.date), `${r.startTime} to ${r.endTime}`, r.courseCode, r.classLabel, r.facultyName, r.status, r.substituteName ?? "", r.remark ?? ""]) }] };
    }
    case "my-activity":
    case "department-activity":
    case "audit-log": {
      const scope = kind === "my-activity" ? "mine" : kind === "department-activity" ? "department" : "all";
      allow(scope === "mine" || can(v, scope === "department" ? "departmentActivity" : "auditLog", "read"));
      const rows = await filterActivity(v, scope, p);
      return { title: scope === "mine" ? "My activity" : scope === "department" ? `Department activity: ${v.departmentId}` : "Full activity log", subtitle: `${rows.length} entries`, file: kind, landscape: true, sections: [{ columns: ["When (IST)", "Person", "Role", "Module", "Action", "Details"], widths: [1.4, 1.6, 1, 1.4, 1, 4], rows: rows.map((a) => [fmtDateTime(a.at), a.userName, a.role, a.module, a.action, a.message]) }] };
    }
  }
}

export const cleanParams = (q: Iterable<[string, string]>): Params => Object.fromEntries([...q].filter(([k, x]) => x && x.length <= 200 && (!["from", "to", "date"].includes(k) || isIsoDate(x))));
export const stamp = () => { const n = nowIst(); return `${fmtDate(n.date)}, ${n.time} IST`; };
