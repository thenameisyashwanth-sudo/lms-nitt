import "server-only";
import { nowIso } from "@/lib/clock";
import type { PhdAdapter } from "./types";

/** Page mode, pointing at a stand-in page served by this app at /embed/phd-demo. */
export const mockPhd: PhdAdapter = {
  health: async () => ({ ok: true, checkedAt: nowIso(), message: "Mock page, always available" }),
  getWorkspace: async () => ({ mode: "page", url: "/embed/phd-demo" }),
  notifyGuideChange: async () => {},
};
