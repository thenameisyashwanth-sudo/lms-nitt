import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, ArrowLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { doctoralLabel as label } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PaginationBar, Skeleton } from '@/components/ui/skeleton';

type Unit = { code: string; name: string };
type Student = {
  id: string; rollNumber: string; user: { fullName: string; isActive: boolean; avatarUrl: string | null };
  department: Unit; programme: Unit & { level: string }; admissionYear: number; currentSemester: number; section: string;
};
type Course = { code: string; title: string; credits: number };
type Offering = {
  id: string; course: Course; section: string;
  semester: { name: string; startDate: string; academicYear: { label: string } };
};
type Details = Student & {
  marksheets: number[];
  user: { email: string; phone: string | null };
  address: { permanentAddress: string | null; correspondenceAddress: string | null } | null;
  enrolments: { courseOffering: Offering; enrolledAt: string; isActive: boolean }[];
  marks: { id: string; marksObtained: string | null; isAbsent: boolean; publishedAt: string | null;
    component: { name: string; maxMarks: string; weightage: string; courseOffering: Offering } }[];
  projects: { id: string; title: string; academicTerm: string;
    reviews: { reviewNumber: number; marks: string | null; scheduledAt: string }[] }[];
  researchArea: string | null; researchStage: string | null; provisionalRegDate: string | null;
  prescribedCourses: { course: Course; status: string; grade: string | null; isNptel: boolean }[];
  phdEvaluations: { evaluationType: string; outcome: string; evaluationDate: string | null }[];
  progressReviews: { id: string; reviewType: string; semesterLabel: string; outcome: string; reviewDate: string }[];
};
const date = (v: string | null) => v ? new Date(v).toLocaleDateString('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
}) : 'Not recorded';
const options = { gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false };

// Fictional portraits only for seeded demo identities.
const demoStudents = new Set([
  '106124001:Aravindh Subramanian',
  '406125003:Karthikeyan Venkataraman',
  '406125004:Ananya Krishnan',
]);

function StudentPhoto({ student, large = false }: { student: {rollNumber:string; user:{fullName:string; avatarUrl?:string|null}}; large?: boolean }) {
  const { avatarUrl, fullName } = student.user;
  const [failed, setFailed] = useState<string | null>(null);
  const size = large ? 'h-28 w-24 text-2xl' : 'h-20 w-16 text-lg';
  const frame = size + ' shrink-0 rounded-md border border-border bg-canvas-subtle';
  if (avatarUrl && avatarUrl !== failed && /^https?:\/\//i.test(avatarUrl)) {
    return <img src={avatarUrl} referrerPolicy="no-referrer" alt={`Profile photo of ${fullName}`}
      className={frame + ' object-cover object-top'} onError={() => setFailed(avatarUrl)} />;
  }
  if (import.meta.env.DEV && !avatarUrl && demoStudents.has(student.rollNumber + ':' + fullName)) {
    const src = `${import.meta.env.BASE_URL}src/assets/demo-students/${student.rollNumber}.jpg`;
    if (failed !== src) return <img src={src} alt={`Demo portrait of ${fullName}`}
      className={frame + ' object-cover object-top'} onError={() => setFailed(src)} />;
  }
  const initials = fullName.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return <span role="img" aria-label="Photo unavailable" className={frame + ' flex flex-col items-center justify-center gap-1 font-semibold text-text-secondary'}>
    {initials}<span className="text-[10px] font-normal">No photo</span>
  </span>;
}

type DirectoryData = {
  departments: (Unit & { counts: Record<'students'|'faculty'|'courses'|'programmes', number> })[];
  staff: {
    fullName: string; email: string; avatarUrl: string | null;
    appointments: {title:string; since:string; department?:string}[];
    facultyProfile: null | {
      employeeCode:string; designation:string; department:Unit;
      courseAssignments:{courseOffering:{course:{code:string; title:string}; section:string}}[];
      _count:{supervisedProjects:number; phdCommittees:number};
    };
  }[];
};

function DirectoryResults({group, query, assignment}: {group:string; query:string; assignment?:string}) {
  const [page, setPage] = useState(1);
  const lookup = useQuery({
    ...options, queryKey:['office-directory',assignment,group,query,page],
    queryFn:({signal}) => apiRequest<DirectoryData>('/student-records/directory', {
      method:'POST', body:JSON.stringify({group,query,page}), signal,
    }),
  });
  if (lookup.isFetching) return <Skeleton className="h-28"/>;
  if (!lookup.data) return <p role="alert">Directory unavailable. <Button variant="outline" onClick={()=>lookup.refetch()}>Retry</Button></p>;
  const {staff, departments} = lookup.data.data;
  return <div className="space-y-6">
    {group !== 'Departments' && <section className="space-y-4">
      <h2 className="text-lg font-semibold" aria-live="polite">Staff and officers · {lookup.data.meta?.total}</h2>
      {!staff.length && <p className="text-sm text-text-secondary">No matching staff or officers.</p>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {staff.map(person=>{
          const f = person.facultyProfile;
          return <details key={person.email} className="group rounded-lg border border-border bg-canvas-surface">
            <summary className="flex cursor-pointer list-none items-center gap-4 p-5">
              <StudentPhoto student={{user:person,rollNumber:''}}/>
              <span className="min-w-0 flex-1 break-words">
                <strong className="block">{person.fullName}</strong>
                <span className="mt-1 block text-sm text-text-secondary">{person.appointments.map(a=>a.title).join(' · ')}</span>
                {f && <span className="mt-1 block text-sm">{f.department.code} · {f.employeeCode}</span>}
                <span className="mt-1 block text-sm text-text-secondary">{person.email}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 group-open:rotate-90"/>
            </summary>
            <div className="space-y-3 border-t border-border p-5 text-sm">
              {f && <p>{f.designation} · {f.department.name}</p>}
              <h3 className="font-semibold">Active appointments</h3>
              {person.appointments.map(a=><p key={a.title+(a.department??'')}>{a.title} {a.department} · Since {new Date(a.since).toLocaleDateString('en-IN')}</p>)}
              {f && <>
                <h3 className="font-semibold">Current teaching</h3>
                {!f.courseAssignments.length && <p>No current courses assigned.</p>}
                {f.courseAssignments.map(({courseOffering:o})=><p key={o.course.code+o.section}>{o.course.code} · {o.course.title} · Section {o.section}</p>)}
                <p className="border-t border-border pt-3">Projects supervised: {f._count.supervisedProjects} · Doctoral scholars guided: {f._count.phdCommittees}</p>
              </>}
            </div>
          </details>;
        })}
      </div>
      {(lookup.data.meta?.total ?? 0)>12 && <PaginationBar meta={lookup.data.meta} onPageChange={setPage}/>}
    </section>}
    {(departments.length>0 || group==='Departments') && <section className="space-y-4">
      <h2 className="text-lg font-semibold">Departments · {departments.length}</h2>
      {!departments.length && <p>No departments found.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {departments.map(d=><article key={d.code} className="rounded-lg border border-border bg-canvas-surface p-5">
          <h3 className="font-semibold">{d.code} · {d.name}</h3>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 sm:grid-cols-4">
            {(['students','faculty','programmes','courses'] as const).map(k=><div key={k}>
              <dt className="text-xs capitalize text-text-secondary">{k}</dt>
              <dd className="mt-1 font-semibold tabular-nums">{d.counts[k]}</dd>
            </div>)}
          </dl>
        </article>)}
      </div>
    </section>}
  </div>;
}

export default function StudentRecords() {
  const { activeAssignment } = useAuth();
  const director = import.meta.env.DEV && activeAssignment?.roleCode === 'DIRECTOR';
  const [category, setCategory] = useState('All');
  const group = director ? category : 'Students';
  const [input, setInput] = useState('');
  const [filters, setFilters] = useState({ query: '', page: 1 });
  const term = input.trim().replace(/\s+/g, ' ');
  const minimum = import.meta.env.DEV ? 1 : 2;
  const pending = term !== filters.query;
  useEffect(() => {
    if (!pending || term.length < minimum) return;
    const timer = window.setTimeout(() => setFilters({query:term,page:1}), 250);
    return () => window.clearTimeout(timer);
  }, [pending, term, minimum]);
  const [id, setId] = useState('');
  const search = useQuery({
    ...options, queryKey: ['student-search', activeAssignment?.id, filters],
    enabled: !pending && !!filters.query && (group === 'All' || group === 'Students'),
    queryFn: ({ signal }) => apiRequest<Student[]>('/student-records/search', {
      method: 'POST', body: JSON.stringify(filters), signal,
    }),
  });
  const record = useQuery({
    ...options, queryKey: ['student-record', activeAssignment?.id, id], enabled: !!id,
    queryFn: async ({ signal }) => (await apiRequest<Details>('/student-records/' + id, { signal })).data,
  });
  const current = id ? record : search;
  const office = activeAssignment?.roleCode === 'DIRECTOR' ? 'Director' : 'Registrar';
  const today = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata',
  }).format(new Date());

  return <div className="mx-auto w-full max-w-6xl space-y-6">
    {id ? <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="workspace-title">Student history</h1>
      <Button variant="outline" onClick={() => setId('')}><ArrowLeft size={16}/>Back to results</Button>
    </header> : <section aria-labelledby="records-heading">
      <header className="relative isolate overflow-hidden rounded-t-xl border-b-[3px] border-[#b29559] bg-[#0b1f3a] px-5 py-7 text-white sm:px-8 sm:py-9">
        <img src="/nitt-campus.jpg" alt="" className="absolute inset-y-0 right-0 -z-20 h-full w-3/5 object-cover object-[center_28%]" />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#0b1f3a_40%,rgba(11,31,58,0.88)_55%,rgba(11,31,58,0.15)_100%)]" />
        <p className="flex items-center gap-3 text-sm font-medium text-[#f0d8a6]">
          <span className="h-px w-7 bg-[#cfaf70]" />Office of the {office}
        </p>
        <h1 id="records-heading" className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{director ? 'Institute directory' : 'Student records'}</h1>
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-100"><CalendarDays size={16} aria-hidden="true"/>{today}</p>
      </header>
      <form role="search" className="rounded-b-xl border border-t-0 border-border bg-canvas-surface p-5 sm:p-8" onSubmit={e => {
        e.preventDefault();
        const query = term;
        if (query.length < minimum) return;
        if (filters.query === query && filters.page === 1 && (group==='All'||group==='Students')) void search.refetch();
        else setFilters({ query, page: 1 });
      }}>
        {director && <div role="group" aria-label="Directory sections" className="mb-5 flex flex-wrap gap-2">
          {['All','Students','Faculty','HoDs','Offices','Departments'].map(item=>
            <Button key={item} type="button" size="sm" aria-pressed={group===item}
              variant={group===item?'default':'outline'} onClick={()=>{setCategory(item);setFilters({...filters,page:1});}}>
              {item==='Offices'?'Dean & Registrar':item}
            </Button>)}
        </div>}
        <label htmlFor="student-lookup" className="block text-base font-semibold text-text-primary">{director ? 'Search the directory' : 'Find a student'}</label>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden="true" size={19} className="pointer-events-none absolute left-4 top-1/2 z-10 -translate-y-1/2 text-text-muted" />
            <Input id="student-lookup" className="h-12 pl-11 text-base" type="search" autoComplete="off"
              aria-describedby="lookup-help" value={input} minLength={minimum} maxLength={100}
              onChange={e => {
                setInput(e.target.value);
                if (!e.target.value.trim()) setFilters({query:'',page:1});
              }} placeholder={director ? 'Name, roll number, employee ID or email' : 'Name, roll number or email'} />
          </div>
          {input && <Button className="h-12" type="button" variant="outline" onClick={() => {
              setInput(''); setFilters({ query: '', page: 1 });
            }}>Clear</Button>}
        </div>
        <p id="lookup-help" className="mt-3 text-sm text-text-secondary">Results update as you type. You can also search by department, {director ? 'designation or programme' : 'programme or course'}.</p>
      </form>
    </section>}
    {pending ? <p role="status" className="text-sm text-text-secondary">{term.length < minimum ? 'Enter at least two characters.' : 'Searching…'}</p> : current.isFetching ? <Skeleton className="h-28"/> : current.isError ?
      <p role="alert" className="flex w-full flex-wrap items-center justify-between gap-3 break-words text-sm text-rose-800 dark:text-rose-200">{current.error.message} <Button variant="outline" onClick={() => current.refetch()}>Retry</Button></p> :
      id ? record.data && <StudentHistory student={record.data}/> :
      (group==='All'||group==='Students') && search.data && <section className="space-y-4">
        <h2 className="break-words text-base font-semibold" aria-live="polite">Students · {search.data.meta?.total} matching “{filters.query}”</h2>
        {!search.data.data.length && <p>No matching students.</p>}
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {search.data.data.map(s => <button key={s.id} onClick={() => setId(s.id)}
            className="group flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-canvas-surface text-left text-sm transition-colors hover:border-[#b29559]">
            <span className="flex w-full flex-1 items-center gap-4 p-5">
              <StudentPhoto student={s}/>
              <span className="min-w-0 break-words">
                <strong className="block text-base">{s.user.fullName}</strong>
                <span className="mt-1 block font-mono text-sm font-semibold text-[color:var(--brand-primary)]">{s.rollNumber}</span>
                <span className="mt-2 block text-text-secondary">{s.programme.name}</span>
              </span>
            </span>
            <span className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-border bg-canvas-subtle px-5 py-3 text-xs">
              <span className="text-text-secondary">{s.department.code} · {s.admissionYear} intake{s.programme.level !== 'PHD' && ` · Sem ${s.currentSemester}`}</span>
              <span className="inline-flex items-center gap-1 font-semibold text-[color:var(--brand-primary)] group-hover:underline">View history <ChevronRight size={14}/></span>
            </span>
          </button>)}
        </div>
        <PaginationBar meta={search.data.meta} onPageChange={page => setFilters({ ...filters, page })}/>
      </section>}
    {!pending && !id && director && group!=='Students' && (group!=='All'||filters.query) &&
      <DirectoryResults key={group+filters.query} group={group} query={filters.query} assignment={activeAssignment?.id}/>}
  </div>;
}

function StudentHistory({ student: s }: { student: Details }) {
  const [error, setError] = useState('');
  const offerings = new Map([...s.enrolments.map(e => e.courseOffering), ...s.marks.map(m => m.component.courseOffering)].map(o => [o.id, o]));
  const courses = [...offerings.values()].sort((a,b) => b.semester.startDate.localeCompare(a.semester.startDate));
  return <article className="space-y-5 break-words text-sm">
    <Card>
      <CardHeader className="flex-row items-center gap-4 space-y-0">
        <StudentPhoto student={s} large/>
        <div className="min-w-0 space-y-1">
          <h2 className="text-xl font-semibold">{s.user.fullName}</h2>
          <p className="font-mono font-semibold text-[color:var(--brand-primary)]">{s.rollNumber}</p>
          <p>{s.programme.name} · {s.department.name}</p>
          <p className="text-xs text-text-secondary">{s.user.isActive ? 'Active account' : 'Inactive account'}</p>
        </div>
      </CardHeader>
      <CardContent><dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ['Admission year',s.admissionYear],
          ...(s.programme.level === 'PHD' ? [] : [['Semester / Section',s.currentSemester + ' / ' + s.section]]),
          ['Programme',s.programme.code], ['Institutional email',s.user.email], ['Phone',s.user.phone],
          ['Department',s.department.code], ['Permanent address',s.address?.permanentAddress],
          ['Correspondence address',s.address?.correspondenceAddress],
        ].map(([key,val]) => <div key={key} className="min-w-0"><dt className="text-xs text-text-secondary">{key}</dt>
          <dd className="mt-1 whitespace-pre-line break-words font-medium">{val || 'Not recorded'}</dd></div>)}
      </dl></CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Issued marksheets</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {!s.marksheets.length && <p className="text-text-secondary">No official marksheets on file.</p>}
        {s.marksheets.map(term => <Button variant="outline" key={term} onClick={async () => {
          setError('');
          try {
            await downloadAuthorizedFile('/student-records/' + s.id + '/marksheets/' + term, 'semester-' + term + '.pdf');
          } catch { setError('The marksheet could not be downloaded. Check availability and try again.'); }
        }}>Semester {term} · PDF</Button>)}
        {error && <p role="alert" className="w-full break-words text-sm text-rose-800 dark:text-rose-200">{error}</p>}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Enrolment history and published marks</CardTitle>
        <p className="text-xs text-text-secondary">LMS assessment records only. Official semester marksheets and transcripts are issued separately.</p>
      </CardHeader>
      {!courses.length && <CardContent>No enrolments or published marks recorded.</CardContent>}
      {courses.map(o => {
        const enrolment = s.enrolments.find(e => e.courseOffering.id === o.id);
        const marks = s.marks.filter(m => m.component.courseOffering.id === o.id);
        return <section className="space-y-2 border-b border-border p-4 last:border-0" key={o.id}>
          <p className="text-xs text-text-secondary">{o.semester.name} · {o.semester.academicYear.label} · Section {o.section} · {o.course.credits} credits</p>
          <h3 className="font-semibold">{o.course.code} · {o.course.title}</h3>
          {enrolment && <p className="text-xs">{enrolment.isActive ? 'Active' : 'Inactive'} enrolment · {date(enrolment.enrolledAt)}</p>}
          {!marks.length ? <p className="text-text-muted">No published marks.</p> :
            marks.map(m => <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-canvas px-3 py-2">
              <span>{m.component.name} · {m.component.weightage}% weight <small className="block text-text-secondary">Published {date(m.publishedAt)}</small></span>
              <strong>{m.isAbsent ? 'Absent' : (m.marksObtained ?? '—') + ' / ' + m.component.maxMarks}</strong>
            </div>)}
        </section>;
      })}
    </Card>
    {s.projects.map(p => <Card key={p.id}><CardHeader><CardTitle>Project · {p.title}</CardTitle>{p.academicTerm}</CardHeader>
      <CardContent>{p.reviews.length ? p.reviews.map(r => <p key={r.reviewNumber}>Review {r.reviewNumber} · {date(r.scheduledAt)} · {r.marks ?? '—'} / 100</p>) : 'No published reviews.'}</CardContent></Card>)}
    {(s.researchArea || s.provisionalRegDate || s.researchStage || s.prescribedCourses.length || s.phdEvaluations.length || s.progressReviews.length) ?
      <Card><CardHeader><CardTitle>Doctoral record</CardTitle>
        <p>{[s.researchArea, s.researchStage && label(s.researchStage),
          s.provisionalRegDate && 'Registered ' + date(s.provisionalRegDate)].filter(Boolean).join(' \u00b7 ')}</p>
      </CardHeader><CardContent className="space-y-3">
        {s.prescribedCourses.map(c => <p key={c.course.code}>{c.course.code} · {c.course.title} {c.isNptel && '(NPTEL)'} · {label(c.status)} {c.grade && '· Grade ' + c.grade}</p>)}
        {s.phdEvaluations.map(e => <p key={e.evaluationType}>{label(e.evaluationType)} · {date(e.evaluationDate)} · {label(e.outcome)}</p>)}
        {s.progressReviews.map(r => <p key={r.id}>{label(r.reviewType)} · {r.semesterLabel} · {date(r.reviewDate)} · {label(r.outcome)}</p>)}
      </CardContent></Card> : null}
  </article>;
}
