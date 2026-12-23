// Checks a running production build. Needs BASE_URL, DATABASE_URL and the server's AUTH_SECRET.
import { chromium } from "@playwright/test";
import { encode } from "next-auth/jwt";
import pg from "pg";
const base = process.env.BASE_URL ?? "http://localhost:3300";
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const name = "authjs.session-token";
const cookieFor = async (email) => {
  const { rows } = await db.query('select id from lms.users where email = $1', [email]);
  return { name, value: await encode({ token: { uid: rows[0].id, sub: rows[0].id }, secret: process.env.AUTH_SECRET, salt: name, maxAge: 3600 }), url: base };
};
let bad = 0;
const check = (ok, what) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", what); };
const login = await (await fetch(`${base}/login`)).text();
check(!/Demo users|meena\.raghavan/.test(login), "demo users are absent from the sign-in page");
const providers = await (await fetch(`${base}/api/auth/providers`)).json();
check(!providers?.demo, "demo sign-in provider does not exist");
const browser = await chromium.launch();
const visit = async (user) => {
  const context = await browser.newContext({ baseURL: base });
  await context.addCookies([await cookieFor(`${user}@nitt.edu`)]);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  const links = await page.locator('aside nav a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  for (const href of links) {
    const r = await page.goto(href);
    await page.locator("main h1").first().waitFor({ timeout: 15000 }).catch(() => errors.push(`${href} has no heading`));
    if (r.status() !== 200 || (await page.getByText(/Something went wrong|not available right now/).count())) errors.push(`${href} ${r.status()}`);
  }
  check(links.length > 5 && !errors.length, `${user}: ${links.length} pages ${errors.join("; ")}`);
  return page;
};
const [admin] = await Promise.all([visit("lms.admin"), visit("meena.raghavan"), visit("s.venkatesh")]);
await Promise.all([visit("106124007"), visit("dean.academics"), visit("406124002")]);
// A write goes to PostgreSQL and into the activity log.
await admin.goto("/admin/settings");
const field = admin.getByLabel("Low attendance warning");
const next = (await field.inputValue()) === "76" ? "75" : "76";
await field.fill(next);
await admin.getByRole("button", { name: "Save settings" }).click();
await admin.getByText("Settings saved").waitFor();
await admin.goto("/admin/activity");
check(await admin.getByText(`to ${next}`).first().isVisible(), "a saved setting is in the activity log");
await browser.close(); await db.end();
process.exit(bad ? 1 : 0);
