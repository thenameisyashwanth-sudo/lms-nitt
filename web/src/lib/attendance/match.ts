export interface RosterRow { rollNo: string; registerNo: string; name: string }
export interface MatchIssue { token: string; kind: "none" | "many"; candidates: string[] }
export interface MatchResult { /** Roll numbers, in the order typed */ matched: string[]; issues: MatchIssue[] }

export const splitNumbers = (text: string): string[] => [...new Set(text.split(/[\s,;]+/).filter(Boolean))];

/**
 * Finds students from full roll or register numbers, or from the last 1 to 3 digits.
 * A number that fits several students is reported and never guessed. Anything longer
 * than 3 characters must match in full, so a roll number from another class cannot
 * slip through on its ending.
 */
export function matchRoster(tokens: string[], roster: RosterRow[]): MatchResult {
  const matched = new Set<string>();
  const issues: MatchIssue[] = [];
  for (const token of tokens) {
    const t = token.toUpperCase();
    let hits = roster.filter((r) => r.rollNo.toUpperCase() === t || r.registerNo.toUpperCase() === t);
    if (!hits.length && /^\d{1,3}$/.test(t)) {
      const ending = t.padStart(2, "0");
      hits = roster.filter((r) => r.rollNo.endsWith(ending) || r.registerNo.endsWith(ending));
    }
    if (hits.length === 1) matched.add(hits[0].rollNo);
    else issues.push({ token, kind: hits.length ? "many" : "none", candidates: hits.map((h) => h.rollNo) });
  }
  return { matched: [...matched], issues };
}

/** Roll or register numbers from parsed CSV rows: a named column if there is one, a single row, or the first column. */
export function rollsFromCsv(rows: string[][]): string[] {
  const clean = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
  if (!clean.length) return [];
  const heading = clean[0].findIndex((c) => /roll|reg(ister|istration|\b|_|\.|no)/i.test(c) && !/^\S*\d{3,}$/.test(c));
  if (heading >= 0) return clean.slice(1).map((r) => r[heading] ?? "").filter(Boolean);
  if (clean.length === 1) return clean[0].filter((c) => /\d/.test(c));
  return clean.map((r) => r[0]).filter((c) => /\d/.test(c));
}
