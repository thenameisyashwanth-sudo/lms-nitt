// Quick look at pages: node tests/shoot.mjs <outDir> <user> <d|m|dm> <path>...
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
const [out, user, widths, ...paths] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = process.env.BASE_URL ?? "http://localhost:3100";
const b = await chromium.launch();
const ctx = await b.newContext({ colorScheme: process.env.DARK ? "dark" : "light" });
const p = await ctx.newPage();
p.on("console", (m) => m.type() === "error" && console.log("console:", m.text().slice(0, 300)));
p.on("pageerror", (e) => console.log("pageerror:", e.message.slice(0, 300)));
await p.goto(`${base}/login`);
await p.locator(`form:has(input[value="${user}@nitt.edu"]) button`).click();
await p.waitForURL((u) => !u.pathname.startsWith("/login"));
if (process.env.VIEW) await ctx.addCookies([{ name: "nitt_view", value: process.env.VIEW, url: base }]);
for (const path of paths) for (const w of widths) {
  await p.setViewportSize(w === "d" ? { width: 1440, height: 900 } : { width: 390, height: 844 });
  const r = await p.goto(base + path, { waitUntil: "networkidle" });
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const f = `${out}/${user.split(".")[0]}${path.split("?")[0].replace(/\W+/g, "-")}-${w}.png`;
  await p.screenshot({ path: f, fullPage: true });
  console.log(r?.status(), path, w, over > 0 ? `OVERFLOW ${over}` : "", f);
}
await b.close();
