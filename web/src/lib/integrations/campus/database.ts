import "server-only";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { store } from "@/lib/store";
import { databaseHealth, readCampus } from "../database";
import { IntegrationError } from "../shared";
import * as s from "./types";

const SYSTEM = "Common database" as const;
const read = <T,>(schema: z.ZodType<T>, sql: string, params?: unknown[]) => readCampus(SYSTEM, schema, sql, params);
const first = async <T,>(rows: Promise<T[]>): Promise<T | null> => (await rows)[0] ?? null;

const FACULTY = `select id, name, email, designation, department_id as "departmentId", coalesce(cabin, '') as cabin, coalesce(phone, '') as phone, coalesce(office_hours, '') as "officeHours", coalesce(specialisation, '') as specialisation from campus.faculty`;
const STUDENT = `select roll_no as "rollNo", coalesce(register_no, '') as "registerNo", name, email, programme, department_id as "departmentId", class_id as "classId", semester::int, batch, advisor_id as "advisorId", photo_url as "photoUrl" from campus.students`;
const OFFERING_COLUMNS = `o.id, c.code, c.name, c.credits::float8 as credits, c.type, o.class_id as "classId", o.class_label as "classLabel", o.department_id as "departmentId", o.programme,
  o.semester_id as "semesterId", s.label as "semesterLabel", s.is_current as current, o.faculty_id as "facultyId", f.name as "facultyName"`;
const OFFERING_FROM = `from campus.offerings o join campus.courses c on c.code = o.course_code join campus.semesters s on s.id = o.semester_id join campus.faculty f on f.id = o.faculty_id`;

/** Students who need a guide: every PhD scholar, and BTech and MTech students in their project year. */
const NEEDS_GUIDE = `(programme = 'PHD' or (programme = 'MTECH' and semester >= 3) or (programme = 'BTECH' and semester >= 7))`;

type Learner = Pick<s.Student, "rollNo" | "name" | "programme" | "departmentId" | "semester">;
type Saved = { guideId: string; guideName: string; projectTitle: string | null; updatedAt: string };
const toAllotment = (x: Learner, g?: Saved | null): s.Allotment => ({
  rollNo: x.rollNo, studentName: x.name, programme: x.programme, departmentId: x.departmentId, semester: x.semester,
  projectTitle: g?.projectTitle ?? (x.programme === "PHD" ? "Doctoral research" : null), guideId: g?.guideId ?? null, guideName: g?.guideName ?? null, updatedOn: g?.updatedAt.slice(0, 10) ?? null,
});

/** Reads the shared "campus" views. Guide allotments are ours, so they are read from and saved to the "lms" tables. */
export function createDatabaseCampus(): s.CampusAdapter {
  const getFaculty = (id: string) => first(read(s.facultySchema, `${FACULTY} where id = $1`, [id]));
  const getStudent = (rollNo: string) => first(read(s.studentSchema, `${STUDENT} where roll_no = $1`, [rollNo]));
  return {
    health: () => databaseHealth(SYSTEM, ["Database team"]),
    listDepartments: () => read(s.departmentSchema, `select id, name, hod_faculty_id as "hodFacultyId" from campus.departments order by name`),
    listSemesters: () => read(s.semesterSchema, `select id, label, academic_year as "academicYear", term, start_date::text as "startDate", end_date::text as "endDate", is_current as current from campus.semesters order by start_date desc`),
    listClasses: (dept) => read(s.classSchema, `select c.id, c.label, c.department_id as "departmentId", c.programme, c.semester::int, c.section, c.batch, (select count(*)::int from campus.students s where s.class_id = c.id) as strength
      from campus.classes c where $1::text is null or c.department_id = $1 order by c.department_id, c.programme, c.semester, c.section`, [dept ?? null]),
    listFaculty: (dept) => read(s.facultySchema, `${FACULTY} where $1::text is null or department_id = $1 order by department_id, id`, [dept ?? null]),
    getFaculty,
    listStudents: (f) => read(s.studentSchema, `${STUDENT} where ($1::text is null or department_id = $1) and ($2::text is null or class_id = $2) order by roll_no`, [f.departmentId ?? null, f.classId ?? null]),
    getStudent,
    listOfferings: (f) => read(s.offeringSchema, `select ${OFFERING_COLUMNS} ${OFFERING_FROM}
      where ($1::text is null or exists (select 1 from campus.enrolments e where e.offering_id = o.id and e.roll_no = $1)) and ($2::text is null or o.faculty_id = $2) and ($3::text is null or o.department_id = $3)
      order by s.start_date desc, o.class_id, c.code`, [f.rollNo ?? null, f.facultyId ?? null, f.departmentId ?? null]),
    getOffering: async (id) => {
      const head = await first(read(s.offeringDetailSchema.omit({ syllabus: true, coursePlan: true, courseLog: true }), `select ${OFFERING_COLUMNS}, coalesce(c.objectives, '') as objectives, coalesce(c.textbooks, '{}') as textbooks ${OFFERING_FROM} where o.id = $1`, [id]));
      if (!head) return null;
      const [syllabus, coursePlan, held] = await Promise.all([
        read(s.offeringDetailSchema.shape.syllabus.element, `select unit::int, title, topics, hours::int from campus.course_units where course_code = $1 order by unit`, [head.code]),
        read(s.offeringDetailSchema.shape.coursePlan.element, `select week::int, start_date::text as "startDate", topic, unit::int, assessment from campus.course_plan where offering_id = $1 order by week`, [id]),
        store.attendanceDraft.find({ offeringId: id }, { orderBy: "date", desc: true }),
      ]);
      // A class counts as held once its teacher has saved attendance for it here.
      const courseLog = held.map((d) => ({ date: d.date, hour: `${d.startTime} to ${d.endTime}`, topic: coursePlan.findLast((w) => w.startDate <= d.date)?.topic ?? "", status: "Held" as const }));
      return { ...head, syllabus, coursePlan, courseLog };
    },
    getRoster: (id) => read(s.rosterEntrySchema, `select s.roll_no as "rollNo", coalesce(s.register_no, '') as "registerNo", s.name, s.photo_url as "photoUrl" from campus.enrolments e join campus.students s on s.roll_no = e.roll_no where e.offering_id = $1 order by s.roll_no`, [id]),
    getDoctoralCommittee: async (rollNo) => {
      const scholar = await getStudent(rollNo);
      if (scholar?.programme !== "PHD") return null;
      const [guide, stage, committee] = await Promise.all([
        store.guideAllotment.get(rollNo),
        first(readCampus("PhD system", z.object({ coGuide: z.string().nullable() }), `select co_guide as "coGuide" from campus.phd_scholars where roll_no = $1`, [rollNo])),
        readCampus("PhD system", s.committeeSchema.shape.committee.element, `select name, role, department from campus.phd_committee where roll_no = $1 order by position`, [rollNo]),
      ]);
      return { guide: guide?.guideName ?? "Not allotted", coGuide: stage?.coGuide ?? null, committee };
    },
    listAllotments: async (f) => {
      const [students, saved] = await Promise.all([
        read(s.studentSchema, `${STUDENT} where ${NEEDS_GUIDE} and ($1::text is null or department_id = $1) and ($2::text is null or programme = $2) order by department_id, roll_no`, [f.departmentId ?? null, f.programme ?? null]),
        store.guideAllotment.find(f.guideId ? { guideId: f.guideId } : {}),
      ]);
      const byRoll = new Map(saved.map((g) => [g.id, g]));
      return students.filter((x) => !f.guideId || byRoll.has(x.rollNo)).map((x) => toAllotment(x, byRoll.get(x.rollNo)));
    },
    setAllotment: async ({ rollNo, guideId, by }) => {
      const [student, guide, before] = await Promise.all([getStudent(rollNo), getFaculty(guideId), store.guideAllotment.get(rollNo)]);
      if (!student || !guide) throw new IntegrationError(SYSTEM, "Student or guide not found");
      return toAllotment(student, await store.guideAllotment.put({ id: rollNo, guideId, guideName: guide.name, projectTitle: before?.projectTitle ?? null, allottedBy: by, updatedAt: nowIso() }));
    },
    listDepartmentStats: () => read(s.departmentStatsSchema, `select d.id as "departmentId", d.name,
      (select count(*)::int from campus.faculty f where f.department_id = d.id) as faculty,
      (select count(*)::int from campus.students s where s.department_id = d.id and s.programme = 'BTECH') as btech,
      (select count(*)::int from campus.students s where s.department_id = d.id and s.programme = 'MTECH') as mtech,
      (select count(*)::int from campus.students s where s.department_id = d.id and s.programme = 'PHD') as phd,
      (select count(*)::int from campus.offerings o join campus.semesters x on x.id = o.semester_id and x.is_current where o.department_id = d.id) as courses
      from campus.departments d order by d.name`),
    listAnnouncements: () => read(s.announcementSchema, `select id, title, body, published_on::text as date, issued_by as "from" from campus.announcements order by published_on desc limit 5`),
  };
}
