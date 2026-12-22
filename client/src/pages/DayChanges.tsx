import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
    <div className="academic-tools">
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>Classes by date</h2>
          <input
            className="max-w-48"
            aria-label="Schedule date"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setNotice('');
            }}
          />
        </div>
        {query.isError && (
          <p role="alert">
            Schedule unavailable. <button onClick={() => query.refetch()}>Retry</button>
          </p>
        )}
        {data && !rows.length && <p>No active classes on this date.</p>}
        {rows.map((s) => (
          <div key={s.id + s.changeId} className="academic-row">
            <div>
              <strong>
                {s.startTime}–{s.endTime} · {s.code} · {s.section}
              </strong>
              <p>
                {s.teacher} · {s.room}
              </p>
              {s.changeId && (
                <strong className="text-amber-700 dark:text-amber-300">
                  {s.actionType === 'SUBSTITUTE_FACULTY'
                    ? 'Substitute instructor'
                    : s.cancelled
                      ? s.newDate
                        ? 'Moved to ' + s.newDate
                        : 'Cancelled'
                      : s.actionType === 'SWAP_ROOM'
                        ? 'Room changed'
                        : 'Rescheduled'}{' '}
                  · {date} only
                </strong>
              )}
            </div>
            {!s.changeId && (hod || s.canRequest) && (
              <Button variant="outline" onClick={() => open(s)}>
                {hod ? 'Change class' : 'Request 1-day alteration'}
              </Button>
            )}
          </div>
        ))}
        {rows.some((s) => s.changeId) && (
          <p>Temporary adjustment · The regular weekly timetable resumes next week.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {hod && !!rows.length && <Button onClick={() => open(null)}>Move full department day</Button>}
          {rows.length > 0 &&
            ['csv', 'ics'].map((format) => (
              <Button
                key={format}
                variant="outline"
                onClick={() =>
                  downloadAuthorizedFile(url + '&format=' + format, 'classes.' + format).catch((e) =>
                    setError(e.message),
                  )
                }
              >
                Day · {format.toUpperCase()}
              </Button>
            ))}
        </div>
        {(teacher || hod) && (
          <details>
            <summary>
              {hod ? 'Department alterations' : 'My 1-day requests'} · {data?.requests.length ?? 0}
            </summary>
            {data?.requests.map((r) => (
              <div className="academic-row" key={r.id}>
                <div>
                  <strong>
                    {r.label} · {r.targetDate} · {r.status.toLowerCase()}
                  </strong>
                  <p>
                    {[
                      actions[r.actionType],
                      r.newDate,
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
                  {r.clash && <p role="alert">{r.clash}</p>}
                </div>
                {hod && r.status === 'PENDING' && (
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submit('/requests/' + r.id + '/decision', {
                        decision: (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value'),
                        reviewNote: new FormData(e.currentTarget).get('reviewNote'),
                      });
                    }}
                  >
                    <input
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
              </div>
            ))}
          </details>
        )}
        {notice && <p role="status">{notice}</p>}
        {error && chosen === undefined && <p role="alert">{error}</p>}
      </section>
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
