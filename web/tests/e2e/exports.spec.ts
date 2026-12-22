import { expect, test } from "@playwright/test";
import { signIn, type UserKey } from "./helpers";

const MAGIC = { pdf: "%PDF", xlsx: "PK", png: "\x89PNG", csv: "" } as const;
const CASES: [UserKey, "department" | undefined, [string, (keyof typeof MAGIC)[]][]][] = [
  ["btech", undefined, [["calendar", ["pdf", "xlsx"]], ["timetable", ["pdf", "xlsx", "png"]], ["attendance", ["pdf", "xlsx"]], ["my-activity", ["pdf"]], ["syllabus?id=CSPC51-CSE-BTECH-2024-A", ["pdf"]], ["course-plan?id=CSPC51-CSE-BTECH-2024-A", ["pdf", "xlsx"]]]],
  ["faculty", undefined, [["timetable", ["pdf", "png"]], ["pending-mis", ["pdf", "xlsx"]], ["faculty-attendance", ["pdf", "xlsx"]], ["attendance", ["pdf"]]]],
  ["hod", "department", [["faculty-attendance", ["pdf", "xlsx"]], ["department-activity", ["pdf", "xlsx"]]]],
  ["admin", undefined, [["audit-log", ["pdf", "xlsx", "csv"]]]],
];
for (const [user, view, reports] of CASES) {
  test(`downloads work for ${user}`, async ({ page }) => {
    await signIn(page, user, view);
    for (const [path, formats] of reports) for (const format of formats) {
      const r = await page.request.get(`/api/export/${path}${path.includes("?") ? "&" : "?"}format=${format}`);
      expect(r.status(), `${path} ${format}`).toBe(200);
      const body = await r.body();
      expect(body.subarray(0, 4).toString("latin1").startsWith(MAGIC[format]), `${path} ${format} starts like a real file`).toBe(true);
      expect(body.length).toBeGreaterThan(50);
    }
  });
}

test("search finds only what the person may see", async ({ page }) => {
  await signIn(page, "btech");
  await expect(page.locator("main h1").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("subnetting");
  await expect(page.getByRole("option").first()).toContainText(/subnetting/i);
  const people = await (await page.request.get("/api/search?q=Aarav")).text();
  expect(people).not.toContain("106124020");
});
