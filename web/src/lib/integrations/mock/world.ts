import "server-only";
import { addDays, weekday } from "@/lib/dates";
import type { Programme } from "@/lib/permissions";
import { readJson, writeJson } from "@/lib/store/json-file";
import type { ClassGroup, Faculty, Offering, Semester, Student } from "../mis/types";
import type { Reschedule, Slot, TimetableEntry, TimetableVersion, TimetableWorkflow } from "../timetable/types";
import { BATCHES, CURRICULUM, DEPARTMENTS, FACULTY_NAMES, FIRST_NAMES, HOLIDAYS, LAST_NAMES, NAMED_STUDENTS, type DeptId } from "./curriculum";

/** One consistent, deterministic institute shared by all three mock adapters. */
export const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const pick = <T,>(list: readonly T[], seed: string): T => list[hash(seed) % list.length];
const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");

export const PROGRAMME_LABEL: Record<Programme, string> = { BTECH: "B.Tech", MTECH: "M.Tech", PHD: "PhD" };
const CURRENT_YEAR = 2026;

function semester(year: number, term: "Odd" | "Even"): Semester {
  const academicYear = `${year}-${String(year + 1).slice(2)}`;
  return {
    id: `${academicYear}-${term.toUpperCase()}`, label: `${term} semester ${academicYear}`, academicYear, term,
    startDate: term === "Odd" ? `${year}-07-20` : `${year + 1}-01-04`, endDate: term === "Odd" ? `${year}-11-27` : `${year + 1}-05-08`,
    current: year === CURRENT_YEAR && term === "Odd",
  };
}
export const SEMESTERS: Semester[] = [2026, 2025, 2024, 2023].flatMap((y) => (y === CURRENT_YEAR ? [semester(y, "Odd")] : [semester(y, "Even"), semester(y, "Odd")]));
export const CURRENT_SEMESTER = SEMESTERS[0];

export const FACULTY: Faculty[] = DEPARTMENTS.flatMap((d) =>
  FACULTY_NAMES[d.id].map((n, i) => ({
    id: `${d.id}-F${String(i + 1).padStart(2, "0")}`, name: `Dr. ${n}`, email: `${slug(n)}@nitt.edu`,
    designation: i === 0 ? "Professor and Head" : i < 3 ? "Associate Professor" : "Assistant Professor", departmentId: d.id,
    cabin: `${d.id} Block, Room ${201 + i * 3}`, phone: `0431-250${3200 + (hash(d.id) % 40) * 10 + i}`,
    officeHours: pick(["Mon and Wed, 16:00 to 17:00", "Tue and Thu, 15:30 to 16:30", "Friday, 14:00 to 16:00"], n),
    specialisation: pick(["Networks and Systems", "Machine Learning", "Theory and Algorithms", "Design and Modelling", "Sensing and Control"], `${n}s`),
  })),
);
export const facultyById = new Map(FACULTY.map((f) => [f.id, f]));
export const hodOf = (dept: string) => `${dept}-F01`;

const semesterOf = (year: number) => (CURRENT_YEAR - year) * 2 + 1;
export const CLASSES: ClassGroup[] = BATCHES.map((b) => ({
  id: `${b.dept}-${b.programme}-${b.year}-${b.section}`,
  label: `${PROGRAMME_LABEL[b.programme]} ${b.dept}, Semester ${semesterOf(b.year)}, Section ${b.section}`,
  departmentId: b.dept, programme: b.programme, semester: semesterOf(b.year), section: b.section,
  batch: `${b.year} to ${b.year + (b.programme === "BTECH" ? 4 : 2)}`, strength: b.count + b.lateral.length,
}));
export const classById = new Map(CLASSES.map((c) => [c.id, c]));

const PREFIX: Record<Programme, string> = { BTECH: "1", MTECH: "2", PHD: "4" };
function student(dept: DeptId, programme: Programme, year: number, n: number, classId: string | null): Student {
  const digit = DEPARTMENTS.find((d) => d.id === dept)!.digit;
  const serial = String(n).padStart(3, "0");
  const rollNo = `${PREFIX[programme]}${digit}1${String(year).slice(2)}${serial}`;
  const name = NAMED_STUDENTS[rollNo] ?? `${pick(FIRST_NAMES, `${rollNo}f`)} ${pick(LAST_NAMES, `${rollNo}l`)}`;
  return {
    rollNo, registerNo: `${{ BTECH: "BT", MTECH: "MT", PHD: "PH" }[programme]}${String(year).slice(2)}${dept}${serial}`, name, email: `${rollNo}@nitt.edu`,
    programme, departmentId: dept, classId, semester: semesterOf(year), batch: String(year), phone: `90000 ${String(10000 + (hash(rollNo) % 89999))}`,
    dateOfBirth: `${year - 18}-0${1 + (hash(rollNo) % 9)}-1${hash(`${rollNo}d`) % 10}`, bloodGroup: pick(["O+", "A+", "B+", "AB+", "O-"], rollNo),
    hostel: pick(["Garnet A", "Opal B", "Zircon C", "Amber A", "Day scholar"], rollNo), address: pick(["Tiruchirappalli, Tamil Nadu", "Chennai, Tamil Nadu", "Kochi, Kerala", "Hyderabad, Telangana", "Pune, Maharashtra", "Kolkata, West Bengal"], rollNo),
    guardian: `${pick(["Suresh", "Geetha", "Mahesh", "Radha", "Vijay"], rollNo)} ${name.split(" ").at(-1)}`,
    advisorId: FACULTY.filter((f) => f.departmentId === dept)[1 + (n % 2)].id,
    cgpa: programme === "BTECH" && year === CURRENT_YEAR ? null : Math.round((6.4 + (hash(`${rollNo}g`) % 330) / 100) * 100) / 100, photoUrl: null,
  };
}
export const STUDENTS: Student[] = [
  ...BATCHES.flatMap((b, i) => [...Array.from({ length: b.count }, (_, k) => b.from + k), ...b.lateral].map((n) => student(b.dept, b.programme, b.year, n, CLASSES[i].id))),
  ...Array.from({ length: 8 }, (_, k) => student("CSE", "PHD", 2024, k + 1, null)),
  ...Array.from({ length: 4 }, (_, k) => student("ECE", "PHD", 2024, k + 1, null)),
];
export const studentByRoll = new Map(STUDENTS.map((s) => [s.rollNo, s]));

export const OFFERINGS: (Offering & { hours: number })[] = CLASSES.flatMap((c) => {
  const joined = CURRENT_YEAR - (c.semester - 1) / 2;
  return Array.from({ length: c.semester }, (_, i) => c.semester - i).flatMap((sem) => {
    const term = SEMESTERS.find((s) => s.id === semester(joined + Math.floor((sem - 1) / 2), sem % 2 ? "Odd" : "Even").id);
    if (!term) return [];
    return (CURRICULUM[`${c.departmentId}-${c.programme}-${sem}`] ?? []).map(([code, name, credits, hours, f]) => {
      const facultyId = `${c.departmentId}-F0${f}`;
      return {
        id: `${code}-${c.id}`, code, name, credits, hours, type: name.endsWith("Laboratory") ? ("Lab" as const) : /PE\d/.test(code) ? ("Elective" as const) : ("Theory" as const),
        classId: c.id, classLabel: `${PROGRAMME_LABEL[c.programme]} ${c.departmentId}, Semester ${sem}, Section ${c.section}`, departmentId: c.departmentId, programme: c.programme,
        semesterId: term.id, semesterLabel: term.label, current: term.current, facultyId, facultyName: facultyById.get(facultyId)!.name,
      };
    });
  });
});
export const offeringById = new Map(OFFERINGS.map((o) => [o.id, o]));

export const SLOTS: Slot[] = [["08:30", "09:20"], ["09:20", "10:10"], ["10:30", "11:20"], ["11:20", "12:10"], ["13:30", "14:20"], ["14:20", "15:10"], ["15:30", "16:20"], ["16:20", "17:10"]].map(([start, end], index) => ({ index, start, end }));

export const VERSIONS: TimetableVersion[] = SEMESTERS.flatMap((s) => {
  const mid = addDays(s.startDate, 31);
  const base = { semesterId: s.id, semesterLabel: s.label, academicYear: s.academicYear };
  return [
    { ...base, id: `${s.id}-r2`, revision: 2, effectiveFrom: mid, effectiveTo: s.current ? null : s.endDate, current: s.current },
    { ...base, id: `${s.id}-r1`, revision: 1, effectiveFrom: s.startDate, effectiveTo: addDays(mid, -1), current: false },
  ];
});

const schedules = new Map<string, TimetableEntry[]>();
/** Greedy, clash-free weekly schedule for the whole institute in one timetable version. */
export function scheduleFor(versionId: string): TimetableEntry[] {
  const cached = schedules.get(versionId);
  if (cached) return cached;
  const version = VERSIONS.find((v) => v.id === versionId);
  const out: TimetableEntry[] = [];
  const busy = new Set<string>();
  // Labs need three hours in a row, so they are placed before theory fills the afternoons.
  const pending = OFFERINGS.filter((x) => x.semesterId === version?.semesterId).sort((a, b) => Number(b.type === "Lab") - Number(a.type === "Lab"));
  for (const o of pending) {
    const lab = o.type === "Lab";
    const theorySlots = [0, 1, 2, 3, 4, 5];
    const start = hash(`${o.id}${version!.revision}`);
    let left = o.hours;
    const place = (day: number, slot: number) => {
      busy.add(`${o.classId}${day}${slot}`).add(`${o.facultyId}${day}${slot}`);
      out.push({ day, slot, offeringId: o.id, code: o.code, name: o.name, classId: o.classId, classLabel: o.classLabel, facultyId: o.facultyId, facultyName: o.facultyName, room: lab ? `${o.departmentId} Lab ${1 + (start % 3)}` : `LHC ${101 + (hash(o.classId) % 24)}` });
      left--;
    };
    const free = (day: number, slot: number) => !busy.has(`${o.classId}${day}${slot}`) && !busy.has(`${o.facultyId}${day}${slot}`);
    if (lab) {
      for (let i = 0; i < 5 && left; i++) {
        const day = 1 + ((start + i) % 5);
        if ([5, 6, 7].every((s) => free(day, s))) [5, 6, 7].forEach((s) => place(day, s));
      }
    } else {
      // At most one hour per day first, then fill whatever remains.
      for (const perDay of [1, 2]) {
        for (let i = 0; i < 5 && left; i++) {
          const day = 1 + ((start + i) % 5);
          if (out.filter((e) => e.offeringId === o.id && e.day === day).length >= perDay) continue;
          const slot = theorySlots.map((s) => (s + start) % theorySlots.length).find((s) => free(day, s));
          if (slot !== undefined) place(day, slot);
        }
      }
    }
  }
  schedules.set(versionId, out);
  return out;
}

export const isHoliday = (date: string) => HOLIDAYS.some((h) => h.date === date);
export const versionOn = (date: string) => VERSIONS.find((v) => v.effectiveFrom <= date && date <= (v.effectiveTo ?? CURRENT_SEMESTER.endDate));

/** Writes made through the mock adapters, so allotments and reschedules survive a restart. */
interface MockState {
  guides: Record<string, { guideId: string; updatedOn: string }>;
  reschedules: Reschedule[];
  workflows: Record<string, Pick<TimetableWorkflow, "status" | "note" | "updatedOn">>;
}
const INITIAL: MockState = {
  guides: {},
  reschedules: [{ id: "rs-1", departmentId: "CSE", sourceDate: "2026-10-02", targetDate: "2026-10-10", reason: "Gandhi Jayanti", createdBy: "Dr. S. Venkatesh", createdAt: "2026-09-25T05:30:00.000Z" }],
  workflows: {},
};
export const mockState = (): MockState => readJson<MockState>("mock-state.json") ?? structuredClone(INITIAL);
export function updateMockState(change: (s: MockState) => void): void {
  const s = mockState();
  change(s);
  writeJson("mock-state.json", s);
}

/** Dates on which an offering met, newest last. */
export function heldDates(offeringId: string, until: string): { date: string; slot: number }[] {
  const o = offeringById.get(offeringId);
  const sem = SEMESTERS.find((s) => s.id === o?.semesterId);
  if (!o || !sem) return [];
  const out: { date: string; slot: number }[] = [];
  const last = until < sem.endDate ? until : sem.endDate;
  for (let d = sem.startDate; d <= last; d = addDays(d, 1)) {
    if (weekday(d) === 0 || weekday(d) === 6 || isHoliday(d)) continue;
    const v = versionOn(d);
    if (v) for (const e of scheduleFor(v.id)) if (e.offeringId === offeringId && e.day === weekday(d)) out.push({ date: d, slot: e.slot });
  }
  return out;
}
