import type { Programme, Role } from "@/lib/permissions";

export interface User { id: string; email: string; name: string; roles: Role[]; departmentId: string | null; misId: string | null; programme: Programme | null; crClassId: string | null; active: boolean; createdAt: string }

export const MATERIAL_KINDS = ["Notes", "Slides", "Assignment", "Question paper", "Reference"] as const;
export type MaterialStatus = "Draft" | "Published" | "Archived";
export interface Material { id: string; offeringId: string; courseCode: string; courseName: string; classId: string; semesterId: string; title: string; description: string; kind: string; unit: number | null; status: MaterialStatus; ownerId: string; ownerName: string; createdAt: string; updatedAt: string }
export interface MaterialVersion { id: string; materialId: string; version: number; fileName: string; mimeType: string; size: number; storageKey: string; uploadedAt: string }

export interface AttendanceDraft { id: string; offeringId: string; courseCode: string; courseName: string; classLabel: string; date: string; slot: number; startTime: string; endTime: string; facultyId: string; absentees: string[]; total: number; status: "Not yet in MIS" | "Entered in MIS"; createdAt: string; updatedAt: string; enteredAt: string | null }

export const CR_STATUSES = ["Taken", "Not taken", "Substitute", "Rescheduled"] as const;
export type CrStatus = (typeof CR_STATUSES)[number];
export interface CrRecord { id: string; classId: string; classLabel: string; departmentId: string; offeringId: string; courseCode: string; courseName: string; date: string; slot: number; startTime: string; endTime: string; facultyId: string; facultyName: string; status: CrStatus; substituteName: string | null; remark: string | null; markedByName: string; updatedAt: string }

export const EVENT_TYPES = ["Semester", "Exam", "Holiday", "Event"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
/** The Dean's working copy. Everyone else reads the newest CalendarVersion. */
export interface CalendarEvent { id: string; title: string; type: EventType; startDate: string; endDate: string; description: string; updatedAt: string }
export type EventSnapshot = Pick<CalendarEvent, "id" | "title" | "type" | "startDate" | "endDate" | "description">;
export interface CalendarVersion { id: string; version: number; note: string; publishedByName: string; publishedAt: string; snapshot: EventSnapshot[] }

/** One date of an uploaded calendar. */
export interface CalendarDay { date: string; workingDay: number | null; title: string; type: EventType | null }
/** A calendar PDF from the Academic Office, with the days read from it. Only Published ones leave the Dean's screens. */
export interface CalendarSheet { id: string; programmes: string; session: string; status: "Draft" | "Published" | "Replaced"; days: CalendarDay[]; fileName: string; size: number; storageKey: string; uploadedByName: string; createdAt: string; publishedAt: string | null }

export interface Activity { id: string; userId: string; userName: string; role: string; module: string; action: string; message: string; departmentId: string | null; at: string }
export interface Notification { id: string; userId: string; kind: string; title: string; body: string; href: string; createdAt: string; readAt: string | null }
/** Decisions made in the LMS that other teams read. The id is the roll number. */
export interface GuideAllotment { id: string; guideId: string; guideName: string; projectTitle: string | null; allottedBy: string; updatedAt: string }
/** A department's classes of one day, moved to another date. */
export interface Reschedule { id: string; departmentId: string; sourceDate: string; targetDate: string; reason: string; createdBy: string; createdAt: string }
/** The HOD's latest decision on a class timetable. The id is the class id. */
export interface TimetableDecision { id: string; revision: number; status: string; note: string | null; decidedBy: string; decidedOn: string; updatedAt: string }
/** One class on one date, done differently. The weekly timetable stays as it is. */
export const CHANGE_KINDS = ["Cancelled", "Moved", "Room changed", "Substitute"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export type ChangeStatus = "Requested" | "Approved" | "Declined" | "Withdrawn";
export interface ClassChange {
  id: string; departmentId: string; offeringId: string; courseCode: string; courseName: string; classId: string; classLabel: string;
  /** The class as the timetable has it */
  date: string; slot: number; startTime: string; endTime: string; room: string; facultyId: string; facultyName: string;
  kind: ChangeKind; newDate: string | null; newSlot: number | null; newStart: string | null; newEnd: string | null; newRoom: string | null; substituteId: string | null; substituteName: string | null;
  reason: string; status: ChangeStatus;
  /** Set while a change is requested or approved, so a class can have only one at a time */
  activeKey: string | null;
  requestedById: string; requestedByName: string; note: string | null; decidedByName: string | null; createdAt: string; decidedAt: string | null;
}
export interface Setting { id: string; value: unknown }

export interface Tables {
  user: User; material: Material; materialVersion: MaterialVersion; attendanceDraft: AttendanceDraft; crRecord: CrRecord;
  calendarEvent: CalendarEvent; calendarVersion: CalendarVersion; calendarSheet: CalendarSheet; activity: Activity; notification: Notification; setting: Setting;
  guideAllotment: GuideAllotment; reschedule: Reschedule; timetableDecision: TimetableDecision; classChange: ClassChange;
}
export type TableName = keyof Tables;

/** The part of Prisma's filter language both stores understand. */
type Condition<V> = V | { in: V[] } | { gte?: V; lte?: V } | (V extends (infer E)[] ? { has: E } : never);
export type Where<T> = { [K in keyof T]?: Condition<T[K]> };
export interface FindOptions<T> { orderBy?: keyof T & string; desc?: boolean; limit?: number }

export interface Table<T extends { id: string }> {
  find(where?: Where<T>, options?: FindOptions<T>): Promise<T[]>;
  get(id: string): Promise<T | null>;
  insert(...rows: T[]): Promise<void>;
  update(id: string, patch: Partial<T>): Promise<T>;
  /** Insert, or replace the row with the same id. */
  put(row: T): Promise<T>;
  remove(id: string): Promise<void>;
}
export type Store = { [K in TableName]: Table<Tables[K]> };
export const TABLE_NAMES: TableName[] = ["user", "material", "materialVersion", "attendanceDraft", "crRecord", "calendarEvent", "calendarVersion", "calendarSheet", "activity", "notification", "setting", "guideAllotment", "reschedule", "timetableDecision", "classChange"];
