import "server-only";
import { createHttpMis } from "./mis/http";
import { mockMis } from "./mis/mock";
import { createHttpPhd } from "./phd/http";
import { mockPhd } from "./phd/mock";
import { createHttpTimetable } from "./timetable/http";
import { mockTimetable } from "./timetable/mock";

/** The only door to other teams' systems. Each one switches from mock to http on its own. */
const env = process.env;
export const integrationModes = { mis: env.MIS_MODE === "http" ? "http" : "mock", timetable: env.TIMETABLE_MODE === "http" ? "http" : "mock", phd: env.PHD_MODE === "http" ? "http" : "mock" } as const;

export const mis = integrationModes.mis === "http" ? createHttpMis(env.MIS_BASE_URL, env.MIS_API_KEY) : mockMis;
export const timetable = integrationModes.timetable === "http" ? createHttpTimetable(env.TIMETABLE_BASE_URL, env.TIMETABLE_API_KEY) : mockTimetable;
export const phd = integrationModes.phd === "http" ? createHttpPhd(env.PHD_BASE_URL, env.PHD_API_KEY) : mockPhd;
export { IntegrationError } from "./shared";
