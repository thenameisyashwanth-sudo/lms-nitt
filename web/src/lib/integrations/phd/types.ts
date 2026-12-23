import { z } from "zod";
import type { HealthReport } from "../shared";

export const phdWorkspaceSchema = z.discriminatedUnion("mode", [
  /** Page mode: `url` is loaded in a frame inside our layout. It carries a one-time code, never personal data. */
  z.object({ mode: z.literal("page"), url: z.string() }),
  z.object({
    mode: z.literal("data"), stage: z.string(),
    milestones: z.array(z.object({ name: z.string(), date: z.string().nullable(), status: z.string() })),
  }),
]);
export type PhdWorkspace = z.infer<typeof phdWorkspaceSchema>;

export interface PhdAdapter {
  health(): Promise<HealthReport>;
  getWorkspace(rollNo: string): Promise<PhdWorkspace>;
  /** Tells the PhD system that a guide changed. MIS holds the record. */
  notifyGuideChange(input: { rollNo: string; guideId: string }): Promise<void>;
}
