import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  ClipboardCheck,
  Clock,
  FileSearch,
  GraduationCap,
  MapPin,
  Megaphone,
  Settings,
  ShieldCheck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import {
  canAccessAcademics,
  formatAppointmentSubtitle,
  formatBytes,
  formatDayName,
  formatMaterialCategory,
  formatMaterialStatus,
  formatPhdEvalType,
  formatPhdOutcome,
  formatScopeType,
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
  const { user, activeAssignment, assignments, activePermissions, hasPermission } = useAuth();
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const jsDay = new Date().getDay();
  const todayDayNum = jsDay === 0 ? 1 : jsDay;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard-summary', todayDayNum, activeAssignment?.id],
    queryFn: async () =>
      (await apiRequest<DashboardSummary>(`/dashboard/summary?dayOfWeek=${todayDayNum}`)).data,
  });

  const canViewMaterials =
    hasPermission('material:view_published') || hasPermission('material:view_metadata');

  const recentMaterialsQuery = useQuery({
    queryKey: ['dashboard-recent-materials'],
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

  const roleCode: RoleCode = activeAssignment?.roleCode ?? 'STUDENT';
  const heroQuickActions: Record<
    RoleCode,
    Array<{ label: string; to: string; primary?: boolean; icon: typeof CalendarDays }>
  > = {
    DEAN_ACADEMICS: [
      { label: 'Timetable Approvals', to: '/timetable?tab=drafts', primary: true, icon: CalendarDays },
      { label: 'Mark Corrections', to: '/assessments?tab=corrections', icon: ClipboardCheck },
      { label: 'Institute Reports', to: '/reports', icon: BarChart3 },
    ],
    HOD: [
      { label: 'Timetable Approvals', to: '/timetable?tab=drafts', primary: true, icon: CalendarDays },
      { label: 'Course Materials', to: '/materials', icon: BookOpen },
      { label: 'Department Report', to: '/reports', icon: BarChart3 },
    ],
    FACULTY: [
      { label: 'Upload Material', to: '/materials', primary: true, icon: Upload },
      { label: 'Enter Marks', to: '/assessments', icon: ClipboardCheck },
      { label: 'My Timetable', to: '/timetable', icon: CalendarDays },
    ],
    STUDENT: [
      { label: 'Course Materials', to: '/materials', primary: true, icon: BookOpen },
      { label: 'My Timetable', to: '/timetable', icon: CalendarDays },
      { label: 'My Results', to: '/assessments', icon: ClipboardCheck },
    ],
    ADMIN: [
      { label: 'Manage Users', to: '/admin/users', primary: true, icon: ShieldCheck },
      { label: 'LMS Settings', to: '/admin/users?tab=settings', icon: Settings },
      { label: 'System Report', to: '/reports', icon: BarChart3 },
    ],
  };
  const roleActions = heroQuickActions[roleCode].slice(0, 3);
  const canViewAudit =
    hasPermission('audit:view_own') ||
    hasPermission('audit:view_department') ||
    hasPermission('audit:view_academic') ||
    hasPermission('audit:view_system');
  const canManageUsers =
    hasPermission('user:view') || hasPermission('role:assign') || hasPermission('settings:view');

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

      <header className="border-b border-border pb-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-nitt-navy dark:text-text-primary">{user?.fullName}</h1>
            <p className="mt-1 text-sm text-text-secondary">{semesterLabel} &middot; {formatAppointmentSubtitle(activeAssignment)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {roleActions.map((action) => {
              const Icon = action.icon;
              return (
                <Link
                  key={action.label}
                  to={action.to}
                  className={
                    action.primary
                      ? 'inline-flex items-center gap-1.5 rounded-lg bg-nitt-navy text-white px-3.5 py-2 text-xs font-semibold hover:bg-nitt-navy-hover transition-colors'
                      : 'inline-flex items-center gap-1.5 rounded-lg bg-canvas-surface border border-border text-text-primary px-3.5 py-2 text-xs font-semibold hover:bg-canvas-subtle transition-colors'
                  }
                >
                  <Icon className="h-3.5 w-3.5" />
                  {action.label}
                </Link>
              );
            })}
          </div>
        </div>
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
        <div className="metric-strip grid grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : roleCode === 'STUDENT' ? (
        <div className="metric-strip grid grid-cols-2 xl:grid-cols-4">
          <Card className="border-t-2 border-t-[#0F294A] dark:border-t-[#38BDF8]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">
                  {isPhdStudent ? 'Research Track' : 'Enrolled Courses'}
                </p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {isPhdStudent ? 'Ph.D.' : data?.studentSummary?.enrolledCoursesCount ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {user?.department?.code ?? 'NITT'} · {user?.programme?.code ?? 'Academic'}
                </p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <GraduationCap className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#047857] dark:border-t-[#6EE7B7]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Course Materials</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.studentSummary?.availableMaterialsCount ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">Published resources</p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <BookOpen className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#B45309] dark:border-t-[#F59E0B]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Published Results</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.studentSummary?.publishedResultsCount ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">Released assessments</p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <ClipboardCheck className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#1D4ED8] dark:border-t-[#93C5FD]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Today&apos;s Classes</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.counts.todaysScheduleCount ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {formatDayName(todayDayNum)} schedule
                </p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <CalendarDays className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>
      ) : roleCode === 'FACULTY' ? (
        <div className="metric-strip grid grid-cols-2 xl:grid-cols-4">
          <Card className="border-t-2 border-t-[#0F294A] dark:border-t-[#38BDF8]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Assigned Courses</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.facultySummary?.assignedCoursesCount ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">Active teaching load</p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <BookOpen className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#047857] dark:border-t-[#6EE7B7]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Enrolled Students</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.facultySummary?.enrolledStudentsCount ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">Across your offerings</p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <Users className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#B45309] dark:border-t-[#F59E0B]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Open Assessments</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.facultySummary?.draftComponentsCount ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {data?.counts.activeCorrectionRequests ?? 0} correction request(s)
                </p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <ClipboardCheck className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#1D4ED8] dark:border-t-[#93C5FD]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Today&apos;s Classes</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.counts.todaysScheduleCount ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {formatDayName(todayDayNum)} lectures
                </p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <CalendarDays className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>
      ) : roleCode === 'ADMIN' ? (
        <div className="metric-strip grid grid-cols-2 xl:grid-cols-4">
          <Card className="border-t-2 border-t-[#0F294A] dark:border-t-[#38BDF8]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Active Accounts</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.counts.activeUsers ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {data?.counts.activeDelegations ?? 0} active delegations
                </p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <Users className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#B45309] dark:border-t-[#F59E0B]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Departments &amp; Programmes</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.counts.departments ?? 0}{' '}
                  <span className="text-sm text-text-muted">/ {data?.counts.programmes ?? 0}</span>
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">Master structure</p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <Building2 className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#047857] dark:border-t-[#6EE7B7]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Materials Storage</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.systemSummary?.storageUsedMb ?? 0}{' '}
                  <span className="text-sm text-text-muted">MB</span>
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {data?.systemSummary?.totalMaterials ?? 0} tracked files
                </p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <BookOpen className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#1D4ED8] dark:border-t-[#93C5FD]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Audit Events</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.systemSummary?.totalAuditEvents ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">Logged system activity</p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <ShieldCheck className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="metric-strip grid grid-cols-2 xl:grid-cols-4">
          <Card className="border-t-2 border-t-[#0F294A] dark:border-t-[#38BDF8]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">
                  {roleCode === 'HOD' ? 'Assigned Department' : 'Departments'}
                </p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.counts.departments ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {roleCode === 'HOD' ? 'Scoped academic unit' : 'Active academic units'}
                </p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <Building2 className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#B45309] dark:border-t-[#F59E0B]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Programmes</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.counts.programmes ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">UG · PG · Ph.D. tracks</p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <GraduationCap className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#047857] dark:border-t-[#6EE7B7]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Courses &amp; Offerings</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.counts.courses ?? 0}{' '}
                  <span className="text-sm text-text-muted">/ {data?.counts.courseOfferings ?? 0}</span>
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">Catalog / Active offerings</p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <BookOpen className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-t-2 border-t-[#1D4ED8] dark:border-t-[#93C5FD]">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-text-muted">Pending Corrections</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {data?.counts.activeCorrectionRequests ?? 0}
                </p>
                <p className="mt-1 text-[11px] text-text-secondary">
                  {assignments.length} active appointment{assignments.length === 1 ? '' : 's'}
                </p>
              </div>
              <div className="h-10 w-10 rounded-md bg-canvas-subtle flex items-center justify-center text-text-secondary">
                <ShieldCheck className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Role-Specific Primary Panels */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 gap-5 ${isStudentRole ? "student-panels" : ""}`}>
        {/* Left Main Section */}
        <div className="min-w-0 lg:col-span-8 space-y-5">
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

          {(roleCode === 'DEAN_ACADEMICS' || roleCode === 'ADMIN') && (
            <Card>
              <CardHeader>
                <CardTitle>
                  {roleCode === 'ADMIN'
                    ? 'System Administration & Operations'
                    : 'Institute Academic Governance'}
                </CardTitle>
                <CardDescription>
                  {roleCode === 'ADMIN'
                    ? 'Manage user accounts, role assignments, delegations, and portal settings.'
                    : 'Curriculum oversight across NIT Tiruchirappalli departments, programmes, semesters, and courses.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid sm:grid-cols-2 gap-3">
                <Link
                  to="/academic-data"
                  className="group rounded-lg border border-border p-4 hover:border-[#0F294A] dark:hover:border-[#38BDF8] transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <Building2 className="h-5 w-5 text-[#0F294A] dark:text-[#38BDF8]" />
                    <ArrowUpRight className="h-4 w-4 text-text-muted group-hover:text-text-primary" />
                  </div>
                  <div className="mt-3 font-semibold text-sm">Academics</div>
                  <p className="mt-1 text-xs text-text-muted">
                    {roleCode === 'ADMIN'
                      ? 'Create, update, or archive departments, programmes, courses, and semesters.'
                      : 'View and manage departments, programmes, semesters, courses, and enrolments.'}
                  </p>
                </Link>

                {canManageUsers ? (
                  <Link
                    to="/admin/users"
                    className="group rounded-lg border border-border p-4 hover:border-[#0F294A] dark:hover:border-[#38BDF8] transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <ShieldCheck className="h-5 w-5 text-[#B45309] dark:text-[#F59E0B]" />
                      <ArrowUpRight className="h-4 w-4 text-text-muted group-hover:text-text-primary" />
                    </div>
                    <div className="mt-3 font-semibold text-sm">Users &amp; Settings</div>
                    <p className="mt-1 text-xs text-text-muted">
                      Manage accounts, academic appointments, delegations, and portal settings.
                    </p>
                  </Link>
                ) : (
                  <Link
                    to="/audit-logs"
                    className="group rounded-lg border border-border p-4 hover:border-[#0F294A] dark:hover:border-[#38BDF8] transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <FileSearch className="h-5 w-5 text-[#B45309] dark:text-[#F59E0B]" />
                      <ArrowUpRight className="h-4 w-4 text-text-muted group-hover:text-text-primary" />
                    </div>
                    <div className="mt-3 font-semibold text-sm">Activity Logs</div>
                    <p className="mt-1 text-xs text-text-muted">
                      Review academic and departmental record changes across semesters.
                    </p>
                  </Link>
                )}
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

          <Card>
            <CardHeader>
              <CardTitle>Active Appointments</CardTitle>
              <CardDescription>Your roles across NIT Tiruchirappalli</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {assignments.map((a) => (
                <div
                  key={a.id}
                  className={`rounded-lg border p-3 text-xs ${
                    a.id === activeAssignment?.id
                      ? 'border-[#0F294A] bg-[#0F294A]/5 dark:border-[#38BDF8] dark:bg-[#38BDF8]/10'
                      : 'border-border bg-canvas'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-text-primary">{a.roleName}</span>
                    <Badge variant={a.id === activeAssignment?.id ? 'navy' : 'default'}>
                      {formatScopeType(a.scopeType)}
                    </Badge>
                  </div>
                  <div className="mt-1 text-[11px] text-text-secondary">{a.scopeLabel}</div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Quick Links</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {canViewMaterials && (
                <Link
                  to="/materials"
                  className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-canvas-subtle"
                >
                  <span>Browse Learning Materials</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-text-muted" />
                </Link>
              )}
              {canAccessAcademics(activePermissions) && (
                <Link
                  to="/academic-data"
                  className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-canvas-subtle"
                >
                  <span>Browse Academics</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-text-muted" />
                </Link>
              )}
              {canViewAudit && (
                <Link
                  to="/audit-logs"
                  className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-canvas-subtle"
                >
                  <span>Open Activity Logs</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-text-muted" />
                </Link>
              )}
              <Link
                to="/profile"
                className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-canvas-subtle"
              >
                <span>View &amp; Update My Profile</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-text-muted" />
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
