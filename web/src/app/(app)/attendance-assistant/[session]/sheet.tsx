"use client";
import { Check, FileUp, X } from "lucide-react";
import Link from "next/link";
import Papa from "papaparse";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { saveDraft } from "@/app/actions/attendance";
import { Downloads } from "@/components/lms/downloads";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { matchRoster, rollsFromCsv, splitNumbers, type MatchIssue, type MatchResult, type RosterRow } from "@/lib/attendance/match";
import { cn } from "@/lib/utils";

type Mode = "absentees" | "presentees";
interface Props { sessionKey: string; userId: string; roster: (RosterRow & { photoUrl: string | null })[]; saved: { absentees: string[]; updatedAt: string } | null; locked: string | null }
interface Local { absentees: string[]; mode: Mode; base: string | null }

const noop = () => () => {};
/** The sheet reads this device's autosave, so it renders after hydration. */
export function Sheet(props: Props) {
  const ready = useSyncExternalStore(noop, () => true, () => false);
  return ready ? <Marks key={props.sessionKey} {...props} /> : <Skeleton className="h-96 w-full" />;
}

function readLocal(key: string): Local | null {
  try { const v = JSON.parse(localStorage.getItem(key) ?? "null"); return Array.isArray(v?.absentees) ? v : null; } catch { return null; }
}

function Issues({ issues, roster }: { issues: MatchIssue[]; roster: RosterRow[] }) {
  const name = new Map(roster.map((r) => [r.rollNo, r.name]));
  return <ul className="mt-2 space-y-1 text-sm text-warning">{issues.slice(0, 8).map((i) => <li key={i.token}><strong className="font-semibold">{i.token}</strong> {i.kind === "none" ? "matches no student in this class." : `fits ${i.candidates.length} students: ${i.candidates.map((c) => `${c.slice(-3)} ${name.get(c)}`).join(", ")}. Type 3 digits.`}</li>)}{issues.length > 8 && <li>and {issues.length - 8} more</li>}</ul>;
}

function Marks({ sessionKey, userId, roster, saved, locked }: Props) {
  const storageKey = `nitt-attendance:${userId}:${sessionKey}`;
  const [local] = useState(() => {
    const l = locked ? null : readLocal(storageKey);
    // An autosave made on top of an older draft than the server now holds is stale.
    return l && l.base === (saved?.updatedAt ?? null) ? l : null;
  });
  const [mode, setMode] = useState<Mode>(local?.mode ?? "absentees");
  const [absent, setAbsent] = useState(() => new Set((local?.absentees ?? saved?.absentees ?? []).filter((r) => roster.some((x) => x.rollNo === r))));
  const [dirty, setDirty] = useState(!!local);
  const [restored, setRestored] = useState(!!local);
  const [quick, setQuick] = useState("");
  const [csvOpen, setCsvOpen] = useState(false);
  const [pending, run] = useAction();
  const quickRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [focusAt, setFocusAt] = useState(0);

  const found = useMemo(() => matchRoster(splitNumbers(quick), roster), [quick, roster]);
  const highlighted = useMemo(() => new Set(found.matched), [found]);
  const marksAbsent = mode === "absentees";
  const word = marksAbsent ? "absent" : "present";

  function update(next: Set<string>, nextMode = mode) {
    setAbsent(next); setMode(nextMode); setDirty(true); setRestored(false);
    try { localStorage.setItem(storageKey, JSON.stringify({ absentees: [...next], mode: nextMode, base: saved?.updatedAt ?? null } satisfies Local)); } catch { /* private window: the sheet still works, without autosave */ }
  }
  const mark = (rolls: string[], isAbsent: boolean, from = absent) => { const n = new Set(from); rolls.forEach((r) => (isAbsent ? n.add(r) : n.delete(r))); return n; };
  const all = () => roster.map((r) => r.rollNo);

  function switchMode(next: Mode) {
    if (next === mode) return;
    const before = { absent, mode };
    update(next === "absentees" ? new Set() : new Set(all()), next);
    toast(next === "absentees" ? "Everyone starts present. Tick who is absent." : "Everyone starts absent. Tick who is present.", { action: { label: "Undo", onClick: () => update(before.absent, before.mode) } });
  }
  function applyQuick() {
    if (!found.matched.length) return;
    update(mark(found.matched, marksAbsent));
    setQuick(found.issues.map((i) => i.token).join(", "));
    quickRef.current?.focus();
  }
  function save() {
    if (found.matched.length) { toast.error(`You typed numbers that are not applied yet. Press “Mark ${found.matched.length} ${word}” or clear the box.`); quickRef.current?.focus(); return; }
    run(() => saveDraft({ key: sessionKey, absentees: [...absent] }), (r) => { if (r.ok) { localStorage.removeItem(storageKey); setDirty(false); setRestored(false); } });
  }
  function discard() {
    localStorage.removeItem(storageKey);
    setAbsent(new Set(saved?.absentees)); setMode("absentees"); setDirty(false); setRestored(false);
  }

  useEffect(() => {
    if (locked) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) { e.preventDefault(); quickRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked]);

  function onListKey(e: React.KeyboardEvent) {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>("[role=checkbox]") ?? [])];
    const top = items[0]?.offsetTop;
    const columns = Math.max(1, items.findIndex((x) => x.offsetTop !== top) === -1 ? items.length : items.findIndex((x) => x.offsetTop !== top));
    const step = { ArrowDown: columns, ArrowUp: -columns, ArrowRight: 1, ArrowLeft: -1, Home: -focusAt, End: items.length - 1 - focusAt }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = Math.min(items.length - 1, Math.max(0, focusAt + step));
    setFocusAt(next);
    items[next]?.focus();
  }

  const present = roster.length - absent.size;
  return (
    <div className="pb-24 md:pb-20">
      {locked && <p role="status" className="mb-4 rounded-md border bg-card px-4 py-3 text-sm">{locked} {saved && <Link href="/pending-mis" className="font-medium text-primary underline underline-offset-4">Open pending updates</Link>}</p>}
      {restored && <p role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md bg-secondary px-4 py-2.5 text-sm text-secondary-foreground"><span>We restored changes from this device that were not saved.</span><Button size="sm" variant="ghost" onClick={discard}>Discard them</Button></p>}

      {!locked && (
        <div className="mb-4 grid gap-4 rounded-xl border bg-card shadow-panel p-4 sm:p-5 lg:grid-cols-[auto_1fr] lg:gap-8">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">How do you want to mark?</legend>
            <div className="grid grid-cols-2 rounded-md border bg-muted p-0.5">
              {([["absentees", "Mark absentees", "Everyone starts present"], ["presentees", "Mark presentees", "Everyone starts absent"]] as const).map(([m, label, hint]) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => switchMode(m)} className={cn("min-h-11 rounded px-3 py-1 text-left text-sm", mode === m ? "bg-primary text-primary-foreground" : "hover:bg-card")}><span className="block font-medium">{label}</span><span className={cn("block text-xs", mode !== m && "text-muted-foreground")}>{hint}</span></button>
              ))}
            </div>
          </fieldset>
          <form onSubmit={(e) => { e.preventDefault(); applyQuick(); }}>
            <Label htmlFor="quick" className="mb-1.5">Quick entry: who is {word}?</Label>
            <div className="flex flex-wrap gap-2">
              <Input id="quick" ref={quickRef} value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setQuick(""); e.currentTarget.blur(); } }} placeholder="12, 15, 33" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-describedby="quick-help" className="h-11 min-w-40 flex-1 text-base tabular-nums" />
              <Button type="submit" size="lg" className="h-11" disabled={!found.matched.length}>{found.matched.length ? `Mark ${found.matched.length} ${word}` : `Mark ${word}`}</Button>
              <Button type="button" variant="outline" size="lg" className="h-11" onClick={() => setCsvOpen(true)}><FileUp /> Upload CSV</Button>
            </div>
            <div id="quick-help" aria-live="polite">{found.issues.length ? <Issues issues={found.issues} roster={roster} /> : <p className="mt-2 text-sm text-muted-foreground">Full roll or register numbers, or the last 2 or 3 digits.<span className="max-md:hidden"> Press / to jump here.</span></p>}</div>
          </form>
        </div>
      )}

      <section className="rounded-xl border bg-card shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5">
          <h2 className="font-display text-lg font-semibold">{locked ? "Class list" : `Tick who is ${word}`}</h2>
          {!locked && <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => update(marksAbsent ? new Set(all()) : new Set())}>Select all</Button><Button size="sm" variant="outline" onClick={() => update(marksAbsent ? new Set() : new Set(all()))}>Deselect all</Button></div>}
        </div>
        <ul ref={listRef} onKeyDown={onListKey} className="grid gap-px overflow-hidden rounded-b-lg bg-border sm:grid-cols-2 xl:grid-cols-3">
          {roster.map((s, i) => {
            const isAbsent = absent.has(s.rollNo);
            const ticked = marksAbsent ? isAbsent : !isAbsent;
            return (
              <li key={s.rollNo} className="bg-card">
                <button
                  type="button" role="checkbox" aria-checked={ticked} aria-label={`${s.name}, ${s.rollNo}, ${isAbsent ? "absent" : "present"}`} disabled={!!locked} tabIndex={i === focusAt || locked ? 0 : -1}
                  onFocus={() => setFocusAt(i)} onClick={() => update(mark([s.rollNo], !isAbsent))}
                  className={cn("flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left select-none focus-visible:relative focus-visible:-outline-offset-2", isAbsent ? "bg-danger-soft" : "hover:bg-muted", highlighted.has(s.rollNo) && "bg-brass-soft shadow-[inset_4px_0_0_var(--brass-line)]")}
                >
                  <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded border-2", ticked ? (marksAbsent ? "border-destructive bg-destructive text-card" : "border-primary bg-primary text-primary-foreground") : "border-input bg-card")}>{ticked && (marksAbsent ? <X className="size-4" strokeWidth={3} /> : <Check className="size-4" strokeWidth={3} />)}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element -- MIS photo addresses are not known at build time */}
                  {s.photoUrl && <img src={s.photoUrl} alt="" loading="lazy" className="size-9 rounded-md object-cover" />}
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{s.name}</span><span className="block truncate text-xs text-muted-foreground tabular-nums">{s.rollNo.slice(0, -3)}<strong className="font-semibold text-foreground">{s.rollNo.slice(-3)}</strong>, {s.registerNo}</span></span>
                  <span className={cn("text-xs font-medium", isAbsent ? "text-destructive" : "text-muted-foreground")}>{isAbsent ? "Absent" : "Present"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="fixed inset-x-0 bottom-15 z-20 border-t bg-card px-4 py-2.5 shadow-[0_-4px_16px_rgb(18_40_75/0.08)] sm:px-6 md:sticky md:bottom-0 md:mt-5 md:rounded-lg md:border">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <p aria-live="polite" aria-atomic className="flex gap-2.5 text-xs whitespace-nowrap tabular-nums sm:gap-5 sm:text-sm"><span><strong className="text-base text-success sm:text-lg">{present}</strong> present</span><span><strong className="text-base text-destructive sm:text-lg">{absent.size}</strong> absent</span><span className="text-muted-foreground"><strong className="text-base sm:text-lg">{roster.length}</strong> total</span></p>
          {!locked && absent.size === roster.length && <p className="text-sm font-medium text-warning">Everyone is marked absent.</p>}
          {found.issues.length > 0 && <p className="text-sm font-medium text-warning">{found.issues.length} {found.issues.length === 1 ? "number needs" : "numbers need"} checking.</p>}
          <span className="ml-auto flex items-center gap-3">
            <span className="text-sm text-muted-foreground max-sm:hidden">{dirty ? "Kept on this device, not saved yet" : saved ? "Saved" : "Nothing saved yet"}</span>
            {saved && !dirty && <span className="max-sm:hidden"><Downloads kind="attendance-draft" formats={["csv"]} params={{ id: sessionKey }} /></span>}
            {!locked && <Button onClick={save} disabled={pending} className="h-10 sm:px-6">{pending ? "Saving" : "Save draft"}</Button>}
          </span>
        </div>
      </div>

      <CsvDialog open={csvOpen} onOpenChange={setCsvOpen} roster={roster} onApply={(rolls, kind) => { update(kind === "absentees" ? new Set(rolls) : new Set(all().filter((r) => !rolls.includes(r))), kind); toast.success(`${rolls.length} students marked ${kind === "absentees" ? "absent" : "present"} from the file. Check, then save the draft.`); }} />
    </div>
  );
}

function CsvDialog({ open, onOpenChange, roster, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; roster: RosterRow[]; onApply: (rolls: string[], kind: Mode) => void }) {
  const [kind, setKind] = useState<Mode>("absentees");
  const [file, setFile] = useState<{ name: string; result: MatchResult } | null>(null);
  const [error, setError] = useState("");
  const names = new Map(roster.map((r) => [r.rollNo, r.name]));
  const close = (o: boolean) => { if (!o) { setFile(null); setError(""); } onOpenChange(o); };
  function read(f: File | undefined) {
    setFile(null); setError("");
    if (!f) return;
    if (f.size > 1_000_000) return setError("This file is larger than 1 MB. Upload a list for one class.");
    Papa.parse<string[]>(f, {
      complete: ({ data }) => { const list = [...new Set(rollsFromCsv(data))]; if (list.length) setFile({ name: f.name, result: matchRoster(list, roster) }); else setError("No roll or register numbers found in this file."); },
      error: () => setError("This file could not be read. Save it as CSV and try again."),
    });
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Upload a CSV list</DialogTitle><DialogDescription>One roll or register number on each line. A heading such as “Roll No” is fine.</DialogDescription></DialogHeader>
        <fieldset className="space-y-2 text-sm"><legend className="mb-1 font-medium">The file lists</legend>{([["absentees", "Absentees. Everyone else is present."], ["presentees", "Presentees. Everyone else is absent."]] as const).map(([k, l]) => <label key={k} className="flex min-h-8 items-center gap-2.5"><input type="radio" name="csv-kind" checked={kind === k} onChange={() => setKind(k)} className="size-4 accent-[var(--primary)]" />{l}</label>)}</fieldset>
        <div className="space-y-1.5"><Label htmlFor="csv">File</Label><Input id="csv" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => read(e.target.files?.[0])} /></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {file && (
          <div aria-live="polite" className="rounded-md border p-3 text-sm">
            <p className="font-medium">{file.result.matched.length} matched{file.result.issues.length ? `, ${file.result.issues.length} not matched` : ""}</p>
            {file.result.matched.length > 0 && <ul className="mt-2 max-h-40 overflow-y-auto text-muted-foreground">{file.result.matched.map((r) => <li key={r} className="tabular-nums">{r} {names.get(r)}</li>)}</ul>}
            {file.result.issues.length > 0 && <Issues issues={file.result.issues} roster={roster} />}
          </div>
        )}
        <DialogFooter><Button variant="outline" onClick={() => close(false)}>Cancel</Button><Button disabled={!file?.result.matched.length} onClick={() => { onApply(file!.result.matched, kind); close(false); }}>Mark {file?.result.matched.length || ""} {kind === "absentees" ? "absent" : "present"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
