import { expect, test } from "@playwright/test";
import { calendarPdf } from "./calendar-pdf";
import { signIn, switchUser } from "./helpers";

test.describe.configure({ mode: "serial" });
const upload = (name: string, buffer: Buffer) => ({ name, mimeType: "application/pdf", buffer });

test("Dean uploads the calendar PDF, corrects a day and publishes; students see and download it", async ({ page }) => {
  await signIn(page, "dean");
  await page.goto("/calendar/upload", { waitUntil: "networkidle" });
  const input = page.getByLabel("Calendar PDF", { exact: true });
  await input.setInputFiles(upload("fake.pdf", Buffer.from("<script>alert(1)</script>")));
  await expect(page.getByRole("alert").filter({ hasText: "This is not a PDF" })).toBeVisible();

  const pdf = calendarPdf("july-2026");
  await input.setInputFiles(upload("July 2026.pdf", pdf));
  // Reads the whole PDF, and on a first run the server also compiles the page it opens
  await expect(page.getByRole("heading", { name: "Check the calendar" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByLabel("For", { exact: true })).toHaveValue("B.Tech. (I) and B.Arch. (I)");
  await expect(page.getByLabel("Session", { exact: true })).toHaveValue("July 2026");
  await expect(page.getByRole("button", { name: "Edit Thursday, 24 Dec 2026, working day 80, Final assessment (theory) ends" })).toBeVisible();
  const address = page.url();
  const id = address.split("/").pop()!;

  await page.getByRole("button", { name: /^Edit Thursday, 15 Oct 2026, working day 32/ }).click();
  await page.getByLabel(/What happens on this day/).fill("E2E library day");
  await page.getByRole("button", { name: "Save day" }).click();
  await expect(page.getByRole("button", { name: /15 Oct 2026, working day 32, E2E library day/ })).toBeVisible();

  // A draft is the Dean's alone, even for someone who has its address.
  await switchUser(page, "btech");
  expect((await page.request.get(`/api/calendar/${id}`)).status()).toBe(404);
  await page.goto("/calendar");
  await expect(page.getByLabel("Calendar", { exact: true })).toHaveCount(0);

  await switchUser(page, "dean");
  await page.goto(address);
  await page.getByRole("button", { name: "Publish calendar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publish calendar" }).click();
  await expect(page).toHaveURL(/\/calendar\?c=/);

  await switchUser(page, "btech");
  await page.goto("/notifications");
  await page.locator(`a[href="/calendar?c=${id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`c=${id}`));
  await expect(page.getByText("32 of 80")).toBeVisible();
  await page.getByRole("button", { name: "Full semester" }).click();
  await expect(page.getByRole("cell", { name: /Working Day 32 E2E library day/ })).toBeVisible();
  const got = await page.request.get(`/api/calendar/${id}`);
  expect(got.headers()["content-disposition"]).toContain("attachment");
  expect(Buffer.compare(await got.body(), pdf)).toBe(0);
  expect((await page.request.get(`/api/calendar/${id}?open=1`)).headers()["content-type"]).toBe("application/pdf");

  // This calendar is for the first semester, so a semester 5 dashboard does not follow it.
  await page.goto("/");
  await expect(page.getByText(/Working day \d+ of/)).toHaveCount(0);

  await switchUser(page, "dean");
  await page.goto(address);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Remove calendar" }).click();
  await expect(page).toHaveURL(/\/calendar\/upload$/);
  await page.goto(`/calendar?c=${id}`);
  await expect(page.getByText("was replaced or removed")).toBeVisible();
  await expect(page.getByLabel("Calendar", { exact: true })).toHaveCount(0);
});

test("dashboard rows open the item they describe", async ({ page }) => {
  await signIn(page, "hod", "department");
  await page.goto("/");
  await page.getByRole("link", { name: /M\.Tech CSE, Semester 1, Section A.*Awaiting approval/ }).click();
  await expect(page).toHaveURL(/\/department\/timetables\?class=/);
  const row = page.getByRole("listitem").filter({ hasText: "M.Tech CSE, Semester 1, Section A" });
  await expect(row).toBeInViewport();
  await expect(row.getByRole("button", { name: "Approve" })).toBeVisible();
  await page.goto("/");
  await page.getByRole("link", { name: /CSPE51, Dr\. Kavitha Subramanian/ }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
});
