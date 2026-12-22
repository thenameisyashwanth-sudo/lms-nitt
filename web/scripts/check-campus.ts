/** Checks that the common database has every view and column the LMS reads, and that the values can be used. */
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const { checkViews } = await import("../src/lib/integrations/database");
  const problems = await checkViews("Common database");
  if (problems.length) { console.log(problems.join("\n")); throw new Error(`${problems.length} problems found. docs/COMMON_DATABASE.md lists every view.`); }
  const { createDatabaseCampus } = await import("../src/lib/integrations/campus/database");
  const { createDatabaseTimetable } = await import("../src/lib/integrations/timetable/database");
  const campus = createDatabaseCampus(), timetable = createDatabaseTimetable();
  const [semesters, students, faculty, classes] = await Promise.all([campus.listSemesters(), campus.listStudents({}), campus.listFaculty(), campus.listClasses()]);
  const warn: string[] = [];
  if (semesters.filter((s) => s.current).length !== 1) warn.push("Exactly one semester must have is_current = true");
  if (semesters.some((s) => !/^\d{4}-\d{2}-/.test(s.id))) warn.push("Semester ids must start with the academic year, for example 2026-27-ODD");
  const cls = classes[0];
  if (cls && !(await timetable.getTimetable({ scope: "class", id: cls.id }))?.entries.length) warn.push(`No current timetable for ${cls.label}`);
  console.log(`All views are in place: ${students.length} students, ${faculty.length} faculty, ${classes.length} classes.`);
  if (warn.length) throw new Error(warn.join("\n"));
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
