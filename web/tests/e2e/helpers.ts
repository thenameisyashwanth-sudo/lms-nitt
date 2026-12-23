import { expect, type Page } from "@playwright/test";

export const USERS = {
  btech: "106124007", cr: "106124012", finalYear: "106123015", mtech: "206125004", phd: "406124002",
  faculty: "meena.raghavan", hod: "s.venkatesh", dean: "dean.academics", admin: "lms.admin",
} as const;
export type UserKey = keyof typeof USERS;

export async function signIn(page: Page, user: UserKey, view?: "department") {
  await page.goto("/login");
  await page.locator(`form:has(input[value="${USERS[user]}@nitt.edu"]) button`).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  if (view) {
    await page.locator("aside").getByRole("button", { name: "Department" }).click();
    await expect(page.locator("aside").getByRole("link", { name: "Department overview" })).toBeVisible();
  }
}
/** Sign in as someone else in the same browser. */
export async function switchUser(page: Page, user: UserKey, view?: "department") {
  await page.context().clearCookies();
  await signIn(page, user, view);
}
