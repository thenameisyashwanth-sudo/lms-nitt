/** Gives an LMS account to every student and faculty member in the common database who has none. Existing accounts are left alone. */
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const { createDatabaseCampus } = await import("../src/lib/integrations/campus/database");
  const { store } = await import("../src/lib/store");
  const campus = createDatabaseCampus();
  const [departments, faculty, students, users] = await Promise.all([campus.listDepartments(), campus.listFaculty(), campus.listStudents({}), store.user.find()]);
  const heads = new Set(departments.map((d) => d.hodFacultyId));
  const known = new Set(users.flatMap((u) => [u.email.toLowerCase(), u.misId, u.id]));
  const base = { crClassId: null, active: true, createdAt: new Date().toISOString() };
  const people = [
    ...faculty.map((f) => ({ ...base, id: `u-${f.id}`, name: f.name, email: f.email.toLowerCase(), roles: heads.has(f.id) ? ["FACULTY" as const, "HOD" as const] : ["FACULTY" as const], departmentId: f.departmentId, misId: f.id, programme: null })),
    ...students.map((s) => ({ ...base, id: `u-${s.rollNo}`, name: s.name, email: s.email.toLowerCase(), roles: ["STUDENT" as const], departmentId: s.departmentId, misId: s.rollNo, programme: s.programme })),
  ].filter((p) => !known.has(p.email) && !known.has(p.misId) && !known.has(p.id));
  await store.user.insert(...people);
  console.log(`${people.length} accounts added. ${users.length} were there already.`);
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
