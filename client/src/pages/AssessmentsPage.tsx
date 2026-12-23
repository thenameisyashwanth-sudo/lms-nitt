import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronLeft,
  Edit3,
  FileSpreadsheet,
  Globe,
  Lock,
  MessageSquarePlus,
  Plus,
  Save,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { TableSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest, downloadAuthorizedFile, fetchAllPages } from '@/lib/api';
import { cn, formatCorrectionStatus, formatMarkStatus, formatTimestamp } from '@/lib/utils';
import {
  AssessmentConfig,
  AssessmentCoursesContextResponse,
  CorrectionStatus,
  CourseMarksResponse,
  MarkCorrectionRequestItem,
  MarkStatus,
  MyMarksResponse,
} from '@/types/lms';

type AssessmentsTab = 'results' | 'marks' | 'corrections' | 'policies';

const MARK_STATUS_BADGE: Record<MarkStatus, 'default' | 'warning' | 'info' | 'success'> = {
  DRAFT: 'warning',
  LOCKED: 'default',
  APPROVED: 'info',
  PUBLISHED: 'success',
};

const CORRECTION_BADGE: Record<
  CorrectionStatus,
  'warning' | 'info' | 'success' | 'danger'
> = {
  REQUESTED: 'warning',
  HOD_REVIEWED: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
};

interface DraftMarkCell {
  marks: string;
  isAbsent: boolean;
}

export function AssessmentsPage() {
  const { activeAssignment, assignments, hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const contextsQuery = useQuery({
    queryKey: ['assessments-context', activeAssignment?.id],
    queryFn: async () =>
      (await apiRequest<AssessmentCoursesContextResponse>('/assessments/courses-context')).data,
  });

  const activeRole = activeAssignment?.roleCode;
  const roleMode = contextsQuery.data?.roleMode;
  const isStudent = activeRole ? activeRole === 'STUDENT' : roleMode === 'STUDENT';
  const isAdminOnly = activeRole ? activeRole === 'ADMIN' : roleMode === 'ADMIN';
  const isDean = activeRole
    ? activeRole === 'DEAN_ACADEMICS'
    : roleMode === 'DEAN_ACADEMICS' || assignments.some((a) => a.roleCode === 'DEAN_ACADEMICS');
  const isHod = activeRole ? activeRole === 'HOD' : assignments.some((a) => a.roleCode === 'HOD');

  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const [tab, setTab] = useState<AssessmentsTab>(() => {
    if (requestedTab === 'corrections') return 'corrections';
    if (requestedTab === 'policies' && isDean) return 'policies';
    if (requestedTab === 'results') return 'results';
    return 'marks';
  });
  useEffect(() => {
    if (requestedTab === 'corrections' && !isAdminOnly) setTab('corrections');
    else if (requestedTab === 'policies' && isDean) setTab('policies');
  }, [requestedTab, isAdminOnly, isDean]);
  useEffect(() => {
    if (isStudent && tab === 'marks') setTab('results');
    if (!isStudent && tab === 'results') setTab('marks');
  }, [isStudent, tab]);

  const allOfferings = contextsQuery.data?.offerings ?? [];

  const availableDepts = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    for (const o of allOfferings) {
      map.set(o.course.department.id, o.course.department);
    }
    return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
  }, [allOfferings]);

  const availableSemesters = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; isActive?: boolean; yearLabel: string }
    >();
    for (const o of allOfferings) {
      map.set(o.semester.id, {
        id: o.semester.id,
        name: o.semester.name,
        isActive: o.semester.isActive,
        yearLabel: o.semester.academicYear.label,
      });
    }
    return Array.from(map.values());
  }, [allOfferings]);

  const [deptFilter, setDeptFilter] = useState('');
  const [courseSearch, setCourseSearch] = useState('');
  const [selectedSemFilter, setSemFilter] = useState<string | null>(null);
  const semFilter =
    selectedSemFilter ?? availableSemesters.find((s) => s.isActive)?.id ?? '';

  const offeringsInSemester = useMemo(
    () => allOfferings.filter((o) => !semFilter || o.semester.id === semFilter),
    [allOfferings, semFilter]
  );

  const offerings = useMemo(
    () =>
      offeringsInSemester.filter(
        (o) => !deptFilter || o.course.department.id === deptFilter
      ),
    [offeringsInSemester, deptFilter]
  );

  const requiresExplicitSelection = isDean || availableDepts.length > 1;
  const [selectedOfferingId, setSelectedOfferingId] = useState('');
  const activeOffering =
    offerings.find((o) => o.id === selectedOfferingId) ??
    (requiresExplicitSelection ? null : offerings[0] ?? null);
  const activeOfferingId = activeOffering?.id ?? '';

  const [selectedComponentId, setSelectedComponentId] = useState('');

  // Editable marks state
  const [draftMarks, setDraftMarks] = useState<Record<string, DraftMarkCell>>({});
  const [dirtyMarks, setDirtyMarks] = useState(false);
  const syncedKeyRef = useRef<string>('');
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    setDeptFilter('');
    setCourseSearch('');
    setSelectedOfferingId('');
    setSelectedComponentId('');
    setDraftMarks({});
    setDirtyMarks(false);
    syncedKeyRef.current = '';
  }, [activeAssignment?.id]);

  const deptCourseCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of offeringsInSemester) {
      counts.set(o.course.department.id, (counts.get(o.course.department.id) ?? 0) + 1);
    }
    return counts;
  }, [offeringsInSemester]);

  const visiblePickerOfferings = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    return offerings.filter((o) => {
      if (!q) return true;
      return (
        o.course.code.toLowerCase().includes(q) ||
        o.course.title.toLowerCase().includes(q) ||
        o.course.department.code.toLowerCase().includes(q) ||
        o.course.department.name.toLowerCase().includes(q)
      );
    });
  }, [offerings, courseSearch]);

  // Component modal
  const [compModal, setCompModal] = useState<{
    open: boolean;
    editingId: string | null;
  }>({ open: false, editingId: null });
  const [internal, setInternal] = useState(true);
  const [compName, setCompName] = useState('');
  const [compMaxMarks, setCompMaxMarks] = useState('20');
  const [compWeightage, setCompWeightage] = useState('20');

  // Confirmation modal for lock / approve / publish
  const [confirmPipeline, setConfirmPipeline] = useState<{
    type: 'lock' | 'approve' | 'publish';
    componentId: string;
    componentName: string;
  } | null>(null);

  // Correction request creation modal
  const [corrModal, setCorrModal] = useState<{
    studentMarkId: string;
    label: string;
    currentMarks: number | null;
    maxMarks: number;
  } | null>(null);
  const [corrRequestedMarks, setCorrRequestedMarks] = useState('');
  const [corrReason, setCorrReason] = useState('');

  // Correction slide-over drawer
  const [selectedCorrection, setSelectedCorrection] =
    useState<MarkCorrectionRequestItem | null>(null);
  const [hodNote, setHodNote] = useState('');
  const [deanDecision, setDeanDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [deanNote, setDeanNote] = useState('');
  const [confirmDeanOpen, setConfirmDeanOpen] = useState(false);

  useEffect(() => {
    if (!selectedCorrection) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedCorrection(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCorrection]);

  // Policies modal (Dean)
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyName, setPolicyName] = useState('');
  const [policyPass, setPolicyPass] = useState('35');
  const [policyLock, setPolicyLock] = useState(
    'Faculty publish internal marks directly. End-semester marks require approval. Published marks require a correction request.'
  );
  const [policySemId, setPolicySemId] = useState('');
  const [policyProgId, setPolicyProgId] = useState('');

  const myMarksQuery = useQuery({
    queryKey: ['assessments-my-marks'],
    enabled: isStudent,
    queryFn: async () => (await apiRequest<MyMarksResponse>('/assessments/my-marks')).data,
  });

  const courseMarksQuery = useQuery({
    queryKey: ['assessments-course-marks', activeOfferingId],
    enabled: !isStudent && !isAdminOnly && Boolean(activeOfferingId) && tab === 'marks',
    refetchOnWindowFocus: !dirtyMarks,
    queryFn: async () =>
      (await apiRequest<CourseMarksResponse>(`/assessments/courses/${activeOfferingId}/marks`)).data,
  });

  const correctionsQuery = useQuery({
    queryKey: ['assessments-corrections'],
    enabled: !isAdminOnly && tab === 'corrections',
    queryFn: async () =>
      (await apiRequest<MarkCorrectionRequestItem[]>('/assessments/corrections')).data,
  });

  const configsQuery = useQuery({
    queryKey: ['assessments-configs'],
    enabled: isDean && tab === 'policies',
    queryFn: async () => (await apiRequest<AssessmentConfig[]>('/assessments/configs')).data,
  });

  const semestersLookup = useQuery({
    queryKey: ['assessments-semesters'],
    enabled: isDean && policyModalOpen,
    queryFn: () => fetchAllPages<{ id: string; name: string }>('/semesters'),
  });

  const programmesLookup = useQuery({
    queryKey: ['assessments-programmes'],
    enabled: isDean && policyModalOpen,
    queryFn: () => fetchAllPages<{ id: string; code: string; name: string }>('/programmes'),
  });

  const components = courseMarksQuery.data?.components ?? [];
  const activeComponent =
    components.find((c) => c.id === selectedComponentId) ?? components[0] ?? null;

  // Sync draftMarks state when selected component changes or when clean data arrives
  useEffect(() => {
    if (!courseMarksQuery.data || !activeComponent) {
      if (!dirtyMarks) {
        setDraftMarks({});
        setDirtyMarks(false);
        syncedKeyRef.current = '';
      }
      return;
    }
    const nextKey = `${activeOfferingId}:${activeComponent.id}`;
    if (dirtyMarks && syncedKeyRef.current === nextKey) {
      return;
    }
    const next: Record<string, DraftMarkCell> = {};
    for (const st of courseMarksQuery.data.students) {
      const m = st.marksByComponent[activeComponent.id];
      next[st.studentId] = {
        marks:
          m && m.marksObtained !== null && !m.isAbsent ? String(m.marksObtained) : '',
        isAbsent: Boolean(m?.isAbsent),
      };
    }
    syncedKeyRef.current = nextKey;
    setDraftMarks(next);
    setDirtyMarks(false);
  }, [courseMarksQuery.data, activeComponent?.id, activeOfferingId, dirtyMarks]);

  useEffect(() => {
    if (!dirtyMarks) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirtyMarks]);

  const confirmDiscardIfDirty = (action: () => void) => {
    if (
      dirtyMarks &&
      !window.confirm('You have unsaved marks edits. Discard changes and continue?')
    ) {
      return;
    }
    setDirtyMarks(false);
    action();
  };

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
    qc.invalidateQueries({ queryKey: ['assessments-course-marks'] });
    qc.invalidateQueries({ queryKey: ['assessments-my-marks'] });
    qc.invalidateQueries({ queryKey: ['assessments-corrections'] });
    qc.invalidateQueries({ queryKey: ['assessments-configs'] });
  };

  const onError = (err: unknown) => {
    toast('Action failed', {
      description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      variant: 'error',
    });
  };

  const saveComponentMutation = useMutation({
    mutationFn: async () => {
      const payload = JSON.stringify({
        name: compName.trim(),
        ...(!compModal.editingId && { isInternal: internal }),
        maxMarks: Number(compMaxMarks),
        weightage: Number(compWeightage),
      });
      if (compModal.editingId) {
        return apiRequest(`/assessments/components/${compModal.editingId}`, {
          method: 'PATCH',
          body: payload,
        });
      }
      return apiRequest(`/assessments/courses/${activeOfferingId}/components`, {
        method: 'POST',
        body: payload,
      });
    },
    onSuccess: () => {
      invalidateAll();
      setCompModal({ open: false, editingId: null });
      toast(compModal.editingId ? 'Component updated' : 'Component added', {
        variant: 'success',
      });
    },
    onError,
  });

  const saveMarksMutation = useMutation({
    mutationFn: async () => {
      if (!activeComponent || !courseMarksQuery.data) return;
      const entries = courseMarksQuery.data.students
        .filter((st) => {
          const existing = st.marksByComponent[activeComponent.id];
          if (existing && existing.status !== 'DRAFT') return false;
          const cell = draftMarks[st.studentId];
          if (!cell) return false;
          const hasValue = cell.isAbsent || cell.marks.trim() !== '';
          const hadSavedDraft = Boolean(existing && existing.status === 'DRAFT');
          return hasValue || hadSavedDraft;
        })
        .map((st) => {
          const cell = draftMarks[st.studentId];
          const cleared = !cell.isAbsent && cell.marks.trim() === '';
          return {
            studentId: st.studentId,
            marksObtained: cell.isAbsent || cleared ? null : Number(cell.marks),
            isAbsent: cell.isAbsent,
          };
        });

      if (entries.length === 0) {
        return null;
      }

      return apiRequest(`/assessments/components/${activeComponent.id}/marks`, {
        method: 'PUT',
        body: JSON.stringify({ entries }),
      });
    },
    onSuccess: (res) => {
      if (!res) {
        toast('Enter marks before saving drafts', { variant: 'warning' });
        return;
      }
      syncedKeyRef.current = '';
      setDirtyMarks(false);
      invalidateAll();
      toast('Draft marks saved', { variant: 'success' });
    },
    onError,
  });

  const pipelineMutation = useMutation({
    mutationFn: async () => {
      if (!confirmPipeline) return;
      return apiRequest(
        `/assessments/components/${confirmPipeline.componentId}/${confirmPipeline.type}`,
        { method: 'POST' }
      );
    },
    onSuccess: () => {
      const t = confirmPipeline?.type;
      invalidateAll();
      setConfirmPipeline(null);
      toast(
        t === 'lock'
          ? 'Component locked'
          : t === 'approve'
          ? 'Marks approved & finalized'
          : 'Marks published to students',
        { variant: 'success' }
      );
    },
    onError,
  });

  const createCorrectionMutation = useMutation({
    mutationFn: async () => {
      if (!corrModal) return;
      return apiRequest('/assessments/corrections', {
        method: 'POST',
        body: JSON.stringify({
          studentMarkId: corrModal.studentMarkId,
          requestedMarks: Number(corrRequestedMarks),
          reason: corrReason.trim(),
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setCorrModal(null);
      setCorrRequestedMarks('');
      setCorrReason('');
      toast('Correction request submitted', { variant: 'success' });
    },
    onError,
  });

  const hodReviewMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCorrection) return;
      return apiRequest(`/assessments/corrections/${selectedCorrection.id}/hod-review`, {
        method: 'PATCH',
        body: JSON.stringify({ note: hodNote.trim() }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setSelectedCorrection(null);
      setHodNote('');
      toast('Correction forwarded to Dean (Academics)', { variant: 'success' });
    },
    onError,
  });

  const deanDecideMutation = useMutation({
    mutationFn: async () => {
      if (!selectedCorrection) return;
      return apiRequest(`/assessments/corrections/${selectedCorrection.id}/decide`, {
        method: 'PATCH',
        body: JSON.stringify({ decision: deanDecision, note: deanNote.trim() }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setConfirmDeanOpen(false);
      setSelectedCorrection(null);
      setDeanNote('');
      toast(
        deanDecision === 'APPROVE'
          ? 'Correction approved and marks updated'
          : 'Correction request rejected',
        { variant: 'success' }
      );
    },
    onError,
  });

  const createPolicyMutation = useMutation({
    mutationFn: async () =>
      apiRequest('/assessments/configs', {
        method: 'POST',
        body: JSON.stringify({
          semesterId: policySemId,
          programmeId: policyProgId,
          name: policyName.trim(),
          rulesJson: {
            maxWeightageSum: 100,
            passThreshold: Number(policyPass),
            lockPolicy: policyLock.trim(),
          },
        }),
      }),
    onSuccess: () => {
      invalidateAll();
      setPolicyModalOpen(false);
      setPolicyName('');
      toast('Institute assessment policy created', { variant: 'success' });
    },
    onError,
  });

  const handleExport = async (courseId?: string) => {
    try {
      const qs = courseId ? `&courseOfferingId=${encodeURIComponent(courseId)}` : '';
      await downloadAuthorizedFile(
        `/assessments/export?format=csv${qs}`,
        isAdminOnly
          ? 'lms-nitt-assessments-technical-summary.csv'
          : 'lms-nitt-assessment-marks.csv'
      );
      toast('CSV exported', { variant: 'success' });
    } catch (err) {
      onError(err);
    }
  };

  // Validate marks input cells
  const invalidStudents = useMemo(() => {
    const set = new Set<string>();
    if (!activeComponent || !courseMarksQuery.data) return set;
    for (const st of courseMarksQuery.data.students) {
      const cell = draftMarks[st.studentId];
      if (!cell || cell.isAbsent || cell.marks.trim() === '') continue;
      const num = Number(cell.marks);
      if (Number.isNaN(num) || num < 0 || num > activeComponent.maxMarks) {
        set.add(st.studentId);
      }
    }
    return set;
  }, [draftMarks, activeComponent, courseMarksQuery.data]);

  // Determine active component pipeline stage
  const componentStage = useMemo(() => {
    if (!activeComponent || !courseMarksQuery.data) return 'DRAFT' as MarkStatus;
    const statuses = courseMarksQuery.data.students
      .map((s) => s.marksByComponent[activeComponent.id]?.status)
      .filter(Boolean) as MarkStatus[];
    if (statuses.some((s) => s === 'PUBLISHED')) return 'PUBLISHED';
    if (statuses.some((s) => s === 'APPROVED')) return 'APPROVED';
    if (activeComponent.isLocked || statuses.some((s) => s === 'LOCKED')) return 'LOCKED';
    return 'DRAFT';
  }, [activeComponent, courseMarksQuery.data]);

  const hasApprovableMarks = useMemo(() => {
    if (!activeComponent || !courseMarksQuery.data) return false;
    return courseMarksQuery.data.students.some((s) => {
      const st = s.marksByComponent[activeComponent.id]?.status;
      return st === 'DRAFT' || st === 'LOCKED';
    });
  }, [activeComponent, courseMarksQuery.data]);

  const hasPublishableMarks = useMemo(() => {
    if (!activeComponent || !courseMarksQuery.data) return false;
    return courseMarksQuery.data.students.some(
      (s) => s.marksByComponent[activeComponent.id]?.status === 'APPROVED'
    );
  }, [activeComponent, courseMarksQuery.data]);

  if (contextsQuery.isLoading) {
    return (
      <div className="space-y-6">
        <TableSkeleton rows={5} cols={4} />
      </div>
    );
  }

  // ADMIN Technical Reports Only View
  if (isAdminOnly) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-sans text-2xl font-semibold tracking-tight text-text-primary">
            Assessments &amp; Marks
          </h1>
          <p className="text-sm text-text-secondary mt-0.5">
            View assessment completion totals by course.
          </p>
        </div>

        <Card className="max-w-2xl rounded-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#0F294A] dark:text-[#38BDF8]" />
              Technical Reports Only
            </CardTitle>
            <CardDescription>
              Individual student marks, grades, and correction histories are restricted by
              institutional policy to academic authorities.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-text-secondary leading-relaxed">
              You may export an aggregate technical summary CSV containing department codes, course
              offerings, component lock counts, and publication counts without exposing any student
              identities or scores.
            </p>
            <Button
              onClick={() => handleExport()}
              className="bg-[#174650] hover:bg-[#103841] text-white"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Export Technical Summary CSV
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const caps = courseMarksQuery.data?.capabilities;
  const isInternal = activeComponent?.isInternal === true;
  const instructor = caps?.isAssignedFaculty && activeRole === 'FACULTY' &&
    activeAssignment?.scopeType !== 'PHD_COMMITTEE' &&
    (activeAssignment?.scopeType !== 'COURSE_OFFERING' || activeAssignment.scopeId === activeOfferingId);
  const canEnter = isInternal ? instructor : caps?.canEnterMarks;
  const savedCount = activeComponent ? courseMarksQuery.data?.students.filter(student => {
    const mark = student.marksByComponent[activeComponent.id];
    return mark && mark.status !== 'PUBLISHED';
  }).length ?? 0 : 0;
  const totalWeightage = components.reduce((s, c) => s + c.weightage, 0);

  return (
    <div className="module-layout space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-sans text-2xl font-semibold tracking-tight text-text-primary">
            Assessments &amp; Marks
          </h1>
          <p className="text-sm text-text-secondary mt-0.5">
            {isStudent
              ? 'View your published marks or request a correction.'
              : isHod || isDean
              ? 'Review course results and mark correction requests.'
              : 'Enter marks and publish internal assessment results.'}
          </p>
        </div>

        {hasPermission('assessment:export') && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => handleExport(isStudent ? undefined : activeOfferingId || undefined)}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {isStudent
              ? 'Export My Results CSV'
              : activeOfferingId
              ? 'Export Course Marks CSV'
              : 'Export All Marks CSV'}
          </Button>
        )}
      </div>

      {/* Clean Role-Scoped Tabs */}
      <div className="module-switcher flex flex-wrap gap-1.5 border-b border-border pb-2">
        {isStudent ? (
          <button
            type="button"
            onClick={() => setTab('results')}
            className={cn(
              'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
              tab === 'results'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                : 'text-text-secondary hover:bg-canvas-subtle'
            )}
          >
            My Results
          </button>
        ) : (
          <button
            type="button"
            onClick={() => confirmDiscardIfDirty(() => setTab('marks'))}
            className={cn(
              'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
              tab === 'marks'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                : 'text-text-secondary hover:bg-canvas-subtle'
            )}
          >
            Course Marks
          </button>
        )}

        <button
          type="button"
          onClick={() => confirmDiscardIfDirty(() => setTab('corrections'))}
          className={cn(
            'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
            tab === 'corrections'
              ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
              : 'text-text-secondary hover:bg-canvas-subtle'
          )}
        >
          Correction Requests
        </button>

        {isDean && (
          <button
            type="button"
            onClick={() => confirmDiscardIfDirty(() => setTab('policies'))}
            className={cn(
              'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
              tab === 'policies'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                : 'text-text-secondary hover:bg-canvas-subtle'
            )}
          >
            Institute Policies
          </button>
        )}
      </div>

      {/* TAB 1 (STUDENT): MY RESULTS */}
      {tab === 'results' && isStudent && (
        <div className="space-y-4">
          {myMarksQuery.isLoading ? (
            <TableSkeleton rows={4} cols={4} />
          ) : myMarksQuery.isError ? (
            <Card className="flex items-center justify-between gap-3 p-5">
              <p className="text-sm text-[#BE123C]">Unable to load published results. Please retry.</p>
              <Button variant="outline" size="sm" onClick={() => myMarksQuery.refetch()}>
                Retry
              </Button>
            </Card>
          ) : !myMarksQuery.data?.courses.length ? (
            <Card className="p-10 text-center text-sm text-text-muted">
              No enrolled courses found for the current semester.
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {myMarksQuery.data.courses.map((courseBlock) => (
                <div
                  key={courseBlock.courseOffering.id}
                  className="rounded-md bg-white dark:bg-canvas-surface border border-slate-200 dark:border-border p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                          {courseBlock.courseOffering.course.code}
                        </span>
                        <Badge variant="default">Sec {courseBlock.courseOffering.section}</Badge>
                      </div>
                      <h3 className="mt-1 text-base font-semibold text-text-primary">
                        {courseBlock.courseOffering.course.title}
                      </h3>
                    </div>
                    {courseBlock.summary.publishedWeightage > 0 && (
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-text-secondary">Published total</p>
                        <p className="text-sm font-semibold tabular-nums">
                          {courseBlock.summary.weightedTotal} / {courseBlock.summary.publishedWeightage}
                        </p>
                      </div>
                    )}
                  </div>

                  {courseBlock.components.filter((c) => c.mark !== null).length === 0 ? (
                    <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-text-muted">
                      No marks have been published for this course yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {courseBlock.components.map((comp) => {
                        if (!comp.mark) return null;
                        const pct =
                          !comp.mark.isAbsent &&
                          comp.mark.marksObtained !== null &&
                          comp.maxMarks > 0
                            ? Math.min(100, Math.round((comp.mark.marksObtained / comp.maxMarks) * 100))
                            : 0;
                        return (
                          <div
                            key={comp.componentId}
                            className="rounded-md border border-border bg-canvas p-3.5 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-semibold text-text-primary">
                                  {comp.name}
                                </div>
                                <div className="text-[11px] text-text-muted">
                                  Weightage: {comp.weightage}%
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="whitespace-nowrap text-sm font-semibold tabular-nums">
                                  {comp.mark.isAbsent ? 'AB' : comp.mark.marksObtained}{' '}
                                  <span className="text-xs font-normal text-text-muted">
                                    / {comp.maxMarks}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#0B1F3A] dark:bg-[#38BDF8]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-text-secondary tabular-nums">
                                Weighted score {comp.mark.weightedContribution ?? 0} / {comp.weightage}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setCorrRequestedMarks(
                                    comp.mark?.marksObtained !== null && comp.mark?.marksObtained !== undefined
                                      ? String(comp.mark.marksObtained)
                                      : ''
                                  );
                                  setCorrReason('');
                                  setCorrModal({
                                    studentMarkId: comp.mark!.id,
                                    label: `${courseBlock.courseOffering.course.code} — ${comp.name}`,
                                    currentMarks: comp.mark!.marksObtained,
                                    maxMarks: comp.maxMarks,
                                  });
                                }}
                                className="inline-flex items-center gap-1 font-medium text-[#0F294A] dark:text-[#38BDF8] hover:underline"
                              >
                                <MessageSquarePlus className="h-3 w-3" />
                                Request Correction
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2 (FACULTY / HOD / DEAN): COURSE MARKS */}
      {tab === 'marks' && !isStudent && (
        <div className="space-y-5">
          {!requiresExplicitSelection ? (
            <section aria-label="Course selection" className="flex flex-wrap items-end gap-4 rounded-md border border-border bg-canvas-surface p-4 text-xs font-medium text-text-secondary sm:p-5">
              {availableSemesters.length > 0 && (
                <label className="grid min-w-0 gap-1.5">Semester
                <SelectInput
                  aria-label="Filter assessment courses by semester"
                  value={semFilter}
                  onChange={(e) =>
                    confirmDiscardIfDirty(() => {
                      setSemFilter(e.target.value);
                      setSelectedOfferingId('');
                      setSelectedComponentId('');
                    })
                  }
                  className="w-full"
                >
                  <option value="">All Semesters</option>
                  {availableSemesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.yearLabel})
                    </option>
                  ))}
                </SelectInput></label>
              )}
              <label className="grid min-w-0 flex-[2_1_16rem] gap-1.5">Course offering
                <SelectInput value={activeOfferingId} onChange={e => confirmDiscardIfDirty(() => {
                  setSelectedOfferingId(e.target.value);
                  setSelectedComponentId('');
                })}>
                  {!offerings.length && <option value="">No course offerings</option>}
                  {offerings.map(o => <option key={o.id} value={o.id}>
                    {o.course.department.code} · {o.course.code} — {o.course.title} (Section {o.section})
                  </option>)}
                </SelectInput>
              </label>
              {caps?.canCreateComponent && (instructor || (!caps.isAssignedFaculty && hasPermission('assessment:create'))) && (
                <Button
                  size="sm"
                  onClick={() => {
                    setInternal(Boolean(instructor));
                    setCompName('');
                    setCompMaxMarks('20');
                    setCompWeightage('20');
                    setCompModal({ open: true, editingId: null });
                  }}
                  className="bg-[#174650] hover:bg-[#103841] text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Component
                </Button>
              )}
            </section>
          ) : activeOffering ? (
            <section aria-label="Selected course" className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-md border border-border bg-canvas-surface p-4 sm:p-5">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="navy">{activeOffering.course.department.code}</Badge>
                  <span className="text-xs font-semibold tabular-nums text-[#0F294A] dark:text-[#38BDF8]">
                    {activeOffering.course.code}
                  </span>
                  <span className="text-xs text-text-muted">
                    Sec {activeOffering.section} · {activeOffering.semester.name} ({activeOffering.semester.academicYear.label})
                  </span>
                </div>
                <h2 className="font-sans text-base font-semibold text-text-primary truncate">
                  {activeOffering.course.title}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {offerings.length > 1 && (
                  <SelectInput
                    aria-label="Switch course offering"
                    value={activeOfferingId}
                    onChange={(e) =>
                      confirmDiscardIfDirty(() => {
                        setSelectedOfferingId(e.target.value);
                        setSelectedComponentId('');
                      })
                    }
                    className="w-full sm:w-64"
                  >
                    {offerings.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.course.code} — {o.course.title} (Sec {o.section})
                      </option>
                    ))}
                  </SelectInput>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    confirmDiscardIfDirty(() => {
                      setSelectedOfferingId('');
                      setSelectedComponentId('');
                    })
                  }
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Change Course
                </Button>
                {caps?.canCreateComponent && (instructor || (!caps.isAssignedFaculty && hasPermission('assessment:create'))) && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setInternal(Boolean(instructor));
                      setCompName('');
                      setCompMaxMarks('20');
                      setCompWeightage('20');
                      setCompModal({ open: true, editingId: null });
                    }}
                    className="bg-[#174650] hover:bg-[#103841] text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Component
                  </Button>
                )}
              </div>
            </section>
          ) : null}

          {contextsQuery.isLoading || (Boolean(activeOfferingId) && courseMarksQuery.isLoading) ? (
            <Card>
              <TableSkeleton rows={5} cols={5} />
            </Card>
          ) : contextsQuery.isError || (Boolean(activeOfferingId) && courseMarksQuery.isError) ? (
            <Card className="flex items-center justify-between gap-3 p-5">
              <p className="text-sm text-[#BE123C]">
                Unable to load course assessments. Please retry.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  contextsQuery.refetch();
                  if (activeOfferingId) courseMarksQuery.refetch();
                }}
              >
                Retry
              </Button>
            </Card>
          ) : !activeOffering ? (
            <div className="space-y-4">
              <Card>
                <CardContent className="p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-sans text-base font-semibold text-text-primary">
                        {deptFilter
                          ? `${availableDepts.find((d) => d.id === deptFilter)?.code ?? ''} — ${
                              availableDepts.find((d) => d.id === deptFilter)?.name ?? 'Department Courses'
                            }`
                          : 'Select a Department or Course Offering'}
                      </h2>
                      <p className="mt-1 text-xs text-text-secondary">
                        {deptFilter
                          ? 'Choose a course offering below to inspect components, approve final marks, or publish results.'
                          : 'Choose a department below or search directly for any course code or title to view its marks register.'}
                      </p>
                    </div>
                    {deptFilter && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setDeptFilter('');
                          setCourseSearch('');
                        }}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        All Departments
                      </Button>
                    )}
                  </div>

                  {(allOfferings.length > 0 || availableSemesters.length > 0) && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="relative flex-1 max-w-md">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                        <Input
                          aria-label="Search course offerings or departments"
                          placeholder="Search by course code, title, or department (e.g., CS301, CSE)..."
                          value={courseSearch}
                          onChange={(e) => setCourseSearch(e.target.value)}
                          className="pl-9"
                        />
                      </div>
                      {availableSemesters.length > 0 && (
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-medium text-text-secondary">Semester</span>
                          <SelectInput
                            aria-label="Filter assessment courses by semester"
                            value={semFilter}
                            onChange={(e) => {
                              setSemFilter(e.target.value);
                              setSelectedOfferingId('');
                              setSelectedComponentId('');
                            }}
                            className="w-48"
                          >
                            <option value="">All Semesters</option>
                            {availableSemesters.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.yearLabel})
                              </option>
                            ))}
                          </SelectInput>
                        </div>
                      )}
                    </div>
                  )}

                  {!offeringsInSemester.length ? (
                    <div className="rounded-md border border-dashed border-border p-8 text-center space-y-2">
                      <div className="text-sm font-medium text-text-primary">
                        No course offerings in this semester
                      </div>
                      <p className="text-xs text-text-muted">
                        Select another semester from the filter bar above.
                      </p>
                    </div>
                  ) : !deptFilter && !courseSearch.trim() ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {availableDepts.map((d) => {
                        const count = deptCourseCounts.get(d.id) ?? 0;
                        if (count === 0) return null;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => setDeptFilter(d.id)}
                            className="group flex items-start justify-between gap-3 rounded-lg border border-border bg-canvas p-4 text-left transition-colors hover:border-[#ac915d] hover:bg-canvas-subtle"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2">
                                <Badge variant="navy">{d.code}</Badge>
                                <span className="text-xs text-text-muted tabular-nums">
                                  {count} {count === 1 ? 'course' : 'courses'}
                                </span>
                              </div>
                              <div className="text-sm font-semibold text-text-primary line-clamp-1">
                                {d.name}
                              </div>
                            </div>
                            <Building2 className="h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary" />
                          </button>
                        );
                      })}
                    </div>
                  ) : visiblePickerOfferings.length === 0 ? (
                    <div className="rounded-md border border-dashed border-border p-8 text-center space-y-2">
                      <div className="text-sm font-medium text-text-primary">
                        No matching course offerings found
                      </div>
                      <p className="text-xs text-text-muted">
                        Try another search term or reset your department filter.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {visiblePickerOfferings.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => {
                            setSelectedOfferingId(o.id);
                            setSelectedComponentId('');
                          }}
                          className="group flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas p-4 text-left transition-colors hover:border-[#ac915d] hover:bg-canvas-subtle"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="default">{o.course.department.code}</Badge>
                              <span className="text-xs font-semibold tabular-nums text-[#0F294A] dark:text-[#38BDF8]">
                                {o.course.code}
                              </span>
                              <span className="text-xs text-text-muted">
                                · Sec {o.section} · {o.semester.name}
                              </span>
                            </div>
                            <div className="text-sm font-semibold text-text-primary truncate">
                              {o.course.title}
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            <BookOpen className="h-3.5 w-3.5" />
                            View
                            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : components.length === 0 ? (
            <Card className="p-10 text-center space-y-2">
              <div className="text-sm font-semibold">No assessment components defined yet</div>
              <p className="text-xs text-text-muted">
                Course instructors can define assessment components (e.g., Cycle Test 1, Quiz, End
                Semester) summing up to 100% weightage.
              </p>
            </Card>
          ) : (
            <>
              {/* Component Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border">
                <div className="flex flex-wrap items-center gap-2">
                  {components.map((c) => {
                    const active = c.id === activeComponent?.id;
                    return (
                      <button
                        key={c.id}
                        aria-pressed={active}
                        type="button"
                        onClick={() =>
                          confirmDiscardIfDirty(() => setSelectedComponentId(c.id))
                        }
                        className={cn(
                          'inline-flex items-center gap-2 border-b-2 px-3 py-3 text-xs font-medium transition-colors',
                          active
                            ? 'border-[#ac915d] text-text-primary'
                            : 'border-transparent text-text-secondary hover:bg-canvas-subtle'
                        )}
                      >
                        <span>{c.name}</span>
                        {c.isLocked && <Lock className="h-3 w-3 text-amber-400" />}
                      </button>
                    );
                  })}
                </div>
                <span className="tabular-nums text-xs text-text-muted">
                  {totalWeightage}% of course weight allocated
                </span>
              </div>

              {/* Visual Assessment Pipeline Stepper + Contextual Actions */}
              {activeComponent && (
                <Card>
                  <CardContent className="space-y-5 p-4 sm:p-6">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="font-sans text-base font-semibold leading-snug text-text-primary">
                            {activeComponent.name}
                          </h2>
                          {isInternal ? (
                            <Badge variant={componentStage === 'PUBLISHED' ? 'success' : 'default'}>
                              {componentStage === 'PUBLISHED' ? 'Published' : 'Internal assessment'}
                            </Badge>
                          ) : activeComponent.isLocked ? (
                            <Badge variant="danger">
                              <Lock className="h-3 w-3" />
                              Locked
                            </Badge>
                          ) : (
                            <Badge variant="warning">Open for Entry</Badge>
                          )}
                        </div>
                        <p className="mt-1.5 text-sm text-text-secondary">
                          Max Marks: {activeComponent.maxMarks} · Weightage:{' '}
                          {activeComponent.weightage}%
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!activeComponent.isLocked && (isInternal ? instructor : caps?.canEditComponent) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setInternal(isInternal);
                              setCompName(activeComponent.name);
                              setCompMaxMarks(String(activeComponent.maxMarks));
                              setCompWeightage(String(activeComponent.weightage));
                              setCompModal({ open: true, editingId: activeComponent.id });
                            }}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit Component
                          </Button>
                        )}

                        {!isInternal && !activeComponent.isLocked && caps?.canLockComponent && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setConfirmPipeline({
                                type: 'lock',
                                componentId: activeComponent.id,
                                componentName: activeComponent.name,
                              })
                            }
                          >
                            <Lock className="h-3.5 w-3.5" />
                            Lock Component
                          </Button>
                        )}

                        {!isInternal && caps?.canApproveMarks && hasApprovableMarks && (
                          <Button
                            size="sm"
                            onClick={() =>
                              setConfirmPipeline({
                                type: 'approve',
                                componentId: activeComponent.id,
                                componentName: activeComponent.name,
                              })
                            }
                            className="bg-emerald-700 hover:bg-emerald-800 text-white"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve &amp; Finalize
                          </Button>
                        )}

                        {(isInternal ? instructor && savedCount > 0 : caps?.canPublishMarks && hasPublishableMarks) && (
                          <Button
                            disabled={dirtyMarks || saveMarksMutation.isPending || courseMarksQuery.isFetching}
                            size="sm"
                            onClick={() =>
                              setConfirmPipeline({
                                type: 'publish',
                                componentId: activeComponent.id,
                                componentName: activeComponent.name,
                              })
                            }
                            className="bg-[#174650] hover:bg-[#103841] text-white"
                          >
                            <Globe className="h-3.5 w-3.5" />
                            Publish Marks
                          </Button>
                        )}
                      </div>
                    </div>

                    {isInternal ? (
                      <p className="text-sm text-text-secondary">
                        {componentStage === 'PUBLISHED'
                          ? 'Students can view their marks. Changes require a correction request.'
                          : instructor
                          ? savedCount
                            ? 'Publish saved marks directly to students. Publication locks this assessment.'
                            : 'Save draft marks to enable direct publication to students.'
                          : 'The assigned instructor publishes these marks directly to students.'}
                      </p>
                    ) : <ol aria-label="Mark publication progress"  className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {['Draft', 'Locked', 'Approved', 'Published'].map((stage, index, stages) => {
                        const current = stage.toUpperCase() === componentStage;
                        const reached = index <= stages.findIndex(label => label.toUpperCase() === componentStage);
                        return <li key={stage} aria-current={current ? 'step' : undefined}
                          className={cn('border-t-2 pt-2 text-xs', reached ? 'border-[#ac915d] text-text-primary' : 'border-border text-text-muted', current && 'font-semibold')}>
                          {stage}{current && <span className="sr-only"> (current)</span>}
                        </li>;
                      })}
                    </ol>}

                    {!isInternal && activeComponent.isLocked ? (
                      <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          This component is locked. Raw marks can no longer be edited directly;
                          post-publication changes require a formal correction request.
                        </span>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              )}

              {/* Keyboard-Friendly Marks Entry Grid */}
              {activeComponent && courseMarksQuery.data && (
                <Card>
                  <CardContent className="p-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-4 sm:px-6">
                      <h2 className="font-sans text-base font-semibold text-text-primary">Marks register</h2>
                      <span className="text-xs text-text-secondary">{courseMarksQuery.data.students.length} {courseMarksQuery.data.students.length === 1 ? 'student' : 'students'}</span>
                    </div>
                    {!activeComponent.isLocked && canEnter && (
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
                          <span className="text-[11px] text-text-muted">
                            CSV format: <code className="font-mono">rollNumber,marks</code> or{' '}
                            <code className="font-mono">rollNumber,ABSENT</code>.
                          </span>
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-canvas-subtle focus-within:ring-2">
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            <span>Import Marks CSV</span>
                            <input
                              type="file"
                              accept=".csv,.txt"
                              className="sr-only"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file || !courseMarksQuery.data) return;
                                const text = await file.text();
                                const rollMap = new Map(
                                  courseMarksQuery.data.students.map((s) => [
                                    s.rollNumber.toUpperCase(),
                                    s.studentId,
                                  ])
                                );
                                const imported = new Set<string>();
                                let matched = 0;
                                const next = { ...draftMarks };
                                for (const rawLine of text.split(/\r?\n/)) {
                                  const line = rawLine.trim();
                                  if (!line) continue;
                                  const parts = line.split(/[,\t;]/).map((p) => p.trim());
                                  if (parts[0].toLowerCase() === 'rollnumber') continue;
                                  if (parts.length !== 2) {
                                    toast('Each CSV row needs a roll number and mark.', { variant: 'error' });
                                    return;
                                  }
                                  const studentId = rollMap.get(parts[0].toUpperCase());
                                  if (!studentId || imported.has(studentId)) {
                                    toast('Unknown or repeated roll number: ' + parts[0], { variant: 'error' });
                                    return;
                                  }
                                  imported.add(studentId);
                                  const val = parts[1].toUpperCase();
                                  if (val === 'AB' || val === 'ABSENT') {
                                    next[studentId] = { marks: '', isAbsent: true };
                                  } else {
                                    if (!/^\d+(?:\.\d{1,2})?$/.test(val) || Number(val) > activeComponent.maxMarks) {
                                      toast('Invalid mark for ' + parts[0], { variant: 'error' });
                                      return;
                                    }
                                    next[studentId] = { marks: parts[1], isAbsent: false };
                                  }
                                  matched += 1;
                                }
                                if (matched > 0) {
                                  setDraftMarks(next);
                                  setDirtyMarks(true);
                                  toast(`Imported ${matched} mark row(s)`, {
                                    description: 'Check the entries, then select Save Draft Marks.',
                                    variant: 'success',
                                  });
                                } else {
                                  toast('No matching roll numbers found in CSV', {
                                    variant: 'error',
                                  });
                                }
                              }}
                            />
                          </label>
                        </div>
                    )}
                    {dirtyMarks && (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-amber-50/70 dark:bg-amber-950/20 px-5 py-2.5">
                        <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
                          You have unsaved draft mark changes.
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            disabled={invalidStudents.size > 0 || saveMarksMutation.isPending}
                            onClick={() => saveMarksMutation.mutate()}
                            className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
                          >
                            <Save className="h-3.5 w-3.5" />
                            {saveMarksMutation.isPending ? 'Saving...' : 'Save Draft Marks'}
                          </Button>
                        </div>
                      </div>
                    )}

                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-[740px] text-left border-collapse">
                        <thead>
                          <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                            <th className="px-4 py-3 w-36">Roll Number</th>
                            <th className="px-4 py-3">Student Name</th>
                            <th className="px-4 py-3 w-36 text-right">
                              Marks (/ {activeComponent.maxMarks})
                            </th>
                            <th className="px-4 py-3 w-24 text-center">Absent</th>
                            <th className="px-4 py-3 w-24 text-right">%</th>
                            <th className="px-4 py-3 w-28">Status</th>
                            <th className="px-4 py-3 w-32 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border text-[13px]">
                          {courseMarksQuery.data.students.map((st, idx) => {
                            const existing = st.marksByComponent[activeComponent.id];
                            const cell = draftMarks[st.studentId] ?? {
                              marks: '',
                              isAbsent: false,
                            };
                            const isInvalid = invalidStudents.has(st.studentId);
                            const canEditRow =
                              !activeComponent.isLocked &&
                              Boolean(canEnter) &&
                              (!existing || existing.status === 'DRAFT');

                            const numericVal =
                              !cell.isAbsent && cell.marks.trim() !== ''
                                ? Number(cell.marks)
                                : null;
                            const pct =
                              numericVal !== null &&
                              !Number.isNaN(numericVal) &&
                              activeComponent.maxMarks > 0
                                ? ((numericVal / activeComponent.maxMarks) * 100).toFixed(1)
                                : '—';

                            return (
                              <tr key={st.studentId} className="h-12 hover:bg-canvas-subtle/50">
                                <td className="px-4 tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                                  {st.rollNumber}
                                </td>
                                <td className="px-4 font-medium text-text-primary">
                                  {st.fullName}
                                </td>
                                <td className="px-4 text-right">
                                  {canEditRow ? (
                                    <input
                                      ref={(el) => {
                                        inputRefs.current[idx] = el;
                                      }}
                                      aria-label={`Marks for ${st.fullName} (${st.rollNumber})`}
                                      type="number"
                                      step="0.5"
                                      min="0"
                                      max={activeComponent.maxMarks}
                                      disabled={cell.isAbsent}
                                      value={cell.isAbsent ? '' : cell.marks}
                                      placeholder={cell.isAbsent ? 'AB' : '0'}
                                      onChange={(e) => {
                                        setDraftMarks((prev) => ({
                                          ...prev,
                                          [st.studentId]: {
                                            ...cell,
                                            marks: e.target.value,
                                          },
                                        }));
                                        setDirtyMarks(true);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          inputRefs.current[idx + 1]?.focus();
                                        }
                                      }}
                                      className={cn(
                                        'h-8 w-24 rounded-md border px-2.5 text-right tabular-nums text-xs focus:outline-none focus:ring-2',
                                        isInvalid
                                          ? 'border-rose-500 bg-rose-50 text-rose-800 focus:ring-rose-300'
                                          : 'border-border bg-canvas-surface text-text-primary focus:ring-[#0F294A]/30',
                                        cell.isAbsent && 'opacity-50'
                                      )}
                                    />
                                  ) : (
                                    <span className="tabular-nums text-xs font-semibold tabular-nums">
                                      {existing?.isAbsent
                                        ? 'AB'
                                        : existing?.marksObtained ?? '—'}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 text-center">
                                  {canEditRow ? (
                                    <input
                                      type="checkbox"
                                      aria-label={`Absent: ${st.fullName} (${st.rollNumber})`}
                                      checked={cell.isAbsent}
                                      onChange={(e) => {
                                        setDraftMarks((prev) => ({
                                          ...prev,
                                          [st.studentId]: {
                                            marks: e.target.checked ? '' : cell.marks,
                                            isAbsent: e.target.checked,
                                          },
                                        }));
                                        setDirtyMarks(true);
                                      }}
                                      className="h-4 w-4 rounded border-slate-300 text-[#0B1F3A]"
                                    />
                                  ) : (
                                    <span className="text-xs text-text-muted">
                                      {existing?.isAbsent ? 'Yes' : 'No'}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 text-right tabular-nums text-xs tabular-nums text-text-secondary">
                                  {pct === '—' ? '—' : `${pct}%`}
                                </td>
                                <td className="px-4">
                                  {existing ? (
                                    <Badge variant={MARK_STATUS_BADGE[existing.status]}>
                                      {formatMarkStatus(existing.status)}
                                    </Badge>
                                  ) : (
                                    <span className="text-xs text-text-muted">Not entered</span>
                                  )}
                                </td>
                                <td className="px-4 text-right">
                                  {existing?.status === 'PUBLISHED' && caps?.isAssignedFaculty && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setCorrRequestedMarks(
                                          existing.marksObtained !== null
                                            ? String(existing.marksObtained)
                                            : ''
                                        );
                                        setCorrReason('');
                                        setCorrModal({
                                          studentMarkId: existing.id,
                                          label: `${st.rollNumber} · ${activeComponent.name}`,
                                          currentMarks: existing.marksObtained,
                                          maxMarks: activeComponent.maxMarks,
                                        });
                                      }}
                                    >
                                      Correct
                                    </Button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: CORRECTION REQUESTS */}
      {tab === 'corrections' && (
        <Card>
          <CardHeader>
            <CardTitle>Mark Correction Requests</CardTitle>
            <CardDescription>
              Post-publication correction requests reviewed by Head of Department and decided by
              Dean (Academics).
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {correctionsQuery.isLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : correctionsQuery.isError ? (
              <div className="flex items-center justify-between gap-3 p-6">
                <p className="text-sm text-[#BE123C]">
                  Unable to load correction requests. Please retry.
                </p>
                <Button variant="outline" size="sm" onClick={() => correctionsQuery.refetch()}>
                  Retry
                </Button>
              </div>
            ) : !correctionsQuery.data?.length ? (
              <div className="p-10 text-center text-sm text-text-muted">
                No mark correction requests found.
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-[760px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Course / Component</th>
                      <th className="px-4 py-3">Marks Change</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Submitted</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-[13px]">
                    {correctionsQuery.data.map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => {
                          setSelectedCorrection(c);
                          setHodNote('');
                          setDeanDecision('APPROVE');
                          setDeanNote('');
                        }}
                        className="h-12 cursor-pointer hover:bg-canvas-subtle/60 transition-colors"
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-text-primary">
                            {c.studentMark.student.user.fullName}
                          </div>
                          <div className="tabular-nums text-[11px] text-text-muted">
                            {c.studentMark.student.rollNumber}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {c.studentMark.component.courseOffering.course.code}
                          </div>
                          <div className="text-xs text-text-secondary">
                            {c.studentMark.component.name}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2 py-0.5 tabular-nums text-xs font-semibold tabular-nums">
                            {c.previousMarks ?? 'AB'}
                            <ArrowRight className="h-3 w-3 text-text-muted" />
                            <span className="text-[#0F294A] dark:text-[#38BDF8]">
                              {c.requestedMarks}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge variant={CORRECTION_BADGE[c.status]}>
                            {formatCorrectionStatus(c.status)}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 tabular-nums text-xs text-text-muted whitespace-nowrap">
                          {formatTimestamp(c.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 4 (DEAN): INSTITUTE POLICIES */}
      {tab === 'policies' && isDean && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={() => {
                setPolicyName('');
                setPolicyPass('35');
                setPolicyModalOpen(true);
              }}
              className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
            >
              <Plus className="h-3.5 w-3.5" />
              New Assessment Policy
            </Button>
          </div>
          {configsQuery.isLoading ? (
            <TableSkeleton rows={3} cols={3} />
          ) : configsQuery.isError ? (
            <Card className="flex items-center justify-between gap-3 p-5">
              <p className="text-sm text-[#BE123C]">
                Unable to load assessment policies. Please retry.
              </p>
              <Button variant="outline" size="sm" onClick={() => configsQuery.refetch()}>
                Retry
              </Button>
            </Card>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {(configsQuery.data ?? []).map((cfg) => (
                <Card key={cfg.id} className="rounded-md">
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="navy">{cfg.programme.code}</Badge>
                      <span className="tabular-nums text-xs text-text-muted">
                        {cfg.semester.name}
                      </span>
                    </div>
                    <CardTitle className="mt-2">{cfg.name}</CardTitle>
                    <CardDescription>
                      Pass Threshold: {cfg.rulesJson.passThreshold}% · Weightage Cap:{' '}
                      {cfg.rulesJson.maxWeightageSum}%
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    {cfg.rulesJson.lockPolicy && (
                      <p className="text-text-secondary">{cfg.rulesJson.lockPolicy}</p>
                    )}
                    {cfg.rulesJson.components && cfg.rulesJson.components.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {cfg.rulesJson.components.map((c) => (
                          <span
                            key={c.name}
                            className="rounded border border-border bg-canvas px-2 py-0.5 tabular-nums text-[11px]"
                          >
                            {c.name}: {c.weightage}%
                          </span>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT COMPONENT MODAL */}
      <Dialog
        open={compModal.open}
        onOpenChange={(o) => !o && setCompModal({ open: false, editingId: null })}
      >
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>
              {compModal.editingId ? 'Edit Assessment Component' : 'Add Assessment Component'}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveComponentMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1">
              {!compModal.editingId && (
                <label className="grid gap-1.5 pb-3 text-xs font-semibold">
                  Assessment type
                  <SelectInput value={internal ? 'internal' : 'exam'} onChange={e => setInternal(e.target.value === 'internal')}>
                    <option disabled={!instructor} value="internal">Internal assessment</option>
                    <option value="exam">End-semester examination</option>
                  </SelectInput>
                </label>
              )}
              <label className="text-xs font-semibold" htmlFor="component-name">Component name</label>
              <Input
                required
                id="component-name"
                value={compName}
                onChange={(e) => setCompName(e.target.value)}
                placeholder={internal ? 'e.g., Cycle Test 1' : 'e.g., End-semester examination'}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold" htmlFor="component-max">Maximum Marks</label>
                <Input id="component-max"
                  type="number"
                  step="0.5"
                  min="1"
                  required
                  value={compMaxMarks}
                  onChange={(e) => setCompMaxMarks(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold" htmlFor="component-weight">Weightage (%)</label>
                <Input id="component-weight"
                  type="number"
                  step="0.5"
                  min="1"
                  max="100"
                  required
                  value={compWeightage}
                  onChange={(e) => setCompWeightage(e.target.value)}
                  className="font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCompModal({ open: false, editingId: null })}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saveComponentMutation.isPending}
                className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
              >
                {compModal.editingId ? 'Save Changes' : 'Create Component'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* REQUEST CORRECTION MODAL */}
      <Dialog open={Boolean(corrModal)} onOpenChange={(o) => !o && setCorrModal(null)}>
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>Request Mark Correction</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createCorrectionMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-lg border border-border bg-canvas p-3 text-xs space-y-1">
              <div className="font-semibold">{corrModal?.label}</div>
              <div className="tabular-nums text-text-muted">
                Current Published Marks: {corrModal?.currentMarks ?? 'AB'} /{' '}
                {corrModal?.maxMarks}
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Requested Marks</label>
              <Input
                type="number"
                step="0.5"
                min="0"
                max={corrModal?.maxMarks}
                required
                value={corrRequestedMarks}
                onChange={(e) => setCorrRequestedMarks(e.target.value)}
                className="font-mono"
              />
              {corrModal &&
                corrModal.currentMarks !== null &&
                corrRequestedMarks.trim() !== '' &&
                Number(corrRequestedMarks) === corrModal.currentMarks && (
                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    Requested marks match the current published score. Enter a different value.
                  </p>
                )}
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Reason</label>
              <textarea
                rows={3}
                required
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                placeholder="Explain the totalling or evaluation discrepancy..."
                className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCorrModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  createCorrectionMutation.isPending ||
                  (corrModal !== null &&
                    corrModal.currentMarks !== null &&
                    corrRequestedMarks.trim() !== '' &&
                    Number(corrRequestedMarks) === corrModal.currentMarks)
                }
                className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
              >
                Submit Request
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* CORRECTION REVIEW SLIDE-OVER DRAWER */}
      {selectedCorrection && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Mark Correction Review"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setSelectedCorrection(null)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white dark:bg-canvas-surface shadow-2xl border-l border-slate-200 dark:border-border">
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <Badge variant={CORRECTION_BADGE[selectedCorrection.status]}>
                  {formatCorrectionStatus(selectedCorrection.status)}
                </Badge>
                <h2 className="mt-1.5 text-base font-semibold text-text-primary">
                  Mark Correction Review
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close correction review drawer"
                onClick={() => setSelectedCorrection(null)}
                className="rounded-lg p-1.5 text-text-muted hover:bg-canvas-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {/* Status Stepper */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: 'Requested', done: true },
                  {
                    label: 'HoD Reviewed',
                    done: ['HOD_REVIEWED', 'APPROVED', 'REJECTED'].includes(
                      selectedCorrection.status
                    ),
                  },
                  {
                    label:
                      selectedCorrection.status === 'REJECTED' ? 'Rejected' : 'Approved',
                    done: ['APPROVED', 'REJECTED'].includes(selectedCorrection.status),
                  },
                ].map((s, idx) => (
                  <div
                    key={s.label}
                    className={cn(
                      'rounded-lg border px-2.5 py-2 text-center font-medium',
                      s.done
                        ? 'border-[#0B1F3A]/30 bg-[#0B1F3A]/5 text-[#0B1F3A] dark:border-[#38BDF8]/40 dark:bg-[#38BDF8]/10 dark:text-[#38BDF8]'
                        : 'border-border bg-canvas text-text-muted'
                    )}
                  >
                    {idx + 1}. {s.label}
                  </div>
                ))}
              </div>

              <div className="rounded-md border border-border bg-canvas p-4 space-y-2">
                <div className="flex justify-between">
                  <span className="text-text-muted">Student</span>
                  <span className="font-semibold">
                    {selectedCorrection.studentMark.student.user.fullName} (
                    {selectedCorrection.studentMark.student.rollNumber})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Course / Component</span>
                  <span className="font-mono">
                    {selectedCorrection.studentMark.component.courseOffering.course.code} ·{' '}
                    {selectedCorrection.studentMark.component.name}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Requested Delta</span>
                  <span className="tabular-nums font-semibold">
                    {selectedCorrection.previousMarks ?? 'AB'} →{' '}
                    {selectedCorrection.requestedMarks} /{' '}
                    {selectedCorrection.studentMark.component.maxMarks}
                  </span>
                </div>
                <div className="pt-2 border-t border-border">
                  <div className="text-text-muted mb-1">Reason</div>
                  <p className="text-text-primary leading-relaxed">
                    {selectedCorrection.reason}
                  </p>
                </div>
              </div>

              {selectedCorrection.hodReviewNote && (
                <div className="rounded-md border border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200 p-3.5 space-y-1 text-blue-950">
                  <div className="font-semibold">
                    HoD Review ({selectedCorrection.hodReviewedBy?.fullName})
                  </div>
                  <p>{selectedCorrection.hodReviewNote}</p>
                </div>
              )}

              {selectedCorrection.deanDecisionNote && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-1 text-emerald-950">
                  <div className="font-semibold">
                    Dean Decision ({selectedCorrection.deanDecidedBy?.fullName})
                  </div>
                  <p>{selectedCorrection.deanDecisionNote}</p>
                </div>
              )}

              {/* HoD Review Form */}
              {isHod && selectedCorrection.status === 'REQUESTED' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    hodReviewMutation.mutate();
                  }}
                  className="rounded-md border border-border bg-canvas p-4 space-y-3"
                >
                  <div className="font-semibold text-text-primary">
                    HoD Departmental Review
                  </div>
                  <textarea
                    rows={3}
                    required
                    value={hodNote}
                    onChange={(e) => setHodNote(e.target.value)}
                    placeholder="Enter departmental verification remarks for the Dean..."
                    className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
                  />
                  <Button
                    type="submit"
                    disabled={hodReviewMutation.isPending}
                    className="w-full bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
                  >
                    Forward to Dean (Academics)
                  </Button>
                </form>
              )}

              {/* Dean Decision Form */}
              {isDean &&
                (selectedCorrection.status === 'REQUESTED' ||
                  selectedCorrection.status === 'HOD_REVIEWED') && (
                  <div className="rounded-md border border-border bg-canvas p-4 space-y-3">
                    <div className="font-semibold text-text-primary">
                      Dean (Academics) Final Decision
                    </div>
                    <textarea
                      rows={3}
                      required
                      value={deanNote}
                      onChange={(e) => setDeanNote(e.target.value)}
                      placeholder="Decision rationale (recorded in institutional activity log)..."
                      className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
                    />
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Button
                        type="button"
                        variant="destructive"
                        disabled={!deanNote.trim() || deanDecideMutation.isPending}
                        onClick={() => {
                          setDeanDecision('REJECT');
                          setConfirmDeanOpen(true);
                        }}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </Button>
                      <Button
                        type="button"
                        disabled={!deanNote.trim() || deanDecideMutation.isPending}
                        onClick={() => {
                          setDeanDecision('APPROVE');
                          setConfirmDeanOpen(true);
                        }}
                        className="bg-emerald-700 hover:bg-emerald-800 text-white"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve &amp; Update Mark
                      </Button>
                    </div>
                  </div>
                )}
            </div>
          </aside>
        </div>
      )}

      {/* CREATE POLICY MODAL (DEAN) */}
      <Dialog open={policyModalOpen} onOpenChange={setPolicyModalOpen}>
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>New Institute Assessment Policy</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createPolicyMutation.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label className="text-xs font-semibold">Policy Name</label>
              <Input
                required
                value={policyName}
                onChange={(e) => setPolicyName(e.target.value)}
                placeholder="e.g., M.Tech. CSE Evaluation Policy"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Semester</label>
                <SelectInput
                  required
                  value={policySemId}
                  onChange={(e) => setPolicySemId(e.target.value)}
                >
                  <option value="">Select semester</option>
                  {(semestersLookup.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Programme</label>
                <SelectInput
                  required
                  value={policyProgId}
                  onChange={(e) => setPolicyProgId(e.target.value)}
                >
                  <option value="">Select programme</option>
                  {(programmesLookup.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code}
                    </option>
                  ))}
                </SelectInput>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Pass Threshold (%)</label>
              <Input
                type="number"
                min="0"
                max="100"
                required
                value={policyPass}
                onChange={(e) => setPolicyPass(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Lock Policy Summary</label>
              <textarea
                rows={2}
                value={policyLock}
                onChange={(e) => setPolicyLock(e.target.value)}
                className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setPolicyModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createPolicyMutation.isPending}>
                Create Policy
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* CONFIRMATION MODALS */}
      {confirmPipeline && (
        <ConfirmModal
          open={true}
          onOpenChange={(o) => !o && setConfirmPipeline(null)}
          title={
            confirmPipeline.type === 'lock'
              ? `Lock ${confirmPipeline.componentName}?`
              : confirmPipeline.type === 'approve'
              ? `Approve & Finalize ${confirmPipeline.componentName}?`
              : `Publish ${confirmPipeline.componentName} Marks?`
          }
          description={
            confirmPipeline.type === 'lock'
              ? 'Locking prevents further edits to this component definition and its raw draft marks.'
              : confirmPipeline.type === 'approve'
              ? 'Approving locks the component and finalizes all draft/locked marks for publication.'
              : isInternal
              ? 'You are publishing results for ' + savedCount + ' of ' + courseMarksQuery.data?.students.length + ' students. This locks the assessment. Check for missing marks or absences before publishing.'
              : 'Publishing makes these marks visible to enrolled students and sends notifications.'
          }
          confirmLabel={
            confirmPipeline.type === 'lock'
              ? 'Lock Component'
              : confirmPipeline.type === 'approve'
              ? 'Approve Marks'
              : 'Publish Marks'
          }
          isLoading={pipelineMutation.isPending}
          onConfirm={() => pipelineMutation.mutate()}
        />
      )}

      {confirmDeanOpen && selectedCorrection && (
        <ConfirmModal
          open={true}
          onOpenChange={setConfirmDeanOpen}
          title={
            deanDecision === 'APPROVE'
              ? 'Approve Mark Correction?'
              : 'Reject Mark Correction?'
          }
          description={
            deanDecision === 'APPROVE'
              ? `Approving will atomically update ${selectedCorrection.studentMark.student.rollNumber}'s mark from ${selectedCorrection.previousMarks ?? 'AB'} to ${selectedCorrection.requestedMarks} and notify the student, faculty, and HoD.`
              : 'Rejecting closes this correction request and notifies the requester.'
          }
          confirmLabel={deanDecision === 'APPROVE' ? 'Approve & Update' : 'Confirm Reject'}
          isLoading={deanDecideMutation.isPending}
          onConfirm={() => deanDecideMutation.mutate()}
        />
      )}
    </div>
  );
}
