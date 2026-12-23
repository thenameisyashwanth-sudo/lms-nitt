import { expect, test, type Page } from "@playwright/test";
import { signIn, type UserKey } from "./helpers";

const ADMIN = ["/admin/users", "/admin/integrations", "/admin/settings", "/admin/activity"];
const DEPARTMENT = ["/department", "/department/timetables", "/department/reschedule", "/department/activity"];
const DEAN_ONLY = ["/calendar/edit", "/calendar/upload", "/institute", "/institute/CSE"];
const TEACHING = ["/attendance-assistant", "/attendance-assistant/CSPC51-CSE-BTECH-2024-A_2026-10-15_2", "/pending-mis"];
const STUDENT_ONLY = ["/marks", "/attendance", "/projects", "/phd"];
const NOT_FOR_STUDENTS = [...ADMIN, ...DEPARTMENT, ...DEAN_ONLY, ...TEACHING, "/guide-allotment", "/faculty-attendance", "/class-changes"];

/** Written by hand from the spec, on purpose not derived from src/lib/permissions.ts. */
const CASES: { name: string; user: UserKey; view?: "department"; sidebar: string[]; denied: string[] }[] = [
  { name: "BTech student", user: "btech", denied: [...NOT_FOR_STUDENTS, "/cr", "/phd"], sidebar: ["Dashboard", "Timetable", "Academic calendar", "Courses", "Learning materials", "Marks and attendance in MIS", "Projects", "My profile", "Faculty advisor", "Reports", "My activity"] },
  { name: "Class Representative", user: "cr", denied: [...NOT_FOR_STUDENTS, "/phd"], sidebar: ["Dashboard", "Timetable", "Academic calendar", "Courses", "Learning materials", "Marks and attendance in MIS", "Projects", "My profile", "Faculty advisor", "Reports", "My activity", "Mark today’s classes"] },
  { name: "MTech student", user: "mtech", denied: [...NOT_FOR_STUDENTS, "/cr", "/phd"], sidebar: ["Dashboard", "Timetable", "Academic calendar", "Courses", "Learning materials", "Marks and attendance in MIS", "Projects", "My profile", "Faculty advisor", "Reports", "My activity"] },
  { name: "PhD scholar", user: "phd", denied: [...NOT_FOR_STUDENTS, "/cr", "/marks", "/attendance", "/projects"], sidebar: ["Dashboard", "PhD workspace", "Academic calendar", "Coursework", "Learning materials", "My profile", "Guide and committee", "My activity"] },
  { name: "Faculty", user: "faculty", denied: [...ADMIN, ...DEPARTMENT, ...DEAN_ONLY, ...STUDENT_ONLY, "/cr"], sidebar: ["Dashboard", "Timetable", "Academic calendar", "My courses", "Learning materials", "Class changes", "My project students", "Attendance assistant", "Pending MIS updates", "Update attendance in MIS", "Faculty attendance", "My profile", "Reports", "My activity"] },
  { name: "HOD, teaching view", user: "hod", denied: [...ADMIN, ...DEPARTMENT, ...DEAN_ONLY, ...STUDENT_ONLY, "/cr"], sidebar: ["Dashboard", "Timetable", "Academic calendar", "My courses", "Learning materials", "Class changes", "My project students", "Attendance assistant", "Pending MIS updates", "Update attendance in MIS", "Faculty attendance", "My profile", "Reports", "My activity"] },
  { name: "HOD, department view", user: "hod", view: "department", denied: [...ADMIN, ...DEAN_ONLY, ...STUDENT_ONLY, ...TEACHING, "/cr", "/materials"], sidebar: ["Dashboard", "Department overview", "Department courses", "Academic calendar", "Department timetables", "Class changes", "Reschedule a working day", "Guide and project allotment", "Faculty attendance", "Reports", "Department activity", "My activity"] },
  { name: "Dean", user: "dean", denied: [...ADMIN, ...DEPARTMENT, ...STUDENT_ONLY, ...TEACHING, "/cr", "/materials", "/courses", "/faculty-attendance", "/class-changes"], sidebar: ["Dashboard", "Institute overview", "Academic calendar", "PhD guide allotment", "Timetable", "Reports", "My activity"] },
  { name: "Super user", user: "admin", denied: [...DEPARTMENT, ...DEAN_ONLY, ...STUDENT_ONLY, ...TEACHING, "/cr", "/materials", "/courses", "/faculty-attendance", "/guide-allotment", "/class-changes"], sidebar: ["Dashboard", "Users and roles", "Integration status", "Settings", "Full activity log", "Academic calendar", "Timetable", "Reports", "My activity"] },
];

const refusal = (page: Page) => page.getByRole("heading", { name: "You do not have access to this page" });

test.describe.configure({ mode: "parallel" });
for (const c of CASES) {
  test(`${c.name}: sidebar shows only their own items, and each one opens`, async ({ page }) => {
    await signIn(page, c.user, c.view);
    const links = page.locator("aside nav a");
    await expect(links.first()).toBeVisible();
    const items = await links.evaluateAll((as) => as.map((a) => ({ label: (a.querySelector("[data-label]")?.textContent ?? a.textContent ?? "").replace(/\d+ pending$/, "").replace(/\(.*\)$/, "").trim(), href: a.getAttribute("href")! })));
    expect(items.map((i) => i.label).sort()).toEqual([...c.sidebar].sort());
    for (const { href } of items.filter((i) => i.href.startsWith("/"))) {
      await page.goto(href);
      await expect(page.locator("main h1").first(), href).toBeVisible();
      await expect(refusal(page), href).toHaveCount(0);
    }
  });
  test(`${c.name}: cannot open other roles’ pages by address`, async ({ page }) => {
    await signIn(page, c.user, c.view);
    for (const path of c.denied) {
      await page.goto(path);
      await expect(refusal(page), path).toBeVisible();
    }
  });
}

test("signed-out visitors reach nothing but the sign-in page", async ({ page, request }) => {
  for (const path of ["/", "/materials", "/admin/users", "/department", "/embed/phd-demo"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/login/);
  }
  for (const path of ["/api/export/audit-log?format=csv", "/api/materials/x", "/api/search?q=ananya"]) expect((await request.get(path)).status(), path).toBe(401);
});

test("exports refuse roles that may not read them", async ({ page }) => {
  await signIn(page, "btech");
  for (const path of ["audit-log", "department-activity", "faculty-attendance", "pending-mis"]) {
    const r = await page.request.get(`/api/export/${path}?format=csv`);
    expect(r.status(), path).toBe(403);
  }
  expect((await page.request.get("/api/export/attendance-draft?format=csv&id=CSPC51-CSE-BTECH-2024-A_2026-10-14_2")).status()).toBe(403);
});
