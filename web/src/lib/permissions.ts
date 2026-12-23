/**
 * The access control matrix (spec section 4), kept as data in one place.
 * Sidebar items, page guards and server actions all go through can().
 */
export const ROLES = ["STUDENT", "FACULTY", "HOD", "DEAN", "SUPER_USER", "CR"] as const;
export type Role = (typeof ROLES)[number];

export const PROGRAMMES = ["BTECH", "MTECH", "PHD"] as const;
export type Programme = (typeof PROGRAMMES)[number];

export type Action = "read" | "write";
export type RoleView = "teaching" | "department";

type Cell = null | "read" | "write" | { write: Programme[] };
type Row = Record<Role, Cell>;

/** The mentor's matrix, row for row. `write` includes `read`. */
export const MATRIX = {
  calendar:          { STUDENT: "read", FACULTY: "read",  HOD: "read",  DEAN: "write", SUPER_USER: "read", CR: "read" },
  timetable:         { STUDENT: "read", FACULTY: "read",  HOD: "write", DEAN: "read",  SUPER_USER: "read", CR: "read" },
  studentAttendance: { STUDENT: "read", FACULTY: "write", HOD: "read",  DEAN: null,    SUPER_USER: null,   CR: null },
  facultyAttendance: { STUDENT: null,   FACULTY: "read",  HOD: "read",  DEAN: null,    SUPER_USER: null,   CR: "write" },
  // TODO(confirm): name of this row, "Course Material"
  courseMaterial:    { STUDENT: "read", FACULTY: "write", HOD: null,    DEAN: null,    SUPER_USER: null,   CR: null },
  // TODO(confirm): name of this row, "Guide / Project Allotment"
  guideAllotment:    { STUDENT: "read", FACULTY: "read",  HOD: { write: ["BTECH", "MTECH"] }, DEAN: { write: ["PHD"] }, SUPER_USER: null, CR: null },
} satisfies Record<string, Row>;

/** Screens the matrix does not list, taken from spec sections 5 to 9. */
export const SCREENS = {
  courses:            { STUDENT: "read", FACULTY: "read", HOD: "read", DEAN: null,   SUPER_USER: null,    CR: null },
  marks:              { STUDENT: "read", FACULTY: null,   HOD: null,   DEAN: null,   SUPER_USER: null,    CR: null },
  // Faculty ask for a change to one of their classes. The HOD decides, or makes it directly.
  classChanges:       { STUDENT: null,   FACULTY: "write", HOD: "write", DEAN: null, SUPER_USER: null,    CR: null },
  profile:            { STUDENT: "read", FACULTY: "read", HOD: "read", DEAN: "read", SUPER_USER: "read",  CR: "read" },
  departmentOverview: { STUDENT: null,   FACULTY: null,   HOD: "read", DEAN: null,   SUPER_USER: null,    CR: null },
  departmentActivity: { STUDENT: null,   FACULTY: null,   HOD: "read", DEAN: null,   SUPER_USER: null,    CR: null },
  instituteOverview:  { STUDENT: null,   FACULTY: null,   HOD: null,   DEAN: "read", SUPER_USER: null,    CR: null },
  users:              { STUDENT: null,   FACULTY: null,   HOD: null,   DEAN: null,   SUPER_USER: "write", CR: null },
  integrations:       { STUDENT: null,   FACULTY: null,   HOD: null,   DEAN: null,   SUPER_USER: "read",  CR: null },
  settings:           { STUDENT: null,   FACULTY: null,   HOD: null,   DEAN: null,   SUPER_USER: "write", CR: null },
  auditLog:           { STUDENT: null,   FACULTY: null,   HOD: null,   DEAN: null,   SUPER_USER: "read",  CR: null },
} satisfies Record<string, Row>;

export type Module = keyof typeof MATRIX | keyof typeof SCREENS;

const ALL: Record<Module, Row> = { ...MATRIX, ...SCREENS };

export interface PermissionSubject {
  /** Every role the person holds. */
  roles: readonly Role[];
  /** For HOD + Faculty: which hat they are wearing. Defaults to teaching. */
  view?: RoleView;
}

/**
 * The roles that count right now. A HOD who also teaches wears one hat at a
 * time; a Class Representative is always a student as well.
 */
export function activeRoles({ roles, view = "teaching" }: PermissionSubject): Role[] {
  if (roles.includes("HOD") && roles.includes("FACULTY")) {
    return roles.filter((r) => r !== (view === "department" ? "FACULTY" : "HOD"));
  }
  return [...roles];
}

/**
 * @param programme narrows cells that are limited to certain programmes, such
 * as guide allotment. Without it, `write` means "can write for some programme".
 */
export function can(user: PermissionSubject | null | undefined, module: Module, action: Action, programme?: Programme): boolean {
  if (!user) return false;
  return activeRoles(user).some((role) => {
    const cell = ALL[module][role];
    if (cell === null) return false;
    if (cell === "write" || action === "read") return true;
    if (cell === "read") return false;
    return programme ? cell.write.includes(programme) : true;
  });
}
