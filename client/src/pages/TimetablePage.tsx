import { DayChanges } from './DayChanges';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Globe,
  MapPin,
  MessageSquarePlus,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { PaginationBar, TableSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest, downloadAuthorizedFile } from '@/lib/api';
import {
  cn,
  formatChangeRequestStatus,
  formatConflictType,
  formatDayName,
  formatTimestamp,
  formatTimetableStatus,
} from '@/lib/utils';
import {
  ChangeRequestStatus,
  ConflictType,
  PublishedTimetableResponse,
  TimetableChangeRequest,
  TimetableConflict,
  CourseOffering,
  TimetableDraftDetail,
  TimetableDraftSummary,
  TimetableEntry,
  TimetableMetaResponse,
  TimetableStatus,
} from '@/types/lms';

type PageTab = 'published' | 'day-changes' | 'drafts' | 'requests';

const STATUS_BADGE: Record<TimetableStatus, 'default' | 'warning' | 'info' | 'success' | 'danger'> = {
  DRAFT: 'default',
  SUBMITTED: 'warning',
  DEAN_APPROVED: 'info',
  DEAN_REJECTED: 'danger',
  HOD_APPROVED: 'info',
  HOD_REJECTED: 'danger',
  PUBLISHED: 'success',
  WITHDRAWN: 'danger',
};

const REQUEST_STATUS_BADGE: Record<
  ChangeRequestStatus,
  'warning' | 'info' | 'success' | 'danger'
> = {
  PENDING: 'warning',
  UNDER_REVIEW: 'info',
  APPROVED: 'success',
  REJECTED: 'danger',
};

export function TimetablePage() {
  const { user, activeAssignment, assignments, hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const activeRole = activeAssignment?.roleCode;
  const isDean = activeRole ? activeRole === 'DEAN_ACADEMICS' : assignments.some((a) => a.roleCode === 'DEAN_ACADEMICS');
  const isHod = activeRole ? activeRole === 'HOD' : assignments.some((a) => a.roleCode === 'HOD');
  const isAdmin = activeRole ? activeRole === 'ADMIN' : assignments.some((a) => a.roleCode === 'ADMIN');
  const canSeeDrafts=isHod||isAdmin;
  const canSeeDayChanges = activeAssignment?.scopeType !== 'PHD_COMMITTEE' && activeAssignment?.scopeType !== 'PROJECT_PANEL';
  const canSubmitChange=!isHod&&!isAdmin&&!isDean&&activeRole!=='STUDENT'&&hasPermission('timetable:request_change');
  const canRequestChange=isHod||canSubmitChange;

  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const requestedDate = searchParams.get('date');
  const [tab, setTab] = useState<PageTab>(() => {
    if ((requestedTab === 'day-changes' || requestedDate) && canSeeDayChanges) return 'day-changes';
    if (requestedTab === 'drafts' && canSeeDrafts) return 'drafts';
    if (requestedTab === 'requests' && canRequestChange) return 'requests';
    return 'published';
  });

  useEffect(() => {
    if ((requestedTab === 'day-changes' || requestedDate) && canSeeDayChanges) setTab('day-changes');
    else if (requestedTab === 'drafts' && canSeeDrafts) setTab('drafts');
    else if (requestedTab === 'requests' && canRequestChange) setTab('requests');
    else if (requestedTab === 'published') setTab('published');
  }, [requestedTab, requestedDate, canSeeDayChanges, canSeeDrafts, canRequestChange]);

  useEffect(() => {
    if (tab === 'day-changes' && !canSeeDayChanges) setTab('published');
    if (tab === 'drafts' && !canSeeDrafts) setTab('published');
    if (tab === 'requests' && !canRequestChange) setTab('published');
  }, [tab, canSeeDayChanges, canSeeDrafts, canRequestChange]);
  const [selectedSemesterId, setFilterSemesterId] = useState<string | null>(null);
  const [filterDeptId, setFilterDeptId] = useState('');
  const [deptSearch, setDeptSearch] = useState('');
  const [showAllSchedules, setShowAllSchedules] = useState(false);
  const [showSaturday, setShowSaturday] = useState(false);

  useEffect(() => {
    setFilterDeptId('');
    setDeptSearch('');
    setShowAllSchedules(false);
    setSelectedDraftId(null);
  }, [activeAssignment?.id]);

  // Drafts list & active draft editor
  const [draftsPage, setDraftsPage] = useState(1);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [conflictDrawerOpen, setConflictDrawerOpen] = useState(false);

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  useEffect(() => {
    if (!conflictDrawerOpen || entryModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConflictDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [conflictDrawerOpen, entryModalOpen]);

  // Create draft modal
  const [createDraftOpen, setCreateDraftOpen] = useState(false);
  const [programmeId, setProgrammeId] = useState('');
  const [cohortKey, setCohortKey] = useState('');
  const [newDraftTitle, setNewDraftTitle] = useState('');
  const [newDraftSemId, setNewDraftSemId] = useState('');
  const [newDraftDeptId, setNewDraftDeptId] = useState('');

  // Manage Rooms modal
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState('');
  const [roomBuilding, setRoomBuilding] = useState('');
  const [roomCapacity, setRoomCapacity] = useState('60');

  // Add / Edit entry modal
  const [editingEntry, setEditingEntry] = useState<TimetableEntry | null>(null);
  const [entOfferingId, setEntOfferingId] = useState('');
  const [entFacultyId, setEntFacultyId] = useState('');
  const [entRoomId, setEntRoomId] = useState('');
  const [entDay, setEntDay] = useState(1);
  const [entSlotKey, setEntSlotKey] = useState('08:30-09:20');
  const [entStartTime, setEntStartTime] = useState('08:30');
  const [entEndTime, setEntEndTime] = useState('09:20');
  const [entSlotLabel, setEntSlotLabel] = useState('Slot A');

  // Workflow confirmation modal
  const [workflowModal, setWorkflowModal] = useState<{
    type:'publish'|'withdraw';
    draftId: string;
    title: string;
  } | null>(null);
  const [workflowNote, setWorkflowNote] = useState('');

  // Change request modals
  const [changeReqOpen, setChangeReqOpen] = useState(false);
  const [reqDraftId, setReqDraftId] = useState('');
  const [reqReason, setReqReason] = useState('');
  const [reqDetails, setReqDetails] = useState('');
  const [requestsPage, setRequestsPage] = useState(1);
  const [reviewReqModal, setReviewReqModal] = useState<TimetableChangeRequest | null>(null);
  const [reviewReqStatus, setReviewReqStatus] = useState<ChangeRequestStatus>('APPROVED');
  const [reviewReqNote, setReviewReqNote] = useState('');

  const metaQuery = useQuery({
    queryKey: ['timetable-meta', activeAssignment?.id],
    queryFn: async () => (await apiRequest<TimetableMetaResponse>('/timetables/meta')).data,
  });

  const filterSemesterId = selectedSemesterId ?? metaQuery.data?.semesters.find(s => s.isActive)?.id ?? '';

  const publishedQuery = useQuery({
    enabled: !!metaQuery.data,
    queryKey: ['timetable-published', filterSemesterId, filterDeptId],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (filterSemesterId) p.set('semesterId', filterSemesterId);
      if (filterDeptId) p.set('departmentId', filterDeptId);
      const qs = p.toString();
      return (
        await apiRequest<PublishedTimetableResponse>(`/timetables/published${qs ? `?${qs}` : ''}`)
      ).data;
    },
  });

  const draftsQuery = useQuery({
    queryKey: ['timetable-drafts', draftsPage, filterSemesterId, filterDeptId],
    enabled: !!metaQuery.data && canSeeDrafts && tab === 'drafts',
    queryFn: async () => {
      const p = new URLSearchParams({ page: String(draftsPage), limit: '15' });
      if (filterSemesterId) p.set('semesterId', filterSemesterId);
      if (filterDeptId) p.set('departmentId', filterDeptId);
      return apiRequest<TimetableDraftSummary[]>(`/timetables/drafts?${p.toString()}`);
    },
  });

  const draftDetailQuery = useQuery({
    queryKey: ['timetable-draft-detail', selectedDraftId],
    enabled: canSeeDrafts && Boolean(selectedDraftId),
    queryFn: async () =>
      (await apiRequest<TimetableDraftDetail>(`/timetables/drafts/${selectedDraftId}`)).data,
  });

  const changeRequestsQuery = useQuery({
    queryKey: ['timetable-change-requests', activeAssignment?.id, requestsPage, filterSemesterId, filterDeptId],
    enabled: !!metaQuery.data && canRequestChange && tab === 'requests',
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(requestsPage), limit: '20' });
      if (filterSemesterId) params.set('semesterId', filterSemesterId);
      if (filterDeptId) params.set('departmentId', filterDeptId);
      return apiRequest<TimetableChangeRequest[]>(`/timetables/change-requests?${params}`);
    },
  });

  const meta = metaQuery.data;
  const activeSemester = meta?.semesters.find((s) => s.isActive) ?? meta?.semesters[0];

  const invalidateTimetables = () => {
    qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
    qc.invalidateQueries({ queryKey: ['timetable-published'] });
    qc.invalidateQueries({ queryKey: ['timetable-drafts'] });
    qc.invalidateQueries({ queryKey: ['timetable-change-requests'] });
    if (selectedDraftId) {
      qc.invalidateQueries({ queryKey: ['timetable-draft-detail', selectedDraftId] });
    }
  };

  const onError = (err: unknown) => {
    toast('Action failed', {
      description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      variant: 'error',
    });
  };

  const createDraftMutation = useMutation({
    mutationFn: async () =>
      apiRequest<TimetableDraftDetail>('/timetables/drafts', {
        method: 'POST',
        body: JSON.stringify({
          semesterId: newDraftSemId,
          departmentId: newDraftDeptId,
          title: newDraftTitle.trim(),
          ...(cohort && {programmeId,section:cohort.section,batchLabel:cohort.batchLabel ?? undefined}),
        }),
      }),
    onSuccess: (res) => {
      invalidateTimetables();
      setCreateDraftOpen(false);
      setNewDraftTitle('');
      setSelectedDraftId(res.data.id);
      toast('Timetable draft created', { variant: 'success' });
    },
    onError,
  });

  const saveEntryMutation = useMutation({
    mutationFn: async () => {
      if (!selectedDraftId) return;
      const body = JSON.stringify({
        courseOfferingId: entOfferingId,
        facultyId: entFacultyId,
        roomId: entRoomId,
        dayOfWeek: entDay,
        startTime: entStartTime,
        endTime: entEndTime,
        slotLabel: entSlotLabel || null,
      });
      if (editingEntry) {
        return apiRequest(`/timetables/drafts/${selectedDraftId}/entries/${editingEntry.id}`, {
          method: 'PATCH',
          body,
        });
      }
      return apiRequest(`/timetables/drafts/${selectedDraftId}/entries`, {
        method: 'POST',
        body,
      });
    },
    onSuccess: () => {
      invalidateTimetables();
      setEntryModalOpen(false);
      setEditingEntry(null);
      toast(editingEntry ? 'Class slot updated' : 'Class slot added', { variant: 'success' });
    },
    onError,
  });

  const deleteEntryMutation = useMutation({
    mutationFn: async (entryId: string) => {
      if (!selectedDraftId) return;
      return apiRequest(`/timetables/drafts/${selectedDraftId}/entries/${entryId}`, {
        method: 'DELETE',
      });
    },
    onSuccess: () => {
      invalidateTimetables();
      setEntryModalOpen(false);
      setEditingEntry(null);
      toast('Class slot removed', { variant: 'success' });
    },
    onError,
  });

  const workflowActionMutation = useMutation({
    mutationFn: async () => {
      if (!workflowModal) return;
      const { type, draftId } = workflowModal;
      if (type === 'publish') {
        return apiRequest(`/timetables/drafts/${draftId}/publish`, { method: 'POST' });
      }
      return apiRequest(`/timetables/drafts/${draftId}/withdraw`, {
        method: 'POST',
        body: JSON.stringify({ reason: workflowNote.trim() }),
      });
    },
    onSuccess: () => {
      const doneType = workflowModal?.type;
      invalidateTimetables();
      setWorkflowModal(null);
      setWorkflowNote('');
      toast(
        doneType === 'publish'
          ? 'Timetable published & notifications sent'
          : 'Timetable withdrawn',
        { variant: 'success' }
      );
    },
    onError,
  });

  const cloneDraftMutation = useMutation({
    mutationFn: async (draftId: string) =>
      apiRequest<TimetableDraftDetail>(`/timetables/drafts/${draftId}/clone`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      invalidateTimetables();
      setSelectedDraftId(res.data.id);
      toast(`New draft revision created (v${res.data.versionNumber})`, { variant: 'success' });
    },
    onError,
  });

  const createChangeReqMutation = useMutation({
    mutationFn: async () =>
      apiRequest('/timetables/change-requests', {
        method: 'POST',
        body: JSON.stringify({
          draftId: reqDraftId,
          reason: reqReason.trim(),
          proposedDetails: reqDetails.trim() || null,
        }),
      }),
    onSuccess: () => {
      invalidateTimetables();
      setChangeReqOpen(false);
      setReqReason('');
      setReqDetails('');
      toast('Change request submitted', { variant: 'success' });
    },
    onError,
  });

  const reviewChangeReqMutation = useMutation({
    mutationFn: async () => {
      if (!reviewReqModal) return;
      return apiRequest(`/timetables/change-requests/${reviewReqModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: reviewReqStatus,
          reviewNote: reviewReqNote.trim() || undefined,
        }),
      });
    },
    onSuccess: () => {
      invalidateTimetables();
      setReviewReqModal(null);
      setReviewReqNote('');
      toast('Change request updated', { variant: 'success' });
    },
    onError,
  });

  const saveRoomMutation = useMutation({
    mutationFn: async () => {
      const body = JSON.stringify({
        code: roomCode.trim().toUpperCase(),
        building: roomBuilding.trim(),
        capacity: Number(roomCapacity),
      });
      if (editingRoomId) {
        return apiRequest(`/timetables/rooms/${editingRoomId}`, { method: 'PATCH', body });
      }
      return apiRequest('/timetables/rooms', { method: 'POST', body });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['timetable-meta'] });
      setEditingRoomId(null);
      setRoomCode('');
      setRoomBuilding('');
      setRoomCapacity('60');
      toast('Classroom saved', { variant: 'success' });
    },
    onError,
  });

  const handleExport = async (format: 'csv' | 'ics') => {
    try {
      const p = new URLSearchParams({ format });
      if (filterSemesterId) p.set('semesterId', filterSemesterId);
      if (filterDeptId) p.set('departmentId', filterDeptId);
      await downloadAuthorizedFile(
        `/timetables/export?${p.toString()}`,
        `lms-nitt-timetable.${format}`
      );
      toast(`Exported ${format.toUpperCase()} schedule`, { variant: 'success' });
    } catch (err) {
      onError(err);
    }
  };

  const draftDepartments = (meta?.departments ?? []).filter(d =>
    assignments.some(a => a.roleCode === 'HOD' && a.scopeType === 'DEPARTMENT' && a.scopeId === d.id)
  );
  const openCreateDraftModal = () => {
    setProgrammeId('');
    setCohortKey('');
    setNewDraftSemId(filterSemesterId || activeSemester?.id || meta?.semesters[0]?.id || '');
    setNewDraftDeptId(draftDepartments.find(d => d.id === filterDeptId)?.id ?? draftDepartments[0]?.id ?? '');
    setNewDraftTitle('');
    setCreateDraftOpen(true);
  };

  const openAddEntryModal = (
    draft: TimetableDraftDetail,
    preset?: { dayOfWeek: number; startTime: string; endTime: string; slotLabel: string }
  ) => {
    const deptOfferings = (meta?.courseOfferings ?? []).filter(
      (o) => matchesDraft(o,draft)
    );
    const firstOff = deptOfferings[0];
    const defaultFacId =
      firstOff?.facultyAssignments?.[0]?.faculty.id ??
      meta?.faculty.find((f) => f.departmentId === draft.departmentId)?.id ??
      meta?.faculty[0]?.id ??
      '';

    setEditingEntry(null);
    setEntOfferingId(firstOff?.id ?? '');
    setEntFacultyId(defaultFacId);
    setEntRoomId(meta?.rooms[0]?.id ?? '');
    setEntDay(preset?.dayOfWeek ?? 1);
    const sTime = preset?.startTime ?? '08:30';
    const eTime = preset?.endTime ?? '09:20';
    setEntStartTime(sTime);
    setEntEndTime(eTime);
    setEntSlotLabel(preset?.slotLabel ?? 'Slot A');
    setEntSlotKey(`${sTime}-${eTime}`);
    setEntryModalOpen(true);
  };

  const openEditEntryModal = (entry: TimetableEntry) => {
    setEditingEntry(entry);
    setEntOfferingId(entry.courseOfferingId);
    setEntFacultyId(entry.facultyId);
    setEntRoomId(entry.roomId);
    setEntDay(entry.dayOfWeek);
    setEntStartTime(entry.startTime);
    setEntEndTime(entry.endTime);
    setEntSlotLabel(entry.slotLabel ?? '');
    setEntSlotKey(`${entry.startTime}-${entry.endTime}`);
    setEntryModalOpen(true);
  };

  const openRequestChangeModal = () => {
    const firstPubDraft = publishedQuery.data?.drafts[0]?.id ?? '';
    setReqDraftId(firstPubDraft);
    setReqReason('');
    setReqDetails('');
    setChangeReqOpen(true);
  };

  const canCreateDraft=isHod&&draftDepartments.length>0;
  const draftDetail = draftDetailQuery.data;

  const schedules = useMemo(() => {
    const data = publishedQuery.data;
    if (!data) return [];
    // The timetable owner can differ from the department offering a shared course.
    const grouped = new Map<string, TimetableEntry[]>();
    for (const entry of data.entries) {
      const rows = grouped.get(entry.draftId) ?? [];
      rows.push(entry);
      grouped.set(entry.draftId, rows);
    }
    const priority = ['CSE', 'ECE', 'EE'];
    const rank = (code: string) => priority.includes(code) ? priority.indexOf(code) : priority.length;
    return data.drafts.map(draft => ({ ...draft, entries: grouped.get(draft.id) ?? [] }))
      .sort((a,b) => rank(a.department.code) - rank(b.department.code)
        || a.department.code.localeCompare(b.department.code)
        || b.semester.academicYear.label.localeCompare(a.semester.academicYear.label)
        || a.semester.name.localeCompare(b.semester.name));
  }, [publishedQuery.data]);

  const cohorts = new Map((meta?.courseOfferings ?? []).filter(o =>
    o.semester.id === newDraftSemId && o.course.departmentId === newDraftDeptId &&
    (!o.programmeIds || o.programmeIds.includes(programmeId))
  ).map(o => [JSON.stringify([o.batchLabel,o.section]),o]));
  const cohort = cohorts.get(cohortKey);

  const draftOfferings = useMemo(() => {
    if (!draftDetail || !meta) return [];
    return meta.courseOfferings.filter(o => matchesDraft(o, draftDetail));
  }, [draftDetail, meta]);

  return (
    <div className="module-layout space-y-6">
      {/* Official Print Letterhead (Visible when printing) */}
      <div className="hidden print:flex items-center justify-between border-b-2 border-[#0B1F3A] pb-3 mb-4">
        <div className="flex items-center gap-3">
          <img
            src="/nitt-logo.jpg"
            alt="NIT Tiruchirappalli"
            className="h-12 w-12 rounded-full object-contain"
          />
          <div>
            <div className="text-base font-bold text-[#0B1F3A]">
              National Institute of Technology, Tiruchirappalli
            </div>
            <div className="text-xs text-slate-600">
              Official Weekly Timetable ·{' '}
              {(meta?.semesters.find((s) => s.id === filterSemesterId)?.name ?? 'All Semesters')}
              {filterDeptId
                ? ` · ${meta?.departments.find((d) => d.id === filterDeptId)?.code ?? ''}`
                : ''}
            </div>
          </div>
        </div>
        <div className="text-right text-[11px] tabular-nums text-slate-600">
          Printed: {formatTimestamp(new Date().toISOString())}
        </div>
      </div>

      {/* Page Header */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-sans text-2xl font-semibold tracking-tight text-text-primary">
            Timetable
          </h1>
          <p className="text-sm text-text-secondary mt-0.5">
            Weekly teaching schedules and timetable changes.
          </p>
        </div>

      </div>

      {/* Top Navigation Tabs */}
      <div className="module-switcher no-print flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab('published')}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
              tab === 'published'
                ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                : 'text-text-secondary hover:bg-canvas-subtle hover:text-text-primary'
            )}
          >
            <Calendar className="h-3.5 w-3.5" />
            Weekly Timetable
          </button>

          {canSeeDayChanges && (
            <button
              type="button"
              onClick={() => setTab('day-changes')}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
                tab === 'day-changes'
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                  : 'text-text-secondary hover:bg-canvas-subtle hover:text-text-primary'
              )}
            >
              <Clock className="h-3.5 w-3.5" />
              Classes by Date / 1-Day
            </button>
          )}

          {canSeeDrafts && (
            <button
              type="button"
              onClick={() => setTab('drafts')}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
                tab === 'drafts'
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                  : 'text-text-secondary hover:bg-canvas-subtle hover:text-text-primary'
              )}
            >
              <Edit3 className="h-3.5 w-3.5" />
              Department schedules
            </button>
          )}

          {canRequestChange && (
            <button
              type="button"
              onClick={() => setTab('requests')}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
                tab === 'requests'
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                  : 'text-text-secondary hover:bg-canvas-subtle hover:text-text-primary'
              )}
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              Change Requests
            </button>
          )}
        </div>

      </div>
      {!((isDean || isAdmin) && tab === 'published' && !filterDeptId && !showAllSchedules && schedules.length > 1) && (
        <section aria-label="Timetable filters" className="no-print flex flex-wrap items-end justify-between gap-4 rounded-md border border-border bg-canvas-surface px-4 py-4 sm:px-5">
          {/* Global Filters */}
          <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-semibold text-text-secondary">Semester
            <SelectInput
              value={filterSemesterId}
              onChange={(e) => {
                setFilterSemesterId(e.target.value);
                setRequestsPage(1);
                setDraftsPage(1);
              }}
              className="w-full sm:max-w-60 font-normal"
            >
              <option value="">All Semesters</option>
              {(meta?.semesters ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.academicYear?.label ?? ''})
                </option>
              ))}
            </SelectInput></label>

            {(isDean || isAdmin || (meta?.departments.length ?? 0) > 1) && (
              <label className="grid gap-1.5 text-xs font-semibold text-text-secondary">Department
              <SelectInput
                aria-label="Filter timetable by department"
                value={filterDeptId}
                onChange={(e) => {
                  setFilterDeptId(e.target.value);
                  setShowAllSchedules(false);
                  setRequestsPage(1);
                  setDraftsPage(1);
                }}
                className="w-full sm:max-w-60 font-normal"
              >
                <option value="">{isDean || isAdmin ? 'All Departments' : 'All my departments'}</option>
                {(meta?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </SelectInput></label>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {tab === 'published' && (
              <label className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSaturday}
                  onChange={(e) => setShowSaturday(e.target.checked)}
                  className="rounded border-slate-300 text-[#0B1F3A]"
                />
                <span>Include Saturday</span>
              </label>
            )}
            {(isDean || isAdmin) && tab === 'published' && (filterDeptId || showAllSchedules) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFilterDeptId('');
                  setShowAllSchedules(false);
                  setDeptSearch('');
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                All Departments
              </Button>
            )}
          </div>
        </section>
      )}

      {/* TAB 1: PUBLISHED WEEKLY SCHEDULE (PRIMARY PRIORITY) */}
      {tab === 'published' && (
        <div className="space-y-4">
          <div id="schedule-index" className="no-print flex scroll-mt-20 flex-col items-start gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div>
              <h2 className="font-sans text-lg font-semibold text-text-primary">Regular weekly schedule</h2>
              <p className="mt-1 text-xs text-text-secondary">
                {schedules.length > 1 && `${schedules.length} timetables · `}
                {publishedQuery.data && `${publishedQuery.data.entries.length} scheduled ${publishedQuery.data.entries.length === 1 ? 'session' : 'sessions'}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {canSeeDayChanges && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setTab('day-changes')}
                >
                  <Clock className="h-3.5 w-3.5" />
                  Classes by Date / 1-Day
                </Button>
              )}
              {!!publishedQuery.data?.entries.length && !((isDean || isAdmin) && !filterDeptId && !showAllSchedules && schedules.length > 1) && <details className="group/export relative" onBlur={e => {
                if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
              }} onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.currentTarget.open = false;
                  e.currentTarget.querySelector('summary')?.focus();
                }
              }}>
                <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-md border border-border bg-canvas-surface px-3.5 py-2 text-sm font-semibold text-text-primary hover:bg-canvas-subtle focus-visible:outline-2 group-open/export:border-[#b29559] [&::-webkit-details-marker]:hidden">
                  <Printer size={16} aria-hidden="true"/>
                  {hasPermission('timetable:export') ? 'Print & export' : 'Print options'}
                  <ChevronDown size={15} aria-hidden="true" className="ml-1 text-text-secondary group-open/export:rotate-180"/>
                </summary>
                <div className="absolute left-0 z-20 mt-2 grid w-52 rounded-md border border-border bg-canvas-surface p-1.5 shadow-lg sm:left-auto sm:right-0"
                  onClick={e => {
                    const disclosure = e.currentTarget.closest('details');
                    if (disclosure) { disclosure.open = false; disclosure.querySelector('summary')?.focus(); }
                  }}>
                  <p className="border-b border-border px-3 py-2 text-xs font-medium text-text-secondary">
                    {schedules.length > 1 ? `All ${schedules.length} timetables` : 'Current selection'}
                  </p>
                  {hasPermission('timetable:export') && <>
                    <Button variant="ghost" className="justify-start" onClick={() => handleExport('csv')}><FileSpreadsheet />Download CSV</Button>
                    <Button variant="ghost" className="justify-start" onClick={() => handleExport('ics')}><Download />Calendar file (.ics)</Button>
                  </>}
                  <Button variant="ghost" className="justify-start" onClick={() => window.print()}><Printer />Print timetable</Button>
                </div>
              </details>}
              {canSubmitChange && (publishedQuery.data?.drafts.length ?? 0) > 0 && (
                <Button
                  size="sm"
                  onClick={openRequestChangeModal}
                  className="bg-[#174650] hover:bg-[#103841] text-white"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  Request a change
                </Button>
              )}
            </div>
          </div>

          {publishedQuery.isLoading ? (
            <Card>
              <TableSkeleton rows={6} cols={5} />
            </Card>
          ) : publishedQuery.isError ? (
            <Card className="p-6 flex items-center justify-between gap-3">
              <p className="text-sm text-[#BE123C]">Unable to load published timetable.</p>
              <Button size="sm" variant="outline" onClick={() => publishedQuery.refetch()}>
                Retry
              </Button>
            </Card>
          ) : !publishedQuery.data?.entries.length ? (
            <Card className="p-10 text-center">
              <CalendarDays className="mx-auto h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-base font-semibold">No published schedule entries found</h3>
              <p className="mt-1 text-xs text-text-muted">
                {activeRole === 'FACULTY'
                  ? meta?.courseOfferings.length === 0
                    ? 'No courses are assigned to your teaching profile. Contact your department if a class is missing.'
                    : 'No teaching sessions have been published for this selection.'
                  : 'Classes will appear here when the HoD publishes the timetable.'}
              </p>
            </Card>
          ) : (isDean || isAdmin) && !filterDeptId && !showAllSchedules && schedules.length > 1 ? (
            <Card>
              <CardContent className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-sans text-base font-semibold text-text-primary">
                      Select a Department Timetable
                    </h3>
                    <p className="mt-1 text-xs text-text-secondary">
                      Choose a department below to inspect its weekly timetable without scrolling across all departments.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SelectInput
                      aria-label="Filter timetable by semester"
                      value={filterSemesterId}
                      onChange={(e) => {
                        setFilterSemesterId(e.target.value);
                        setRequestsPage(1);
                        setDraftsPage(1);
                      }}
                      className="w-48"
                    >
                      <option value="">All Semesters</option>
                      {(meta?.semesters ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.academicYear?.label ?? ''})
                        </option>
                      ))}
                    </SelectInput>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowAllSchedules(true)}
                    >
                      View All ({schedules.length})
                    </Button>
                  </div>
                </div>

                <div className="relative max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                  <Input
                    aria-label="Search department timetables"
                    placeholder="Search by department code, name, or programme..."
                    value={deptSearch}
                    onChange={(e) => setDeptSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {Array.from(
                    schedules.reduce((map, s) => {
                      const prev = map.get(s.department.id);
                      if (prev) {
                        prev.timetables += 1;
                        prev.sessions += s.entries.length;
                      } else {
                        map.set(s.department.id, {
                          id: s.department.id,
                          code: s.department.code,
                          name: s.department.name,
                          timetables: 1,
                          sessions: s.entries.length,
                        });
                      }
                      return map;
                    }, new Map<string, { id: string; code: string; name: string; timetables: number; sessions: number }>()).values()
                  )
                    .filter((d) => {
                      const q = deptSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        d.code.toLowerCase().includes(q) ||
                        d.name.toLowerCase().includes(q)
                      );
                    })
                    .map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setFilterDeptId(d.id)}
                        className="group flex items-start justify-between gap-3 rounded-lg border border-border bg-canvas p-4 text-left transition-colors hover:border-[#ac915d] hover:bg-canvas-subtle"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <Badge variant="navy">{d.code}</Badge>
                            <span className="text-xs text-text-muted tabular-nums">
                              {d.sessions} {d.sessions === 1 ? 'session' : 'sessions'}
                              {d.timetables > 1 ? ` · ${d.timetables} timetables` : ''}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-text-primary line-clamp-1">
                            {d.name}
                          </div>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                          <Building2 className="h-3.5 w-3.5" />
                          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </button>
                    ))}
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6 print:space-y-0">
              {schedules.length > 1 && (
                <nav aria-label="Jump to timetable" className="no-print flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-sm text-text-secondary">Jump to</span>
                  {schedules.map(s => <a key={s.id} href={'#schedule-'+s.id}
                    className="rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs font-semibold text-text-primary hover:border-[#b29559]">
                    {s.department.code}{s.programme && ' · '+cohortLabel(s)}{!filterSemesterId && ' · '+s.semester.name}
                  </a>)}
                </nav>
              )}
              {schedules.map(s => (
                <section key={s.id} id={'schedule-'+s.id} aria-labelledby={'heading-'+s.id}
                  className="published-week scroll-mt-20 overflow-hidden rounded-lg border border-border bg-canvas-surface">
                  <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-[#aa7816] bg-[#d1a849] text-[#101e32] px-4 py-3.5 sm:px-6 dark:border-[#966c18] dark:bg-[#c19a42]">
                    <div className="min-w-0 flex-1 basis-80">
                      <h3 id={'heading-'+s.id} className="flex flex-col gap-1 font-sans text-base font-semibold leading-snug text-[#101e32] sm:flex-row sm:items-center sm:gap-4">
                        <span className="shrink-0 text-sm font-bold tracking-wide text-[#101e32] sm:border-r sm:border-[#101e32]/40 sm:pr-4">{s.department.code}</span>
                        {s.department.name}
                      </h3>
                      {s.programme && <p className="mt-1 break-words text-sm text-[#202838]">{cohortLabel(s)}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium tabular-nums text-[#202838]">
                      <span>{s.semester.name} · {s.semester.academicYear.label}</span>
                      <span className="border-l border-[#101e32]/40 pl-4 font-semibold text-[#101e32]">{s.entries.length} {s.entries.length === 1 ? 'session' : 'sessions'}</span>
                      {schedules.length > 1 && <a href="#schedule-index" className="no-print font-semibold underline underline-offset-4 hover:decoration-2">Back to top ↑</a>}
                    </div>
                  </header>
                  <WeeklyScheduleGrid entries={s.entries} slots={meta?.slots ?? []} showSaturday={showSaturday}/>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* DEDICATED TAB: CLASSES BY DATE & 1-DAY ALTERATIONS */}
      {tab === 'day-changes' && canSeeDayChanges && (
        <DayChanges department={filterDeptId} semester={filterSemesterId} />
      )}

      {/* TAB 2: DRAFTS & APPROVALS */}
      {tab === 'drafts' && canSeeDrafts && (
        <div className="space-y-5">
          {/* Selected Draft Editor OR Drafts List */}
          {!selectedDraftId ? (
            <Card>
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle>Draft timetables</CardTitle>
                  <CardDescription>
                    {isHod ? 'Prepare, check and publish your department timetable.'
                      : 'View timetable versions and publication status.'}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isAdmin && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingRoomId(null);
                        setRoomCode('');
                        setRoomBuilding('');
                        setRoomCapacity('60');
                        setRoomsOpen(true);
                      }}
                    >
                      Manage Rooms
                    </Button>
                  )}
                  {canCreateDraft && (
                    <Button
                      size="sm"
                      onClick={openCreateDraftModal}
                      className="bg-[#174650] hover:bg-[#103841] text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Timetable Draft
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {draftsQuery.isLoading ? (
                  <TableSkeleton rows={4} cols={5} />
                ) : draftsQuery.isError ? (
                  <div className="p-6 flex items-center justify-between gap-3 text-sm">
                    <span className="text-[#BE123C]">Unable to load timetable drafts.</span>
                    <Button size="sm" variant="outline" onClick={() => draftsQuery.refetch()}>Retry</Button>
                  </div>
                ) : !draftsQuery.data?.data.length ? (
                  <div className="p-10 text-center text-sm text-text-muted">
                    No timetable drafts found for the current filters.
                  </div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left border-collapse">
                      <thead>
                        <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                          <th className="px-4 py-3">Timetable</th>
                          <th className="px-4 py-3">Department / Term</th>
                          <th className="px-4 py-3">Slots / Clashes</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border text-[13px]">
                        {draftsQuery.data.data.map((d) => {
                          const conflictCount = d._count?.conflicts ?? 0;
                          return (
                            <tr
                              key={d.id}
                              onClick={() => setSelectedDraftId(d.id)}
                              className="h-12 cursor-pointer hover:bg-canvas-subtle/60 transition-colors"
                            >
                              <td className="px-4 py-2.5">
                                <div className="font-medium text-text-primary">{d.title}</div><div className="text-xs text-text-secondary">{cohortLabel(d)}</div>
                                <div className="text-[11px] text-text-muted flex items-center gap-2">
                                  <span className="font-mono">v{d.versionNumber}</span>
                                  <span>·</span>
                                  <span>
                                    {!d.isDepartmentProposal && !['PUBLISHED','WITHDRAWN'].includes(d.status) ? 'Previous workflow' : d.department.code}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                                  {d.department.code}
                                </span>
                                <span className="text-xs text-text-muted">
                                  {' '}
                                  · {d.semester.name}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 tabular-nums text-xs tabular-nums">
                                <span>{d._count?.entries ?? 0} slots</span>
                                {conflictCount > 0 && (
                                  <Badge variant="danger" className="ml-2">
                                    <AlertTriangle className="h-3 w-3" />
                                    {conflictCount} Clash{conflictCount > 1 ? 'es' : ''}
                                  </Badge>
                                )}
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge variant={STATUS_BADGE[d.status]}>
                                  {formatTimetableStatus(d.status)}
                                </Badge>
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex items-center justify-end gap-2">
                                  {isHod &&
                                    (d.status === 'PUBLISHED' || d.status === 'WITHDRAWN') && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={cloneDraftMutation.isPending}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          cloneDraftMutation.mutate(d.id);
                                        }}
                                      >
                                        <Copy className="h-3.5 w-3.5" />
                                        New Revision
                                      </Button>
                                    )}
                                  <Button size="sm" variant="outline">
                                    Open
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <PaginationBar meta={draftsQuery.data?.meta ?? null} onPageChange={setDraftsPage} />
              </CardContent>
            </Card>
          ) : (
            /* Draft Detail + Visual Stepper + Conflict Editor */
            <div className="space-y-5">
              <div className="no-print flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDraftId(null);
                    setConflictDrawerOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to All Drafts
                </button>

                {draftDetail && (
                  <div className="flex flex-wrap items-center gap-2">
                    {draftDetail.capabilities.canEdit && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openAddEntryModal(draftDetail)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add Slot
                        </Button>
                      </>
                    )}

                    {draftDetail.capabilities.canPublish && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setWorkflowNote('');
                          setWorkflowModal({
                            type: 'publish',
                            draftId: draftDetail.id,
                            title: 'Publish Official Timetable',
                          });
                        }}
                        className="bg-[#174650] hover:bg-[#103841] text-white"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        Publish Timetable
                      </Button>
                    )}

                    {draftDetail.capabilities.canClone && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={cloneDraftMutation.isPending}
                        onClick={() => cloneDraftMutation.mutate(draftDetail.id)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Create New Revision
                      </Button>
                    )}

                    {draftDetail.capabilities.canWithdraw && (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setWorkflowNote('');
                          setWorkflowModal({
                            type: 'withdraw',
                            draftId: draftDetail.id,
                            title: 'Withdraw Published Timetable',
                          });
                        }}
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Withdraw
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {draftDetailQuery.isLoading || !draftDetail ? (
                <Card>
                  <TableSkeleton rows={5} cols={5} />
                </Card>
              ) : (
                <>
                  {/* Publication history */}
                  <Card>
                    <CardContent className="p-5 space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="navy" className="font-mono">
                              {draftDetail.department.code} · v{draftDetail.versionNumber}
                            </Badge>
                            <Badge variant={STATUS_BADGE[draftDetail.status]}>
                              {formatTimetableStatus(draftDetail.status)}
                            </Badge>
                            <span className="text-xs text-text-muted">
                              {draftDetail.semester.name} ({draftDetail.semester.academicYear?.label})
                            </span>
                          </div>
                          <h2 className="mt-1.5 text-lg font-semibold text-text-primary">
                            {draftDetail.title} · {cohortLabel(draftDetail)}
                          </h2>
                        </div>
                      </div>

                      <PublicationSteps draft={draftDetail}/>

                      {(draftDetail.status === 'HOD_REJECTED' || draftDetail.status === 'DEAN_REJECTED') && draftDetail.approvalNote && (
                        <div className="rounded-md border border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
                          <span className="font-semibold">Returned with note:</span>{' '}
                          {draftDetail.approvalNote}
                        </div>
                      )}

                      {draftDetail.status === 'WITHDRAWN' && draftDetail.withdrawalReason && (
                        <div className="rounded-md border border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
                          <span className="font-semibold">Withdrawal reason:</span>{' '}
                          {draftDetail.withdrawalReason}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Conflict Detection Banner */}
                  {draftDetail.conflicts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setConflictDrawerOpen(true)}
                      className="no-print flex w-full items-center justify-between rounded-md border border-rose-300 bg-rose-50/90 dark:border-rose-800 dark:bg-rose-950/40 px-4 py-3 text-left transition-colors hover:bg-rose-100/80"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-600 text-white">
                          <AlertTriangle className="h-4 w-4" />
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                            {draftDetail.conflicts.length} Conflict
                            {draftDetail.conflicts.length > 1 ? 's' : ''} Detected
                          </div>
                          <div className="text-[11px] text-rose-700 dark:text-rose-300">
                            Resolve all room, faculty, or batch clashes before submitting this timetable.
                          </div>
                        </div>
                      </div>
                      <span className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white">
                        Review conflicts
                      </span>
                    </button>
                  )}

                  {/* Interactive Draft Grid */}
                  <WeeklyScheduleGrid
                    entries={draftDetail.entries}
                    conflicts={draftDetail.conflicts}
                    slots={meta?.slots ?? []}
                    showSaturday={showSaturday}
                    editable={draftDetail.capabilities.canEdit}
                    onClickEmptySlot={(preset) => openAddEntryModal(draftDetail, preset)}
                    onClickEntry={(entry) =>
                      draftDetail.capabilities.canEdit ? openEditEntryModal(entry) : undefined
                    }
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CHANGE REQUESTS */}
      {tab === 'requests' && canRequestChange && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>Timetable Change Requests</CardTitle>
              <CardDescription>
                {isHod?'Review timetable changes requested by faculty.':'Track your requests and decisions from the department HoD.'}
              </CardDescription>
            </div>
            {canSubmitChange && (publishedQuery.data?.drafts.length ?? 0) > 0 && (
              <Button
                size="sm"
                onClick={openRequestChangeModal}
                className="bg-[#174650] hover:bg-[#103841] text-white"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Request a change
              </Button>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {changeRequestsQuery.isLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : changeRequestsQuery.isError ? (
              <div className="p-6 flex items-center justify-between gap-3 text-sm">
                <span className="text-[#BE123C]">Unable to load change requests.</span>
                <Button size="sm" variant="outline" onClick={() => changeRequestsQuery.refetch()}>Retry</Button>
              </div>
            ) : !changeRequestsQuery.data?.data.length ? (
              <div className="p-10 text-center text-sm text-text-muted">
                No timetable change requests recorded yet.
              </div>
            ) : (
              <ul aria-label="Timetable change requests" className="divide-y divide-border">
                {changeRequestsQuery.data.data.map(req => (
                  <li key={req.id} className="space-y-4 px-4 py-5 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 border-l-2 border-[#b29559] pl-3">
                        {req.draft && <p className="font-sans text-xs font-normal text-text-secondary">{req.draft.department.code} · {req.draft.semester.name}</p>}
                        <h3 className="mt-1 break-words font-sans text-base font-semibold leading-snug text-text-primary">{req.draft?.title ?? 'Timetable'}</h3>
                      </div>
                      <Badge variant={REQUEST_STATUS_BADGE[req.status]}>{formatChangeRequestStatus(req.status)}</Badge>
                    </div>
                    <dl className="grid gap-4 rounded-md bg-canvas px-4 py-3 sm:grid-cols-2">
                      {req.proposedDetails && <div><dt className="text-xs font-semibold text-text-secondary">Proposed change</dt><dd className="mt-1 break-words text-sm leading-relaxed">{req.proposedDetails}</dd></div>}
                      <div><dt className="text-xs font-semibold text-text-secondary">Reason</dt><dd className="mt-1 break-words text-sm leading-relaxed">{req.reason}</dd></div>
                      {req.reviewNote && <div className="border-t border-border pt-3 sm:col-span-2"><dt className="text-xs font-semibold text-text-secondary">Review note</dt><dd className="mt-1 break-words text-sm">{req.reviewNote}</dd></div>}
                    </dl>
                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-text-secondary">
                      <div>Requested by <strong className="font-semibold text-text-primary">{req.requestedBy.fullName}</strong><span className="block break-all">{req.requestedBy.email}</span></div>
                      <div className="flex flex-wrap items-center gap-3"><time dateTime={req.createdAt} className="tabular-nums">Submitted {formatTimestamp(req.createdAt)}</time>
                        {isHod && req.requestedById !== user?.id && (req.status === 'PENDING' || req.status === 'UNDER_REVIEW') && (<Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setReviewReqModal(req);
                                setReviewReqStatus('APPROVED');
                                setReviewReqNote(req.reviewNote ?? '');
                              }}
                            >
                              Review
                            </Button>)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <PaginationBar
              meta={changeRequestsQuery.data?.meta ?? null}
              onPageChange={setRequestsPage}
            />
          </CardContent>
        </Card>
      )}

      {/* SIDE-DRAWER CONFLICT RESOLVER */}
      {conflictDrawerOpen && draftDetail && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Schedule conflicts"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setConflictDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white dark:bg-canvas-surface shadow-2xl border-l border-slate-200 dark:border-border">
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-text-primary">Schedule conflicts</h2>
                  <p className="text-xs text-text-muted">
                    {draftDetail.conflicts.length} unresolved clash(es) blocking submission
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close conflict resolver"
                onClick={() => setConflictDrawerOpen(false)}
                className="rounded-lg p-1.5 text-text-muted hover:bg-canvas-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {draftDetail.conflicts.length === 0 ? (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 p-6 text-center text-xs text-emerald-800">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600 mb-2" />
                  No scheduling conflicts found.
                </div>
              ) : (
                draftDetail.conflicts.map((c) => {
                  const aInDraft = c.entryA.draftId === draftDetail.id;
                  const bInDraft = c.entryB.draftId === draftDetail.id;
                  return (
                    <div
                      key={c.id}
                      className="rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50/40 dark:bg-rose-950/20 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="danger">{formatConflictType(c.conflictType)}</Badge>
                        <span className="tabular-nums text-[11px] text-text-muted">
                          {formatDayName(c.entryA.dayOfWeek, true)} · {c.entryA.startTime}–
                          {c.entryA.endTime}
                        </span>
                      </div>
                      <p className="text-xs text-text-primary leading-relaxed">{c.description}</p>

                      <div className="grid gap-2">
                        {[
                          { label: 'Slot A', entry: c.entryA, inDraft: aInDraft },
                          { label: 'Slot B', entry: c.entryB, inDraft: bInDraft },
                        ].map(({ label, entry, inDraft }) => (
                          <div
                            key={entry.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-white dark:bg-canvas-surface px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-text-primary truncate">
                                <span className="tabular-nums text-[#0F294A] dark:text-[#38BDF8]">
                                  {entry.courseOffering.course.code}
                                </span>{' '}
                                · {entry.room.code}
                              </div>
                              <div className="text-[11px] text-text-muted truncate">
                                {label} · {entry.faculty.user.fullName}
                                {!inDraft && ' (Published Schedule)'}
                              </div>
                            </div>
                            {draftDetail.capabilities.canEdit && inDraft && (
                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openEditEntryModal(entry)}
                                >
                                  Edit Slot
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-[#BE123C]"
                                  onClick={() => deleteEntryMutation.mutate(entry.id)}
                                  aria-label={`Remove ${entry.courseOffering.course.code} at ${entry.startTime}`}
                                  title="Remove Entry"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      )}

      {/* CREATE DRAFT MODAL */}
      <Dialog open={createDraftOpen} onOpenChange={setCreateDraftOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto max-w-xl rounded-md">
          <DialogHeader>
            <DialogTitle>Create Timetable Draft</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createDraftMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1">
              <label className="text-xs font-semibold">Title</label>
              <Input
                required
                value={newDraftTitle}
                onChange={(e) => setNewDraftTitle(e.target.value)}
                placeholder="e.g., CSE Odd 2026 Schedule Proposal"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Semester</label>
                <SelectInput
                  required
                  value={newDraftSemId}
                  onChange={e => {setNewDraftSemId(e.target.value); setCohortKey('');}}
                >
                  {(meta?.semesters ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.academicYear?.label})
                    </option>
                  ))}
                </SelectInput>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Department</label>
                <SelectInput
                  required
                  value={newDraftDeptId}
                  onChange={e => {setNewDraftDeptId(e.target.value); setProgrammeId(''); setCohortKey('');}}
                >
                  <option value="" disabled>Select a department</option>
                  {draftDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </SelectInput>
              </div>
            </div>
            <label className="grid gap-1.5 text-sm font-medium">Programme
              <SelectInput required value={programmeId} disabled={!newDraftDeptId}
                onChange={e=>{setProgrammeId(e.target.value);setCohortKey('');}}>
                <option value="" disabled>Select a programme</option>
                {meta?.programmes?.filter(p=>p.departmentId===newDraftDeptId).map(p=>
                  <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
                <option value="all">Department-wide schedule</option>
              </SelectInput>
            </label>
            {programmeId && programmeId!=='all' && <label className="grid gap-1.5 text-sm font-medium">Batch and section
              <SelectInput required value={cohortKey} onChange={e=>setCohortKey(e.target.value)}>
                <option value="" disabled>Select a batch and section</option>
                {Array.from(cohorts,([key,o])=><option key={key} value={key}>
                  {o.batchLabel || 'Unlabelled batch'} · Section {o.section}
                </option>)}
              </SelectInput>
              {!cohorts.size && <span className="text-xs text-text-secondary">No matching classes. Check course offerings and enrolments in Academics.</span>}
            </label>}
            <p className='text-sm text-text-secondary'>Add class slots and resolve conflicts before publishing.</p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateDraftOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createDraftMutation.isPending || (programmeId!=='all' && !cohort)}
                className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
              >
                Create Draft
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ADD / EDIT ENTRY MODAL */}
      <Dialog open={entryModalOpen} onOpenChange={setEntryModalOpen}>
        <DialogContent className="max-w-lg rounded-md">
          <DialogHeader>
            <DialogTitle>{editingEntry ? 'Edit Class Slot' : 'Add Class Slot'}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveEntryMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1">
              <label className="text-xs font-semibold">Course Offering</label>
              <SelectInput
                required
                value={entOfferingId}
                onChange={(e) => {
                  const id = e.target.value;
                  setEntOfferingId(id);
                  const found = draftOfferings.find((o) => o.id === id);
                  if (found?.facultyAssignments?.[0]?.faculty.id) {
                    setEntFacultyId(found.facultyAssignments[0].faculty.id);
                  }
                }}
              >
                {draftOfferings.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.course.code} — {o.course.title} (Sec {o.section}
                    {o.batchLabel ? `, ${o.batchLabel}` : ''})
                  </option>
                ))}
              </SelectInput>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Instructor</label>
                <SelectInput
                  required
                  value={entFacultyId}
                  onChange={(e) => setEntFacultyId(e.target.value)}
                >
                  {(meta?.faculty ?? []).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.user.fullName} ({f.department.code})
                    </option>
                  ))}
                </SelectInput>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Room / Hall</label>
                <SelectInput
                  required
                  value={entRoomId}
                  onChange={(e) => setEntRoomId(e.target.value)}
                >
                  {(meta?.rooms ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.building} ({r.capacity} seats)
                    </option>
                  ))}
                </SelectInput>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Day</label>
                <SelectInput
                  value={String(entDay)}
                  onChange={(e) => setEntDay(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5, 6].map((d) => (
                    <option key={d} value={d}>
                      {formatDayName(d)}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Standard Slot</label>
                <SelectInput
                  value={entSlotKey}
                  onChange={(e) => {
                    const key = e.target.value;
                    setEntSlotKey(key);
                    const matched = meta?.slots.find(
                      (s) => `${s.startTime}-${s.endTime}` === key
                    );
                    if (matched) {
                      setEntStartTime(matched.startTime);
                      setEntEndTime(matched.endTime);
                      setEntSlotLabel(matched.label);
                    }
                  }}
                >
                  {(meta?.slots ?? []).map((s) => (
                    <option key={s.label} value={`${s.startTime}-${s.endTime}`}>
                      {s.label} ({s.startTime}–{s.endTime})
                    </option>
                  ))}
                </SelectInput>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Start Time</label>
                <Input
                  required
                  value={entStartTime}
                  onChange={(e) => setEntStartTime(e.target.value)}
                  placeholder="08:30"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">End Time</label>
                <Input
                  required
                  value={entEndTime}
                  onChange={(e) => setEntEndTime(e.target.value)}
                  placeholder="09:20"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Slot Label</label>
                <Input
                  value={entSlotLabel}
                  onChange={(e) => setEntSlotLabel(e.target.value)}
                  placeholder="Slot A"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <div>
                {editingEntry && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-[#BE123C]"
                    disabled={deleteEntryMutation.isPending}
                    onClick={() => deleteEntryMutation.mutate(editingEntry.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Slot
                  </Button>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setEntryModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saveEntryMutation.isPending}
                  className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
                >
                  {editingEntry ? 'Save Changes' : 'Add Slot'}
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* WORKFLOW CONFIRMATION MODAL (Approve / Reject / Publish / Withdraw) */}
      <Dialog open={Boolean(workflowModal)} onOpenChange={(o) => !o && setWorkflowModal(null)}>
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>{workflowModal?.title}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              workflowActionMutation.mutate();
            }}
            className="space-y-4"
          >
            {workflowModal?.type === 'publish' && (
              <div className="rounded-md border border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200 p-3 text-xs text-blue-900">
                <strong className="block mb-2">{draftDetail?.programme ? 'Publishing replaces only the schedule for ' + cohortLabel(draftDetail) + ' in this semester.' : 'This replaces the department-wide timetable for this semester. Individual programme schedules stay published.'}</strong>
                Publishing will lock this schedule and send notifications to enrolled students,
                assigned faculty and other department heads.
              </div>
            )}
            {workflowModal?.type==='withdraw' && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">
                  Withdrawal reason (required)
                </label>
                <textarea
                  rows={3}
                  required
                  value={workflowNote}
                  onChange={(e) => setWorkflowNote(e.target.value)}
                  placeholder="Enter remarks..."
                  className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setWorkflowModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={
                  workflowModal?.type === 'withdraw'
                    ? 'destructive'
                    : 'default'
                }
                disabled={workflowActionMutation.isPending}
              >
                {workflowModal?.type === 'publish'
                  ? 'Return Draft'
                  : 'Withdraw timetable'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* SUBMIT CHANGE REQUEST MODAL */}
      <Dialog open={canSubmitChange && changeReqOpen} onOpenChange={setChangeReqOpen}>
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>Request Timetable Change</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createChangeReqMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1">
              <label className="text-xs font-semibold">Published Timetable</label>
              <SelectInput
                required
                value={reqDraftId}
                onChange={(e) => setReqDraftId(e.target.value)}
              >
                {(publishedQuery.data?.drafts ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.department.code} — {d.title} (v{d.versionNumber})
                  </option>
                ))}
              </SelectInput>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Reason for Change</label>
              <textarea
                rows={3}
                required
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                placeholder="Describe the clash, room constraint, or batch concern..."
                className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">
                Proposed Adjustment <span className="font-normal text-text-muted">(Optional)</span>
              </label>
              <Input
                value={reqDetails}
                onChange={(e) => setReqDetails(e.target.value)}
                placeholder="e.g., Shift Friday 14:20 slot to Wednesday 11:20"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setChangeReqOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createChangeReqMutation.isPending}
                className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
              >
                Submit Request
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* HOD REVIEW CHANGE REQUEST MODAL */}
      <Dialog open={isHod && Boolean(reviewReqModal)} onOpenChange={(o) => !o && setReviewReqModal(null)}>
        <DialogContent className="max-w-md rounded-md">
          <DialogHeader>
            <DialogTitle>Review Change Request</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              reviewChangeReqMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-lg border border-border bg-canvas p-3 text-xs space-y-1">
              <div className="font-semibold">{reviewReqModal?.requestedBy.fullName}</div>
              <div className="text-text-secondary">{reviewReqModal?.reason}</div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Decision</label>
              <SelectInput
                value={reviewReqStatus}
                onChange={(e) => setReviewReqStatus(e.target.value as ChangeRequestStatus)}
              >
                <option value="UNDER_REVIEW">Mark Under Review</option>
                <option value="APPROVED">Approve Request</option>
                <option value="REJECTED">Reject Request</option>
              </SelectInput>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Review Note</label>
              <textarea
                rows={2}
                value={reviewReqNote}
                onChange={(e) => setReviewReqNote(e.target.value)}
                placeholder="Remarks for the requester..."
                className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setReviewReqModal(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={reviewChangeReqMutation.isPending}
                className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
              >
                Save Review
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MANAGE ROOMS MODAL */}
      <Dialog open={roomsOpen} onOpenChange={setRoomsOpen}>
        <DialogContent className="max-w-lg rounded-md">
          <DialogHeader>
            <DialogTitle>Campus Classrooms &amp; Venues</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="max-h-56 overflow-y-auto divide-y divide-border rounded-md border border-border">
              {(meta?.rooms ?? []).map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-text-primary">{r.code}</span> ·{' '}
                    <span className="text-text-secondary">{r.building}</span>{' '}
                    <span className="text-text-muted">(Cap: {r.capacity})</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingRoomId(r.id);
                      setRoomCode(r.code);
                      setRoomBuilding(r.building);
                      setRoomCapacity(String(r.capacity));
                    }}
                  >
                    Edit
                  </Button>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveRoomMutation.mutate();
              }}
              className="space-y-3 border-t border-border pt-3"
            >
              <div className="text-xs font-semibold">
                {editingRoomId ? 'Edit Room' : 'Add New Room'}
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <Input
                  required
                  placeholder="Code (e.g., LHC-103)"
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value)}
                />
                <Input
                  required
                  placeholder="Building"
                  value={roomBuilding}
                  onChange={(e) => setRoomBuilding(e.target.value)}
                />
                <Input
                  type="number"
                  min={1}
                  max={2000}
                  required
                  placeholder="Capacity"
                  value={roomCapacity}
                  onChange={(e) => setRoomCapacity(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2">
                {editingRoomId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditingRoomId(null);
                      setRoomCode('');
                      setRoomBuilding('');
                      setRoomCapacity('60');
                    }}
                  >
                    Reset
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={() => setRoomsOpen(false)}>
                  Close
                </Button>
                <Button type="submit" disabled={saveRoomMutation.isPending}>
                  {editingRoomId ? 'Update Room' : 'Add Room'}
                </Button>
              </div>
            </form>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function matchesDraft(o: CourseOffering, draft: TimetableDraftDetail) {
  return o.semester.id === draft.semesterId && o.course.departmentId === draft.departmentId &&
    (!draft.programmeId || (o.section === draft.section && o.batchLabel === draft.batchLabel &&
      (!o.programmeIds || o.programmeIds.includes(draft.programmeId))));
}

function cohortLabel(d: Pick<TimetableDraftSummary,'programme'|'batchLabel'|'section'>) {
  return d.programme ? [d.programme.code,d.batchLabel,'Section '+d.section].filter(Boolean).join(' · ') : 'Department-wide';
}

function PublicationSteps({ draft }: { draft: TimetableDraftDetail }) {
  const steps = [
    {
      key: 'draft',
      label: 'Draft',
      done: true,
      current: draft.status === 'DRAFT' || draft.status === 'HOD_REJECTED' || draft.status === 'DEAN_REJECTED',
      meta: draft.createdBy.fullName,
      time: formatTimestamp(draft.createdAt),
    },
    {
      key: 'published',
      label: 'Published',
      done: draft.status === 'PUBLISHED',
      current: draft.status === 'PUBLISHED',
      meta:draft.publishedBy?.fullName??'Pending publication',
      time: draft.publishedAt ? formatTimestamp(draft.publishedAt) : '',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {steps.map((s, idx) => (
        <div key={s.key} className="relative flex items-start gap-3">
          <div
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold border',
              s.done
                ? 'bg-[#0B1F3A] border-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:border-[#38BDF8] dark:text-[#0B1120]'
                : 'bg-canvas border-border text-text-muted'
            )}
          >
            {s.done ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-text-primary">{s.label}</div>
            <div className="text-[11px] text-text-secondary truncate">{s.meta}</div>
            {s.time && (
              <div className="tabular-nums text-[10px] text-text-muted mt-0.5">{s.time}</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function WeeklyScheduleGrid({
  entries,
  conflicts = [],
  slots,
  showSaturday,
  editable = false,
  onClickEmptySlot,
  onClickEntry,
}: {
  entries: TimetableEntry[];
  conflicts?: TimetableConflict[];
  slots: Array<{ label: string; startTime: string; endTime: string }>;
  showSaturday: boolean;
  editable?: boolean;
  onClickEmptySlot?: (preset: {
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    slotLabel: string;
  }) => void;
  onClickEntry?: (entry: TimetableEntry) => void;
}) {
  const days = showSaturday ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];

  // Combine standard NITT slots with any custom entry time windows
  const allRows = useMemo(() => {
    const map = new Map<string, { label: string; startTime: string; endTime: string }>();
    for (const s of slots) {
      map.set(`${s.startTime}-${s.endTime}`, s);
    }
    for (const e of entries) {
      const k = `${e.startTime}-${e.endTime}`;
      if (!map.has(k)) {
        map.set(k, {
          label: e.slotLabel || 'Custom',
          startTime: e.startTime,
          endTime: e.endTime,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [slots, entries]);

  const conflictMap = useMemo(() => {
    const m = new Map<string, ConflictType[]>();
    for (const c of conflicts) {
      if (c.isResolved) continue;
      m.set(c.entryAId, [...(m.get(c.entryAId) ?? []), c.conflictType]);
      m.set(c.entryBId, [...(m.get(c.entryBId) ?? []), c.conflictType]);
    }
    return m;
  }, [conflicts]);

  return (
    <div className="bg-white dark:bg-canvas-surface rounded-md border border-slate-200 dark:border-border overflow-x-auto">
      <table className="w-full min-w-[880px] table-fixed border-collapse text-left">
        <thead>
          <tr className="border-b border-border bg-slate-50/80 dark:bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            <th className="w-36 px-3.5 py-3 border-r border-border">Time Slot</th>
            {days.map((d) => (
              <th key={d} className="px-3 py-3 border-r border-border last:border-r-0">
                {formatDayName(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {allRows.map((slot) => (
            <tr key={`${slot.startTime}-${slot.endTime}`} className="align-top">
              <td className="px-3.5 py-3 border-r border-border bg-slate-50 dark:bg-canvas whitespace-nowrap">
                <div className="text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                  {slot.label}
                </div>
                <div className="mt-0.5 flex items-center gap-1 tabular-nums text-[11px] text-text-muted tabular-nums">
                  <Clock className="h-3 w-3" />
                  {slot.startTime}–{slot.endTime}
                </div>
              </td>
              {days.map((d) => {
                const cellEntries = entries.filter(
                  (e) =>
                    e.dayOfWeek === d &&
                    e.startTime === slot.startTime &&
                    e.endTime === slot.endTime
                );

                return (
                  <td
                    key={d}
                    className="p-2 border-r border-border last:border-r-0 min-w-[145px] min-h-[76px]"
                  >
                    {cellEntries.length > 0 ? (
                      <div className="space-y-1.5">
                        {cellEntries.map((entry) => {
                          const clashes = conflictMap.get(entry.id) ?? [];
                          const hasClash = clashes.length > 0;
                          const Cell = editable ? 'button' : 'div';
                          return (
                            <Cell
                              key={entry.id}
                              type={editable ? 'button' : undefined}
                              aria-label={editable ? `Edit ${entry.courseOffering.course.code}, ${formatDayName(d)} ${slot.startTime}, ${entry.room.code}. ${clashes.map(formatConflictType).join(', ')}` : undefined}
                              onClick={editable ? () => onClickEntry?.(entry) : undefined}
                              className={cn(
                                'w-full text-left rounded-sm border-l-2 px-2.5 py-2 text-sm',
                                editable && 'cursor-pointer hover:shadow-sm',
                                hasClash
                                  ? 'ring-2 ring-rose-500/70 bg-rose-50/80 border-rose-300 border-l-rose-600 text-rose-950 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-100'
                                  : 'border-l-[#b29559] bg-canvas-subtle text-text-primary'
                              )}
                            >
                              <span className="flex flex-wrap items-center justify-between gap-1">
                                <span className="tabular-nums font-semibold text-[12px]">
                                  {entry.courseOffering.course.code}
                                </span>
                                <span className="inline-flex items-center gap-1 tabular-nums text-[10px] font-medium">
                                  <MapPin className="h-2.5 w-2.5" />
                                  {entry.room.code}
                                </span>
                              </span>
                              <span className="block mt-1 leading-snug">
                                {entry.courseOffering.course.title}
                              </span>
                              <span className="block mt-1 text-xs text-text-secondary">
                                {entry.faculty.user.fullName}
                              </span>
                              {hasClash && (
                                <span className="mt-1.5 flex flex-wrap gap-1">
                                  {Array.from(new Set(clashes)).map((ct) => (
                                    <span
                                      key={ct}
                                      className="inline-flex items-center gap-0.5 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                                    >
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      {formatConflictType(ct)}
                                    </span>
                                  ))}
                                </span>
                              )}
                            </Cell>
                          );
                        })}
                      </div>
                    ) : editable ? (
                      <button
                        type="button"
                        aria-label={`Add class on ${formatDayName(d)} at ${slot.startTime}`}
                        onClick={() =>
                          onClickEmptySlot?.({
                            dayOfWeek: d,
                            startTime: slot.startTime,
                            endTime: slot.endTime,
                            slotLabel: slot.label,
                          })
                        }
                        className="flex h-16 w-full items-center justify-center rounded-lg border border-dashed border-transparent text-[11px] text-transparent hover:border-slate-300 hover:bg-slate-50/80 hover:text-text-muted focus-visible:text-text-primary focus-visible:border-current dark:hover:border-slate-700 dark:hover:bg-canvas-subtle/40 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Add
                      </button>
                    ) : (
                      <div className="h-14" />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
