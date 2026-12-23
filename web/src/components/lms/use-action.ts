"use client";
import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/result";

/** Runs a server action, shows its outcome, and reports whether it worked. */
export function useAction() {
  const [pending, start] = useTransition();
  const run = (action: () => Promise<ActionResult>, onDone?: (r: ActionResult) => void) => start(async () => {
    let r: ActionResult;
    try { r = await action(); } catch { r = { ok: false, error: "That did not reach the server. Check your connection and try again." }; }
    if (r.ok) toast.success(r.message); else toast.error(r.error);
    onDone?.(r);
  });
  return [pending, run] as const;
}
