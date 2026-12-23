import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const MIS = "https://misreg.nitt.edu/STUDENTREG";
const onDatabase = !!process.env.E2E_DATABASE_URL;

test("students are sent to the MIS website for marks, attendance and reviews", async ({ page }) => {
  await signIn(page, "mtech");
  const inSidebar = page.locator("aside nav").getByRole("link", { name: /Marks and attendance in MIS/ });
  await expect(inSidebar).toHaveAttribute("href", MIS);
  await expect(inSidebar).toHaveAttribute("target", "_blank");
  for (const path of ["/", "/marks", "/attendance", "/projects"]) {
    await page.goto(path);
    await expect(page.locator("main").getByRole("link", { name: /Open MIS/ }), path).toHaveAttribute("href", MIS);
    await expect(page.locator("main").getByText(/not responding/), path).toHaveCount(0);
  }
  // The guide is ours to show, so it is still here.
  await expect(page.locator("main").getByText("Your guide")).toBeVisible();
});

test("faculty enter attendance on the MIS website", async ({ page }) => {
  await signIn(page, "faculty");
  await expect(page.locator("aside nav").getByRole("link", { name: /Update attendance in MIS/ })).toHaveAttribute("href", MIS);
});

test("PhD scholars see their work from the PhD system", async ({ page }) => {
  await signIn(page, "phd");
  await page.goto("/phd");
  if (onDatabase) await expect(page.locator("main").getByText("Comprehensive exam", { exact: true })).toBeVisible();
  else await expect(page.locator("main iframe")).toBeVisible();
});

test("the super user sees where each system's data comes from", async ({ page }) => {
  await signIn(page, "admin");
  await page.goto("/admin/integrations");
  await expect(page.getByText("Website link only")).toBeVisible();
  await expect(page.locator("main").getByText("Responding", { exact: true })).toHaveCount(3);
});
