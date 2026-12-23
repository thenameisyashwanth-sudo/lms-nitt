import { expect, test } from "@playwright/test";
import { signIn, type UserKey } from "../e2e/helpers";

const SCREENS: [UserKey, "department" | undefined, string, Record<string, string>][] = [
  ["btech", undefined, "student", { dashboard: "/", timetable: "/timetable", calendar: "/calendar", courses: "/courses", course: "/courses/CSPC51-CSE-BTECH-2024-A", materials: "/materials", marks: "/marks", attendance: "/attendance", profile: "/profile", advisor: "/advisor", reports: "/reports", notifications: "/notifications", activity: "/activity" }],
  ["mtech", undefined, "mtech", { dashboard: "/", projects: "/projects" }],
  ["phd", undefined, "phd", { dashboard: "/", workspace: "/phd", committee: "/advisor" }],
  ["cr", undefined, "cr", { "mark-classes": "/cr" }],
  ["faculty", undefined, "faculty", { dashboard: "/", "attendance-assistant": "/attendance-assistant", "attendance-sheet": "/attendance-assistant/CSPC51-CSE-BTECH-2024-A_2026-10-15_2", "pending-mis": "/pending-mis", materials: "/materials", "class-changes": "/class-changes?date=2026-10-22", "project-students": "/guide-allotment", "faculty-attendance": "/faculty-attendance" }],
  ["hod", "department", "hod", { dashboard: "/", overview: "/department", timetables: "/department/timetables", "class-changes": "/class-changes?date=2026-10-22", reschedule: "/department/reschedule", "guide-allotment": "/guide-allotment", activity: "/department/activity" }],
  ["dean", undefined, "dean", { dashboard: "/", institute: "/institute", department: "/institute/CSE", "calendar-editor": "/calendar/edit", "calendar-upload": "/calendar/upload", "phd-guides": "/guide-allotment" }],
  ["admin", undefined, "admin", { dashboard: "/", users: "/admin/users", integrations: "/admin/integrations", settings: "/admin/settings", "activity-log": "/admin/activity" }],
];
test.describe.configure({ mode: "parallel" });

const SIZES = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };
test("sign-in", async ({ page }) => {
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    await page.goto("/login");
    await page.addStyleTag({ content: "nextjs-portal { display: none }" });
    await page.screenshot({ path: `docs/screenshots/sign-in-${size}.png`, fullPage: true });
  }
});
for (const [user, view, name, screens] of SCREENS) {
  test(name, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page, user, view);
    for (const [screen, path] of Object.entries(screens)) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.locator("[data-slot=skeleton]")).toHaveCount(0);
      for (const [size, viewport] of Object.entries(SIZES)) {
        await page.setViewportSize(viewport);
        await page.waitForTimeout(150); // let the layout settle after the resize
        await page.addStyleTag({ content: "nextjs-portal { display: none }" });
    await page.screenshot({ path: `docs/screenshots/${name}-${screen}-${size}.png`, fullPage: true });
      }
      await page.setViewportSize(SIZES.desktop);
    }
  });
}
