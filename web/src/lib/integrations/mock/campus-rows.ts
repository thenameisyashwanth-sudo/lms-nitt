import "server-only";
import { today } from "@/lib/clock";
import { mockCampus } from "../campus/mock";
import { mockTimetable } from "../timetable/mock";
import { CLASSES, FACULTY, OFFERINGS, SEMESTERS, SLOTS, STUDENTS, VERSIONS, hodOf, scheduleFor } from "./world";
import { DEPARTMENTS } from "./curriculum";

type Row = Record<string, unknown>;
const STAGES = ["Coursework completed", "Comprehensive exam completed", "Research proposal approved"];

/** The fictional institute as rows of the "campus" views, for the demo database. */
export async function campusRows(): Promise<Record<string, Row[]>> {
  const firstOfferings = [...new Map(OFFERINGS.map((o) => [o.code, o])).values()];
  const details = await Promise.all(firstOfferings.map((o) => mockCampus.getOffering(o.id)));
  const plans = await Promise.all(OFFERINGS.filter((o) => o.current).map(async (o) => ({ id: o.id, weeks: (await mockCampus.getOffering(o.id))!.coursePlan })));
  const scholars = STUDENTS.filter((s) => s.programme === "PHD");
  const committees = await Promise.all(scholars.map(async (s) => ({ roll: s.rollNo, list: (await mockCampus.getDoctoralCommittee(s.rollNo))!.committee })));
  const status = (await Promise.all(DEPARTMENTS.map((d) => mockTimetable.listWorkflows(d.id)))).flat();
  return {
    departments: DEPARTMENTS.map((d) => ({ id: d.id, name: d.name, hod_faculty_id: hodOf(d.id) })),
    semesters: SEMESTERS.map((s) => ({ id: s.id, label: s.label, academic_year: s.academicYear, term: s.term, start_date: s.startDate, end_date: s.endDate, is_current: s.current })),
    faculty: FACULTY.map((f) => ({ id: f.id, name: f.name, email: f.email, designation: f.designation, department_id: f.departmentId, cabin: f.cabin, phone: f.phone, office_hours: f.officeHours, specialisation: f.specialisation })),
    classes: CLASSES.map((c) => ({ id: c.id, label: c.label, department_id: c.departmentId, programme: c.programme, semester: c.semester, section: c.section, batch: c.batch })),
    students: STUDENTS.map((s) => ({ roll_no: s.rollNo, register_no: s.registerNo, name: s.name, email: s.email, programme: s.programme, department_id: s.departmentId, class_id: s.classId, semester: s.semester, batch: s.batch, advisor_id: s.advisorId, photo_url: s.photoUrl })),
    courses: details.map((d) => ({ code: d!.code, name: d!.name, credits: d!.credits, type: d!.type, objectives: d!.objectives, textbooks: d!.textbooks })),
    course_units: details.flatMap((d) => d!.syllabus.map((u) => ({ course_code: d!.code, ...u }))),
    offerings: OFFERINGS.map((o) => ({ id: o.id, course_code: o.code, class_id: o.classId, class_label: o.classLabel, department_id: o.departmentId, programme: o.programme, semester_id: o.semesterId, faculty_id: o.facultyId })),
    enrolments: OFFERINGS.flatMap((o) => STUDENTS.filter((s) => s.classId === o.classId).map((s) => ({ offering_id: o.id, roll_no: s.rollNo }))),
    course_plan: plans.flatMap((p) => p.weeks.map((w) => ({ offering_id: p.id, week: w.week, start_date: w.startDate, topic: w.topic, unit: w.unit, assessment: w.assessment }))),
    announcements: (await mockCampus.listAnnouncements()).map((a) => ({ id: a.id, title: a.title, body: a.body, published_on: a.date, issued_by: a.from })),
    timetable_slots: SLOTS.map((s) => ({ id: `H${s.index + 1}`, start_time: s.start, end_time: s.end })),
    timetable_versions: VERSIONS.map((v) => ({ id: v.id, semester_id: v.semesterId, revision: v.revision, effective_from: v.effectiveFrom, effective_to: v.effectiveTo, is_current: v.current })),
    timetable_entries: VERSIONS.flatMap((v) => scheduleFor(v.id).map((e) => ({ version_id: v.id, day: e.day, slot_id: `H${e.slot + 1}`, offering_id: e.offeringId, room: e.room }))),
    timetable_status: status.map((w) => ({ class_id: w.classId, revision: w.revision, status: w.status, note: w.note, updated_on: w.updatedOn })),
    phd_scholars: scholars.map((s, i) => ({ roll_no: s.rollNo, stage: STAGES[i % STAGES.length], co_guide: null })),
    phd_milestones: scholars.flatMap((s, i) => ["Coursework", "Comprehensive exam", "Research proposal", "Annual review", "Synopsis", "Thesis submission"].map((name, n) => {
      const done = n <= i % STAGES.length;
      return { roll_no: s.rollNo, position: n + 1, name, completed_on: done ? ["2025-05-12", "2025-11-20", "2026-04-16"][n] : null, status: done ? "Completed" : n === (i % STAGES.length) + 1 ? "In progress" : "Not started" };
    }).filter((m) => !m.completed_on || m.completed_on <= today())),
    phd_committee: committees.flatMap((c) => c.list.map((m, n) => ({ roll_no: c.roll, position: n + 1, name: m.name, role: m.role, department: m.department }))),
  };
}
