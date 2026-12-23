import "server-only";
import { today } from "@/lib/clock";
import { addDays, fmtDate, weekday } from "@/lib/dates";
import { CLASSES, FACULTY, OFFERINGS, SLOTS, STUDENTS, hodOf, isHoliday, scheduleFor, versionOn } from "@/lib/integrations/mock/world";
import { guideOf, needsGuide, projectTitleOf } from "@/lib/integrations/campus/mock";
import { HOLIDAYS } from "@/lib/integrations/mock/curriculum";
import { putLocalSync } from "@/lib/storage";
import type { TimetableEntry } from "@/lib/integrations/timetable/types";
import type { Role } from "@/lib/permissions";
import type { Activity, AttendanceDraft, CalendarEvent, CrRecord, Material, MaterialVersion, Notification, Setting, Tables, User, GuideAllotment, Reschedule, ClassChange } from "./types";

/** A tiny, valid one-page PDF so seeded materials really open. */
function samplePdf(lines: string[]): Uint8Array {
  const text = lines.map((l, i) => `BT /F1 ${i ? 12 : 18} Tf 56 ${770 - i * 28} Td (${l.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", `<</Length ${text.length}>>stream\n${text}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

export const DEFAULT_SETTINGS = { attendanceEditDays: 0, maxUploadMb: 25, lowAttendance: 75, notifyMaterials: true, notifyTimetable: true, notifyCalendar: true };

/** Demo content. Everything is fictional and dated around today(). */
export function buildSeed(): { [K in keyof Tables]: Tables[K][] } {
  const day = today();
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`).toISOString();
  const createdAt = "2026-07-10T04:30:00.000Z";
  const person = (id: string, name: string, email: string, roles: Role[], extra: Partial<User> = {}): User => ({ id, name, email, roles, departmentId: null, misId: null, programme: null, crClassId: null, active: true, createdAt, ...extra });

  const users: User[] = [
    ...FACULTY.map((f) => person(`u-${f.id}`, f.name, f.email, f.id === hodOf(f.departmentId) ? ["FACULTY", "HOD"] : ["FACULTY"], { departmentId: f.departmentId, misId: f.id })),
    ...STUDENTS.map((s) => person(`u-${s.rollNo}`, s.name, s.email, s.rollNo === "106124012" ? ["STUDENT", "CR"] : ["STUDENT"], { departmentId: s.departmentId, misId: s.rollNo, programme: s.programme, crClassId: s.rollNo === "106124012" ? s.classId : null })),
    person("u-dean", "Prof. Lakshmi Narayanan", "dean.academics@nitt.edu", ["DEAN"]),
    person("u-admin", "LMS Administrator", "lms.admin@nitt.edu", ["SUPER_USER"]),
  ];
  const named = (id: string) => users.find((u) => u.id === id)!;
  const meena = named("u-CSE-F02");
  const ananya = named("u-106124007");
  const cr = named("u-106124012");
  const hod = named("u-CSE-F01");
  const dean = named("u-dean");

  const materials: Material[] = [];
  const materialVersions: MaterialVersion[] = [];
  const addMaterial = (offeringId: string, title: string, kind: string, unit: number | null, daysAgo: number, status: Material["status"] = "Published", versions = 1) => {
    const o = OFFERINGS.find((x) => x.id === offeringId)!;
    const id = `m-${materials.length + 1}`;
    const when = at(addDays(day, -daysAgo), "09:15");
    materials.push({ id, offeringId, courseCode: o.code, courseName: o.name, classId: o.classId, semesterId: o.semesterId, title, kind, unit, status, description: unit ? `Covers unit ${unit}. Read before the next class.` : "", ownerId: `u-${o.facultyId}`, ownerName: o.facultyName, createdAt: when, updatedAt: when });
    for (let v = 1; v <= versions; v++) {
      const data = samplePdf([title, `${o.code} ${o.name}`, o.facultyName, `Version ${v}. Sample file for the LMS demo.`]);
      const storageKey = `${id}-v${v}`;
      putLocalSync(storageKey, data);
      materialVersions.push({ id: storageKey, materialId: id, version: v, fileName: `${o.code}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`, mimeType: "application/pdf", size: data.length, storageKey, uploadedAt: at(addDays(day, -daysAgo - (versions - v)), "09:15") });
    }
  };
  const A = "CSE-BTECH-2024-A";
  addMaterial(`CSPC51-${A}`, "Unit 1 notes: layering and delay", "Notes", 1, 70);
  addMaterial(`CSPC51-${A}`, "Unit 2 slides: sliding window protocols", "Slides", 2, 41, "Published", 2);
  addMaterial(`CSPC51-${A}`, "Unit 3 notes: subnetting worked examples", "Notes", 3, 6);
  addMaterial(`CSPC51-${A}`, "Assignment 2: routing tables", "Assignment", 3, 2);
  addMaterial(`CSPC51-${A}`, "Unit 4 notes: TCP congestion control", "Notes", 4, 1, "Draft");
  addMaterial("CSPC51-CSE-BTECH-2024-B", "Unit 3 notes: subnetting worked examples", "Notes", 3, 5);
  addMaterial(`CSPC52-${A}`, "Normal forms cheat sheet", "Reference", 3, 9);
  addMaterial(`CSPC52-${A}`, "Cycle test 1 question paper", "Question paper", null, 30);
  addMaterial(`CSPC53-${A}`, "Unit 2 slides: LL and LR parsing", "Slides", 2, 12);
  addMaterial(`CSPE51-${A}`, "Lab dataset guide", "Reference", null, 4);
  addMaterial(`CSPC42-${A}`, "Dynamic programming notes", "Notes", 3, 230);
  addMaterial("CS691-CSE-MTECH-2025-A", "Seminar report template", "Reference", null, 20);
  addMaterial("CSPC71-CSE-BTECH-2023-A", "Unit 2 notes: public key cryptography", "Notes", 2, 8);

  // The last ten days: attendance drafts for one faculty member, CR records for one class.
  const attendanceDrafts: AttendanceDraft[] = [];
  const crRecords: CrRecord[] = [];
  for (let back = 10; back >= 1; back--) {
    const date = addDays(day, -back);
    const version = versionOn(date);
    if (!version || weekday(date) % 6 === 0 || isHoliday(date)) continue;
    for (const e of scheduleFor(version.id).filter((x) => x.day === weekday(date))) {
      const slot = SLOTS[e.slot];
      const cls = CLASSES.find((c) => c.id === e.classId)!;
      if (e.facultyId === "CSE-F02") {
        const roster = STUDENTS.filter((s) => s.classId === e.classId);
        const entered = back > 4;
        attendanceDrafts.push({ id: `${e.offeringId}_${date}_${e.slot}`, offeringId: e.offeringId, courseCode: e.code, courseName: e.name, classLabel: e.classLabel, date, slot: e.slot, startTime: slot.start, endTime: slot.end, facultyId: e.facultyId, absentees: roster.filter((_, i) => (i * 7 + back * 3) % 13 === 0).map((s) => s.rollNo), total: roster.length, status: entered ? "Entered in MIS" : "Not yet in MIS", createdAt: at(date, slot.end), updatedAt: at(date, slot.end), enteredAt: entered ? at(addDays(date, 1), "17:30") : null });
      }
      if (e.classId === A) {
        const status = back === 3 && e.slot === 3 ? "Not taken" : back === 7 && e.slot === 4 ? "Substitute" : "Taken";
        crRecords.push({ id: `${e.classId}_${date}_${e.slot}`, classId: e.classId, classLabel: e.classLabel, departmentId: cls.departmentId, offeringId: e.offeringId, courseCode: e.code, courseName: e.name, date, slot: e.slot, startTime: slot.start, endTime: slot.end, facultyId: e.facultyId, facultyName: e.facultyName, status, substituteName: status === "Substitute" ? "Dr. Imran Sheikh" : null, remark: status === "Not taken" ? "Faculty on duty elsewhere" : null, markedByName: cr.name, updatedAt: at(date, slot.end) });
      }
    }
  }

  const ev = (title: string, type: CalendarEvent["type"], startDate: string, endDate = startDate, description = ""): CalendarEvent => ({ id: `ev-${startDate}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, title, type, startDate, endDate, description, updatedAt: createdAt });
  const calendarEvents: CalendarEvent[] = [
    ev("Classes begin, odd semester", "Semester", "2026-07-20"), ev("Course registration", "Semester", "2026-07-16", "2026-07-18", "Register through MIS."),
    ev("Cycle test 1", "Exam", "2026-08-24", "2026-08-28"), ev("Cycle test 2", "Exam", "2026-10-26", "2026-10-30", "Halls are announced two days before."),
    ev("Last working day, odd semester", "Semester", "2026-11-27"), ev("End semester exams", "Exam", "2026-12-01", "2026-12-14"), ev("Winter vacation", "Semester", "2026-12-15", "2027-01-03"), ev("Classes begin, even semester", "Semester", "2027-01-04"),
    ev("Research scholars' day", "Event", "2026-10-23", "2026-10-23", "Talks and posters in the Golden Jubilee hall."), ev("Alumni lecture series", "Event", "2026-11-06"), ev("Sports meet", "Event", "2026-11-13", "2026-11-14"),
    ...HOLIDAYS.map((h) => ev(h.name, "Holiday", h.date)),
  ];
  const act = (u: User, role: string, module: string, action: string, message: string, daysAgo: number, time: string, i: number): Activity => ({ id: `act-${i}`, userId: u.id, userName: u.name, role, module, action, message, departmentId: u.departmentId, at: at(addDays(day, -daysAgo), time) });
  const activity: Activity[] = ([
    [meena, "Faculty", "Learning materials", "Upload", "uploaded “Assignment 2: routing tables” to CSPC51", 2, "09:15"], [meena, "Faculty", "Learning materials", "Upload", "uploaded “Unit 3 notes: subnetting worked examples” to CSPC51", 6, "09:15"],
    [meena, "Faculty", "Attendance assistant", "Save draft", `saved draft attendance for CSPC51 on ${fmtDate(addDays(day, -1))}`, 1, "11:22"], [meena, "Faculty", "Attendance assistant", "Mark entered", "marked 3 attendance drafts as entered in MIS", 4, "17:30"],
    [ananya, "Student", "Learning materials", "Download", "downloaded “Normal forms cheat sheet” from CSPC52", 1, "20:05"], [ananya, "Student", "Account", "Sign in", "signed in", 1, "20:01"],
    [cr, "CR", "Faculty attendance", "Mark class", `marked CSPC51 as taken on ${fmtDate(addDays(day, -1))}`, 1, "11:25"], [hod, "HOD", "Timetable", "Reschedule", "moved the CSE classes of 02 Oct 2026 to 10 Oct 2026", 20, "11:00"],
    [dean, "Dean", "Academic calendar", "Publish", "published academic calendar version 2", 12, "15:40"], [named("u-admin"), "Super user", "Users and roles", "Update", "gave Rahul Verma the Class Representative role", 60, "12:10"],
  ] as const).map(([u, r, m, a, msg, d, t], i) => act(u, r, m, a, msg, d, t, i + 1));

  const note = (u: User, kind: string, title: string, body: string, href: string, daysAgo: number, read = false): Notification => ({ id: `n-${u.id}-${href.replace(/\W/g, "")}-${daysAgo}`, userId: u.id, kind, title, body, href, createdAt: at(addDays(day, -daysAgo), "09:16"), readAt: read ? at(addDays(day, -daysAgo), "18:00") : null });
  const notifications: Notification[] = [
    ...[ananya, cr].flatMap((u) => [note(u, "Material", "New assignment in CSPC51", "Assignment 2: routing tables", "/materials", 2), note(u, "Timetable", "Friday’s classes run on Saturday", "Classes of 02 Oct 2026 run on 10 Oct 2026", "/timetable", 20, true), note(u, "Calendar", "Academic calendar updated", "Cycle test 2 runs from 26 Oct to 30 Oct 2026", "/calendar", 12, true)]),
    note(meena, "Calendar", "Academic calendar updated", "Cycle test 2 runs from 26 Oct to 30 Oct 2026", "/calendar", 12), note(hod, "Timetable", "Timetables are waiting for approval", "The Timetable team sent new revisions for CSE", "/department/timetables", 1),
  ];
  const snapshot = calendarEvents.map(({ id, title, type, startDate, endDate, description }) => ({ id, title, type, startDate, endDate, description }));
  const guideAllotments: GuideAllotment[] = STUDENTS.filter(needsGuide).flatMap((s) => {
    const guide = FACULTY.find((f) => f.id === guideOf(s));
    return guide ? [{ id: s.rollNo, guideId: guide.id, guideName: guide.name, projectTitle: projectTitleOf(s), allottedBy: s.programme === "PHD" ? dean.name : named(`u-${hodOf(s.departmentId)}`).name, updatedAt: at("2026-08-03", "11:00") }] : [];
  });
  const reschedules: Reschedule[] = [{ id: "rs-1", departmentId: "CSE", sourceDate: "2026-10-02", targetDate: "2026-10-10", reason: "Gandhi Jayanti", createdBy: hod.name, createdAt: "2026-09-25T05:30:00.000Z" }];
  // Two changes to single classes in the coming days: one waits for the HOD, one is approved.
  const classChanges: ClassChange[] = [];
  const addChange = (from: number, match: (e: TimetableEntry) => boolean, by: User, extra: (e: TimetableEntry, busy: TimetableEntry[]) => Partial<ClassChange>) => {
    for (let ahead = from; ahead <= from + 14; ahead++) {
      const date = addDays(day, ahead), version = versionOn(date);
      const today = version && !isHoliday(date) ? scheduleFor(version.id).filter((e) => e.day === weekday(date)) : [];
      const e = today.find(match);
      if (!e) continue;
      const id = `${e.offeringId}_${date}_${e.slot}`;
      classChanges.push({
        id: `cc-${classChanges.length + 1}`, departmentId: "CSE", offeringId: e.offeringId, courseCode: e.code, courseName: e.name, classId: e.classId, classLabel: e.classLabel, date, slot: e.slot, startTime: SLOTS[e.slot].start, endTime: SLOTS[e.slot].end, room: e.room, facultyId: e.facultyId, facultyName: e.facultyName,
        kind: "Cancelled", newDate: null, newSlot: null, newStart: null, newEnd: null, newRoom: null, substituteId: null, substituteName: null, reason: "", status: "Requested", activeKey: id, requestedById: by.id, requestedByName: by.name, note: null, decidedByName: null, createdAt: at(addDays(day, -1), "16:20"), decidedAt: null, ...extra(e, today.filter((x) => x.slot === e.slot)),
      });
      return;
    }
  };
  addChange(4, (e) => e.facultyId === "CSE-F02", meena, (e, busy) => {
    const free = FACULTY.find((f) => f.departmentId === "CSE" && f.id !== e.facultyId && !busy.some((x) => x.facultyId === f.id));
    return free ? { kind: "Substitute", substituteId: free.id, substituteName: free.name, reason: "Attending a conference in Chennai" } : { reason: "Attending a conference in Chennai" };
  });
  addChange(5, (e) => e.classId === A && e.facultyId !== "CSE-F02", hod, (e, busy) => {
    const room = ["LHC 101", "LHC 102", "LHC 103", "LHC 104"].find((r) => r !== e.room && !busy.some((x) => x.room === r));
    return { ...(room ? { kind: "Room changed" as const, newRoom: room } : {}), reason: "Projector repair", status: "Approved", decidedByName: hod.name, decidedAt: at(addDays(day, -1), "16:20") };
  });
  const settings: Setting[] = [{ id: "global", value: DEFAULT_SETTINGS }];
  return {
    user: users, material: materials, materialVersion: materialVersions, attendanceDraft: attendanceDrafts, crRecord: crRecords, calendarEvent: [...calendarEvents, ev("Industry connect week", "Event", "2026-11-17", "2026-11-20", "Dates to be confirmed with departments.")],
    calendarVersion: [{ id: "cv-1", version: 1, note: "First issue for 2026-27", publishedByName: dean.name, publishedAt: "2026-07-10T10:00:00.000Z", snapshot: snapshot.filter((e) => e.type !== "Event") }, { id: "cv-2", version: 2, note: "Added institute events and revised cycle test 2", publishedByName: dean.name, publishedAt: at(addDays(day, -12), "15:40"), snapshot }],
    calendarSheet: [], activity, notification: notifications, setting: settings,
    guideAllotment: guideAllotments, reschedule: reschedules, timetableDecision: [], classChange: classChanges,
  };
}
