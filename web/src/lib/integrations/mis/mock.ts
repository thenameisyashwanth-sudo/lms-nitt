import "server-only";
import { nowIso, today } from "@/lib/clock";
import { addDays } from "@/lib/dates";
import { DEPARTMENTS } from "../mock/curriculum";
import { CLASSES, CURRENT_SEMESTER, FACULTY, OFFERINGS, SEMESTERS, SLOTS, STUDENTS, facultyById, hash, heldDates, hodOf, mockState, offeringById, studentByRoll, updateMockState } from "../mock/world";
import type { Allotment, MisAdapter, Offering, OfferingDetail, Project, Student } from "./types";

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

const strip = ({ hours: _hours, ...o }: (typeof OFFERINGS)[number]): Offering => o;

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

const offeringsOfClass = (classId: string | null) => OFFERINGS.filter((o) => o.classId === classId);

function attendance(s: Student) {
  return offeringsOfClass(s.classId).filter((o) => o.current).map((o) => {
    const held = heldDates(o.id, addDays(today(), -1)).length;
    // The demo student is deliberately short in one course so the warning is visible.
    const rate = s.rollNo === "106124007" && o.code === "CSPE51" ? 0.69 : 0.74 + (hash(`${s.rollNo}${o.id}`) % 26) / 100;
    return { offeringId: o.id, code: o.code, name: o.name, facultyName: o.facultyName, held, attended: Math.round(held * rate), updatedOn: addDays(today(), -1) };
  });
}

const TITLES = ["Traffic-aware routing for campus shuttle networks", "Speech interface for Tamil agricultural advisories", "Low-power leak detection in water pipelines", "Graph learning for timetable conflict prediction", "Privacy-preserving hostel energy analytics", "Edge inference for rail track inspection"];

function project(s: Student): Project | null {
  const isMtech = s.programme === "MTECH" && s.semester >= 3;
  if (!isMtech && !(s.programme === "BTECH" && s.semester >= 7)) return null;
  const guide = facultyById.get(guideOf(s) ?? "") ?? null;
  const team = isMtech ? [s] : STUDENTS.filter((x) => x.classId === s.classId && Math.floor((Number(x.rollNo.slice(-3)) - 1) / 3) === Math.floor((Number(s.rollNo.slice(-3)) - 1) / 3));
  const title = TITLES[hash(team[0].rollNo) % TITLES.length];
  const panel = FACULTY.filter((f) => f.departmentId === s.departmentId && f.id !== guide?.id).slice(1, 4).map((f) => f.name);
  return {
    rollNo: s.rollNo, kind: isMtech ? "MTech project" : "Major project", title,
    abstract: "The work studies the problem on institute data, compares two established methods with a proposed one, and reports accuracy, cost and practical limits.",
    status: "In progress", guide: guide?.name ?? "Not allotted", guideEmail: guide?.email ?? "", coGuide: isMtech ? "Dr. Nandini Iyer" : null, allotmentStatus: guide ? "Guide allotted" : "Awaiting allotment",
    team: team.map((t) => ({ rollNo: t.rollNo, name: t.name })),
    phases: isMtech ? [{ name: "Project Phase I", semester: 3, title, status: "In progress" }, { name: "Project Phase II", semester: 4, title: "To be registered", status: "Not started" }] : [],
    reviews: [
      { name: "Zeroth review", date: "2026-08-21", panel, marks: 18, max: 20, remarks: "Problem is well scoped. Add a baseline from recent literature." },
      { name: "First review", date: "2026-09-25", panel, marks: 25, max: 30, remarks: "Good progress. Report variance across runs." },
      { name: "Second review", date: "2026-10-30", panel, marks: null, max: 30, remarks: null },
      { name: "Final review", date: isMtech ? "2027-04-23" : "2026-11-20", panel, marks: null, max: 20, remarks: null },
    ],
    submissions: [
      { name: "Progress report 1", dueDate: "2026-09-18", status: "Submitted", submittedOn: "2026-09-17" }, { name: "Progress report 2", dueDate: "2026-10-23", status: "Due", submittedOn: null },
      ...(isMtech ? (["Plagiarism report", "Draft thesis", "Final thesis"].map((name, i) => ({ name, dueDate: `2027-0${4 + (i > 0 ? 1 : 0)}-${10 + i * 7}`, status: "Not started" as const, submittedOn: null }))) : [{ name: "Final report", dueDate: "2026-11-16", status: "Not started" as const, submittedOn: null }]),
    ],
    viva: isMtech ? { date: null, examiners: [], result: null } : null,
    publications: isMtech ? [{ title: `A baseline study: ${title.toLowerCase()}`, venue: "National student research symposium", status: "Under review" }] : [],
    internships: isMtech ? [{ organisation: "Regional research laboratory", period: "May 2026 to Jul 2026", role: "Research intern" }] : [],
    assistantship: isMtech ? { duty: "Tutor, Data Structures Laboratory", hoursPerWeek: 8, supervisor: "Dr. Imran Sheikh", hoursThisMonth: 14 } : null,
  };
}

function guideOf(s: Student): string | null {
  const saved = mockState().guides[s.rollNo];
  if (saved) return saved.guideId;
  if (hash(s.rollNo) % 4 === 0 && !["106123015", "206125004", "406124002"].includes(s.rollNo)) return null;
  const pool = FACULTY.filter((f) => f.departmentId === s.departmentId);
  return pool[(s.programme === "BTECH" ? Math.floor((Number(s.rollNo.slice(-3)) - 1) / 3) : hash(s.rollNo)) % pool.length].id;
}
const needsGuide = (s: Student) => s.programme === "PHD" || (s.programme === "MTECH" && s.semester >= 3) || (s.programme === "BTECH" && s.semester >= 7);
function allotment(s: Student): Allotment {
  const guideId = guideOf(s);
  return { rollNo: s.rollNo, studentName: s.name, programme: s.programme, departmentId: s.departmentId, semester: s.semester, projectTitle: project(s)?.title ?? (s.programme === "PHD" ? "Doctoral research" : null), guideId, guideName: guideId ? facultyById.get(guideId)!.name : null, updatedOn: mockState().guides[s.rollNo]?.updatedOn ?? (guideId ? "2026-08-03" : null) };
}

export const mockMis: MisAdapter = {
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
  getMarks: async (roll) => {
    const s = studentByRoll.get(roll);
    return offeringsOfClass(s?.classId ?? null).map((o) => {
      const sem = SEMESTERS.find((x) => x.id === o.semesterId)!;
      const score = (name: string, max: number, week: number) => {
        const date = addDays(sem.startDate, week * 7 + 2);
        return { name, max, date, scored: date <= today() ? Math.round(max * (0.58 + (hash(`${roll}${o.id}${name}`) % 40) / 100)) : null };
      };
      const components = o.type === "Lab" ? [score("Lab record", 40, 12), score("Lab exam", 60, 16)] : [score("Cycle test 1", 20, 6), score("Cycle test 2", 20, 11), score("Assignment", 10, 14), score("End semester exam", 50, 18)];
      const total = components.reduce((t, c) => t + (c.scored ?? 0), 0);
      return { offeringId: o.id, code: o.code, name: o.name, credits: o.credits, semesterId: o.semesterId, semesterLabel: o.semesterLabel, current: o.current, components, grade: o.current ? null : total >= 88 ? "S" : total >= 78 ? "A" : total >= 68 ? "B" : total >= 58 ? "C" : "D" };
    });
  },
  getAttendance: async (roll) => {
    const s = studentByRoll.get(roll);
    return s ? attendance(s) : [];
  },
  getClassAttendance: async (classId, threshold) => STUDENTS.filter((s) => s.classId === classId).map((s) => {
    const rows = attendance(s);
    const sum = (k: "held" | "attended") => rows.reduce((t, r) => t + r[k], 0);
    return { rollNo: s.rollNo, name: s.name, held: sum("held"), attended: sum("attended"), coursesBelow: rows.filter((r) => r.held && (r.attended / r.held) * 100 < threshold).map((r) => r.code) };
  }),
  getProject: async (roll) => {
    const s = studentByRoll.get(roll);
    return s ? project(s) : null;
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
    if (!s || !facultyById.has(guideId)) throw new Error("Student or guide not found in MIS");
    updateMockState((st) => { st.guides[rollNo] = { guideId, updatedOn: today() }; });
    return allotment(s);
  },
  listDepartmentStats: async () => DEPARTMENTS.map((d) => {
    const students = STUDENTS.filter((s) => s.departmentId === d.id);
    const count = (p: string) => students.filter((s) => s.programme === p).length;
    return { departmentId: d.id, name: d.name, faculty: FACULTY.filter((f) => f.departmentId === d.id).length, btech: count("BTECH"), mtech: count("MTECH"), phd: count("PHD"), courses: OFFERINGS.filter((o) => o.departmentId === d.id && o.current).length, averageAttendance: 81 + (hash(d.id) % 11), belowThreshold: 2 + (hash(`${d.id}b`) % 9) };
  }),
  listAnnouncements: async () => [
    { id: "a1", title: "Cycle test 2 timetable is out", body: `Tests run in the week of ${CURRENT_SEMESTER.label.toLowerCase()} week 11. Check your hall before the day.`, date: "2026-10-09", from: "Office of the Dean (Academics)" },
    { id: "a2", title: "Course feedback closes on 23 Oct", body: "Feedback is anonymous and takes about five minutes for each course.", date: "2026-10-07", from: "Office of the Dean (Academics)" },
    { id: "a3", title: "Central library open until midnight", body: "Extended hours apply on working days until the end semester exams finish.", date: "2026-10-05", from: "Central Library" },
  ],
};
