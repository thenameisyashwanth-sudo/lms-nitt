import { campus } from "@/lib/integrations";
import { can } from "@/lib/permissions";
import { getViewer, hasRole, myOfferings } from "@/lib/session";
import { visibleMaterials } from "@/lib/services/materials";

export interface SearchHit { kind: "Courses" | "Materials" | "People"; id: string; title: string; detail: string; href: string }

/** Search inside the viewer's own scope: their courses, materials they can open, and people they work with. */
export async function GET(request: Request) {
  const v = await getViewer();
  if (!v) return Response.json({ error: "Sign in first" }, { status: 401 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 80);
  if (q.length < 2) return Response.json([]);
  const has = (...text: string[]) => text.some((t) => t.toLowerCase().includes(q));
  const hits: SearchHit[] = [];
  const offerings = can(v, "courses", "read") ? await myOfferings(v) : [];
  hits.push(...offerings.filter((o) => has(o.code, o.name)).slice(0, 6).map((o): SearchHit => ({ kind: "Courses", id: o.id, title: `${o.code} ${o.name}`, detail: `${o.classLabel}, ${o.semesterLabel}`, href: `/courses/${o.id}` })));
  if (can(v, "courseMaterial", "read")) {
    hits.push(...(await visibleMaterials(v)).filter((m) => has(m.title, m.courseCode, m.courseName)).slice(0, 6).map((m): SearchHit => ({ kind: "Materials", id: m.id, title: m.title, detail: `${m.courseCode} ${m.courseName}`, href: `/materials?q=${encodeURIComponent(m.title)}` })));
  }
  const ownDepartment = hasRole(v, "FACULTY") || hasRole(v, "HOD") || hasRole(v, "STUDENT") ? v.departmentId : null;
  if (ownDepartment || hasRole(v, "DEAN")) {
    const faculty = await campus.listFaculty(ownDepartment ?? undefined);
    hits.push(...faculty.filter((f) => has(f.name, f.email)).slice(0, 6).map((f): SearchHit => ({ kind: "People", id: f.id, title: f.name, detail: `${f.designation}, ${f.departmentId}, ${f.cabin}`, href: `/people/${f.id}` })));
  }
  // Student names are only for staff who already see them: own classes for faculty, own department for the HOD.
  if (hasRole(v, "FACULTY") || hasRole(v, "HOD")) {
    const classes = new Set(offerings.filter((o) => o.current).map((o) => o.classId));
    const students = (await campus.listStudents({ departmentId: v.departmentId ?? "none" })).filter((s) => hasRole(v, "HOD") || (s.classId && classes.has(s.classId)));
    hits.push(...students.filter((s) => has(s.name, s.rollNo)).slice(0, 6).map((s): SearchHit => ({ kind: "People", id: s.rollNo, title: s.name, detail: `${s.rollNo}, semester ${s.semester}`, href: `/people/${s.rollNo}` })));
  }
  if (can(v, "users", "read")) {
    const { store } = await import("@/lib/store");
    hits.push(...(await store.user.find()).filter((u) => has(u.name, u.email)).slice(0, 8).map((u): SearchHit => ({ kind: "People", id: u.id, title: u.name, detail: u.email, href: `/admin/users?user=${u.id}` })));
  }
  return Response.json(hits);
}
