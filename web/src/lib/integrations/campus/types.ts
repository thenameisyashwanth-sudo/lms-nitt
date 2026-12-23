import { z } from "zod";
import type { HealthReport } from "../shared";

/** People, courses and classes shared by every project. Schemas double as the runtime check on answers. */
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
  advisorId: z.string().nullable(), photoUrl: z.string().nullable(),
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
export const allotmentSchema = z.object({
  rollNo: z.string(), studentName: z.string(), programme: programmeSchema, departmentId: z.string(), semester: z.number(),
  projectTitle: z.string().nullable(), guideId: z.string().nullable(), guideName: z.string().nullable(), updatedOn: z.string().nullable(),
});
export const committeeSchema = z.object({ guide: z.string(), coGuide: z.string().nullable(), committee: z.array(z.object({ name: z.string(), role: z.string(), department: z.string() })) });
export const departmentStatsSchema = z.object({
  departmentId: z.string(), name: z.string(), faculty: z.number(), btech: z.number(), mtech: z.number(), phd: z.number(),
  courses: z.number(),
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
export type Allotment = z.infer<typeof allotmentSchema>;
export type DoctoralCommittee = z.infer<typeof committeeSchema>;
export type DepartmentStats = z.infer<typeof departmentStatsSchema>;
export type Announcement = z.infer<typeof announcementSchema>;

export interface CampusAdapter {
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
  getDoctoralCommittee(rollNo: string): Promise<DoctoralCommittee | null>;
  listAllotments(filter: { departmentId?: string; programme?: "BTECH" | "MTECH" | "PHD"; guideId?: string }): Promise<Allotment[]>;
  /** Allotments are decided in the LMS and kept in its own tables, where the PhD team can read them. */
  setAllotment(input: { rollNo: string; guideId: string; by: string }): Promise<Allotment>;
  listDepartmentStats(): Promise<DepartmentStats[]>;
  listAnnouncements(): Promise<Announcement[]>;
}
