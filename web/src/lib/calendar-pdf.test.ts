import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appliesTo, checkDays, readCalendarText, toEvents, type TextItem } from "./calendar-pdf";

// The text of two calendars the Academic Office published, with its position on the page.
const load = (name: string) => (JSON.parse(readFileSync(`tests/fixtures/calendars/${name}.json`, "utf8")) as [string, number, number, number, number][]).map(([text, x, y, width, height]): TextItem => ({ text, x, y, width, height }));
const july = readCalendarText(load("july-2026"))!;
const january = readCalendarText(load("january-2027"))!;
const on = (c: typeof july, date: string) => c.days.find((d) => d.date === date)!;

describe("reading the July 2026 calendar", () => {
  it("knows who it is for and covers every date", () => {
    expect(july).toMatchObject({ programmes: "B.Tech. (I) and B.Arch. (I)", session: "July 2026" });
    expect([july.days.length, july.days[0].date, july.days.at(-1)!.date]).toEqual([184, "2026-08-01", "2027-01-31"]);
  });
  it("numbers working days 1 to 80 without a gap", () => {
    expect(july.days.flatMap((d) => d.workingDay ?? [])).toEqual(Array.from({ length: 80 }, (_, i) => i + 1));
    expect(checkDays(july.days)).toEqual([]);
  });
  it.each([
    ["2026-08-27", 1, "Institute opens for July 2026 session", "Semester"], ["2026-09-08", 8, "1st CCM and course plan approval", "Semester"],
    ["2026-10-12", 29, "1st assessment", "Exam"], ["2026-10-15", 32, "", null], ["2026-10-20", null, "Dussehra (Vijayadashmi)", "Holiday"],
    ["2026-10-02", null, "Mahatma Gandhi’s Birthday", "Holiday"], ["2026-08-26", null, "Milad-un-Nabi *", "Holiday"], ["2026-11-06", 47, "", null], ["2026-12-04", 66, "3rd CCM", "Semester"], ["2026-12-10", 70, "Closure of all class work & final attendance submission in MIS", "Semester"],
    ["2026-12-11", 71, "Compilation of attendance & display of prevented list", "Semester"], ["2026-12-14", 72, "Final assessment (laboratory)", "Exam"],
    ["2026-09-25", null, "Festember", "Event"], ["2026-12-31", null, "PAC meeting (B.Tech./B.Arch.)", "Semester"], ["2027-01-01", null, "Last date for submission of control sheet", "Semester"],
  ])("%s", (date, workingDay, title, type) => {
    const d = on(july, date);
    expect({ ...d, title: d.title.replace(" / ", "/") }).toEqual({ date, workingDay, title, type });
  });
});

describe("reading the January 2027 calendar", () => {
  it("numbers working days 1 to 90 across seven months", () => {
    expect(january).toMatchObject({ programmes: "B.Tech. (II, IV, VI and VIII) and B.Arch. (II, IV, VI and X)", session: "January 2027" });
    expect(january.days.length).toBe(212);
    expect(january.days.flatMap((d) => d.workingDay ?? [])).toEqual(Array.from({ length: 90 }, (_, i) => i + 1));
    expect(checkDays(january.days)).toEqual([]);
  });
  it.each([
    ["2027-01-06", 3, "Registration for revaluation of July 2026 session", "Semester"], ["2027-01-15", null, "Pongal", "Holiday"], ["2027-01-21", 13, "Supplementary examinations begins", "Exam"],
    ["2027-02-22", 33, "Project review I", "Semester"], ["2027-04-05", 59, "Project review II", "Semester"], ["2027-04-22", 71, "Compilation of attendance & display of prevented list", "Semester"],
    ["2027-03-26", null, "Good Friday", "Holiday"], ["2027-06-16", null, "Muharram", "Holiday"], ["2027-07-07", null, "Institute reopens for July 2027 session", "Semester"], ["2027-04-01", 57, "2nd assessment", "Exam"],
  ])("%s", (date, workingDay, title, type) => expect(on(january, date)).toEqual({ date, workingDay, title, type }));
  it("lists every holiday", () => {
    expect(toEvents(january.days, "x").filter((e) => e.type === "Holiday").map((e) => e.startDate)).toEqual(["2027-01-15", "2027-01-26", "2027-03-10", "2027-03-23", "2027-03-26", "2027-04-19", "2027-05-17", "2027-05-20", "2027-06-16"]);
  });
});

describe("calendar rules", () => {
  it("refuses a page with another layout", () => {
    expect(readCalendarText([])).toBeNull();
    expect(readCalendarText(load("july-2026").filter((t) => t.text !== "WED"))).toBeNull();
  });
  it("joins days in a row into one entry", () => {
    expect(toEvents(july.days, "x").filter((e) => e.title === "1st assessment")).toMatchObject([{ startDate: "2026-10-12", endDate: "2026-10-14" }]);
  });
  it("points out a skipped number and an unexplained weekday", () => {
    const days = july.days.map((d) => (d.date === "2026-10-15" ? { ...d, workingDay: null } : d));
    expect(checkDays(days)).toHaveLength(2);
  });
  it("matches a student to a calendar", () => {
    expect([appliesTo(july.programmes, "BTECH", 1), appliesTo(july.programmes, "BTECH", 5), appliesTo(january.programmes, "BTECH", 6), appliesTo(january.programmes, "MTECH", 2), appliesTo("M.Tech. and Ph.D.", "PHD", 3)]).toEqual([true, false, true, false, true]);
  });
});
