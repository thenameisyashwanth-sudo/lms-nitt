import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { apiRequest } from '@/lib/api';
import { doctoralLabel } from '@/lib/utils';
import type { Course, PhdScholarItem } from '@/types/lms';

type Props = { scholar: PhdScholarItem };
type Entry = PhdScholarItem['prescribedCourses'][number];
type Review = PhdScholarItem['progressReviews'][number];
type Editor = { kind: 'profile' } | { kind: 'course'; entry?: Entry } | { kind: 'review'; review?: Review };

const modes = ['FULL_TIME_HTRA', 'FULL_TIME_EXTERNAL', 'PART_TIME', 'LATERAL', 'DIRECT', 'INTEGRATED'];
const stages = ['COURSEWORK', 'COMPREHENSIVE_EXAM', 'RESEARCH_SEMINARS', 'SYNOPSIS_THESIS', 'COMPLETED'];
const heading = 'flex flex-wrap items-center justify-between gap-3';
const section = 'space-y-4 border-t border-border pt-5 text-sm break-words';
const dateLabel = (date: string) => new Date(date).toLocaleDateString('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});

function registration(scholar: PhdScholarItem) {
  if (!scholar.provisionalRegDate) return 'Awaiting registration date';
  const start = scholar.provisionalRegDate.slice(0, 10);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
  const year = Number(today.slice(0,4)) - Number(start.slice(0,4)) + Number(today.slice(5) >= start.slice(5));
  // P.11.2 uses the M.Tech. start for integrated candidates. It is not recorded here.
  const limit = scholar.phdMode === 'PART_TIME' ? 7 : scholar.phdMode?.startsWith('FULL_TIME_') ? 6 : null;
  const date = dateLabel(start);
  if (start > today || scholar.researchStage === 'COMPLETED') return date;
  if (scholar.phdMode === 'INTEGRATED') return date + ' · M.Tech. registration date needed for duration';
  return date + ' · Year ' + year + (limit ? ' of ' + limit + ' (standard limit)' : '');
}

export function ResearchRecord({ scholar }: Props) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const summary = scholar.courseworkSummary;
  const requirements = {
    LATERAL: 'Minimum of ' + summary.requiredCount + ' courses from six recommended. The best four count towards CGPA.',
    INTEGRATED: 'Coursework follows the postgraduate programme. The committee may prescribe additional courses.',
    DIRECT: 'Required credits follow the applicable M.Tech. or M.Arch. programme.',
  };
  const route = scholar.phdMode;
  const requirement = route && route in requirements
    ? requirements[route as keyof typeof requirements]
    : 'The course requirement depends on the admission route and committee prescription.';
  return <>
    <section className={section}>
      <div className={heading}>
        <h3 className="text-base font-semibold">Research overview</h3>
        {scholar.canManageResearch && <Button variant="outline" size="sm" onClick={() => setEditor({kind:'profile'})}>
          Edit research profile
        </Button>}
      </div>
      <dl className="grid gap-4 rounded-md border border-border bg-canvas p-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr] [&_dd]:font-medium [&_dd]:break-words">
        <div><dt className="mb-1 text-xs text-text-secondary">Research area</dt><dd>{scholar.researchArea || 'To be assigned'}</dd></div>
        <div><dt className="mb-1 text-xs text-text-secondary">Registration mode</dt><dd>{doctoralLabel(scholar.phdMode)}</dd></div>
        <div><dt className="mb-1 text-xs text-text-secondary">Provisional registration</dt><dd>{registration(scholar)}</dd></div>
        <div><dt className="mb-1 text-xs text-text-secondary">Research stage</dt><dd>{doctoralLabel(scholar.researchStage)}</dd></div>
      </dl>
    </section>
    <section className={section}>
      <div className={heading}>
        <div>
          <h3 className="text-base font-semibold">Prescribed coursework</h3>
          <p className="mt-1 text-text-secondary">{summary.completedCount} of {summary.prescribedCount} prescribed courses completed · {scholar.prescribedCourses.filter(c => c.isNptel).length} of 2 NPTEL slots used</p>
        </div>
        {scholar.canManageResearch && <Button size="sm" onClick={() => setEditor({kind:'course'})}>Prescribe course</Button>}
      </div>
      {summary.prescribedCount > 0 && <progress className="course-progress" aria-label="Prescribed courses completed" value={summary.completedCount} max={summary.prescribedCount} />}
      {!summary.prescribedCount && <p className="text-sm text-text-secondary">No courses have been prescribed yet.</p>}
      <ul className="divide-y divide-border">
        {scholar.prescribedCourses.map(entry => <li className={heading+' py-3'} key={entry.id}>
          <div className="min-w-0 flex-1 basis-56">
            <p className="font-medium">{entry.course.code} · {entry.course.title}</p>
            <p className="mt-1 text-xs text-text-muted">{entry.course.credits} {entry.course.credits === 1 ? 'credit' : 'credits'} {entry.isNptel && <Badge variant="navy">NPTEL</Badge>}</p>
          </div>
          <span>{doctoralLabel(entry.status)}{entry.grade && ' · Grade '+entry.grade}</span>
          {scholar.canManageResearch && <Button size="sm" variant="outline" onClick={() => setEditor({kind:'course',entry})}>Edit course</Button>}
        </li>)}
      </ul>
      <div className="space-y-1 border-l-2 border-[#b29559] pl-3 text-xs leading-relaxed text-text-secondary">
        <p>{requirement}</p>
        <p>Minimum coursework CGPA {summary.minimumCgpa.toFixed(1)} · Eligibility requires a verified academic record.</p>
      </div>
      <Link to="/assessments"  className="font-semibold underline underline-offset-4">Assessments &amp; marks</Link>
    </section>
    {editor && <ResearchEditor scholar={scholar} editor={editor} close={() => setEditor(null)} />}
  </>;
}

export function ProgressReviews({ scholar }: Props) {
  const [editor, setEditor] = useState<Editor | null>(null);
  return <section className={section}>
    <div className={heading}>
      <h3 className="text-base font-semibold">Progress reports &amp; seminars</h3>
      {scholar.canRecordEvaluation && <Button size="sm" onClick={() => setEditor({kind:'review'})}>+ Log progress / seminar</Button>}
    </div>
    {!scholar.progressReviews.length && <p className="text-text-secondary">No reviews available yet.</p>}
    <ul className="divide-y divide-border">
      {scholar.progressReviews.map(review => <li key={review.id} className="space-y-2 py-4">
        <div className={heading}>
          <div>
            <p className="font-semibold">{doctoralLabel(review.reviewType)} · {review.semesterLabel}</p>
            <p className="mt-1 text-xs text-text-secondary">{dateLabel(review.reviewDate)} · {review.isPublished ? 'Published' : 'Draft'}</p>
          </div>
          <Badge variant={review.outcome === 'NEEDS_IMPROVEMENT' ? 'warning' : 'success'}>{doctoralLabel(review.outcome)}</Badge>
          {scholar.canRecordEvaluation && !review.isPublished &&
            <Button size="sm" variant="outline" onClick={() => setEditor({kind:'review',review})}>Review draft</Button>}
        </div>
        {review.topicTitle && <p>{review.topicTitle}</p>}
        {review.remarks && <p className="whitespace-pre-wrap text-text-secondary">{review.remarks}</p>}
      </li>)}
    </ul>
    {editor && <ResearchEditor scholar={scholar} editor={editor} close={() => setEditor(null)} />}
  </section>;
}

function choices(options: string[]) {
  return options.map(value => <option key={value} value={value}>{doctoralLabel(value)}</option>);
}

function ResearchEditor({ scholar, editor, close }: Props & { editor: Editor; close: () => void }) {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [courseId, setCourseId] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const [removing, setRemoving] = useState(false);
  const entry = editor.kind === 'course' ? editor.entry : undefined;
  const review = editor.kind === 'review' ? editor.review : undefined;
  const base = '/phd/scholars/' + scholar.id + '/';
  const lookup = useQuery({
    queryKey: ['prescription-options', scholar.id, query],
    enabled: editor.kind === 'course' && !entry,
    queryFn: async () => (await apiRequest<Pick<Course,'id'|'code'|'title'>[]>(base+'courses?search='+encodeURIComponent(query))).data,
  });
  const save = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const resource = editor.kind === 'profile' ? 'profile' : editor.kind === 'course' ? 'prescribed-courses' : 'progress-reviews';
      const id = entry?.id ?? review?.id;
      await apiRequest(base + resource + (id ? '/'+id : ''), {
        method: removing ? 'DELETE' : id || editor.kind === 'profile' ? 'PATCH' : 'POST',
        body: removing ? undefined : JSON.stringify(body),
      });
    },
    onSuccess: async () => {
      await Promise.all(['phd-scholars','dashboard-my-phd','dashboard','dashboard-summary','prescription-options'].map(key =>
        client.invalidateQueries({queryKey:[key]})));
      close();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body: Record<string,unknown> = {};
    form.forEach((value, name) => { body[name] = value || null; });
    if (editor.kind === 'course') {
      body.isNptel = form.has('isNptel');
      if (body.status !== 'COMPLETED') body.grade = null;
    }
    if (editor.kind === 'review') body.isPublished = form.has('isPublished');
    save.mutate(body);
  }
  const title = editor.kind === 'profile' ? 'Edit research profile' : editor.kind === 'review'
    ? 'Progress report or seminar' : entry ? 'Edit prescribed course' : 'Prescribe course';
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      <form className="grid min-w-0 gap-4 text-sm [&_label]:space-y-1" onSubmit={submit}>
        <p className="text-text-secondary">{scholar.user.fullName} · {scholar.rollNumber}</p>
        {editor.kind === 'profile' && <>
          <label>Registration mode<SelectInput name="phdMode" defaultValue={scholar.phdMode ?? ''}>
            <option value="">Select mode</option>{choices(modes)}</SelectInput></label>
          <label>Provisional registration date<Input name="provisionalRegDate" type="date" defaultValue={scholar.provisionalRegDate?.slice(0,10)} /></label>
          <label>Research area<Input name="researchArea" maxLength={240} defaultValue={scholar.researchArea ?? ''} /></label>
          <label>Research stage<SelectInput name="researchStage" defaultValue={scholar.researchStage ?? ''}>
            <option value="">Select stage</option>{choices(stages)}</SelectInput></label>
        </>}
        {editor.kind === 'course' && <>
          {entry ? <p>{entry.course.code} · {entry.course.title}</p> : <>
            <label>Search by code or title<Input value={search} onChange={e => {
              setSearch(e.target.value);
              setCourseId('');
            }} /></label>
            <label>Course<SelectInput required name="courseId" value={courseId} onChange={e => setCourseId(e.target.value)}
              disabled={query !== search.trim() || lookup.isLoading}>
              <option value="">{lookup.isLoading ? 'Searching…' : lookup.data?.length ? 'Select a course' : 'No matching courses'}</option>
              {lookup.data?.map(c => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}
            </SelectInput></label>
            {lookup.isError && <p role="alert">Course search failed. Please try again.</p>}
          </>}
          <label><input type="checkbox" name="isNptel" defaultChecked={entry?.isNptel} /> NPTEL course</label>
          <label>Status<SelectInput name="status" defaultValue={entry?.status}>{choices(['PRESCRIBED','COMPLETED'])}</SelectInput></label>
          <label>Grade on completion<Input name="grade" maxLength={12} defaultValue={entry?.grade ?? ''} /></label>
          {entry && <label className="text-red-700 dark:text-red-300"><input type="checkbox" checked={removing} onChange={e => setRemoving(e.target.checked)} /> Remove this course from the record</label>}
        </>}
        {editor.kind === 'review' && <>
          <label>Semester<Input name="semesterLabel" required maxLength={60} placeholder="Odd 2026" defaultValue={review?.semesterLabel} /></label>
          <label>Review type<SelectInput name="reviewType" defaultValue={review?.reviewType}>{choices(['PROGRESS_REPORT','SEMINAR_1','SEMINAR_2'])}</SelectInput></label>
          <label>Review date<Input type="date" required name="reviewDate" defaultValue={review?.reviewDate.slice(0,10)} /></label>
          <label>Topic<Input name="topicTitle" maxLength={240} defaultValue={review?.topicTitle ?? ''} /></label>
          <label>Outcome<SelectInput name="outcome" defaultValue={review?.outcome ?? ''} required>
            <option value="">Select outcome</option>{choices(['SATISFACTORY','NEEDS_IMPROVEMENT','COMPLETED'])}</SelectInput></label>
          <label>Remarks<textarea className="block w-full rounded-md border border-border bg-canvas-surface p-3" name="remarks" rows={3} maxLength={4000} defaultValue={review?.remarks ?? ''} /></label>
          <label><input type="checkbox" name="isPublished" /> Publish final review and notify the scholar</label>
        </>}
        {save.error && <p role="alert" className="text-red-700 dark:text-red-300">{save.error.message}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button type="submit" disabled={save.isPending || (editor.kind === 'course' && !entry && !courseId)}>{removing ? 'Confirm removal' : 'Save record'}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
