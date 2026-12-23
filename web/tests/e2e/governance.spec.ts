import { expect, test } from "@playwright/test";
import { signIn, switchUser } from "./helpers";

test.describe.configure({ mode: "serial" });

test("Class Representative marks classes that have started, and the HOD reads them", async ({ page }) => {
  await signIn(page, "cr");
  await page.goto("/cr");
  const first = page.getByRole("listitem").filter({ hasText: "CSPC52" }).first();
  await first.getByText("Substitute", { exact: true }).click();
  await first.getByLabel("Who took the class?").fill("Dr. Leela Thomas");
  await first.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("CSPC52 marked as substitute")).toBeVisible();
  await expect(page.getByText("Starts at 14:20")).toBeVisible();
  await switchUser(page, "hod", "department");
  await page.goto("/faculty-attendance?status=Substitute&from=2026-10-15");
  await expect(page.getByRole("row").filter({ hasText: "Taken by Dr. Leela Thomas" })).toBeVisible();
});

test("HOD approves and publishes a timetable", async ({ page }) => {
  await signIn(page, "hod", "department");
  await page.goto("/department/timetables");
  const row = page.getByRole("listitem").filter({ hasText: "B.Tech CSE, Semester 5, Section A" });
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(row.getByText("Approved", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Publish" }).click();
  await page.getByRole("button", { name: "Publish timetable" }).click();
  await expect(row.getByText("Published", { exact: true })).toBeVisible();
  await switchUser(page, "btech");
  await page.goto("/notifications");
  await expect(page.getByText("New timetable published")).toBeVisible();
});

test("HOD moves a working day after seeing a preview, and the class is told", async ({ page }) => {
  await signIn(page, "hod", "department");
  await page.goto("/department/reschedule", { waitUntil: "networkidle" });
  await page.getByLabel("Move classes of").fill("2026-10-23");
  await page.getByLabel("To", { exact: true }).fill("2026-10-25");
  await page.getByLabel("Reason").fill("Sudden holiday");
  await expect(page.getByRole("button", { name: "Move classes" })).toHaveCount(0);
  await page.getByRole("button", { name: "Preview classes" }).click();
  await expect(page.getByText(/classes move from Friday, 23 Oct 2026 to Sunday, 25 Oct 2026/)).toBeVisible();
  await page.getByRole("button", { name: "Move classes" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Move classes" }).click();
  await expect(page.getByText("Friday, 23 Oct 2026 moved to Sunday, 25 Oct 2026")).toBeVisible();
  await switchUser(page, "btech");
  await page.goto("/notifications");
  await expect(page.getByText("Classes of 23 Oct 2026 move to 25 Oct 2026")).toBeVisible();
});

test("guide allotment: HOD sees no PhD scholars, the Dean sees only them", async ({ page }) => {
  await signIn(page, "hod", "department");
  await page.goto("/guide-allotment?status=waiting");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await expect(page.locator("tbody").getByText("PhD", { exact: true })).toHaveCount(0);
  const button = page.getByRole("button", { name: /^Allot guide for/ }).first();
  const student = (await button.getAttribute("aria-label"))!.replace("Allot guide for ", "");
  await button.click();
  await page.getByLabel("Guide", { exact: true }).last().selectOption({ index: 1 });
  await page.getByRole("button", { name: "Allot guide", exact: true }).click();
  await expect(page.getByText(`is now the guide of ${student}`)).toBeVisible();
  await switchUser(page, "dean");
  await page.goto("/guide-allotment");
  await expect(page.locator("tbody").getByText("PhD", { exact: true }).first()).toBeVisible();
  await expect(page.locator("tbody").getByText(/^(BTech|MTech)$/)).toHaveCount(0);
});

test("Dean publishes a calendar event, and students see it only then", async ({ page }) => {
  await signIn(page, "dean");
  await page.goto("/calendar/edit");
  await page.getByRole("button", { name: "Add event" }).click();
  await page.getByLabel("Title").fill("E2E convocation rehearsal");
  await page.getByLabel("Starts").fill("2026-10-29");
  await page.getByRole("button", { name: "Add to draft" }).click();
  await expect(page.getByText("1 unpublished change.")).toBeVisible();
  await switchUser(page, "btech");
  await page.goto("/reports?report=calendar");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await expect(page.getByText("E2E convocation rehearsal")).toHaveCount(0);
  await switchUser(page, "dean");
  await page.goto("/calendar/edit");
  await page.getByRole("button", { name: "Publish calendar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publish calendar" }).click();
  await expect(page.getByText("The live calendar matches this draft.")).toBeVisible();
  await switchUser(page, "btech");
  await page.goto("/reports?report=calendar&from=2026-10-29&to=2026-10-29");
  await expect(page.getByText("E2E convocation rehearsal")).toBeVisible();
});

test("super user adds a person, deactivation blocks sign-in, and both are in the log", async ({ page, browser, baseURL }) => {
  await signIn(page, "admin");
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("E2E Person");
  await dialog.getByLabel("Institute email").fill("e2e.person@gmail.com");
  await dialog.getByLabel("Dean").check();
  await dialog.getByRole("button", { name: "Add user" }).click();
  await expect(dialog.getByRole("alert")).toContainText("ends in @nitt.edu");
  await dialog.getByLabel("Institute email").fill("e2e.person@nitt.edu");
  await dialog.getByRole("button", { name: "Add user" }).click();
  await expect(page.getByText("E2E Person can now sign in")).toBeVisible();

  // An open session ends as soon as the account is deactivated.
  const other = await browser.newContext({ baseURL });
  const victim = await other.newPage();
  await signIn(victim, "finalYear");
  await page.getByRole("searchbox", { name: /Search by name/ }).fill("106123015");
  await page.getByRole("button", { name: /^Deactivate/ }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByRole("button", { name: /^Activate/ })).toBeVisible();
  await victim.goto("/courses");
  await expect(victim).toHaveURL(/\/login/);
  await victim.locator('form:has(input[value="106123015@nitt.edu"]) button').click();
  await expect(victim.getByRole("alert").filter({ hasText: "cannot sign in here" })).toBeVisible();
  await other.close();
  await page.getByRole("button", { name: /^Activate/ }).click();
  await expect(page.getByRole("button", { name: /^Deactivate/ })).toBeVisible();

  await page.goto("/admin/activity?module=Users+and+roles");
  await expect(page.getByText("added E2E Person as Dean")).toBeVisible();
  await expect(page.getByText(/^deactivated /)).toBeVisible();
});
