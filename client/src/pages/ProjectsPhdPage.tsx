import { AcademicDirectory } from './AcademicDirectory';
import { useSearchParams } from 'react-router-dom';
import { ResearchRecord } from './ResearchRecord';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { TableSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest } from '@/lib/api';
import {
  cn,
  getProjectsModuleLabel,
} from '@/lib/utils';
import {
  PhdScholarItem,
  ProjectItem,
  ProjectReviewItem,
  ProjectsListResponse,
} from '@/types/lms';

type PageTab = 'projects' | 'phd';



export function ProjectsPhdPage() {
  const { user, activeAssignment, assignments } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const activeRole = activeAssignment?.roleCode;
  const committeeView = activeAssignment?.scopeType === 'PHD_COMMITTEE';
  const isAdminOnly = activeRole
    ? activeRole === 'ADMIN'
    : assignments.some((a) => a.roleCode === 'ADMIN') &&
      !assignments.some((a) =>
        ['STUDENT', 'FACULTY', 'HOD', 'DEAN_ACADEMICS'].includes(a.roleCode)
      );
  const isStudentOnly = activeRole
    ? activeRole === 'STUDENT'
    : assignments.some((a) => a.roleCode === 'STUDENT') &&
      !assignments.some((a) => ['FACULTY', 'HOD', 'DEAN_ACADEMICS'].includes(a.roleCode));
  const isPhdScholar = isStudentOnly && user?.programme?.level === 'PHD';
  const moduleLabel = getProjectsModuleLabel(
    activeAssignment ?? assignments[0],
    user?.programme?.level
  );

  const [params, setParams] = useSearchParams();
  const requestedTab = params.get('tab');
  const tab: PageTab =
    committeeView || isPhdScholar || (!isStudentOnly && requestedTab === 'phd')
      ? 'phd'
      : 'projects';
  const setTab = (value: PageTab) => setParams({ tab: value }, { replace: true });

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

  useEffect(() => {
    if (!gradeDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGradeDrawer(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gradeDrawer]);

  const projectsQuery = useQuery({
    queryKey: ['projects-list', activeAssignment?.id],
    enabled: !isAdminOnly && !committeeView && (!isStudentOnly || !isPhdScholar),
    queryFn: async () => (await apiRequest<ProjectsListResponse>('/projects')).data,
  });

  const phdQuery = useQuery({
    queryKey: ['phd-scholars', activeAssignment?.id],
    enabled: !isAdminOnly && !!activeAssignment && (!isStudentOnly || isPhdScholar),
    queryFn: async () => (await apiRequest<PhdScholarItem[]>(
      `/phd/scholars?assignmentId=${activeAssignment!.id}`
    )).data,
  });

  const canManageProjects = Boolean(projectsQuery.data?.canCreateProject) &&
    activeRole === 'HOD';

  const projMetaQuery = useQuery({
    queryKey: ['projects-meta'],
    enabled: createProjOpen || Boolean(editProjectModal),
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
    qc.invalidateQueries({ queryKey: ['dashboard-my-phd'] });
    qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
  };

  const onError = (err: unknown) => {
    toast('Action failed', {
      description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      variant: 'error',
    });
  };

  const createProjectMutation = useMutation({
    mutationFn: async () => {
      return apiRequest('/projects', {
        method: 'POST',
        body: JSON.stringify({
          title: projTitle.trim(),
          studentId: projStudentId,
          supervisorId: projSupervisorId,
          academicTerm: projTerm.trim(),
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setCreateProjOpen(false);
      setProjTitle('');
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
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setEditProjectModal(null);
      toast('Guide assignment updated', { variant: 'success' });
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


  if (isAdminOnly) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="workspace-title flex items-center gap-2">
            {moduleLabel}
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
  const showProjectsTab = !committeeView && (!isStudentOnly || !isPhdScholar || projects.length > 0);
  const showPhdTab = !isStudentOnly || isPhdScholar || scholars.length > 0;



  return (
    <div className="module-layout space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="workspace-title flex items-center gap-2">
            {moduleLabel}
          </h1>
          <p className="text-sm text-text-secondary mt-0.5">
            {committeeView
              ? activeAssignment.scopeLabel
              : isPhdScholar
                ? 'Your registration, supervision and doctoral committee'
                : isStudentOnly
                  ? 'View your project and assigned guide.'
                  : 'Project guides and read-only doctoral records · Sample data'}
          </p>
        </div>

        {tab === 'projects' && canManageProjects && (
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
            Projects & guides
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
            Ph.D. Scholars
          </button>
        </div>
      )}

      {/* TAB 1: PROJECT REVIEWS */}
      {tab === 'projects' && showProjectsTab && (
        <div className="space-y-5">
          {projectsQuery.isLoading ? (
            <TableSkeleton rows={4} cols={3} />
          ) : projectsQuery.isError ? (
            <Card className="flex items-center justify-between gap-3 p-5">
              <p className="text-sm text-[#BE123C]">Unable to load projects. Please retry.</p>
              <Button variant="outline" size="sm" onClick={() => projectsQuery.refetch()}>
                Retry
              </Button>
            </Card>
          ) : projects.length === 0 ? (
            <Card className="p-10 text-center text-sm text-text-muted">
              No student projects assigned in your scope yet.
            </Card>
          ) : (
            <AcademicDirectory items={projects} role={activeRole}>
            {proj => (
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
                    {canManageProjects && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditProjTitle(proj.title);
                          setEditProjSupId(proj.supervisor.id);
                          setEditProjTerm(proj.academicTerm);
                          setEditProjectModal(proj);
                        }}
                      >
                        Edit guide
                      </Button>
                    )}
                  </div>
                </div>

              </div>
            )}
            </AcademicDirectory>
          )}
        </div>
      )}

      {/* TAB 2: PH.D. EVALUATIONS */}
      {tab === 'phd' && showPhdTab && (
        <div className="space-y-5">
          {phdQuery.isLoading ? (
            <TableSkeleton rows={3} cols={3} />
          ) : phdQuery.isError ? (
            <Card className="flex items-center justify-between gap-3 p-5">
              <p className="text-sm text-[#BE123C]">Unable to load Ph.D. scholar records.</p>
              <Button variant="outline" size="sm" onClick={() => phdQuery.refetch()}>
                Retry
              </Button>
            </Card>
          ) : scholars.length === 0 ? (
            <Card className="p-10 text-center text-sm text-text-muted">
              {activeRole === 'FACULTY' && activeAssignment?.scopeType !== 'PHD_COMMITTEE'
                ? 'You are currently not assigned as a guide or co-guide to any Ph.D. scholars.'
                : 'No Ph.D. scholars found for this appointment.'}
            </Card>
          ) : (
            <AcademicDirectory items={scholars} role={activeRole}>
              {scholar => <ResearchRecord key={scholar.id} scholar={scholar} />}
            </AcademicDirectory>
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
              <label htmlFor="new-project-project-title" className="text-xs font-semibold">Project Title</label>
              <Input id="new-project-project-title"
                required
                value={projTitle}
                onChange={(e) => setProjTitle(e.target.value)}
                placeholder="e.g., Scalable Query Optimizer"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="new-project-student" className="text-xs font-semibold">Student</label>
              <SelectInput id="new-project-student"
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
              <label htmlFor="new-project-supervisor" className="text-xs font-semibold">Supervisor</label>
              <SelectInput id="new-project-supervisor"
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
              <label htmlFor="new-project-academic-term" className="text-xs font-semibold">Academic Term</label>
              <Input id="new-project-academic-term"
                required
                value={projTerm}
                onChange={(e) => setProjTerm(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateProjOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createProjectMutation.isPending}
                className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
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
            <DialogTitle>Project and guide</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateProjectMutation.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label htmlFor="edit-project-project-title" className="text-xs font-semibold">Project Title</label>
              <Input id="edit-project-project-title"
                required
                value={editProjTitle}
                onChange={(e) => setEditProjTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="edit-project-supervisor" className="text-xs font-semibold">Supervisor</label>
              <SelectInput id="edit-project-supervisor"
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
              <label htmlFor="edit-project-academic-term" className="text-xs font-semibold">Academic Term</label>
              <Input id="edit-project-academic-term"
                required
                value={editProjTerm}
                onChange={(e) => setEditProjTerm(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditProjectModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={updateProjectMutation.isPending}
                className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
              >
                Save Project
              </Button>
            </div>
          </form>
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
              <label className="text-xs font-semibold">Scheduled Date &amp; Time</label>
              <Input
                type="datetime-local"
                required
                value={schedDate}
                onChange={(e) => setSchedDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Venue</label>
              <Input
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
                className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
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
                <label className="font-semibold text-text-secondary">Marks (out of 100)</label>
                <Input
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
                <label className="font-semibold text-text-secondary">Panel Remarks</label>
                <textarea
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
                  className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
                >
                  Save Review Results
                </Button>
              </div>
            </form>
          </aside>
        </div>
      )}

    </div>
  );
}
