import "server-only";
import type { DayLineItem } from "@/components/lms/day-line";
import { addDays, fmtLongDate } from "@/lib/dates";
import { timetable } from "@/lib/integrations";
import type { ClassSession, TimetableTarget } from "@/lib/integrations/timetable/types";

export const sessionKey = (s: Pick<ClassSession, "offeringId" | "date" | "slot">) => `${s.offeringId}_${s.date}_${s.slot}`;

export const toDayItem = (s: ClassSession, detail: string, extra: Partial<DayLineItem> = {}): DayLineItem => ({ key: `${s.slot}-${s.offeringId}`, start: s.start, end: s.end, code: s.code, title: s.name, detail, ...extra });

/** Today's classes, or the next day that has any within two weeks. */
export async function nextTeachingDay(target: TimetableTarget, from: string): Promise<{ date: string; sessions: ClassSession[] } | null> {
  for (let i = 0; i < 14; i++) {
    const date = addDays(from, i);
    const sessions = await timetable.getSessions(target, date);
    if (sessions.length) return { date, sessions };
  }
  return null;
}
export const dayTitle = (date: string, today: string) => (date === today ? "Today" : date === addDays(today, 1) ? "Tomorrow" : `Next classes: ${fmtLongDate(date)}`);
