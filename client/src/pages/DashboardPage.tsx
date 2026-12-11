import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Award,
  BookOpen,
  CalendarDays,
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
import { QueryErrorState } from '@/components/ui/query-error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import {
  formatAppointmentSubtitle,
  formatBytes,
  formatDayName,
  formatMaterialCategory,
  formatMaterialStatus,
  formatPhdEvalType,
  formatPhdOutcome,
  formatProjectReviewStatus,
  formatRelativeTime,
  formatShortDate,
} from '@/lib/utils';
import type {
  LearningMaterial,
  MyMarksResponse,
  NotificationsResponse,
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
    activeCorrectionRequests: number | null;
    totalCorrectionRequests: number | null;
    activeProjects: number | null;
    phdScholarsInScope: number | null;
    todaysScheduleCount: number;
  };
  timetableGovernance?: {
    publishedTimetables: number;
    draftTimetables: number;
    submittedTimetables: number;
    awaitingPublication: number;
    pendingChangeRequests: number;
  } | null;
  facultySummary?: {
    assignedCoursesCount: number;
    enrolledStudentsCount: number;
    draftComponentsCount: number;
  } | null;
  studentSummary?: {
    enrolledCoursesCount: number;
    availableMaterialsCount: number;
    publishedResultsCount: number;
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
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const { dayNum: todayDayNum, isSunday } = getIstDayInfo();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard-summary', todayDayNum, activeAssignment?.id],
    queryFn: async () =>
      (await apiRequest<DashboardSummary>(`/dashboard/summary?dayOfWeek=${todayDayNum}`)).data,
  });

  const roleCode: RoleCode = activeAssignment?.roleCode ?? 'STUDENT';
  const showMaterials =
    (roleCode === 'STUDENT' || roleCode === 'FACULTY') &&
    (hasPermission('material:view_published') || hasPermission('material:view_metadata'));

  const materials = useQuery({
    queryKey: ['dashboard-materials', user?.id, activeAssignment?.id],
    enabled: showMaterials,
    queryFn: async () => apiRequest<LearningMaterial[]>('/materials?page=1&limit=4'),
  });
  const recentMaterialsQuery = materials;

  const notices = useQuery({
    queryKey: ['portal-notifications'],
    enabled: Boolean(user),
    queryFn: async () =>
      (await apiRequest<NotificationsResponse>('/notifications?page=1&limit=25')).data,
  });

  const canViewTimetable = hasPermission('timetable:view_published');
  const canViewOwnMarks = hasPermission('marks:view_own_published');
  const canViewCourseMarks = hasPermission('marks:view_course');
  const isAdminOnly =
    activeAssignment?.roleCode === 'ADMIN' && !canViewCourseMarks && !canViewOwnMarks;

  const myMarksQuery = useQuery({
    queryKey: ['dashboard-my-marks', activeAssignment?.id],
    enabled: canViewOwnMarks && !canViewCourseMarks,
    queryFn: async () => (await apiRequest<MyMarksResponse>('/assessments/my-marks')).data,
  });

  const canViewProjectsPhd =
    roleCode !== 'ADMIN' &&
    (hasPermission('project:view_own_results') ||
      hasPermission('project:schedule_review') ||
      hasPermission('phd:view_own_evaluation') ||
      hasPermission('phd:record_first_semester'));

  const isStudentRole = roleCode === 'STUDENT';
  const isPhdStudent = isStudentRole && user?.programme?.level === 'PHD';

  const myPhdQuery = useQuery({
    queryKey: ['dashboard-my-phd', activeAssignment?.id],
    enabled: canViewProjectsPhd && isPhdStudent,
    queryFn: async () => (await apiRequest<PhdScholarItem[]>('/phd/scholars')).data,
  });

  const myProjectsQuery = useQuery({
    queryKey: ['dashboard-my-projects', activeAssignment?.id],
    enabled:
      canViewProjectsPhd && !isPhdStudent && (roleCode === 'STUDENT' || roleCode === 'FACULTY'),
    queryFn: async () => (await apiRequest<ProjectsListResponse>('/projects')).data,
  });

  const todaysEntries = data?.todaysSchedule ?? [];
  const profileName = user?.fullName.trim();
  const semesterLabel = formatSemesterBadge(
    data?.academicContext.activeSemester,
    data?.academicContext.currentAcademicYear
  );
  const noticeBanner = data?.academicContext.academicNoticeBanner;

  const phdScholar = myPhdQuery.data?.[0] ?? null;
  const publishedMilestonesCount = phdScholar
    ? phdScholar.evaluations.filter((e) => e.isPublished).length
    : 0;

  const metrics: Array<[string, string | number | undefined | null]> = isPhdStudent
    ? [
        ['Published milestones', `${publishedMilestonesCount} / 2`],
        ['Committee members', phdScholar?.committees.length ?? 0],
        ['Registered courses', data?.studentSummary?.enrolledCoursesCount ?? 0],
        ['Unread notices', notices.data?.unreadCount ?? 0],
      ]
    : roleCode === 'STUDENT'
    ? [
        ['Enrolled courses', data?.studentSummary?.enrolledCoursesCount],
        ['Course materials', data?.studentSummary?.availableMaterialsCount],
        ['Published results', data?.studentSummary?.publishedResultsCount],
        ['Active projects', data?.counts.activeProjects],
      ]
    : roleCode === 'FACULTY'
    ? [
        ['Assigned courses', data?.facultySummary?.assignedCoursesCount],
        ['Enrolled students', data?.facultySummary?.enrolledStudentsCount],
        ['Open assessments', data?.facultySummary?.draftComponentsCount],
        ['Ph.D. committees', data?.myPhdCommittees.length ?? 0],
      ]
    : roleCode === 'HOD'
    ? [
        ['Department courses', data?.counts.courses],
        ['Active offerings', data?.counts.courseOfferings],
        ['Pending corrections', data?.counts.activeCorrectionRequests],
        ['Ph.D. scholars', data?.counts.phdScholarsInScope],
      ]
    : roleCode === 'DEAN_ACADEMICS'
    ? [
        ['Departments', data?.counts.departments],
        ['Active courses', data?.counts.courses],
        ['Published timetables', data?.timetableGovernance?.publishedTimetables],
        ['Pending corrections', data?.counts.activeCorrectionRequests],
      ]
    : [
        ['Active accounts', data?.counts.activeUsers],
        ['Active delegations', data?.counts.activeDelegations],
        ['Departments', data?.counts.departments],
        ['Audit events', data?.systemSummary?.totalAuditEvents],
      ];

  const headerActions: Array<{ label: string; to: string }> = isPhdStudent
    ? [
        { label: 'Doctoral milestones', to: '/projects-phd' },
        { label: 'Course materials', to: '/materials' },
      ]
    : roleCode === 'STUDENT'
    ? [
        { label: 'Learning materials', to: '/materials' },
        { label: 'My results', to: '/assessments' },
      ]
    : roleCode === 'FACULTY'
    ? [
        { label: 'Learning materials', to: '/materials' },
        { label: 'Enter marks', to: '/assessments' },
      ]
    : roleCode === 'HOD'
    ? [
        { label: 'Timetable drafts', to: '/timetable?tab=drafts' },
        { label: 'Department report', to: '/reports' },
      ]
    : roleCode === 'DEAN_ACADEMICS'
    ? [
        { label: 'Timetable approvals', to: '/timetable?tab=drafts' },
        { label: 'Institute reports', to: '/reports' },
      ]
    : [
        { label: 'Users & settings', to: '/admin/users' },
        { label: 'System report', to: '/reports' },
      ];

  const recentNotifications = (notices.data?.notifications ?? []).slice(0, 4);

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
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <h1 className="break-words font-sans text-2xl font-semibold tracking-tight text-text-primary">
            {profileName ? `Welcome, ${profileName}` : 'Welcome'}
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {formatAppointmentSubtitle(activeAssignment)} · {semesterLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {headerActions.map((act, idx) => (
            <Link
              key={act.to}
              to={act.to}
              className={
                idx === 0
                  ? 'inline-flex items-center gap-1.5 rounded-md bg-[#0B1F3A] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#132F57] dark:bg-[#38BDF8] dark:text-[#0B1120] dark:hover:bg-[#60A5FA] transition-colors'
                  : 'inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas-surface px-3.5 py-2 text-xs font-medium text-text-primary hover:bg-canvas-subtle transition-colors'
              }
            >
              {act.label}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          ))}
        </div>
      </header>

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
        <dl className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border rounded-md border border-border bg-canvas-surface py-4">
          {metrics.map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse gap-1 px-4 sm:px-6 py-1.5 lg:py-0">
              <dt className="text-xs text-text-secondary">{label}</dt>
              <dd className="text-2xl font-semibold leading-none tabular-nums text-text-primary">
                {value ?? '—'}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/* Balanced 2-Column Role Workspaces */}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {/* 1. Ph.D. Scholar Primary Panels */}
        {isPhdStudent && (
          <>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Doctoral milestone progress</CardTitle>
                  <CardDescription>
                    Official First-Semester and Comprehensive Viva status
                  </CardDescription>
                </div>
                <Link
                  to="/projects-phd"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  View tracker
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {myPhdQuery.isLoading ? (
                  <Skeleton className="h-24" />
                ) : (
                  (['FIRST_SEMESTER', 'COMPREHENSIVE_VIVA'] as const).map((evalType) => {
                    const ev = phdScholar?.evaluations.find(
                      (item) => item.evaluationType === evalType
                    );
                    const isPublished = Boolean(ev?.isPublished);
                    const outcomeLabel = isPublished && ev ? formatPhdOutcome(ev.outcome) : 'Pending';
                    return (
                      <div
                        key={evalType}
                        className="rounded-lg border border-border bg-canvas p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-text-primary">
                            {formatPhdEvalType(evalType)}
                          </span>
                          <Badge
                            variant={
                              !isPublished
                                ? 'default'
                                : ev?.outcome === 'PASS'
                                ? 'success'
                                : ev?.outcome === 'REVISED'
                                ? 'warning'
                                : 'danger'
                            }
                          >
                            {isPublished ? outcomeLabel : 'Awaiting publication'}
                          </Badge>
                        </div>
                        {isPublished && ev?.remarks ? (
                          <p className="text-text-secondary leading-relaxed">{ev.remarks}</p>
                        ) : (
                          <p className="text-text-muted">
                            Results appear here once published by your doctoral committee.
                          </p>
                        )}
                        {isPublished && ev?.evaluationDate && (
                          <div className="text-[11px] text-text-muted tabular-nums">
                            Evaluated on {formatShortDate(ev.evaluationDate)}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Doctoral research committee</CardTitle>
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
                ) : phdScholar && phdScholar.committees.length > 0 ? (
                  phdScholar.committees.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-text-primary truncate">
                          {c.faculty.user.fullName}
                        </div>
                        <div className="text-[11px] text-text-muted truncate">
                          {c.faculty.designation} · {c.faculty.user.email}
                        </div>
                      </div>
                      <Badge variant="default" className="shrink-0">
                        {c.committeeRole}
                      </Badge>
                    </div>
                  ))
                ) : (
                  <div className="py-4 text-center text-text-muted">
                    No doctoral committee members linked yet.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Coursework &amp; classes</CardTitle>
                  <CardDescription>
                    Registered coursework for {semesterLabel}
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
                    <div className="font-medium text-text-primary">Full-Time Research Standing</div>
                    <p className="text-text-muted leading-relaxed">
                      No taught course registrations are active in {semesterLabel}. Check
                      Learning Materials or Assessments if research credits are added.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}

        {/* 2. UG/PG Student & Faculty Primary Panels */}
        {canViewTimetable && (roleCode === 'FACULTY' || (isStudentRole && !isPhdStudent)) && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>{isSunday ? "Monday's schedule" : "Today's schedule"}</CardTitle>
                <CardDescription>
                  {isSunday ? 'Upcoming Monday' : formatDayName(todayDayNum)} classes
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
            <CardContent className="space-y-2.5">
              {isLoading ? (
                <Skeleton className="h-24" />
              ) : todaysEntries.length > 0 ? (
                todaysEntries.map((slot) => (
                  <div
                    key={slot.id}
                    className="rounded-lg border border-border bg-canvas p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="tabular-nums font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                        {slot.courseOffering.course.code} · Sec {slot.courseOffering.section}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums text-[11px] text-text-muted">
                        <Clock className="h-3 w-3" />
                        {slot.startTime}–{slot.endTime}
                      </span>
                    </div>
                    <div className="font-medium text-text-primary truncate">
                      {slot.courseOffering.course.title}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-text-muted">
                      <span className="truncate">{slot.faculty.user.fullName}</span>
                      <span className="inline-flex items-center gap-0.5 tabular-nums shrink-0">
                        <MapPin className="h-3 w-3" />
                        {slot.room.code}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-text-muted">
                  No classes scheduled for {formatDayName(todayDayNum)}.
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isStudentRole && !isPhdStudent && (
          <>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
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
                  My results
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
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Project &amp; assessment updates</CardTitle>
                  <CardDescription>
                    Capstone reviews and open mark correction requests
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
                    const latestReview = proj.reviews[proj.reviews.length - 1];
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
                        {latestReview && (
                          <div className="flex items-center justify-between pt-1 text-[11px]">
                            <span className="text-text-secondary">
                              Review {latestReview.reviewNumber} ·{' '}
                              {formatShortDate(latestReview.scheduledAt)}
                            </span>
                            <Badge variant="default">
                              {formatProjectReviewStatus(latestReview.status)}
                            </Badge>
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-lg border border-border bg-canvas p-3.5 text-text-muted">
                    No student project assigned for {semesterLabel}.
                  </div>
                )}

                <Link
                  to="/assessments?tab=corrections"
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5 hover:bg-canvas-subtle transition-colors"
                >
                  <span className="font-medium text-text-primary">Open mark correction requests</span>
                  <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                    {data?.counts.activeCorrectionRequests ?? 0}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
              </CardContent>
            </Card>
          </>
        )}

        {roleCode === 'FACULTY' && (
          <>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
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
                  Manage marks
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
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Doctoral advising &amp; reviews</CardTitle>
                  <CardDescription>
                    Ph.D. committees and student project supervision
                  </CardDescription>
                </div>
                <Link
                  to="/projects-phd"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  Projects &amp; Ph.D.
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {data?.myPhdCommittees && data.myPhdCommittees.length > 0 ? (
                  data.myPhdCommittees.map((committee) => (
                    <div
                      key={committee.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-text-primary truncate">
                          {committee.student.user.fullName}
                        </div>
                        <div className="text-[11px] text-text-muted tabular-nums">
                          {committee.student.rollNumber} · {committee.student.programme.code}
                        </div>
                      </div>
                      <Badge variant="default" className="shrink-0">
                        {committee.committeeRole}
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
                  <Link
                    to="/assessments?tab=corrections"
                    className="rounded-lg border border-border bg-canvas px-3 py-2.5 hover:bg-canvas-subtle transition-colors"
                  >
                    <div className="text-text-muted">Mark corrections</div>
                    <div className="mt-1 text-base font-semibold tabular-nums text-text-primary">
                      {data?.counts.activeCorrectionRequests ?? 0}
                    </div>
                  </Link>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Recent Learning Materials</CardTitle>
                  <CardDescription>
                    {recentMaterialsQuery.isError
                      ? 'Resource count unavailable'
                      : `${recentMaterialsQuery.data?.meta?.total ?? 0} available resource(s) across your courses`}
                  </CardDescription>
                </div>
                <Link
                  to="/materials"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline"
                >
                  View All
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="p-0">
                {recentMaterialsQuery.isLoading ? (
                  <div className="p-5 space-y-2">
                    <Skeleton className="h-10" />
                    <Skeleton className="h-10" />
                  </div>
                ) : recentMaterialsQuery.isError ? (
                  <QueryErrorState
                    error={recentMaterialsQuery.error}
                    onRetry={() => void recentMaterialsQuery.refetch()}
                  />
                ) : recentMaterialsQuery.data?.data.length ? (
                  <div className="divide-y divide-border">
                    {recentMaterialsQuery.data.data.map((m) => (
                      <Link
                        key={m.id}
                        to="/materials"
                        className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-canvas-subtle/50 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                              {m.courseOffering.course.code}
                            </span>
                            <span className="font-medium text-sm text-text-primary truncate">
                              {m.title}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-text-muted flex items-center gap-2">
                            <span>{formatMaterialCategory(m.category)}</span>
                            <span>·</span>
                            <span className="font-mono">
                              v{m.latestVersion?.versionNumber ?? m.latestVersionNumber ?? 1}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {formatBytes(m.latestVersion?.fileSizeBytes ?? m.totalFileSizeBytes)}
                            </span>
                          </div>
                        </div>
                        <Badge
                          variant={
                            m.status === 'PUBLISHED'
                              ? 'success'
                              : m.status === 'DRAFT'
                              ? 'warning'
                              : 'default'
                          }
                        >
                          {formatMaterialStatus(m.status)}
                        </Badge>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="p-6 text-center text-sm text-text-muted">
                    No learning materials available yet.
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
          {(canViewOwnMarks || canViewCourseMarks) && !isAdminOnly && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>
                    {canViewCourseMarks
                      ? 'Assessment & Correction Summary'
                      : 'Published Results Summary'}
                  </CardTitle>
                  <CardDescription>
                    {canViewCourseMarks
                      ? 'Pending mark correction requests requiring departmental or Dean action'
                      : 'Your published semester evaluation scores'}
                  </CardDescription>
                </div>
                <Link
                  to="/assessments"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline"
                >
                  Open
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent>
                {canViewCourseMarks ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-canvas p-4 text-xs">
                    <div>
                      <div className="text-text-muted">Active Correction Requests</div>
                      <div className="mt-1 tabular-nums text-xl font-semibold tabular-nums">
                        {data?.counts.activeCorrectionRequests ?? 0}
                      </div>
                    </div>
                    <Badge variant="warning">
                      {data?.counts.totalCorrectionRequests ?? 0} Total Logged
                    </Badge>
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {myMarksQuery.isLoading ? (
                      <Skeleton className="h-24" />
                    ) : myMarksQuery.isError ? (
                      <QueryErrorState error={myMarksQuery.error} onRetry={() => void myMarksQuery.refetch()} />
                    ) : myMarksQuery.data?.courses.length ? myMarksQuery.data.courses.map((c) => (
                      <div
                        key={c.courseOffering.id}
                        className="rounded-md border border-border bg-canvas p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="tabular-nums font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {c.courseOffering.course.code}
                          </span>
                          <Badge variant="success" className="font-mono">
                            {c.summary.weightedTotal} / {c.summary.publishedWeightage}%
                          </Badge>
                        </div>
                        <div className="mt-1 font-medium text-text-primary truncate">
                          {c.courseOffering.course.title}
                        </div>
                      </div>
                    )) : (
                      <p className="col-span-full py-4 text-center text-sm text-text-muted">
                        No published results are available yet.
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {canViewProjectsPhd && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>
                    {isPhdStudent
                      ? 'My Ph.D. Progress'
                      : isStudentRole
                      ? 'My Project'
                      : 'Projects & Doctoral Milestones'}
                  </CardTitle>
                  <CardDescription>
                    {isPhdStudent
                      ? 'Published doctoral evaluation milestones and progress'
                      : isStudentRole
                      ? 'Active project review panels and scheduled evaluations'
                      : 'Active project review panels and Ph.D. evaluation milestones'}
                  </CardDescription>
                </div>
                <Link
                  to="/projects-phd"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  Open
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              {isPhdStudent ? (
                myPhdQuery.isError ? (
                  <CardContent>
                    <QueryErrorState error={myPhdQuery.error} onRetry={() => void myPhdQuery.refetch()} />
                  </CardContent>
                ) : myPhdQuery.isLoading ? (
                  <CardContent className="grid sm:grid-cols-2 gap-3">
                    <Skeleton className="h-20" />
                    <Skeleton className="h-20" />
                  </CardContent>
                ) : (
                <CardContent className="grid sm:grid-cols-2 gap-3 text-xs">
                  {(['FIRST_SEMESTER', 'COMPREHENSIVE_VIVA'] as const).map((evalType) => {
                    const ev = myPhdQuery.data?.[0]?.evaluations.find(
                      (item) => item.evaluationType === evalType
                    );
                    const isPublished = Boolean(ev?.isPublished);
                    const outcomeLabel = isPublished && ev ? formatPhdOutcome(ev.outcome) : 'Pending';
                    return (
                      <div
                        key={evalType}
                        className="rounded-md border border-border bg-canvas p-3.5 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-text-muted">{formatPhdEvalType(evalType)}</div>
                          <div className="mt-1 tabular-nums text-sm font-semibold">
                            {myPhdQuery.isLoading ? 'Loading...' : outcomeLabel}
                          </div>
                        </div>
                        <Badge
                          variant={
                            !isPublished
                              ? 'default'
                              : ev?.outcome === 'PASS'
                              ? 'success'
                              : ev?.outcome === 'REVISED'
                              ? 'warning'
                              : 'danger'
                          }
                        >
                          {isPublished ? 'Published' : 'Awaiting'}
                        </Badge>
                      </div>
                    );
                  })}
                </CardContent>
                )
              ) : isStudentRole ? (
                <CardContent className="text-xs">
                  <div className="rounded-md border border-border bg-canvas p-3.5">
                    <div className="text-text-muted">Active Projects</div>
                    <div className="mt-1 tabular-nums text-xl font-semibold tabular-nums">
                      {data?.counts.activeProjects ?? 0}
                    </div>
                  </div>
                </CardContent>
              ) : (
                <CardContent className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-md border border-border bg-canvas p-3.5">
                    <div className="text-text-muted">Active Projects</div>
                    <div className="mt-1 tabular-nums text-xl font-semibold tabular-nums">
                      {data?.counts.activeProjects ?? 0}
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-canvas p-3.5">
                    <div className="text-text-muted">Ph.D. scholars</div>
                    <div className="mt-1 tabular-nums text-xl font-semibold tabular-nums">
                      {data?.counts.phdScholarsInScope ?? 0}
                    </div>
                  </div>
                </CardContent>
              )}
            </Card>
          )}
        </div>

        {/* Right Column: Governance / Today's Schedule, Active Appointments & Quick Links */}
        <div className="lg:col-span-4 space-y-5 lg:order-first">
          {(roleCode === 'HOD' || roleCode === 'DEAN_ACADEMICS') && data?.timetableGovernance && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Timetable Governance</CardTitle>
                  <CardDescription>
                    {roleCode === 'HOD' ? 'Department workflow status' : 'Institute workflow overview'}
                  </CardDescription>
                </div>
                <Link
                  to="/timetable?tab=drafts"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline"
                >
                  Open Drafts
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-border bg-canvas p-3">
                  <div className="text-text-muted">Published</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[#047857] dark:text-[#6EE7B7]">
                    {data.timetableGovernance.publishedTimetables}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-canvas p-3">
                  <div className="text-text-muted">Awaiting Publish</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[#0F294A] dark:text-[#38BDF8]">
                    {data.timetableGovernance.awaitingPublication}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-canvas p-3">
                  <div className="text-text-muted">In Review / Draft</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {data.timetableGovernance.submittedTimetables + data.timetableGovernance.draftTimetables}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-canvas p-3">
                  <div className="text-text-muted">Change Requests</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-[#B45309] dark:text-[#F59E0B]">
                    {data.timetableGovernance.pendingChangeRequests}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {roleCode !== 'ADMIN' &&
            canViewTimetable &&
            (roleCode === 'STUDENT' || roleCode === 'FACULTY' || todaysEntries.length > 0) && (
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle>
                      {roleCode === 'HOD' ? 'My Teaching Today' : "Today's Schedule"}
                    </CardTitle>
                    <CardDescription>
                      {isSunday ? 'Upcoming Monday' : formatDayName(todayDayNum)} classes
                    </CardDescription>
                  </div>
                  <Link
                    to="/timetable"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline"
                  >
                    Full Grid
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {isLoading ? (
                    <Skeleton className="h-20" />
                  ) : todaysEntries.length > 0 ? (
                    todaysEntries.map((slot) => (
                      <div
                        key={slot.id}
                        className="rounded-lg border border-border bg-canvas p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="tabular-nums font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {slot.courseOffering.course.code}
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums text-[11px] text-text-muted">
                            <Clock className="h-3 w-3" />
                            {slot.startTime}–{slot.endTime}
                          </span>
                        </div>
                        <div className="font-medium text-text-primary truncate">
                          {slot.courseOffering.course.title}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-text-muted">
                          <span className="truncate">{slot.faculty.user.fullName}</span>
                          <span className="inline-flex items-center gap-0.5 tabular-nums shrink-0">
                            <MapPin className="h-3 w-3" />
                            {slot.room.code}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-4 text-center text-xs text-text-muted">
                      No classes scheduled for {formatDayName(todayDayNum)}.
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

          {roleCode === 'ADMIN' && data?.systemSummary && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>System Operations</CardTitle>
                  <CardDescription>Platform storage and audit status</CardDescription>
                </div>
                <Link
                  to="/reports"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline"
                >
                  Reports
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
                        {c.committeeRole}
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
                  <Link
                    to="/assessments?tab=corrections"
                    className="rounded-lg border border-border bg-canvas px-3 py-2.5 hover:bg-canvas-subtle transition-colors"
                  >
                    <div className="text-text-muted">Mark corrections</div>
                    <div className="mt-1 text-base font-semibold tabular-nums text-text-primary">
                      {data?.counts.activeCorrectionRequests ?? 0}
                    </div>
                  </Link>
                </div>
              </CardContent>
            </Card>
        )}

        {/* 3. HoD & Dean (Academics) Panels */}
        {(roleCode === 'HOD' || roleCode === 'DEAN_ACADEMICS') && data && (
          <>
            {data.timetableGovernance && (
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle>
                      {roleCode === 'HOD'
                        ? 'Department timetable pipeline'
                        : 'Institute timetable governance'}
                    </CardTitle>
                    <CardDescription>
                      {roleCode === 'HOD'
                        ? 'Draft proposals, approvals, and published schedules'
                        : 'Department submissions awaiting approval or publication'}
                    </CardDescription>
                  </div>
                  <Link
                    to="/timetable?tab=drafts"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                  >
                    Open drafts
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-border bg-canvas p-3.5">
                    <div className="text-text-muted">Published schedules</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums text-[#047857] dark:text-[#6EE7B7]">
                      {data.timetableGovernance.publishedTimetables}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-canvas p-3.5">
                    <div className="text-text-muted">Ready to publish</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums text-[#0F294A] dark:text-[#38BDF8]">
                      {data.timetableGovernance.awaitingPublication}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-canvas p-3.5">
                    <div className="text-text-muted">Draft / Submitted</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                      {data.timetableGovernance.submittedTimetables +
                        data.timetableGovernance.draftTimetables}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-canvas p-3.5">
                    <div className="text-text-muted">Change requests</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums text-[#B45309] dark:text-[#F59E0B]">
                      {data.timetableGovernance.pendingChangeRequests}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>
                    {roleCode === 'HOD'
                      ? 'Department assessments & research'
                      : 'Institute academic queue'}
                  </CardTitle>
                  <CardDescription>
                    {roleCode === 'HOD'
                      ? 'Review queues and student research oversight'
                      : 'Institute-wide mark corrections and research milestones'}
                  </CardDescription>
                </div>
                <Link
                  to="/assessments?tab=corrections"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
                >
                  Open queue
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <Link
                  to="/assessments?tab=corrections"
                  className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5 hover:bg-canvas-subtle transition-colors"
                >
                  <span className="font-medium text-text-primary">Pending mark corrections</span>
                  <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-[#B45309] dark:text-[#F59E0B]">
                    {data.counts.activeCorrectionRequests ?? 0} pending
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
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
                  to="/projects-phd"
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
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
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
                  {roleCode === 'HOD' && data.myOfferings.length > 0 ? 'Assessments' : 'Academics'}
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
                        Classes today ({formatDayName(todayDayNum)})
                      </span>
                      <Link
                        to="/timetable"
                        className="font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline tabular-nums"
                      >
                        {todaysEntries.length} session(s)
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
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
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
                  <div className="text-text-muted">Tracked materials</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                    {data.systemSummary.totalMaterials}
                  </div>
                </div>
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
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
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

        {/* 5. Bottom Feed Card (Materials for Student/Faculty; Notifications for Ph.D./HoD/Dean/Admin) */}
        <Card className={roleCode === 'ADMIN' ? 'xl:col-span-2' : undefined}>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>
                {showMaterials && !isPhdStudent ? 'Recent learning materials' : 'Recent notifications'}
              </CardTitle>
              <CardDescription>
                {showMaterials && !isPhdStudent
                  ? 'Latest course resources shared with your classes'
                  : 'Portal alerts, workflow updates, and academic reminders'}
              </CardDescription>
            </div>
            {showMaterials && !isPhdStudent ? (
              <Link
                to="/materials"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline shrink-0"
              >
                <BookOpen className="h-3.5 w-3.5" />
                All materials
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <Award className="h-4 w-4 text-text-muted" />
            )}
          </CardHeader>
          <CardContent>
            {showMaterials && !isPhdStudent ? (
              materials.isLoading ? (
                <Skeleton className="h-16" />
              ) : materials.isError ? (
                <Button variant="outline" size="sm" onClick={() => materials.refetch()}>
                  Retry materials
                </Button>
              ) : materials.data?.data.length ? (
                <div className="space-y-2.5">
                  {materials.data.data.slice(0, 4).map((m) => (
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
              )
            ) : notices.isLoading ? (
              <Skeleton className="h-16" />
            ) : notices.isError ? (
              <Button variant="outline" size="sm" onClick={() => notices.refetch()}>
                Retry notifications
              </Button>
            ) : recentNotifications.length > 0 ? (
              <div
                className={
                  roleCode === 'ADMIN'
                    ? 'grid gap-3 md:grid-cols-2'
                    : 'space-y-2.5'
                }
              >
                {recentNotifications.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-text-primary truncate">{n.title}</div>
                      <p className="mt-0.5 text-text-muted line-clamp-1">{n.message}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                      {formatRelativeTime(n.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-text-secondary">No recent notifications.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
