import { expect, test } from "@playwright/test";
import { signIn, switchUser } from "./helpers";

test.describe.configure({ mode: "serial" });
const DAY = "2026-10-21";

test("faculty ask for a substitute, the HOD approves, and the class sees it", async ({ page }) => {
  await signIn(page, "faculty");
  await page.goto(`/class-changes?date=${DAY}`, { waitUntil: "networkidle" });
  const change = page.getByRole("button", { name: /^Change CSPC51 at .*Semester 5, Section A/ }).first();
  await change.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Send request" })).toBeDisabled();
  await dialog.getByText("Someone else teaches", { exact: true }).click();
  await dialog.getByLabel(/^Who teaches/).selectOption({ index: 1 });
  await dialog.getByLabel("Reason").fill("E2E conference visit");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Request sent to your HOD")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "E2E conference visit" })).toBeVisible();

  await switchUser(page, "hod", "department");
  await expect(page.getByRole("heading", { name: "Class changes that need you" })).toBeVisible();
  await page.goto("/class-changes", { waitUntil: "networkidle" });
  const request = page.getByRole("listitem").filter({ hasText: "E2E conference visit" });
  await request.getByRole("button", { name: /^Approve/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Approve change" }).click();
  await expect(page.getByText(/^Change approved\. \d+ people notified\./)).toBeVisible();
  await expect(request.getByText("Approved", { exact: true })).toBeVisible();

  await switchUser(page, "btech");
  await page.goto("/timetable");
  await expect(page.getByRole("listitem").filter({ hasText: "E2E conference visit" })).toContainText("teaches instead of");
  await page.goto("/notifications");
  await expect(page.getByRole("link", { name: /^CSPC51 on Wednesday, 21 Oct 2026.*: substitute/ })).toBeVisible();
});

test("the HOD moves a class to a free hour, then undoes it", async ({ page }) => {
  await signIn(page, "hod", "department");
  await page.goto(`/class-changes?date=${DAY}&class=CSE-BTECH-2024-B`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Change / }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Move it", { exact: true }).click();
  await dialog.getByLabel(/^New day/).fill("2026-10-24");
  await dialog.getByLabel("New time").selectOption("1");
  await expect(dialog.getByLabel("Room, free at 09:20")).toBeVisible();
  await dialog.getByLabel("Reason").fill("E2E hall booking");
  await dialog.getByRole("button", { name: "Change class" }).click();
  await expect(page.getByText(/^Class changed\. \d+ people notified\./)).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "E2E hall booking" });
  await expect(row).toContainText("Moves to Saturday, 24 Oct 2026, 09:20");
  await row.getByRole("button", { name: /^Undo/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Undo change" }).click();
  await expect(row.getByText("Withdrawn", { exact: true })).toBeVisible();
});

test("the HOD declines a request with a reason, and the teacher reads it", async ({ page }) => {
  await signIn(page, "hod", "department");
  await page.goto("/class-changes", { waitUntil: "networkidle" });
  const request = page.getByRole("listitem").filter({ hasText: "Attending a conference in Chennai" });
  await request.getByRole("button", { name: /^Decline/ }).click();
  await page.getByLabel("Why?").fill("Please choose another week");
  await page.getByRole("button", { name: "Decline request" }).click();
  await expect(request.getByText("Declined", { exact: true })).toBeVisible();
  await switchUser(page, "faculty");
  await page.goto("/class-changes");
  await expect(page.getByText(/Please choose another week/)).toBeVisible();
});
