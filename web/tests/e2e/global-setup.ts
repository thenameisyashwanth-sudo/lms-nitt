import { chromium, type FullConfig } from "@playwright/test";

/** Compiles the busiest routes once, so parallel tests do not all wait on the dev compiler. */
export default async function setup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL });
  await page.goto("/login");
  await page.locator('form:has(input[value="lms.admin@nitt.edu"]) button').click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  for (const path of ["/materials", "/calendar", "/admin/users"]) await page.goto(path);
  await browser.close();
}
