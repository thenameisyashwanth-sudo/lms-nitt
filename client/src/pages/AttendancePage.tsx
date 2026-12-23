import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { ArrowLeft, Check, ChevronDown, Download, FileUp, Plus, Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { todayIST, dayPath, formatDay, DayData } from './DayChanges';
import './academicTools.css';

type Summary = {
  attendedCount: number;
  totalSessions: number;
  percentage: number | null;
  lowAttendance: boolean;
  needed: number;
  margin: number;
};

type Course = Summary & {
  id: string;
  label: string;
  section: string;
  instructors: string[];
  average: number | null;
  lowCount: number;
  enrolledCount: number;
};

type Status = 'PRESENT' | 'ABSENT';
type MarkMode = 'absentees' | 'presentees';

type RosterStudent = Summary & { studentId: string; rollNumber: string; fullName: string };

type Session = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  slotLabel: string;
  topic: string;
  version: number;
  status: Status;
  records: { studentId: string; status: Status }[];
};

type Register = Course & {
  sessions: Session[];
  roster: RosterStudent[];
};

type MatchIssue =
  | { token: string; kind: 'none' }
  | { token: string; kind: 'ambiguous'; candidates: RosterStudent[] };

const base = '/attendance/offerings';
const alertText = 'text-sm font-medium text-[#BE123C] dark:text-[#FDA4AF]';
const fieldLabel = 'grid gap-1.5 text-xs font-semibold text-text-secondary';

function summary(s: Summary) {
  return s.percentage == null
    ? 'No sessions recorded'
    : s.attendedCount + ' / ' + s.totalSessions + ' · ' + s.percentage + '%';
}

function splitTokens(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
}

function matchRoster(tokens: string[], roster: RosterStudent[]) {
  const matched: RosterStudent[] = [];
  const seen = new Set<string>();
  const issues: MatchIssue[] = [];

  for (const token of tokens) {
    const exact = roster.filter((r) => r.rollNumber.toUpperCase() === token);
    const suffix =
      exact.length > 0
        ? exact
        : /^\d{2,3}$/.test(token)
          ? roster.filter((r) => r.rollNumber.toUpperCase().endsWith(token))
          : [];
    if (suffix.length === 1) {
      if (!seen.has(suffix[0].studentId)) {
        seen.add(suffix[0].studentId);
        matched.push(suffix[0]);
      }
    } else if (suffix.length > 1) {
      issues.push({ token, kind: 'ambiguous', candidates: suffix });
    } else {
      issues.push({ token, kind: 'none' });
    }
  }
  return { matched, issues };
}

function CourseName({ label }: { label: string }) {
  const [code, ...rest] = label.split(' · ');
  return (
    <span className="block min-w-0">
      <span className="block text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">{code}</span>
      <span className="mt-0.5 block text-base font-semibold leading-snug text-text-primary">{rest.join(' · ')}</span>
    </span>
  );
}

function Student({ roll, name }: { roll: string; name?: string }) {
  return (
    <span className="min-w-0 flex-1 basis-28 text-sm">
      <span className="block font-mono text-xs text-text-secondary">{roll}</span>
      {name && <span className="block font-medium">{name}</span>}
    </span>
  );
}

function StatusBadge({ status }: { status: Status }) {
  return (
    <Badge variant={status === 'PRESENT' ? 'success' : 'danger'}>
      {status === 'PRESENT' ? 'Present' : 'Absent'}
    </Badge>
  );
}

function MatchIssues({ issues }: { issues: MatchIssue[] }) {
  return (
    <ul className="mt-2 space-y-1 text-xs text-amber-700 dark:text-amber-300">
      {issues.slice(0, 6).map((i) => (
        <li key={i.token}>
          <strong className="font-semibold">{i.token}</strong>{' '}
          {i.kind === 'none'
            ? 'matches no student in this class.'
            : `fits ${i.candidates.length} students: ${i.candidates.map((c) => `${c.rollNumber.slice(-3)} ${c.fullName}`).join(', ')}. Type 3 digits.`}
        </li>
      ))}
      {issues.length > 6 && <li>and {issues.length - 6} more</li>}
    </ul>
  );
}

export default function Attendance() {
  const { activeAssignment: a, user } = useAuth();
  const head = a?.roleCode === 'HOD';
  const teacher = a?.roleCode === 'FACULTY';

  const [search, filter] = useState('');
  const [section, setSection] = useState('');
  const [selected, select] = useState('');
  const [draft, edit] = useState<Session | null>();
  const [date, setDate] = useState(todayIST);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [slot, setSlot] = useState('');
  const [topic, setTopic] = useState('');
  const [mode, setMode] = useState<MarkMode>('absentees');
  const [marks, mark] = useState<Record<string, Status>>({});
  const [quick, setQuick] = useState('');
  const [csvOpen, setCsvOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, message] = useState('');
  const [focusAt, setFocusAt] = useState(0);

  const quickRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const scope = [a?.id, user?.id];
  const list = useQuery({
    queryKey: ['attendance', ...scope],
    queryFn: async () => (await apiRequest<Course[]>(base)).data,
    refetchInterval: 10000,
  });

  const courses = list.data?.filter(
    (c) =>
      !head ||
      ((!section || section === c.section) &&
        [c.label, ...c.instructors].join(' ').toLowerCase().includes(search.toLowerCase().trim())),
  );
  const id = courses?.find((c) => c.id === selected)?.id ?? courses?.[0]?.id;
  const path = base + '/' + id;

  const register = useQuery({
    queryKey: ['attendance-log', ...scope, id],
    enabled: !!id,
    queryFn: async () => (await apiRequest<Register>(path)).data,
    refetchInterval: draft === undefined ? 10000 : false,
  });

  const slots = useQuery({
    queryKey: ['slot-suggestions', ...scope, id, date],
    enabled: teacher && draft !== undefined && !!date,
    queryFn: async () =>
      (await apiRequest<DayData>(dayPath + '?from=' + date + '&to=' + date)).data.entries.filter(
        (s) => s.courseOfferingId === id && !s.cancelled,
      ),
    staleTime: 0,
  });

  const data = register.data;
  const roster = useMemo(() => data?.roster ?? [], [data?.roster]);
  const present = roster.filter((r) => marks[r.studentId] === 'PRESENT').length;
  const absent = roster.filter((r) => marks[r.studentId] === 'ABSENT').length;

  const found = useMemo(() => matchRoster(splitTokens(quick), roster), [quick, roster]);
  const highlightedIds = useMemo(() => new Set(found.matched.map((r) => r.studentId)), [found]);
  const marksAbsent = mode === 'absentees';
  const word = marksAbsent ? 'absent' : 'present';

  useEffect(() => {
    if (!teacher || draft === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
        e.preventDefault();
        quickRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [teacher, draft]);

  function open(row: Session | null) {
    setDate(row?.date ?? todayIST());
    setStart(row?.startTime ?? '');
    setEnd(row?.endTime ?? '');
    setSlot(row?.slotLabel ?? '');
    setTopic(row?.topic ?? '');
    setMode('absentees');
    setQuick('');
    setError('');
    message('');
    setFocusAt(0);
    if (row) {
      mark(Object.fromEntries(row.records.map((r) => [r.studentId, r.status])));
    } else {
      // Everyone starts present by default in "Mark absentees" mode for fast classroom roll call.
      mark(Object.fromEntries(roster.map((r) => [r.studentId, 'PRESENT' as Status])));
    }
    edit(row);
  }

  function switchMode(next: MarkMode) {
    if (next === mode) return;
    setMode(next);
    const fill: Status = next === 'absentees' ? 'PRESENT' : 'ABSENT';
    mark(Object.fromEntries(roster.map((r) => [r.studentId, fill])));
    setError('');
  }

  function applyQuick() {
    if (!found.matched.length) return;
    const target: Status = marksAbsent ? 'ABSENT' : 'PRESENT';
    const next = { ...marks };
    for (const r of found.matched) next[r.studentId] = target;
    mark(next);
    setQuick(found.issues.map((i) => i.token).join(', '));
    setError('');
    quickRef.current?.focus();
  }

  function setAllTo(status: Status) {
    mark(Object.fromEntries(roster.map((r) => [r.studentId, status])));
    setError('');
  }

  function onListKey(e: React.KeyboardEvent) {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[role=checkbox]') ?? [])];
    const top = items[0]?.offsetTop;
    const firstWrap = items.findIndex((x) => x.offsetTop !== top);
    const columns = Math.max(1, firstWrap === -1 ? items.length : firstWrap);
    const step = {
      ArrowDown: columns,
      ArrowUp: -columns,
      ArrowRight: 1,
      ArrowLeft: -1,
      Home: -focusAt,
      End: items.length - 1 - focusAt,
    }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = Math.min(items.length - 1, Math.max(0, focusAt + step));
    setFocusAt(next);
    items[next]?.focus();
  }

  async function submitSession(ev: React.FormEvent) {
    ev.preventDefault();
    if (found.matched.length > 0) {
      setError(`You entered roll numbers not applied yet. Click "Mark ${found.matched.length} ${word}" or clear the box.`);
      quickRef.current?.focus();
      return;
    }
    if (present + absent !== roster.length) {
      setError('Mark every student before submitting.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await apiRequest(path + '/sessions' + (draft ? '/' + draft.id : ''), {
        method: draft ? 'PATCH' : 'POST',
        body: JSON.stringify({
          date,
          startTime: start,
          endTime: end,
          slotLabel: slot,
          version: draft?.version,
          topic: topic.trim(),
          records: roster.map((r) => ({ studentId: r.studentId, status: marks[r.studentId] })),
        }),
      });
      edit(undefined);
      message('Attendance saved · ' + formatDay(date) + ' · ' + start + '–' + end);
      await Promise.all([register.refetch(), list.refetch()]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const course = courses?.find((c) => c.id === id);
  const metrics: [string, string | number, boolean?][] = !data
    ? []
    : teacher || head
      ? [
          ['Enrolled students', roster.length],
          ['Sessions recorded', data.sessions.length],
          ...(head
            ? ([['Class average', course?.average == null ? '—' : course.average + '%']] as [string, string][])
            : []),
          ['Below 75%', roster.filter((r) => r.lowAttendance).length, roster.some((r) => r.lowAttendance)],
        ]
      : [
          ['Classes attended', data.attendedCount + ' / ' + data.totalSessions],
          ['Attendance', data.percentage == null ? '—' : data.percentage + '%', data.lowAttendance],
          data.lowAttendance
            ? ['Classes needed for 75%', data.needed, true]
            : ['Absence margin', data.percentage == null ? '—' : data.margin],
        ];

  // ============================================================================
  // FACULTY CLASSROOM MARKING SHEET (full-page sheet instead of narrow modal)
  // ============================================================================
  if (teacher && draft !== undefined && data) {
    return (
      <div className="space-y-5 pb-24 md:pb-8">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => {
                if (!busy) edit(undefined);
              }}
              className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F294A] hover:underline dark:text-[#38BDF8]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to course register
            </button>
            <h1 className="workspace-title">{draft ? 'Edit attendance session' : 'Mark class attendance'}</h1>
            <p className="mt-1 text-sm text-text-secondary">{data.label}</p>
          </div>
          <Badge variant="navy">{roster.length} students enrolled</Badge>
        </header>

        <form onSubmit={submitSession} className="space-y-5">
          {/* Session Time & Topic Bar */}
          <Card className="p-4 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-4">
              <label className={fieldLabel}>
                Class date
                <Input
                  required
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setSlot('');
                  }}
                />
              </label>
              <label className={fieldLabel}>
                Start time (IST)
                <Input
                  required
                  type="time"
                  value={start}
                  onChange={(e) => {
                    setStart(e.target.value);
                    setSlot('');
                  }}
                />
              </label>
              <label className={fieldLabel}>
                End time (IST)
                <Input
                  required
                  type="time"
                  value={end}
                  onChange={(e) => {
                    setEnd(e.target.value);
                    setSlot('');
                  }}
                />
              </label>
              <label className={fieldLabel}>
                Topic covered (optional)
                <Input
                  maxLength={200}
                  placeholder="e.g. Memory hierarchy"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                />
              </label>
            </div>
            {!!slots.data?.length && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <span className="text-xs font-medium text-text-secondary">Today&apos;s timetable slots:</span>
                {slots.data.map((s) => (
                  <Button
                    type="button"
                    key={s.id}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setStart(s.startTime);
                      setEnd(s.endTime);
                      setSlot(s.slotLabel ?? '');
                    }}
                  >
                    Use {s.startTime}–{s.endTime}
                    {s.slotLabel ? ` · ${s.slotLabel}` : ''}
                  </Button>
                ))}
              </div>
            )}
          </Card>

          {/* Two-Panel Mode Switch & Quick Roll Entry */}
          <Card className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-8">
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold text-text-secondary">
                How do you want to mark?
              </legend>
              <div className="grid grid-cols-2 rounded-lg border border-border bg-canvas-subtle p-1">
                {(
                  [
                    ['absentees', 'Mark absentees', 'Everyone starts present'],
                    ['presentees', 'Mark presentees', 'Everyone starts absent'],
                  ] as const
                ).map(([m, label, hint]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={mode === m}
                    onClick={() => switchMode(m)}
                    className={cn(
                      'min-h-11 rounded-md px-3 py-1.5 text-left text-xs transition-colors',
                      mode === m
                        ? 'bg-[#0F294A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                        : 'text-text-secondary hover:bg-canvas-surface hover:text-text-primary',
                    )}
                  >
                    <span className="block font-semibold">{label}</span>
                    <span className={cn('block text-[11px]', mode === m ? 'opacity-85' : 'text-text-muted')}>
                      {hint}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="quick-roll-entry" className="mb-1.5 block text-xs font-semibold text-text-secondary">
                Quick entry: who is {word}?
              </label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="quick-roll-entry"
                  ref={quickRef}
                  value={quick}
                  onChange={(e) => setQuick(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyQuick();
                    } else if (e.key === 'Escape') {
                      setQuick('');
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="12, 15, 33 or full roll numbers"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="h-10 min-w-44 flex-1 tabular-nums"
                />
                <Button
                  type="button"
                  onClick={applyQuick}
                  disabled={!found.matched.length}
                >
                  {found.matched.length ? `Mark ${found.matched.length} ${word}` : `Mark ${word}`}
                </Button>
                <Button type="button" variant="outline" onClick={() => setCsvOpen(true)}>
                  <FileUp className="h-4 w-4" />
                  Upload CSV
                </Button>
              </div>
              <div aria-live="polite">
                {found.issues.length > 0 ? (
                  <MatchIssues issues={found.issues} />
                ) : (
                  <p className="mt-1.5 text-xs text-text-muted">
                    Type full roll numbers or the last 2–3 digits (press{' '}
                    <kbd className="rounded border border-border px-1 font-mono text-[11px]">/</kbd> to jump here).
                  </p>
                )}
              </div>
            </div>
          </Card>

          {/* Multi-Column Classroom Tile Grid */}
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-border py-3.5">
              <h2 className="text-base font-semibold">Tick who is {word}</h2>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAllTo(marksAbsent ? 'ABSENT' : 'PRESENT')}
                >
                  Select all
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAllTo(marksAbsent ? 'PRESENT' : 'ABSENT')}
                >
                  Deselect all
                </Button>
              </div>
            </CardHeader>

            <ul
              ref={listRef}
              onKeyDown={onListKey}
              className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-3"
            >
              {roster.map((s, i) => {
                const isAbsent = marks[s.studentId] === 'ABSENT';
                const ticked = marksAbsent ? isAbsent : !isAbsent;
                const isMatch = highlightedIds.has(s.studentId);
                return (
                  <li key={s.studentId} className="bg-canvas-surface">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={ticked}
                      aria-label={`${s.fullName}, ${s.rollNumber}, ${isAbsent ? 'absent' : 'present'}`}
                      tabIndex={i === focusAt ? 0 : -1}
                      onFocus={() => setFocusAt(i)}
                      onClick={() =>
                        mark({ ...marks, [s.studentId]: isAbsent ? 'PRESENT' : 'ABSENT' })
                      }
                      className={cn(
                        'flex min-h-14 w-full select-none items-center gap-3 px-4 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0F294A]',
                        isAbsent
                          ? 'bg-rose-50/75 dark:bg-rose-950/30'
                          : 'hover:bg-canvas-subtle',
                        isMatch && 'bg-amber-50/80 shadow-[inset_4px_0_0_#b29559] dark:bg-amber-950/30',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'grid size-6 shrink-0 place-items-center rounded border-2 transition-colors',
                          ticked
                            ? marksAbsent
                              ? 'border-[#BE123C] bg-[#BE123C] text-white'
                              : 'border-[#047857] bg-[#047857] text-white'
                            : 'border-border bg-canvas-surface',
                        )}
                      >
                        {ticked && (marksAbsent ? <X className="size-3.5" strokeWidth={3} /> : <Check className="size-3.5" strokeWidth={3} />)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-text-primary">{s.fullName}</span>
                        <span className="block truncate font-mono text-xs tabular-nums text-text-muted">
                          {s.rollNumber.slice(0, -3)}
                          <strong className="font-semibold text-text-primary">{s.rollNumber.slice(-3)}</strong>
                        </span>
                      </span>
                      <span
                        className={cn(
                          'text-xs font-semibold',
                          isAbsent ? 'text-[#BE123C] dark:text-[#FDA4AF]' : 'text-text-muted',
                        )}
                      >
                        {isAbsent ? 'Absent' : 'Present'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {/* Sticky Bottom Live Tally & Submit Bar */}
          <div className="sticky bottom-0 z-20 rounded-xl border border-border bg-canvas-surface px-4 py-3 shadow-lg sm:px-5">
            {error && (
              <p role="alert" className={cn(alertText, 'mb-2')}>
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div aria-live="polite" className="flex flex-wrap items-center gap-4 text-sm tabular-nums">
                <span>
                  <strong className="text-base font-bold text-[#047857] dark:text-emerald-400">{present}</strong>{' '}
                  present
                </span>
                <span>
                  <strong className="text-base font-bold text-[#BE123C] dark:text-[#FDA4AF]">{absent}</strong>{' '}
                  absent
                </span>
                <span className="text-text-muted">
                  <strong className="text-base font-semibold text-text-primary">{roster.length}</strong> total
                </span>
                {absent === roster.length && roster.length > 0 && (
                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    Everyone is marked absent.
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => edit(undefined)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : draft ? 'Save session' : 'Submit attendance'}
                </Button>
              </div>
            </div>
          </div>
        </form>

        <CsvUploadDialog
          open={csvOpen}
          onOpenChange={setCsvOpen}
          roster={roster}
          onApply={(matchedIds, listKind) => {
            const matchedSet = new Set(matchedIds);
            const next = Object.fromEntries(
              roster.map((r) => [
                r.studentId,
                (listKind === 'absentees' ? !matchedSet.has(r.studentId) : matchedSet.has(r.studentId))
                  ? ('PRESENT' as Status)
                  : ('ABSENT' as Status),
              ]),
            );
            mark(next);
            setMode(listKind);
            setError('');
          }}
        />
      </div>
    );
  }

  // ============================================================================
  // COURSE OVERVIEW + HISTORY (Student, HoD Read-Only, & Faculty Course Register)
  // ============================================================================
  return (
    <div className="space-y-6">
      <header className="border-b border-border pb-5">
        <h1 className="workspace-title">Attendance</h1>
        <p className="mt-1 text-sm text-text-secondary">
          {head ? 'Department attendance · Read-only' : teacher ? 'Class register' : 'Your attendance by course'}
        </p>
      </header>
      {(list.isError || register.isError) && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-rose-200 p-5 dark:border-rose-900">
          <p role="alert" className={alertText}>
            Unable to load attendance.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              list.refetch();
              if (id) register.refetch();
            }}
          >
            Retry
          </Button>
        </Card>
      )}
      {list.isLoading ? (
        <div role="status" aria-label="Loading courses" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : list.data?.length === 0 ? (
        <Card className="p-10 text-center text-sm text-text-secondary">No courses assigned.</Card>
      ) : null}
      {head && (
        <Card className="grid gap-4 p-4 text-xs font-medium text-text-secondary sm:grid-cols-[minmax(0,1fr)_14rem] sm:p-5">
          <label className="grid gap-1.5">
            Course or instructor
            <span className="relative">
              <Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-text-muted" />
              <Input
                type="search"
                className="pl-9"
                placeholder="Search by course or instructor"
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
            </span>
          </label>
          <label className="grid gap-1.5">
            Section
            <SelectInput value={section} onChange={(e) => setSection(e.target.value)}>
              <option value="">All sections</option>
              {Array.from(new Set(list.data?.map((c) => c.section))).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </SelectInput>
          </label>
          {!!list.data?.length && !courses?.length && (
            <p className="text-sm sm:col-span-2">No matching courses.</p>
          )}
        </Card>
      )}
      {!!courses?.length && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((c) => {
            const value = head ? c.average : teacher ? null : c.percentage;
            const low = head ? c.average != null && c.average < 75 : c.lowAttendance;
            return (
              <button
                type="button"
                key={c.id}
                className="att-card"
                aria-pressed={c.id === id}
                onClick={() => {
                  select(c.id);
                  message('');
                }}
              >
                <span className="flex items-start justify-between gap-3">
                  <CourseName label={c.label} />
                  {value != null && (
                    <span className={cn('text-2xl font-semibold leading-none', low && 'text-[#BE123C] dark:text-[#FDA4AF]')}>
                      {value}%
                    </span>
                  )}
                </span>
                {head && (
                  <span className="block text-sm text-text-secondary">
                    {c.instructors.join(', ') || 'Instructor pending'}
                  </span>
                )}
                {!teacher && !head && value != null && (
                  <span className="att-meter">
                    <progress max={100} value={value} aria-label={c.label} data-low={low} />
                  </span>
                )}
                <span className="mt-auto block text-xs text-text-secondary">
                  {teacher || head
                    ? c.enrolledCount + ' enrolled · ' + c.totalSessions + ' sessions'
                    : c.percentage == null
                      ? 'No sessions recorded'
                      : c.attendedCount + ' of ' + c.totalSessions + ' classes attended'}
                  {head && (
                    <span className="mt-1 block">
                      {c.average === null ? 'No attendance recorded' : c.lowCount + ' below 75%'}
                    </span>
                  )}
                  {!teacher && !head && c.percentage != null && (
                    <span className={cn('mt-1 block', low && 'font-semibold text-[#BE123C] dark:text-[#FDA4AF]')}>
                      {low
                        ? 'Attend the next ' + c.needed + ' ' + (c.needed === 1 ? 'class' : 'classes') + ' to reach 75%'
                        : 'Above or at 75% · Absence margin ' + c.margin}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-lg border border-border border-l-4 border-l-[#b29559] bg-canvas-surface px-4 py-3 text-sm font-medium"
        >
          {notice}
        </p>
      )}
      {!data && register.isLoading && <Skeleton className="h-64" />}
      {data && (
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
            <h2 className="min-w-0">
              <CourseName label={data.label} />
            </h2>
            {(teacher || head) && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    downloadAuthorizedFile(path + '/export.csv', 'attendance.csv').catch((e) =>
                      message(e.message),
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </Button>
                {teacher && (
                  <Button disabled={!roster.length} onClick={() => open(null)}>
                    <Plus className="h-4 w-4" />
                    Mark attendance
                  </Button>
                )}
              </div>
            )}
          </CardHeader>
          <dl
            className={cn(
              'grid gap-px border-b border-border bg-border',
              metrics.length === 4 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3',
            )}
          >
            {metrics.map(([label, value, low]) => (
              <div
                key={label}
                className="flex items-center justify-between gap-2 bg-canvas-surface px-4 py-4 sm:flex-col-reverse sm:items-start sm:px-5"
              >
                <dt className="text-xs text-text-secondary">{label}</dt>
                <dd className={cn('text-2xl font-semibold leading-none', low && 'text-[#BE123C] dark:text-[#FDA4AF]')}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {(teacher || head) && (
            <details className="att-details border-b border-border">
              <summary className="px-4 py-4 sm:px-5">
                Student summary · {roster.length}
                <ChevronDown aria-hidden="true" />
              </summary>
              <ul className="divide-y divide-border border-t border-border">
                {roster.map((r) => (
                  <li key={r.studentId} className="att-row">
                    <Student roll={r.rollNumber} name={r.fullName} />
                    <span className={cn('text-sm font-semibold', r.lowAttendance && 'text-[#BE123C] dark:text-[#FDA4AF]')}>
                      {summary(r)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <h3 className="bg-canvas-subtle px-4 py-3 text-sm font-semibold sm:px-5">Session history</h3>
          {!data.sessions.length && (
            <p className="border-t border-border px-5 py-10 text-center text-sm text-text-secondary">
              No attendance recorded yet.
            </p>
          )}
          <ul className="divide-y divide-border border-t border-border empty:hidden">
            {data.sessions.map((s) => (
              <li key={s.id} className="att-row">
                <div className="min-w-0 flex-1 basis-44">
                  <p className="text-sm font-semibold">
                    {formatDay(s.date)} · {s.startTime}–{s.endTime}
                  </p>
                  {(s.slotLabel || s.topic) && (
                    <p className="mt-0.5 text-sm text-text-secondary">
                      {[s.slotLabel, s.topic].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                {head ? (
                  <details className="att-details w-full rounded-lg border border-border bg-canvas">
                    <summary className="px-3.5 py-2.5">
                      View register
                      <ChevronDown aria-hidden="true" />
                    </summary>
                    <ul className="divide-y divide-border border-t border-border">
                      {s.records.map((r) => {
                        const student = roster.find((x) => x.studentId === r.studentId);
                        return (
                          <li key={r.studentId} className="att-row">
                            <Student roll={student?.rollNumber ?? 'Former enrolment'} name={student?.fullName} />
                            <StatusBadge status={r.status} />
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                ) : teacher ? (
                  <Button variant="outline" size="sm" onClick={() => open(s)}>
                    Edit session
                  </Button>
                ) : (
                  <StatusBadge status={s.status} />
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function CsvUploadDialog({
  open,
  onOpenChange,
  roster,
  onApply,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  roster: RosterStudent[];
  onApply: (studentIds: string[], kind: MarkMode) => void;
}) {
  const [kind, setKind] = useState<MarkMode>('absentees');
  const [file, setFile] = useState<{ name: string; matched: RosterStudent[]; issues: MatchIssue[] } | null>(null);
  const [err, setErr] = useState('');

  const close = (o: boolean) => {
    if (!o) {
      setFile(null);
      setErr('');
    }
    onOpenChange(o);
  };

  async function readCsv(f?: File) {
    setFile(null);
    setErr('');
    if (!f) return;
    if (f.size > 1_000_000) {
      setErr('This file is larger than 1 MB. Upload a roll list for one class.');
      return;
    }
    try {
      const text = await f.text();
      const tokens = splitTokens(text).filter((t) => /\d/.test(t));
      const res = matchRoster(tokens, roster);
      if (!res.matched.length && !res.issues.length) {
        setErr('No roll numbers found in this file.');
        return;
      }
      setFile({ name: f.name, matched: res.matched, issues: res.issues });
    } catch {
      setErr('Unable to read this file. Save as .csv or .txt and try again.');
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload roll list (CSV / TXT)</DialogTitle>
          <DialogDescription>
            One roll number per line or comma-separated. A header such as &ldquo;Roll No&rdquo; is ignored automatically.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <fieldset className="space-y-2 text-sm">
            <legend className="mb-1 text-xs font-semibold text-text-secondary">The file lists</legend>
            {(
              [
                ['absentees', 'Absentees (everyone else is marked Present)'],
                ['presentees', 'Presentees (everyone else is marked Absent)'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="radio"
                  name="csv-mark-kind"
                  checked={kind === k}
                  onChange={() => setKind(k)}
                  className="size-4 accent-[#0F294A]"
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          <label className={fieldLabel}>
            Choose CSV or TXT file
            <Input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => void readCsv(e.target.files?.[0])} />
          </label>
          {err && (
            <p role="alert" className={alertText}>
              {err}
            </p>
          )}
          {file && (
            <div aria-live="polite" className="rounded-lg border border-border bg-canvas p-3 text-sm">
              <p className="font-semibold text-text-primary">
                {file.matched.length} matched
                {file.issues.length ? ` · ${file.issues.length} needs checking` : ''}
              </p>
              {file.matched.length > 0 && (
                <ul className="mt-2 max-h-36 overflow-y-auto text-xs text-text-secondary">
                  {file.matched.map((r) => (
                    <li key={r.studentId} className="font-mono">
                      {r.rollNumber} · <span className="font-sans">{r.fullName}</span>
                    </li>
                  ))}
                </ul>
              )}
              {file.issues.length > 0 && <MatchIssues issues={file.issues} />}
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!file?.matched.length}
              onClick={() => {
                onApply(
                  file!.matched.map((m) => m.studentId),
                  kind,
                );
                close(false);
              }}
            >
              Mark {file?.matched.length || ''} {kind === 'absentees' ? 'absent' : 'present'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
