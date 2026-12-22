import { z } from "zod";
import type { HealthReport } from "../shared";

/** Schemas double as the runtime check on MIS responses and the source of the contract document. */
export const programmeSchema = z.enum(["BTECH", "MTECH", "PHD"]);

export const departmentSchema = z.object({ id: z.string(), name: z.string(), hodFacultyId: z.string().nullable() });
export const semesterSchema = z.object({
  id: z.string(), label: z.string(), academicYear: z.string(), term: z.enum(["Odd", "Even"]),
  startDate: z.string(), endDate: z.string(), current: z.boolean(),
});
export const facultySchema = z.object({
  id: z.string(), name: z.string(), email: z.string(), designation: z.string(), departmentId: z.string(),
  cabin: z.string(), phone: z.string(), officeHours: z.string(), specialisation: z.string(),
});
export const classSchema = z.object({
  id: z.string(), label: z.string(), departmentId: z.string(), programme: programmeSchema,
  semester: z.number(), section: z.string(), batch: z.string(), strength: z.number(),
});
export const studentSchema = z.object({
  rollNo: z.string(), registerNo: z.string(), name: z.string(), email: z.string(), programme: programmeSchema,
  departmentId: z.string(), classId: z.string().nullable(), semester: z.number(), batch: z.string(),
  phone: z.string(), dateOfBirth: z.string(), bloodGroup: z.string(), hostel: z.string(), address: z.string(),
  guardian: z.string(), advisorId: z.string(), cgpa: z.number().nullable(), photoUrl: z.string().nullable(),
});
export const offeringSchema = z.object({
  id: z.string(), code: z.string(), name: z.string(), credits: z.number(), type: z.enum(["Theory", "Lab", "Elective"]),
  classId: z.string(), classLabel: z.string(), departmentId: z.string(), programme: programmeSchema,
  semesterId: z.string(), semesterLabel: z.string(), current: z.boolean(), facultyId: z.string(), facultyName: z.string(),
});
export const offeringDetailSchema = offeringSchema.extend({
  objectives: z.string(),
  syllabus: z.array(z.object({ unit: z.number(), title: z.string(), topics: z.string(), hours: z.number() })),
  textbooks: z.array(z.string()),
  coursePlan: z.array(z.object({ week: z.number(), startDate: z.string(), topic: z.string(), unit: z.number(), assessment: z.string().nullable() })),
  courseLog: z.array(z.object({ date: z.string(), hour: z.string(), topic: z.string(), status: z.enum(["Held", "Not held"]) })),
});
export const rosterEntrySchema = z.object({ rollNo: z.string(), registerNo: z.string(), name: z.string(), photoUrl: z.string().nullable() });
export const markSchema = z.object({
  offeringId: z.string(), code: z.string(), name: z.string(), credits: z.number(), semesterId: z.string(), semesterLabel: z.string(), current: z.boolean(),
  components: z.array(z.object({ name: z.string(), max: z.number(), scored: z.number().nullable(), date: z.string() })),
  grade: z.string().nullable(),
});
export const officialAttendanceSchema = z.object({
  offeringId: z.string(), code: z.string(), name: z.string(), facultyName: z.string(), held: z.number(), attended: z.number(), updatedOn: z.string(),
});
export const projectSchema = z.object({
  rollNo: z.string(), kind: z.enum(["Mini project", "Major project", "MTech project"]), title: z.string(), abstract: z.string(), status: z.string(),
  guide: z.string(), guideEmail: z.string(), coGuide: z.string().nullable(), allotmentStatus: z.string(),
  team: z.array(z.object({ rollNo: z.string(), name: z.string() })),
  phases: z.array(z.object({ name: z.string(), semester: z.number(), title: z.string(), status: z.string() })),
  reviews: z.array(z.object({ name: z.string(), date: z.string(), panel: z.array(z.string()), marks: z.number().nullable(), max: z.number(), remarks: z.string().nullable() })),
  submissions: z.array(z.object({ name: z.string(), dueDate: z.string(), status: z.enum(["Submitted", "Due", "Not started"]), submittedOn: z.string().nullable() })),
  viva: z.object({ date: z.string().nullable(), examiners: z.array(z.string()), result: z.string().nullable() }).nullable(),
  publications: z.array(z.object({ title: z.string(), venue: z.string(), status: z.string() })),
  internships: z.array(z.object({ organisation: z.string(), period: z.string(), role: z.string() })),
  assistantship: z.object({ duty: z.string(), hoursPerWeek: z.number(), supervisor: z.string(), hoursThisMonth: z.number() }).nullable(),
});
export const allotmentSchema = z.object({
  rollNo: z.string(), studentName: z.string(), programme: programmeSchema, departmentId: z.string(), semester: z.number(),
  projectTitle: z.string().nullable(), guideId: z.string().nullable(), guideName: z.string().nullable(), updatedOn: z.string().nullable(),
});
export const classAttendanceSchema = z.object({ rollNo: z.string(), name: z.string(), held: z.number(), attended: z.number(), coursesBelow: z.array(z.string()) });
export const committeeSchema = z.object({ guide: z.string(), coGuide: z.string().nullable(), committee: z.array(z.object({ name: z.string(), role: z.string(), department: z.string() })) });
export const departmentStatsSchema = z.object({
  departmentId: z.string(), name: z.string(), faculty: z.number(), btech: z.number(), mtech: z.number(), phd: z.number(),
  courses: z.number(), averageAttendance: z.number(), belowThreshold: z.number(),
});
export const announcementSchema = z.object({ id: z.string(), title: z.string(), body: z.string(), date: z.string(), from: z.string() });

export type Department = z.infer<typeof departmentSchema>;
export type Semester = z.infer<typeof semesterSchema>;
export type Faculty = z.infer<typeof facultySchema>;
export type ClassGroup = z.infer<typeof classSchema>;
export type Student = z.infer<typeof studentSchema>;
export type Offering = z.infer<typeof offeringSchema>;
export type OfferingDetail = z.infer<typeof offeringDetailSchema>;
export type RosterEntry = z.infer<typeof rosterEntrySchema>;
export type MarkSheet = z.infer<typeof markSchema>;
export type OfficialAttendance = z.infer<typeof officialAttendanceSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Allotment = z.infer<typeof allotmentSchema>;
export type ClassAttendance = z.infer<typeof classAttendanceSchema>;
export type DoctoralCommittee = z.infer<typeof committeeSchema>;
export type DepartmentStats = z.infer<typeof departmentStatsSchema>;
export type Announcement = z.infer<typeof announcementSchema>;

export interface MisAdapter {
  health(): Promise<HealthReport>;
  listDepartments(): Promise<Department[]>;
  listSemesters(): Promise<Semester[]>;
  listClasses(departmentId?: string): Promise<ClassGroup[]>;
  listFaculty(departmentId?: string): Promise<Faculty[]>;
  getFaculty(facultyId: string): Promise<Faculty | null>;
  listStudents(filter: { departmentId?: string; classId?: string }): Promise<Student[]>;
  getStudent(rollNo: string): Promise<Student | null>;
  /** Exactly one of the filters is expected. Includes past semesters. */
  listOfferings(filter: { rollNo?: string; facultyId?: string; departmentId?: string }): Promise<Offering[]>;
  getOffering(offeringId: string): Promise<OfferingDetail | null>;
  getRoster(offeringId: string): Promise<RosterEntry[]>;
  getMarks(rollNo: string): Promise<MarkSheet[]>;
  getAttendance(rollNo: string): Promise<OfficialAttendance[]>;
  /** One row per student. `coursesBelow` lists course codes under `threshold` percent. */
  getClassAttendance(classId: string, threshold: number): Promise<ClassAttendance[]>;
  getProject(rollNo: string): Promise<Project | null>;
  getDoctoralCommittee(rollNo: string): Promise<DoctoralCommittee | null>;
  listAllotments(filter: { departmentId?: string; programme?: "BTECH" | "MTECH" | "PHD"; guideId?: string }): Promise<Allotment[]>;
  /** TODO(confirm): guide allotments are saved through MIS, which notifies the PhD system. */
  setAllotment(input: { rollNo: string; guideId: string; by: string }): Promise<Allotment>;
  listDepartmentStats(): Promise<DepartmentStats[]>;
  listAnnouncements(): Promise<Announcement[]>;
}
