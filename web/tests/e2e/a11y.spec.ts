import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { signIn, type UserKey } from "./helpers";

const PAGES: [UserKey, "department" | undefined, string[]][] = [
  ["btech", undefined, ["/", "/calendar", "/timetable", "/courses", "/materials", "/marks", "/attendance", "/profile", "/reports"]],
  ["mtech", undefined, ["/projects", "/advisor", "/notifications", "/activity"]],
  ["faculty", undefined, ["/", "/attendance-assistant", "/attendance-assistant/CSPC51-CSE-BTECH-2024-A_2026-10-15_2", "/pending-mis", "/class-changes?date=2026-10-22", "/courses/CSPC51-CSE-BTECH-2024-A", "/guide-allotment"]],
  ["hod", "department", ["/", "/department", "/department/timetables", "/department/reschedule", "/class-changes?date=2026-10-22", "/guide-allotment", "/faculty-attendance"]],
  ["dean", undefined, ["/", "/institute", "/calendar/edit", "/calendar/upload"]],
  ["admin", undefined, ["/", "/admin/users", "/admin/integrations", "/admin/settings", "/admin/activity"]],
  ["cr", undefined, ["/cr"]],
  ["phd", undefined, ["/", "/phd"]],
];
test.describe.configure({ mode: "parallel" });
test("the front page meets WCAG 2.2 AA in light and dark, and fits a phone", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/login");
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
    await expect(page.getByRole("img", { name: /administrative building/ })).toHaveJSProperty("complete", true);
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
for (const [user, view, paths] of PAGES) {
  test(`${user} pages meet WCAG 2.2 AA in light and dark, and fit a phone`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await signIn(page, user, view);
    const problems: string[] = [];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.locator("main h1").first(), path).toBeVisible();
      await expect(page.locator("[data-slot=skeleton]"), path).toHaveCount(0);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        problems.push(...violations.map((v) => `${path} ${colorScheme} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`));
      }
      await page.setViewportSize({ width: 390, height: 844 });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) problems.push(`${path} is ${over}px too wide on a phone`);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.emulateMedia({ colorScheme: "light" });
    }
    expect(problems).toEqual([]);
  });
}

test("the campus photographs move on, stop when focused, and stay still when motion is reduced", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/login");
  const slider = page.getByRole("region", { name: "Campus photographs" });
  const front = slider.locator('[aria-hidden="false"] img');
  await page.mouse.move(0, 0);
  await expect(front).toHaveAttribute("alt", /main gate/);
  await page.getByRole("button", { name: /LMS Administrator/ }).focus();
  await page.keyboard.press("Tab");
  await expect(slider).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  const held = (await front.getAttribute("alt"))!;
  await page.waitForTimeout(6000);
  await expect(front).toHaveAttribute("alt", held);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(6000);
  await expect(front).toHaveAttribute("alt", /Central Library/);
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(front).toHaveAttribute("alt", /main gate/);
});
