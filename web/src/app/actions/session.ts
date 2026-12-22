"use server";
import { AuthError } from "next-auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { demoLoginEnabled, signIn, signOut } from "@/auth";
import { VIEW_COOKIE, requireViewer } from "@/lib/session";
import { logActivity } from "@/lib/services/activity";

export async function setView(view: "teaching" | "department") {
  const viewer = await requireViewer();
  const next = z.enum(["teaching", "department"]).parse(view);
  if (viewer.canSwitch) (await cookies()).set(VIEW_COOKIE, next, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/");
}

export async function signOutAction() {
  const viewer = await requireViewer();
  await logActivity(viewer, "Account", "Sign out", "signed out");
  await signOut({ redirectTo: "/login" });
}

/** Only same-site paths, so a crafted link cannot send people elsewhere after sign-in. */
const safeNext = (v: FormDataEntryValue | null) => (typeof v === "string" && /^\/(?![/\\])/.test(v) ? v : "/");

export async function signInWithGoogle(form: FormData) {
  await signIn("google", { redirectTo: safeNext(form.get("next")) });
}

export async function signInAsDemo(form: FormData) {
  if (!demoLoginEnabled) throw new Error("Demo sign-in is off");
  try {
    await signIn("demo", { email: z.email().parse(form.get("email")), redirectTo: safeNext(form.get("next")) });
  } catch (e) {
    // A deactivated or unknown account. Anything else, including the redirect after success, passes through.
    if (e instanceof AuthError) redirect("/login?error=AccessDenied");
    throw e;
  }
}
