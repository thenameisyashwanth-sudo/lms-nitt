import "server-only";
import { nowIso, today } from "@/lib/clock";
import { addDays } from "@/lib/dates";
import { DEPARTMENTS } from "../mock/curriculum";
import { CLASSES, FACULTY, OFFERINGS, SEMESTERS, SLOTS, STUDENTS, facultyById, hash, heldDates, hodOf, mockState, offeringById, studentByRoll, updateMockState } from "../mock/world";
import type { Allotment, CampusAdapter, Offering, OfferingDetail, Student } from "./types";

const UNITS: Record<string, [string, string][]> = {
  CSPC51: [
    ["Foundations and the physical layer", "Network edge and core, layering, delay and throughput, transmission media, switching"],
    ["Data link layer", "Framing, error detection, sliding window protocols, medium access, Ethernet, VLANs"],
    ["Network layer", "IPv4 and IPv6 addressing, subnetting, forwarding, link state and distance vector routing, BGP"],
    ["Transport layer", "UDP, TCP connection management, flow control, congestion control, QUIC"],
    ["Applications and security", "DNS, HTTP, mail, TLS, firewalls, network management"],
  ],
  CSPC52: [
    ["Data modelling", "Entity relationship model, relational model, relational algebra"],
    ["SQL", "Queries, joins, views, constraints, triggers, embedded SQL"],
    ["Database design", "Functional dependencies, normal forms, decomposition"],
    ["Transactions", "ACID properties, serialisability, locking, timestamping, recovery"],
    ["Storage and indexing", "File organisation, B+ trees, hashing, query processing and optimisation"],
  ],
};
const unitsFor = (o: Offering) =>
  UNITS[o.code] ?? [
    [`Introduction to ${o.name}`, "Scope, terminology, history and motivating problems"], ["Core principles", "Fundamental models, assumptions and governing results"],
    ["Methods and techniques", "Standard methods, worked problems and comparison of approaches"], ["Design and analysis", "Design procedure, performance analysis and trade-offs"],
    ["Applications and current practice", "Case studies, industrial practice and open problems"],
  ];

const strip = (row: (typeof OFFERINGS)[number]): Offering => { const { hours, ...o } = row; void hours; return o; };

function detail(id: string): OfferingDetail | null {
  const o = offeringById.get(id);
  if (!o) return null;
  const sem = SEMESTERS.find((s) => s.id === o.semesterId)!;
  const units = unitsFor(o);
  const topics = units.flatMap(([, t], u) => t.split(", ").map((topic) => ({ topic: topic[0].toUpperCase() + topic.slice(1), unit: u + 1 })));
  const held = heldDates(id, today());
  return {
    ...strip(o),
    objectives: `Students will be able to explain the main ideas of ${o.name.toLowerCase()}, apply them to new problems and judge which approach suits a given situation.`,
    syllabus: units.map(([title, t], i) => ({ unit: i + 1, title, topics: t, hours: o.type === "Lab" ? 6 : 9 })),
    textbooks: [`Course reader for ${o.code}, Department of ${o.departmentId}, NIT Tiruchirappalli`, "Reference texts as listed by the Board of Studies"],
    coursePlan: Array.from({ length: 16 }, (_, w) => {
      const t = topics[Math.min(topics.length - 1, Math.floor((w / 16) * topics.length))];
      return { week: w + 1, startDate: addDays(sem.startDate, w * 7), topic: t.topic, unit: t.unit, assessment: w === 5 ? "Cycle test 1" : w === 10 ? "Cycle test 2" : w === 13 ? "Assignment due" : null };
    }),
    courseLog: held.map((h, i) => ({ date: h.date, hour: `${SLOTS[h.slot].start} to ${SLOTS[h.slot].end}`, topic: topics[Math.min(topics.length - 1, Math.floor((i / 60) * topics.length))].topic, status: hash(`${id}${h.date}`) % 17 === 0 ? ("Not held" as const) : ("Held" as const) })).reverse(),
  };
}

const TITLES = ["Traffic-aware routing for campus shuttle networks", "Speech interface for Tamil agricultural advisories", "Low-power leak detection in water pipelines", "Graph learning for timetable conflict prediction", "Privacy-preserving hostel energy analytics", "Edge inference for rail track inspection"];
export const isTeammate = (a: Student, b: Student) => a.classId === b.classId && Math.floor((Number(a.rollNo.slice(-3)) - 1) / 3) === Math.floor((Number(b.rollNo.slice(-3)) - 1) / 3);
/** BTech teams of three share a title. Everyone else has their own. */
export function projectTitleOf(s: Student): string | null {
  if (s.programme === "PHD") return "Doctoral research";
  if (!needsGuide(s)) return null;
  const lead = s.programme === "MTECH" ? s : STUDENTS.find((x) => isTeammate(x, s))!;
  return TITLES[hash(lead.rollNo) % TITLES.length];
}

export function guideOf(s: Student): string | null {
  const saved = mockState().guides[s.rollNo];
  if (saved) return saved.guideId;
  if (hash(s.rollNo) % 4 === 0 && !["106123015", "206125004", "406124002"].includes(s.rollNo)) return null;
  const pool = FACULTY.filter((f) => f.departmentId === s.departmentId);
  return pool[(s.programme === "BTECH" ? Math.floor((Number(s.rollNo.slice(-3)) - 1) / 3) : hash(s.rollNo)) % pool.length].id;
}
export const needsGuide = (s: Student) => s.programme === "PHD" || (s.programme === "MTECH" && s.semester >= 3) || (s.programme === "BTECH" && s.semester >= 7);
function allotment(s: Student): Allotment {
  const guideId = guideOf(s);
  return { rollNo: s.rollNo, studentName: s.name, programme: s.programme, departmentId: s.departmentId, semester: s.semester, projectTitle: projectTitleOf(s), guideId, guideName: guideId ? facultyById.get(guideId)!.name : null, updatedOn: mockState().guides[s.rollNo]?.updatedOn ?? (guideId ? "2026-08-03" : null) };
}

export const mockCampus: CampusAdapter = {
  health: async () => ({ ok: true, checkedAt: nowIso(), message: "Mock data, always available" }),
  listDepartments: async () => DEPARTMENTS.map((d) => ({ id: d.id, name: d.name, hodFacultyId: hodOf(d.id) })),
  listSemesters: async () => SEMESTERS,
  listClasses: async (dept) => CLASSES.filter((c) => !dept || c.departmentId === dept),
  listFaculty: async (dept) => FACULTY.filter((f) => !dept || f.departmentId === dept),
  getFaculty: async (id) => facultyById.get(id) ?? null,
  listStudents: async (f) => STUDENTS.filter((s) => (!f.departmentId || s.departmentId === f.departmentId) && (!f.classId || s.classId === f.classId)),
  getStudent: async (roll) => studentByRoll.get(roll) ?? null,
  listOfferings: async (f) => {
    const s = f.rollNo ? studentByRoll.get(f.rollNo) : undefined;
    if (f.rollNo && !s) return [];
    return OFFERINGS.filter((o) => (!s || o.classId === s.classId) && (!f.facultyId || o.facultyId === f.facultyId) && (!f.departmentId || o.departmentId === f.departmentId)).map(strip);
  },
  getOffering: async (id) => detail(id),
  getRoster: async (id) => {
    const o = offeringById.get(id);
    return o ? STUDENTS.filter((s) => s.classId === o.classId).map(({ rollNo, registerNo, name, photoUrl }) => ({ rollNo, registerNo, name, photoUrl })) : [];
  },
  getDoctoralCommittee: async (roll) => {
    const s = studentByRoll.get(roll);
    if (s?.programme !== "PHD") return null;
    const guideId = guideOf(s);
    const others = FACULTY.filter((f) => f.departmentId === s.departmentId && f.id !== guideId).slice(0, 2);
    return { guide: guideId ? facultyById.get(guideId)!.name : "Not allotted", coGuide: null, committee: [{ name: others[0].name, role: "Chairperson", department: s.departmentId }, { name: others[1].name, role: "Internal member", department: s.departmentId }, { name: "Dr. Anand Kulkarni", role: "External member", department: "EEE" }] };
  },
  listAllotments: async (f) => STUDENTS.filter((s) => needsGuide(s) && (!f.departmentId || s.departmentId === f.departmentId) && (!f.programme || s.programme === f.programme)).map(allotment).filter((a) => !f.guideId || a.guideId === f.guideId),
  setAllotment: async ({ rollNo, guideId }) => {
    const s = studentByRoll.get(rollNo);
    if (!s || !facultyById.has(guideId)) throw new Error("Student or guide not found");
    updateMockState((st) => { st.guides[rollNo] = { guideId, updatedOn: today() }; });
    return allotment(s);
  },
  listDepartmentStats: async () => DEPARTMENTS.map((d) => {
    const students = STUDENTS.filter((s) => s.departmentId === d.id);
    const count = (p: string) => students.filter((s) => s.programme === p).length;
    return { departmentId: d.id, name: d.name, faculty: FACULTY.filter((f) => f.departmentId === d.id).length, btech: count("BTECH"), mtech: count("MTECH"), phd: count("PHD"), courses: OFFERINGS.filter((o) => o.departmentId === d.id && o.current).length };
  }),
  listAnnouncements: async () => [
    { id: "a1", title: "Cycle test 2 timetable is out", body: "Tests run from 26 to 30 Oct. Check your hall before the day.", date: "2026-10-09", from: "Office of the Dean (Academics)" },
    { id: "a2", title: "Course feedback closes on 23 Oct", body: "Feedback is anonymous and takes about five minutes for each course.", date: "2026-10-07", from: "Office of the Dean (Academics)" },
    { id: "a3", title: "Central library open until midnight", body: "Extended hours apply on working days until the end semester exams finish.", date: "2026-10-05", from: "Central Library" },
  ],
};
