import "server-only";
import { z } from "zod";
import { cache } from "react";
import { store } from "@/lib/store";

export const settingsSchema = z.object({
  /** Extra days after the class during which a draft can change. 0 = the same day only. */
  attendanceEditDays: z.coerce.number().int().min(0).max(30).default(0),
  maxUploadMb: z.coerce.number().int().min(1).max(25).default(25),
  lowAttendance: z.coerce.number().int().min(50).max(100).default(75),
  notifyMaterials: z.boolean().default(true),
  notifyTimetable: z.boolean().default(true),
  notifyCalendar: z.boolean().default(true),
});
export type Settings = z.infer<typeof settingsSchema>;

export const getSettings = cache(async (): Promise<Settings> => settingsSchema.parse((await store.setting.get("global"))?.value ?? {}));
