import { TableSkeleton } from '@/components/ui/skeleton';
import { DayChanges, todayIST } from './DayChanges';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  Clock,
  Download,
  FileSpreadsheet,
  MapPin,
  Plus,
  Printer,
  Search,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, SelectInput } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest, downloadAuthorizedFile } from '@/lib/api';
import {
  cn,
  formatConflictType,
  formatDayName,
  formatTimestamp,
} from '@/lib/utils';
import {
  ConflictType,
  PublishedTimetableResponse,
  TimetableConflict,
  TimetableDraftSummary,
  TimetableEntry,
  TimetableMetaResponse,
} from '@/types/lms';

type PageTab = 'published' | 'day-changes';

export function TimetablePage() {
  const { activeAssignment, assignments, hasPermission } = useAuth();
  const { toast } = useToast();

  const activeRole = activeAssignment?.roleCode;
  const isDean = activeRole ? activeRole === 'DEAN_ACADEMICS' : assignments.some((a) => a.roleCode === 'DEAN_ACADEMICS');
  const isHod = activeRole ? activeRole === 'HOD' : assignments.some((a) => a.roleCode === 'HOD');
  const isAdmin = activeRole ? activeRole === 'ADMIN' : assignments.some((a) => a.roleCode === 'ADMIN');
  const canSeeDayChanges = activeRole !== 'STUDENT' && activeAssignment?.scopeType !== 'PHD_COMMITTEE' && activeAssignment?.scopeType !== 'PROJECT_PANEL';

  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const requestedDate = searchParams.get('date');
  const [tab, setTab] = useState<PageTab>(() => {
    if ((requestedTab === 'day-changes' || requestedDate) && canSeeDayChanges) return 'day-changes';
    return 'published';
  });

  useEffect(() => {
    if ((requestedTab === 'day-changes' || requestedDate) && canSeeDayChanges) setTab('day-changes');
    else if (requestedTab === 'published') setTab('published');
  }, [requestedTab, requestedDate, canSeeDayChanges]);

  useEffect(() => {
    if (tab === 'day-changes' && !canSeeDayChanges) setTab('published');
  }, [tab, canSeeDayChanges]);
  const [selectedSemesterId, setFilterSemesterId] = useState<string | null>(null);
  const [filterDeptId, setFilterDeptId] = useState('');
  const [deptSearch, setDeptSearch] = useState('');
  const [showAllSchedules, setShowAllSchedules] = useState(false);
  const [showSaturday, setShowSaturday] = useState(false);

  useEffect(() => {
    setFilterDeptId('');
    setDeptSearch('');
    setShowAllSchedules(false);
  }, [activeAssignment?.id]);

  const metaQuery = useQuery({
    queryKey: ['timetable-meta', activeAssignment?.id],
    queryFn: async () => (await apiRequest<TimetableMetaResponse>('/timetables/meta')).data,
  });

  const filterSemesterId = selectedSemesterId ?? metaQuery.data?.semesters.find(s => s.isActive)?.id ?? '';

  const publishedQuery = useQuery({
    enabled: !!metaQuery.data,
    queryKey: ['timetable-published',activeAssignment?.id,filterSemesterId,filterDeptId], refetchInterval:60000,
    queryFn: async () => {
      const p = new URLSearchParams();
      if (filterSemesterId) p.set('semesterId', filterSemesterId);
      if (filterDeptId) p.set('departmentId', filterDeptId);
      const qs = p.toString();
      return (
        await apiRequest<PublishedTimetableResponse>(`/timetables/published${qs ? `?${qs}` : ''}`)
      ).data;
    },
  });

  const meta = metaQuery.data;

  const onError = (err: unknown) => {
    toast('Action failed', {
      description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      variant: 'error',
    });
  };
  const handleExport = async (format: 'csv' | 'ics') => {
    try {
      const p = new URLSearchParams({ format });
      if (filterSemesterId) p.set('semesterId', filterSemesterId);
      if (filterDeptId) p.set('departmentId', filterDeptId);
      await downloadAuthorizedFile(
        `/timetables/export?${p.toString()}`,
        `lms-nitt-timetable.${format}`
      );
      toast(`Exported ${format.toUpperCase()} schedule`, { variant: 'success' });
    } catch (err) {
      onError(err);
    }
  };

  const schedules = useMemo(() => {
    const data = publishedQuery.data;
    if (!data) return [];
    // The timetable owner can differ from the department offering a shared course.
    const grouped = new Map<string, TimetableEntry[]>();
    for (const entry of data.entries) {
      const rows = grouped.get(entry.draftId) ?? [];
      rows.push(entry);
      grouped.set(entry.draftId, rows);
    }
    const priority = ['CSE', 'ECE', 'EE'];
    const rank = (code: string) => priority.includes(code) ? priority.indexOf(code) : priority.length;
    return data.drafts.map(draft => ({ ...draft, entries: grouped.get(draft.id) ?? [] }))
      .sort((a,b) => rank(a.department.code) - rank(b.department.code)
        || a.department.code.localeCompare(b.department.code)
        || b.semester.academicYear.label.localeCompare(a.semester.academicYear.label)
        || a.semester.name.localeCompare(b.semester.name));
  }, [publishedQuery.data]);

  return (
    <div className="module-layout space-y-6">
      {/* Official Print Letterhead (Visible when printing) */}
      <div className="hidden print:flex items-center justify-between border-b-2 border-[#0B1F3A] pb-3 mb-4">
        <div className="flex items-center gap-3">
          <img
            src="/nitt-logo.jpg"
            alt="NIT Tiruchirappalli"
            className="h-12 w-12 rounded-full object-contain"
          />
          <div>
            <div className="text-base font-bold text-[#0B1F3A]">
              National Institute of Technology, Tiruchirappalli
            </div>
            <div className="text-xs text-slate-600">
              Official Weekly Timetable ·{' '}
              {(meta?.semesters.find((s) => s.id === filterSemesterId)?.name ?? 'All Semesters')}
              {filterDeptId
                ? ` · ${meta?.departments.find((d) => d.id === filterDeptId)?.code ?? ''}`
                : ''}
            </div>
          </div>
        </div>
        <div className="text-right text-[11px] tabular-nums text-slate-600">
          Printed: {formatTimestamp(new Date().toISOString())}
        </div>
      </div>

      {/* Page Header */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-sans text-2xl font-semibold tracking-tight text-text-primary">
            Timetable
          </h1>
          <p className="text-sm text-text-secondary mt-0.5">
            Sample schedule from the Timetable team. {isHod && 'Use Daily Schedule to move a full working day.'}
          </p>
        </div>

      </div>

      {/* Top Navigation Tabs */}
      <div className="module-switcher no-print flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab('published')}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
              tab === 'published'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                : 'text-text-secondary hover:bg-canvas-subtle hover:text-text-primary'
            )}
          >
            <Calendar className="h-3.5 w-3.5" />
            Weekly Timetable
          </button>

          {canSeeDayChanges && (
            <button
              type="button"
              onClick={() => setTab('day-changes')}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
                tab === 'day-changes'
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                  : 'text-text-secondary hover:bg-canvas-subtle hover:text-text-primary'
              )}
            >
              <Clock className="h-3.5 w-3.5" />
              Daily Schedule
            </button>
          )}

        </div>

      </div>
      {!((isDean || isAdmin) && tab === 'published' && !filterDeptId && !showAllSchedules && schedules.length > 1) && (
        <section aria-label="Timetable filters" className="no-print flex flex-wrap items-end justify-between gap-4 rounded-md border border-border bg-canvas-surface px-4 py-4 sm:px-5">
          {/* Global Filters */}
          <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-semibold text-text-secondary">Semester
            <SelectInput
              value={filterSemesterId}
              onChange={(e) => {
                setFilterSemesterId(e.target.value);
              }}
              className="w-full sm:max-w-60 font-normal"
            >
              <option value="">All Semesters</option>
              {(meta?.semesters ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.academicYear?.label ?? ''})
                </option>
              ))}
            </SelectInput></label>

            {(isDean || isAdmin || (meta?.departments.length ?? 0) > 1) && (
              <label className="grid gap-1.5 text-xs font-semibold text-text-secondary">Department
              <SelectInput
                aria-label="Filter timetable by department"
                value={filterDeptId}
                onChange={(e) => {
                  setFilterDeptId(e.target.value);
                  setShowAllSchedules(false);
                }}
                className="w-full sm:max-w-60 font-normal"
              >
                <option value="">{isDean || isAdmin ? 'All Departments' : 'All my departments'}</option>
                {(meta?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </SelectInput></label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {tab === 'published' && (
              <label className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSaturday}
                  onChange={(e) => setShowSaturday(e.target.checked)}
                  className="rounded border-slate-300 text-[#0B1F3A]"
                />
                <span>Include Saturday</span>
              </label>
            )}
            {(isDean || isAdmin) && tab === 'published' && (filterDeptId || showAllSchedules) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFilterDeptId('');
                  setShowAllSchedules(false);
                  setDeptSearch('');
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                All Departments
              </Button>
            )}
          </div>
        </section>
      )}

      {/* TAB 1: PUBLISHED WEEKLY SCHEDULE (PRIMARY PRIORITY) */}
      {tab === 'published' && (
        <div className="space-y-4">
          <div id="schedule-index" className="no-print flex scroll-mt-20 flex-col items-start gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div>
              <h2 className="font-sans text-lg font-semibold text-text-primary">Regular weekly schedule</h2>
              <p className="mt-1 text-xs text-text-secondary">
                {schedules.length > 1 && `${schedules.length} timetables · `}
                {publishedQuery.data && `${publishedQuery.data.entries.length} scheduled ${publishedQuery.data.entries.length === 1 ? 'session' : 'sessions'}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {!!publishedQuery.data?.entries.length && !((isDean || isAdmin) && !filterDeptId && !showAllSchedules && schedules.length > 1) && <details className="group/export relative" onBlur={e => {
                if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
              }} onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.currentTarget.open = false;
                  e.currentTarget.querySelector('summary')?.focus();
                }
              }}>
                <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-md border border-border bg-canvas-surface px-3.5 py-2 text-sm font-semibold text-text-primary hover:bg-canvas-subtle focus-visible:outline-2 group-open/export:border-[#b29559] [&::-webkit-details-marker]:hidden">
                  <Printer size={16} aria-hidden="true"/>
                  {hasPermission('timetable:export') ? 'Print & export' : 'Print options'}
                  <ChevronDown size={15} aria-hidden="true" className="ml-1 text-text-secondary group-open/export:rotate-180"/>
                </summary>
                <div className="absolute left-0 z-20 mt-2 grid w-52 rounded-md border border-border bg-canvas-surface p-1.5 shadow-lg sm:left-auto sm:right-0"
                  onClick={e => {
                    const disclosure = e.currentTarget.closest('details');
                    if (disclosure) { disclosure.open = false; disclosure.querySelector('summary')?.focus(); }
                  }}>
                  <p className="border-b border-border px-3 py-2 text-xs font-medium text-text-secondary">
                    {schedules.length > 1 ? `All ${schedules.length} timetables` : 'Current selection'}
                  </p>
                  {hasPermission('timetable:export') && <>
                    <Button variant="ghost" className="justify-start" onClick={() => handleExport('csv')}><FileSpreadsheet />Download CSV</Button>
                    <Button variant="ghost" className="justify-start" onClick={() => handleExport('ics')}><Download />Calendar file (.ics)</Button>
                  </>}
                  <Button variant="ghost" className="justify-start" onClick={() => window.print()}><Printer />Print timetable</Button>
                </div>
              </details>}
            </div>
          </div>

          {publishedQuery.isLoading ? (
            <Card>
              <TableSkeleton rows={6} cols={5} />
            </Card>
          ) : publishedQuery.isError ? (
            <Card className="p-6 flex items-center justify-between gap-3">
              <p className="text-sm text-[#BE123C]">Unable to load published timetable.</p>
              <Button size="sm" variant="outline" onClick={() => publishedQuery.refetch()}>
                Retry
              </Button>
            </Card>
          ) : !publishedQuery.data?.entries.length ? (
            <Card className="p-10 text-center">
              <CalendarDays className="mx-auto h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-base font-semibold">No published schedule entries found</h3>
              <p className="mt-1 text-xs text-text-muted">
                {activeRole === 'FACULTY'
                  ? meta?.courseOfferings.length === 0
                    ? 'No courses are assigned to your teaching profile. Contact your department if a class is missing.'
                    : 'No teaching sessions have been published for this selection.'
                        : 'Classes will appear when the Timetable team releases the schedule.'}
              </p>
            </Card>
          ) : (isDean || isAdmin) && !filterDeptId && !showAllSchedules && schedules.length > 1 ? (
            <Card>
              <CardContent className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-sans text-base font-semibold text-text-primary">
                      Select a Department Timetable
                    </h3>
                    <p className="mt-1 text-xs text-text-secondary">
                      Choose a department below to inspect its weekly timetable without scrolling across all departments.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SelectInput
                      aria-label="Filter timetable by semester"
                      value={filterSemesterId}
                      onChange={(e) => {
                        setFilterSemesterId(e.target.value);
                      }}
                      className="w-48"
                    >
                      <option value="">All Semesters</option>
                      {(meta?.semesters ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.academicYear?.label ?? ''})
                        </option>
                      ))}
                    </SelectInput>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowAllSchedules(true)}
                    >
                      View All ({schedules.length})
                    </Button>
                  </div>
                </div>

                <div className="relative max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                  <Input
                    aria-label="Search department timetables"
                    placeholder="Search by department code, name, or programme..."
                    value={deptSearch}
                    onChange={(e) => setDeptSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {Array.from(
                    schedules.reduce((map, s) => {
                      const prev = map.get(s.department.id);
                      if (prev) {
                        prev.timetables += 1;
                        prev.sessions += s.entries.length;
                      } else {
                        map.set(s.department.id, {
                          id: s.department.id,
                          code: s.department.code,
                          name: s.department.name,
                          timetables: 1,
                          sessions: s.entries.length,
                        });
                      }
                      return map;
                    }, new Map<string, { id: string; code: string; name: string; timetables: number; sessions: number }>()).values()
                  )
                    .filter((d) => {
                      const q = deptSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        d.code.toLowerCase().includes(q) ||
                        d.name.toLowerCase().includes(q)
                      );
                    })
                    .map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setFilterDeptId(d.id)}
                        className="group flex items-start justify-between gap-3 rounded-lg border border-border bg-canvas p-4 text-left transition-colors hover:border-[#ac915d] hover:bg-canvas-subtle"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <Badge variant="navy">{d.code}</Badge>
                            <span className="text-xs text-text-muted tabular-nums">
                              {d.sessions} {d.sessions === 1 ? 'session' : 'sessions'}
                              {d.timetables > 1 ? ` · ${d.timetables} timetables` : ''}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-text-primary line-clamp-1">
                            {d.name}
                          </div>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                          <Building2 className="h-3.5 w-3.5" />
                          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </button>
                    ))}
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6 print:space-y-0">
              {schedules.length > 1 && (
                <nav aria-label="Jump to timetable" className="no-print flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-sm text-text-secondary">Jump to</span>
                  {schedules.map(s => <a key={s.id} href={'#schedule-'+s.id}
                    className="rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs font-semibold text-text-primary hover:border-[#b29559]">
                    {s.department.code}{s.programme && ' · '+cohortLabel(s)}{!filterSemesterId && ' · '+s.semester.name}
                  </a>)}
                </nav>
              )}
              {schedules.map(s => (
                <section key={s.id} id={'schedule-'+s.id} aria-labelledby={'heading-'+s.id}
                  className="published-week scroll-mt-20 overflow-hidden rounded-lg border border-border bg-canvas-surface">
                  <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-[#aa7816] bg-[#d1a849] text-[#101e32] px-4 py-3.5 sm:px-6 dark:border-[#966c18] dark:bg-[#c19a42]">
                    <div className="min-w-0 flex-1 basis-80">
                      <h3 id={'heading-'+s.id} className="flex flex-col gap-1 font-sans text-base font-semibold leading-snug text-[#101e32] sm:flex-row sm:items-center sm:gap-4">
                        <span className="shrink-0 text-sm font-bold tracking-wide text-[#101e32] sm:border-r sm:border-[#101e32]/40 sm:pr-4">{s.department.code}</span>
                        {s.department.name}
                      </h3>
                      {s.programme && <p className="mt-1 break-words text-sm text-[#202838]">{cohortLabel(s)}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium tabular-nums text-[#202838]">
                      <span>{s.semester.name} · {s.semester.academicYear.label}</span>
                      <span className="border-l border-[#101e32]/40 pl-4 font-semibold text-[#101e32]">{s.entries.length} {s.entries.length === 1 ? 'session' : 'sessions'}</span>
                      {schedules.length > 1 && <a href="#schedule-index" className="no-print font-semibold underline underline-offset-4 hover:decoration-2">Back to top ↑</a>}
                    </div>
                  </header>
                  <WeeklyScheduleGrid current={!!meta?.semesters.find(s=>s.id===filterSemesterId)?.isActive} entries={s.entries} slots={meta?.slots ?? []} showSaturday={showSaturday}/>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* DEDICATED TAB: CLASSES BY DATE & 1-DAY ALTERATIONS */}
      {tab === 'day-changes' && canSeeDayChanges && (
        <DayChanges department={filterDeptId} semester={filterSemesterId} />
      )}

    </div>
  );
}

function cohortLabel(d: Pick<TimetableDraftSummary,'programme'|'batchLabel'|'section'>) {
  return d.programme ? [d.programme.code,d.batchLabel,'Section '+d.section].filter(Boolean).join(' · ') : 'Department-wide';
}

function WeeklyScheduleGrid({ current,
  entries,
  conflicts = [],
  slots,
  showSaturday,
  editable = false,
  onClickEmptySlot,
  onClickEntry,
}: {
  current: boolean; entries: TimetableEntry[];
  conflicts?: TimetableConflict[];
  slots: Array<{ label: string; startTime: string; endTime: string }>;
  showSaturday: boolean;
  editable?: boolean;
  onClickEmptySlot?: (preset: {
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    slotLabel: string;
  }) => void;
  onClickEntry?: (entry: TimetableEntry) => void;
}) {
  const [date,setDate]=useState(todayIST);
  useEffect(()=>{const timer=setInterval(()=>setDate(todayIST()),30000);return ()=>clearInterval(timer)},[]);
  const today=current?(new Date(date).getUTCDay()||7):0;
  const days = showSaturday ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];

  // Combine standard NITT slots with any custom entry time windows
  const allRows = useMemo(() => {
    const map = new Map<string, { label: string; startTime: string; endTime: string }>();
    for (const s of slots) {
      map.set(`${s.startTime}-${s.endTime}`, s);
    }
    for (const e of entries) {
      const k = `${e.startTime}-${e.endTime}`;
      if (!map.has(k)) {
        map.set(k, {
          label: e.slotLabel || 'Custom',
          startTime: e.startTime,
          endTime: e.endTime,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [slots, entries]);

  const conflictMap = useMemo(() => {
    const m = new Map<string, ConflictType[]>();
    for (const c of conflicts) {
      if (c.isResolved) continue;
      m.set(c.entryAId, [...(m.get(c.entryAId) ?? []), c.conflictType]);
      m.set(c.entryBId, [...(m.get(c.entryBId) ?? []), c.conflictType]);
    }
    return m;
  }, [conflicts]);

  return (
    <div className="bg-white dark:bg-canvas-surface rounded-md border border-slate-200 dark:border-border overflow-x-auto">
      <table className="w-full min-w-[880px] table-fixed border-collapse text-left">
        <thead>
          <tr className="border-b border-border bg-slate-50/80 dark:bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            <th className="w-36 px-3.5 py-3 border-r border-border">Time Slot</th>
            {days.map((d) => (
                <th key={d} aria-current={d===today?'date':undefined} className={'px-3 py-3 border-r border-border last:border-r-0 '+(d===today?'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-100':'')}>
                {formatDayName(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {allRows.map((slot) => (
            <tr key={`${slot.startTime}-${slot.endTime}`} className="align-top">
              <td className="px-3.5 py-3 border-r border-border bg-slate-50 dark:bg-canvas whitespace-nowrap">
                <div className="text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                  {slot.label}
                </div>
                <div className="mt-0.5 flex items-center gap-1 tabular-nums text-[11px] text-text-muted tabular-nums">
                  <Clock className="h-3 w-3" />
                  {slot.startTime}–{slot.endTime}
                </div>
              </td>
              {days.map((d) => {
                const cellEntries = entries.filter(
                  (e) =>
                    e.dayOfWeek === d &&
                    e.startTime === slot.startTime &&
                    e.endTime === slot.endTime
                );

                return (
                  <td
                    key={d}
                    className={'p-2 border-r border-border last:border-r-0 min-w-[145px] '+(d===today?'bg-teal-50/60 dark:bg-teal-950/25':'')}
                  >
                    {cellEntries.length > 0 ? (
                      <div className="space-y-1.5">
                        {cellEntries.map((entry) => {
                          const clashes = conflictMap.get(entry.id) ?? [];
                          const hasClash = clashes.length > 0;
                          const Cell = editable ? 'button' : 'div';
                          return (
                            <Cell
                              key={entry.id}
                              type={editable ? 'button' : undefined}
                              aria-label={editable ? `Edit ${entry.courseOffering.course.code}, ${formatDayName(d)} ${slot.startTime}, ${entry.room.code}. ${clashes.map(formatConflictType).join(', ')}` : undefined}
                              onClick={editable ? () => onClickEntry?.(entry) : undefined}
                              className={cn(
                                'w-full text-left rounded-sm border-l-2 px-2.5 py-2 text-sm',
                                editable && 'cursor-pointer hover:shadow-sm',
                                hasClash
                                  ? 'ring-2 ring-rose-500/70 bg-rose-50/80 border-rose-300 border-l-rose-600 text-rose-950 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-100'
                                  : 'border-l-[#b29559] bg-canvas-subtle text-text-primary'
                              )}
                            >
                              <span className="flex flex-wrap items-center justify-between gap-1">
                                <span className="tabular-nums font-semibold text-[12px]">
                                  {entry.courseOffering.course.code}
                                </span>
                                <span className="inline-flex items-center gap-1 tabular-nums text-[10px] font-medium">
                                  <MapPin className="h-2.5 w-2.5" />
                                  {entry.room.code}
                                </span>
                              </span>
                              <span className="block mt-1 leading-snug">
                                {entry.courseOffering.course.title}
                              </span>
                              <span className="block mt-1 text-xs text-text-secondary">
                                {entry.faculty.user.fullName}
                              </span>
                              {hasClash && (
                                <span className="mt-1.5 flex flex-wrap gap-1">
                                  {Array.from(new Set(clashes)).map((ct) => (
                                    <span
                                      key={ct}
                                      className="inline-flex items-center gap-0.5 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                                    >
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      {formatConflictType(ct)}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </Cell>
                          );
                        })}
                      </div>
                    ) : editable ? (
                      <button
                        type="button"
                        aria-label={`Add class on ${formatDayName(d)} at ${slot.startTime}`}
                        onClick={() =>
                          onClickEmptySlot?.({
                            dayOfWeek: d,
                            startTime: slot.startTime,
                            endTime: slot.endTime,
                            slotLabel: slot.label,
                          })
                        }
                        className="flex h-16 w-full items-center justify-center rounded-lg border border-dashed border-transparent text-[11px] text-transparent hover:border-slate-300 hover:bg-slate-50/80 hover:text-text-muted focus-visible:text-text-primary focus-visible:border-current dark:hover:border-slate-700 dark:hover:bg-canvas-subtle/40 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Add
                      </button>
                    ) : (
                      <div className="h-14" />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
