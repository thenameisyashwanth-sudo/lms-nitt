import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { ChevronDown, Download, Plus, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Input, SelectInput } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
type Course = Summary & { id: string; label: string; section:string; instructors:string[]; average:number|null;lowCount:number; enrolledCount: number };
type Status = 'PRESENT' | 'ABSENT';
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
  roster: (Summary & { studentId: string; rollNumber: string; fullName: string })[];
};
const base = '/attendance/offerings';
function summary(s: Summary) {
  return s.percentage == null
    ? 'No sessions recorded'
    : s.attendedCount + ' / ' + s.totalSessions + ' · ' + s.percentage + '%';
}
const alertText = 'text-sm font-medium text-[#BE123C] dark:text-[#FDA4AF]';
const fieldLabel = 'grid gap-1.5 text-xs font-semibold text-text-secondary';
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
export default function Attendance() {
  const { activeAssignment: a, user } = useAuth();
  const head=a?.roleCode==='HOD';
  const [search,filter]=useState('');const [section,setSection]=useState('');
  const teacher = a?.roleCode === 'FACULTY';
  const [selected, select] = useState('');
  const [draft, edit] = useState<Session | null>();
  const [date, setDate] = useState(todayIST);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [slot, setSlot] = useState('');
  const [marks, mark] = useState<Record<string, Status>>({});
  const [quick, setQuick] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, message] = useState('');
  const scope = [a?.id, user?.id];
  const list = useQuery({
    queryKey: ['attendance', ...scope],
    queryFn: async () => (await apiRequest<Course[]>(base)).data,
    refetchInterval: 10000,
  });
  const courses=list.data?.filter(c=>!head||(!section||section===c.section)&&[c.label,...c.instructors].join(' ').toLowerCase().includes(search.toLowerCase().trim()));
  const id=courses?.find(c=>c.id===selected)?.id??courses?.[0]?.id;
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
  const roster = data?.roster ?? [];
  const present = roster.filter((r) => marks[r.studentId] === 'PRESENT').length;
  const absent = roster.filter((r) => marks[r.studentId] === 'ABSENT').length;
  function open(row: Session | null) {
    setDate(row?.date ?? todayIST());
    setStart(row?.startTime ?? '');
    setEnd(row?.endTime ?? '');
    setSlot(row?.slotLabel ?? '');
    setQuick('');
    setError('');
    message('');
    mark(Object.fromEntries((row?.records ?? []).map((r) => [r.studentId, r.status])));
    edit(row);
  }
  function apply(status: Status, all = false) {
    const next = { ...marks };
    if (all) for (const r of roster) next[r.studentId] = status;
    else
      for (const raw of quick.split(',')) {
        const token = raw.trim().toUpperCase();
        const found = roster.filter(
          (r) =>
            r.rollNumber.toUpperCase() === token ||
            (/^\d{2,3}$/.test(token) && r.rollNumber.endsWith(token)),
        );
        if (found.length !== 1) {
          setError(
            'Enter the full roll number for ' +
              token +
              ' · ' +
              (found.length ? 'multiple matches' : 'no match'),
          );
          return;
        }
        next[found[0].studentId] = status;
      }
    setError('');
    mark(next);
    setQuick('');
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
      <Dialog
        open={draft !== undefined}
        onOpenChange={(v) => {
          if (!v && !busy) edit(undefined);
        }}
      >
        <DialogContent className="max-w-2xl" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{draft ? 'Edit session' : 'Mark attendance'}</DialogTitle>
            <p className="text-sm text-text-secondary">{data?.label}</p>
          </DialogHeader>
          <form
            className="space-y-5"
            onSubmit={async (ev) => {
              ev.preventDefault();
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
                    topic: new FormData(ev.currentTarget).get('topic'),
                    records: roster.map((r) => ({ studentId: r.studentId, status: marks[r.studentId] })),
                  }),
                });
                edit(undefined);
                message('Attendance saved · ' + date + ' · ' + start + '–' + end);
                await Promise.all([register.refetch(), list.refetch()]);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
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
            </div>
            {!!slots.data?.length && (
              <div className="flex flex-wrap gap-2">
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
                    Use timetable · {s.startTime}–{s.endTime}
                  </Button>
                ))}
              </div>
            )}
            <label className={fieldLabel}>
              Topic (optional)
              <Input name="topic" maxLength={200} defaultValue={draft?.topic} />
            </label>
            <div className="space-y-3 rounded-lg border border-border bg-canvas p-4">
              <div className="flex flex-wrap items-end gap-2">
                <label className={cn(fieldLabel, 'min-w-0 flex-1 basis-56')}>
                  Quick roll entry
                  <Input
                    placeholder="01, 12, 103 or full roll numbers"
                    value={quick}
                    onChange={(e) => setQuick(e.target.value)}
                  />
                </label>
                {(['PRESENT', 'ABSENT'] as Status[]).map((v) => (
                  <Button
                    type="button"
                    key={v}
                    className="h-10"
                    disabled={!quick}
                    variant="outline"
                    onClick={() => apply(v)}
                  >
                    Set {v.toLowerCase()}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                {(['PRESENT', 'ABSENT'] as Status[]).map((v) => (
                  <Button type="button" key={v} size="sm" variant="outline" onClick={() => apply(v, true)}>
                    Mark all {v.toLowerCase()}
                  </Button>
                ))}
              </div>
            </div>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {roster.map((r) => (
                <li key={r.studentId} className="att-row">
                  <Student roll={r.rollNumber} name={r.fullName} />
                  <div className="mark-group" role="group" aria-label={r.rollNumber + ' ' + r.fullName}>
                    {(['PRESENT', 'ABSENT'] as Status[]).map((v) => (
                      <button
                        className="mark"
                        type="button"
                        key={v}
                        data-status={v}
                        aria-pressed={marks[r.studentId] === v}
                        onClick={() => mark({ ...marks, [r.studentId]: v })}
                      >
                        {v === 'PRESENT' ? 'Present' : 'Absent'}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <div className="sticky -bottom-5 -mx-5 -mb-5 border-t border-border bg-canvas-surface px-5 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
              {error && (
                <p role="alert" className={cn(alertText, 'mb-2')}>
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <strong className="text-sm font-semibold">
                  {present} present · {absent} absent · {roster.length - present - absent} unmarked
                </strong>
                <Button type="submit" disabled={busy}>
                  Submit attendance
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
