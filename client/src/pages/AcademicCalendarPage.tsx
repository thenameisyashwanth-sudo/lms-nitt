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
import { cn } from '@/lib/utils';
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

/** Event rows drawn in a week before the rest collapse into "+N more". */
const LANES = 3;

type Bar = { event: Item; from: number; to: number; lane: number; starts: boolean; ends: boolean };

/** Holidays first, then the shortest events, so a long vacation never hides a review or a holiday. */
const byPriority = (a: Item, b: Item) =>
  Number(b.category === 'GOVT_HOLIDAY') - Number(a.category === 'GOVT_HOLIDAY') ||
  Date.parse(a.endDate) - Date.parse(a.startDate) - (Date.parse(b.endDate) - Date.parse(b.startDate)) ||
  a.startDate.localeCompare(b.startDate);

/** Lays the events of one week out as bars, so a long event is one bar instead of a chip on every day. */
function weekBars(week: string[], events: Item[], first: string, last: string): Bar[] {
  const start = week[0] < first ? first : week[0];
  const end = week[6] > last ? last : week[6];
  const lanes: Bar[][] = [];
  return events
    .filter((e) => e.startDate <= end && e.endDate >= start)
    .sort(byPriority)
    .map((event) => {
      const from = week.indexOf(event.startDate < start ? start : event.startDate);
      const to = week.indexOf(event.endDate > end ? end : event.endDate);
      let lane = lanes.findIndex((bars) => bars.every((b) => b.to < from || b.from > to));
      if (lane < 0) lane = lanes.push([]) - 1;
      const bar = { event, from, to, lane, starts: event.startDate >= start, ends: event.endDate <= end };
      lanes[lane].push(bar);
      return bar;
    });
}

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

  const query = useQuery({
    queryKey: ['academic-calendar', user?.id, activeAssignment?.id, first],
    queryFn: async () =>
      (await apiRequest<Data>('/calendar?from=' + first + '&to=' + shift(last, 90))).data,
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
  const events = filtered.filter((e) => e.startDate <= last);
  const monthEvents = matching.filter((e) => e.startDate <= last);
  const onDay = (d: string) => events.filter((e) => e.startDate <= d && e.endDate >= d);
  const dayItems = onDay(selected).sort((a, b) => Number(b.id === focus) - Number(a.id === focus));
  const upcoming = filtered.filter((e) => e.endDate >= today).slice(0, 6);

  const offset = (date.getUTCDay() + 6) % 7;
  const days = Array.from({ length: Math.ceil((offset + Number(last.slice(-2))) / 7) * 7 }, (_, i) =>
    shift(first, i - offset),
  );

  const summaryStats = [
    {
      label: 'Exams & Term Dates',
      count: monthEvents.filter((e) => ['EXAM_WINDOW', 'SEMESTER_DATE'].includes(e.category)).length,
      cat: 'EXAM_WINDOW' as Category,
    },
    {
      label: 'Project & Ph.D. Reviews',
      count: monthEvents.filter((e) =>
        ['PG_REVIEW', 'BTP_HONOURS_REVIEW', 'PHD_MILESTONE'].includes(e.category),
      ).length,
      cat: 'PG_REVIEW' as Category,
    },
    {
      label: 'CR Meetings & Results',
      count: monthEvents.filter((e) => ['CR_MEETING', 'MARKS_RESULTS'].includes(e.category)).length,
      cat: 'MARKS_RESULTS' as Category,
    },
    {
      label: 'Holidays & Events',
      count: monthEvents.filter((e) => ['GOVT_HOLIDAY', 'INSTITUTE_EVENT'].includes(e.category)).length,
      cat: 'GOVT_HOLIDAY' as Category,
    },
  ];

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
                Open {e.linkTo === '/assessments' ? 'assessments' : 'Projects & Ph.D.'}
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
  const views = ['Month', 'Agenda', 'Academic windows'];
  const visible =
    view === 'Agenda'
      ? events
      : events.filter(
          (e) =>
            e.startDate !== e.endDate ||
            ['EXAM_WINDOW', 'PG_REVIEW', 'BTP_HONOURS_REVIEW', 'SEMESTER_DATE'].includes(e.category),
        );
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => weekBars(days.slice(i * 7, i * 7 + 7), events, first, last));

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
          <Button type="button" variant="ghost" className="px-2.5 sm:px-4" onClick={() => window.print()}>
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

      <dl className="no-print grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border lg:grid-cols-4">
        {summaryStats.map((s) => (
          <div
            key={s.label}
            data-cat={s.cat}
            className="flex flex-row items-center justify-between gap-2 bg-canvas-surface px-4 py-4 sm:flex-col-reverse sm:items-start sm:px-5"
          >
            <dt className="flex items-center gap-2 text-xs text-text-secondary">
              <span className="cal-dot" aria-hidden="true" />
              {s.label}
            </dt>
            <dd className="text-2xl font-semibold leading-none text-text-primary">{data ? s.count : '—'}</dd>
          </div>
        ))}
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

      <div className="calendar-print">
        <h2>
          {format(first, { month: 'long', year: 'numeric' })} · {data?.context}
        </h2>
        {events.map(details)}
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

      <div className="cal-layout no-print">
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

          <div className="flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-5">
            <div className="relative min-w-0 flex-1 basis-56">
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
              className="flex-1 basis-36 sm:max-w-48"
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
                className="flex-1 basis-36 sm:max-w-44"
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
          </div>

          <div className="cal-legend" role="group" aria-label="Filter by academic category">
            {categories.map((c) => {
              const count = monthEvents.filter((e) => e.category === c).length;
              return (
                <button
                  key={c}
                  type="button"
                  data-cat={c}
                  data-empty={count === 0}
                  className="cal-legend-item"
                  aria-pressed={category === c}
                  onClick={() => setCategory(category === c ? '' : c)}
                >
                  <span className="cal-dot" aria-hidden="true" />
                  {labels[c]}
                  <span className="cal-legend-count">{count}</span>
                </button>
              );
            })}
            {filters && (
              <button
                type="button"
                className="px-2 py-1 text-xs font-semibold text-[#0F294A] hover:underline dark:text-[#38BDF8]"
                onClick={() => {
                  setDepartment('');
                  setCategory('');
                  setSearch('');
                  setSource('');
                }}
              >
                Clear filters
              </button>
            )}
          </div>

          {query.isLoading ? (
            <div role="status" aria-label="Loading academic calendar" className="p-4 sm:p-5">
              <Skeleton className="h-96" />
            </div>
          ) : view === 'Month' ? (
            <div>
              <div className="cal-weekdays" aria-hidden="true">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((s) => (
                  <span key={s}>{s}</span>
                ))}
              </div>
              {weeks.map((bars, w) => (
                <div key={days[w * 7]} className="cal-week">
                  {days.slice(w * 7, w * 7 + 7).map((d, column) => {
                    if (d < first || d > last) {
                      return (
                        <div key={d} className="cal-out" aria-hidden="true">
                          <span className="cal-number">{Number(d.slice(-2))}</span>
                        </div>
                      );
                    }
                    const list = onDay(d).sort(byPriority);
                    const holiday = list.some((e) => e.category === 'GOVT_HOLIDAY');
                    const hidden = bars.filter(
                      (b) => b.lane >= LANES && b.from <= column && b.to >= column,
                    ).length;
                    return (
                      <button
                        type="button"
                        key={d}
                        aria-label={format(d) + (list.length ? ' · ' + list.map((e) => e.title).join(', ') : '')}
                        aria-pressed={selected === d}
                        aria-current={today === d ? 'date' : undefined}
                        className={cn('cal-day', holiday && 'cal-holiday')}
                        onClick={() => choose(d)}
                      >
                        <span className="cal-number">{Number(d.slice(-2))}</span>
                        <span className="cal-dots">
                          {list.slice(0, 3).map((e) => (
                            <span key={e.id} data-cat={e.category} className="cal-dot" />
                          ))}
                        </span>
                        {hidden > 0 && <span className="cal-more">+{hidden} more</span>}
                      </button>
                    );
                  })}
                  <div className="cal-bars" aria-hidden="true">
                    {bars
                      .filter((b) => b.lane < LANES)
                      .map((b) => (
                        <span
                          key={b.event.id}
                          data-cat={b.event.category}
                          data-start={b.starts}
                          data-end={b.ends}
                          className="cal-event"
                          style={{ gridColumn: `${b.from + 1} / ${b.to + 2}`, gridRow: b.lane + 1 }}
                        >
                          <span className="truncate">{b.event.title}</span>
                        </span>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          ) : visible.length ? (
            <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">{visible.map(details)}</div>
          ) : (
            <p className="px-5 py-12 text-center text-sm text-text-secondary">
              No matching events for this month.
            </p>
          )}
        </Card>

        <aside className="cal-aside">
          {view === 'Month' && (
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
                <Badge>
                  {dayItems.length} {dayItems.length === 1 ? 'item' : 'items'}
                </Badge>
              </CardHeader>
              {dayItems.length ? (
                <div className="cal-day-list divide-y divide-border">{dayItems.map(details)}</div>
              ) : (
                <p className="px-5 py-8 text-center text-sm text-text-secondary">
                  No scheduled academic activities on this date.
                </p>
              )}
            </Card>
          )}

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
