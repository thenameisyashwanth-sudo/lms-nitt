import "server-only";
import { cache } from "react";
import { appliesTo, toEvents } from "@/lib/calendar-pdf";
import { today } from "@/lib/clock";
import { getStudentRecord, hasRole, type Viewer } from "@/lib/session";
import { getCalendar } from "@/lib/services/calendar";
import { store, type CalendarSheet, type EventSnapshot } from "@/lib/store";

export interface ShownEvent extends EventSnapshot { /** Opens the calendar this came from */ calendarId?: string; /** Set when the reader follows several calendars */ audience?: string }

export const getSheets = cache(async () => (await store.calendarSheet.find({ status: "Published" })).sort((a, b) => (b.days[0]?.date ?? b.publishedAt ?? "").localeCompare(a.days[0]?.date ?? a.publishedAt ?? "")));
export const sheetName = (s: Pick<CalendarSheet, "programmes" | "session">) => `${s.programmes}, ${s.session}`;
const covers = (s: CalendarSheet, date: string) => !!s.days.length && s.days[0].date <= date && date <= s.days.at(-1)!.date;

/** Students follow the calendars that name their programme and semester. Everyone else follows all of them. */
export const mySheets = cache(async (v: Viewer) => {
  const sheets = await getSheets();
  if (!sheets.length || !hasRole(v, "STUDENT")) return sheets;
  const me = v.misId ? await getStudentRecord(v.misId).catch(() => null) : null;
  return me ? sheets.filter((s) => appliesTo(s.programmes, me.programme, me.semester)) : [];
});
/** The calendar to open first: yours, and running today if there is one. */
export async function currentSheet(v: Viewer): Promise<CalendarSheet | undefined> {
  const mine = await mySheets(v);
  // Two sessions overlap for a few weeks. The one with a numbered day today is the one in use.
  return mine.find((s) => s.days.some((d) => d.date === today() && d.workingDay)) ?? mine.find((s) => covers(s, today())) ?? mine[0];
}

/** The institute's own events together with the calendars this person follows. A holiday on both appears once. */
export async function upcomingEvents(v: Viewer): Promise<ShownEvent[]> {
  const [{ events }, sheets] = await Promise.all([getCalendar(), mySheets(v)]);
  const list: ShownEvent[] = events.map((e) => ({ ...e }));
  for (const s of sheets) {
    for (const e of toEvents(s.days, s.id)) {
      if (list.some((x) => x.startDate <= e.startDate && e.endDate <= x.endDate && (x.title === e.title || (x.type === "Holiday" && e.type === "Holiday")))) continue;
      list.push({ ...e, calendarId: s.id, audience: hasRole(v, "STUDENT") ? undefined : s.programmes });
    }
  }
  return list.filter((e) => e.endDate >= today()).sort((a, b) => a.startDate.localeCompare(b.startDate));
}
