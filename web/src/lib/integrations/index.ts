import "server-only";
import { createDatabaseCampus } from "./campus/database";
import { createHttpCampus } from "./campus/http";
import { mockCampus } from "./campus/mock";
import { createHttpMis } from "./mis/http";
import { mockMis } from "./mis/mock";
import { portalMis } from "./mis/portal";
import { createDatabasePhd } from "./phd/database";
import { createHttpPhd } from "./phd/http";
import { mockPhd } from "./phd/mock";
import { withClassChanges } from "./timetable/changes";
import { createDatabaseTimetable } from "./timetable/database";
import { createHttpTimetable } from "./timetable/http";
import { mockTimetable } from "./timetable/mock";

/**
 * The only door to other teams' systems. Each one switches on its own:
 * mock (invented data), database (the common database) or http (that team's API).
 * MIS is different: `portal` means we only link to its website.
 */
const env = process.env;
type Mode = "mock" | "database" | "http";
const mode = (value?: string): Mode => (value === "database" || value === "http" ? value : "mock");
export const integrationModes = {
  campus: mode(env.CAMPUS_MODE), timetable: mode(env.TIMETABLE_MODE), phd: mode(env.PHD_MODE),
  mis: env.MIS_MODE === "mock" || env.MIS_MODE === "http" ? env.MIS_MODE : ("portal" as const),
};
/** False when marks and attendance can only be seen on the MIS website. */
export const misInLms = integrationModes.mis !== "portal";

/** Addresses people open in their browser. Blank hides the link, except for MIS. */
export const portals = { mis: env.MIS_PORTAL_URL || "https://misreg.nitt.edu/STUDENTREG", timetable: env.TIMETABLE_PORTAL_URL || null, phd: env.PHD_PORTAL_URL || null };

const pick = <A,>(m: Mode, database: () => A, http: () => A, mock: A): A => (m === "database" ? database() : m === "http" ? http() : mock);
export const campus = pick(integrationModes.campus, createDatabaseCampus, () => createHttpCampus(env.CAMPUS_BASE_URL, env.CAMPUS_API_KEY), mockCampus);
export const timetable = withClassChanges(pick(integrationModes.timetable, createDatabaseTimetable, () => createHttpTimetable(env.TIMETABLE_BASE_URL, env.TIMETABLE_API_KEY), mockTimetable));
export const phd = pick(integrationModes.phd, createDatabasePhd, () => createHttpPhd(env.PHD_BASE_URL, env.PHD_API_KEY), mockPhd);
export const mis = integrationModes.mis === "http" ? createHttpMis(env.MIS_BASE_URL, env.MIS_API_KEY) : integrationModes.mis === "mock" ? mockMis : portalMis;
export { IntegrationError } from "./shared";
