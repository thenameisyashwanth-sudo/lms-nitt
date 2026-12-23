import { DayIllustration, resolveDayIllustration } from './CalendarArt';
import { CalendarRequests } from './CalendarRequests';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  MapPin,
  Plus,
  Printer,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn, getProjectsModuleLabel } from '@/lib/utils';
import './calendar.css';

const alertText = 'text-sm font-medium text-[#BE123C] dark:text-[#FDA4AF]';
const fieldLabel = 'grid content-start gap-1.5 text-xs font-semibold text-text-secondary';

const labels = {
  SEMESTER_DATE: 'Semester',
  EXAM_WINDOW: 'Exams',
  PG_REVIEW: 'PG reviews',
  BTP_HONOURS_REVIEW: 'BTP & Honours',
  CR_MEETING: 'CR meetings',
  MARKS_RESULTS: 'Results',
  PHD_MILESTONE: 'Ph.D.',
  GOVT_HOLIDAY: 'Holidays',
  INSTITUTE_EVENT: 'Institute',
};

type Category = keyof typeof labels;
const categories = Object.keys(labels) as Category[];

const audiences: Record<string, string> = {
  ALL: 'Everyone',
  STUDENTS_ALL: 'All students',
  UG: 'UG',
  PG: 'PG',
  PHD: 'Ph.D.',
  FACULTY: 'Faculty',
  FACULTY_AND_HOD: 'Faculty and HoDs',
};

type Item = {
  id: string;
  title: string;
  category: Category;
  startDate: string;
  endDate: string;
  isAllDay: boolean;
  startTime?: string;
  endTime?: string;
  description: string;
  location: string;
  audience: string;
  departmentId?: string;
  departmentCode?: string;
  semesterId?: string;
  source: string;
  linkTo?: string;
  reference?: string;
  canEdit: boolean;
};

type Data = {
  items: Item[];
  departments: { id: string; code: string; name: string }[];
  semesters: { id: string; name: string }[];
  canManage: boolean;
  canSync: boolean;
  institute: boolean;
  context: string;
  departmentId?: string;
};

const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const shift = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
const format = (d: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  new Date(d).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });

/** Holidays first, then the shortest events, so a long vacation never hides a review or a holiday. */
const byPriority = (a: Item, b: Item) =>
  Number(b.category === 'GOVT_HOLIDAY') - Number(a.category === 'GOVT_HOLIDAY') ||
  Date.parse(a.endDate) - Date.parse(a.startDate) - (Date.parse(b.endDate) - Date.parse(b.startDate)) ||
  a.startDate.localeCompare(b.startDate);

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const semesterMonthsFrom = (baseFirst: string) => {
  const y = Number(baseFirst.slice(0, 4));
  const m = Number(baseFirst.slice(5, 7)) - 1;
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(y, m + i, 1));
    return d.toISOString().slice(0, 7);
  });
};
const daysInMonth = (ym: string) => {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** Live milestones carry a status code such as SCHEDULED as their description. */
const readable = (text: string) =>
  /^[A-Z_]+$/.test(text) ? (text[0] + text.slice(1).toLowerCase()).replaceAll('_', ' ') : text;

function period(e: Item) {
  return (
    format(e.startDate) +
    (e.startDate !== e.endDate ? ' – ' + format(e.endDate) : '') +
    (e.startTime ? ' · ' + e.startTime + (e.endTime ? '–' + e.endTime : '') + ' IST' : '')
  );
}

export default function AcademicCalendarPage() {
  const { activeAssignment, user } = useAuth();
  const qc = useQueryClient();
  const hod = activeAssignment?.roleCode === 'HOD';
  const dean = activeAssignment?.roleCode === 'DEAN_ACADEMICS';
  const admin = activeAssignment?.roleCode === 'ADMIN';

  const [remove, setRemove] = useState(false);
  const [today, setToday] = useState(todayIST);
  const [selected, select] = useState(today);
  const [view, setView] = useState('Month');
  const [category, setCategory] = useState('');
  const [department, setDepartment] = useState('');
  const [source, setSource] = useState('');
  const [search, setSearch] = useState('');
  const [editor, edit] = useState<Item | null | undefined>();
  const [timed, setTimed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [focus, setFocus] = useState('');

  useEffect(() => {
    const timer = setInterval(() => setToday(todayIST()), 30000);
    return () => clearInterval(timer);
  }, []);

  const first = selected.slice(0, 7) + '-01';
  const date = new Date(first);
  const month = (delta: number) =>
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + delta, 1)).toISOString().slice(0, 10);
  const last = shift(month(1), -1);
  const year = Number(first.slice(0, 4));

  const params = new URLSearchParams({ from: first, to: last });
  if (department) params.set('departmentId', department);
  if (category) params.set('category', category);
  if (source) params.set('source', source);
  if (search.trim()) params.set('search', search.trim());

  const queryRangeTo = view === 'Full semester' ? shift(first, 190) : shift(last, 90);
  const query = useQuery({
    queryKey: ['academic-calendar', user?.id, activeAssignment?.id, first, view === 'Full semester' ? 'sem' : 'std'],
    queryFn: async () =>
      (await apiRequest<Data>('/calendar?from=' + first + '&to=' + queryRangeTo)).data,
    refetchInterval: 30000,
  });

  const data = query.data;
  const matching = (data?.items ?? []).filter(
    (e) =>
      (!source || e.source === source) &&
      (!department || !e.departmentId || department === e.departmentId) &&
      [e.title, e.description, e.location].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  );
  const filtered = matching.filter((e) => !category || e.category === category);
  const events = view === 'Full semester' ? filtered : filtered.filter((e) => e.startDate <= last);
  const monthEvents = matching.filter((e) => e.startDate <= last);
  const onDay = (d: string) => events.filter((e) => e.startDate <= d && e.endDate >= d);
  const dayItems = onDay(selected).sort((a, b) => Number(b.id === focus) - Number(a.id === focus));
  const upcoming = filtered.filter((e) => e.endDate >= today).slice(0, 6);

  const offset = (date.getUTCDay() + 6) % 7;
  const days = Array.from({ length: Math.ceil((offset + Number(last.slice(-2))) / 7) * 7 }, (_, i) =>
    shift(first, i - offset),
  );

  const nextHoliday = (data?.items ?? [])
    .filter((e) => e.category === 'GOVT_HOLIDAY' && e.endDate >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const nextAssessment = (data?.items ?? [])
    .filter(
      (e) =>
        ['EXAM_WINDOW', 'PG_REVIEW', 'BTP_HONOURS_REVIEW', 'PHD_MILESTONE'].includes(e.category) &&
        e.endDate >= today,
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const semesterMonths = semesterMonthsFrom(first);

  function open(item: Item | null) {
    setRemove(false);
    edit(item);
    setTimed(!!item && !item.isAllDay);
    setError('');
  }

  function choose(day: string, id = '') {
    select(day);
    setFocus(id);
  }

  async function change(path: string, method: string, body?: object) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<{ total?: number; syncedFrom?: string; startDate?: string }>(
        '/calendar' + path,
        { method, body: body ? JSON.stringify(body) : undefined },
      );
      edit(undefined);
      if (result.data.startDate) choose(result.data.startDate);
      setNotice(
        result.data.syncedFrom
          ? String(result.data.total) +
              ' holidays · ' +
              (result.data.syncedFrom === 'LIVE_API' ? 'Online feed' : 'Saved reference dates')
          : 'Calendar updated',
      );
      if (hod) {
        setNotice('Request sent to the Dean');
        await qc.invalidateQueries({ queryKey: ['calendar-requests'] });
      }
      await query.refetch();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function details(e: Item) {
    const metaParts = [
      e.departmentCode,
      e.source !== 'LIVE' && audiences[e.audience],
      data?.semesters.find((s) => s.id === e.semesterId)?.name,
    ].filter(Boolean);

    return (
      <article key={e.id} data-cat={e.category} className="cal-detail space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="cal-badge">
            <span className="cal-dot" aria-hidden="true" />
            {labels[e.category]}
          </span>
          <span className="text-xs text-text-muted">
            {e.source === 'LIVE' ? 'Live LMS' : e.reference ? 'Official schedule' : 'Institutional'}
          </span>
        </div>

        <h3 className="text-[15px] font-semibold leading-snug text-text-primary">{e.title}</h3>

        <div className="space-y-1 text-xs text-text-secondary">
          <p className="flex items-center gap-1.5 font-medium text-text-primary">
            <Clock className="size-3.5 shrink-0 opacity-75" />
            <span>{period(e)}</span>
          </p>
          {e.location && (
            <p className="flex items-center gap-1.5">
              <MapPin className="size-3.5 shrink-0 opacity-75" />
              <span>{e.location}</span>
            </p>
          )}
          {metaParts.length > 0 && <p className="text-text-muted">{metaParts.join(' · ')}</p>}
        </div>

        {e.description && <p className="text-[13px] leading-relaxed text-text-secondary">{readable(e.description)}</p>}

        {(e.linkTo ||
          e.reference ||
          e.canEdit ||
          (hod &&
            e.departmentId === data?.departmentId &&
            e.source === 'CALENDAR' &&
            !e.reference &&
            e.category !== 'GOVT_HOLIDAY')) && (
          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold">
            {e.linkTo && (
              <Link
                to={e.linkTo}
                className="inline-flex items-center gap-1 text-[var(--ink)] hover:underline"
              >
                Open{' '}
                {e.linkTo === '/assessments'
                  ? 'assessments'
                  : getProjectsModuleLabel(activeAssignment, user?.programme?.level)}
                <ExternalLink className="size-3" />
              </Link>
            )}
            {e.reference && (
              <a
                href={e.reference}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--ink)] hover:underline"
              >
                Official notice
                <ExternalLink className="size-3" />
              </a>
            )}
            {hod &&
              e.departmentId === data?.departmentId &&
              e.source === 'CALENDAR' &&
              !e.reference &&
              e.category !== 'GOVT_HOLIDAY' && (
                <>
                  <button
                    type="button"
                    className="text-[#0F294A] hover:underline dark:text-[#38BDF8]"
                    onClick={() => open(e)}
                  >
                    Request edit
                  </button>
                  <button
                    type="button"
                    className="text-[#BE123C] hover:underline dark:text-[#FDA4AF]"
                    onClick={() => {
                      open(e);
                      setRemove(true);
                    }}
                  >
                    Request removal
                  </button>
                </>
              )}
            {e.canEdit && (
              <>
                <button
                  type="button"
                  className="text-[#0F294A] hover:underline dark:text-[#38BDF8]"
                  onClick={() => open(e)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="text-[#BE123C] hover:underline dark:text-[#FDA4AF]"
                  onClick={() => {
                    if (confirm('Delete ' + e.title + '?')) void change('/' + e.id, 'DELETE');
                  }}
                >
                  Delete
                </button>
              </>
            )}
          </div>
        )}
      </article>
    );
  }

  const filters = !!(category || source || department || search);
  const views = ['Month', 'Full semester', 'List', 'Academic windows'];
  const visible =
    view === 'List'
      ? events
      : events.filter(
          (e) =>
            e.startDate !== e.endDate ||
            ['EXAM_WINDOW', 'PG_REVIEW', 'BTP_HONOURS_REVIEW', 'SEMESTER_DATE'].includes(e.category),
        );
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => i);
  const semesterPrint = view === 'Full semester';
  const printCell = (date: string) => (
    <td key={date}>
      <strong>{semesterPrint ? DAY_SHORT[new Date(date).getUTCDay()] : Number(date.slice(-2))}</strong>
      {onDay(date).sort(byPriority).map(event => (
        <span key={event.id} data-cat={event.category}>{event.title}</span>
      ))}
    </td>
  );

  return (
    <div className="academic-cal space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="workspace-title">Academic Calendar</h1>
            {data?.context && <Badge variant="navy">{data.context}</Badge>}
          </div>
          <p className="mt-1 text-sm text-text-secondary">
            Semester dates, examinations, reviews and holidays · India Standard Time
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            className="px-2.5 sm:px-4"
            onClick={() =>
              downloadAuthorizedFile('/calendar/export.ics?' + params, 'academic-calendar.ics').catch(
                (e) => setError(e.message),
              )
            }
          >
            <Download className="h-4 w-4" />
            Export .ics
          </Button>
          <Button type="button" variant="ghost" className="px-2.5 sm:px-4" disabled={!data || query.isError} onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print / PDF
          </Button>
          {data?.canSync && [2026, 2027].includes(year) && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => change('/sync-holidays', 'POST', { year })}
            >
              <RefreshCw className="h-4 w-4" />
              Sync holidays
            </Button>
          )}
          {(data?.canManage || hod) && (
            <Button type="button" className="sm:ml-1" onClick={() => open(null)}>
              <Plus className="h-4 w-4" />
              {hod ? 'Request change' : admin ? 'Add holiday' : 'Add event'}
            </Button>
          )}
        </div>
      </header>

      <dl className="no-print grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
        <div className="bg-canvas-surface px-4 py-4 sm:px-5">
          <dt className="text-xs text-text-secondary">Today · IST</dt>
          <dd className="mt-1 text-lg font-semibold leading-snug text-text-primary">
            {format(today, { weekday: 'short', day: 'numeric', month: 'short' })}
          </dd>
          <p className="mt-0.5 text-xs text-text-muted">
            {data?.semesters[0]?.name ?? 'Active academic session'}
          </p>
        </div>
        <div className="bg-canvas-surface px-4 py-4 sm:px-5">
          <dt className="text-xs text-text-secondary">Events in {MONTH_SHORT[Number(first.slice(5, 7)) - 1]}</dt>
          <dd className="mt-1 text-2xl font-semibold leading-none text-text-primary">
            {data ? monthEvents.length : '—'}
          </dd>
          <p className="mt-1 text-xs text-text-muted">
            {data ? upcoming.length + ' upcoming in next 90 days' : 'Loading…'}
          </p>
        </div>
        <div data-cat="GOVT_HOLIDAY" className="bg-canvas-surface px-4 py-4 sm:px-5">
          <dt className="flex items-center gap-2 text-xs text-text-secondary">
            <span className="cal-dot" aria-hidden="true" />
            Next holiday
          </dt>
          <dd className="mt-1 text-base font-semibold leading-snug text-text-primary">
            {nextHoliday ? format(nextHoliday.startDate) : 'None scheduled'}
          </dd>
          <p className="mt-0.5 truncate text-xs text-text-muted" title={nextHoliday?.title}>
            {nextHoliday?.title ?? 'No upcoming holiday in range'}
          </p>
        </div>
        <div data-cat="EXAM_WINDOW" className="bg-canvas-surface px-4 py-4 sm:px-5">
          <dt className="flex items-center gap-2 text-xs text-text-secondary">
            <span className="cal-dot" aria-hidden="true" />
            Next exam / review
          </dt>
          <dd className="mt-1 text-base font-semibold leading-snug text-text-primary">
            {nextAssessment ? format(nextAssessment.startDate) : 'None scheduled'}
          </dd>
          <p className="mt-0.5 truncate text-xs text-text-muted" title={nextAssessment?.title}>
            {nextAssessment?.title ?? 'No upcoming exam or review'}
          </p>
        </div>
      </dl>

      {data && (hod || dean) && (
        <CalendarRequests
          scope={activeAssignment!.id}
          dean={dean}
          departments={data.departments}
          terms={data.semesters}
          refresh={() => query.refetch()}
        />
      )}

      <div className="calendar-print" data-semester={semesterPrint}>
        <p>National Institute of Technology, Tiruchirappalli · Academic Calendar</p>
        <h2>
          {format(first, { month: 'long', year: 'numeric' })}
          {semesterPrint && ' – ' + format(month(5), { month: 'long', year: 'numeric' })} · {data?.context}
        </h2>
        {view === 'Month' ? (
          <table>
            <thead><tr>{[...DAY_SHORT.slice(1), DAY_SHORT[0]].map(day => <th key={day}>{day}</th>)}</tr></thead>
            <tbody>{weeks.map(w => (
              <tr key={w}>{days.slice(w * 7, w * 7 + 7).map(date =>
                date < first || date > last ? <td key={date} /> : printCell(date)
              )}</tr>
            ))}</tbody>
          </table>
        ) : semesterPrint ? (
          <table>
            <thead><tr><th>Day</th>{semesterMonths.map(ym => (
              <th key={ym}>{format(ym + '-01', { month: 'short', year: 'numeric' })}</th>
            ))}</tr></thead>
            <tbody>{Array.from({length: 31}, (_, i) => (
              <tr key={i}>
                <th>{i + 1}</th>
                {semesterMonths.map(ym => i >= daysInMonth(ym)
                  ? <td key={ym} />
                  : printCell(ym + '-' + String(i + 1).padStart(2, '0')))}
              </tr>
            ))}</tbody>
          </table>
        ) : visible.map(details)}
      </div>

      {query.isError && (
        <Card className="no-print flex flex-wrap items-center justify-between gap-3 border-rose-200 p-5 dark:border-rose-900">
          <p role="alert" className={alertText}>
            Unable to load academic calendar.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => query.refetch()}>
            Retry
          </Button>
        </Card>
      )}

      {(notice || error) && editor === undefined && (
        <p
          role="status"
          className={cn(
            'no-print rounded-lg border border-border border-l-4 bg-canvas-surface px-4 py-3 text-sm font-medium',
            error ? 'border-l-[#BE123C] text-[#BE123C] dark:text-[#FDA4AF]' : 'border-l-[#b29559]',
          )}
        >
          {error || notice}
        </p>
      )}

      <div className="cal-layout no-print" data-wide={view === 'Full semester'}>
        <Card className="self-start overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Previous month"
                onClick={() => choose(month(-1))}
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <h2 className="min-w-36 text-center text-lg font-semibold tracking-tight">
                {format(first, { month: 'long', year: 'numeric' })}
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Next month"
                onClick={() => choose(month(1))}
              >
                <ChevronRight className="h-5 w-5" />
              </Button>
              <Button type="button" variant="outline" size="sm" className="ml-2" onClick={() => choose(today)}>
                Today
              </Button>
            </div>
            <div className="cal-segmented" role="group" aria-label="Calendar view">
              {views.map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-3 sm:px-5">
            <div className="relative min-w-0 flex-1 basis-52">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted"
              />
              <Input
                className="pl-9"
                type="search"
                placeholder="Search events or venues"
                aria-label="Search calendar"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <SelectInput
              className="flex-1 basis-36 sm:max-w-44"
              aria-label="Filter by type"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All types</option>
              {categories.map((c) => (
                <option value={c} key={c}>
                  {labels[c]} ({monthEvents.filter((e) => e.category === c).length})
                </option>
              ))}
            </SelectInput>
            <SelectInput
              className="flex-1 basis-36 sm:max-w-44"
              aria-label="Event source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">All sources</option>
              <option value="LIVE">Live LMS milestones</option>
              <option value="CALENDAR">Scheduled calendar</option>
            </SelectInput>
            {data?.institute && (
              <SelectInput
                className="flex-1 basis-36 sm:max-w-40"
                aria-label="Filter by department"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              >
                <option value="">All departments</option>
                {data.departments.map((d) => (
                  <option value={d.id} key={d.id}>
                    {d.code}
                  </option>
                ))}
              </SelectInput>
            )}
            {filters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDepartment('');
                  setCategory('');
                  setSearch('');
                  setSource('');
                }}
              >
                Clear
              </Button>
            )}
          </div>

          {query.isLoading ? (
            <div role="status" aria-label="Loading academic calendar" className="p-4 sm:p-5">
              <Skeleton className="h-96" />
            </div>
          ) : view === 'Month' ? (
            <table className="cal-month-table">
              <caption className="sr-only">
                Academic calendar, {format(first, { month: 'long', year: 'numeric' })}
              </caption>
              <thead>
                <tr>
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((s) => (
                    <th key={s} scope="col">
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weeks.map((_, w) => (
                  <tr key={days[w * 7]}>
                    {days.slice(w * 7, w * 7 + 7).map((d, colIdx) => {
                      const inMonth = d >= first && d <= last;
                      const isSunday = colIdx === 6;
                      const list = inMonth ? onDay(d).sort(byPriority) : [];
                      const holiday = list.some((e) => e.category === 'GOVT_HOLIDAY');
                      const art = inMonth
                        ? resolveDayIllustration(holiday ? list : list.filter(e => e.startDate === d), isSunday)
                        : null;
                      return (
                        <td
                          key={d}
                          data-festival={holiday ? art?.kind : undefined}
                          className={cn(
                            !inMonth && 'cal-td-muted',
                            inMonth && holiday
                              ? 'cal-td-holiday'
                              : inMonth && isSunday
                                ? 'cal-td-sunday'
                                : '',
                          )}
                        >
                          <button
                            type="button"
                            data-out={!inMonth}
                            aria-label={
                              format(d) + (list.length ? ' · ' + list.map((e) => e.title).join(', ') : '')
                            }
                            aria-pressed={selected === d}
                            aria-current={today === d ? 'date' : undefined}
                            className="cal-month-cell"
                            onClick={() => choose(d)}
                          >
                            <span className="cal-month-top">
                              <span className="cal-month-num">{Number(d.slice(-2))}</span>
                              {art && (
                                <DayIllustration
                                  kind={art.kind}
                                  className="h-5 w-5 shrink-0 opacity-90"
                                />
                              )}
                            </span>
                            {list.slice(0, 3).map((e) => (
                              <span
                                key={e.id}
                                data-cat={e.category}
                                className="cal-entry"
                                title={e.title}
                              >
                                <span>{e.title}</span>
                              </span>
                            ))}
                            {list.length === 0 && inMonth && isSunday && (
                              <span className="cal-rest-label">Rest day</span>
                            )}
                            {list.length > 3 && (
                              <span className="cal-month-more">
                                +{list.length - 3} more
                              </span>
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : view === 'Full semester' ? (
            <div className="cal-sem-wrap" tabIndex={0} role="region" aria-label="Full semester calendar matrix">
              <table className="cal-sem-table">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">Date</span>#
                    </th>
                    {semesterMonths.map((ym) => (
                      <th key={ym} scope="col">
                        {MONTH_SHORT[Number(ym.slice(5, 7)) - 1]} {ym.slice(0, 4)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 31 }, (_, idx) => idx + 1).map((dayNum) => {
                    const dd = String(dayNum).padStart(2, '0');
                    return (
                      <tr key={dd}>
                        <th scope="row">{dayNum}</th>
                        {semesterMonths.map((ym) => {
                          if (dayNum > daysInMonth(ym)) {
                            return <td key={ym} className="cal-sem-blank" />;
                          }
                          const iso = `${ym}-${dd}`;
                          const dow = new Date(iso + 'T00:00:00Z').getUTCDay();
                          const weekend = dow === 0 || dow === 6;
                          const cellEvents = onDay(iso).sort(byPriority);
                          const isHol = cellEvents.some((e) => e.category === 'GOVT_HOLIDAY');
                          return (
                            <td key={ym} className={cn(weekend && 'cal-sem-weekend')}
                              data-festival={isHol ? resolveDayIllustration(cellEvents, false)?.kind : undefined}>
                              <button
                                type="button"
                                className="cal-sem-cell"
                                aria-pressed={selected === iso}
                                aria-current={today === iso ? 'date' : undefined}
                                onClick={() => choose(iso)}
                              >
                                <span
                                  className={cn(
                                    'text-[11px] font-medium',
                                    weekend || isHol ? 'text-[#c2410c] dark:text-[#fb923c]' : 'text-text-muted',
                                  )}
                                >
                                  {DAY_SHORT[dow]}
                                </span>
                                {cellEvents.slice(0, 2).map((e) => (
                                  <span
                                    key={e.id}
                                    data-cat={e.category}
                                    className="cal-entry"
                                    title={e.title}
                                  >
                                    <span>{e.title}</span>
                                  </span>
                                ))}
                                {cellEvents.length > 2 && (
                                  <span className="text-[10.5px] font-semibold text-text-muted">
                                    +{cellEvents.length - 2} more
                                  </span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : view === 'List' ? (
            visible.length ? (
              <div className="divide-y divide-border">{visible.map(details)}</div>
            ) : (
              <p className="px-5 py-12 text-center text-sm text-text-secondary">
                No matching events for this month.
              </p>
            )
          ) : visible.length ? (
            <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">{visible.map(details)}</div>
          ) : (
            <p className="px-5 py-12 text-center text-sm text-text-secondary">
              No matching events for this month.
            </p>
          )}
        </Card>

        <aside className="cal-aside">
          {(view === 'Month' || view === 'Full semester') && (() => {
            const selectedSunday = new Date(selected + 'T00:00:00Z').getUTCDay() === 0;
            const selectedArt = resolveDayIllustration(dayItems, selectedSunday);
            return (
              <Card aria-live="polite">
                <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
                  <div className="flex items-center gap-3">
                    <span className="cal-date">{Number(selected.slice(-2))}</span>
                    <div>
                      <h2 className="text-base font-semibold leading-snug">
                        {format(selected, { weekday: 'long' })}
                      </h2>
                      <p className="text-[13px] text-text-muted">
                        {format(selected, { month: 'long', year: 'numeric' })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    {selectedArt && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-canvas-subtle px-2.5 py-1 text-xs font-medium text-text-secondary">
                        <DayIllustration kind={selectedArt.kind} className="h-5 w-5" />
                        <span>{selectedArt.caption}</span>
                      </span>
                    )}
                    <Badge>
                      {dayItems.length} {dayItems.length === 1 ? 'item' : 'items'}
                    </Badge>
                  </div>
                </CardHeader>
                {dayItems.length ? (
                  <div className="cal-day-list divide-y divide-border">{dayItems.map(details)}</div>
                ) : (
                  <p className="px-5 py-8 text-center text-sm text-text-secondary">
                    {selectedSunday
                      ? 'Sunday — no classes scheduled. Enjoy your rest day!'
                      : 'No scheduled academic activities on this date.'}
                  </p>
                )}
              </Card>
            );
          })()}

          <Card className="overflow-hidden">
            <CardHeader>
              <h2 className="text-base font-semibold leading-snug">Upcoming timeline</h2>
              <p className="text-[13px] text-text-muted">Next 90 days</p>
            </CardHeader>
            {!upcoming.length ? (
              <p className="px-5 py-8 text-center text-sm text-text-secondary">
                No upcoming events in this period.
              </p>
            ) : (
              <div className="cal-timeline">
                {upcoming.map((e) => {
                  const n = Math.round((Date.parse(e.startDate) - Date.parse(today)) / 86400000);
                  return (
                    <button
                      type="button"
                      key={e.id}
                      data-cat={e.category}
                      className="cal-next"
                      onClick={() => {
                        choose(e.startDate < today ? today : e.startDate, e.id);
                        setView('Month');
                      }}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--ink)]">{format(e.startDate)}</span>
                        <Badge variant={n === 0 ? 'success' : n === 1 ? 'warning' : n < 0 ? 'info' : 'default'}>
                          {n < 0 ? 'Ongoing' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : 'In ' + n + ' days'}
                        </Badge>
                      </span>
                      <span className="mt-1 block text-sm font-medium leading-snug">{e.title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        </aside>
      </div>

      <Dialog
        open={editor !== undefined}
        onOpenChange={(v) => {
          if (!v && !busy) edit(undefined);
        }}
      >
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>
              {hod
                ? remove
                  ? 'Request removal'
                  : 'Request calendar change'
                : editor
                  ? 'Edit event'
                  : admin
                    ? 'Add holiday'
                    : 'Add event'}
            </DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(ev) => {
              ev.preventDefault();
              const values = Object.fromEntries(new FormData(ev.currentTarget));
              const proposed = {
                ...values,
                isAllDay: !timed,
                departmentId: data?.departmentId || values.departmentId || null,
                semesterId: values.semesterId || null,
              };
              if (hod)
                void change('/change-requests', 'POST', {
                  actionType: remove ? 'REMOVE' : editor ? 'UPDATE' : 'ADD',
                  targetEventId: editor?.id,
                  reason: values.reason,
                  proposed,
                });
              else void change(editor ? '/' + editor.id : '', editor ? 'PATCH' : 'POST', proposed);
            }}
          >
            {remove ? (
              <p className="sm:col-span-2 text-sm font-normal text-text-secondary">
                Request removal of <strong className="text-text-primary">{editor?.title}</strong>?
              </p>
            ) : (
              <>
                <label className={cn(fieldLabel, 'sm:col-span-2')}>
                  Title
                  <Input required maxLength={150} name="title" defaultValue={editor?.title} />
                </label>
                <label className={fieldLabel}>
                  Category
                  <SelectInput name="category" defaultValue={editor?.category ?? 'INSTITUTE_EVENT'}>
                    {categories
                      .filter((c) => (admin ? c === 'GOVT_HOLIDAY' : dean || c !== 'GOVT_HOLIDAY'))
                      .map((c) => (
                        <option value={c} key={c}>
                          {labels[c]}
                        </option>
                      ))}
                  </SelectInput>
                </label>
                <label className={fieldLabel}>
                  Audience
                  <SelectInput name="audience" defaultValue={editor?.audience}>
                    {Object.entries(audiences).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </SelectInput>
                </label>
                <label className={fieldLabel}>
                  Department
                  <SelectInput
                    name="departmentId"
                    disabled={!!data?.departmentId}
                    defaultValue={data?.departmentId || editor?.departmentId || department}
                  >
                    <option value="">Institute-wide</option>
                    {data?.departments.map((d) => (
                      <option value={d.id} key={d.id}>
                        {d.code}
                      </option>
                    ))}
                  </SelectInput>
                </label>
                <label className={fieldLabel}>
                  Semester
                  <SelectInput name="semesterId" defaultValue={editor?.semesterId ?? ''}>
                    <option value="">Any semester</option>
                    {data?.semesters.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </SelectInput>
                </label>
                {(['startDate', 'endDate'] as const).map((key, i) => (
                  <label key={key} className={fieldLabel}>
                    {i ? 'End' : 'Start'} date
                    <Input required name={key} type="date" defaultValue={editor?.[key] ?? selected} />
                  </label>
                ))}
                <label className="sm:col-span-2 flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
                  <span>Specify times (IST)</span>
                </label>
                {timed &&
                  (['startTime', 'endTime'] as const).map((key, i) => (
                    <label key={key} className={fieldLabel}>
                      {i ? 'End' : 'Start'} time
                      <Input required name={key} type="time" defaultValue={editor?.[key]} />
                    </label>
                  ))}
                <label className={cn(fieldLabel, 'sm:col-span-2')}>
                  Location
                  <Input name="location" maxLength={150} defaultValue={editor?.location} />
                </label>
                <label className={cn(fieldLabel, 'sm:col-span-2')}>
                  Description
                  <Textarea name="description" maxLength={1200} defaultValue={editor?.description} />
                </label>
              </>
            )}
            {hod && (
              <label className={cn(fieldLabel, 'sm:col-span-2')}>
                Reason for Dean approval
                <Textarea name="reason" required maxLength={500} />
              </label>
            )}
            {error && (
              <p className="sm:col-span-2 text-sm font-medium text-[#BE123C] dark:text-[#FDA4AF]" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" className="sm:col-span-2 sm:justify-self-end" disabled={busy}>
              {busy ? 'Saving…' : hod ? 'Submit request' : 'Save event'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
