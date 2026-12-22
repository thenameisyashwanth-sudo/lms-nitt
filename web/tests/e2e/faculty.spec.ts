import { expect, test } from "@playwright/test";
import { signIn, switchUser } from "./helpers";

const SHEET = "/attendance-assistant/CSPC51-CSE-BTECH-2024-A_2026-10-15_2";
test.describe.configure({ mode: "serial" });

test("attendance: quick entry, checks, autosave, draft, MIS list", async ({ page }) => {
  await signIn(page, "faculty");
  await page.getByRole("link", { name: "Take attendance" }).first().click();
  await expect(page.getByText("Draft — official attendance is recorded in MIS")).toBeVisible();
  await page.goto(SHEET);
  const box = page.getByLabel("Quick entry: who is absent?");
  const absent = page.getByText(/^\d+ absent$/);

  await page.locator("main h1").click();
  await page.keyboard.press("/");
  await expect(box).toBeFocused();

  // 01 fits both 001 and 301, 99 fits nobody, 007 is exact.
  await box.fill("007, 01, 99");
  await expect(page.getByText(/fits 2 students/)).toBeVisible();
  await expect(page.getByText(/matches no student in this class/)).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText(/not applied yet/)).toBeVisible();
  await box.press("Enter");
  await expect(absent).toHaveText("1 absent");
  await expect(page.getByRole("checkbox", { name: /106124007, absent/ })).toBeChecked();
  await box.fill("015");
  await box.press("Enter");
  await expect(absent).toHaveText("2 absent");

  // Unsaved marks survive a reload on this device.
  await page.reload();
  await expect(page.getByText("We restored changes from this device")).toBeVisible();
  await expect(absent).toHaveText("2 absent");

  // Arrow keys move, Space toggles.
  await page.getByRole("checkbox", { name: /106124001,/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("checkbox", { name: /106124002,/ })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(absent).toHaveText("3 absent");

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved. 39 present, 3 absent.")).toBeVisible();
  await page.reload();
  await expect(absent).toHaveText("3 absent");
  await expect(page.getByText("We restored changes")).toHaveCount(0);

  await page.goto("/pending-mis");
  const row = page.getByRole("listitem").filter({ hasText: "15 Oct 2026, 10:30" });
  await expect(row).toContainText("3 absent of 42: 002, 007, 015");
  await row.getByRole("button", { name: "Entered in MIS" }).click();
  await expect(page.getByText("Session marked as entered in MIS")).toBeVisible();
  await page.goto(SHEET);
  await expect(page.getByText(/locked here/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
});

test("attendance: switching mode can be undone, and CSV shows matches before applying", async ({ page }) => {
  await signIn(page, "faculty");
  await page.goto("/attendance-assistant/CSPC51-CSE-BTECH-2024-B_2026-10-15_0");
  const absent = page.getByText(/^\d+ absent$/);
  await page.getByRole("checkbox").first().click();
  await expect(absent).toHaveText("1 absent");
  await page.getByRole("button", { name: /Mark presentees/ }).click();
  await expect(absent).toHaveText("40 absent");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(absent).toHaveText("1 absent");

  const rolls = await page.getByRole("checkbox").evaluateAll((xs) => xs.slice(3, 6).map((x) => /\d{9}/.exec(x.getAttribute("aria-label")!)![0]));
  await page.getByRole("button", { name: "Upload CSV" }).click();
  await page.getByLabel("File", { exact: true }).setInputFiles({ name: "absent.csv", mimeType: "text/csv", buffer: Buffer.from(`Roll No,Name\n${rolls.join(",x\n")},x\n999999999,Nobody\n`) });
  await expect(page.getByText("3 matched, 1 not matched")).toBeVisible();
  await expect(absent).toHaveText("1 absent");
  await page.getByRole("button", { name: "Mark 3 absent" }).click();
  await expect(absent).toHaveText("3 absent");
});

test("server refuses a student who replays a faculty member’s save", async ({ page }) => {
  await signIn(page, "faculty");
  await page.goto("/attendance-assistant/CSPC51-CSE-BTECH-2024-B_2026-10-15_0");
  await page.getByRole("button", { name: "Deselect all" }).click();
  const sent = page.waitForRequest((r) => r.method() === "POST" && !!r.headers()["next-action"]);
  await page.getByRole("button", { name: "Save draft" }).click();
  const original = await sent;
  await expect(page.getByText("Draft saved. 40 present, 0 absent.")).toBeVisible();
  const headers = { "next-action": original.headers()["next-action"], "content-type": original.headers()["content-type"], accept: "text/x-component" };
  const forged = original.postData()!.replace('"absentees":[]', '"absentees":["106124041"]');
  expect(forged).not.toBe(original.postData());
  await switchUser(page, "btech");
  const reply = await page.request.post(original.url(), { headers, data: forged });
  expect(await reply.text()).not.toContain("Draft saved");
  await switchUser(page, "faculty");
  await page.goto("/pending-mis");
  await expect(page.getByRole("listitem").filter({ hasText: "15 Oct 2026, 08:30" })).toContainText("0 absent of 40");
});

test("materials: draft is hidden, publish reaches the class, archive takes it away", async ({ page }) => {
  const title = "E2E handout on subnetting";
  await signIn(page, "faculty");
  await page.goto("/materials");
  await page.getByRole("button", { name: "Upload material" }).click();
  await page.getByLabel("Course and class").selectOption("CSPC51-CSE-BTECH-2024-A");
  await page.getByLabel("File", { exact: true }).setInputFiles({ name: "handout.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 e2e handout") });
  await page.getByLabel("Title").fill(title);
  await page.getByLabel(/Publish now/).uncheck();
  await page.getByRole("dialog").getByRole("button", { name: "Upload material" }).click();
  await expect(page.getByText("Saved as a draft. Only you can see it.")).toBeVisible();
  const item = page.getByRole("listitem").filter({ hasText: title });
  const href = (await item.getByRole("link", { name: /Download/ }).getAttribute("href"))!;

  await switchUser(page, "btech");
  await page.goto("/materials");
  await expect(page.locator("main h1")).toBeVisible();
  await expect(page.getByText(title)).toHaveCount(0);
  expect((await page.request.get(href)).status()).toBe(404);

  await switchUser(page, "faculty");
  await page.goto("/materials");
  await page.getByRole("button", { name: `More actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Publish" }).click();
  await expect(page.getByText("Published. Students have been notified.")).toBeVisible();
  await page.getByRole("button", { name: `More actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Edit or replace file" }).click();
  await page.getByLabel("Replace the file (optional)").setInputFiles({ name: "handout-v2.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 second version") });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/New version saved/)).toBeVisible();

  await switchUser(page, "btech");
  await page.goto("/notifications");
  await expect(page.getByText(title).first()).toBeVisible();
  const file = await page.request.get(href);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-disposition"]).toContain("attachment");
  expect(await file.text()).toContain("second version");
  expect(await (await page.request.get(`${href}?v=1`)).text()).toContain("e2e handout");
  // Another class never sees it.
  await switchUser(page, "mtech");
  expect((await page.request.get(href)).status()).toBe(404);

  await switchUser(page, "faculty");
  await page.goto("/materials");
  await page.getByRole("button", { name: `More actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(page.getByText("Archived. Students can no longer see it.")).toBeVisible();
  await switchUser(page, "btech");
  expect((await page.request.get(href)).status()).toBe(404);
});

test("materials: a file type that is not allowed is refused by the server", async ({ page }) => {
  await signIn(page, "faculty");
  await page.goto("/materials");
  await page.getByRole("button", { name: "Upload material" }).click();
  await page.getByLabel("Course and class").selectOption({ index: 1 });
  await page.getByLabel("File", { exact: true }).setInputFiles({ name: "page.html", mimeType: "text/html", buffer: Buffer.from("<script>1</script>") });
  await page.getByRole("dialog").getByRole("button", { name: "Upload material" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("This file type is not allowed");
});
