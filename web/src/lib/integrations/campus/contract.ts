/**
 * What the LMS reads from the common database: one view per entry, in the schema "campus".
 * The database team creates the views over its own tables. Names and types must match; extra columns are ignored.
 * The check script, the demo tables and docs/COMMON_DATABASE.md all come from this list.
 */
export interface Column { name: string; type: "text" | "int" | "numeric" | "date" | "time" | "bool" | "text[]"; null?: true; note?: string }
export interface View { name: string; owner: "Database team" | "Timetable team" | "PhD team"; purpose: string; key: string[]; columns: Column[] }

const c = (name: string, type: Column["type"] = "text", note?: string): Column => ({ name, type, ...(note ? { note } : {}) });
const opt = (name: string, type: Column["type"] = "text", note?: string): Column => ({ ...c(name, type, note), null: true });

export const CAMPUS_VIEWS: View[] = [
  { name: "departments", owner: "Database team", purpose: "Departments and who heads them", key: ["id"], columns: [c("id", "text", "Short code, for example CSE"), c("name"), opt("hod_faculty_id")] },
  { name: "semesters", owner: "Database team", purpose: "Current and past semesters", key: ["id"], columns: [c("id", "text", "Year first, for example 2026-27-ODD"), c("label"), c("academic_year", "text", "2026-27"), c("term", "text", "Odd or Even"), c("start_date", "date"), c("end_date", "date"), c("is_current", "bool", "True for exactly one row")] },
  { name: "faculty", owner: "Database team", purpose: "Teaching staff", key: ["id"], columns: [c("id", "text", "Faculty id, the same in every system"), c("name"), c("email", "text", "Institute email, used to sign in"), c("designation"), c("department_id"), opt("cabin"), opt("phone", "text", "Office phone"), opt("office_hours"), opt("specialisation")] },
  { name: "classes", owner: "Database team", purpose: "A batch and section", key: ["id"], columns: [c("id"), c("label", "text", "B.Tech CSE, Semester 5, Section A"), c("department_id"), c("programme", "text", "BTECH, MTECH or PHD"), c("semester", "int"), c("section"), c("batch", "text", "2024 to 2028")] },
  { name: "students", owner: "Database team", purpose: "Enrolled students. No personal details beyond these are needed", key: ["roll_no"], columns: [c("roll_no", "text", "The same in every system"), opt("register_no"), c("name"), c("email", "text", "Institute email, used to sign in"), c("programme", "text", "BTECH, MTECH or PHD"), c("department_id"), opt("class_id", "text", "Null for PhD scholars"), c("semester", "int"), c("batch", "text", "Year of joining"), opt("advisor_id", "text", "Faculty id"), opt("photo_url")] },
  { name: "courses", owner: "Database team", purpose: "Course catalogue", key: ["code"], columns: [c("code"), c("name"), c("credits", "numeric"), c("type", "text", "Theory, Lab or Elective"), opt("objectives"), opt("textbooks", "text[]")] },
  { name: "course_units", owner: "Database team", purpose: "Syllabus. May be empty at first", key: ["course_code", "unit"], columns: [c("course_code"), c("unit", "int"), c("title"), c("topics"), c("hours", "int")] },
  { name: "offerings", owner: "Database team", purpose: "A course taught to one class in one semester, past ones included", key: ["id"], columns: [c("id", "text", "Letters, digits, _ and - only"), c("course_code"), c("class_id"), c("class_label", "text", "The class as it was in that semester"), c("department_id"), c("programme"), c("semester_id"), c("faculty_id")] },
  { name: "enrolments", owner: "Database team", purpose: "Who takes which offering. This decides who can open a course and its files", key: ["offering_id", "roll_no"], columns: [c("offering_id"), c("roll_no")] },
  { name: "course_plan", owner: "Database team", purpose: "Weekly plan of an offering. May be empty at first", key: ["offering_id", "week"], columns: [c("offering_id"), c("week", "int"), c("start_date", "date"), c("topic"), c("unit", "int"), opt("assessment")] },
  { name: "announcements", owner: "Database team", purpose: "Institute notices. May be empty at first", key: ["id"], columns: [c("id"), c("title"), c("body"), c("published_on", "date"), c("issued_by")] },
  { name: "timetable_slots", owner: "Timetable team", purpose: "Class hours of a day", key: ["id"], columns: [c("id"), c("start_time", "time"), c("end_time", "time")] },
  { name: "timetable_versions", owner: "Timetable team", purpose: "Each revision and the dates it is in force", key: ["id"], columns: [c("id"), c("semester_id"), c("revision", "int"), c("effective_from", "date"), opt("effective_to", "date", "Null while in force"), c("is_current", "bool", "True for exactly one row")] },
  { name: "timetable_entries", owner: "Timetable team", purpose: "One class hour in the week", key: ["version_id", "day", "slot_id", "offering_id"], columns: [c("version_id"), c("day", "int", "1 is Monday, 5 is Friday"), c("slot_id"), c("offering_id"), c("room")] },
  { name: "timetable_status", owner: "Timetable team", purpose: "Where each class timetable stands", key: ["class_id"], columns: [c("class_id"), c("revision", "int"), c("status", "text", "Awaiting approval, Changes requested, Approved or Published"), opt("note"), c("updated_on", "date")] },
  { name: "phd_scholars", owner: "PhD team", purpose: "Stage of each scholar", key: ["roll_no"], columns: [c("roll_no"), c("stage"), opt("co_guide")] },
  { name: "phd_milestones", owner: "PhD team", purpose: "Milestones in order", key: ["roll_no", "position"], columns: [c("roll_no"), c("position", "int"), c("name"), opt("completed_on", "date"), c("status", "text", "Completed, In progress or Not started")] },
  { name: "phd_committee", owner: "PhD team", purpose: "Doctoral committee, without the guide", key: ["roll_no", "position"], columns: [c("roll_no"), c("position", "int"), c("name"), c("role"), c("department")] },
];
