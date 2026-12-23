import "server-only";
import { nowIso } from "@/lib/clock";
import { IntegrationError } from "../shared";
import type { MisAdapter } from "./types";

const closed = async (): Promise<never> => { throw new IntegrationError("MIS", "MIS records open on the MIS website"); };

/** The LMS has no access to MIS data. Every screen that needs it shows a link to the MIS website. */
export const portalMis: MisAdapter = {
  health: async () => ({ ok: true, checkedAt: nowIso(), message: "Opens as a website. No data is read." }),
  getMarks: closed, getAttendance: closed, getClassAttendance: closed, getProject: closed,
};
