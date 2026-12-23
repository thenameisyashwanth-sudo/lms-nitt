import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { signIn, switchUser } from "./helpers";

test("a person adds their photo, sees it on the dashboard, and nobody else gets it", async ({ page }) => {
  await signIn(page, "mtech");
  await page.getByRole("link", { name: "Add photo" }).click();
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await page.getByLabel("Your photo").setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(page.getByText("This file cannot be opened as a photo")).toBeVisible();
  await page.getByLabel("Your photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: readFileSync("public/brand/nitt-logo.png") });
  await expect(page.getByText("Photo saved")).toBeVisible();
  await page.goto("/");
  const photo = page.locator("main header img");
  await expect(photo).toHaveJSProperty("naturalWidth", 480);
  const url = (await photo.getAttribute("src"))!;

  await switchUser(page, "btech");
  expect((await page.request.get(url)).status()).toBe(404);
  await switchUser(page, "mtech");
  await page.goto("/profile");
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Photo removed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add photo" })).toBeVisible();
});
