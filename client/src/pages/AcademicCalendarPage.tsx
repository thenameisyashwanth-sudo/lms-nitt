import {cn} from '@/lib/utils';
import { DayIllustration, resolveDayIllustration } from './CalendarArt';
import { CalendarRequests } from './CalendarRequests';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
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
  Sparkles,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import './calendar.css';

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
      <article key={e.id} data-cat={e.category} className="cal-detail space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="cal-badge">{labels[e.category]}</span>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            {e.source === 'LIVE' ? 'Live LMS' : e.reference ? 'Official Schedule' : 'Institutional'}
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

        {e.description && <p className="text-[13px] leading-relaxed text-text-secondary">{e.description}</p>}

        {(e.linkTo ||
          e.reference ||
          e.canEdit ||
          (hod &&
            e.departmentId === data?.departmentId &&
            e.source === 'CALENDAR' &&
            !e.reference &&
            e.category !== 'GOVT_HOLIDAY')) && (
          <div className="flex flex-wrap items-center gap-4 border-t border-border/60 pt-2.5 text-xs font-semibold">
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
                    className="text-[#0B1F3A] hover:underline dark:text-[#60A5FA]"
                    onClick={() => open(e)}
                  >
                    Request edit
                  </button>
                  <button
                    type="button"
                    className="text-rose-600 hover:underline dark:text-rose-400"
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
                  className="text-[#0B1F3A] hover:underline dark:text-[#60A5FA]"
                  onClick={() => open(e)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="text-rose-600 hover:underline dark:text-rose-400"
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

  const semesterMonths = semesterMonthsFrom(first);
  return (
    <div className="academic-cal space-y-6">
      {/* Executive Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="workspace-title flex items-center gap-2.5">
              <CalendarDays className="size-6 text-[#B29559]" />
              <span>Academic Calendar</span>
            </h1>
            {data?.context && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0B1F3A]/8 px-3 py-1 text-xs font-semibold text-[#0B1F3A] dark:bg-sky-500/15 dark:text-sky-300">
                <Sparkles className="size-3 text-[#B29559]" />
                {data.context}
              </span>
            )}
          </div>
          <p className="text-sm text-text-secondary">
            Live semester milestones, examination schedules, reviews, and holidays · India Standard Time
          </p>
        </div>

        <div className="cal-header-actions no-print">
          <button
            type="button"
            className="cal-ghost-btn"
            onClick={() =>
              downloadAuthorizedFile('/calendar/export.ics?' + params, 'academic-calendar.ics').catch(
                (e) => setError(e.message),
              )
            }
          >
            <Download />
            Export .ics
          </button>
          <button type="button" className="cal-ghost-btn" disabled={!data||query.isError} onClick={() => window.print()}>
            <Printer />
            Print / PDF
          </button>
          {data?.canSync && [2026, 2027].includes(year) && (
            <button
              type="button"
              className="cal-ghost-btn"
              disabled={busy}
              onClick={() => change('/sync-holidays', 'POST', { year })}
            >
              <RefreshCw />
              Sync holidays
            </button>
          )}
          {(data?.canManage || hod) && (
            <button type="button" className="cal-primary" onClick={() => open(null)}>
              <Plus />
              {hod ? 'Request change' : admin ? 'Add holiday' : 'Add event'}
            </button>
          )}
        </div>
      </header>

      {/* Subtle Monthly Colour-Coded Highlights */}
      <section className="no-print grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summaryStats.map((s) => (
          <div
            key={s.label}
            data-cat={s.cat}
            className="flex items-center justify-between rounded-xl border border-border bg-canvas-surface px-4 py-3 shadow-xs"
            style={{ borderLeftWidth: '4px', borderLeftColor: 'var(--tone)' }}
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-text-secondary">{s.label}</p>
              <p className="mt-0.5 text-xl font-bold tracking-tight text-text-primary">{s.count}</p>
            </div>
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: 'var(--tone)' }}
              aria-hidden="true"
            />
          </div>
        ))}
      </section>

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
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <span>Unable to load academic calendar.</span>
          <button type="button" className="font-semibold underline" onClick={() => query.refetch()}>
            Retry
          </button>
        </div>
      )}

      {(notice || error) && editor === undefined && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-sm font-medium ${
            error
              ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200'
          }`}
        >
          {error || notice}
        </div>
      )}

      {/* Unified Controls & Interactive Legend */}
      <section className="cal-panel no-print">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              className="cal-nav-btn"
              aria-label="Previous month"
              onClick={() => choose(month(-1))}
            >
              <ChevronLeft />
            </button>
            <h2 className="min-w-40 text-center text-lg font-bold tracking-tight text-text-primary">
              {format(first, { month: 'long', year: 'numeric' })}
            </h2>
            <button
              type="button"
              className="cal-nav-btn"
              aria-label="Next month"
              onClick={() => choose(month(1))}
            >
              <ChevronRight />
            </button>
            <button type="button" className="cal-today-pill ml-1" onClick={() => choose(today)}>
              Today
            </button>
          </div>

          <div className="cal-segmented" role="group" aria-label="Calendar view">
            {views.map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-border/70 px-5 py-3">
          <div className="relative min-w-0 flex-1 basis-52">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
            <input
              className="cal-field w-full pl-9"
              type="search"
              placeholder="Search exams, courses, venues or holidays…"
              aria-label="Search calendar"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="cal-field"
            aria-label="Event source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="">All sources</option>
            <option value="LIVE">Live LMS milestones</option>
            <option value="CALENDAR">Scheduled calendar</option>
          </select>
          {data?.institute && (
            <select
              className="cal-field"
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
            </select>
          )}
          {filters && (
            <button
              type="button"
              className="text-xs font-semibold text-[#0B1F3A] hover:underline dark:text-sky-400"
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

        {/* Clean Coloured Dot Legend (Replaces cluttered 9-button wall) */}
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
                <span>{labels[c]}</span>
                <span className="cal-legend-count">{count}</span>
              </button>
            );
          })}
        </div>
      </section>

      {query.isLoading ? (
        <div className="cal-panel p-8 text-center text-sm text-text-secondary" role="status">
          Loading academic calendar…
        </div>
      ) : (
        <div className="cal-layout" data-wide={semesterPrint}>
          <section className="cal-panel self-start">
            {view === 'Month' ? (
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
            ) : (
              <div className="grid gap-3.5 p-5 sm:grid-cols-2">
                {visible.length ? (
                  visible.map(details)
                ) : (
                  <p className="col-span-full py-6 text-center text-sm text-text-secondary">
                    No matching events for this month.
                  </p>
                )}
              </div>
            )}
          </section>

          <aside className="space-y-5">
            {(view === 'Month'||semesterPrint) && (
              <section className="cal-panel space-y-4 p-5" aria-live="polite">
                <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-9 place-items-center rounded-xl bg-[#0B1F3A] text-sm font-bold text-white dark:bg-sky-600">
                      {Number(selected.slice(-2))}
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-text-primary">
                        {format(selected, { weekday: 'long', month: 'long' })}
                      </h2>
                      <p className="text-xs text-text-muted">{selected.slice(0, 4)}</p>
                    </div>
                  </div>
                  <span className="rounded-full bg-canvas-subtle px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
                    {dayItems.length} {dayItems.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                {dayItems.length ? (
                  <div className="space-y-3">{dayItems.map(details)}</div>
                ) : (
                  <p className="py-3 text-sm text-text-secondary">
                    No scheduled academic activities on this date.
                  </p>
                )}
              </section>
            )}

            <section className="cal-panel space-y-4 p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-text-secondary">
                  Upcoming Timeline
                </h2>
                <span className="text-xs text-text-muted">Next 90 days</span>
              </div>

              {!upcoming.length ? (
                <p className="text-sm text-text-secondary">No upcoming events in this period.</p>
              ) : (
                <div className="cal-timeline">
                  {upcoming.map((e) => {
                    const n = Math.round((Date.parse(e.startDate) - Date.parse(today)) / 86400000);
                    const badgeLabel =
                      n < 0
                        ? 'Ongoing'
                        : n === 0
                          ? 'Today'
                          : n === 1
                            ? 'Tomorrow'
                            : 'In ' + n + ' days';
                    const badgeStyle =
                      n === 0
                        ? 'bg-emerald-600 text-white'
                        : n === 1
                          ? 'bg-amber-500 text-white'
                          : n < 0
                            ? 'bg-teal-600 text-white'
                            : 'bg-canvas-subtle text-text-secondary';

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
                        <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[var(--ink)]">{format(e.startDate)}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${badgeStyle}`}>
                            {badgeLabel}
                          </span>
                        </div>
                        <p className="leading-snug text-text-primary">{e.title}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}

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
            className="cal-form"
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
              <p className="col-span-full text-sm font-normal text-text-secondary">
                Request removal of <strong className="text-text-primary">{editor?.title}</strong>?
              </p>
            ) : (
              <>
                <label className="col-span-full">
                  Title
                  <input required maxLength={150} name="title" defaultValue={editor?.title} />
                </label>
                <label>
                  Category
                  <select name="category" defaultValue={editor?.category ?? 'INSTITUTE_EVENT'}>
                    {categories
                      .filter((c) => (admin ? c === 'GOVT_HOLIDAY' : dean || c !== 'GOVT_HOLIDAY'))
                      .map((c) => (
                        <option value={c} key={c}>
                          {labels[c]}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Audience
                  <select name="audience" defaultValue={editor?.audience}>
                    {Object.entries(audiences).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Department
                  <select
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
                  </select>
                </label>
                <label>
                  Semester
                  <select name="semesterId" defaultValue={editor?.semesterId ?? ''}>
                    <option value="">Any semester</option>
                    {data?.semesters.map((s) => (
                      <option value={s.id} key={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {(['startDate', 'endDate'] as const).map((key, i) => (
                  <label key={key}>
                    {i ? 'End' : 'Start'} date
                    <input required name={key} type="date" defaultValue={editor?.[key] ?? selected} />
                  </label>
                ))}
                <label className="col-span-full flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
                  <span>Specify times (IST)</span>
                </label>
                {timed &&
                  (['startTime', 'endTime'] as const).map((key, i) => (
                    <label key={key}>
                      {i ? 'End' : 'Start'} time
                      <input required name={key} type="time" defaultValue={editor?.[key]} />
                    </label>
                  ))}
                <label className="col-span-full">
                  Location
                  <input name="location" maxLength={150} defaultValue={editor?.location} />
                </label>
                <label className="col-span-full">
                  Description
                  <textarea name="description" maxLength={1200} defaultValue={editor?.description} />
                </label>
              </>
            )}
            {hod && (
              <label className="col-span-full">
                Reason for Dean approval
                <textarea name="reason" required maxLength={500} />
              </label>
            )}
            {error && (
              <p className="col-span-full text-sm text-rose-600 dark:text-rose-400" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="cal-primary col-span-full" disabled={busy}>
              {busy ? 'Saving…' : hod ? 'Submit request' : 'Save event'}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
