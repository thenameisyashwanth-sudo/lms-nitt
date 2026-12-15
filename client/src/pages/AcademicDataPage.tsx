import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Building2,
  Calendar,
  Edit2,
  GraduationCap,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { PaginationBar, TableSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest, fetchAllPages } from '@/lib/api';
import {
  AcademicYear,
  Course,
  CourseOffering,
  Department,
  Enrolment,
  Programme,
  ProgrammeLevel,
  Semester,
} from '@/types/lms';

interface DirectoryFacultyOption {
  id: string;
  designation: string;
  user: { id: string; fullName: string };
  department: { id: string; code: string; name: string };
}

type TabKey = 'departments' | 'programmes' | 'terms' | 'catalogue' | 'courses' | 'enrolments';

export function AcademicDataPage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<TabKey>('departments');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  // Permissions
  const canCreateDept = hasPermission('department:create');
  const canEditDept = hasPermission('department:edit');
  const canDeleteDept = hasPermission('department:delete');

  const canCreateProg = hasPermission('programme:create');
  const canEditProg = hasPermission('programme:edit');
  const canDeleteProg = hasPermission('programme:delete');

  const canManageYears = hasPermission('academic_year:create');
  const canEditYears = hasPermission('academic_year:edit');
  const canManageSemesters = hasPermission('semester:create');
  const canEditSemesters = hasPermission('semester:edit');
  const canManageCourses = hasPermission('course:create');
  const canEditCourses = hasPermission('course:edit');
  const canCreateOfferings = hasPermission('course_offering:create');
  const canEditOfferings = hasPermission('course_offering:edit');
  const canCreateEnrolments = hasPermission('enrolment:create');
  const canEditEnrolments = hasPermission('enrolment:edit');

  // Shared lookup lists (paginated to fetch complete authorized sets)
  const departmentsLookupQuery = useQuery({
    queryKey: ['departments-lookup'],
    queryFn: () => fetchAllPages<Department>('/departments'),
  });

  const yearsLookupQuery = useQuery({
    queryKey: ['years-lookup'],
    queryFn: () => fetchAllPages<AcademicYear>('/academic-years'),
  });

  const semestersLookupQuery = useQuery({
    queryKey: ['semesters-lookup'],
    queryFn: () => fetchAllPages<Semester>('/semesters'),
  });

  const coursesLookupQuery = useQuery({
    queryKey: ['courses-lookup'],
    queryFn: () => fetchAllPages<Course>('/courses'),
  });
  const [catalogueFilters, setCatalogueFilters] = useState({ departmentId: '', programmeId: '', curriculumYear: '', category: '', semester: '' });
  const catalogueParams = new URLSearchParams({ page: String(page), limit: '20', search });
  for (const [key,value] of Object.entries(catalogueFilters)) {
    if (value) catalogueParams.set(key,value);
  }
  const catalogue = useQuery({
    queryKey: ['course-catalogue', catalogueParams.toString()],
    enabled: tab === 'catalogue',
    queryFn: () => apiRequest<Course[]>('/courses?' + catalogueParams),
  });
  const programmeOptions = useQuery({
    queryKey: ['catalogue-programmes'], enabled: tab === 'catalogue',
    queryFn: () => fetchAllPages<Programme>('/programmes'),
  });

  const offeringsLookupQuery = useQuery({
    queryKey: ['offerings-lookup'],
    enabled: tab === 'enrolments' && canCreateEnrolments,
    queryFn: () => fetchAllPages<CourseOffering>('/course-offerings'),
  });

  const studentsLookupQuery = useQuery({
    queryKey: ['students-lookup'],
    enabled: tab === 'enrolments' && canCreateEnrolments,
    queryFn: () =>
      fetchAllPages<{ id: string; rollNumber: string; user: { fullName: string; email: string } }>(
        '/directory/students'
      ),
  });
  const allDepts = departmentsLookupQuery.data;
  const allYears = yearsLookupQuery.data;
  const allSemesters = semestersLookupQuery.data;
  const allCoursesLookup = coursesLookupQuery.data;
  const allOfferings = offeringsLookupQuery.data;
  const allStudents = studentsLookupQuery.data;
  const lookupQueries =
    tab === 'programmes'
      ? [departmentsLookupQuery]
      : tab === 'terms'
        ? [yearsLookupQuery]
        : tab === 'courses'
          ? [departmentsLookupQuery, coursesLookupQuery, semestersLookupQuery]
          : tab === 'enrolments' && canCreateEnrolments
            ? [offeringsLookupQuery, studentsLookupQuery]
            : [];
  const lookupErrorQuery = lookupQueries.find((query) => query.isError);
  const lookupIsLoading = lookupQueries.some((query) => query.isLoading);

  const { data: allFaculty } = useQuery({
    queryKey: ['faculty-lookup-academic'],
    enabled: tab === 'courses' && (canCreateOfferings || canEditOfferings),
    queryFn: () => fetchAllPages<DirectoryFacultyOption>('/directory/faculty'),
  });

  // Tab Queries
  const deptQuery = useQuery({
    queryKey: ['departments', page, search],
    enabled: tab === 'departments',
    queryFn: async () =>
      apiRequest<Department[]>(
        `/departments?page=${page}&limit=20&search=${encodeURIComponent(search)}`
      ),
  });

  const progQuery = useQuery({
    queryKey: ['programmes', page, search],
    enabled: tab === 'programmes',
    queryFn: async () =>
      apiRequest<Programme[]>(
        `/programmes?page=${page}&limit=20&search=${encodeURIComponent(search)}`
      ),
  });

  const semQuery = useQuery({
    queryKey: ['semesters', page, search],
    enabled: tab === 'terms',
    queryFn: async () =>
      apiRequest<Semester[]>(
        `/semesters?page=${page}&limit=20&search=${encodeURIComponent(search)}`
      ),
  });

  const offeringsQuery = useQuery({
    queryKey: ['course-offerings', page, search],
    enabled: tab === 'courses',
    queryFn: async () =>
      apiRequest<CourseOffering[]>(
        `/course-offerings?page=${page}&limit=20&search=${encodeURIComponent(search)}`
      ),
  });

  const enrolmentsQuery = useQuery({
    queryKey: ['enrolments', page, search],
    enabled: tab === 'enrolments',
    queryFn: async () =>
      apiRequest<Enrolment[]>(
        `/enrolments?page=${page}&limit=20&search=${encodeURIComponent(search)}`
      ),
  });

  // Modals State
  const [deptModal, setDeptModal] = useState<{ open: boolean; editing: Department | null }>({
    open: false,
    editing: null,
  });
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');

  const [progModal, setProgModal] = useState<{ open: boolean; editing: Programme | null }>({
    open: false,
    editing: null,
  });
  const [progCode, setProgCode] = useState('');
  const [progName, setProgName] = useState('');
  const [progLevel, setProgLevel] = useState<ProgrammeLevel>('UG');
  const [progDuration, setProgDuration] = useState('4');
  const [progDeptId, setProgDeptId] = useState('');

  const [yearModal, setYearModal] = useState<{ open: boolean; editing: AcademicYear | null }>({
    open: false,
    editing: null,
  });
  const [yearLabel, setYearLabel] = useState('');
  const [yearStart, setYearStart] = useState('2026-07-01');
  const [yearEnd, setYearEnd] = useState('2027-06-30');
  const [yearIsCurrent, setYearIsCurrent] = useState(false);

  const [semModal, setSemModal] = useState<{ open: boolean; editing: Semester | null }>({
    open: false,
    editing: null,
  });
  const [semYearId, setSemYearId] = useState('');
  const [semName, setSemName] = useState('');
  const [semTerm, setSemTerm] = useState('1');
  const [semStart, setSemStart] = useState('2027-01-05');
  const [semEnd, setSemEnd] = useState('2027-05-15');
  const [semIsActive, setSemIsActive] = useState(false);

  const [courseModal, setCourseModal] = useState<{ open: boolean; editing: Course | null }>({
    open: false,
    editing: null,
  });
  const [courseCode, setCourseCode] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [courseCredits, setCourseCredits] = useState('4');
  const [courseDeptId, setCourseDeptId] = useState('');

  const [offeringModal, setOfferingModal] = useState<{
    open: boolean;
    editing: CourseOffering | null;
  }>({ open: false, editing: null });
  const [offCourseId, setOffCourseId] = useState('');
  const [offCourseSearch, setOffCourseSearch] = useState('');
  const [offDepartment, setOffDepartment] = useState('');
  const {data: courseOptions, isLoading: findingCourses, isError: lookupFailed, refetch: retryLookup} = useQuery({
    queryKey: ['courses-lookup', offDepartment, offCourseSearch],
    enabled: offeringModal.open && !offeringModal.editing,
    queryFn: async () => (await apiRequest<Course[]>('/courses?' + new URLSearchParams({
      limit: '40', search: offCourseSearch, departmentId: offDepartment,
    }))).data,
  });

  const [offSemId, setOffSemId] = useState('');
  const [offSection, setOffSection] = useState('A');
  const [offBatch, setOffBatch] = useState('');
  const [offFacultyIds, setOffFacultyIds] = useState<string[]>([]);

  const [enrolModalOpen, setEnrolModalOpen] = useState(false);
  const [enrolStudentId, setEnrolStudentId] = useState('');
  const [enrolOfferingId, setEnrolOfferingId] = useState('');

  const [bulkEnrolOpen, setBulkEnrolOpen] = useState(false);
  const [bulkOfferingId, setBulkOfferingId] = useState('');
  const [bulkRollText, setBulkRollText] = useState('');

  const [confirmDelete, setConfirmDelete] = useState<{
    open: boolean;
    type: 'department' | 'programme';
    id: string;
    label: string;
  } | null>(null);

  const handleMutationError = (err: unknown) => {
    toast('Operation failed', {
      description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      variant: 'error',
    });
  };

  // Mutations
  const saveDept = useMutation({
    mutationFn: async () => {
      if (deptModal.editing) {
        return apiRequest(`/departments/${deptModal.editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ code: deptCode, name: deptName }),
        });
      }
      return apiRequest('/departments', {
        method: 'POST',
        body: JSON.stringify({ code: deptCode, name: deptName }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['departments'] });
      qc.invalidateQueries({ queryKey: ['departments-lookup'] });
      setDeptModal({ open: false, editing: null });
      toast('Department saved', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const deleteDept = useMutation({
    mutationFn: async (id: string) => apiRequest(`/departments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['departments'] });
      qc.invalidateQueries({ queryKey: ['departments-lookup'] });
      setConfirmDelete(null);
      toast('Department deleted', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const saveProg = useMutation({
    mutationFn: async () => {
      const body = {
        code: progCode,
        name: progName,
        level: progLevel,
        durationYears: Number(progDuration),
        departmentId: progDeptId,
      };
      if (progModal.editing) {
        return apiRequest(`/programmes/${progModal.editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      }
      return apiRequest('/programmes', { method: 'POST', body: JSON.stringify(body) });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['programmes'] });
      setProgModal({ open: false, editing: null });
      toast('Programme saved', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const deleteProg = useMutation({
    mutationFn: async (id: string) => apiRequest(`/programmes/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['programmes'] });
      setConfirmDelete(null);
      toast('Programme deleted', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const saveAcademicYear = useMutation({
    mutationFn: async () => {
      const payload = {
        label: yearLabel.trim(),
        startDate: yearStart,
        endDate: yearEnd,
        isCurrent: yearIsCurrent,
      };
      if (yearModal.editing) {
        return apiRequest(`/academic-years/${yearModal.editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest('/academic-years', { method: 'POST', body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['years-lookup'] });
      qc.invalidateQueries({ queryKey: ['semesters'] });
      setYearModal({ open: false, editing: null });
      toast('Academic year saved', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const saveSemester = useMutation({
    mutationFn: async () => {
      if (semModal.editing) {
        return apiRequest(`/semesters/${semModal.editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: semName,
            termNumber: Number(semTerm),
            startDate: semStart,
            endDate: semEnd,
            isActive: semIsActive,
          }),
        });
      }
      return apiRequest('/semesters', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: semYearId,
          name: semName,
          termNumber: Number(semTerm),
          startDate: semStart,
          endDate: semEnd,
          isActive: semIsActive,
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['semesters'] });
      qc.invalidateQueries({ queryKey: ['semesters-lookup'] });
      setSemModal({ open: false, editing: null });
      toast('Semester saved', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const activateSemester = useMutation({
    mutationFn: async (id: string) =>
      apiRequest(`/semesters/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: true }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['semesters'] });
      qc.invalidateQueries({ queryKey: ['semesters-lookup'] });
      toast('Active semester updated', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const saveCourse = useMutation({
    mutationFn: async () => {
      const payload = {
        code: courseCode,
        title: courseTitle,
        credits: Number(courseCredits),
        departmentId: courseDeptId,
      };
      if (courseModal.editing) {
        return apiRequest(`/courses/${courseModal.editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest('/courses', { method: 'POST', body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['course-catalogue'] });
      qc.invalidateQueries({ queryKey: ['courses-lookup'] });
      qc.invalidateQueries({ queryKey: ['course-offerings'] });
      setCourseModal({ open: false, editing: null });
      toast('Course saved', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const saveOffering = useMutation({
    mutationFn: async () => {
      if (offeringModal.editing) {
        return apiRequest(`/course-offerings/${offeringModal.editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            section: offSection,
            batchLabel: offBatch || null,
            facultyIds: offFacultyIds,
          }),
        });
      }
      return apiRequest('/course-offerings', {
        method: 'POST',
        body: JSON.stringify({
          courseId: offCourseId,
          semesterId: offSemId,
          section: offSection,
          batchLabel: offBatch || null,
          facultyIds: offFacultyIds,
        }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['course-offerings'] });
      qc.invalidateQueries({ queryKey: ['offerings-lookup'] });
      setOfferingModal({ open: false, editing: null });
      toast('Course offering saved', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const toggleEnrolmentStatus = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/enrolments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ['enrolments'] });
      toast(vars.isActive ? 'Enrolment reactivated' : 'Student dropped from offering', {
        variant: 'success',
      });
    },
    onError: handleMutationError,
  });

  const createEnrolment = useMutation({
    mutationFn: async () =>
      apiRequest('/enrolments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: enrolStudentId,
          courseOfferingId: enrolOfferingId,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enrolments'] });
      setEnrolModalOpen(false);
      toast('Student enrolled', { variant: 'success' });
    },
    onError: handleMutationError,
  });

  const bulkEnrol = useMutation({
    mutationFn: async () => {
      const rolls = bulkRollText
        .split(/[\n,;]+/)
        .map((r) => r.trim())
        .filter((r) => r && !/^roll/i.test(r));
      return apiRequest<{
        createdCount: number;
        reactivatedCount: number;
        skippedCount: number;
        notFoundRolls: string[];
      }>('/enrolments/bulk', {
        method: 'POST',
        body: JSON.stringify({
          courseOfferingId: bulkOfferingId,
          rollNumbers: rolls,
        }),
      });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['enrolments'] });
      setBulkEnrolOpen(false);
      setBulkRollText('');
      const d = res.data;
      toast('Bulk enrolment processed', {
        description: `Added ${d.createdCount}, reactivated ${d.reactivatedCount}, skipped ${d.skippedCount}${
          d.notFoundRolls.length ? `, missing: ${d.notFoundRolls.join(', ')}` : ''
        }`,
        variant: 'success',
      });
    },
    onError: handleMutationError,
  });

  const switchTab = (next: TabKey) => {
    setTab(next);
    setPage(1);
    setSearch('');
  };

  return (
    <div className="module-layout space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="workspace-title">Academics</h1>
          <p className="text-sm text-text-secondary mt-0.5">
            Browse department, programme, semester, course, and enrolment records.
          </p>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="module-switcher flex flex-wrap gap-1.5 border-b border-border pb-2">
        {[
          { key: 'departments' as const, label: 'Departments', icon: Building2 },
          { key: 'programmes' as const, label: 'Programmes', icon: GraduationCap },
          { key: 'terms' as const, label: 'Years & Semesters', icon: Calendar },
          { key: 'catalogue' as const, label: 'Course catalogue', icon: BookOpen },
          { key: 'courses' as const, label: 'Course offerings', icon: BookOpen },
          { key: 'enrolments' as const, label: 'Enrolments', icon: UserPlus },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              onClick={() => switchTab(item.key)}
              className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#0F294A] text-white dark:bg-[#38BDF8] dark:text-[#0B1120]'
                  : 'text-text-secondary hover:bg-canvas-subtle hover:text-text-primary'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {lookupErrorQuery ? (
        <QueryErrorState
          title="Lookup data unavailable"
          error={lookupErrorQuery.error}
          onRetry={() => {
            void Promise.all(lookupQueries.map((query) => query.refetch()));
          }}
        />
      ) : lookupIsLoading ? (
        <div role="status" className="rounded-md border border-border px-4 py-3 text-sm text-text-secondary">
          Loading lookup data…
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-text-muted" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                aria-label={tab === 'catalogue' ? 'Search catalogue' : `Filter ${tab}`}
                placeholder={tab === 'catalogue' ? 'Search by course code or title' : `Filter ${tab}…`}
                className="pl-8"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {tab === 'departments' && canCreateDept && (
                <Button
                  size="sm"
                  onClick={() => {
                    setDeptCode('');
                    setDeptName('');
                    setDeptModal({ open: true, editing: null });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Department
                </Button>
              )}

              {tab === 'programmes' && canCreateProg && (
                <Button
                  size="sm"
                  disabled={departmentsLookupQuery.isLoading || departmentsLookupQuery.isError || !allDepts?.length}
                  onClick={() => {
                    setProgCode('');
                    setProgName('');
                    setProgLevel('UG');
                    setProgDuration('4');
                    setProgDeptId(allDepts?.[0]?.id ?? '');
                    setProgModal({ open: true, editing: null });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Programme
                </Button>
              )}

              {tab === 'terms' && (canManageYears || canManageSemesters) && (
                <>
                  {canManageYears && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setYearLabel('');
                        setYearStart('2027-07-01');
                        setYearEnd('2028-06-30');
                        setYearIsCurrent(false);
                        setYearModal({ open: true, editing: null });
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Academic Year
                    </Button>
                  )}
                  {canManageSemesters && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setSemYearId(allYears?.[0]?.id ?? '');
                        setSemName('');
                        setSemTerm('2');
                        setSemStart('2027-01-05');
                        setSemEnd('2027-05-15');
                        setSemIsActive(false);
                        setSemModal({ open: true, editing: null });
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Semester
                    </Button>
                  )}
                </>
              )}

              {tab === 'courses' && canManageCourses && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={departmentsLookupQuery.isLoading || departmentsLookupQuery.isError || !allDepts?.length}
                  onClick={() => {
                    setCourseCode('');
                    setCourseTitle('');
                    setCourseCredits('4');
                    setCourseDeptId(allDepts?.[0]?.id ?? '');
                    setCourseModal({ open: true, editing: null });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Course
                </Button>
              )}

              {tab === 'courses' && canCreateOfferings && (
                <Button
                  size="sm"
                  disabled={
                    coursesLookupQuery.isLoading ||
                    coursesLookupQuery.isError ||
                    semestersLookupQuery.isLoading ||
                    semestersLookupQuery.isError ||
                    !allCoursesLookup?.length ||
                    !allSemesters?.length
                  }
                  onClick={() => {
                    setOffCourseId('');
                    setOffCourseSearch('');
                    setOffDepartment('');
                    setOffSemId(allSemesters?.[0]?.id ?? '');
                    setOffSection('A');
                    setOffBatch('');
                    setOffFacultyIds([]);
                    setOfferingModal({ open: true, editing: null });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Offering
                </Button>
              )}

              {tab === 'enrolments' && canCreateEnrolments && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={offeringsLookupQuery.isLoading || offeringsLookupQuery.isError || !allOfferings?.length}
                    onClick={() => {
                      setBulkOfferingId(allOfferings?.[0]?.id ?? '');
                      setBulkRollText('');
                      setBulkEnrolOpen(true);
                    }}
                  >
                    Bulk Import CSV
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      offeringsLookupQuery.isLoading ||
                      offeringsLookupQuery.isError ||
                      studentsLookupQuery.isLoading ||
                      studentsLookupQuery.isError ||
                      !allOfferings?.length ||
                      !allStudents?.length
                    }
                    onClick={() => {
                      setEnrolStudentId(allStudents?.[0]?.id ?? '');
                      setEnrolOfferingId(allOfferings?.[0]?.id ?? '');
                      setEnrolModalOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Enrol Student
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {/* DEPARTMENTS TABLE */}
          {tab === 'departments' && (
            <>
              {deptQuery.isLoading ? (
                <TableSkeleton rows={4} cols={4} />
              ) : deptQuery.isError ? (
                <QueryErrorState
                  error={deptQuery.error}
                  onRetry={() => void deptQuery.refetch()}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        <th className="px-5 py-3">Code</th>
                        <th className="px-5 py-3">Department Name</th>
                        <th className="px-5 py-3">Programmes / Courses</th>
                        <th className="px-5 py-3">Status</th>
                        {(canEditDept || canDeleteDept) && (
                          <th className="px-5 py-3 text-right">Actions</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {deptQuery.data?.data.map((d) => (
                        <tr key={d.id} className="h-12 hover:bg-canvas-subtle/50">
                          <td className="px-5 tabular-nums font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {d.code}
                          </td>
                          <td className="px-5 font-medium">{d.name}</td>
                          <td className="px-5 tabular-nums text-xs text-text-secondary">
                            {d._count?.programmes ?? 0} progs · {d._count?.courses ?? 0} courses
                            {d._count?.students !== undefined
                              ? ` · ${d._count.students} students · ${d._count.faculty} faculty`
                              : ''}
                          </td>
                          <td className="px-5">
                            <Badge variant={d.isActive ? 'success' : 'danger'}>
                              {d.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </td>
                          {(canEditDept || canDeleteDept) && (
                            <td className="px-5 text-right space-x-1.5 whitespace-nowrap">
                              {canEditDept && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setDeptCode(d.code);
                                    setDeptName(d.name);
                                    setDeptModal({ open: true, editing: d });
                                  }}
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              {canDeleteDept && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-[#BE123C]"
                                  onClick={() =>
                                    setConfirmDelete({
                                      open: true,
                                      type: 'department',
                                      id: d.id,
                                      label: `${d.code} — ${d.name}`,
                                    })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                      {!deptQuery.data?.data.length && (
                        <tr><td colSpan={canEditDept || canDeleteDept ? 5 : 4} className="px-5 py-10 text-center text-sm text-text-muted">No departments match this search.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <PaginationBar meta={deptQuery.data?.meta ?? null} onPageChange={setPage} />
            </>
          )}

          {/* PROGRAMMES TABLE */}
          {tab === 'programmes' && (
            <>
              {progQuery.isLoading ? (
                <TableSkeleton rows={4} cols={5} />
              ) : progQuery.isError ? (
                <QueryErrorState
                  error={progQuery.error}
                  onRetry={() => void progQuery.refetch()}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        <th className="px-5 py-3">Code</th>
                        <th className="px-5 py-3">Programme</th>
                        <th className="px-5 py-3">Level</th>
                        <th className="px-5 py-3">Duration</th>
                        <th className="px-5 py-3">Department</th>
                        {(canEditProg || canDeleteProg) && (
                          <th className="px-5 py-3 text-right">Actions</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {progQuery.data?.data.map((p) => (
                        <tr key={p.id} className="h-12 hover:bg-canvas-subtle/50">
                          <td className="px-5 tabular-nums font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                            {p.code}
                          </td>
                          <td className="px-5 font-medium">{p.name}</td>
                          <td className="px-5">
                            <Badge variant="navy">{p.level}</Badge>
                          </td>
                          <td className="px-5 tabular-nums text-xs">{p.durationYears} yrs</td>
                          <td className="px-5 tabular-nums text-xs">{p.department?.code ?? '—'}</td>
                          {(canEditProg || canDeleteProg) && (
                            <td className="px-5 text-right space-x-1.5 whitespace-nowrap">
                              {canEditProg && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setProgCode(p.code);
                                    setProgName(p.name);
                                    setProgLevel(p.level);
                                    setProgDuration(String(p.durationYears));
                                    setProgDeptId(p.departmentId);
                                    setProgModal({ open: true, editing: p });
                                  }}
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                              {canDeleteProg && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-[#BE123C]"
                                  onClick={() =>
                                    setConfirmDelete({
                                      open: true,
                                      type: 'programme',
                                      id: p.id,
                                      label: `${p.code} — ${p.name}`,
                                    })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                      {!progQuery.data?.data.length && (
                        <tr><td colSpan={canEditProg || canDeleteProg ? 6 : 5} className="px-5 py-10 text-center text-sm text-text-muted">No programmes match this search.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <PaginationBar meta={progQuery.data?.meta ?? null} onPageChange={setPage} />
            </>
          )}

          {/* SEMESTERS TABLE */}
          {tab === 'terms' && (
            <>
              {allYears && allYears.length > 0 && (
                <div className="border-b border-border bg-canvas/40 px-5 py-3 flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-semibold text-text-secondary">Academic Years:</span>
                  {allYears.map((y) => (
                    <span
                      key={y.id}
                      className="inline-flex items-center gap-2 rounded-md border border-border bg-canvas-surface px-2.5 py-1 text-xs"
                    >
                      <span className="font-mono font-medium">{y.label}</span>
                      {y.isCurrent && <Badge variant="success">Current</Badge>}
                      {canEditYears && (
                        <button
                          type="button"
                          onClick={() => {
                            setYearLabel(y.label);
                            setYearStart(y.startDate.slice(0, 10));
                            setYearEnd(y.endDate.slice(0, 10));
                            setYearIsCurrent(y.isCurrent);
                            setYearModal({ open: true, editing: y });
                          }}
                          className="text-text-muted hover:text-text-primary underline"
                        >
                          Edit
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
              {semQuery.isLoading ? (
                <TableSkeleton rows={4} cols={4} />
              ) : semQuery.isError ? (
                <QueryErrorState
                  error={semQuery.error}
                  onRetry={() => void semQuery.refetch()}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        <th className="px-5 py-3">Semester</th>
                        <th className="px-5 py-3">Academic Year</th>
                        <th className="px-5 py-3">Term #</th>
                        <th className="px-5 py-3">Dates</th>
                        <th className="px-5 py-3">Status</th>
                        {canEditSemesters && <th className="px-5 py-3 text-right">Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {semQuery.data?.data.map((s) => (
                        <tr key={s.id} className="h-12 hover:bg-canvas-subtle/50">
                          <td className="px-5 font-semibold">{s.name}</td>
                          <td className="px-5 tabular-nums text-xs">{s.academicYear?.label ?? '—'}</td>
                          <td className="px-5 tabular-nums text-xs">Term {s.termNumber}</td>
                          <td className="px-5 tabular-nums text-xs text-text-secondary">
                            {s.startDate.slice(0, 10)} → {s.endDate.slice(0, 10)}
                          </td>
                          <td className="px-5">
                            <Badge variant={s.isActive ? 'success' : 'default'}>
                              {s.isActive ? 'Active Semester' : 'Archived'}
                            </Badge>
                          </td>
                          {canEditSemesters && (
                            <td className="px-5 text-right whitespace-nowrap space-x-1.5">
                              {!s.isActive && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={activateSemester.isPending}
                                  onClick={() => activateSemester.mutate(s.id)}
                                >
                                  Set Active
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setSemYearId(s.academicYearId);
                                  setSemName(s.name);
                                  setSemTerm(String(s.termNumber));
                                  setSemStart(s.startDate.slice(0, 10));
                                  setSemEnd(s.endDate.slice(0, 10));
                                  setSemIsActive(s.isActive);
                                  setSemModal({ open: true, editing: s });
                                }}
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </Button>
                            </td>
                          )}
                        </tr>
                      ))}
                      {!semQuery.data?.data.length && (
                        <tr><td colSpan={5} className="px-5 py-10 text-center text-sm text-text-muted">No semesters match this search.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <PaginationBar meta={semQuery.data?.meta ?? null} onPageChange={setPage} />
            </>
          )}

          {/* COURSES & OFFERINGS TABLE */}
          {tab === 'catalogue' && (
            <>
              <div className="grid gap-3 border-b border-border bg-canvas p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[1.6fr_1.2fr_1fr_1fr_1fr]">
                {([
                  ['departmentId','Host department', (allDepts ?? []).map(d => [d.id,d.name])],
                  ['programmeId','Programme', (programmeOptions.data ?? []).map(p => [p.id,p.code])],
                  ['curriculumYear','Curriculum year', [['2025','2025']]],
                  ['category','Category', 'GIR PC PE OE ELR MI HO OC BS_AE PAECC SEC'.split(' ').map(c => [c,c])],
                  ['semester','Semester', Array.from({length:10},(_,i) => [String(i+1),String(i+1)])],
                ] as const).map(([key,label,options]) => (
                  <label key={key} className="grid min-w-0 gap-1.5 text-xs font-semibold text-text-secondary">{label}
                    <SelectInput value={catalogueFilters[key]} onChange={e => {
                      setCatalogueFilters(previous => ({...previous,[key]:e.target.value})); setPage(1);
                    }}>
                      <option value="">All</option>
                      {options.map(([value,name]) => <option key={value} value={value}>{name}</option>)}
                    </SelectInput>
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
                <div>
                  <h3 className="text-sm font-semibold" aria-live="polite">
                    {catalogue.data?.meta ? `${catalogue.data.meta.total.toLocaleString('en-IN')} ${catalogue.data.meta.total === 1 ? 'course' : 'courses'}` : 'Course catalogue'}
                  </h3>
                  <p className="mt-1 text-xs text-text-secondary">For classes running this term, see Course offerings.</p>
                </div>
                {(search || Object.values(catalogueFilters).some(Boolean)) && (
                  <Button size="sm" variant="outline" onClick={() => {
                    setCatalogueFilters({ departmentId: '', programmeId: '', curriculumYear: '', category: '', semester: '' });
                    setSearch('');
                    setPage(1);
                  }}>Clear filters</Button>
                )}
              </div>
              {catalogue.isLoading ? <TableSkeleton rows={4} cols={3} /> : catalogue.isError ? (
                <div className="flex flex-wrap items-center justify-between gap-3 p-5" role="alert">
                  <span>Could not load the course catalogue.</span>
                  <Button variant="outline" onClick={() => catalogue.refetch()}>Retry</Button>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {catalogue.data?.data.map(c => {
                    const entries = c.curriculumEntries ?? [];
                    const placements = entries.map(entry => (
                      <div key={entry.programme.id + entry.curriculumYear} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1 text-xs text-text-secondary">
                        <span className="font-semibold text-text-primary">{entry.programme.code}</span>
                        <span>{entry.curriculumYear}</span>
                        <Badge>{entry.category}</Badge>
                        {entry.recommendedSemester && <span>Semester {entry.recommendedSemester}</span>}
                        {entry.prerequisites && <span className="break-words">Prerequisites: {entry.prerequisites}</span>}
                      </div>
                    ));
                    return (
                      <li key={c.id} className="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-2 px-4 py-4 sm:grid-cols-[6rem_1fr_auto] sm:px-5">
                        <span className="font-mono text-sm font-semibold text-[color:var(--brand-primary)]">{c.code}</span>
                        <div className="col-span-2 min-w-0 break-words sm:col-span-1">
                          <h4 className="text-sm font-semibold">{c.title}</h4>
                          <p className="mb-1 mt-1 text-xs text-text-secondary">{c.department?.name}</p>
                          {entries.length > 1 ? (
                            <details className="mt-2">
                              <summary className="cursor-pointer text-xs font-semibold text-[color:var(--brand-primary)]">{entries.length} programme entries</summary>
                              <div className="mt-2 divide-y divide-border border-l-2 border-[#b29559] pl-3">{placements}</div>
                            </details>
                          ) : placements}
                        </div>
                        <span className="col-start-2 row-start-1 text-sm font-medium sm:col-start-3">{c.credits} {c.credits === 1 ? 'credit' : 'credits'}</span>
                      </li>
                    );
                  })}
                  {!catalogue.data?.data.length && <li className="p-8 text-center text-sm text-text-secondary">No matching courses. Try a shorter title or clear the filters.</li>}
                </ul>
              )}
              <PaginationBar meta={catalogue.data?.meta ?? null} onPageChange={setPage}/>
            </>
          )}

          {tab === 'courses' && (
            <>
              {offeringsQuery.isLoading ? (
                <TableSkeleton rows={5} cols={5} />
              ) : offeringsQuery.isError ? (
                <QueryErrorState
                  error={offeringsQuery.error}
                  onRetry={() => void offeringsQuery.refetch()}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        <th className="px-5 py-3">Course</th>
                        <th className="px-5 py-3">Dept / Credits</th>
                        <th className="px-5 py-3">Semester / Sec</th>
                        <th className="px-5 py-3">Assigned Faculty</th>
                        <th className="px-5 py-3">Enrolled</th>
                        {(canEditCourses || canEditOfferings) && (
                          <th className="px-5 py-3 text-right">Actions</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {offeringsQuery.data?.data.map((off) => (
                        <tr key={off.id} className="h-12 hover:bg-canvas-subtle/50">
                          <td className="px-5">
                            <span className="tabular-nums font-semibold text-[#0F294A] dark:text-[#38BDF8] mr-2">
                              {off.course.code}
                            </span>
                            <span className="font-medium">{off.course.title}</span>
                          </td>
                          <td className="px-5 tabular-nums text-xs text-text-secondary">
                            {off.course.department?.code} · {off.course.credits} Cr
                          </td>
                          <td className="px-5 text-xs">
                            <span className="font-medium">{off.semester.name}</span>{' '}
                            <Badge>Sec {off.section}</Badge>
                          </td>
                          <td className="px-5 text-xs text-text-secondary">
                            {off.facultyAssignments.map((fa) => fa.faculty.user.fullName).join(', ') ||
                              'Unassigned'}
                          </td>
                          <td className="px-5 tabular-nums text-xs">{off._count?.enrolments ?? 0}</td>
                          {(canEditCourses || canEditOfferings) && (
                            <td className="px-5 text-right whitespace-nowrap space-x-1.5">
                              {canEditCourses && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setCourseCode(off.course.code);
                                    setCourseTitle(off.course.title);
                                    setCourseCredits(String(off.course.credits));
                                    setCourseDeptId(off.course.departmentId);
                                    setCourseModal({ open: true, editing: off.course });
                                  }}
                                >
                                  Edit Course
                                </Button>
                              )}
                              {canEditOfferings && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setOffCourseId(off.courseId);
                                    setOffSemId(off.semesterId);
                                    setOffSection(off.section);
                                    setOffBatch(off.batchLabel ?? '');
                                    setOffFacultyIds(off.facultyAssignments.map((fa) => fa.faculty.id));
                                    setOfferingModal({ open: true, editing: off });
                                  }}
                                >
                                  Edit Offering
                                </Button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                      {!offeringsQuery.data?.data.length && (
                        <tr><td colSpan={5} className="px-5 py-10 text-center text-sm text-text-muted">No course offerings match this search.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <PaginationBar meta={offeringsQuery.data?.meta ?? null} onPageChange={setPage} />
            </>
          )}

          {/* ENROLMENTS TABLE */}
          {tab === 'enrolments' && (
            <>
              {enrolmentsQuery.isLoading ? (
                <TableSkeleton rows={5} cols={4} />
              ) : enrolmentsQuery.isError ? (
                <QueryErrorState
                  error={enrolmentsQuery.error}
                  onRetry={() => void enrolmentsQuery.refetch()}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        <th className="px-5 py-3">Student</th>
                        <th className="px-5 py-3">Programme</th>
                        <th className="px-5 py-3">Course Offering</th>
                        <th className="px-5 py-3">Semester</th>
                        <th className="px-5 py-3">Status</th>
                        {canEditEnrolments && <th className="px-5 py-3 text-right">Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {enrolmentsQuery.data?.data.map((enr) => (
                        <tr key={enr.id} className="h-12 hover:bg-canvas-subtle/50">
                          <td className="px-5">
                            <span className="tabular-nums text-xs font-semibold mr-2">
                              {enr.student.rollNumber}
                            </span>
                            <span className="font-medium">{enr.student.user.fullName}</span>
                          </td>
                          <td className="px-5 tabular-nums text-xs text-text-secondary">
                            {enr.student.programme.code}
                          </td>
                          <td className="px-5">
                            <span className="tabular-nums text-xs font-semibold text-[#0F294A] dark:text-[#38BDF8] mr-1.5">
                              {enr.courseOffering.course.code}
                            </span>
                            <span className="text-xs">{enr.courseOffering.course.title}</span>
                          </td>
                          <td className="px-5 text-xs">{enr.courseOffering.semester.name}</td>
                          <td className="px-5">
                            <Badge variant={enr.isActive ? 'success' : 'danger'}>
                              {enr.isActive ? 'Enrolled' : 'Dropped'}
                            </Badge>
                          </td>
                          {canEditEnrolments && (
                            <td className="px-5 text-right whitespace-nowrap">
                              <Button
                                size="sm"
                                variant="ghost"
                                className={enr.isActive ? 'text-[#BE123C]' : 'text-[#047857] dark:text-[#6EE7B7]'}
                                disabled={toggleEnrolmentStatus.isPending}
                                onClick={() =>
                                  toggleEnrolmentStatus.mutate({ id: enr.id, isActive: !enr.isActive })
                                }
                              >
                                {enr.isActive ? 'Drop' : 'Reactivate'}
                              </Button>
                            </td>
                          )}
                        </tr>
                      ))}
                      {!enrolmentsQuery.data?.data.length && (
                        <tr><td colSpan={5} className="px-5 py-10 text-center text-sm text-text-muted">No enrolments match this search.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              <PaginationBar meta={enrolmentsQuery.data?.meta ?? null} onPageChange={setPage} />
            </>
          )}
        </CardContent>
      </Card>

      {/* Department Create/Edit Modal */}
      <Dialog
        open={deptModal.open}
        onOpenChange={(open) => setDeptModal((s) => ({ ...s, open }))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {deptModal.editing ? 'Edit Department' : 'Create Department'}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveDept.mutate();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <label htmlFor="department-code" className="text-xs font-semibold">Department Code</label>
              <Input
                id="department-code"
                required
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value)}
                placeholder="CHEM"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="department-name" className="text-xs font-semibold">Department Name</label>
              <Input
                id="department-name"
                required
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="Chemical Engineering"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeptModal({ open: false, editing: null })}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveDept.isPending}>
                {saveDept.isPending ? 'Saving...' : 'Save Department'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Programme Create/Edit Modal */}
      <Dialog
        open={progModal.open}
        onOpenChange={(open) => setProgModal((s) => ({ ...s, open }))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {progModal.editing ? 'Edit Programme' : 'Create Programme'}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveProg.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="programme-code" className="text-xs font-semibold">Code</label>
                <Input
                  id="programme-code"
                  required
                  value={progCode}
                  onChange={(e) => setProgCode(e.target.value)}
                  placeholder="BTECH-MECH"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="programme-level" className="text-xs font-semibold">Level</label>
                <SelectInput
                  id="programme-level"
                  value={progLevel}
                  onChange={(e) => setProgLevel(e.target.value as ProgrammeLevel)}
                >
                  <option value="UG">UG</option>
                  <option value="PG">PG</option>
                  <option value="PHD">PHD</option>
                </SelectInput>
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="programme-name" className="text-xs font-semibold">Programme Name</label>
              <Input
                id="programme-name"
                required
                value={progName}
                onChange={(e) => setProgName(e.target.value)}
                placeholder="B.Tech. Mechanical Engineering"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="programme-duration" className="text-xs font-semibold">Duration (Years)</label>
                <Input
                  id="programme-duration"
                  type="number"
                  min={1}
                  max={10}
                  required
                  value={progDuration}
                  onChange={(e) => setProgDuration(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="programme-department" className="text-xs font-semibold">Department</label>
                <SelectInput
                  id="programme-department"
                  value={progDeptId}
                  onChange={(e) => setProgDeptId(e.target.value)}
                  required
                >
                  {allDepts?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                  {!allDepts?.length && !departmentsLookupQuery.isError && <option value="">No departments available</option>}
                </SelectInput>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setProgModal({ open: false, editing: null })}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveProg.isPending}>
                {saveProg.isPending ? 'Saving...' : 'Save Programme'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Academic Year Modal */}
      <Dialog open={yearModal.open} onOpenChange={(open) => setYearModal((s) => ({ ...s, open }))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{yearModal.editing ? 'Edit Academic Year' : 'Create Academic Year'}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveAcademicYear.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label className="text-xs font-semibold">Year Label</label>
              <Input
                required
                value={yearLabel}
                onChange={(e) => setYearLabel(e.target.value)}
                placeholder="2027-28"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Start Date</label>
                <Input
                  type="date"
                  required
                  value={yearStart}
                  onChange={(e) => setYearStart(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">End Date</label>
                <Input
                  type="date"
                  required
                  value={yearEnd}
                  onChange={(e) => setYearEnd(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={yearIsCurrent}
                onChange={(e) => setYearIsCurrent(e.target.checked)}
              />
              Set as current academic year
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setYearModal({ open: false, editing: null })}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveAcademicYear.isPending}>
                Save Academic Year
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Semester Modal */}
      <Dialog open={semModal.open} onOpenChange={(open) => setSemModal((s) => ({ ...s, open }))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{semModal.editing ? 'Edit Semester' : 'Create Semester'}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveSemester.mutate();
            }}
            className="space-y-3.5"
          >
            {!semModal.editing && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Academic Year</label>
                <SelectInput value={semYearId} onChange={(e) => setSemYearId(e.target.value)}>
                  {allYears?.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </SelectInput>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="semester-name" className="text-xs font-semibold">Semester Name</label>
                <Input
                  id="semester-name"
                  required
                  value={semName}
                  onChange={(e) => setSemName(e.target.value)}
                  placeholder="Even 2027"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="semester-term-number" className="text-xs font-semibold">Term Number</label>
                <Input
                  id="semester-term-number"
                  type="number"
                  min={1}
                  max={12}
                  required
                  value={semTerm}
                  onChange={(e) => setSemTerm(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="semester-start-date" className="text-xs font-semibold">Start Date</label>
                <Input
                  id="semester-start-date"
                  type="date"
                  required
                  value={semStart}
                  onChange={(e) => setSemStart(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="semester-end-date" className="text-xs font-semibold">End Date</label>
                <Input
                  id="semester-end-date"
                  type="date"
                  required
                  value={semEnd}
                  onChange={(e) => setSemEnd(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={semIsActive}
                onChange={(e) => setSemIsActive(e.target.checked)}
              />
              Set as active semester
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSemModal({ open: false, editing: null })}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveSemester.isPending}>
                Save Semester
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Course Modal */}
      <Dialog open={courseModal.open} onOpenChange={(open) => setCourseModal((s) => ({ ...s, open }))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{courseModal.editing ? 'Edit Course' : 'Create Course'}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveCourse.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="course-code" className="text-xs font-semibold">Course Code</label>
                <Input
                  id="course-code"
                  required
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  placeholder="CS305"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="course-credits" className="text-xs font-semibold">Credits</label>
                <Input
                  id="course-credits"
                  type="number"
                  min={0}
                  max={24}
                  required
                  value={courseCredits}
                  onChange={(e) => setCourseCredits(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="course-title" className="text-xs font-semibold">Title</label>
              <Input
                id="course-title"
                required
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="Computer Networks"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="course-department" className="text-xs font-semibold">Department</label>
              <SelectInput id="course-department" value={courseDeptId} onChange={(e) => setCourseDeptId(e.target.value)}>
                {allDepts?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
                {!allDepts?.length && !departmentsLookupQuery.isError && <option value="">No departments available</option>}
              </SelectInput>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCourseModal({ open: false, editing: null })}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveCourse.isPending}>
                Save Course
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Offering Modal */}
      <Dialog
        open={offeringModal.open}
        onOpenChange={(open) => setOfferingModal((s) => ({ ...s, open }))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {offeringModal.editing
                ? `Edit Offering — ${offeringModal.editing.course.code}`
                : 'Create Course Offering'}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveOffering.mutate();
            }}
            className="space-y-3.5"
          >
            {!offeringModal.editing && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Course</label>
                <SelectInput aria-label="Offering course department" value={offDepartment} onChange={e => {setOffDepartment(e.target.value); setOffCourseId('');}}>
                  <option value="">All host departments</option>
                  {allDepts?.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </SelectInput>
                <Input aria-label="Find course" placeholder="Search course code or title" value={offCourseSearch} onChange={e => {setOffCourseSearch(e.target.value); setOffCourseId('');}} />
                {lookupFailed && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  Course search failed.
                  <Button type="button" size="sm" variant="outline" onClick={() => retryLookup()}>Retry</Button>
                </div>}
                <SelectInput aria-label="Select course" required value={offCourseId} onChange={(e) => setOffCourseId(e.target.value)}>
                  <option value="">{findingCourses ? 'Searching…' : courseOptions?.length === 0 ? 'No matches — change the search' : 'Select a course'}</option>
                  {courseOptions?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.title}
                    </option>
                  ))}
                  {!courseOptions?.length && !lookupFailed && (
                    <option value="">No courses available</option>
                  )}
                </SelectInput>
                {offCourseId ? (
                  <p className="break-words text-sm text-text-secondary">{courseOptions?.find(c => c.id === offCourseId)?.title}</p>
                ) : courseOptions?.length === 40 && (
                  <p className="text-xs text-text-secondary">Showing the first 40 matches. Refine your search to find another course.</p>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {!offeringModal.editing && (
                <div className="space-y-1">
                  <label htmlFor="offering-semester" className="text-xs font-semibold">Semester</label>
                  <SelectInput
                    id="offering-semester"
                    value={offSemId}
                    onChange={(e) => setOffSemId(e.target.value)}
                  >
                    {allSemesters?.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                    {!allSemesters?.length && !semestersLookupQuery.isError && (
                      <option value="">No semesters available</option>
                    )}
                  </SelectInput>
                </div>
              )}
              <div className="space-y-1">
                <label htmlFor="offering-section" className="text-xs font-semibold">Section</label>
                <Input
                  id="offering-section"
                  required
                  value={offSection}
                  onChange={(e) => setOffSection(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Batch Label</label>
                <Input
                  value={offBatch}
                  onChange={(e) => setOffBatch(e.target.value)}
                  placeholder="B.Tech CSE Sem V"
                />
              </div>
            </div>
            <div className="space-y-1">
              <span id="assigned-faculty-label" className="text-xs font-semibold block">
                Assigned Faculty
              </span>
              <div className="max-h-36 overflow-y-auto rounded-md border border-border p-2 space-y-1">
                {(allFaculty ?? []).map((f) => {
                  const checked = offFacultyIds.includes(f.id);
                  return (
                    <label key={f.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        aria-labelledby="assigned-faculty-label"
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setOffFacultyIds((prev) =>
                            e.target.checked
                              ? [...prev, f.id]
                              : prev.filter((id) => id !== f.id)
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
              <Button
                type="button"
                variant="outline"
                onClick={() => setOfferingModal({ open: false, editing: null })}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saveOffering.isPending}>
                Save Offering
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Enrolment Modal */}
      <Dialog open={enrolModalOpen} onOpenChange={setEnrolModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enrol Student in Course Offering</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createEnrolment.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label htmlFor="enrolment-student" className="text-xs font-semibold">Student</label>
              <SelectInput
                id="enrolment-student"
                value={enrolStudentId}
                onChange={(e) => setEnrolStudentId(e.target.value)}
              >
                {allStudents?.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.rollNumber} — {st.user.fullName}
                  </option>
                ))}
                {!allStudents?.length && !studentsLookupQuery.isError && <option value="">No students available</option>}
              </SelectInput>
            </div>
            <div className="space-y-1">
              <label htmlFor="enrolment-offering" className="text-xs font-semibold">Course Offering</label>
              <SelectInput
                id="enrolment-offering"
                value={enrolOfferingId}
                onChange={(e) => setEnrolOfferingId(e.target.value)}
              >
                {allOfferings?.map((off) => (
                  <option key={off.id} value={off.id}>
                    {off.course.code} — {off.course.title} (Sec {off.section})
                  </option>
                ))}
                {!allOfferings?.length && !offeringsLookupQuery.isError && <option value="">No course offerings available</option>}
              </SelectInput>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEnrolModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createEnrolment.isPending}>
                Enrol Student
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bulk CSV Enrolment Modal */}
      <Dialog open={bulkEnrolOpen} onOpenChange={setBulkEnrolOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bulk Enrol Students (CSV / Roll Numbers)</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              bulkEnrol.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label htmlFor="bulk-enrol-offering" className="text-xs font-semibold">
                Course Offering
              </label>
              <SelectInput
                id="bulk-enrol-offering"
                value={bulkOfferingId}
                onChange={(e) => setBulkOfferingId(e.target.value)}
                required
              >
                {allOfferings?.map((off) => (
                  <option key={off.id} value={off.id}>
                    {off.course.code} — {off.course.title} (Sec {off.section})
                  </option>
                ))}
                {!allOfferings?.length && !offeringsLookupQuery.isError && <option value="">No course offerings available</option>}
              </SelectInput>
            </div>
            <div className="space-y-1">
              <label htmlFor="bulk-enrol-file" className="text-xs font-semibold">
                Upload CSV File (optional)
              </label>
              <Input
                id="bulk-enrol-file"
                type="file"
                accept=".csv,.txt"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const text = await file.text();
                  setBulkRollText(text);
                }}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="bulk-enrol-rolls" className="text-xs font-semibold">
                Roll Numbers (comma or newline separated)
              </label>
              <textarea
                id="bulk-enrol-rolls"
                rows={5}
                required
                value={bulkRollText}
                onChange={(e) => setBulkRollText(e.target.value)}
                placeholder={'106124001\n106124002'}
                className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 font-mono text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-[#0F294A]/30"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setBulkEnrolOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={bulkEnrol.isPending}>
                {bulkEnrol.isPending ? 'Importing...' : 'Import Enrolments'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <ConfirmModal
          open={confirmDelete.open}
          onOpenChange={(open) => !open && setConfirmDelete(null)}
          title={`Delete ${confirmDelete.type === 'department' ? 'Department' : 'Programme'}`}
          description={`Are you sure you want to permanently delete "${confirmDelete.label}"?`}
          confirmLabel="Delete Permanently"
          isLoading={deleteDept.isPending || deleteProg.isPending}
          onConfirm={() => {
            if (confirmDelete.type === 'department') {
              deleteDept.mutate(confirmDelete.id);
            } else {
              deleteProg.mutate(confirmDelete.id);
            }
          }}
        />
      )}
    </div>
  );
}
