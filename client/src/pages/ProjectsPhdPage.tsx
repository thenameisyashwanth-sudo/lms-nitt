import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  CheckCircle2,
  ClipboardEdit,
  GraduationCap,
  MapPin,
  Plus,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { TableSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest } from '@/lib/api';
import {
  cn,
  formatPhdEvalType,
  formatPhdOutcome,
  formatProjectReviewStatus,
} from '@/lib/utils';
import {
  PhdEvaluationOutcome,
  PhdEvaluationType,
  PhdScholarItem,
  ProjectItem,
  ProjectReviewItem,
  ProjectReviewStatus,
  ProjectsListResponse,
} from '@/types/lms';

type PageTab = 'projects' | 'phd';

const REVIEW_STATUS_BADGE: Record<ProjectReviewStatus, 'warning' | 'info' | 'success'> = {
  SCHEDULED: 'warning',
  COMPLETED: 'info',
  PUBLISHED: 'success',
};

const OUTCOME_BADGE: Record<PhdEvaluationOutcome, 'default' | 'success' | 'warning' | 'danger'> = {
  PENDING: 'default',
  PASS: 'success',
  REVISED: 'warning',
  FAIL: 'danger',
};

export function ProjectsPhdPage() {
  const { user, activeAssignment } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const isAdminOnly = activeAssignment?.roleCode === 'ADMIN';
  const isStudentOnly = activeAssignment?.roleCode === 'STUDENT';
  const isPhdScholar = isStudentOnly && user?.programme?.level === 'PHD';

  const [tab, setTab] = useState<PageTab>(isPhdScholar ? 'phd' : 'projects');
  useEffect(() => {
    if (isPhdScholar) setTab('phd');
  }, [isPhdScholar]);

  // Create Project Modal
  const [createProjOpen, setCreateProjOpen] = useState(false);
  const [projTitle, setProjTitle] = useState('');
  const [projStudentId, setProjStudentId] = useState('');
  const [projSupervisorId, setProjSupervisorId] = useState('');
  const [projTerm, setProjTerm] = useState('Odd 2026');

  // Edit Project / Panel Modal
  const [editProjectModal, setEditProjectModal] = useState<ProjectItem | null>(null);
  const [editProjTitle, setEditProjTitle] = useState('');
  const [editProjSupId, setEditProjSupId] = useState('');
  const [editProjTerm, setEditProjTerm] = useState('');
  const [editProjPanelIds, setEditProjPanelIds] = useState<string[]>([]);
  const [projPanelIds, setProjPanelIds] = useState<string[]>([]);

  // PhD Committee Management Modal
  const [committeeScholar, setCommitteeScholar] = useState<PhdScholarItem | null>(null);
  const [commFacultyId, setCommFacultyId] = useState('');
  const [commRole, setCommRole] = useState<'CHAIR' | 'GUIDE' | 'MEMBER'>('MEMBER');

  // Schedule Review Modal
  const [schedProject, setSchedProject] = useState<ProjectItem | null>(null);
  const [schedDate, setSchedDate] = useState('');
  const [schedVenue, setSchedVenue] = useState('CSE Seminar Hall');

  // Grade Review Slide-Over Drawer
  const [gradeDrawer, setGradeDrawer] = useState<{
    project: ProjectItem;
    review: ProjectReviewItem;
  } | null>(null);
  const [gradeMarks, setGradeMarks] = useState('');
  const [gradeRemarks, setGradeRemarks] = useState('');
  const [gradePublish, setGradePublish] = useState(true);

  // PhD Evaluation Slide-Over Drawer
  const [phdDrawer, setPhdDrawer] = useState<{
    scholar: PhdScholarItem;
    evaluationType: PhdEvaluationType;
  } | null>(null);
  const [evalOutcome, setEvalOutcome] = useState<PhdEvaluationOutcome>('PASS');
  const [evalDate, setEvalDate] = useState('');
  const [evalRemarks, setEvalRemarks] = useState('');
  const [evalPublish, setEvalPublish] = useState(true);
  const [confirmPhdOpen, setConfirmPhdOpen] = useState(false);

  useEffect(() => {
    if (!gradeDrawer && !phdDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGradeDrawer(null);
        setPhdDrawer(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gradeDrawer, phdDrawer]);

  const projectsQuery = useQuery({
    queryKey: ['projects-list', activeAssignment?.id],
    enabled: !isAdminOnly,
    queryFn: async () => (await apiRequest<ProjectsListResponse>('/projects')).data,
  });

  const phdQuery = useQuery({
    queryKey: ['phd-scholars', activeAssignment?.id],
    enabled: !isAdminOnly,
    queryFn: async () => (await apiRequest<PhdScholarItem[]>('/phd/scholars')).data,
  });

  const canManageProjectsOrCommittees = Boolean(projectsQuery.data?.canCreateProject);

  const projMetaQuery = useQuery({
    queryKey: ['projects-meta'],
    enabled: createProjOpen || Boolean(editProjectModal) || Boolean(committeeScholar),
    queryFn: async () =>
      (
        await apiRequest<{
          students: Array<{ id: string; rollNumber: string; user: { fullName: string } }>;
          faculty: Array<{
            id: string;
            user: { id: string; fullName: string };
            department: { code: string };
          }>;
        }>('/projects/meta')
      ).data,
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['projects-list'] });
    qc.invalidateQueries({ queryKey: ['phd-scholars'] });
  };

  const onError = (err: unknown) => {
    toast('Action failed', {
      description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      variant: 'error',
    });
  };

  const createProjectMutation = useMutation({
    mutationFn: async () => {
      const supFac = projMetaQuery.data?.faculty.find((f) => f.id === projSupervisorId);
      const selectedPanel = Array.from(
        new Set([...(supFac ? [supFac.user.id] : []), ...projPanelIds])
      );
      return apiRequest('/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: projTitle.trim(),
          studentId: projStudentId,
          supervisorId: projSupervisorId,
          panelUserIds: selectedPanel,
          academicTerm: projTerm.trim(),
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setCreateProjOpen(false);
      setProjTitle('');
      setProjPanelIds([]);
      toast('Project registered', { variant: 'success' });
    },
    onError,
  });

  const updateProjectMutation = useMutation({
    mutationFn: async () => {
      if (!editProjectModal) return;
      return apiRequest(`/projects/${editProjectModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editProjTitle.trim(),
          supervisorId: editProjSupId,
          academicTerm: editProjTerm.trim(),
          panelUserIds: editProjPanelIds,
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setEditProjectModal(null);
      toast('Project & panel updated', { variant: 'success' });
    },
    onError,
  });

  const assignCommitteeMutation = useMutation({
    mutationFn: async () => {
      if (!committeeScholar || !commFacultyId) return;
      return apiRequest(`/phd/scholars/${committeeScholar.id}/committee`, {
        method: 'POST',
        body: JSON.stringify({
          facultyId: commFacultyId,
          committeeRole: commRole,
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      toast('Doctoral committee updated', { variant: 'success' });
    },
    onError,
  });

  const removeCommitteeMutation = useMutation({
    mutationFn: async ({ studentId, committeeId }: { studentId: string; committeeId: string }) =>
      apiRequest(`/phd/scholars/${studentId}/committee/${committeeId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      invalidateAll();
      toast('Committee member removed', { variant: 'success' });
    },
    onError,
  });

  const scheduleReviewMutation = useMutation({
    mutationFn: async () => {
      if (!schedProject) return;
      return apiRequest(`/projects/${schedProject.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({
          scheduledAt: new Date(schedDate).toISOString(),
          venue: schedVenue.trim(),
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setSchedProject(null);
      setSchedDate('');
      toast('Project review scheduled & notifications sent', { variant: 'success' });
    },
    onError,
  });

  const gradeReviewMutation = useMutation({
    mutationFn: async () => {
      if (!gradeDrawer) return;
      return apiRequest(`/projects/reviews/${gradeDrawer.review.id}/results`, {
        method: 'PATCH',
        body: JSON.stringify({
          marks: Number(gradeMarks),
          remarks: gradeRemarks.trim(),
          publish: gradePublish,
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setGradeDrawer(null);
      toast(
        gradePublish ? 'Review results published to student' : 'Review results saved',
        { variant: 'success' }
      );
    },
    onError,
  });

  const recordPhdEvalMutation = useMutation({
    mutationFn: async () => {
      if (!phdDrawer) return;
      return apiRequest(
        `/phd/scholars/${phdDrawer.scholar.id}/evaluations/${phdDrawer.evaluationType}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            outcome: evalOutcome,
            remarks: evalRemarks.trim() || null,
            evaluationDate: evalDate ? new Date(evalDate).toISOString() : null,
            isPublished: evalPublish,
          }),
        }
      );
    },
    onSuccess: () => {
      invalidateAll();
      setConfirmPhdOpen(false);
      setPhdDrawer(null);
      toast('Ph.D. evaluation outcome recorded', { variant: 'success' });
    },
    onError,
  });

  if (isAdminOnly) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="workspace-title flex items-center gap-2">
            Projects &amp; Ph.D.
          </h1>
        </div>
        <Card className="max-w-xl rounded-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-[#BE123C]">
              <ShieldAlert className="h-5 w-5" />
              Restricted Academic Area
            </CardTitle>
            <CardDescription>
              Student project reviews and doctoral committee evaluations are restricted by
              institutional policy to academic authorities and enrolled scholars.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const projects = projectsQuery.data?.projects ?? [];
  const scholars = phdQuery.data ?? [];
  const showProjectsTab = !isStudentOnly || !isPhdScholar || projects.length > 0;
  const showPhdTab = !isStudentOnly || isPhdScholar || scholars.length > 0;

  const openGradeDrawer = (project: ProjectItem, review: ProjectReviewItem) => {
    setGradeDrawer({ project, review });
    setGradeMarks(review.marks !== null ? String(review.marks) : '');
    setGradeRemarks(review.remarks ?? '');
    setGradePublish(review.status === 'PUBLISHED');
  };

  const openPhdDrawer = (scholar: PhdScholarItem, evaluationType: PhdEvaluationType) => {
    const existing = scholar.evaluations.find((e) => e.evaluationType === evaluationType);
    setPhdDrawer({ scholar, evaluationType });
    setEvalOutcome(existing?.outcome ?? 'PASS');
    setEvalDate(
      existing?.evaluationDate
        ? existing.evaluationDate.slice(0, 10)
        : new Date().toISOString().slice(0, 10)
    );
    setEvalRemarks(existing?.remarks ?? '');
    setEvalPublish(existing?.isPublished ?? true);
  };

  return (
    <div className="module-layout space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="workspace-title flex items-center gap-2">
            Projects &amp; Ph.D.
          </h1>
          <p className="text-sm text-text-secondary mt-0.5">
            Project reviews, first-semester evaluations, and comprehensive viva records.
          </p>
        </div>

        {tab === 'projects' && projectsQuery.data?.canCreateProject && (
          <Button
            size="sm"
            onClick={() => {
              setProjTitle('');
              setProjStudentId('');
              setProjSupervisorId('');
              setCreateProjOpen(true);
            }}
            className="bg-[#174650] hover:bg-[#103841] text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Register Project
          </Button>
        )}
      </div>

      {/* Role-Aware Segmented Tabs */}
      {showProjectsTab && showPhdTab && (
        <div className="module-switcher flex flex-wrap gap-1.5 border-b border-border pb-2">
          <button
            type="button"
            onClick={() => setTab('projects')}
            className={cn(
              'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
              tab === 'projects'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                : 'text-text-secondary hover:bg-canvas-subtle'
            )}
          >
            Project Reviews
          </button>
          <button
            type="button"
            onClick={() => setTab('phd')}
            className={cn(
              'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
              tab === 'phd'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                : 'text-text-secondary hover:bg-canvas-subtle'
            )}
          >
            Ph.D. Evaluations
          </button>
        </div>
      )}

      {/* TAB 1: PROJECT REVIEWS */}
      {tab === 'projects' && showProjectsTab && (
        <div className="space-y-5">
          {projectsQuery.isLoading ? (
            <TableSkeleton rows={4} cols={3} />
          ) : projectsQuery.isError ? (
            <QueryErrorState
              error={projectsQuery.error}
              onRetry={() => void projectsQuery.refetch()}
            />
          ) : projects.length === 0 ? (
            <Card className="p-10 text-center text-sm text-text-muted">
              No student projects assigned in your scope yet.
            </Card>
          ) : (
            projects.map((proj) => (
              <div
                key={proj.id}
                className="rounded-md bg-white dark:bg-canvas-surface border border-slate-200 dark:border-border p-5 space-y-5"
              >
                {/* Project Header */}
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="navy" className="font-mono">
                        {proj.student.rollNumber}
                      </Badge>
                      <span className="text-xs font-medium text-text-secondary">
                        {proj.student.user.fullName} · {proj.student.department.code}
                      </span>
                      <Badge variant="default">{proj.academicTerm}</Badge>
                    </div>
                    <h2 className="break-words font-sans text-lg font-semibold leading-tight text-text-primary">{proj.title}</h2>
                    <dl className="mt-3 grid gap-x-8 gap-y-3 border-l-2 border-[#b59a68] pl-4 sm:grid-cols-[auto_minmax(0,1fr)]">
                      <div>
                        <dt className="text-xs font-medium text-text-secondary">Supervisor</dt>
                        <dd className="mt-1 text-sm text-text-primary">{proj.supervisor.user.fullName}</dd>
                      </div>
                      {proj.panelMembers.length > 0 && (
                        <div>
                          <dt className="text-xs font-medium text-text-secondary">Review panel</dt>
                          <dd className="mt-1 text-sm leading-relaxed text-text-primary">
                            {proj.panelMembers.map(member => member.fullName).join(', ')}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canManageProjectsOrCommittees && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditProjTitle(proj.title);
                          setEditProjSupId(proj.supervisor.id);
                          setEditProjTerm(proj.academicTerm);
                          setEditProjPanelIds(proj.panelMembers.map((m) => m.id));
                          setEditProjectModal(proj);
                        }}
                      >
                        Edit Panel
                      </Button>
                    )}
                    {proj.capabilities.canScheduleReview && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSchedProject(proj);
                          setSchedDate('');
                          setSchedVenue('CSE Seminar Hall');
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Schedule Review
                      </Button>
                    )}
                  </div>
                </div>

                {/* Horizontal Review Timeline */}
                {proj.reviews.length === 0 ? (
                  <div className="rounded-md border border-dashed border-border p-5 text-center text-xs text-text-muted">
                    No project reviews scheduled yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-4">
                    {proj.reviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="rounded-md border border-border bg-canvas p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                              Review {rev.reviewNumber}
                            </span>
                            <Badge variant={REVIEW_STATUS_BADGE[rev.status]}>
                              {formatProjectReviewStatus(rev.status)}
                            </Badge>
                          </div>

                          <div className="space-y-1 text-xs text-text-secondary">
                            <div className="flex items-center gap-1.5">
                              <Calendar className="h-3.5 w-3.5 text-text-muted" />
                              <span className="font-mono">
                                {new Date(rev.scheduledAt).toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </span>
                            </div>
                            {rev.venue && (
                              <div className="flex items-center gap-1.5">
                                <MapPin className="h-3.5 w-3.5 text-text-muted" />
                                <span>{rev.venue}</span>
                              </div>
                            )}
                          </div>

                          {rev.marks !== null && (
                            <div className="pt-2 border-t border-border space-y-1">
                              <div className="tabular-nums text-sm font-semibold tabular-nums text-text-primary">
                                {rev.marks} <span className="text-xs font-normal text-text-muted">/ 100</span>
                              </div>
                              {rev.remarks && (
                                <p className="text-xs text-text-secondary leading-relaxed">
                                  {rev.remarks}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        {proj.capabilities.canGradeReview && rev.status !== 'PUBLISHED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openGradeDrawer(proj, rev)}
                            className="w-full"
                          >
                            <ClipboardEdit className="h-3.5 w-3.5" />
                            Enter / Update Results
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: PH.D. EVALUATIONS */}
      {tab === 'phd' && showPhdTab && (
        <div className="space-y-5">
          {phdQuery.isLoading ? (
            <TableSkeleton rows={3} cols={3} />
          ) : phdQuery.isError ? (
            <QueryErrorState
              error={phdQuery.error}
              onRetry={() => void phdQuery.refetch()}
            />
          ) : scholars.length === 0 ? (
            <Card className="p-10 text-center text-sm text-text-muted">
              No Ph.D. scholar records found in your scope.
            </Card>
          ) : (
            scholars.map((scholar) => {
              const firstSem = scholar.evaluations.find(
                (e) => e.evaluationType === 'FIRST_SEMESTER'
              );
              const viva = scholar.evaluations.find(
                (e) => e.evaluationType === 'COMPREHENSIVE_VIVA'
              );

              return (
                <div
                  key={scholar.id}
                  className="rounded-md bg-white dark:bg-canvas-surface border border-slate-200 dark:border-border p-5 space-y-5"
                >
                  {/* Scholar Header + Doctoral Committee Chips */}
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="navy" className="font-mono">
                          {scholar.rollNumber}
                        </Badge>
                        <Badge variant="default">{scholar.department.code}</Badge>
                        <span className="text-xs text-text-muted font-mono">
                          Admitted {scholar.admissionYear}
                        </span>
                        {!isStudentOnly && !scholar.canRecordEvaluation && (
                          <span className="rounded-full bg-slate-100 dark:bg-canvas-subtle px-2.5 py-0.5 text-[11px] text-text-muted">
                            Department oversight (read-only)
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-semibold text-text-primary flex items-center gap-2">
                        <GraduationCap className="h-5 w-5 text-[#0F294A] dark:text-[#38BDF8]" />
                        {scholar.user.fullName}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {scholar.committees.map((c) => (
                          <span
                            key={c.id}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
                              c.committeeRole === 'CHAIR' || c.committeeRole === 'GUIDE'
                                ? 'bg-[#0F294A]/10 text-[#0F294A] border-[#0F294A]/20 dark:bg-[#38BDF8]/15 dark:text-[#38BDF8] dark:border-[#38BDF8]/30'
                                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                            )}
                          >
                            <UserCheck className="h-3 w-3" />
                            {c.committeeRole}: {c.faculty.user.fullName}
                          </span>
                        ))}
                      </div>
                    </div>
                    {canManageProjectsOrCommittees && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setCommitteeScholar(scholar);
                          setCommFacultyId(projMetaQuery.data?.faculty[0]?.id ?? '');
                          setCommRole('MEMBER');
                        }}
                      >
                        Manage Committee
                      </Button>
                    )}
                  </div>

                  {/* Visual 3-Stage Doctoral Progress Track */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* Stage 1: Enrolled */}
                    <div className="rounded-md border border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20 p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                          1. Enrolled
                        </span>
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      </div>
                      <div className="text-xs text-emerald-800 dark:text-emerald-300">
                        {scholar.programme.name}
                      </div>
                      <div className="tabular-nums text-[11px] text-emerald-700 dark:text-emerald-400">
                        Semester {scholar.currentSemester} · Active Scholar
                      </div>
                    </div>

                    {/* Stage 2 & 3: FIRST_SEMESTER & COMPREHENSIVE_VIVA */}
                    {(
                      [
                        {
                          num: 2,
                          type: 'FIRST_SEMESTER' as PhdEvaluationType,
                          record: firstSem,
                        },
                        {
                          num: 3,
                          type: 'COMPREHENSIVE_VIVA' as PhdEvaluationType,
                          record: viva,
                        },
                      ] as const
                    ).map(({ num, type, record }) => {
                      const outcome = record?.outcome ?? 'PENDING';
                      return (
                        <div
                          key={type}
                          className="rounded-md border border-border bg-canvas p-4 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-text-primary">
                                {num}. {formatPhdEvalType(type)}
                              </span>
                              <Badge variant={OUTCOME_BADGE[outcome]}>
                                {formatPhdOutcome(outcome)}
                              </Badge>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                              {record?.evaluationDate && (
                                <span className="font-mono">
                                  {new Date(record.evaluationDate).toLocaleDateString('en-IN')}
                                </span>
                              )}
                              {record?.isPublished && (
                                <Badge variant="info" className="text-[10px]">
                                  Published
                                </Badge>
                              )}
                            </div>

                            {record?.remarks && (
                              <p className="text-xs text-text-secondary leading-relaxed">
                                {record.remarks}
                              </p>
                            )}
                          </div>

                          {scholar.canRecordEvaluation && (!record?.isPublished || record.outcome === 'REVISED') && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openPhdDrawer(scholar, type)}
                              className="w-full"
                            >
                              <ClipboardEdit className="h-3.5 w-3.5" />
                              {record?.outcome === 'REVISED' ? 'Re-evaluate Outcome' : 'Record Evaluation'}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* CREATE PROJECT MODAL */}
      <Dialog open={createProjOpen} onOpenChange={setCreateProjOpen}>
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>Register Student Project</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createProjectMutation.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label htmlFor="project-title" className="text-xs font-semibold">Project Title</label>
              <Input
                id="project-title"
                required
                value={projTitle}
                onChange={(e) => setProjTitle(e.target.value)}
                placeholder="e.g., Scalable Query Optimizer"
              />
            </div>
            {projMetaQuery.isError ? (
              <QueryErrorState
                title="Project lookups unavailable"
                error={projMetaQuery.error}
                onRetry={() => void projMetaQuery.refetch()}
              />
            ) : projMetaQuery.isLoading ? (
              <p role="status" className="text-xs text-text-secondary">Loading students and supervisors…</p>
            ) : !projMetaQuery.data?.students.length || !projMetaQuery.data?.faculty.length ? (
              <p role="status" className="text-xs text-text-secondary">
                {projMetaQuery.data?.students.length ? 'No faculty supervisors are available.' : 'No students are available.'}
              </p>
            ) : null}
            <div className="space-y-1">
              <label htmlFor="project-student" className="text-xs font-semibold">Student</label>
              <SelectInput
                id="project-student"
                required
                value={projStudentId}
                onChange={(e) => setProjStudentId(e.target.value)}
              >
                <option value="">Select student</option>
                {(projMetaQuery.data?.students ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.rollNumber} — {s.user.fullName}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div className="space-y-1">
              <label htmlFor="project-supervisor" className="text-xs font-semibold">Supervisor</label>
              <SelectInput
                id="project-supervisor"
                required
                value={projSupervisorId}
                onChange={(e) => setProjSupervisorId(e.target.value)}
              >
                <option value="">Select faculty supervisor</option>
                {(projMetaQuery.data?.faculty ?? []).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.user.fullName} ({f.department.code})
                  </option>
                ))}
              </SelectInput>
            </div>
            <div className="space-y-1">
              <label htmlFor="project-term" className="text-xs font-semibold">Academic Term</label>
              <Input
                id="project-term"
                required
                value={projTerm}
                onChange={(e) => setProjTerm(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs font-semibold block">Review Panel Members (Optional)</span>
              <div className="max-h-32 overflow-y-auto rounded-md border border-border p-2 space-y-1">
                {(projMetaQuery.data?.faculty ?? []).map((f) => {
                  const checked = projPanelIds.includes(f.user.id);
                  return (
                    <label key={f.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setProjPanelIds((prev) =>
                            e.target.checked
                              ? [...prev, f.user.id]
                              : prev.filter((id) => id !== f.user.id)
                          )
                        }
                      />
                      <span>
                        {f.user.fullName} ({f.department.code})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateProjOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  createProjectMutation.isPending ||
                  projMetaQuery.isLoading ||
                  projMetaQuery.isError ||
                  !projMetaQuery.data?.students.length ||
                  !projMetaQuery.data?.faculty.length
                }
                className="bg-[#0B1F3A] text-white"
              >
                Register Project
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* EDIT PROJECT & PANEL MODAL */}
      <Dialog open={Boolean(editProjectModal)} onOpenChange={(o) => !o && setEditProjectModal(null)}>
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>Edit Project &amp; Review Panel</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateProjectMutation.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label className="text-xs font-semibold">Project Title</label>
              <Input
                required
                value={editProjTitle}
                onChange={(e) => setEditProjTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Supervisor</label>
              <SelectInput
                required
                value={editProjSupId}
                onChange={(e) => setEditProjSupId(e.target.value)}
              >
                {(projMetaQuery.data?.faculty ?? []).map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.user.fullName} ({f.department.code})
                  </option>
                ))}
              </SelectInput>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Academic Term</label>
              <Input
                required
                value={editProjTerm}
                onChange={(e) => setEditProjTerm(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs font-semibold block">Review Panel Members</span>
              <div className="max-h-36 overflow-y-auto rounded-md border border-border p-2 space-y-1">
                {(projMetaQuery.data?.faculty ?? []).map((f) => {
                  const checked = editProjPanelIds.includes(f.user.id);
                  return (
                    <label key={f.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setEditProjPanelIds((prev) =>
                            e.target.checked
                              ? [...prev, f.user.id]
                              : prev.filter((id) => id !== f.user.id)
                          )
                        }
                      />
                      <span>
                        {f.user.fullName} ({f.department.code})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditProjectModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={updateProjectMutation.isPending}
                className="bg-[#0B1F3A] text-white"
              >
                Save Project
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MANAGE PH.D. COMMITTEE MODAL */}
      <Dialog
        open={Boolean(committeeScholar)}
        onOpenChange={(o) => !o && setCommitteeScholar(null)}
      >
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>
              Doctoral Committee — {committeeScholar?.user.fullName}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              {(scholars.find((s) => s.id === committeeScholar?.id)?.committees ?? []).map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-border bg-canvas px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold">{c.committeeRole}</span> ·{' '}
                    <span>{c.faculty.user.fullName}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-[#BE123C]"
                    disabled={removeCommitteeMutation.isPending}
                    onClick={() =>
                      removeCommitteeMutation.mutate({
                        studentId: committeeScholar!.id,
                        committeeId: c.id,
                      })
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                assignCommitteeMutation.mutate();
              }}
              className="space-y-3 border-t border-border pt-3"
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-semibold">
                  Faculty Member
                  <SelectInput
                    required
                    value={commFacultyId}
                    onChange={(e) => setCommFacultyId(e.target.value)}
                  >
                    <option value="">Select faculty</option>
                    {(projMetaQuery.data?.faculty ?? []).map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.user.fullName} ({f.department.code})
                      </option>
                    ))}
                  </SelectInput>
                </label>
                <label className="space-y-1 text-xs font-semibold">
                  Role
                  <SelectInput
                    value={commRole}
                    onChange={(e) => setCommRole(e.target.value as 'CHAIR' | 'GUIDE' | 'MEMBER')}
                  >
                    <option value="CHAIR">CHAIR</option>
                    <option value="GUIDE">GUIDE</option>
                    <option value="MEMBER">MEMBER</option>
                  </SelectInput>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setCommitteeScholar(null)}>
                  Close
                </Button>
                <Button
                  type="submit"
                  disabled={assignCommitteeMutation.isPending || !commFacultyId}
                  className="bg-[#0B1F3A] text-white"
                >
                  Add / Update Member
                </Button>
              </div>
            </form>
          </div>
        </DialogContent>
      </Dialog>

      {/* SCHEDULE PROJECT REVIEW MODAL */}
      <Dialog open={Boolean(schedProject)} onOpenChange={(o) => !o && setSchedProject(null)}>
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>Schedule Project Review</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              scheduleReviewMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-lg border border-border bg-canvas p-3 text-xs">
              <div className="font-semibold">{schedProject?.title}</div>
              <div className="text-text-muted mt-0.5">
                {schedProject?.student.rollNumber} · {schedProject?.student.user.fullName}
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="project-review-scheduled-at" className="text-xs font-semibold">Scheduled Date &amp; Time</label>
              <Input
                id="project-review-scheduled-at"
                type="datetime-local"
                required
                value={schedDate}
                onChange={(e) => setSchedDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="project-review-venue" className="text-xs font-semibold">Venue</label>
              <Input
                id="project-review-venue"
                required
                value={schedVenue}
                onChange={(e) => setSchedVenue(e.target.value)}
                placeholder="e.g., CSE Seminar Hall"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setSchedProject(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={scheduleReviewMutation.isPending}
                className="bg-[#0B1F3A] text-white"
              >
                Schedule Review
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ENTER REVIEW RESULTS SLIDE-OVER DRAWER */}
      {gradeDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Enter Review Results"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setGradeDrawer(null)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-md flex-col bg-white dark:bg-canvas-surface shadow-2xl border-l border-slate-200 dark:border-border">
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <Badge variant="navy" className="font-mono">
                  Review {gradeDrawer.review.reviewNumber}
                </Badge>
                <h2 className="mt-1.5 text-base font-semibold text-text-primary">
                  Enter Review Results
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close review results drawer"
                onClick={() => setGradeDrawer(null)}
                className="rounded-lg p-1.5 text-text-muted hover:bg-canvas-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                gradeReviewMutation.mutate();
              }}
              className="flex-1 overflow-y-auto p-6 space-y-4 text-xs"
            >
              <div className="rounded-md border border-border bg-canvas p-3.5 space-y-1">
                <div className="font-semibold text-text-primary">{gradeDrawer.project.title}</div>
                <div className="text-text-muted">
                  {gradeDrawer.project.student.rollNumber} ·{' '}
                  {gradeDrawer.project.student.user.fullName}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="project-review-marks" className="font-semibold text-text-secondary">Marks (out of 100)</label>
                <Input
                  id="project-review-marks"
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  required
                  value={gradeMarks}
                  onChange={(e) => setGradeMarks(e.target.value)}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="project-review-remarks" className="font-semibold text-text-secondary">Panel Remarks</label>
                <textarea
                  id="project-review-remarks"
                  rows={4}
                  required
                  value={gradeRemarks}
                  onChange={(e) => setGradeRemarks(e.target.value)}
                  placeholder="Evaluation feedback, implementation quality, and next milestone notes..."
                  className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
                />
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-border bg-canvas p-3 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={gradePublish}
                  onChange={(e) => setGradePublish(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0B1F3A]"
                />
                <span>Publish results to student immediately</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setGradeDrawer(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={gradeReviewMutation.isPending}
                  className="bg-[#0B1F3A] text-white"
                >
                  Save Review Results
                </Button>
              </div>
            </form>
          </aside>
        </div>
      )}

      {/* RECORD PH.D. EVALUATION SLIDE-OVER DRAWER */}
      {phdDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Record Ph.D. Evaluation"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setPhdDrawer(null)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-md flex-col bg-white dark:bg-canvas-surface shadow-2xl border-l border-slate-200 dark:border-border">
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <Badge variant="navy">
                  {formatPhdEvalType(phdDrawer.evaluationType)}
                </Badge>
                <h2 className="mt-1.5 text-base font-semibold text-text-primary">
                  Record Ph.D. Evaluation
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close Ph.D. evaluation drawer"
                onClick={() => setPhdDrawer(null)}
                className="rounded-lg p-1.5 text-text-muted hover:bg-canvas-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              <div className="rounded-md border border-border bg-canvas p-3.5 space-y-1">
                <div className="font-semibold text-text-primary">
                  {phdDrawer.scholar.user.fullName}
                </div>
                <div className="tabular-nums text-text-muted">
                  {phdDrawer.scholar.rollNumber} · {phdDrawer.scholar.department.code}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="phd-evaluation-outcome" className="font-semibold text-text-secondary">Evaluation Outcome</label>
                <SelectInput
                  id="phd-evaluation-outcome"
                  value={evalOutcome}
                  onChange={(e) => setEvalOutcome(e.target.value as PhdEvaluationOutcome)}
                >
                  <option value="PASS">Pass</option>
                  <option value="REVISED">Revised (Resubmit)</option>
                  <option value="FAIL">Fail</option>
                  <option value="PENDING">Pending</option>
                </SelectInput>
              </div>

              <div className="space-y-1">
                <label htmlFor="phd-evaluation-date" className="font-semibold text-text-secondary">Evaluation Date</label>
                <Input
                  id="phd-evaluation-date"
                  type="date"
                  value={evalDate}
                  onChange={(e) => setEvalDate(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="phd-evaluation-remarks" className="font-semibold text-text-secondary">Committee Remarks</label>
                <textarea
                  id="phd-evaluation-remarks"
                  rows={4}
                  value={evalRemarks}
                  onChange={(e) => setEvalRemarks(e.target.value)}
                  placeholder="Doctoral committee assessment remarks..."
                  className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
                />
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-border bg-canvas p-3 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={evalPublish}
                  onChange={(e) => setEvalPublish(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0B1F3A]"
                />
                <span>Publish outcome to scholar</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setPhdDrawer(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => setConfirmPhdOpen(true)}
                  className="bg-[#0B1F3A] text-white"
                >
                  Record Outcome
                </Button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {confirmPhdOpen && phdDrawer && (
        <ConfirmModal
          open={true}
          onOpenChange={setConfirmPhdOpen}
          title="Confirm Ph.D. Evaluation Outcome"
          description={`Record '${formatPhdOutcome(evalOutcome)}' for ${phdDrawer.scholar.user.fullName} (${formatPhdEvalType(phdDrawer.evaluationType)})?`}
          confirmLabel="Confirm & Save"
          isLoading={recordPhdEvalMutation.isPending}
          onConfirm={() => recordPhdEvalMutation.mutate()}
        />
      )}
    </div>
  );
}
