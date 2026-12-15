import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  BookOpen,
  CheckCircle2,
  Download,
  Edit3,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Globe,
  GlobeLock,
  Eye,
  Info,
  LayoutGrid,
  List,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { PaginationBar, TableSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest, downloadAuthorizedFile } from '@/lib/api';
import {
  cn,
  formatBytes,
  formatMaterialCategory,
  formatMaterialStatus,
  formatShortDate,
  formatTimestamp,
  getFileExtension,
} from '@/lib/utils';
import {
  LearningMaterial,
  MaterialContextsResponse,
  MaterialStatus,
} from '@/types/lms';

const CATEGORY_OPTIONS = [
  { key: '', label: 'All' },
  { key: 'LECTURE_NOTES', label: 'Lecture Notes' },
  { key: 'SLIDES', label: 'Slides' },
  { key: 'LAB_MANUAL', label: 'Lab Manual' },
  { key: 'ASSIGNMENT', label: 'Assignment' },
  { key: 'REFERENCE_MATERIAL', label: 'Reference Material' },
  { key: 'PAST_QUESTION_PAPER', label: 'Past Question Paper' },
];

const STATUS_BADGE: Record<MaterialStatus, 'success' | 'warning' | 'default' | 'danger'> = {
  PUBLISHED: 'success',
  DRAFT: 'warning',
  UNPUBLISHED: 'default',
  ARCHIVED: 'danger',
};

function FileTypeBadge({ fileName }: { fileName?: string | null }) {
  const ext = getFileExtension(fileName);

  let style = 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  let Icon = FileText;

  if (ext === 'PDF') {
    style = 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
  } else if (ext === 'PPTX' || ext === 'PPT') {
    style = 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
  } else if (ext === 'DOCX' || ext === 'DOC') {
    style = 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800';
  } else if (ext === 'XLSX' || ext === 'XLS') {
    style = 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    Icon = FileSpreadsheet;
  } else if (ext === 'ZIP') {
    Icon = FileArchive;
  }

  return (
    <div
      className={cn(
        'flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg border text-[9px] tabular-nums font-semibold leading-none',
        style
      )}
      title={fileName ?? undefined}
    >
      <Icon className="h-3.5 w-3.5 mb-0.5" />
      <span>{ext.slice(0, 4)}</span>
    </div>
  );
}

export function LearningMaterialsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [deptFilter, setDeptFilter] = useState('');
  const [selectedSemFilter, setSemFilter] = useState<string | null>(null);
  const [courseOfferingId, setCourseOfferingId] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('cards');

  // Upload modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [upCourseOfferingId, setUpCourseOfferingId] = useState('');
  const [upTitle, setUpTitle] = useState('');
  const [upCategory, setUpCategory] = useState('LECTURE_NOTES');
  const [upDescription, setUpDescription] = useState('');
  const [upRetentionUntil, setUpRetentionUntil] = useState('');
  const [upPublish, setUpPublish] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Slide-over drawer state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerPanel, setDrawerPanel] = useState<'none' | 'version' | 'edit' | 'archive'>('none');
  const [verFile, setVerFile] = useState<File | null>(null);
  const [verNotes, setVerNotes] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('LECTURE_NOTES');
  const [editDescription, setEditDescription] = useState('');
  const [editRetention, setEditRetention] = useState('');
  const [archiveReason, setArchiveReason] = useState('');

  const contextsQuery = useQuery({
    queryKey: ['material-contexts'],
    queryFn: async () => (await apiRequest<MaterialContextsResponse>('/materials/contexts')).data,
  });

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

  const semFilter =
    selectedSemFilter ?? availableSemesters.find((s) => s.isActive)?.id ?? '';

  const offerings = useMemo(
    () =>
      allOfferings.filter(
        (o) =>
          (!deptFilter || o.course.department.id === deptFilter) &&
          (!semFilter || o.semester.id === semFilter)
      ),
    [allOfferings, deptFilter, semFilter]
  );

  const materialsQuery = useQuery({
    queryKey: ['materials', page, courseOfferingId, deptFilter, semFilter, category, status, search],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (courseOfferingId) params.set('courseOfferingId', courseOfferingId);
      if (deptFilter) params.set('departmentId', deptFilter);
      if (semFilter) params.set('semesterId', semFilter);
      if (category) params.set('category', category);
      if (status) params.set('status', status);
      if (search.trim()) params.set('search', search.trim());
      return apiRequest<LearningMaterial[]>(`/materials?${params.toString()}`);
    },
  });

  const detailQuery = useQuery({
    queryKey: ['material-detail', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () =>
      (await apiRequest<LearningMaterial>(`/materials/${selectedId}`)).data,
  });

  const uploadableIds = useMemo(
    () => new Set(contextsQuery.data?.uploadableOfferingIds ?? []),
    [contextsQuery.data]
  );
  const uploadableOfferings = useMemo(
    () => allOfferings.filter((o) => uploadableIds.has(o.id)),
    [allOfferings, uploadableIds]
  );

  const isTechnicalSupportOnly = Boolean(
    contextsQuery.data?.isTechnicalSupportOnly || materialsQuery.data?.meta?.technicalSupportOnly
  );
  const isStudentOnly = Boolean(contextsQuery.data?.isStudentOnly);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['materials'] });
    if (selectedId) {
      qc.invalidateQueries({ queryKey: ['material-detail', selectedId] });
    }
  };

  const handleMutationError = (err: unknown) => {
    toast('Action failed', {
      description: err instanceof ApiClientError ? err.message : 'Unexpected error occurred',
      variant: 'error',
    });
  };

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!uploadFile) throw new Error('Please choose a file.');
      const fd = new FormData();
      fd.append('courseOfferingId', upCourseOfferingId);
      fd.append('title', upTitle.trim());
      fd.append('category', upCategory);
      if (upDescription.trim()) fd.append('description', upDescription.trim());
      if (upRetentionUntil) fd.append('retentionUntil', new Date(upRetentionUntil).toISOString());
      fd.append('publish', String(upPublish));
      fd.append('file', uploadFile);
      return apiRequest<LearningMaterial>(
        `/materials?courseOfferingId=${encodeURIComponent(upCourseOfferingId)}`,
        { method: 'POST', body: fd }
      );
    },
    onSuccess: () => {
      invalidateAll();
      setUploadOpen(false);
      setUploadFile(null);
      setUpTitle('');
      setUpDescription('');
      setUpRetentionUntil('');
      setUpPublish(false);
      toast('Material uploaded', {
        description: upPublish
          ? 'Published and made available to enrolled students.'
          : 'Saved as Draft.',
        variant: 'success',
      });
    },
    onError: handleMutationError,
  });

  const versionMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId || !verFile) throw new Error('Please select a file.');
      const fd = new FormData();
      if (verNotes.trim()) fd.append('changeNotes', verNotes.trim());
      fd.append('file', verFile);
      return apiRequest(`/materials/${selectedId}/versions`, { method: 'POST', body: fd });
    },
    onSuccess: () => {
      invalidateAll();
      setVerFile(null);
      setVerNotes('');
      setDrawerPanel('none');
      toast('New version uploaded', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const editMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId) return;
      return apiRequest(`/materials/${selectedId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle.trim(),
          category: editCategory,
          description: editDescription.trim() || null,
          retentionUntil: editRetention ? new Date(editRetention).toISOString() : null,
        }),
      });
    },
    onSuccess: () => {
      invalidateAll();
      setDrawerPanel('none');
      toast('Material details updated', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const publishMutation = useMutation({
    mutationFn: async ({ id, publish }: { id: string; publish: boolean }) =>
      apiRequest(`/materials/${id}/publish`, {
        method: 'PATCH',
        body: JSON.stringify({ publish }),
      }),
    onSuccess: (_, vars) => {
      invalidateAll();
      toast(vars.publish ? 'Material published' : 'Material unpublished', {
        variant: 'success',
      });
    },
    onError: handleMutationError,
  });

  const archiveMutation = useMutation({
    mutationFn: async ({
      id,
      retentionAction,
      reason,
    }: {
      id: string;
      retentionAction?: boolean;
      reason?: string;
    }) =>
      apiRequest(`/materials/${id}/archive`, {
        method: 'POST',
        body: JSON.stringify({
          ...(retentionAction ? { retentionAction: true } : {}),
          ...(reason ? { reason } : {}),
        }),
      }),
    onSuccess: () => {
      invalidateAll();
      setDrawerPanel('none');
      setArchiveReason('');
      toast('Material archived', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const handleDownload = async (materialId: string, versionId: string, fileName: string) => {
    try {
      await downloadAuthorizedFile(
        `/materials/${materialId}/versions/${versionId}/download`,
        fileName
      );
    } catch (err) {
      toast('Download denied', {
        description: err instanceof ApiClientError ? err.message : 'Unable to download file.',
        variant: 'error',
      });
    }
  };

  const openUploadModal = () => {
    const preferred =
      courseOfferingId && uploadableIds.has(courseOfferingId)
        ? courseOfferingId
        : uploadableOfferings[0]?.id ?? '';
    setUpCourseOfferingId(preferred);
    setUploadFile(null);
    setUpTitle('');
    setUpCategory(category || 'LECTURE_NOTES');
    setUpDescription('');
    setUpRetentionUntil('');
    setUpPublish(false);
    setUploadOpen(true);
  };

  const openDrawer = (material: LearningMaterial) => {
    setSelectedId(material.id);
    setDrawerPanel('none');
    setVerFile(null);
    setVerNotes('');
    setArchiveReason('');
  };

  const startEditPanel = (detail: LearningMaterial) => {
    setEditTitle(detail.title);
    setEditCategory(detail.category);
    setEditDescription(detail.description ?? '');
    setEditRetention(detail.retentionUntil ? detail.retentionUntil.slice(0, 10) : '');
    setDrawerPanel((p) => (p === 'edit' ? 'none' : 'edit'));
  };

  const materials = materialsQuery.data?.data ?? [];
  const detail = detailQuery.data;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-sans text-2xl font-semibold tracking-tight text-text-primary">
            Learning Materials
          </h1>

        </div>
        {uploadableOfferings.length > 0 && (
          <Button
            onClick={openUploadModal}
            className="bg-[#174650] hover:bg-[#103841] text-white"
          >
            <Plus className="h-4 w-4" />
            Upload Material
          </Button>
        )}
      </div>

      {/* Admin Technical Support Banner */}
      {isTechnicalSupportOnly && (
        <div className="flex items-start gap-3 rounded-md border border-blue-200 bg-blue-50/80 dark:border-blue-900 dark:bg-blue-950/30 px-4 py-3 text-xs text-blue-900 dark:text-blue-200">
          <Info className="h-4 w-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
          <div>
            <span className="font-semibold">Material retention</span> — File
            content downloads are restricted by institutional policy. You may inspect metadata,
            retention dates, and execute policy-driven archives.
          </div>
        </div>
      )}

      <section aria-label="Filter learning materials" className="rounded-md border border-border bg-canvas-surface p-4 sm:p-5">
        {(availableDepts.length > 1 || availableSemesters.length > 1) && (
          <div className="mb-4 grid gap-4 border-b border-border pb-4 text-xs font-medium text-text-secondary sm:grid-cols-2">
              {availableDepts.length > 1 && (
                <label className="grid gap-1.5">Department<SelectInput
                  aria-label="Filter materials by department"
                  value={deptFilter}
                  onChange={(e) => {
                    setDeptFilter(e.target.value);
                    setCourseOfferingId('');
                    setPage(1);
                  }}
                  className="w-full"
                >
                  <option value="">All Departments</option>
                  {availableDepts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </SelectInput></label>
              )}
              {availableSemesters.length > 0 && (
                <label className="grid gap-1.5">Semester<SelectInput
                  aria-label="Filter materials by semester"
                  value={semFilter}
                  onChange={(e) => {
                    setSemFilter(e.target.value);
                    setCourseOfferingId('');
                    setPage(1);
                  }}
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
          </div>
        )}
        <div className="grid items-end gap-4 text-xs font-medium text-text-secondary sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5">Course
            <SelectInput value={courseOfferingId} onChange={e => { setCourseOfferingId(e.target.value); setPage(1); }}>
              <option value="">All courses</option>
              {offerings.map(o => <option key={o.id} value={o.id}>{o.course.code} — {o.course.title} (Sec {o.section})</option>)}
            </SelectInput>
          </label>
        </div>
      </section>

      {/* Filter Bar */}
      <Card>
        <CardContent className="p-4 space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Category Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORY_OPTIONS.map((cat) => {
                const active = category === cat.key;
                return (
                  <button
                    key={cat.key || 'all'}
                    type="button"
                    onClick={() => {
                      setCategory(cat.key);
                      setPage(1);
                    }}
                    className={cn(
                      'rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-[#0F294A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                        : 'bg-canvas text-text-secondary border border-border hover:bg-canvas-subtle hover:text-text-primary'
                    )}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {/* Search, Status & Table/Cards Toggle */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-text-muted" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search materials..."
                  className="pl-8"
                />
              </div>

              {!isStudentOnly && (
                <SelectInput
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                  className="w-36"
                >
                  <option value="">All Statuses</option>
                  <option value="PUBLISHED">Published</option>
                  <option value="DRAFT">Draft</option>
                  <option value="UNPUBLISHED">Unpublished</option>
                  <option value="ARCHIVED">Archived</option>
                </SelectInput>
              )}

              <div className="inline-flex rounded-lg border border-border bg-canvas p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    viewMode === 'table'
                      ? 'bg-white dark:bg-canvas-surface text-text-primary'
                      : 'text-text-muted hover:text-text-primary'
                  )}
                >
                  <List className="h-3.5 w-3.5" />
                  Table
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    viewMode === 'cards'
                      ? 'bg-white dark:bg-canvas-surface text-text-primary'
                      : 'text-text-muted hover:text-text-primary'
                  )}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Cards
                </button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Main Content Area: Loading / Error / Empty / Table / Cards */}
      {materialsQuery.isLoading || contextsQuery.isLoading ? (
        <Card>
          <TableSkeleton rows={5} cols={6} />
        </Card>
      ) : materialsQuery.isError || contextsQuery.isError ? (
        <Card>
          <QueryErrorState
            error={materialsQuery.error ?? contextsQuery.error}
            onRetry={() => {
              void contextsQuery.refetch();
              void materialsQuery.refetch();
            }}
          />
        </Card>
      ) : materials.length === 0 ? (
        <Card className="p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-md bg-[#0B1F3A]/10 text-[#0B1F3A] dark:bg-[#38BDF8]/15 dark:text-[#38BDF8]">
            <BookOpen className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-text-primary">
            {isStudentOnly
              ? 'No published materials yet for this selection'
              : 'No learning materials found'}
          </h3>
          <p className="mt-1 text-xs text-text-muted max-w-md mx-auto">
            {isStudentOnly
              ? 'Materials published by your course instructors will appear here.'
              : 'Adjust your filters or upload a new resource for your assigned course.'}
          </p>
          {uploadableOfferings.length > 0 && (
            <Button
              onClick={openUploadModal}
              className="mt-4 bg-[#174650] hover:bg-[#103841] text-white"
              size="sm"
            >
              <Plus className="h-3.5 w-3.5" />
              Upload First Material
            </Button>
          )}
        </Card>
      ) : viewMode === 'table' ? (
        <Card>
          <CardContent className="p-0">
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[680px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    <th className="px-4 py-3">Material</th>
                    <th className="px-4 py-3 whitespace-nowrap">Course</th>
                    <th className="px-4 py-3 whitespace-nowrap">Version</th>
                    <th className="px-4 py-3 whitespace-nowrap">Status</th>
                    <th className="px-4 py-3 whitespace-nowrap">
                      {isTechnicalSupportOnly ? 'Retention / Updated' : 'Updated'}
                    </th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-[13px]">
                  {materials.map((m) => {
                    const fileName = m.latestVersion?.fileName ?? m.latestFileName;
                    const versionNum = m.latestVersion?.versionNumber ?? m.latestVersionNumber ?? 1;
                    const isExpired = Boolean(
                      m.retentionUntil && new Date(m.retentionUntil) <= new Date()
                    );

                    return (
                      <tr
                        key={m.id}
                        onClick={() => openDrawer(m)}
                        className="h-12 cursor-pointer hover:bg-canvas-subtle/60 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileTypeBadge fileName={fileName} />
                            <div className="min-w-0">
                              <div
                                className="font-semibold text-text-primary leading-snug max-w-sm"
                                title={m.title}
                              >
                                {m.title}
                              </div>
                              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-text-muted whitespace-nowrap">
                                <span>{formatMaterialCategory(m.category)}</span>
                                <span>·</span>
                                <span className="tabular-nums">
                                  {formatBytes(m.latestVersion?.fileSizeBytes ?? m.totalFileSizeBytes)}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {m.courseOffering.course.code}
                          </span>
                          <span className="text-xs text-text-muted">
                            {' '}
                            · Sec {m.courseOffering.section}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center rounded-md border border-border bg-canvas px-2 py-0.5 tabular-nums text-xs font-medium text-text-primary">
                            v{versionNum}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Badge variant={STATUS_BADGE[m.status]}>
                            {formatMaterialStatus(m.status)}
                          </Badge>
                        </td>
                        <td
                          className="px-4 py-3 text-xs text-text-secondary whitespace-nowrap"
                          title={formatTimestamp(m.updatedAt)}
                        >
                          {isTechnicalSupportOnly && m.retentionUntil ? (
                            <div className="space-y-0.5">
                              <div
                                className={cn(
                                  'tabular-nums text-[11px]',
                                  isExpired ? 'text-rose-600 font-semibold' : 'text-text-secondary'
                                )}
                              >
                                {isExpired ? 'Retention Expired' : 'Retain until'}:{' '}
                                {formatShortDate(m.retentionUntil)}
                              </div>
                              <div className="tabular-nums text-[10px] text-text-muted">
                                {formatShortDate(m.updatedAt)}
                              </div>
                            </div>
                          ) : (
                            <span className="tabular-nums">
                              {formatShortDate(m.updatedAt)}
                            </span>
                          )}
                        </td>
                        <td
                          className="px-4 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1">
                            {m.capabilities.canDownload && m.latestVersion && !isTechnicalSupportOnly && (
                              <Button
                                size="sm"
                                variant="outline"
                                title="Download latest version"
                                onClick={() =>
                                  handleDownload(
                                    m.id,
                                    m.latestVersion!.id,
                                    m.latestVersion!.fileName
                                  )
                                }
                              >
                                <Download className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openDrawer(m)}
                              title="Inspect versions & details"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Inspect
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <PaginationBar meta={materialsQuery.data?.meta ?? null} onPageChange={setPage} />
          </CardContent>
        </Card>
      ) : (
        <section aria-label="Learning material results" className="space-y-4">
          <p className="text-sm text-text-secondary">{materialsQuery.data?.meta?.total ?? materials.length} {(materialsQuery.data?.meta?.total ?? materials.length) === 1 ? 'material' : 'materials'}</p>
          <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
            {materials.map((m) => {
              const fileName = m.latestVersion?.fileName ?? m.latestFileName;
              const versionNum = m.latestVersion?.versionNumber ?? m.latestVersionNumber ?? 1;
              return (
                <article key={m.id} className="flex min-w-0 flex-col rounded-md border border-border border-t-2 border-t-[#ad925e] bg-canvas-surface">
                  <div className="flex flex-1 flex-col gap-3 p-5">
                    <div className="flex items-center justify-between gap-3 text-xs font-medium text-text-secondary">
                      <span>{m.courseOffering.course.code} · Section {m.courseOffering.section}</span>
                      <Badge variant={STATUS_BADGE[m.status]}>{formatMaterialStatus(m.status)}</Badge>
                    </div>
                    <div className="flex items-start gap-3">
                      <FileTypeBadge fileName={fileName} />
                      <div className="min-w-0">
                        <h2 className="break-words font-sans text-base font-semibold leading-snug text-text-primary">
                          <button
                            type="button"
                            className="text-left hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F294A]"
                            onClick={() => openDrawer(m)}
                          >
                            {m.title}
                          </button>
                        </h2>
                        <p className="mt-1 text-xs text-text-secondary">{formatMaterialCategory(m.category)} · {formatBytes(m.latestVersion?.fileSizeBytes ?? m.totalFileSizeBytes)}</p>
                      </div>
                    </div>
                    {m.description && !isTechnicalSupportOnly && <p className="line-clamp-2 text-sm text-text-secondary">{m.description}</p>}
                    {isTechnicalSupportOnly && m.retentionUntil && <p className="text-xs text-text-secondary">
                      {new Date(m.retentionUntil) <= new Date() ? 'Retention expired' : 'Retain until'} · {formatShortDate(m.retentionUntil)}
                    </p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3">
                    <span className="text-xs text-text-secondary">v{versionNum} · {formatShortDate(m.updatedAt)}</span>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="ghost" onClick={() => openDrawer(m)}>Details</Button>
                      {m.capabilities.canDownload && m.latestVersion && !isTechnicalSupportOnly &&
                        <Button size="sm" variant="outline" onClick={() => handleDownload(m.id, m.latestVersion!.id, m.latestVersion!.fileName)}>
                          <Download className="h-3.5 w-3.5" /> Download
                        </Button>}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {(materialsQuery.data?.meta?.totalPages ?? 0) > 1 &&
            <PaginationBar meta={materialsQuery.data?.meta ?? null} onPageChange={setPage} />}
        </section>
      )}

      {/* Upload Material Modal */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-lg rounded-md">
          <DialogHeader>
            <DialogTitle>Upload Learning Material</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              uploadMutation.mutate();
            }}
            className="space-y-4"
          >
            {/* Drag-and-Drop Zone */}
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.pptx,.docx,.xlsx,.zip,.txt,.png,.jpg,.jpeg"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  if (file) {
                    setUploadFile(file);
                    if (!upTitle.trim()) {
                      setUpTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
                    }
                  }
                }}
              />

              {!uploadFile ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      setUploadFile(file);
                      if (!upTitle.trim()) {
                        setUpTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
                      }
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    'cursor-pointer border-2 border-dashed rounded-md p-6 text-center transition-colors',
                    dragActive
                      ? 'border-[#0B1F3A] bg-blue-50/40 dark:border-[#38BDF8]'
                      : 'border-slate-300 dark:border-slate-700 hover:border-[#0B1F3A] bg-slate-50/70 dark:bg-canvas'
                  )}
                >
                  <Upload className="mx-auto h-7 w-7 text-slate-400" />
                  <p className="mt-2 text-xs font-medium text-text-primary">
                    Drag and drop a file here, or{' '}
                    <span className="text-[#0B1F3A] dark:text-[#38BDF8] underline">browse</span>
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted">
                    Allowed: PDF, PPTX, DOCX, XLSX, ZIP, TXT, PNG, JPG · Max size configured by
                    portal settings
                  </p>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-md border border-slate-200 dark:border-border bg-slate-50 dark:bg-canvas p-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileTypeBadge fileName={uploadFile.name} />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-text-primary">
                        {uploadFile.name}
                      </div>
                      <div className="tabular-nums text-[11px] text-text-muted">
                        {formatBytes(uploadFile.size)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUploadFile(null)}
                    className="rounded-md p-1 text-text-muted hover:bg-slate-200/70 hover:text-text-primary"
                    title="Remove selected file"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="material-upload-offering" className="text-xs font-semibold text-text-secondary">Course Offering</label>
                <SelectInput
                  id="material-upload-offering"
                  required
                  value={upCourseOfferingId}
                  onChange={(e) => setUpCourseOfferingId(e.target.value)}
                >
                  {uploadableOfferings.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.course.code} — {o.course.title} (Sec {o.section})
                    </option>
                  ))}
                </SelectInput>
              </div>
              <div className="space-y-1">
                <label htmlFor="material-upload-category" className="text-xs font-semibold text-text-secondary">Category</label>
                <SelectInput id="material-upload-category" value={upCategory} onChange={(e) => setUpCategory(e.target.value)}>
                  {CATEGORY_OPTIONS.filter((c) => c.key !== '').map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </SelectInput>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="material-upload-title" className="text-xs font-semibold text-text-secondary">Material Title</label>
              <Input
                id="material-upload-title"
                required
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder="e.g., Unit 2: Memory Management & Virtual Memory"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="material-upload-description" className="text-xs font-semibold text-text-secondary">
                Description <span className="font-normal text-text-muted">(Optional)</span>
              </label>
              <textarea
                id="material-upload-description"
                rows={2}
                value={upDescription}
                onChange={(e) => setUpDescription(e.target.value)}
                placeholder="Brief summary for enrolled students..."
                className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24656b]/50"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3 items-end">
              <div className="space-y-1">
                <label htmlFor="material-upload-retention" className="text-xs font-semibold text-text-secondary">
                  Retention Until <span className="font-normal text-text-muted">(Optional)</span>
                </label>
                <Input
                  id="material-upload-retention"
                  type="date"
                  value={upRetentionUntil}
                  onChange={(e) => setUpRetentionUntil(e.target.value)}
                />
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-border bg-canvas px-3 py-2 text-xs font-medium text-text-primary cursor-pointer">
                <input
                  type="checkbox"
                  checked={upPublish}
                  onChange={(e) => setUpPublish(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0B1F3A] focus:ring-[#0B1F3A]"
                />
                <span>Publish immediately to students</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!uploadFile || uploadMutation.isPending}
                className="bg-[#174650] hover:bg-[#103841] text-white"
              >
                {uploadMutation.isPending ? 'Uploading...' : 'Upload Material'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Version Timeline Slide-Over Drawer */}
      {selectedId && (
        <Dialog open onOpenChange={(open) => { if (!open) setSelectedId(null); }}>
          <DialogContent className="material-record max-w-3xl overflow-hidden p-0 flex flex-col">
            <DialogTitle className="sr-only">Material details</DialogTitle>
            {/* Sticky Drawer Header */}
            <div className="border-b border-border pl-6 pr-14 py-5 space-y-3 bg-canvas-subtle">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {detail ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        <Badge variant="navy" className="font-mono">
                          {detail.courseOffering.course.code} · Sec {detail.courseOffering.section}
                        </Badge>
                        <Badge variant={STATUS_BADGE[detail.status]}>
                          {formatMaterialStatus(detail.status)}
                        </Badge>
                        <span className="text-[11px] text-text-muted">
                          {formatMaterialCategory(detail.category)}
                        </span>
                      </div>
                      <h2 className="text-xl font-semibold text-text-primary leading-snug">
                        {detail.title}
                      </h2>
                    </>
                  ) : (
                    <div className="h-10 w-60 animate-pulse rounded bg-canvas-subtle" />
                  )}
                </div>

              </div>

              {/* Contextual Action Bar */}
              {detail && detail.status !== 'ARCHIVED' && (
                <div className="flex flex-wrap items-center gap-2">
                  {detail.capabilities.canPublish && (
                    <Button
                      size="sm"
                      variant={detail.status === 'PUBLISHED' ? 'outline' : 'default'}
                      disabled={publishMutation.isPending}
                      onClick={() =>
                        publishMutation.mutate({
                          id: detail.id,
                          publish: detail.status !== 'PUBLISHED',
                        })
                      }
                    >
                      {detail.status === 'PUBLISHED' ? (
                        <>
                          <GlobeLock className="h-3.5 w-3.5" />
                          Unpublish
                        </>
                      ) : (
                        <>
                          <Globe className="h-3.5 w-3.5" />
                          Publish
                        </>
                      )}
                    </Button>
                  )}

                  {detail.capabilities.canUploadVersion && (
                    <Button
                      size="sm"
                      variant={drawerPanel === 'version' ? 'secondary' : 'outline'}
                      onClick={() =>
                        setDrawerPanel((p) => (p === 'version' ? 'none' : 'version'))
                      }
                    >
                      <Upload className="h-3.5 w-3.5" />
                      New Version
                    </Button>
                  )}

                  {detail.capabilities.canEdit && (
                    <Button
                      size="sm"
                      variant={drawerPanel === 'edit' ? 'secondary' : 'outline'}
                      onClick={() => startEditPanel(detail)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                  )}

                  {(detail.capabilities.canArchiveAcademic ||
                    detail.capabilities.canArchiveRetention) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-[#BE123C] hover:text-[#BE123C] hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      onClick={() =>
                        setDrawerPanel((p) => (p === 'archive' ? 'none' : 'archive'))
                      }
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Archive
                    </Button>
                  )}
                </div>
              )}
            </div>

            {/* Scrollable Drawer Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {detailQuery.isLoading ? (
                <TableSkeleton rows={4} cols={2} />
              ) : detailQuery.isError ? (
                <QueryErrorState
                  error={detailQuery.error}
                  onRetry={() => void detailQuery.refetch()}
                />
              ) : !detail ? (
                <div className="text-sm text-[#BE123C]">Unable to load material details.</div>
              ) : (
                <>
                  {detail.description && !detail.technicalSupportOnly && (
                    <p className="text-xs text-text-secondary leading-relaxed">
                      {detail.description}
                    </p>
                  )}

                  {/* Collapsible: Upload New Version */}
                  {drawerPanel === 'version' && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        versionMutation.mutate();
                      }}
                      className="rounded-md border border-slate-200 dark:border-border bg-slate-50/70 dark:bg-canvas p-4 space-y-3"
                    >
                      <div className="text-xs font-semibold text-text-primary">
                        Upload New Version (v{detail.versionCount + 1})
                      </div>
                      <input
                        type="file"
                        required
                        accept=".pdf,.pptx,.docx,.xlsx,.zip,.txt,.png,.jpg,.jpeg"
                        onChange={(e) => setVerFile(e.target.files?.[0] ?? null)}
                        className="block w-full text-xs text-text-secondary file:mr-3 file:rounded-md file:border file:border-border file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium"
                      />
                      <Input
                        value={verNotes}
                        onChange={(e) => setVerNotes(e.target.value)}
                        placeholder="Change notes (e.g., Fixed diagram on slide 14)"
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDrawerPanel('none')}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={!verFile || versionMutation.isPending}
                          className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
                        >
                          {versionMutation.isPending ? 'Uploading...' : 'Save Version'}
                        </Button>
                      </div>
                    </form>
                  )}

                  {/* Collapsible: Edit Details */}
                  {drawerPanel === 'edit' && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        editMutation.mutate();
                      }}
                      className="rounded-md border border-slate-200 dark:border-border bg-slate-50/70 dark:bg-canvas p-4 space-y-3"
                    >
                      <div className="text-xs font-semibold text-text-primary">
                        Edit Material Details
                      </div>
                      <Input
                        required
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="Title"
                      />
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <SelectInput
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value)}
                        >
                          {CATEGORY_OPTIONS.filter((c) => c.key !== '').map((c) => (
                            <option key={c.key} value={c.key}>
                              {c.label}
                            </option>
                          ))}
                        </SelectInput>
                        <Input
                          type="date"
                          value={editRetention}
                          onChange={(e) => setEditRetention(e.target.value)}
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        placeholder="Description"
                        className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 text-xs text-text-primary"
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDrawerPanel('none')}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={editMutation.isPending}
                          className="bg-[#0B1F3A] text-white dark:bg-sky-300 dark:text-slate-950 dark:hover:bg-sky-200"
                        >
                          Save Details
                        </Button>
                      </div>
                    </form>
                  )}

                  {/* Collapsible: Archive Confirmation */}
                  {drawerPanel === 'archive' && (
                    <div className="rounded-md border border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30 p-4 space-y-3">
                      <div className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                        Archive Material
                      </div>
                      <p className="text-xs text-rose-700 dark:text-rose-300">
                        Archiving moves this material to read-only historical retention status.
                      </p>
                      {!detail.capabilities.canArchiveAcademic &&
                        detail.capabilities.canArchiveRetention && (
                          <Input
                            value={archiveReason}
                            onChange={(e) => setArchiveReason(e.target.value)}
                            placeholder="Retention policy reason (required if not expired)"
                            className="bg-canvas-surface"
                          />
                        )}
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setDrawerPanel('none')}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={archiveMutation.isPending}
                          onClick={() =>
                            archiveMutation.mutate({
                              id: detail.id,
                              retentionAction: !detail.capabilities.canArchiveAcademic,
                              reason: archiveReason.trim() || undefined,
                            })
                          }
                        >
                          Confirm Archive
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Metadata Summary */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-md border border-border bg-canvas p-3.5 text-xs">
                    <div>
                      <div className="text-[11px] text-text-muted">Versions</div>
                      <div className="tabular-nums font-semibold mt-0.5 tabular-nums">
                        {detail.versionCount} ({formatBytes(detail.totalFileSizeBytes)})
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-text-muted">Retention Policy</div>
                      <div className="tabular-nums mt-0.5">
                        {detail.retentionUntil
                          ? new Date(detail.retentionUntil).toLocaleDateString('en-IN')
                          : 'End of Academic Term'}
                      </div>
                    </div>
                  </div>

                  {/* Version History Vertical Timeline */}
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted mb-4">
                      Version History
                    </h3>

                    <div className="border-l-2 border-slate-200 dark:border-slate-700 ml-3 pl-5 space-y-5">
                      {(detail.versions ?? []).map((v, idx) => {
                        const isLatest = idx === 0;
                        return (
                          <div key={v.id} className="relative">
                            {/* Timeline Dot */}
                            <span
                              className={cn(
                                'absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-white dark:ring-canvas-surface',
                                isLatest ? 'bg-[#0B1F3A] dark:bg-[#38BDF8]' : 'bg-slate-300 dark:bg-slate-600'
                              )}
                            />

                            <div className="rounded-md border border-border bg-canvas-surface p-3.5 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 rounded-md px-2 py-0.5 tabular-nums text-xs font-semibold',
                                      isLatest
                                        ? 'bg-[#0B1F3A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                                        : 'bg-canvas-subtle text-text-secondary'
                                    )}
                                  >
                                    v{v.versionNumber}
                                    {isLatest && ' · Latest'}
                                  </span>
                                  <span className="tabular-nums text-[11px] text-text-muted tabular-nums">
                                    {formatBytes(v.fileSizeBytes)}
                                  </span>
                                </div>

                                {detail.capabilities.canDownload && !detail.technicalSupportOnly && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleDownload(detail.id, v.id, v.fileName)}
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                    Download
                                  </Button>
                                )}
                              </div>

                              <div
                                className="text-sm font-medium text-text-primary break-all"
                                title={
                                  v.checksumSha256
                                    ? `${v.fileName} (SHA-256: ${v.checksumSha256})`
                                    : v.fileName
                                }
                              >
                                {v.fileName}
                              </div>

                              {v.changeNotes && (
                                <p className="text-xs text-text-secondary">{v.changeNotes}</p>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-text-muted">
                                <span className="inline-flex items-center gap-1">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                  {v.uploadedBy?.fullName ?? 'Course Faculty'}
                                </span>
                                <span className="tabular-nums">
                                  {formatTimestamp(v.createdAt)}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
