import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ExternalLink, RefreshCw, BookOpen } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';

type Course = {
  code: string;
  section: string;
  title: string;
  results: { name: string; score: number | null; max: number; published: string }[];
};
type Results = { source: 'sample'; term: string | null; courses: Course[] } | { source: 'unavailable' };
const date = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});

function CourseResults({ course }: { course: Course }) {
  const { code, title, section, results } = course;
  const heading = (
    <div className="flex min-w-0 flex-1 items-start gap-4">
      <BookOpen aria-hidden className="mt-1 hidden h-5 w-5 shrink-0 text-teal-700 dark:text-teal-300 sm:block" />
      <div>
        <div className="text-xs font-semibold tracking-wide text-text-secondary">{code} · Section {section}</div>
        <h3 className="mt-1 text-base font-semibold leading-snug">{title}</h3>
      </div>
    </div>
  );
  if (!results.length) return (
    <div className="flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:px-7">
      {heading}<span className="text-sm text-text-secondary">No results published yet</span>
    </div>
  );
  return (
    <details open className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-5 hover:bg-canvas focus-visible:outline-offset-[-3px] sm:px-7 [&::-webkit-details-marker]:hidden">
        {heading}
        <span className="text-sm text-text-secondary">{results.length} published</span>
        <ChevronDown aria-hidden className="h-4 w-4 shrink-0 group-open:rotate-180" />
      </summary>
      <ul className="mx-5 mb-5 divide-y divide-border border-t border-border sm:ml-16 sm:mr-7">
        {results.map(({ name, score, max, published }) => (
          <li key={name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-3 last:pb-0 sm:grid-cols-[minmax(0,1fr)_12rem_9rem]">
            <span className="break-words text-sm font-medium">{name}</span>
            <span className="col-start-1 row-start-2 text-xs text-text-secondary sm:col-start-2 sm:row-start-1">Published {date.format(new Date(published))}</span>
            <span className="col-start-2 row-span-2 row-start-1 text-right text-lg font-semibold tabular-nums text-teal-800 dark:text-teal-200 sm:col-start-3 sm:row-span-1">
              {score === null ? 'Absent' : <>{score}<span className="text-sm font-normal text-text-secondary"> / {max}</span></>}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function AssessmentsPage() {
  const { user, activeAssignment } = useAuth();
  const student = activeAssignment?.roleCode === 'STUDENT';
  const query = useQuery({
    queryKey: ['mis-current', user?.id, activeAssignment?.id],
    enabled: student,
    queryFn: async ({ signal }) => (await apiRequest<Results>('/mis-results/current', { signal })).data,
    retry: false, gcTime: 0,
  });
  const sample = query.data?.source === 'sample' ? query.data : null;
  return (
    <section className="mx-auto max-w-5xl space-y-6 text-text-primary">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="workspace-title">Marks &amp; Results</h1>
          <p className="mt-1 text-sm text-text-secondary">{student ? 'Current semester' : 'Official results are available through MIS.'}</p>
        </div>
        <a className="inline-flex items-center gap-2 rounded-lg border border-border bg-canvas-surface px-4 py-2.5 text-sm font-semibold hover:underline" target="_blank" rel="noopener noreferrer" href="https://misext.nitt.edu/STUDENTIT/login">Open student MIS <ExternalLink size={16} aria-hidden /></a>
      </header>
      {student && (query.isError || query.data?.source === 'unavailable' ? (
        <div role="status" className="rounded-xl border border-border bg-canvas-surface p-6">
          Results are unavailable here. Open student MIS for the official record.
          {query.isError && <button className="ml-3 font-semibold underline" onClick={() => query.refetch()}>Try again</button>}
        </div>
      ) : !sample ? <p role="status">Loading current semester…</p> : (
        <div className="overflow-hidden rounded-xl border border-border bg-canvas-surface shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b border-border bg-teal-50/70 p-5 dark:bg-teal-950/40 sm:px-7">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-teal-800 dark:text-teal-200">Sample MIS data</p>
              <h2 className="my-1 text-xl font-semibold">{sample.term ?? 'Current semester unavailable'}</h2>
              <p className="text-sm text-text-secondary">For demonstration only. Check MIS for official marks.</p>
            </div>
            <button type="button" aria-label="Refresh results" disabled={query.isFetching} onClick={() => query.refetch()} className="inline-flex items-center gap-2 rounded-lg border border-border bg-canvas-surface p-3 text-sm font-medium disabled:opacity-60">
              <RefreshCw size={16} className={query.isFetching ? 'animate-spin' : ''} /><span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
          <div className="divide-y divide-border">
            {sample.courses.map(course => <CourseResults key={course.code + ':' + course.section} course={course} />)}
            {!sample.courses.length && <p className="p-6 text-sm text-text-secondary">{sample.term ? 'No active course enrolments for this semester.' : 'Contact the academic office to confirm the active semester.'}</p>}
          </div>
        </div>
      ))}
      {!student && <p className="rounded-xl border border-border bg-canvas-surface p-6">Students can view their own published marks when signed in with their student account. Class marks are unavailable in this view.</p>}
    </section>
  );
}
