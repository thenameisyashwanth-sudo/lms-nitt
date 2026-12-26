import { dayPath, todayIST, type DayData } from './DayChanges';
import { CommitteeStatus } from './CommitteeStatus';
import { doctoralLabel } from '@/lib/utils';
import { ResearchTimeline } from './ResearchTimeline';
import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  CalendarRange,
  GraduationCap,
  Users,
  ChevronRight,
  Clock,
  FileBarChart2,
  MapPin,
  Megaphone,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import {
  formatAppointmentSubtitle,
  formatDayName,
  formatMaterialCategory,
  formatMaterialStatus,
} from '@/lib/utils';
import type {
  LearningMaterial,
  PhdScholarItem,
  ProjectsListResponse,
  RoleCode,
} from '@/types/lms';

interface DashboardSummary {
  academicContext: {
    currentAcademicYear: string;
    activeSemester: string;
    academicNoticeBanner?: string | null;
    todayDayOfWeek?: number;
  };
  counts: {
    departments: number;
    programmes: number;
    courses: number;
    courseOfferings: number;
    activeUsers: number | null;
    activeDelegations: number | null;
    activeProjects: number | null;
    phdScholarsInScope: number | null;
    todaysScheduleCount: number;
  };
  timetableGovernance?: {
    publishedTimetables: number;
  } | null;
  facultySummary?: {
    assignedCoursesCount: number;
    enrolledStudentsCount: number;
    draftComponentsCount: number;
  } | null;
  studentSummary?: {
    enrolledCoursesCount: number;
    availableMaterialsCount: number;
  } | null;
  systemSummary?: {
    totalMaterials: number;
    storageUsedMb: number;
    totalAuditEvents: number;
  } | null;
  todaysSchedule: Array<{
    id: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    slotLabel: string | null;
    courseOffering: {
      id: string;
      section: string;
      course: { id: string; code: string; title: string };
    };
    faculty: {
      id: string;
      user: { id: string; fullName: string };
    };
    room: {
      id: string;
      code: string;
      building: string;
    };
  }>;
  myEnrolments: Array<{
    id: string;
    courseOffering: {
      id: string;
      section: string;
      batchLabel: string | null;
      course: { code: string; title: string; credits: number; department: { code: string } };
      semester: { name: string };
      facultyAssignments: Array<{ faculty: { user: { fullName: string } } }>;
    };
  }>;
  myOfferings: Array<{
    id: string;
    courseOffering: {
      id: string;
      section: string;
      batchLabel: string | null;
      course: { code: string; title: string; credits: number; department: { code: string } };
      semester: { name: string };
      _count: { enrolments: number };
    };
  }>;
  myPhdCommittees: Array<{
    id: string;
    committeeRole: string;
    student: {
      id: string;
      rollNumber: string;
      user: { fullName: string; email: string };
      programme: { code: string; name: string };
    };
  }>;
}

function formatSemesterBadge(activeSemester?: string, academicYear?: string): string {
  if (!activeSemester || activeSemester === 'Not configured') {
    return `Odd Semester · ${academicYear || '2026–27'}`;
  }
  const match = activeSemester.match(/^([^(]+)\(([^)]+)\)$/);
  if (match) {
    const term = match[1].trim();
    const yr = match[2].trim().replace('-', '–');
    const cleanTerm = term.replace(/\s+\d{4}$/, ' Semester');
    return `${cleanTerm} · ${yr}`;
  }
  return activeSemester;
}

function getIstDayInfo(): { dayNum: number; isSunday: boolean } {
  const shortDay = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
  }).format(new Date());
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const d = map[shortDay] ?? new Date().getDay();
  return { dayNum: d === 0 ? 1 : d, isSunday: d === 0 };
}

export function DashboardPage() {
  const { user, activeAssignment, hasPermission } = useAuth();
  const committeeView = activeAssignment?.scopeType === 'PHD_COMMITTEE';
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const { dayNum: todayDayNum, isSunday } = getIstDayInfo();

  const { data, isLoading, isError, refetch } = useQuery({
    enabled: !committeeView,
    queryKey: ['dashboard-summary', todayIST(), activeAssignment?.id],
    queryFn: async () =>
      (await apiRequest<DashboardSummary>('/dashboard/summary')).data,
  });

  const roleCode: RoleCode = activeAssignment?.roleCode ?? 'STUDENT';
  const isStudentRole = roleCode === 'STUDENT';
  const isPhdStudent = isStudentRole && user?.programme?.level === 'PHD';

  const showMaterials = !isPhdStudent &&
    (roleCode === 'STUDENT' || roleCode === 'FACULTY') &&
    (hasPermission('material:view_published') || hasPermission('material:view_metadata'));

  const materials = useQuery({
    queryKey: ['dashboard-materials', user?.id, activeAssignment?.id],
    enabled: showMaterials,
    queryFn: async () => (await apiRequest<LearningMaterial[]>('/materials?page=1&limit=4')).data,
  });

  const canViewTimetable = hasPermission('timetable:view_published');
  const canViewProjectsPhd =
    roleCode !== 'ADMIN' &&
    (hasPermission('project:view_own_results') ||
      hasPermission('project:schedule_review') ||
      hasPermission('phd:view'));

  const myPhdQuery = useQuery({
    queryKey: ['dashboard-my-phd', activeAssignment?.id],
    enabled: canViewProjectsPhd && isPhdStudent && !!activeAssignment,
    queryFn: async () => (await apiRequest<PhdScholarItem[]>(
      `/phd/scholars?assignmentId=${activeAssignment!.id}`
    )).data,
  });

  const myProjectsQuery = useQuery({
    queryKey: ['dashboard-my-projects', activeAssignment?.id],
    enabled:
      !committeeView && canViewProjectsPhd && !isPhdStudent && (roleCode === 'STUDENT' || roleCode === 'FACULTY'),
    queryFn: async () => (await apiRequest<ProjectsListResponse>('/projects')).data,
  });

  const [date, setDate] = useState(todayIST);
  useEffect(() => {
    const timer = setInterval(() => setDate(todayIST()), 15000);
    return () => clearInterval(timer);
  }, []);
  const datedSchedule = useQuery({
    queryKey: ['day', activeAssignment?.id, date],
    enabled: canViewTimetable && !committeeView && (roleCode === 'FACULTY' || isStudentRole),
    queryFn: async () => (await apiRequest<DayData>(dayPath + '?from=' + date + '&to=' + date)).data,
    refetchInterval: 15000,
  });
  const dailyClasses = datedSchedule.data?.entries ?? [];
  const todaysEntries = dailyClasses.filter(s => !s.cancelled);
  const profileName = user?.fullName.trim();
  const semesterLabel = formatSemesterBadge(
    data?.academicContext.activeSemester,
    data?.academicContext.currentAcademicYear
  );
  const noticeBanner = data?.academicContext.academicNoticeBanner;

  if (committeeView) {
    return (
      <div className="space-y-6">
        <h1 className="workspace-title">Welcome, {profileName}</h1>
        <Card>
          <CardHeader><CardTitle>Doctoral Committee</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p>{activeAssignment.scopeLabel}</p>
            <Link className="font-semibold underline underline-offset-4" to="/projects-phd?tab=phd">
              View research profile
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const phdScholar = myPhdQuery.data?.find(s => s.userId === user?.id) ?? null;

  const metrics: Array<[string, string | number | undefined | null]> = isPhdStudent
    ? [
        ['Committee appointments', phdScholar?.committees.length ?? 0],
        ['Registered courses', data?.studentSummary?.enrolledCoursesCount ?? 0],
      ]
    : roleCode === 'STUDENT'
    ? [
        ['Enrolled courses', data?.studentSummary?.enrolledCoursesCount],
        ['Course materials', data?.studentSummary?.availableMaterialsCount],
        ['Active projects', data?.counts.activeProjects],
      ]
    : roleCode === 'FACULTY'
    ? [
        ['Assigned courses', data?.facultySummary?.assignedCoursesCount],
        ['Enrolled students', data?.facultySummary?.enrolledStudentsCount],
        ['Ph.D. committees', data?.myPhdCommittees.length ?? 0],
      ]
    : roleCode === 'HOD'
    ? [
        ['Department courses', data?.counts.courses],
        ['Active offerings', data?.counts.courseOfferings],
        ['Published timetables', data?.timetableGovernance?.publishedTimetables],
        ['Ph.D. scholars', data?.counts.phdScholarsInScope],
      ]
    : roleCode === 'DEAN_ACADEMICS'
    ? [
        ['Departments', data?.counts.departments],
        ['Active courses', data?.counts.courses],
        ['Published timetables', data?.timetableGovernance?.publishedTimetables],
        ['Active projects',data?.counts.activeProjects],
      ]
    : [
        ['Active accounts', data?.counts.activeUsers],
        ['Active delegations', data?.counts.activeDelegations],
        ['Departments', data?.counts.departments],
        ['Audit events', data?.systemSummary?.totalAuditEvents],
      ];

  const headerActions = isPhdStudent
    ? [
        { label: 'My research', to: '/projects-phd', icon: GraduationCap },
        { label: 'Course materials', to: '/materials', icon: BookOpen },
      ]
    : roleCode === 'STUDENT' || roleCode === 'FACULTY'
    ? [
        { label: 'Learning materials', to: '/materials', icon: BookOpen },
        { label: 'Marks & results', to: '/assessments', icon: FileBarChart2 },
      ]
    : roleCode === 'HOD'
    ? [
        { label: 'Move working day', to: '/timetable?tab=day-changes', icon: CalendarRange },
        { label: 'Department report', to: '/reports', icon: FileBarChart2 },
      ]
    : roleCode === 'DEAN_ACADEMICS'
    ? [
        { label: 'Published timetables', to: '/timetable', icon: CalendarRange },
        { label: 'Institute reports', to: '/reports', icon: FileBarChart2 },
      ]
    : [
        { label: 'Users & settings', to: '/admin/users', icon: Users },
        { label: 'System report', to: '/reports', icon: FileBarChart2 },
      ];


  return (
    <div className="space-y-6">
      {/* Optional Campus Notice Banner */}
      {noticeBanner && !bannerDismissed && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-amber-300/60 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-950 dark:text-amber-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <Megaphone className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <span className="font-medium leading-relaxed">{noticeBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss campus notice"
            className="rounded p-1 text-amber-700 hover:bg-amber-200/50 dark:text-amber-300"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Institutional Welcome Header */}
      <header className="space-y-5">
        <div className="min-w-0">
          <h1 className="break-words font-sans text-2xl font-semibold tracking-tight text-text-primary">
            {profileName ? `Welcome, ${profileName}` : 'Welcome'}
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {isPhdStudent ? 'Ph.D. Scholar · ' + (user?.department?.code ?? 'NIT Tiruchirappalli') : formatAppointmentSubtitle(activeAssignment)} · {semesterLabel}
          </p>
        </div>
        <nav aria-label="Dashboard shortcuts" className="grid gap-2 sm:grid-cols-3 sm:gap-4">
          {[{ label: 'Academic calendar', to: '/academic-calendar', icon: CalendarDays }, ...headerActions].map(({ label, to, icon: Icon }, index) => (
            <Link
              key={to}
              to={to}
              className={`group flex min-h-14 items-center gap-3 rounded-xl border bg-gradient-to-r to-canvas-surface px-4 py-3 shadow-sm transition-shadow hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 sm:min-h-[4.75rem] xl:gap-4 xl:px-5 ${[
                'border-[#ccdaeb] from-[#eaf1fb] text-[#254f87] dark:border-blue-900 dark:from-blue-950 dark:text-blue-300',
                'border-[#c0dfda] from-[#e4f4ef] text-[#12685f] dark:border-teal-900 dark:from-teal-950 dark:text-teal-300',
                'border-[#e8d8ba] from-[#fbf2df] text-[#895911] dark:border-amber-900 dark:from-amber-950 dark:text-amber-300',
              ][index]}`}
            >
              <Icon aria-hidden="true" strokeWidth={1.7} className="size-5 shrink-0 sm:size-6" />
              <span className="flex-1 text-[0.9375rem] font-semibold leading-snug text-text-primary xl:text-base">{label}</span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
            </Link>
          ))}
        </nav>
      </header>

      {isPhdStudent && phdScholar && <ResearchTimeline scholar={phdScholar} />}

      {/* Role-Specific Metric Strip (All 6 Accounts) */}
      {isError ? (
        <Card className="p-6 flex items-center justify-between gap-4 border-rose-200 dark:border-rose-900">
          <p className="text-sm text-[#BE123C] dark:text-[#FDA4AF]">
            Unable to load dashboard summary. Please retry.
          </p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Retry
          </Button>
        </Card>
      ) : isLoading ? (
        <Skeleton className="h-24" />
      ) : (
        <dl className={`grid overflow-hidden rounded-lg border border-border bg-border gap-px ${metrics.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4'}`}>
          {metrics.map(([label, value]) => (
            <div key={label} className="flex flex-row items-center justify-between gap-2 bg-canvas-surface px-4 py-4 sm:flex-col-reverse sm:items-start sm:px-5">
              <dt className="text-xs text-text-secondary">{label}</dt>
              <dd className="text-2xl font-semibold leading-none tabular-nums text-text-primary">
                {value ?? '—'}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/* Balanced 2-Column Role Workspaces */}
      <div className="grid items-start gap-5 min-[1152px]:grid-cols-2">
        {/* 1. Ph.D. Scholar Primary Panels */}
        {isPhdStudent && (
          <>
            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>Doctoral committee</CardTitle>
                  <CardDescription>
                    {phdScholar
                      ? `${phdScholar.rollNumber} · ${phdScholar.department.code} · Admitted ${phdScholar.admissionYear}`
                      : 'Assigned academic advisory panel'}
                  </CardDescription>
                </div>
                <Badge variant="navy">{phdScholar?.programme.code ?? 'Ph.D.'}</Badge>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {myPhdQuery.isLoading ? (
                  <Skeleton className="h-24" />
                ) : phdScholar ? (
                  <>
                  <CommitteeStatus scholar={phdScholar} />
                  <Link className="block text-sm font-medium underline underline-offset-4" to="/projects-phd">View research profile</Link>
                  {phdScholar.committees.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-text-primary truncate">
                          {c.faculty.user.fullName}
                        </div>
                        <div className="text-[11px] text-text-muted truncate">
                          {c.faculty.designation} · {c.faculty.designation}
                        </div>
                      </div>
                      <Badge variant="default" className="shrink-0">
                        {doctoralLabel(c.committeeRole)}
                      </Badge>
                    </div>
                  ))}
                  </>
                ) : (
                  <div className="py-4 text-center text-text-muted">
                    Committee information is unavailable.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>Registered courses</CardTitle>
                  <CardDescription>
                    Classes for {semesterLabel}
                  </CardDescription>
                </div>
                <Link
                  to="/timetable"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  View timetable
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {data?.myEnrolments && data.myEnrolments.length > 0 ? (
                  data.myEnrolments.map((enr) => (
                    <div
                      key={enr.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-text-primary truncate">
                          {enr.courseOffering.course.code} — {enr.courseOffering.course.title}
                        </div>
                        <div className="text-[11px] text-text-muted">
                          Sec {enr.courseOffering.section} ·{' '}
                          {enr.courseOffering.facultyAssignments
                            .map((fa) => fa.faculty.user.fullName)
                            .join(', ') || 'TBA'}
                        </div>
                      </div>
                      <Badge variant="success">{enr.courseOffering.course.credits} Cr</Badge>
                    </div>
                  ))
                ) : (
                  <div className="rounded-lg border border-border bg-canvas p-4 space-y-1">
                    <div className="font-medium text-text-primary">Research registration</div>
                    <p className="text-text-muted leading-relaxed">
                      No taught course registrations are active in {semesterLabel}. Check
                      Learning Materials or MIS if research credits are added.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}

        {/* 2. UG/PG Student & Faculty Primary Panels */}
        {canViewTimetable && (roleCode === 'FACULTY' || isStudentRole) && (
          <Card>
            <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
              <div>
                <CardTitle>Today's schedule</CardTitle>
                <CardDescription>{new Date(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}</CardDescription>
              </div>
              <Link
                to="/timetable"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
              >
                View timetable
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5">
                {datedSchedule.isSuccess && <NextClass entries={todaysEntries} />}
                {datedSchedule.isLoading ? (
                <Skeleton className="h-24" />
              ) : datedSchedule.isError ? (
                <div role="alert" className="text-sm">
                  Unable to refresh today's schedule.{' '}
                  <button className="underline" onClick={() => datedSchedule.refetch()}>Retry</button>
                </div>
              ) : dailyClasses.length ? (
                dailyClasses.map(slot => (
                  <div key={slot.changeId ?? slot.id} className="space-y-1.5 rounded-lg border border-border bg-canvas p-3 text-sm">
                    <div className="flex flex-wrap justify-between gap-2 font-semibold">
                      <span>{slot.code} · Sec {slot.section}</span>
                      {!slot.cancelled && <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="size-4" />{slot.startTime}–{slot.endTime}
                      </span>}
                    </div>
                    <div>{slot.title}</div>
                    {slot.changeId && (
                      <p className="font-medium text-amber-800 dark:text-amber-300">
                        {slot.cancelled
                          ? slot.newDate && slot.newDate !== date ? 'Moved to ' + slot.newDate
                            : slot.actionType === 'SUBSTITUTE_FACULTY' ? 'Covered by ' + slot.teacher : 'Class cancelled'
                          : slot.actionType === 'SWAP_ROOM' ? 'Room changed'
                            : slot.actionType === 'SUBSTITUTE_FACULTY' ? 'Substitute instructor' : 'Rescheduled'}
                      </p>
                    )}
                    {!slot.cancelled && <div className="flex flex-wrap justify-between gap-2 text-xs text-text-secondary">
                      <span>{slot.teacher}</span>
                      <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{slot.room}</span>
                    </div>}
                  </div>
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-text-muted">
                  No classes scheduled today.
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isStudentRole && !isPhdStudent && (
          <>
            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>My courses</CardTitle>
                  <CardDescription>
                    {user?.studentProfile
                      ? `Roll No: ${user.studentProfile.rollNumber} · ${user.programme?.name ?? ''} · Sem ${user.studentProfile.currentSemester}`
                      : 'Active semester course registrations'}
                  </CardDescription>
                </div>
                <Link
                  to="/assessments"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  Marks & Results
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {data?.myEnrolments && data.myEnrolments.length > 0 ? (
                  data.myEnrolments.map((enr) => (
                    <div
                      key={enr.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {enr.courseOffering.course.code}
                          </span>
                          <span className="font-medium text-text-primary truncate">
                            {enr.courseOffering.course.title}
                          </span>
                          <Badge variant="default">Sec {enr.courseOffering.section}</Badge>
                        </div>
                        <div className="text-xs text-text-muted mt-0.5">
                          Instructor:{' '}
                          {enr.courseOffering.facultyAssignments
                            .map((fa) => fa.faculty.user.fullName)
                            .join(', ') || 'TBA'}
                        </div>
                      </div>
                      <Badge variant="success" className="shrink-0">
                        {enr.courseOffering.course.credits} Credits
                      </Badge>
                    </div>
                  ))
                ) : (
                  <div className="p-4 text-center text-sm text-text-muted">
                    No active course enrolments found for the current semester.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>My projects</CardTitle>
                  <CardDescription>
                    Project details and assigned guides
                  </CardDescription>
                </div>
                <Link
                  to="/projects-phd"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  Open projects
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {myProjectsQuery.isLoading ? (
                  <Skeleton className="h-20" />
                ) : myProjectsQuery.data?.projects.length ? (
                  myProjectsQuery.data.projects.slice(0, 2).map((proj) => {
                    return (
                      <div
                        key={proj.id}
                        className="rounded-lg border border-border bg-canvas p-3.5 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-sm text-text-primary">
                            {proj.title}
                          </span>
                          <Badge variant="navy" className="shrink-0">
                            {proj.academicTerm}
                          </Badge>
                        </div>
                        <div className="text-text-muted">
                          Supervisor: {proj.supervisor.user.fullName}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-lg border border-border bg-canvas p-3.5 text-text-muted">
                    No student project assigned for {semesterLabel}.
                  </div>
                )}

              </CardContent>
            </Card>
          </>
        )}

        {roleCode === 'FACULTY' && (
          <>
            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>Teaching assignments</CardTitle>
                  <CardDescription>
                    Courses assigned to you in {semesterLabel}
                  </CardDescription>
                </div>
                <Link
                  to="/assessments"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  Marks & Results
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {data?.myOfferings && data.myOfferings.length > 0 ? (
                  data.myOfferings.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {item.courseOffering.course.code}
                          </span>
                          <span className="font-medium truncate">
                            {item.courseOffering.course.title}
                          </span>
                          <Badge>Sec {item.courseOffering.section}</Badge>
                        </div>
                        <p className="text-xs text-text-muted mt-0.5">
                          {item.courseOffering.batchLabel || 'Regular Batch'} ·{' '}
                          {item.courseOffering.semester.name}
                        </p>
                      </div>
                      <Badge variant="navy" className="tabular-nums shrink-0">
                        {item.courseOffering._count.enrolments} Enrolled
                      </Badge>
                    </div>
                  ))
                ) : (
                  <div className="p-4 text-center text-sm text-text-muted">
                    No course offerings assigned yet.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>Research supervision</CardTitle>
                  <CardDescription>
                    Ph.D. committees and student project supervision
                  </CardDescription>
                </div>
                <Link
                  to="/projects-phd?tab=phd"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  View scholars
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {data?.myPhdCommittees && data.myPhdCommittees.length > 0 ? (
                  data.myPhdCommittees.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-text-primary truncate">
                          {c.student.user.fullName}
                        </div>
                        <div className="text-[11px] text-text-muted tabular-nums">
                          {c.student.rollNumber} · {c.student.programme.code}
                        </div>
                      </div>
                      <Badge variant="default" className="shrink-0">
                        {doctoralLabel(c.committeeRole)}
                      </Badge>
                    </div>
                  ))
                ) : (
                  <div className="rounded-lg border border-border bg-canvas p-3 text-text-muted">
                    No doctoral committee assignments on record.
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <Link
                    to="/projects-phd"
                    className="rounded-lg border border-border bg-canvas px-3 py-2.5 hover:bg-canvas-subtle transition-colors"
                  >
                    <div className="text-text-muted">Supervised projects</div>
                    <div className="mt-1 text-base font-semibold tabular-nums text-text-primary">
                      {myProjectsQuery.data?.projects.length ?? data?.counts.activeProjects ?? 0}
                    </div>
                  </Link>
                </div>
              </CardContent>
            </Card>
          </>
        )}

        {/* 3. HoD & Dean (Academics) Panels */}
        {(roleCode === 'HOD' || roleCode === 'DEAN_ACADEMICS') && data && (
          <>
            {data.timetableGovernance && (
              <Card>
                <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                  <div>
                    <CardTitle>
                      {roleCode === 'HOD'
                        ? 'Department timetables'
                        : 'Published timetables'}
                    </CardTitle>
                    <CardDescription>
                      {roleCode === 'HOD'
                        ? 'View the department schedule and working-day moves.' : 'View published schedules across departments.'}
                    </CardDescription>
                  </div>
                  <Link
                    to="/timetable"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                  >
                    View timetable
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </CardHeader>
                <CardContent className="text-xs">
                  <div className="rounded-lg border border-border bg-canvas p-3.5">
                    <div className="text-text-muted">Published schedules</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums text-[#047857] dark:text-[#6EE7B7]">
                      {data.timetableGovernance.publishedTimetables}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>
                    {roleCode === 'HOD'
                      ? 'Department projects & research'
                      : 'Institute projects & research'}
                  </CardTitle>
                  <CardDescription>
                    {roleCode === 'HOD'
                      ? 'Projects and doctoral records'
                      : 'Projects and doctoral records across departments'}
                  </CardDescription>
                </div>
                <Link
                  to="/projects-phd"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  View records
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <Link
                  to="/projects-phd"
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5 hover:bg-canvas-subtle transition-colors"
                >
                  <span className="font-medium text-text-primary">Active student projects</span>
                  <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-text-primary">
                    {data.counts.activeProjects ?? 0}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
                <Link
                  to="/projects-phd?tab=phd"
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5 hover:bg-canvas-subtle transition-colors"
                >
                  <span className="font-medium text-text-primary">
                    {roleCode === 'HOD' ? 'Ph.D. scholars in department' : 'Institute Ph.D. scholars'}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-text-primary">
                    {data.counts.phdScholarsInScope ?? 0}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
                <Link
                  to="/reports"
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5 hover:bg-canvas-subtle transition-colors"
                >
                  <span className="font-medium text-text-primary">
                    {roleCode === 'HOD' ? 'Department summary report' : 'Institute reports & exports'}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                    View CSV / Print
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>
                    {roleCode === 'HOD' && data.myOfferings.length > 0
                      ? 'My teaching & schedule'
                      : 'Curriculum overview'}
                  </CardTitle>
                  <CardDescription>
                    {roleCode === 'HOD' && data.myOfferings.length > 0
                      ? `Courses assigned to you in ${semesterLabel}`
                      : roleCode === 'HOD'
                      ? 'Academic catalogue in your department'
                      : 'Academic units across NIT Tiruchirappalli'}
                  </CardDescription>
                </div>
                <Link
                  to={
                    roleCode === 'HOD' && data.myOfferings.length > 0
                      ? '/assessments'
                      : '/academic-data'
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  {roleCode === 'HOD' && data.myOfferings.length > 0 ? 'MIS' : 'Academics'}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {roleCode === 'HOD' && data.myOfferings.length > 0 ? (
                  <>
                    {data.myOfferings.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-text-primary truncate">
                            {item.courseOffering.course.code} — {item.courseOffering.course.title}
                          </div>
                          <div className="text-[11px] text-text-muted">
                            Section {item.courseOffering.section} ·{' '}
                            {item.courseOffering.semester.name}
                          </div>
                        </div>
                        <Badge variant="navy" className="tabular-nums shrink-0">
                          {item.courseOffering._count.enrolments} Enrolled
                        </Badge>
                      </div>
                    ))}
                    <div className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5">
                      <span className="text-text-muted">
                        Classes today ({isSunday ? 'Sunday' : formatDayName(todayDayNum)})
                      </span>
                      <Link
                        to="/timetable"
                        className="font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline tabular-nums"
                      >
                        {todaysEntries.length} {todaysEntries.length === 1 ? 'session' : 'sessions'}
                      </Link>
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-border bg-canvas p-3.5">
                      <div className="text-text-muted">Departments</div>
                      <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                        {data.counts.departments}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border bg-canvas p-3.5">
                      <div className="text-text-muted">Programmes</div>
                      <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                        {data.counts.programmes}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border bg-canvas p-3.5">
                      <div className="text-text-muted">Active courses</div>
                      <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                        {data.counts.courses}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border bg-canvas p-3.5">
                      <div className="text-text-muted">Course offerings</div>
                      <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                        {data.counts.courseOfferings}
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}

        {/* 4. System Administrator Panels */}
        {roleCode === 'ADMIN' && data?.systemSummary && (
          <>
            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>Platform &amp; storage health</CardTitle>
                  <CardDescription>
                    System metrics without exposing restricted academic content
                  </CardDescription>
                </div>
                <Link
                  to="/reports"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  System report
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 text-xs">

                <div className="rounded-lg border border-border bg-canvas p-3.5">
                  <div className="text-text-muted">Repository storage</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                    {data.systemSummary.storageUsedMb} MB
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-canvas p-3.5">
                  <div className="text-text-muted">Logged audit events</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                    {data.systemSummary.totalAuditEvents}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-canvas p-3.5">
                  <div className="text-text-muted">Programmes / Courses</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                    {data.counts.programmes} · {data.counts.courses}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
                <div>
                  <CardTitle>Directory &amp; governance</CardTitle>
                  <CardDescription>
                    User provisioning, delegations, and portal configuration
                  </CardDescription>
                </div>
                <Link
                  to="/admin/users"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  Open admin
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <Link
                  to="/admin/users"
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5 hover:bg-canvas-subtle transition-colors"
                >
                  <span className="flex items-center gap-2 font-medium text-text-primary">
                    <ShieldCheck className="h-4 w-4 text-[#0F294A] dark:text-[#38BDF8]" />
                    Manage users &amp; appointments
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-text-primary">
                    {data.counts.activeUsers ?? 0} active
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
                <Link
                  to="/academic-data"
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5 hover:bg-canvas-subtle transition-colors"
                >
                  <span className="flex items-center gap-2 font-medium text-text-primary">
                    <CalendarDays className="h-4 w-4 text-[#0F294A] dark:text-[#38BDF8]" />
                    Departments, semesters &amp; courses
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-text-primary">
                    {data.counts.courseOfferings} offerings
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
                <Link
                  to="/audit-logs"
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5 hover:bg-canvas-subtle transition-colors"
                >
                  <span className="flex items-center gap-2 font-medium text-text-primary">
                    <FileBarChart2 className="h-4 w-4 text-[#0F294A] dark:text-[#38BDF8]" />
                    Inspect security &amp; activity logs
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-text-muted" />
                </Link>
              </CardContent>
            </Card>
          </>
        )}

        {showMaterials && (<Card>
          <CardHeader className="flex flex-row flex-wrap gap-3 items-center justify-between space-y-0">
            <div>
              <CardTitle>Recent learning materials</CardTitle>
              <CardDescription>Latest course resources shared with your classes</CardDescription>
            </div>
              <Link
                to="/materials"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
              >
                <BookOpen className="h-3.5 w-3.5" />
                All materials
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
          </CardHeader>
          <CardContent>
            {materials.isLoading ? (
                <Skeleton className="h-16" />
              ) : materials.isError ? (
                <Button variant="outline" size="sm" onClick={() => materials.refetch()}>
                  Retry materials
                </Button>
              ) : materials.data?.length ? (
                <div className="space-y-2.5">
                  {materials.data.slice(0, 4).map((m) => (
                    <Link
                      key={m.id}
                      to="/materials"
                      className="flex items-start justify-between gap-3 rounded-lg border border-border bg-canvas px-4 py-3 hover:bg-canvas-subtle transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[11px] text-text-muted">
                          <span className="font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {m.courseOffering.course.code}
                          </span>
                          <span>·</span>
                          <span>{formatMaterialCategory(m.category)}</span>
                          <span>·</span>
                          <span className="tabular-nums">v{m.latestVersionNumber ?? 1}</span>
                        </div>
                        <p className="mt-1 truncate text-sm font-semibold text-text-primary">
                          {m.title}
                        </p>
                      </div>
                      <Badge
                        variant={m.status === 'PUBLISHED' ? 'success' : 'default'}
                        className="shrink-0"
                      >
                        {formatMaterialStatus(m.status)}
                      </Badge>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-text-secondary">No course materials available yet.</p>
            )}
          </CardContent>
        </Card>)}
      </div>
    </div>
  );
}

function NextClass({entries}:{entries:{code:string;startTime:string}[]}) {
  const localTime=()=>new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour12:false});
  const [time,setTime]=useState(localTime);
  useEffect(()=>{const timer=setInterval(()=>setTime(localTime()),15000);return ()=>clearInterval(timer)},[]);
  const minutes=(value:string)=>Number(value.slice(0,2))*60+Number(value.slice(3,5));
  const next=entries.filter(e=>minutes(e.startTime)>minutes(time)).sort((a,b)=>a.startTime.localeCompare(b.startTime))[0];
  if(!next)return null;
  const delta=minutes(next.startTime)-minutes(time);
  return <p className="pb-1 font-semibold text-sm text-teal-800 dark:text-teal-200">Next class &middot; {next.code} in {delta>=60?Math.floor(delta/60)+' h ':''}{delta%60} min</p>;
}
