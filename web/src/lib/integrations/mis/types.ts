import { z } from "zod";
import type { HealthReport } from "../shared";

/** Records only MIS holds. The LMS has no access to them, so by default these screens open the MIS website instead. */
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
export const classAttendanceSchema = z.object({ rollNo: z.string(), name: z.string(), held: z.number(), attended: z.number(), coursesBelow: z.array(z.string()) });

export type MarkSheet = z.infer<typeof markSchema>;
export type OfficialAttendance = z.infer<typeof officialAttendanceSchema>;
export type Project = z.infer<typeof projectSchema>;
export type ClassAttendance = z.infer<typeof classAttendanceSchema>;

export interface MisAdapter {
  health(): Promise<HealthReport>;
  getMarks(rollNo: string): Promise<MarkSheet[]>;
  getAttendance(rollNo: string): Promise<OfficialAttendance[]>;
  /** One row per student. `coursesBelow` lists course codes under `threshold` percent. */
  getClassAttendance(classId: string, threshold: number): Promise<ClassAttendance[]>;
  getProject(rollNo: string): Promise<Project | null>;
}
