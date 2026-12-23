import "server-only";
import { z } from "zod";
import { nowIso, today } from "@/lib/clock";
import { weekday } from "@/lib/dates";
import { getCalendar } from "@/lib/services/calendar";
import { store } from "@/lib/store";
import { databaseHealth, readCampus } from "../database";
import * as t from "./types";

const SYSTEM = "Timetable" as const;
const read = <T,>(schema: z.ZodType<T>, sql: string, params?: unknown[]) => readCampus(SYSTEM, schema, sql, params);

/** The LMS numbers the hours of a day from 0, in time order. The Timetable team can use any slot id. */
const SLOTS = `select id, (row_number() over (order by start_time))::int - 1 as index, to_char(start_time, 'HH24:MI') as start, to_char(end_time, 'HH24:MI') as "end" from campus.timetable_slots`;
const VERSIONS = `select v.id, v.semester_id as "semesterId", s.label as "semesterLabel", s.academic_year as "academicYear", v.revision::int, v.effective_from::text as "effectiveFrom", v.effective_to::text as "effectiveTo", v.is_current as current, s.end_date::text as "semesterEnd"
  from campus.timetable_versions v join campus.semesters s on s.id = v.semester_id`;
const ENTRIES = `select e.day::int, l.index as slot, l.start, l."end", e.offering_id as "offeringId", c.code, c.name, o.class_id as "classId", o.class_label as "classLabel", o.department_id as "departmentId", o.faculty_id as "facultyId", f.name as "facultyName", e.room
  from campus.timetable_entries e join (${SLOTS}) l on l.id = e.slot_id join campus.offerings o on o.id = e.offering_id join campus.courses c on c.code = o.course_code join campus.faculty f on f.id = o.faculty_id`;
const versionRow = t.versionSchema.extend({ semesterEnd: z.string() });
const entryRow = t.entrySchema.extend({ start: z.string(), end: z.string(), departmentId: z.string() });
type VersionRow = z.infer<typeof versionRow>;
type EntryRow = z.infer<typeof entryRow>;

type Filter = { classId?: string; facultyId?: string; departmentId?: string };
const forTarget = (x: t.TimetableTarget): Filter => (x.scope === "class" ? { classId: x.id } : { facultyId: x.id });
const entriesOf = (versionId: string, f: Filter, day: number | null = null) => read(entryRow, `${ENTRIES} where e.version_id = $1 and ($2::text is null or o.class_id = $2) and ($3::text is null or o.faculty_id = $3) and ($4::text is null or o.department_id = $4) and ($5::int is null or e.day = $5) order by e.day, l.index, o.class_label`,
  [versionId, f.classId ?? null, f.facultyId ?? null, f.departmentId ?? null, day]);
const publicVersion = (v: VersionRow): t.TimetableVersion => t.versionSchema.parse(v);
const publicEntry = (e: EntryRow): t.TimetableEntry => t.entrySchema.parse(e);
const versionOn = async (date: string): Promise<VersionRow | undefined> => (await read(versionRow, `${VERSIONS} where v.effective_from <= $1::date and $1::date <= coalesce(v.effective_to, s.end_date) order by v.effective_from desc limit 1`, [date]))[0];
// TODO(confirm): a holiday on any published calendar is a holiday for every class.
const isHoliday = async (date: string) => (await getCalendar()).events.some((e) => e.type === "Holiday" && e.startDate <= date && date <= e.endDate) || (await store.calendarSheet.find({ status: "Published" })).some((s) => s.days.some((d) => d.date === date && d.type === "Holiday"));
const isWeekend = (date: string) => weekday(date) === 0 || weekday(date) === 6;
const toSession = (e: EntryRow, date: string, movedFrom: string | null): t.ClassSession => ({ ...publicEntry(e), date, start: e.start, end: e.end, movedFrom });

async function regularOn(date: string, f: Filter): Promise<EntryRow[]> {
  const version = isWeekend(date) ? undefined : await versionOn(date);
  return version ? entriesOf(version.id, f, weekday(date)) : [];
}

/** The real classes on a date: the weekly timetable, minus holidays and days moved away, plus days moved here. */
async function sessionsOn(date: string, f: Filter): Promise<t.ClassSession[]> {
  const [away, here, holiday] = await Promise.all([store.reschedule.find({ sourceDate: date }), store.reschedule.find({ targetDate: date }), isHoliday(date)]);
  const regular = holiday ? [] : (await regularOn(date, f)).filter((e) => !away.some((m) => m.departmentId === e.departmentId)).map((e) => toSession(e, date, null));
  const moved = await Promise.all(here.map(async (m) => (await regularOn(m.sourceDate, f)).filter((e) => e.departmentId === m.departmentId).map((e) => toSession(e, date, m.sourceDate))));
  return [...regular, ...moved.flat()].sort((a, b) => a.slot - b.slot || a.classLabel.localeCompare(b.classLabel));
}

/** An HOD's decision counts only for the revision it was made on. A new revision starts again from the Timetable team's status. */
async function workflows(departmentId: string | null, classId: string | null = null): Promise<t.TimetableWorkflow[]> {
  const [rows, decisions] = await Promise.all([
    read(t.workflowSchema, `select w.class_id as "classId", c.label as "classLabel", c.department_id as "departmentId", w.revision::int, w.status, w.note, w.updated_on::text as "updatedOn"
      from campus.timetable_status w join campus.classes c on c.id = w.class_id where ($1::text is null or c.department_id = $1) and ($2::text is null or w.class_id = $2) order by c.programme, c.semester, c.section`, [departmentId, classId]),
    store.timetableDecision.find(classId ? { id: classId } : {}),
  ]);
  return rows.map((w) => {
    const d = decisions.find((x) => x.id === w.classId && x.revision === w.revision);
    return d ? { ...w, status: d.status as t.TimetableWorkflow["status"], note: d.note, updatedOn: d.decidedOn } : w;
  });
}

/** Weekly timetables come from the Timetable team's views. Approvals and moved days are decided here and saved in the "lms" tables. */
export function createDatabaseTimetable(): t.TimetableAdapter {
  const slots = () => read(t.slotSchema, `select index, start, "end" from (${SLOTS}) l order by index`);
  return {
    health: () => databaseHealth(SYSTEM, ["Timetable team"]),
    getSlots: slots,
    getTimetable: async (target, versionId) => {
      const [[version], [owner], hours] = await Promise.all([
        read(versionRow, `${VERSIONS} where ${versionId ? "v.id = $1" : "v.is_current"} limit 1`, versionId ? [versionId] : []),
        read(z.object({ title: z.string() }), target.scope === "class" ? "select label as title from campus.classes where id = $1" : "select name as title from campus.faculty where id = $1", [target.id]),
        slots(),
      ]);
      if (!version || !owner) return null;
      const entries = await entriesOf(version.id, forTarget(target));
      return { title: target.scope === "class" && entries[0] ? entries[0].classLabel : owner.title, version: publicVersion(version), slots: hours, entries: entries.map(publicEntry) };
    },
    listVersions: async (target) => (await read(versionRow, `${VERSIONS} where exists (select 1 from campus.timetable_entries e join campus.offerings o on o.id = e.offering_id where e.version_id = v.id and ${target.scope === "class" ? "o.class_id" : "o.faculty_id"} = $1) order by v.effective_from desc`, [target.id])).map(publicVersion),
    getSessions: (target, date) => sessionsOn(date, forTarget(target)),
    listWorkflows: (departmentId) => workflows(departmentId),
    actOnWorkflow: async ({ classId, action, note, by }) => {
      const [current] = await workflows(null, classId);
      if (!current) throw new Error("The Timetable team has no timetable for this class yet");
      const allowed = { approve: ["Awaiting approval", "Changes requested"], "request-changes": ["Awaiting approval", "Approved"], publish: ["Approved"] }[action];
      if (!allowed.includes(current.status)) throw new Error(`This timetable is already ${current.status.toLowerCase()}`);
      const status = ({ approve: "Approved", "request-changes": "Changes requested", publish: "Published" } as const)[action];
      const saved = await store.timetableDecision.put({ id: classId, revision: current.revision, status, note: note || null, decidedBy: by, decidedOn: today(), updatedAt: nowIso() });
      return { ...current, status, note: saved.note, updatedOn: saved.decidedOn };
    },
    listReschedules: (departmentId) => store.reschedule.find({ departmentId }, { orderBy: "targetDate", desc: true }),
    previewReschedule: async ({ departmentId, sourceDate }) => (await regularOn(sourceDate, { departmentId })).map((e) => toSession(e, sourceDate, null)),
    rescheduleDay: async ({ departmentId, sourceDate, targetDate, reason, by }) => {
      if (isWeekend(sourceDate)) throw new Error("Pick a weekday to move. Saturdays and Sundays have no timetable.");
      if (sourceDate === targetDate) throw new Error("The two dates are the same");
      const [current] = await read(versionRow, `${VERSIONS} where v.is_current limit 1`);
      if (!current || targetDate > current.semesterEnd) throw new Error("The new date is after the last working day of the semester");
      const existing = await store.reschedule.find({ departmentId });
      if (existing.some((r) => r.sourceDate === sourceDate || r.targetDate === targetDate)) throw new Error("One of these dates is already part of another reschedule");
      if ((await sessionsOn(targetDate, { departmentId })).length) throw new Error("The new date already has classes. Pick a weekend or a holiday.");
      const item = { id: `rs-${sourceDate}-${departmentId}`, departmentId, sourceDate, targetDate, reason, createdBy: by, createdAt: nowIso() };
      await store.reschedule.insert(item);
      return item;
    },
  };
}
