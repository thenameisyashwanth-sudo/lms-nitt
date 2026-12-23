import "server-only";
import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/auth";
import { campus } from "@/lib/integrations";
import type { Offering } from "@/lib/integrations/campus/types";
import type { TimetableTarget } from "@/lib/integrations/timetable/types";
import { activeRoles, can, type Action, type Module, type Programme, type Role, type RoleView } from "@/lib/permissions";
import { store, type User } from "@/lib/store";

export const VIEW_COOKIE = "nitt_view";

export interface Viewer extends User {
  view: RoleView;
  /** Roles that count right now */
  active_roles: Role[];
  /** HOD + Faculty people get the My Teaching / Department switch */
  canSwitch: boolean;
}

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await auth();
  if (!session?.user?.id) return null;
  const user = await store.user.get(session.user.id);
  if (!user?.active) return null;
  const canSwitch = user.roles.includes("HOD") && user.roles.includes("FACULTY");
  const saved = (await cookies()).get(VIEW_COOKIE)?.value;
  const view: RoleView = canSwitch ? (saved === "department" ? "department" : "teaching") : user.roles.includes("HOD") ? "department" : "teaching";
  return { ...user, view, canSwitch, active_roles: activeRoles({ roles: user.roles, view }) };
});

export async function requireViewer(): Promise<Viewer> {
  return (await getViewer()) ?? redirect("/login");
}

/** Page and action guard: signed in, and allowed by the matrix. */
export async function requireAccess(module: Module, action: Action = "read", programme?: Programme): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!can(viewer, module, action, programme)) forbidden();
  return viewer;
}

export const hasRole = (v: Viewer, role: Role): boolean => v.active_roles.includes(role);
export const ROLE_LABEL: Record<Role, string> = { STUDENT: "Student", FACULTY: "Faculty", HOD: "HOD", DEAN: "Dean", SUPER_USER: "Super user", CR: "CR" };
export const roleLabel = (v: Viewer): string => (hasRole(v, "CR") ? "Student and CR" : v.active_roles.map((r) => ROLE_LABEL[r]).join(" and "));

/** The student's record, read once per request. */
export const getStudentRecord = cache((rollNo: string) => campus.getStudent(rollNo));

/** Whose timetable is "mine": the class for a student, the person for teaching staff. */
export async function myTimetable(v: Viewer): Promise<TimetableTarget | null> {
  if (hasRole(v, "STUDENT") && v.misId) {
    const s = await getStudentRecord(v.misId);
    return s?.classId ? { scope: "class", id: s.classId } : null;
  }
  return v.misId ? { scope: "faculty", id: v.misId } : null;
}

/** Courses inside the viewer's scope: own class, own teaching, or own department. */
export const myOfferings = cache(async (v: Viewer): Promise<Offering[]> => {
  if (hasRole(v, "STUDENT") && v.misId) return campus.listOfferings({ rollNo: v.misId });
  if (hasRole(v, "FACULTY") && v.misId) return campus.listOfferings({ facultyId: v.misId });
  if (hasRole(v, "HOD") && v.departmentId) return campus.listOfferings({ departmentId: v.departmentId });
  return [];
});
