import { mockCampus } from "@/lib/integrations/campus/mock";
import type { CampusAdapter } from "@/lib/integrations/campus/types";
import { mockMis } from "@/lib/integrations/mis/mock";
import type { MisAdapter } from "@/lib/integrations/mis/types";
import { mockPhd } from "@/lib/integrations/phd/mock";
import type { PhdAdapter } from "@/lib/integrations/phd/types";
import { mockTimetable } from "@/lib/integrations/timetable/mock";
import type { TimetableAdapter } from "@/lib/integrations/timetable/types";

/** One row per adapter method. The contract document and the http adapter test both come from this list. */
export interface Endpoint<A> {
  method: keyof A & string;
  /** What the other team must serve, with {placeholders} */
  http: string;
  /** The concrete request the example uses */
  path: string;
  body?: unknown;
  call: (a: A) => Promise<unknown>;
  note?: string;
}
const ROLL = "106124007", MTECH = "206125004", PHD = "406124002", FAC = "CSE-F02", CLS = "CSE-BTECH-2024-A", OFF = `CSPC51-${CLS}`;

export const CAMPUS: Endpoint<CampusAdapter>[] = [
  { method: "listDepartments", http: "GET /departments", path: "/departments", call: (a) => a.listDepartments() },
  { method: "listSemesters", http: "GET /semesters", path: "/semesters", call: (a) => a.listSemesters(), note: "Newest first. Exactly one has `current: true`." },
  { method: "listClasses", http: "GET /classes?departmentId={id}", path: "/classes?departmentId=CSE", call: (a) => a.listClasses("CSE"), note: "`departmentId` is optional." },
  { method: "listFaculty", http: "GET /faculty?departmentId={id}", path: "/faculty?departmentId=CSE", call: (a) => a.listFaculty("CSE"), note: "`departmentId` is optional." },
  { method: "getFaculty", http: "GET /faculty/{facultyId}", path: `/faculty/${FAC}`, call: (a) => a.getFaculty(FAC), note: "`null` when there is no such person." },
  { method: "listStudents", http: "GET /students?departmentId={id}&classId={id}", path: `/students?classId=${CLS}`, call: (a) => a.listStudents({ classId: CLS }) },
  { method: "getStudent", http: "GET /students/{rollNo}", path: `/students/${ROLL}`, call: (a) => a.getStudent(ROLL), note: "`null` when there is no such student." },
  { method: "listOfferings", http: "GET /offerings?rollNo={id} or ?facultyId={id} or ?departmentId={id}", path: `/offerings?rollNo=${ROLL}`, call: (a) => a.listOfferings({ rollNo: ROLL }), note: "The LMS sends exactly one filter. Past semesters are included. This list decides which courses and materials a person can open, so it must be complete and correct." },
  { method: "getOffering", http: "GET /offerings/{offeringId}", path: `/offerings/${OFF}`, call: (a) => a.getOffering(OFF) },
  { method: "getRoster", http: "GET /offerings/{offeringId}/roster", path: `/offerings/${OFF}/roster`, call: (a) => a.getRoster(OFF), note: "In roll number order." },
  { method: "getDoctoralCommittee", http: "GET /students/{rollNo}/doctoral-committee", path: `/students/${PHD}/doctoral-committee`, call: (a) => a.getDoctoralCommittee(PHD) },
  { method: "listAllotments", http: "GET /allotments?departmentId={id}&programme={BTECH|MTECH|PHD}&guideId={id}", path: "/allotments?programme=PHD", call: (a) => a.listAllotments({ programme: "PHD" }), note: "All filters are optional." },
  { method: "listDepartmentStats", http: "GET /department-stats", path: "/department-stats", call: (a) => a.listDepartmentStats() },
  { method: "listAnnouncements", http: "GET /announcements", path: "/announcements", call: (a) => a.listAnnouncements() },
  { method: "setAllotment", http: "PUT /allotments/{rollNo}", path: `/allotments/${PHD}`, body: { guideId: FAC, by: "Prof. Lakshmi Narayanan" }, call: (a) => a.setAllotment({ rollNo: PHD, guideId: FAC, by: "Prof. Lakshmi Narayanan" }), note: "Returns the saved allotment. `by` is the name for your audit trail." },
];
export const MIS: Endpoint<MisAdapter>[] = [
  { method: "getMarks", http: "GET /students/{rollNo}/marks", path: `/students/${ROLL}/marks`, call: (a) => a.getMarks(ROLL), note: "`scored` is `null` until the mark is released." },
  { method: "getAttendance", http: "GET /students/{rollNo}/attendance", path: `/students/${ROLL}/attendance`, call: (a) => a.getAttendance(ROLL), note: "Current semester." },
  { method: "getClassAttendance", http: "GET /classes/{classId}/attendance?threshold={percent}", path: `/classes/${CLS}/attendance?threshold=75`, call: (a) => a.getClassAttendance(CLS, 75), note: "`coursesBelow` lists the course codes under the threshold." },
  { method: "getProject", http: "GET /students/{rollNo}/project", path: `/students/${MTECH}/project`, call: (a) => a.getProject(MTECH), note: "`null` when no project is assigned." },
];
const T = { scope: "class", id: CLS } as const;
export const TIMETABLE: Endpoint<TimetableAdapter>[] = [
  { method: "getSlots", http: "GET /slots", path: "/slots", call: (a) => a.getSlots() },
  { method: "getTimetable", http: "GET /timetables/{class|faculty}/{id}?versionId={id}", path: `/timetables/class/${CLS}`, call: (a) => a.getTimetable(T), note: "Without `versionId`, the version in force. `day` is 1 for Monday to 5 for Friday. `null` when there is none." },
  { method: "listVersions", http: "GET /timetables/{class|faculty}/{id}/versions", path: `/timetables/class/${CLS}/versions`, call: (a) => a.listVersions(T), note: "Newest first." },
  { method: "getSessions", http: "GET /timetables/{class|faculty}/{id}/sessions?date={YYYY-MM-DD}", path: `/timetables/class/${CLS}/sessions?date=2026-10-15`, call: (a) => a.getSessions(T, "2026-10-15"), note: "The real classes on one date, after holidays and moved days are applied. `movedFrom` is the original date of a moved class, or `null`." },
  { method: "getDaySessions", http: "GET /sessions?date={YYYY-MM-DD}&departmentId={id}", path: "/sessions?date=2026-10-15&departmentId=CSE", call: (a) => a.getDaySessions("2026-10-15", "CSE"), note: "Every class on one date. Without `departmentId`, the whole institute. The LMS uses it to find free rooms and teachers." },
  { method: "listRooms", http: "GET /rooms", path: "/rooms", call: (a) => a.listRooms(), note: "Every room classes can use." },
  { method: "listWorkflows", http: "GET /departments/{id}/workflows", path: "/departments/CSE/workflows", call: (a) => a.listWorkflows("CSE") },
  { method: "listReschedules", http: "GET /departments/{id}/reschedules", path: "/departments/CSE/reschedules", call: (a) => a.listReschedules("CSE") },
  { method: "previewReschedule", http: "GET /departments/{id}/reschedules/preview?sourceDate={YYYY-MM-DD}", path: "/departments/CSE/reschedules/preview?sourceDate=2026-10-23", call: (a) => a.previewReschedule({ departmentId: "CSE", sourceDate: "2026-10-23" }), note: "What would move. Nothing is saved." },
  { method: "actOnWorkflow", http: "POST /workflows/{classId}/actions", path: `/workflows/${CLS}/actions`, body: { action: "request-changes", note: "Move the lab to the afternoon", by: "Dr. S. Venkatesh" }, call: (a) => a.actOnWorkflow({ classId: CLS, action: "request-changes", note: "Move the lab to the afternoon", by: "Dr. S. Venkatesh" }), note: "`action` is `approve`, `request-changes` or `publish`. Returns the updated item." },
  { method: "rescheduleDay", http: "POST /departments/{id}/reschedules", path: "/departments/CSE/reschedules", body: { sourceDate: "2026-10-23", targetDate: "2026-10-25", reason: "Sudden holiday", by: "Dr. S. Venkatesh" }, call: (a) => a.rescheduleDay({ departmentId: "CSE", sourceDate: "2026-10-23", targetDate: "2026-10-25", reason: "Sudden holiday", by: "Dr. S. Venkatesh" }), note: "After this, `sessions` for both dates must reflect the move." },
];
export const PHD_SYSTEM: Endpoint<PhdAdapter>[] = [
  { method: "getWorkspace", http: "POST /workspace-sessions", path: "/workspace-sessions", body: { rollNo: PHD }, call: (a) => a.getWorkspace(PHD), note: "Page mode, the default. `url` opens inside the LMS and must carry a one-time code that signs the scholar in, never personal data. Allow the LMS address in your `frame-ancestors` policy, and serve your pages from a different host name than the LMS." },
];
export const SYSTEMS = { "Common database": { rows: CAMPUS, mock: mockCampus }, Timetable: { rows: TIMETABLE, mock: mockTimetable }, "PhD system": { rows: PHD_SYSTEM, mock: mockPhd }, MIS: { rows: MIS, mock: mockMis } };
