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
  targetDate?: string;
  newDate?: string;
  actionType?: string;
};


export type DayData = {
  entries: Slot[];
};


export function DayChanges({ department, semester }: { department: string; semester: string }) {
  const { activeAssignment: a } = useAuth();
  const [date, setDate] = useState(() => new URLSearchParams(location.search).get('date') || todayIST());
  const [slotSearch, setSlotSearch] = useState('');
  const [moving,setMoving]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const qc = useQueryClient();

  const hod = a?.roleCode === 'HOD';
  const url =
    dayPath + '?from=' + date + '&to=' + date + (department ? '&departmentId=' + department : '') + (semester ? '&semesterId=' + encodeURIComponent(semester) : '');
  const exportUrl = url
    + (slotSearch.trim() ? '&search=' + encodeURIComponent(slotSearch.trim()) : '');
  const query = useQuery({
    queryKey: ['day', a?.id, url],
    enabled: !!date && a?.scopeType !== 'PHD_COMMITTEE' && a?.scopeType !== 'PROJECT_PANEL',
    queryFn: async () => (await apiRequest<DayData>(url)).data,
    refetchInterval: 15000,
  });

  const data = query.data;
  // A full-day move acts on the original published slots, never on search results.
  const canMoveDay = hod && query.isSuccess && data?.entries.some(
    s => !s.changeId && !s.cancelled && (!semester || semester === s.semesterId)
  );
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

  function open() {
    setMoving(true);
    setError('');
    setNotice('');
  }

  async function submit(path: string, body: object) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await apiRequest(dayPath + path, { method: 'POST', body: JSON.stringify(body) });
      setMoving(false);
      setNotice('Working day moved.');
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
              Daily schedule
            </CardTitle>
            <CardDescription className="mt-1">
              {formattedDate ? `${formattedDate} · ` : ''}
              Includes working-day moves for this date.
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
            {canMoveDay && (
              <Button
                type="button"
                size="sm"
                onClick={() => open()}
                className="bg-[#174650] hover:bg-[#103841] text-white"
              >
                Move full department day
              </Button>
            )}
            {rows.some(row => !row.cancelled) && (
              <details className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
                <summary className="cursor-pointer rounded-lg border border-border px-3 py-2 text-sm font-semibold">Export schedule</summary>
                <div className="absolute right-0 z-20 mt-2 grid min-w-48 gap-2 rounded-xl border border-border bg-canvas-surface p-2 shadow-lg">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadAuthorizedFile(exportUrl + '&format=csv', 'classes.csv').catch((e) =>
                      setError(e.message)
                    )
                  }
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Download CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadAuthorizedFile(exportUrl + '&format=ics', 'classes.ics').catch((e) =>
                      setError(e.message)
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  Add to calendar
                </Button>
                </div>
              </details>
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
                  maxLength={150} value={slotSearch}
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
          {error && !moving && (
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
                          {s.cancelled ? `Moved to ${s.newDate}` : `Moved from ${s.targetDate}`}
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
                </div>
              ))}
            </div>
          )}

          {rows.some((s) => s.changeId) && (
            <p className="text-xs text-text-muted">
              This move does not change the recurring weekly timetable.
            </p>
          )}
        </CardContent>
      </Card>


      <Dialog
        open={moving && hod}
        onOpenChange={(v) => {
          if (!v && !busy) setMoving(false);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>
              Move all department classes on {date}
            </DialogTitle>
          </DialogHeader>
          <form
            className="academic-tools"
            onSubmit={(e) => {
              e.preventDefault();
              const fields = Object.fromEntries(new FormData(e.currentTarget));
              if (fields.newDate === date) {
                setError('Choose a different date for the working day.');
                return;
              }
              void submit('/direct', {targetDate:date,actionType:'FULL_DAY',
                ...fields,
              });
            }}
          >
            <p className="text-sm text-text-secondary">
              All regularly scheduled classes in your department will move, including classes hidden by filters.
            </p>
            <label>
                New date
              <input type="date" required name="newDate" />
              </label>
            <label>
              Reason
              <textarea required name="reason" maxLength={500} />
            </label>
            {error && <p role="alert">{error}</p>}
            <Button disabled={busy} type="submit">
              Move working day
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
