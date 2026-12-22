"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { mis } from "@/lib/integrations";
import { PROGRAMMES, ROLES } from "@/lib/permissions";
import { fail, firstIssue, ok, type ActionResult } from "@/lib/result";
import { logActivity } from "@/lib/services/activity";
import { settingsSchema } from "@/lib/services/settings";
import { ROLE_LABEL, requireAccess } from "@/lib/session";
import { store, type User } from "@/lib/store";

const text = z.string().trim().max(120).nullish().transform((x) => x || null);
const userSchema = z.object({
  id: z.string().max(100).optional(), name: z.string().trim().min(2, "Enter the person’s name").max(120), email: z.email("Enter a valid email").toLowerCase(),
  roles: z.array(z.enum(ROLES)).min(1, "Choose at least one role"), departmentId: text, misId: text, crClassId: text, programme: z.enum(PROGRAMMES).nullish().transform((x) => x ?? null),
}).superRefine((u, ctx) => {
  const has = (r: (typeof ROLES)[number]) => u.roles.includes(r);
  const issue = (message: string) => ctx.addIssue({ code: "custom", message });
  const domain = process.env.AUTH_ALLOWED_DOMAIN || "nitt.edu";
  if (!u.email.endsWith(`@${domain}`)) issue(`Use an institute email that ends in @${domain}`);
  if (has("CR") && !has("STUDENT")) issue("A Class Representative must also be a student");
  if (has("CR") && !u.crClassId) issue("Choose the class this CR represents");
  if (has("STUDENT") && u.roles.some((r) => r !== "STUDENT" && r !== "CR")) issue("A student account cannot hold a staff role");
  if (has("STUDENT") && !u.misId) issue("Enter the student’s roll number");
  if (has("FACULTY") && !u.misId) issue("Enter the faculty id from MIS");
  if ((has("HOD") || has("FACULTY") || has("STUDENT")) && !u.departmentId) issue("Choose a department");
});
export type UserInput = z.input<typeof userSchema>;

export async function saveUser(raw: UserInput): Promise<ActionResult> {
  const v = await requireAccess("users", "write");
  const p = userSchema.safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  const { id, ...data } = p.data;
  const existing = id ? await store.user.get(id) : null;
  if (id && !existing) return fail("This user no longer exists");
  if (id === v.id && !data.roles.includes("SUPER_USER")) return fail("You cannot remove your own super user role");
  const others = await store.user.find();
  if (others.some((u) => u.id !== id && u.email === data.email)) return fail("Another user already has this email");
  if (data.misId && others.some((u) => u.id !== id && u.misId === data.misId)) return fail("Another user already has this MIS id");
  if (data.crClassId && !(await mis.listClasses()).some((c) => c.id === data.crClassId)) return fail("That class does not exist in MIS");
  const user: User = { ...data, crClassId: data.roles.includes("CR") ? data.crClassId : null, id: id ?? randomUUID(), active: existing?.active ?? true, createdAt: existing?.createdAt ?? nowIso() };
  await store.user.put(user);
  const roles = user.roles.map((r) => ROLE_LABEL[r]).join(", ");
  await logActivity(v, "Users and roles", existing ? "Update" : "Add", existing ? `updated ${user.name} (roles from ${existing.roles.map((r) => ROLE_LABEL[r]).join(", ")} to ${roles})` : `added ${user.name} as ${roles}`, user.departmentId);
  revalidatePath("/admin/users");
  return ok(existing ? `${user.name} updated` : `${user.name} can now sign in`);
}

export async function setUserActive(id: string, active: boolean): Promise<ActionResult> {
  const v = await requireAccess("users", "write");
  const user = await store.user.get(z.string().parse(id));
  if (!user) return fail("This user no longer exists");
  if (user.id === v.id) return fail("You cannot deactivate your own account");
  await store.user.update(user.id, { active: z.boolean().parse(active) });
  await logActivity(v, "Users and roles", active ? "Activate" : "Deactivate", `${active ? "activated" : "deactivated"} ${user.name}`, user.departmentId);
  revalidatePath("/admin/users");
  return ok(active ? `${user.name} can sign in again` : `${user.name} is signed out and cannot sign in`);
}

export async function saveSettings(raw: z.input<typeof settingsSchema>): Promise<ActionResult> {
  const v = await requireAccess("settings", "write");
  const p = settingsSchema.safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  const before = settingsSchema.parse((await store.setting.get("global"))?.value ?? {});
  const changed = (Object.keys(p.data) as (keyof typeof p.data)[]).filter((k) => before[k] !== p.data[k]);
  if (!changed.length) return ok("Nothing to change");
  await store.setting.put({ id: "global", value: p.data });
  await logActivity(v, "Settings", "Update", `changed settings: ${changed.map((k) => `${k} from ${before[k]} to ${p.data[k]}`).join(", ")}`);
  revalidatePath("/", "layout");
  return ok("Settings saved");
}
