import "server-only";
import { z } from "zod";
import { databaseHealth, readCampus } from "../database";
import type { PhdAdapter } from "./types";

const milestone = z.object({ name: z.string(), date: z.string().nullable(), status: z.string() });

/** Shows the scholar's stage and milestones from the PhD team's views. */
export function createDatabasePhd(): PhdAdapter {
  return {
    health: () => databaseHealth("PhD system", ["PhD team"]),
    getWorkspace: async (rollNo) => {
      const [[scholar], milestones] = await Promise.all([
        readCampus("PhD system", z.object({ stage: z.string() }), "select stage from campus.phd_scholars where roll_no = $1", [rollNo]),
        readCampus("PhD system", milestone, `select name, completed_on::text as date, status from campus.phd_milestones where roll_no = $1 order by position`, [rollNo]),
      ]);
      return { mode: "data", stage: scholar?.stage ?? "Not registered yet", milestones };
    },
    // Nothing to send: the PhD team reads guide allotments from lms.guide_allotments.
    notifyGuideChange: async () => {},
  };
}
