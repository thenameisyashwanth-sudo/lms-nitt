import { z } from "zod";
import type { ChangeKind } from "@/lib/store/types";
import type { HealthReport } from "../shared";

export const slotSchema = z.object({ index: z.number(), start: z.string(), end: z.string() });
export const entrySchema = z.object({
  /** 1 = Monday … 5 = Friday */
  day: z.number(), slot: z.number(), offeringId: z.string(), code: z.string(), name: z.string(),
  classId: z.string(), classLabel: z.string(), facultyId: z.string(), facultyName: z.string(), room: z.string(),
});
export const versionSchema = z.object({
  id: z.string(), semesterId: z.string(), semesterLabel: z.string(), academicYear: z.string(), revision: z.number(),
  effectiveFrom: z.string(), effectiveTo: z.string().nullable(), current: z.boolean(),
});
export const timetableSchema = z.object({ title: z.string(), version: versionSchema, slots: z.array(slotSchema), entries: z.array(entrySchema) });
/** One class on one date, after holidays and rescheduled days are applied. */
export const sessionSchema = entrySchema.extend({ date: z.string(), start: z.string(), end: z.string(), movedFrom: z.string().nullable() });
export const workflowSchema = z.object({
  classId: z.string(), classLabel: z.string(), departmentId: z.string(), revision: z.number(),
  status: z.enum(["Awaiting approval", "Changes requested", "Approved", "Published"]), note: z.string().nullable(), updatedOn: z.string(),
});
export const rescheduleSchema = z.object({
  id: z.string(), departmentId: z.string(), sourceDate: z.string(), targetDate: z.string(), reason: z.string(), createdBy: z.string(), createdAt: z.string(),
});

export type Slot = z.infer<typeof slotSchema>;
export type TimetableEntry = z.infer<typeof entrySchema>;
export type TimetableVersion = z.infer<typeof versionSchema>;
export type Timetable = z.infer<typeof timetableSchema>;
/** `change` is set by the LMS when the HOD approved something different for this one class. */
export type ClassSession = z.infer<typeof sessionSchema> & { change?: { id: string; kind: ChangeKind; note: string } };
export type TimetableWorkflow = z.infer<typeof workflowSchema>;
export type Reschedule = z.infer<typeof rescheduleSchema>;
export type TimetableTarget = { scope: "class" | "faculty"; id: string };
export type WorkflowAction = "approve" | "request-changes" | "publish";

export interface TimetableAdapter {
  health(): Promise<HealthReport>;
  getSlots(): Promise<Slot[]>;
  getTimetable(target: TimetableTarget, versionId?: string): Promise<Timetable | null>;
  listVersions(target: TimetableTarget): Promise<TimetableVersion[]>;
  getSessions(target: TimetableTarget, date: string): Promise<ClassSession[]>;
  /** Every class on a date, for the whole institute or one department. Used to find free rooms and teachers. */
  getDaySessions(date: string, departmentId?: string): Promise<ClassSession[]>;
  /** Every room the current timetable uses. */
  listRooms(): Promise<string[]>;
  /** TODO(confirm): the HOD approves and publishes; the Timetable team generates. */
  listWorkflows(departmentId: string): Promise<TimetableWorkflow[]>;
  actOnWorkflow(input: { classId: string; action: WorkflowAction; note?: string; by: string }): Promise<TimetableWorkflow>;
  listReschedules(departmentId: string): Promise<Reschedule[]>;
  /** Sessions that would move. Nothing is saved. */
  previewReschedule(input: { departmentId: string; sourceDate: string }): Promise<ClassSession[]>;
  /** TODO(confirm): the LMS builds this screen; the Timetable system stores the change. */
  rescheduleDay(input: { departmentId: string; sourceDate: string; targetDate: string; reason: string; by: string }): Promise<Reschedule>;
}
