import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Clock,
  MapPin,
  Megaphone,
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
  formatBytes,
  formatDayName,
  formatMaterialCategory,
  formatMaterialStatus,
  formatPhdEvalType,
  formatPhdOutcome,
} from '@/lib/utils';
import type { LearningMaterial, MyMarksResponse, PhdScholarItem, RoleCode } from '@/types/lms';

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

export function DashboardPage() {
  const { user, activeAssignment, hasPermission } = useAuth();
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const jsDay = new Date().getDay();
  const todayDayNum = jsDay === 0 ? 1 : jsDay;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard-summary', todayDayNum, activeAssignment?.id],
    queryFn: async () =>
      (await apiRequest<DashboardSummary>(`/dashboard/summary?dayOfWeek=${todayDayNum}`)).data,
  });

  const roleCode: RoleCode = activeAssignment?.roleCode ?? 'STUDENT';
  const canViewMaterials = (roleCode === 'STUDENT' || roleCode === 'FACULTY') &&
    (hasPermission('material:view_published') || hasPermission('material:view_metadata'));

  const recentMaterialsQuery = useQuery({
    queryKey: ['dashboard-recent-materials', activeAssignment?.id],
    enabled: canViewMaterials,
    queryFn: async () => apiRequest<LearningMaterial[]>('/materials?page=1&limit=4'),
  });

  const canViewTimetable = hasPermission('timetable:view_published');
  const canViewOwnMarks = hasPermission('marks:view_own_published');
  const canViewCourseMarks = hasPermission('marks:view_course');
  const isAdminOnly =
    activeAssignment?.roleCode === 'ADMIN' && !canViewCourseMarks && !canViewOwnMarks;

  const myMarksQuery = useQuery({
    queryKey: ['dashboard-my-marks'],
    enabled: canViewOwnMarks && !canViewCourseMarks,
    queryFn: async () => (await apiRequest<MyMarksResponse>('/assessments/my-marks')).data,
  });

  const canViewProjectsPhd =
    activeAssignment?.roleCode !== 'ADMIN' &&
    (hasPermission('project:view_own_results') ||
      hasPermission('project:schedule_review') ||
      hasPermission('phd:view_own_evaluation') ||
      hasPermission('phd:record_first_semester'));

  const isStudentRole = (activeAssignment?.roleCode ?? 'STUDENT') === 'STUDENT';
  const isPhdStudent = isStudentRole && user?.programme?.level === 'PHD';

  const myPhdQuery = useQuery({
    queryKey: ['dashboard-my-phd'],
    enabled: canViewProjectsPhd && isPhdStudent,
    queryFn: async () => (await apiRequest<PhdScholarItem[]>('/phd/scholars')).data,
  });

  const todaysEntries = data?.todaysSchedule ?? [];

  const profileName = user?.fullName.trim();
  const metrics: Array<[string, number | undefined | null]> = roleCode === 'STUDENT' ? [
    ['Enrolled courses', data?.studentSummary?.enrolledCoursesCount],
    ['Course materials', data?.studentSummary?.availableMaterialsCount],
    ['Published results', data?.studentSummary?.publishedResultsCount],
  ] : roleCode === 'FACULTY' ? [
    ['Assigned courses', data?.facultySummary?.assignedCoursesCount],
    ['Enrolled students', data?.facultySummary?.enrolledStudentsCount],
    ['Open assessments', data?.facultySummary?.draftComponentsCount],
  ] : roleCode === 'ADMIN' ? [
    ['Active accounts', data?.counts.activeUsers], ['Active delegations', data?.counts.activeDelegations],
    ['Departments', data?.counts.departments],
  ] : [
    ['Departments', data?.counts.departments], ['Programmes', data?.counts.programmes],
    ['Course offerings', data?.counts.courseOfferings],
  ];

  const semesterLabel = formatSemesterBadge(
    data?.academicContext.activeSemester,
    data?.academicContext.currentAcademicYear
  );

  const noticeBanner = data?.academicContext.academicNoticeBanner;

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

      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-5">
        <div>
          <h1 className="break-words font-serif text-3xl tracking-tight text-text-primary">
            {profileName ? `Welcome, ${profileName}` : 'Welcome'}
          </h1>
          <p className="mt-1 text-sm text-text-secondary">{formatAppointmentSubtitle(activeAssignment)}</p>
        </div>
        <span className="text-sm text-text-secondary">{semesterLabel}</span>
      </header>

      {/* Role-Specific Metric Cards */}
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
        <Skeleton className="h-20" />
      ) : (
        <dl className="grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-canvas-surface py-4">
          {metrics.map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse gap-1 px-3 sm:px-6">
              <dt className="text-xs text-text-secondary">{label}</dt>
              <dd className="text-2xl font-semibold leading-none tabular-nums text-text-primary">{value ?? '?'}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-2">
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
                      {jsDay === 0 ? 'Upcoming Monday' : formatDayName(todayDayNum)} classes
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
                <div className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5">
                  <span className="text-text-muted">Tracked Materials</span>
                  <span className="font-semibold tabular-nums">{data.systemSummary.totalMaterials}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5">
                  <span className="text-text-muted">Repository Storage</span>
                  <span className="font-semibold tabular-nums">{data.systemSummary.storageUsedMb} MB</span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3.5 py-2.5">
                  <span className="text-text-muted">Logged Audit Events</span>
                  <span className="font-semibold tabular-nums">{data.systemSummary.totalAuditEvents}</span>
                </div>
              </CardContent>
            </Card>
          )}

          {roleCode === 'STUDENT' && (
            <Card>
              <CardHeader>
                <CardTitle>Enrolled Courses — {semesterLabel}</CardTitle>
                <CardDescription>
                  {user?.studentProfile
                    ? `Roll No: ${user.studentProfile.rollNumber} · ${user.programme?.name ?? ''} · Semester ${user.studentProfile.currentSemester}`
                    : 'Your active course registrations'}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 space-y-2.5">
                {data?.myEnrolments && data.myEnrolments.length > 0 ? (
                  data.myEnrolments.map((enr) => (
                    <div
                      key={enr.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-4 py-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {enr.courseOffering.course.code}
                          </span>
                          <span className="font-medium text-text-primary">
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
                      <Badge variant="success">{enr.courseOffering.course.credits} Credits</Badge>
                    </div>
                  ))
                ) : (
                  <div className="p-4 text-center text-sm text-text-muted">
                    {user?.programme?.level === 'PHD'
                      ? 'Ph.D. Research Scholar — Coursework and doctoral committee milestones are active.'
                      : 'No active course enrolments found for the current semester.'}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {(roleCode === 'FACULTY' || roleCode === 'HOD') && (
            <Card>
              <CardHeader>
                <CardTitle>Assigned Courses</CardTitle>
                <CardDescription>
                  Courses assigned to your faculty profile in {semesterLabel}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 space-y-2.5">
                {data?.myOfferings && data.myOfferings.length > 0 ? (
                  data.myOfferings.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-4 py-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {item.courseOffering.course.code}
                          </span>
                          <span className="font-medium">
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
          )}

          {data?.myPhdCommittees && data.myPhdCommittees.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Ph.D. Scholars</CardTitle>
                <CardDescription>
                  Doctoral scholars under your active committee supervision
                </CardDescription>
              </CardHeader>
              <CardContent className="p-4 space-y-2.5">
                {data.myPhdCommittees.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas px-4 py-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-xs font-semibold">
                          {c.student.rollNumber}
                        </span>
                        <span className="font-medium">{c.student.user.fullName}</span>
                      </div>
                      <p className="text-xs text-text-muted mt-0.5">
                        {c.student.programme.name} · {c.student.user.email}
                      </p>
                    </div>
                    <Badge variant="info">{c.committeeRole}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {roleCode === 'ADMIN' && (
            <Card>
              <CardHeader><CardTitle>Account management</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-text-secondary">Manage institute accounts, appointments and temporary delegations.</p>
                <Link className="inline-flex items-center gap-1 text-sm font-semibold hover:underline" to="/admin/users">Users &amp; settings <ArrowUpRight className="h-4 w-4" /></Link>
              </CardContent>
            </Card>
          )}
          {canViewMaterials && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle>Recent Learning Materials</CardTitle>
                  <CardDescription>
                    {recentMaterialsQuery.data?.meta?.total ?? 0} available resource(s) across your courses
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
                    {(myMarksQuery.data?.courses ?? []).map((c) => (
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
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {canViewProjectsPhd && (isPhdStudent || roleCode === 'HOD' || roleCode === 'DEAN_ACADEMICS') && (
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
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline"
                >
                  Open
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </CardHeader>
              {isPhdStudent ? (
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
    </div>
  );
}
