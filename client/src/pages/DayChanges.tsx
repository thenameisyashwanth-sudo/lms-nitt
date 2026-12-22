import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { ChevronDown, Download } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Input, SelectInput } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import './academicTools.css';
export const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
export const formatDay = (d: string) =>
  new Date(d).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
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
const alertText = 'text-sm font-medium text-[#BE123C] dark:text-[#FDA4AF]';
const fieldLabel = 'grid gap-1.5 text-xs font-semibold text-text-secondary';
const statusBadge: Record<string, 'warning' | 'success' | 'danger'> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
};
export function DayChanges({ department, semester }: { department: string; semester: string }) {
  const { activeAssignment: a } = useAuth();
  const [date, setDate] = useState(() => new URLSearchParams(location.search).get('date') || todayIST());
  const [chosen, choose] = useState<Slot | null | undefined>();
  const [action, setAction] = useState('RESCHEDULE_SLOT');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const qc = useQueryClient();
  const hod = a?.roleCode === 'HOD',
    teacher = a?.roleCode === 'FACULTY';
  const url =
    dayPath + '?from=' + date + '&to=' + date + (department ? '&departmentId=' + department : '');
  const query = useQuery({
    queryKey: ['day', a?.id, url],
    enabled: !!date && a?.scopeType !== 'PHD_COMMITTEE' && a?.scopeType !== 'PROJECT_PANEL',
    queryFn: async () => (await apiRequest<DayData>(url)).data,
    refetchInterval: 15000,
  });
  const data = query.data;
  const rows = data?.entries.filter((s) => !semester || semester === s.semesterId) ?? [];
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
          qc.invalidateQueries({ queryKey: [name] }),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (a?.scopeType === 'PHD_COMMITTEE' || a?.scopeType === 'PROJECT_PANEL') return null;
  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <h2 className="text-base font-semibold">Classes by date</h2>
            {date && <p className="mt-1 text-[13px] text-text-muted">{formatDay(date)}</p>}
          </div>
          <Input
            className="w-full sm:w-44"
            aria-label="Schedule date"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setNotice('');
            }}
          />
        </CardHeader>
        {query.isLoading && (
          <div className="p-4 sm:p-5">
            <Skeleton className="h-16" />
          </div>
        )}
        {query.isError && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
            <p role="alert" className={alertText}>
              Schedule unavailable.
            </p>
            <Button variant="outline" size="sm" onClick={() => query.refetch()}>
              Retry
            </Button>
          </div>
        )}
        {data && !rows.length && (
          <p className="px-5 py-8 text-center text-sm text-text-secondary">No active classes on this date.</p>
        )}
        <ul className="divide-y divide-border empty:hidden">
          {rows.map((s) => (
            <li key={s.id + s.changeId} className="att-row">
              <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1 sm:flex-row sm:gap-5">
                <span className="shrink-0 text-sm font-semibold text-[#0F294A] sm:w-24 dark:text-[#38BDF8]">
                  {s.startTime}–{s.endTime}
                </span>
                <div className="min-w-0">
                  <p className={'text-sm font-semibold' + (s.cancelled ? ' line-through decoration-text-muted' : '')}>
                    {s.code} · {s.title} · Section {s.section}
                  </p>
                  <p className="mt-0.5 text-sm text-text-secondary">
                    {s.teacher} · {s.room}
                  </p>
                  {s.changeId && (
                    <Badge variant="warning" className="mt-2">
                      {s.actionType === 'SUBSTITUTE_FACULTY'
                        ? 'Substitute instructor'
                        : s.cancelled
                          ? s.newDate
                            ? 'Moved to ' + formatDay(s.newDate)
                            : 'Cancelled'
                          : s.actionType === 'SWAP_ROOM'
                            ? 'Room changed'
                            : 'Rescheduled'}{' '}
                      · {formatDay(date)} only
                    </Badge>
                  )}
                </div>
              </div>
              {!s.changeId && (hod || s.canRequest) && (
                <Button variant="outline" size="sm" onClick={() => open(s)}>
                  {hod ? 'Change class' : 'Request 1-day alteration'}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-canvas px-4 py-3 sm:px-5">
            <div className="flex flex-wrap gap-2">
              {['csv', 'ics'].map((format) => (
                <Button
                  key={format}
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    downloadAuthorizedFile(url + '&format=' + format, 'classes.' + format).catch((e) =>
                      setError(e.message),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  Day · {format.toUpperCase()}
                </Button>
              ))}
            </div>
            {hod && (
              <Button size="sm" onClick={() => open(null)}>
                Move full department day
              </Button>
            )}
            {rows.some((s) => s.changeId) && (
              <p className="w-full text-xs text-text-secondary">
                Temporary adjustment · The regular weekly timetable resumes next week.
              </p>
            )}
          </div>
        )}
        {(teacher || hod) && (
          <details className="att-details border-t border-border">
            <summary className="px-4 py-4 sm:px-5">
              {hod ? 'Department alterations' : 'My 1-day requests'} · {data?.requests.length ?? 0}
              <ChevronDown aria-hidden="true" />
            </summary>
            {data && !data.requests.length && (
              <p className="border-t border-border px-5 py-6 text-center text-sm text-text-secondary">
                No 1-day alterations to show.
              </p>
            )}
            <ul className="divide-y divide-border border-t border-border empty:hidden">
              {data?.requests.map((r) => (
                <li className="att-row items-start" key={r.id}>
                  <div className="min-w-0 flex-1 basis-64 space-y-1 text-sm text-text-secondary">
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-text-primary">
                      {r.label} · {formatDay(r.targetDate)}
                      <Badge variant={statusBadge[r.status] ?? 'default'} className="capitalize">
                        {r.status.toLowerCase()}
                      </Badge>
                    </p>
                    <p>
                      {[
                        actions[r.actionType],
                        r.newDate && formatDay(r.newDate),
                        r.newStartTime,
                        r.newEndTime,
                        data.rooms.find((x) => x.id === r.newRoomId)?.code,
                        data.teachers.find((x) => x.id === r.substituteFacultyId)?.name,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <p>{r.reason}</p>
                    {r.reviewNote && <p>HoD · {r.reviewNote}</p>}
                    {r.clash && (
                      <p role="alert" className={alertText}>
                        {r.clash}
                      </p>
                    )}
                  </div>
                  {hod && r.status === 'PENDING' && (
                    <form
                      className="flex w-full flex-wrap gap-2 md:w-[26rem] md:flex-nowrap"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submit('/requests/' + r.id + '/decision', {
                          decision: (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value'),
                          reviewNote: new FormData(e.currentTarget).get('reviewNote'),
                        });
                      }}
                    >
                      <Input
                        className="h-9 min-w-0 flex-1 basis-full md:basis-0"
                        name="reviewNote"
                        placeholder="Remarks (optional)"
                        aria-label="Review remarks"
                        maxLength={500}
                      />
                      <Button type="submit" value="APPROVE" disabled={busy || !!r.clash}>
                        Approve
                      </Button>
                      <Button type="submit" value="REJECT" variant="outline" disabled={busy}>
                        Reject
                      </Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
        {notice && (
          <p role="status" className="border-t border-border px-4 py-3 text-sm font-medium sm:px-5">
            {notice}
          </p>
        )}
        {error && chosen === undefined && (
          <p role="alert" className={alertText + ' border-t border-border px-4 py-3 sm:px-5'}>
            {error}
          </p>
        )}
      </Card>
      <Dialog
        open={chosen !== undefined}
        onOpenChange={(v) => {
          if (!v && !busy) choose(undefined);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>
              {chosen ? chosen.code + ' · ' + formatDay(date) : 'Move all department classes · ' + formatDay(date)}
            </DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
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
              <label className={fieldLabel}>
                Change
                <SelectInput value={action} onChange={(e) => setAction(e.target.value)}>
                  {Object.entries(actions)
                    .filter(([v]) => v !== 'FULL_DAY')
                    .map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                </SelectInput>
              </label>
            )}
            {['RESCHEDULE_SLOT', 'FULL_DAY'].includes(action) && (
              <label className={fieldLabel}>
                New date
                <Input type="date" required name="newDate" defaultValue={date} />
              </label>
            )}
            {action === 'RESCHEDULE_SLOT' && (
              <div className="grid grid-cols-2 gap-3">
                <label className={fieldLabel}>
                  Start
                  <Input name="newStartTime" type="time" required defaultValue={chosen?.startTime} />
                </label>
                <label className={fieldLabel}>
                  End
                  <Input name="newEndTime" type="time" required defaultValue={chosen?.endTime} />
                </label>
              </div>
            )}
            {action === 'SWAP_ROOM' && (
              <label className={fieldLabel}>
                New room
                <SelectInput name="newRoomId" required>
                  <option value="">Select room</option>
                  {data?.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code}
                    </option>
                  ))}
                </SelectInput>
              </label>
            )}
            {action === 'SUBSTITUTE_FACULTY' && (
              <label className={fieldLabel}>
                Substitute
                <SelectInput name="substituteFacultyId" required>
                  <option value="">Select instructor</option>
                  {data?.teachers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </SelectInput>
              </label>
            )}
            <label className={fieldLabel}>
              Reason
              <textarea
                className="w-full rounded-lg border border-border bg-canvas-surface px-3 py-2 text-sm font-normal text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F294A]/50 dark:focus-visible:ring-[#38BDF8]/70"
                rows={3}
                required name="reason" maxLength={500} />
            </label>
            {error && <p role="alert" className={alertText}>{error}</p>}
            <Button className="w-full sm:w-auto" disabled={busy} type="submit">
              {hod ? 'Apply change' : 'Submit request'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
