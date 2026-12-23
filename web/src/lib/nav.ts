import { can, type Module, type Programme, type Role, type RoleView } from "./permissions";

export type IconName = "home" | "user" | "calendar" | "clock" | "book" | "marks" | "check" | "folder" | "project" | "advisor" | "activity" | "report" | "pending" | "external" | "building" | "move" | "swap" | "link" | "shield" | "settings" | "plug" | "users" | "phd" | "institute";
export interface NavItem { href: string; label: string; icon: IconName; external?: boolean; /** Shown in the phone's bottom bar */ primary?: string }
export interface NavGroup { label: string; items: NavItem[] }

export interface NavInput { roles: Role[]; view: RoleView; active: Role[]; programme: Programme | null; misUrl: string; /** False when marks and attendance open the MIS website */ misInLms: boolean }

/** Sidebar for the hat the person is wearing. An item appears only if can() allows it. */
export function navFor({ roles, view, active, programme, misUrl, misInLms }: NavInput): NavGroup[] {
  const allow = (module: Module, item: NavItem, write = false): NavItem[] => (can({ roles, view }, module, write ? "write" : "read") ? [item] : []);
  const has = (r: Role) => active.includes(r);
  const home: NavItem = { href: "/", label: "Dashboard", icon: "home", primary: "Home" };
  const activity: NavItem = { href: "/activity", label: "My activity", icon: "activity" };
  const reports: NavItem = { href: "/reports", label: "Reports", icon: "report" };
  const calendar = allow("calendar", { href: "/calendar", label: "Academic calendar", icon: "calendar", primary: has("STUDENT") || has("FACULTY") || has("HOD") ? undefined : "Calendar" });
  const timetable = (primary?: string) => allow("timetable", { href: "/timetable", label: "Timetable", icon: "clock", primary });
  const groups: NavGroup[] = [];

  if (has("STUDENT")) {
    const phd = programme === "PHD";
    groups.push(
      { label: "Overview", items: [home, ...(phd ? [{ href: "/phd", label: "PhD workspace", icon: "phd" as const, primary: "PhD" }] : timetable("Timetable")), { ...calendar[0], primary: phd ? "Calendar" : undefined }] },
      { label: "Academics", items: [
        ...allow("courses", { href: "/courses", label: phd ? "Coursework" : "Courses", icon: "book", primary: phd || misInLms ? undefined : "Courses" }),
        ...allow("courseMaterial", { href: "/materials", label: "Learning materials", icon: "folder", primary: "Materials" }),
        ...(phd ? [] : [
          ...(misInLms
            ? [...allow("marks", { href: "/marks", label: "Assessments and marks", icon: "marks" }), ...allow("studentAttendance", { href: "/attendance", label: "Attendance", icon: "check", primary: "Attendance" })]
            : allow("marks", { href: misUrl, label: "Marks and attendance in MIS", icon: "external", external: true })),
          { href: "/projects", label: "Projects", icon: "project" as const }]),
      ] },
      { label: "Personal", items: [{ href: "/profile", label: "My profile", icon: "user" }, { href: "/advisor", label: phd ? "Guide and committee" : "Faculty advisor", icon: "advisor" }, ...(phd ? [] : [reports]), activity] },
    );
  }
  if (has("CR")) groups.push({ label: "CR: Faculty Attendance", items: allow("facultyAttendance", { href: "/cr", label: "Mark today’s classes", icon: "check" }, true) });
  if (has("FACULTY")) {
    groups.push(
      { label: "Overview", items: [home, ...timetable("Timetable"), ...calendar] },
      { label: "Teaching", items: [
        ...allow("courses", { href: "/courses", label: "My courses", icon: "book" }),
        ...allow("courseMaterial", { href: "/materials", label: "Learning materials", icon: "folder", primary: "Materials" }),
        ...allow("classChanges", { href: "/class-changes", label: "Class changes", icon: "swap" }, true),
        ...allow("guideAllotment", { href: "/guide-allotment", label: "My project students", icon: "project" }),
      ] },
      { label: "Attendance", items: [
        ...allow("studentAttendance", { href: "/attendance-assistant", label: "Attendance assistant", icon: "check", primary: "Attendance" }, true),
        ...allow("studentAttendance", { href: "/pending-mis", label: "Pending MIS updates", icon: "pending" }, true),
        { href: misUrl, label: "Update attendance in MIS", icon: "external", external: true },
        ...allow("facultyAttendance", { href: "/faculty-attendance", label: "Faculty attendance", icon: "advisor" }),
      ] },
      { label: "Personal", items: [{ href: "/profile", label: "My profile", icon: "user" }, reports, activity] },
    );
  }
  if (has("HOD")) {
    groups.push(
      { label: "Department", items: [home, ...allow("departmentOverview", { href: "/department", label: "Department overview", icon: "building", primary: "Overview" }), ...allow("courses", { href: "/courses", label: "Department courses", icon: "book" }), ...calendar] },
      { label: "Timetables", items: [
        ...allow("timetable", { href: "/department/timetables", label: "Department timetables", icon: "clock", primary: "Timetables" }, true),
        ...allow("classChanges", { href: "/class-changes", label: "Class changes", icon: "swap" }, true),
        ...allow("timetable", { href: "/department/reschedule", label: "Reschedule a working day", icon: "move", primary: "Reschedule" }, true),
      ] },
      { label: "People", items: [
        ...allow("guideAllotment", { href: "/guide-allotment", label: "Guide and project allotment", icon: "link" }, true),
        ...allow("facultyAttendance", { href: "/faculty-attendance", label: "Faculty attendance", icon: "check" }),
      ] },
      { label: "Records", items: [reports, ...allow("departmentActivity", { href: "/department/activity", label: "Department activity", icon: "shield" }), activity] },
    );
  }
  if (has("DEAN")) {
    groups.push(
      { label: "Institute", items: [home, ...allow("instituteOverview", { href: "/institute", label: "Institute overview", icon: "institute", primary: "Institute" }), ...calendar, ...allow("guideAllotment", { href: "/guide-allotment", label: "PhD guide allotment", icon: "link", primary: "Guides" }, true), ...timetable()] },
      { label: "Records", items: [reports, activity] },
    );
  }
  if (has("SUPER_USER")) {
    groups.push(
      { label: "Administration", items: [home, ...allow("users", { href: "/admin/users", label: "Users and roles", icon: "users", primary: "Users" }), ...allow("integrations", { href: "/admin/integrations", label: "Integration status", icon: "plug", primary: "Systems" }), ...allow("settings", { href: "/admin/settings", label: "Settings", icon: "settings" }), ...allow("auditLog", { href: "/admin/activity", label: "Full activity log", icon: "shield", primary: "Log" })] },
      { label: "Reference", items: [{ ...calendar[0], primary: undefined }, ...timetable(), reports, activity] },
    );
  }
  return groups;
}
