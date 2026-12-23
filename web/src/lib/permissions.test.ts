import { describe, expect, it } from "vitest";
import { activeRoles, can, MATRIX, type Module, type Role } from "./permissions";

// Written out by hand from the spec table, so a slip in permissions.ts fails here.
const order: Role[] = ["STUDENT", "FACULTY", "HOD", "DEAN", "SUPER_USER", "CR"];
const spec: Record<keyof typeof MATRIX, string> = {
  calendar:          "R R R W R R",
  timetable:         "R R W R R R",
  studentAttendance: "R W R - - -",
  facultyAttendance: "- R R - - W",
  courseMaterial:    "R W - - - -",
  guideAllotment:    "R R W W - -",
};

const cells = Object.entries(spec).flatMap(([module, row]) =>
  row.split(" ").map((cell, i) => ({ module: module as Module, role: order[i], cell })),
);

describe("access control matrix", () => {
  it("covers every module and role", () => {
    expect(Object.keys(spec).sort()).toEqual(Object.keys(MATRIX).sort());
    expect(cells).toHaveLength(36);
  });

  it.each(cells)("$role on $module is $cell", ({ module, role, cell }) => {
    const user = { roles: [role] };
    expect(can(user, module, "read")).toBe(cell !== "-");
    expect(can(user, module, "write")).toBe(cell === "W");
  });

  it("limits guide allotment by programme", () => {
    const hod = { roles: ["HOD"] as Role[] };
    const dean = { roles: ["DEAN"] as Role[] };
    expect(["BTECH", "MTECH", "PHD"].map((p) => can(hod, "guideAllotment", "write", p as never))).toEqual([true, true, false]);
    expect(["BTECH", "MTECH", "PHD"].map((p) => can(dean, "guideAllotment", "write", p as never))).toEqual([false, false, true]);
  });
});

describe("dual roles", () => {
  const roles: Role[] = ["FACULTY", "HOD"];

  it("defaults a teaching HOD to My Teaching", () => {
    expect(activeRoles({ roles })).toEqual(["FACULTY"]);
    expect(can({ roles }, "courseMaterial", "write")).toBe(true);
    expect(can({ roles }, "timetable", "write")).toBe(false);
  });

  it("drops faculty rights in the Department view", () => {
    const user = { roles, view: "department" as const };
    expect(can(user, "timetable", "write")).toBe(true);
    expect(can(user, "courseMaterial", "read")).toBe(false);
    expect(can(user, "studentAttendance", "write")).toBe(false);
  });

  it("gives a CR both student and CR rights", () => {
    const user = { roles: ["STUDENT", "CR"] as Role[] };
    expect(can(user, "courseMaterial", "read")).toBe(true);
    expect(can(user, "facultyAttendance", "write")).toBe(true);
  });

  it("ignores a forged view for people without the role", () => {
    expect(can({ roles: ["FACULTY"], view: "department" }, "timetable", "write")).toBe(false);
  });

  it("denies signed-out visitors", () => {
    expect(can(null, "calendar", "read")).toBe(false);
  });
});
