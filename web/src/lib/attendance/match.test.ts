import { describe, expect, it } from "vitest";
import { matchRoster, rollsFromCsv, splitNumbers, type RosterRow } from "./match";

const s = (n: number): RosterRow => { const x = String(n).padStart(3, "0"); return { rollNo: `106124${x}`, registerNo: `BT24CSE${x}`, name: `Student ${x}` }; };
const roster = [1, 2, 5, 12, 15, 33, 40, 112, 301].map(s);
const rolls = (text: string) => matchRoster(splitNumbers(text), roster);

describe("splitNumbers", () => {
  it("accepts commas, spaces, semicolons and new lines, and ignores repeats", () => {
    expect(splitNumbers(" 12, 15  33;\n12\t40, ")).toEqual(["12", "15", "33", "40"]);
    expect(splitNumbers("  , ")).toEqual([]);
  });
});

describe("matchRoster", () => {
  it("matches the last three digits", () => expect(rolls("012, 015 033").matched).toEqual(["106124012", "106124015", "106124033"]));
  it("matches the last two digits when only one student fits", () => expect(rolls("15, 33").matched).toEqual(["106124015", "106124033"]));
  it("flags a short number that fits more than one student, and marks neither", () => {
    const r = rolls("12");
    expect(r.matched).toEqual([]);
    expect(r.issues).toEqual([{ token: "12", kind: "many", candidates: ["106124012", "106124112"] }]);
  });
  it("lets three digits settle an ambiguous pair", () => expect(rolls("012 112").matched).toEqual(["106124012", "106124112"]));
  it("reads a single digit as a two-digit serial, never as any roll ending in it", () => {
    expect(rolls("5").matched).toEqual(["106124005"]);
    expect(rolls("1").issues[0]).toMatchObject({ kind: "many", candidates: ["106124001", "106124301"] });
  });
  it("matches full roll and register numbers in any letter case", () => expect(rolls("106124012 bt24cse015").matched).toEqual(["106124012", "106124015"]));
  it("prefers an exact match over an ending", () => {
    const tricky = [{ rollNo: "012", registerNo: "A1", name: "x" }, { rollNo: "9012", registerNo: "A2", name: "y" }];
    expect(matchRoster(["012"], tricky).matched).toEqual(["012"]);
  });
  it("flags numbers that match nobody, including a full roll number from another class", () => {
    expect(rolls("99, 106124999").issues).toEqual([{ token: "99", kind: "none", candidates: [] }, { token: "106124999", kind: "none", candidates: [] }]);
  });
  it("does not let a long wrong number match on its ending", () => expect(rolls("206124012").issues[0].kind).toBe("none"));
  it("flags words", () => expect(rolls("abc").issues[0].kind).toBe("none"));
  it("counts a student once when named twice in different ways", () => expect(rolls("015, 106124015").matched).toEqual(["106124015"]));
});

describe("rollsFromCsv", () => {
  it("uses the roll number column when there is a heading", () => expect(rollsFromCsv([["Sl", "Roll No", "Name"], ["1", "106124012", "A"], ["2", "106124015", "B"]])).toEqual(["106124012", "106124015"]));
  it("finds a register number column", () => expect(rollsFromCsv([["name", "register_no"], ["A", "BT24CSE012"]])).toEqual(["BT24CSE012"]));
  it("reads a plain list, in one column or one line", () => {
    expect(rollsFromCsv([["106124012"], ["106124015"], [""]])).toEqual(["106124012", "106124015"]);
    expect(rollsFromCsv([["012", "015", "033"]])).toEqual(["012", "015", "033"]);
  });
  it("returns nothing for an empty file", () => expect(rollsFromCsv([[""]])).toEqual([]));
});
