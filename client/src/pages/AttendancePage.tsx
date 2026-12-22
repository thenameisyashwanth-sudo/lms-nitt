import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { todayIST, dayPath, DayData } from './DayChanges';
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
  return (
    <div className="academic-tools">
      <header>
        <h1 className="workspace-title">Attendance</h1>
        <p>{head?'Department attendance · Read-only':teacher ? 'Class register' : 'Your attendance by course'}</p>
      </header>
      {(list.isError || register.isError) && (
        <p role="alert">
          Unable to load attendance.{' '}
          <button
            onClick={() => {
              list.refetch();
              if (id) register.refetch();
            }}
          >
            Retry
          </button>
        </p>
      )}
      {list.isLoading ? (
        <p>Loading courses…</p>
      ) : list.data?.length === 0 ? (
        <section>No courses assigned.</section>
      ) : null}
      {head&&<section className="academic-row"><label>Course or instructor<input type="search" value={search} onChange={e=>filter(e.target.value)} /></label><label>Section<select value={section} onChange={e=>setSection(e.target.value)}><option value="">All sections</option>{Array.from(new Set(list.data?.map(c=>c.section))).map(s=><option key={s}>{s}</option>)}</select></label>{!courses?.length&&<p>No matching courses.</p>}</section>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {courses?.map((c) => (
          <button
            key={c.id}
            className="att-card"
            aria-pressed={c.id === id}
            onClick={() => {
              select(c.id);
              message('');
            }}
          >
            <strong>{c.label}</strong>
            {head?<><p>{c.instructors.join(", ")||"Instructor pending"}</p><p>{c.enrolledCount} enrolled · {c.totalSessions} sessions</p><p>{c.average===null?"No attendance recorded":c.average+"% average · "+c.lowCount+" below 75%"}</p></>:teacher ? (
              <p>
                {c.enrolledCount} enrolled · {c.totalSessions} sessions
              </p>
            ) : (
              <>
                <p>{summary(c)}</p>
                {c.percentage != null && (
                  <>
                    <progress
                      max={100}
                      value={c.percentage}
                      aria-label={c.label}
                      className={c.lowAttendance ? 'accent-rose-600' : 'accent-emerald-600'}
                    />
                    <p className={c.lowAttendance ? 'text-rose-700 dark:text-rose-300' : ''}>
                      {c.lowAttendance
                        ? 'Attend the next ' +
                          c.needed +
                          ' ' +
                          (c.needed === 1 ? 'class' : 'classes') +
                          ' to reach 75%'
                        : 'Above or at 75% · Absence margin ' + c.margin}
                    </p>
                  </>
                )}
              </>
            )}
          </button>
        ))}
      </div>
      {notice && <p role="status">{notice}</p>}
      {data && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>{data.label}</h2>
            {(teacher||head) && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    downloadAuthorizedFile(path + '/export.csv', 'attendance.csv').catch((e) =>
                      message(e.message),
                    )
                  }
                >
                  Export CSV
                </Button>
                {teacher&&<Button disabled={!roster.length} onClick={() => open(null)}>
                  Mark attendance
                </Button>}
              </div>
            )}
          </div>
          {(teacher||head) && (
            <details>
              <summary>Student summary · {roster.length}</summary>
              {roster.map((r) => (
                <div className="academic-row" key={r.studentId}>
                  <span>
                    {r.rollNumber} · {r.fullName}
                  </span>
                  <strong>{summary(r)}</strong>
                </div>
              ))}
            </details>
          )}
          <h3>Session history</h3>
          {!data.sessions.length && <p>No attendance recorded yet.</p>}
          {data.sessions.map((s) => (
            <div key={s.id} className="academic-row">
              <div>
                <strong>
                  {s.date} · {s.startTime}–{s.endTime}
                </strong>
                <p>{[s.slotLabel, s.topic].filter(Boolean).join(' · ')}</p>
              </div>
              {head?<details className="w-full"><summary>View register</summary>{s.records.map(r=><div className="academic-row" key={r.studentId}><span>{roster.find(x=>x.studentId===r.studentId)?.rollNumber??"Former enrolment"}</span>{r.status==="PRESENT"?"Present":"Absent"}</div>)}</details>:teacher ? (
                <Button variant="outline" onClick={() => open(s)}>
                  Edit session
                </Button>
              ) : (
                <strong
                  className={
                    s.status === 'PRESENT'
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-rose-700 dark:text-rose-300'
                  }
                >
                  {s.status === 'PRESENT' ? 'Present' : 'Absent'}
                </strong>
              )}
            </div>
          ))}
        </section>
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
          </DialogHeader>
          <form
            className="academic-tools"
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
            <p>{data?.label}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <label>
                Class date
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setSlot('');
                  }}
                />
              </label>
              <label>
                Start time (IST)
                <input
                  required
                  type="time"
                  value={start}
                  onChange={(e) => {
                    setStart(e.target.value);
                    setSlot('');
                  }}
                />
              </label>
              <label>
                End time (IST)
                <input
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
            {slots.data?.map((s) => (
              <Button
                type="button"
                key={s.id}
                variant="outline"
                onClick={() => {
                  setStart(s.startTime);
                  setEnd(s.endTime);
                  setSlot(s.slotLabel ?? '');
                }}
              >
                Use timetable · {s.startTime}–{s.endTime}
              </Button>
            ))}
            <label>
              Topic (optional)
              <input name="topic" maxLength={200} defaultValue={draft?.topic} />
            </label>
            <div className="flex flex-wrap gap-2">
              {(['PRESENT', 'ABSENT'] as Status[]).map((v) => (
                <Button type="button" key={v} variant="outline" onClick={() => apply(v, true)}>
                  Mark all {v.toLowerCase()}
                </Button>
              ))}
            </div>
            <label>
              Quick roll entry
              <input
                placeholder="01, 12, 103 or full roll numbers"
                value={quick}
                onChange={(e) => setQuick(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {(['PRESENT', 'ABSENT'] as Status[]).map((v) => (
                <Button
                  type="button"
                  key={v}
                  disabled={!quick}
                  variant="outline"
                  onClick={() => apply(v)}
                >
                  Set {v.toLowerCase()}
                </Button>
              ))}
            </div>
            {roster.map((r) => (
              <div key={r.studentId} className="academic-row">
                <div>
                  {r.rollNumber} · {r.fullName}
                </div>
                <div className="flex gap-2">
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
              </div>
            ))}
            {error && <p role="alert">{error}</p>}
            <div className="academic-row sticky bottom-0 bg-canvas-surface">
              <strong>
                {present} present · {absent} absent · {roster.length - present - absent} unmarked
              </strong>
              <Button type="submit" disabled={busy}>
                Submit attendance
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
