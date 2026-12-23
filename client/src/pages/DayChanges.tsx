import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Clock, Download, FileSpreadsheet, MapPin, Search, User } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { TableSkeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import './academicTools.css';

export const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
export const dayPath = '/timetables/one-day-alterations';
const actions: Record<string, string> = {
  CANCEL_CLASS: 'Cancel class',
  RESCHEDULE_SLOT: 'Reschedule class',
  SUBSTITUTE_FACULTY: 'Substitute instructor',
  SWAP_ROOM: 'Change room',
  FULL_DAY: 'Move the full day',
};

type Slot = {
  id: string;
  courseOfferingId: string;
  semesterId: string;
  slotLabel: string | null;
  code: string;
  title: string;
  section: string;
  teacher: string;
  room: string;
  startTime: string;
  endTime: string;
  canRequest: boolean;
  cancelled: boolean;
  changeId?: string;
  newDate?: string;
  actionType?: string;
};

type Change = {
  id: string;
  label: string;
  targetDate: string;
  newDate?: string;
  newRoomId?: string;
  substituteFacultyId?: string;
  newStartTime?: string;
  newEndTime?: string;
  status: string;
  reviewNote?: string;
  reason: string;
  actionType: string;
  clash: string;
};

export type DayData = {
  entries: Slot[];
  requests: Change[];
  rooms: { id: string; code: string }[];
  teachers: { id: string; name: string }[];
};

const REQUEST_BADGE: Record<string, 'warning' | 'success' | 'danger' | 'default'> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
};

export function DayChanges({ department, semester }: { department: string; semester: string }) {
  const { activeAssignment: a } = useAuth();
  const [date, setDate] = useState(() => new URLSearchParams(location.search).get('date') || todayIST());
  const [slotSearch, setSlotSearch] = useState('');
  const [chosen, choose] = useState<Slot | null | undefined>();
  const [action, setAction] = useState('RESCHEDULE_SLOT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const qc = useQueryClient();

  const hod = a?.roleCode === 'HOD';
  const teacher = a?.roleCode === 'FACULTY';
  const url =
    dayPath + '?from=' + date + '&to=' + date + (department ? '&departmentId=' + department : '');

  const query = useQuery({
    queryKey: ['day', a?.id, url],
    enabled: !!date && a?.scopeType !== 'PHD_COMMITTEE' && a?.scopeType !== 'PROJECT_PANEL',
    queryFn: async () => (await apiRequest<DayData>(url)).data,
    refetchInterval: 15000,
  });

  const data = query.data;
  const rows = useMemo(() => {
    const base = data?.entries.filter((s) => !semester || semester === s.semesterId) ?? [];
    const q = slotSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s) =>
        s.code.toLowerCase().includes(q) ||
        s.title.toLowerCase().includes(q) ||
        s.teacher.toLowerCase().includes(q) ||
        s.room.toLowerCase().includes(q) ||
        s.section.toLowerCase().includes(q)
    );
  }, [data?.entries, semester, slotSearch]);

  const formattedDate = useMemo(() => {
    if (!date) return '';
    const parsed = new Date(`${date}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return date;
    return parsed.toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, [date]);

  function open(s: Slot | null) {
    choose(s);
    setAction(s ? 'RESCHEDULE_SLOT' : 'FULL_DAY');
    setError('');
    setNotice('');
  }

  async function submit(path: string, body: object) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await apiRequest(dayPath + path, { method: 'POST', body: JSON.stringify(body) });
      choose(undefined);
      setNotice(teacher ? 'Request submitted to the HoD.' : 'Schedule updated.');
      await Promise.all(
        ['day', 'academic-calendar', 'dashboard-summary', 'slot-suggestions'].map((name) =>
          qc.invalidateQueries({ queryKey: [name] })
        )
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (a?.scopeType === 'PHD_COMMITTEE' || a?.scopeType === 'PROJECT_PANEL') return null;

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Calendar className="h-4 w-4 text-[#0F294A] dark:text-[#38BDF8]" />
              Classes by Date &amp; 1-Day Alterations
            </CardTitle>
            <CardDescription className="mt-1">
              {formattedDate ? `${formattedDate} · ` : ''}
              Temporary changes apply only to the chosen date; the weekly timetable resumes next week.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-44"
              aria-label="Schedule date"
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setNotice('');
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setDate(todayIST());
                setNotice('');
              }}
            >
              Today
            </Button>
            {hod && rows.length > 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => open(null)}
                className="bg-[#174650] hover:bg-[#103841] text-white"
              >
                Move full department day
              </Button>
            )}
            {rows.length > 0 && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadAuthorizedFile(url + '&format=csv', 'classes.csv').catch((e) =>
                      setError(e.message)
                    )
                  }
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Day CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadAuthorizedFile(url + '&format=ics', 'classes.ics').catch((e) =>
                      setError(e.message)
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  Day ICS
                </Button>
              </>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-6 space-y-4">
          {((data?.entries.length ?? 0) > 4 || slotSearch) && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                <Input
                  aria-label="Filter daily classes"
                  placeholder="Filter by course code, faculty, or room..."
                  value={slotSearch}
                  onChange={(e) => setSlotSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
              <span className="text-xs text-text-secondary tabular-nums">
                Showing {rows.length} {rows.length === 1 ? 'class' : 'classes'}
              </span>
            </div>
          )}

          {notice && (
            <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs font-medium text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
              {notice}
            </div>
          )}
          {error && chosen === undefined && (
            <div role="alert" className="rounded-md border border-rose-200 bg-rose-50/70 px-3.5 py-2 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
              {error}
            </div>
          )}

          {query.isLoading ? (
            <TableSkeleton rows={4} cols={4} />
          ) : query.isError ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-border p-5">
              <p role="alert" className="text-sm text-[#BE123C]">
                Schedule unavailable for this date.
              </p>
              <Button size="sm" variant="outline" onClick={() => query.refetch()}>
                Retry
              </Button>
            </div>
          ) : !rows.length ? (
            <div className="rounded-md border border-dashed border-border p-8 text-center space-y-1.5">
              <div className="text-sm font-medium text-text-primary">
                No active classes on {formattedDate || date}
              </div>
              <p className="text-xs text-text-muted">
                Choose another date above or clear any active department/search filters.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border bg-canvas">
              {rows.map((s) => (
                <div
                  key={s.id + (s.changeId ?? '')}
                  className={cn(
                    'flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-canvas-subtle/60',
                    s.cancelled && 'opacity-75'
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas-surface px-2 py-0.5 text-xs font-semibold tabular-nums text-text-primary">
                        <Clock className="h-3 w-3 text-text-muted" />
                        {s.startTime}–{s.endTime}
                      </span>
                      <span className="text-xs font-bold tabular-nums text-[#0F294A] dark:text-[#38BDF8]">
                        {s.code}
                      </span>
                      <Badge variant="default">Sec {s.section}</Badge>
                      {s.changeId && (
                        <Badge variant={s.cancelled ? 'danger' : 'warning'}>
                          {s.actionType === 'SUBSTITUTE_FACULTY'
                            ? 'Substitute instructor'
                            : s.cancelled
                            ? s.newDate
                              ? `Moved to ${s.newDate}`
                              : 'Cancelled'
                            : s.actionType === 'SWAP_ROOM'
                            ? 'Room changed'
                            : 'Rescheduled'}{' '}
                          · {date} only
                        </Badge>
                      )}
                    </div>
                    <div className={cn('text-sm font-medium text-text-primary', s.cancelled && 'line-through')}>
                      {s.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3.5 w-3.5 text-text-muted" />
                        {s.teacher}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-text-muted" />
                        {s.room}
                      </span>
                    </div>
                  </div>
                  {!s.changeId && (hod || s.canRequest) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => open(s)}
                      className="shrink-0"
                    >
                      {hod ? 'Change class' : 'Request 1-day alteration'}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {rows.some((s) => s.changeId) && (
            <p className="text-xs text-text-muted">
              Temporary adjustment shown above. The regular weekly timetable resumes next week.
            </p>
          )}
        </CardContent>
      </Card>

      {(teacher || hod) && (
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  {hod ? 'Department 1-Day Alteration Queue' : 'My 1-Day Alteration Requests'}
                </CardTitle>
                <CardDescription className="mt-0.5">
                  {hod
                    ? 'Review and approve or reject faculty requests for single-day class adjustments.'
                    : 'Track temporary class change requests submitted to your Head of Department.'}
                </CardDescription>
              </div>
              <Badge variant="default" className="tabular-nums">
                {data?.requests.length ?? 0} total
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-4 sm:p-6">
            {!data?.requests.length ? (
              <p className="text-xs text-text-muted py-4 text-center">
                No 1-day alteration requests recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border bg-canvas">
                {data.requests.map((r) => (
                  <div
                    className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 py-3.5"
                    key={r.id}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-text-primary">{r.label}</span>
                        <span className="text-xs text-text-muted tabular-nums">· {r.targetDate}</span>
                        <Badge variant={REQUEST_BADGE[r.status] ?? 'default'}>
                          {r.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-text-secondary">
                        {[
                          actions[r.actionType],
                          r.newDate,
                          r.newStartTime && r.newEndTime
                            ? `${r.newStartTime}–${r.newEndTime}`
                            : r.newStartTime ?? r.newEndTime,
                          data.rooms.find((x) => x.id === r.newRoomId)?.code,
                          data.teachers.find((x) => x.id === r.substituteFacultyId)?.name,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <p className="text-xs text-text-primary">{r.reason}</p>
                      {r.reviewNote && (
                        <p className="text-xs text-text-muted">HoD note: {r.reviewNote}</p>
                      )}
                      {r.clash && (
                        <p role="alert" className="text-xs font-medium text-[#BE123C]">
                          Conflict: {r.clash}
                        </p>
                      )}
                    </div>
                    {hod && r.status === 'PENDING' && (
                      <form
                        className="flex flex-wrap items-center gap-2 shrink-0"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void submit('/requests/' + r.id + '/decision', {
                            decision: (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value'),
                            reviewNote: new FormData(e.currentTarget).get('reviewNote'),
                          });
                        }}
                      >
                        <Input
                          name="reviewNote"
                          placeholder="Remarks (optional)"
                          aria-label="Review remarks"
                          maxLength={500}
                          className="w-48 h-8 text-xs"
                        />
                        <Button
                          size="sm"
                          type="submit"
                          value="APPROVE"
                          disabled={busy || !!r.clash}
                          className="bg-emerald-700 hover:bg-emerald-800 text-white"
                        >
                          Approve
                        </Button>
                        <Button size="sm" type="submit" value="REJECT" variant="outline" disabled={busy}>
                          Reject
                        </Button>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog
        open={chosen !== undefined}
        onOpenChange={(v) => {
          if (!v && !busy) choose(undefined);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>
              {chosen ? chosen.code + ' · ' + date : 'Move all department classes · ' + date}
            </DialogTitle>
          </DialogHeader>
          <form
            className="academic-tools"
            onSubmit={(e) => {
              e.preventDefault();
              const fields = Object.fromEntries(new FormData(e.currentTarget));
              void submit(hod ? '/direct' : '/request', {
                targetDate: date,
                originalEntryId: chosen?.id,
                actionType: action,
                ...fields,
              });
            }}
          >
            {chosen && (
              <label>
                Change
                <select value={action} onChange={(e) => setAction(e.target.value)}>
                  {Object.entries(actions)
                    .filter(([v]) => v !== 'FULL_DAY')
                    .map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {['RESCHEDULE_SLOT', 'FULL_DAY'].includes(action) && (
              <label>
                New date
                <input type="date" required name="newDate" defaultValue={date} />
              </label>
            )}
            {action === 'RESCHEDULE_SLOT' && (
              <div className="grid grid-cols-2 gap-3">
                <label>
                  Start
                  <input name="newStartTime" type="time" required defaultValue={chosen?.startTime} />
                </label>
                <label>
                  End
                  <input name="newEndTime" type="time" required defaultValue={chosen?.endTime} />
                </label>
              </div>
            )}
            {action === 'SWAP_ROOM' && (
              <label>
                New room
                <select name="newRoomId" required>
                  <option value="">Select room</option>
                  {data?.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {action === 'SUBSTITUTE_FACULTY' && (
              <label>
                Substitute
                <select name="substituteFacultyId" required>
                  <option value="">Select instructor</option>
                  {data?.teachers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Reason
              <textarea required name="reason" maxLength={500} />
            </label>
            {error && <p role="alert">{error}</p>}
            <Button disabled={busy} type="submit">
              {hod ? 'Apply change' : 'Submit request'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
