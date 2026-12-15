import { useAuth } from '@/context/AuthContext';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Settings,
  Users,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, SelectInput } from '@/components/ui/input';
import { PaginationBar, TableSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest, fetchAllPages } from '@/lib/api';
import { formatRoleCode, formatScopeType, formatTimestamp } from '@/lib/utils';
import {
  CourseOffering,
  Delegation,
  Department,
  LmsSetting,
  ManagedUser,
  Programme,
  RoleCode,
  ScopeType,
} from '@/types/lms';

type AdminTab = 'users' | 'delegations' | 'settings';

function StudentProgrammeOptions({ programmes = [], departmentId }: {
  programmes?: Programme[];
  departmentId: string;
}) {
  // Keep cross-department options available, but never silently reuse a previous selection.
  return <>
    <option value="" disabled>Select programme</option>
    {['Selected department', 'Other departments'].map((label, index) => {
      const options = programmes.filter(p => (p.departmentId === departmentId) === (index === 0));
      return options.length > 0 && (
        <optgroup key={label} label={label}>
          {options.map(p => <option key={p.id} value={p.id}>{p.code}</option>)}
        </optgroup>
      );
    })}
  </>;
}

export function AdminUsersPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const [tab, setTab] = useState<AdminTab>(() => {
    if (requestedTab === 'settings') return 'settings';
    if (requestedTab === 'delegations') return 'delegations';
    return 'users';
  });
  useEffect(() => {
    if (requestedTab === 'settings') setTab('settings');
    else if (requestedTab === 'delegations') setTab('delegations');
    else if (requestedTab === 'users') setTab('users');
  }, [requestedTab]);
  const { permissions } = useAuth();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const usersQuery = useQuery({
    queryKey: ['admin-users', page, search],
    enabled: tab === 'users',
    queryFn: async () =>
      apiRequest<ManagedUser[]>(
        `/users?page=${page}&limit=20&search=${encodeURIComponent(search)}`
      ),
  });

  const delegationsQuery = useQuery({
    queryKey: ['admin-delegations', page, search],
    enabled: tab === 'delegations',
    queryFn: async () =>
      apiRequest<Delegation[]>(
        `/delegations?page=${page}&limit=20&search=${encodeURIComponent(search)}`
      ),
  });

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    enabled: tab === 'settings',
    queryFn: async () => (await apiRequest<LmsSetting[]>('/settings')).data,
  });

  const { data: allDepts } = useQuery({
    queryKey: ['departments-lookup'],
    queryFn: () => fetchAllPages<Department>('/departments'),
  });

  const { data: allProgrammes } = useQuery({
    queryKey: ['programmes-lookup'],
    queryFn: () => fetchAllPages<Programme>('/programmes'),
  });

  const { data: allOfferings } = useQuery({
    queryKey: ['offerings-lookup'],
    queryFn: () => fetchAllPages<CourseOffering>('/course-offerings'),
  });

  const { data: allUsersLookup } = useQuery({
    queryKey: ['users-lookup'],
    enabled: tab === 'delegations',
    queryFn: () => fetchAllPages<ManagedUser>('/users'),
  });

  // Create User Modal
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<RoleCode>('FACULTY');
  const [newScopeType, setNewScopeType] = useState<ScopeType>('DEPARTMENT');
  const [newScopeId, setNewScopeId] = useState('');
  const [newRollNumber, setNewRollNumber] = useState('');
  const [newStuDeptId, setNewStuDeptId] = useState('');
  const [newStuProgId, setNewStuProgId] = useState('');
  const [newAdmissionYear, setNewAdmissionYear] = useState('2026');
  const [newSemesterNum, setNewSemesterNum] = useState('1');
  const [newSection, setNewSection] = useState('A');
  const [newEmpCode, setNewEmpCode] = useState('');
  const [newDesignation, setNewDesignation] = useState('Assistant Professor');
  const [newFacDeptId, setNewFacDeptId] = useState('');

  // Bulk import users modal
  const [bulkUsersOpen, setBulkUsersOpen] = useState(false);
  const [bulkUsersCsv, setBulkUsersCsv] = useState('');

  // Edit / Reset Password Modal
  const [editUserModal, setEditUserModal] = useState<{ open: boolean; user: ManagedUser | null }>({
    open: false,
    user: null,
  });
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editRollNumber, setEditRollNumber] = useState('');
  const [editStuDeptId, setEditStuDeptId] = useState('');
  const [editStuProgId, setEditStuProgId] = useState('');
  const [editAdmissionYear, setEditAdmissionYear] = useState('2026');
  const [editSemesterNum, setEditSemesterNum] = useState('1');
  const [editSection, setEditSection] = useState('A');
  const [editEmpCode, setEditEmpCode] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editFacDeptId, setEditFacDeptId] = useState('');

  // Assign Role Modal
  const [assignModal, setAssignModal] = useState<{ open: boolean; user: ManagedUser | null }>({
    open: false,
    user: null,
  });
  const [roleCode, setRoleCode] = useState<RoleCode>('FACULTY');
  const [scopeType, setScopeType] = useState<ScopeType>('DEPARTMENT');
  const [scopeId, setScopeId] = useState('');

  // Create Delegation Modal
  const [delegModalOpen, setDelegModalOpen] = useState(false);
  const [delegatorId, setDelegatorId] = useState('');
  const [delegateeId, setDelegateeId] = useState('');
  const [delegPerm, setDelegPerm] = useState('timetable:approve');
  const [delegScopeType, setDelegScopeType] = useState<ScopeType>('DEPARTMENT');
  const [delegScopeId, setDelegScopeId] = useState('');
  const [delegReason, setDelegReason] = useState('');
  const [delegUntil, setDelegUntil] = useState('');

  // Confirmation modal for destructive / governance actions
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const onError = (err: unknown) => {
    toast('Action failed', {
      description: err instanceof ApiClientError ? err.message : 'Unexpected error',
      variant: 'error',
    });
  };

  const handleNewRoleChange = (nextRole: RoleCode) => {
    setNewRole(nextRole);
    if (nextRole === 'ADMIN' || nextRole === 'DEAN_ACADEMICS') {
      setNewScopeType('INSTITUTE');
      setNewScopeId('');
    } else if (nextRole === 'STUDENT') {
      setNewScopeType('DEPARTMENT');
      setNewScopeId(allDepts?.[0]?.id ?? '');
    } else {
      setNewScopeType('DEPARTMENT');
      setNewScopeId(allDepts?.[0]?.id ?? '');
    }
  };

  const handleNewScopeTypeChange = (nextScope: ScopeType) => {
    setNewScopeType(nextScope);
    if (nextScope === 'INSTITUTE') setNewScopeId('');
    else if (nextScope === 'DEPARTMENT') setNewScopeId(allDepts?.[0]?.id ?? '');
    else setNewScopeId(allOfferings?.[0]?.id ?? '');
  };

  const handleAssignScopeTypeChange = (nextScope: ScopeType) => {
    setScopeType(nextScope);
    if (nextScope === 'INSTITUTE') setScopeId('');
    else if (nextScope === 'DEPARTMENT') setScopeId(allDepts?.[0]?.id ?? '');
    else setScopeId(allOfferings?.[0]?.id ?? '');
  };

  const handleDelegScopeTypeChange = (nextScope: ScopeType) => {
    setDelegScopeType(nextScope);
    if (nextScope === 'INSTITUTE') setDelegScopeId('');
    else if (nextScope === 'DEPARTMENT') setDelegScopeId(allDepts?.[0]?.id ?? '');
    else setDelegScopeId(allOfferings?.[0]?.id ?? '');
  };

  const createUser = useMutation({
    mutationFn: async () =>
      apiRequest('/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newEmail,
          fullName: newName,
          password: newPassword,
          initialRole: {
            roleCode: newRole,
            scopeType: newScopeType,
            scopeId: newScopeType === 'INSTITUTE' ? null : newScopeId || null,
          },
          ...(newRole === 'STUDENT' && newRollNumber.trim() && newStuDeptId && newStuProgId
            ? {
                studentProfile: {
                  rollNumber: newRollNumber.trim(),
                  departmentId: newStuDeptId,
                  programmeId: newStuProgId,
                  admissionYear: Number(newAdmissionYear),
                  currentSemester: Number(newSemesterNum),
                  section: newSection.trim() || 'A',
                },
              }
            : {}),
          ...((newRole === 'FACULTY' || newRole === 'HOD') && newEmpCode.trim()
            ? {
                facultyProfile: {
                  employeeCode: newEmpCode.trim(),
                  designation: newDesignation.trim() || 'Faculty',
                  departmentId: newScopeType === 'DEPARTMENT' ? newScopeId : newFacDeptId,
                },
              }
            : {}),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setCreateUserOpen(false);
      toast('User account created', { variant: 'success' });
    },
    onError,
  });

  const bulkCreateUsers = useMutation({
    mutationFn: async () => {
      const deptByCode = new Map((allDepts ?? []).map((d) => [d.code.toUpperCase(), d.id]));
      const rows = bulkUsersCsv
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/^email[,;\t]/i.test(l))
        .map((line) => {
          const [email, fullName, password, roleRaw, deptCodeRaw, employeeCode, designation] = line
            .split(',')
            .map((p) => p.trim());
          const role = ((roleRaw || 'STUDENT').toUpperCase() as RoleCode);
          const deptId = deptCodeRaw ? deptByCode.get(deptCodeRaw.toUpperCase()) : undefined;
          const teaching = role === 'FACULTY' || role === 'HOD';
          if (teaching && (!deptId || !employeeCode || !designation)) {
            throw new Error('Provide a valid department, employee code and designation for ' + email);
          }
          return {
            ...(teaching ? { facultyProfile: { departmentId: deptId, employeeCode, designation } } : {}),
            email,
            fullName,
            password,
            initialRole: {
              roleCode: role,
              scopeType: (role === 'ADMIN' || role === 'DEAN_ACADEMICS'
                ? 'INSTITUTE'
                : 'DEPARTMENT') as ScopeType,
              scopeId: role === 'ADMIN' || role === 'DEAN_ACADEMICS' ? null : deptId ?? null,
            },
          };
        })
        .filter((u) => u.email && u.fullName && u.password);

      if (rows.length === 0) {
        throw new Error('Provide at least one CSV line: email,fullName,password,roleCode,deptCode');
      }
      return apiRequest<{ createdCount: number; skippedCount: number }>('/users/bulk', {
        method: 'POST',
        body: JSON.stringify({ users: rows }),
      });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setBulkUsersOpen(false);
      setBulkUsersCsv('');
      toast('Bulk user import complete', {
        description: `${res.data.createdCount} created · ${res.data.skippedCount} existing skipped.`,
        variant: 'success',
      });
    },
    onError,
  });

  const updateUser = useMutation({
    mutationFn: async () => {
      if (!editUserModal.user) return;
      const payload: Record<string, unknown> = {
        fullName: editFullName.trim(),
        phone: editPhone.trim() || null,
      };
      if (editPassword.trim()) {
        payload.password = editPassword.trim();
      }
      if (editUserModal.user.studentProfile && editRollNumber.trim() && editStuDeptId && editStuProgId) {
        payload.studentProfile = {
          rollNumber: editRollNumber.trim(),
          departmentId: editStuDeptId,
          programmeId: editStuProgId,
          admissionYear: Number(editAdmissionYear),
          currentSemester: Number(editSemesterNum),
          section: editSection.trim() || 'A',
        };
      }
      if (editEmpCode.trim() && editFacDeptId) {
        payload.facultyProfile = {
          employeeCode: editEmpCode.trim(),
          designation: editDesignation.trim() || 'Faculty',
          departmentId: editFacDeptId,
        };
      }
      return apiRequest(`/users/${editUserModal.user.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setEditUserModal({ open: false, user: null });
      setEditPassword('');
      toast('User account updated', { variant: 'success' });
    },
    onError,
  });

  const reactivateUser = useMutation({
    mutationFn: async (id: string) =>
      apiRequest(`/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: true }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setConfirmAction(null);
      toast('User account reactivated', { variant: 'success' });
    },
    onError,
  });

  const deactivateUser = useMutation({
    mutationFn: async (id: string) => apiRequest(`/users/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setConfirmAction(null);
      toast('User deactivated', { variant: 'success' });
    },
    onError,
  });

  const assignRole = useMutation({
    mutationFn: async () =>
      apiRequest(`/users/${assignModal.user!.id}/roles`, {
        method: 'POST',
        body: JSON.stringify({
          roleCode,
          scopeType,
          scopeId: scopeType === 'INSTITUTE' ? null : scopeId || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setAssignModal({ open: false, user: null });
      toast('Scoped role assigned', { variant: 'success' });
    },
    onError,
  });

  const revokeRole = useMutation({
    mutationFn: async ({ userId, assignmentId }: { userId: string; assignmentId: string }) =>
      apiRequest(`/users/${userId}/roles/${assignmentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      setConfirmAction(null);
      toast('Role revoked', { variant: 'success' });
    },
    onError,
  });

  const createDelegation = useMutation({
    mutationFn: async () =>
      apiRequest('/delegations', {
        method: 'POST',
        body: JSON.stringify({
          delegatorId,
          delegateeId,
          permissionCode: delegPerm,
          scopeType: delegScopeType,
          scopeId: delegScopeType === 'INSTITUTE' ? null : delegScopeId || null,
          reason: delegReason || null,
          validUntil: delegUntil ? new Date(delegUntil).toISOString() : null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-delegations'] });
      setDelegModalOpen(false);
      toast('Authority delegation granted', { variant: 'success' });
    },
    onError,
  });

  const revokeDelegation = useMutation({
    mutationFn: async (id: string) => apiRequest(`/delegations/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-delegations'] });
      setConfirmAction(null);
      toast('Delegation revoked', { variant: 'success' });
    },
    onError,
  });

  const updateSetting = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: unknown }) =>
      apiRequest(`/settings/${encodeURIComponent(key)}`, {
        method: 'PATCH',
        body: JSON.stringify({ value }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-settings'] });
      toast('LMS setting updated', { variant: 'success' });
    },
    onError,
  });

  return (
    <div className="module-layout space-y-6">
      <div>
        <h1 className="workspace-title flex items-center gap-2">
          Users &amp; Settings
        </h1>
        <p className="text-sm text-text-secondary mt-0.5">
          Create accounts, assign roles, and manage temporary delegations.
        </p>
      </div>

      {/* Tabs */}
      <div className="module-switcher flex flex-wrap gap-1.5 border-b border-border pb-2">
        {[
          { key: 'users' as const, label: 'Accounts and appointments', icon: Users },
          { key: 'delegations' as const, label: 'Temporary delegations', icon: Zap },
          { key: 'settings' as const, label: 'Portal settings', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              onClick={() => {
                setTab(item.key);
                setPage(1);
                setSearch('');
              }}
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

      {/* USERS TAB */}
      {tab === 'users' && (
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
                  placeholder="Search by name, email or institute ID"
                  className="pl-8"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setBulkUsersCsv('');
                    setBulkUsersOpen(true);
                  }}
                >
                  Bulk Import CSV
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setNewEmail('');
                    setNewName('');
                    setNewPassword('');
                    setNewRole('FACULTY');
                    setNewScopeType('DEPARTMENT');
                    const firstDeptId = allDepts?.[0]?.id ?? '';
                    setNewScopeId(firstDeptId);
                    setNewRollNumber('');
                    setNewStuDeptId(firstDeptId);
                    setNewStuProgId('');
                    setNewEmpCode('');
                    setNewDesignation('Assistant Professor');
                    setNewFacDeptId(firstDeptId);
                    setCreateUserOpen(true);
                  }}
                >
                  Create User
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {usersQuery.isLoading ? (
              <TableSkeleton rows={5} cols={4} />
            ) : usersQuery.isError ? (
              <div className="p-6 flex items-center justify-between gap-3 text-sm">
                <span className="text-[#BE123C]">Unable to load user accounts.</span>
                <Button size="sm" variant="outline" onClick={() => usersQuery.refetch()}>Retry</Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                      <th className="px-5 py-3">Name and email</th>
                      <th className="px-5 py-3">Role and scope</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-sm">
                    {usersQuery.data?.data.map((u) => (
                      <tr key={u.id} className="hover:bg-canvas-subtle/50">
                        <td className="px-5 py-3">
                          <div className="font-semibold text-text-primary">{u.fullName}</div>
                          <div className="tabular-nums text-xs text-text-muted">{u.email}</div>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {u.roleAssignments.map((ra) => (
                              <span
                                key={ra.id}
                                className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2 py-0.5 text-xs"
                              >
                                <span className="font-semibold">{formatRoleCode(ra.role.code)}</span>
                                <span className="text-[11px] text-text-muted">
                                  ({formatScopeType(ra.scopeType)})
                                </span>
                                <button
                                  title="Revoke role"
                                  aria-label={`Revoke ${formatRoleCode(ra.role.code)} for ${u.fullName} (${formatScopeType(ra.scopeType)})`}
                                  className="ml-1 text-text-muted hover:text-[#BE123C]"
                                  onClick={() =>
                                    setConfirmAction({
                                      title: 'Revoke Appointment',
                                      description: `Revoke ${formatRoleCode(ra.role.code)} (${formatScopeType(ra.scopeType)}) from ${u.email}?`,
                                      confirmLabel: 'Revoke Role',
                                      onConfirm: () =>
                                        revokeRole.mutate({ userId: u.id, assignmentId: ra.id }),
                                    })
                                  }
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-5 py-3">
                          <Badge variant={u.isActive ? 'success' : 'danger'}>
                            {u.isActive ? 'Active' : 'Deactivated'}
                          </Badge>
                        </td>
                        <td className="px-5 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditFullName(u.fullName);
                              setEditPhone(u.phone ?? '');
                              setEditPassword('');
                              setEditRollNumber(u.studentProfile?.rollNumber ?? '');
                              setEditStuDeptId(u.studentProfile?.departmentId ?? allDepts?.[0]?.id ?? '');
                              setEditStuProgId(u.studentProfile?.programmeId ?? '');
                              setEditAdmissionYear(String(u.studentProfile?.admissionYear ?? 2026));
                              setEditSemesterNum(String(u.studentProfile?.currentSemester ?? 1));
                              setEditSection(u.studentProfile?.section ?? 'A');
                              setEditEmpCode(u.facultyProfile?.employeeCode ?? '');
                              setEditDesignation(u.facultyProfile?.designation ?? '');
                              setEditFacDeptId(u.facultyProfile?.departmentId ?? allDepts?.[0]?.id ?? '');
                              setEditUserModal({ open: true, user: u });
                            }}
                          >
                            Edit / Reset
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRoleCode('FACULTY');
                              setScopeType('DEPARTMENT');
                              setScopeId(allDepts?.[0]?.id ?? '');
                              setAssignModal({ open: true, user: u });
                            }}
                          >
                            Assign Role
                          </Button>
                          {u.isActive ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-[#BE123C]"
                              onClick={() =>
                                setConfirmAction({
                                  title: 'Deactivate User Account',
                                  description: `Deactivate ${u.fullName} (${u.email})? They will lose access to the portal.`,
                                  confirmLabel: 'Deactivate User',
                                  onConfirm: () => deactivateUser.mutate(u.id),
                                })
                              }
                            >
                              Deactivate
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-[#047857] dark:text-[#6EE7B7]"
                              onClick={() =>
                                setConfirmAction({
                                  title: 'Reactivate User Account',
                                  description: `Restore portal access for ${u.fullName} (${u.email})?`,
                                  confirmLabel: 'Reactivate User',
                                  onConfirm: () => reactivateUser.mutate(u.id),
                                })
                              }
                            >
                              Reactivate
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PaginationBar meta={usersQuery.data?.meta ?? null} onPageChange={setPage} />
          </CardContent>
        </Card>
      )}

      {/* DELEGATIONS TAB */}
      {tab === 'delegations' && (
        <Card>
          <CardHeader>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle>Temporary delegations</CardTitle>
                <CardDescription>Review who can act on behalf of another user and for how long.</CardDescription>
              </div>
              <Input className="sm:max-w-56" aria-label="Search delegations" placeholder="Search delegations" value={search}
                onChange={e => { setSearch(e.target.value); setPage(1); }} />
              <Button
                size="sm"
                onClick={() => {
                  setDelegatorId('');
                  setDelegateeId('');
                  setDelegReason('');
                  setDelegUntil('');
                  setDelegPerm('timetable:approve');
                  handleDelegScopeTypeChange('DEPARTMENT');
                  setDelegModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Grant Delegation
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {delegationsQuery.isLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : delegationsQuery.isError ? (
              <div className="p-6 flex items-center justify-between gap-3 text-sm">
                <span className="text-[#BE123C]">Unable to load delegations.</span>
                <Button size="sm" variant="outline" onClick={() => delegationsQuery.refetch()}>Retry</Button>
              </div>
            ) : !delegationsQuery.data?.data.length ? (
              <div className="p-10 text-center text-sm text-text-muted">
                No explicit authority delegations recorded.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                      <th className="px-5 py-3">Delegatee</th>
                      <th className="px-5 py-3">Permission / Scope</th>
                      <th className="px-5 py-3">Validity</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-sm">
                    {delegationsQuery.data.data.map((d) => (
                      <tr key={d.id} className="h-12 hover:bg-canvas-subtle/50">
                        <td className="px-5 py-2.5">
                          <div className="font-medium">{d.delegatee?.fullName}</div>
                          <div className="tabular-nums text-xs text-text-muted">
                            {d.delegatee?.email}
                          </div>
                        </td>
                        <td className="px-5 py-2.5">
                          <div className="tabular-nums text-xs font-semibold text-[#1D4ED8] dark:text-[#93C5FD]">
                            {d.permissionCode.replace(/_/g, ' ').replace(':', ' / ')}
                          </div>
                          <div className="text-[11px] text-text-muted">
                            {formatScopeType(d.scopeType)} {d.reason ? `· ${d.reason}` : ''}
                          </div>
                        </td>
                        <td className="px-5 py-2.5 tabular-nums text-xs text-text-secondary">
                          {d.validUntil ? `Until ${formatTimestamp(d.validUntil)}` : 'Indefinite'}
                        </td>
                        <td className="px-5 py-2.5">
                          <Badge variant={d.isRevoked ? 'danger' : 'info'}>
                            {d.isRevoked ? 'Revoked' : 'Active'}
                          </Badge>
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          {!d.isRevoked && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-[#BE123C]"
                              onClick={() =>
                                setConfirmAction({
                                  title: 'Revoke Delegation',
                                  description: `Revoke '${d.permissionCode}' delegation from ${d.delegatee?.email}?`,
                                  confirmLabel: 'Revoke Delegation',
                                  onConfirm: () => revokeDelegation.mutate(d.id),
                                })
                              }
                            >
                              Revoke
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PaginationBar meta={delegationsQuery.data?.meta ?? null} onPageChange={setPage} />
          </CardContent>
        </Card>
      )}

      {/* SETTINGS TAB */}
      {tab === 'settings' && (
        <details className="rounded-md border border-border bg-canvas-surface p-4">
          <summary className="cursor-pointer font-semibold">My account permissions</summary>
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">
            {Array.from(new Set(permissions.map(code => code.split(':')[0]))).sort().map(group => (
              <div key={group}><dt className="capitalize font-semibold">{group.replace(/_/g, ' ')}</dt>
                <dd>{permissions.filter(code => code.startsWith(group + ':')).map(code => code.split(':')[1]?.replace(/_/g, ' ')).join(', ')}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {tab === 'settings' && (
        <Card>
          <CardHeader>
            <CardTitle>Institutional Portal settings</CardTitle>
            <CardDescription>
              System-wide configuration parameters. All changes are recorded in the activity logs.
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {settingsQuery.isLoading ? (
              <TableSkeleton rows={4} cols={3} />
            ) : settingsQuery.isError ? (
              <div className="p-6 flex items-center justify-between gap-3 text-sm">
                <span className="text-[#BE123C]">Unable to load settings.</span>
                <Button size="sm" variant="outline" onClick={() => settingsQuery.refetch()}>Retry</Button>
              </div>
            ) : (
              settingsQuery.data?.map((setting) => {
                const friendlyTitles: Record<string, { label: string; hint: string }> = {
                  hod_timetable_proposal_enabled: {
                    label: 'Allow HoD Timetable Proposals',
                    hint: 'When enabled, Heads of Department can draft and submit timetable proposals for their department.',
                  },
                  max_material_upload_mb: {
                    label: 'Max Learning Material Upload Size (MB)',
                    hint: 'Maximum allowed file size per uploaded material version (5–100 MB).',
                  },
                  default_material_retention_days: {
                    label: 'Default Material Retention Period (Days)',
                    hint: 'Default retention window in days before archived materials become eligible for cleanup.',
                  },
                  academic_notice_banner: {
                    label: 'Campus Notice Banner (Optional)',
                    hint: 'Optional institute-wide announcement displayed at the top of every user dashboard.',
                  },
                };
                const metaInfo = friendlyTitles[setting.key];
                const isBool = typeof setting.value === 'boolean';
                const isBanner = setting.key === 'academic_notice_banner';

                return (
                  <div
                    key={setting.key}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4"
                  >
                    <div className="max-w-xl">
                      <div className="text-sm font-semibold text-text-primary">
                        {metaInfo?.label ?? setting.key.replace(/_/g, ' ')}
                      </div>
                      <p className="text-xs text-text-secondary mt-0.5">
                        {metaInfo?.hint ?? setting.description ?? 'Institutional configuration parameter'}
                      </p>
                      <p className="text-[11px] tabular-nums text-text-muted mt-1">
                        Updated {formatTimestamp(setting.updatedAt)} by{' '}
                        {setting.updatedBy?.email ?? 'system'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isBool ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(setting.value)}
                          onClick={() =>
                            updateSetting.mutate({ key: setting.key, value: !setting.value })
                          }
                          aria-label={setting.key.replace(/_/g, ' ')}
                          disabled={updateSetting.isPending}
                          className={`inline-flex items-center gap-2 rounded px-3 py-1.5 text-xs font-semibold text-white focus-visible:outline-offset-2 disabled:opacity-70 ${setting.value ? 'bg-[#21643e]' : 'bg-[#983c40]'}`}
                        >
                          <span aria-hidden="true" className="flex h-4 w-7 items-center rounded-full border border-white/80 p-0.5">
                            <span className={`h-2.5 w-2.5 rounded-full bg-white ${setting.value ? 'ml-auto' : ''}`} />
                          </span>
                          {setting.value ? 'Enabled' : 'Disabled'}
                        </button>
                      ) : isBanner ? (
                        <SettingTextEditor
                          initialValue={typeof setting.value === 'string' ? setting.value : ''}
                          onSave={(val) =>
                            updateSetting.mutate({ key: setting.key, value: val.trim() })
                          }
                        />
                      ) : (
                        <SettingNumberEditor
                          initialValue={String(setting.value)}
                          min={setting.key === 'max_material_upload_mb' ? 5 : 1}
                          max={setting.key === 'max_material_upload_mb' ? 100 : 3650}
                          onSave={(val) =>
                            updateSetting.mutate({
                              key: setting.key,
                              value: Number.isNaN(Number(val)) ? val : Number(val),
                            })
                          }
                        />
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      )}

      {/* CREATE USER DIALOG */}
      <Dialog open={createUserOpen} onOpenChange={setCreateUserOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Institutional User Account</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createUser.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name</label>
              <Input required aria-label="Full name" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Institutional Email</label>
              <Input
                type="email"
                required
                aria-label="Institutional email" value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="name@nitt.edu"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="new-user-password" className="text-xs font-semibold">Initial password</label>
              <Input
                type="password"
                required
                minLength={8}
                id="new-user-password"
                autoComplete="new-password"
                aria-label="Password" value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Initial Role</label>
                <SelectInput
                  aria-label="Role" value={newRole}
                  onChange={(e) => handleNewRoleChange(e.target.value as RoleCode)}
                >
                  <option value="STUDENT">Student</option>
                  <option value="FACULTY">Faculty</option>
                  <option value="HOD">Head of Department</option>
                  <option value="DEAN_ACADEMICS">Dean (Academics)</option>
                  <option value="ADMIN">System Administrator</option>
                </SelectInput>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Assignment Scope</label>
                <SelectInput
                  aria-label="Assignment scope" value={newScopeType}
                  onChange={(e) => handleNewScopeTypeChange(e.target.value as ScopeType)}
                >
                  <option value="INSTITUTE">Institute</option>
                  <option value="DEPARTMENT">Department</option>
                  <option value="COURSE_OFFERING">Course Instructor</option>
                </SelectInput>
              </div>
            </div>
            {newScopeType !== 'INSTITUTE' && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Target Scope</label>
                <SelectInput aria-label="Scope target" value={newScopeId} onChange={(e) => setNewScopeId(e.target.value)}>
                  {newScopeType === 'DEPARTMENT'
                    ? allDepts?.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))
                    : allOfferings?.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.course.code} — {o.course.title} (Sec {o.section})
                        </option>
                      ))}
                </SelectInput>
              </div>
            )}
            {newRole === 'STUDENT' && (
              <div className="rounded-md border border-border bg-canvas p-3 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Student Profile (Optional)
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Input
                    placeholder="Roll No (e.g., 106126001)"
                    aria-label="Roll number" value={newRollNumber}
                    onChange={(e) => setNewRollNumber(e.target.value)}
                  />
                  <SelectInput aria-label="Student department" required={!!newRollNumber.trim()} value={newStuDeptId} onChange={(e) => {
                    setNewStuDeptId(e.target.value);
                    setNewStuProgId('');
                  }}>
                    <option value="" disabled>Select department</option>
                    {allDepts?.map((d) => (
                      <option key={d.id} value={d.id}>{d.code}</option>
                    ))}
                  </SelectInput>
                  <SelectInput aria-label="Student programme" required={!!newRollNumber.trim()} value={newStuProgId} onChange={(e) => setNewStuProgId(e.target.value)}>
                    <StudentProgrammeOptions programmes={allProgrammes} departmentId={newStuDeptId} />
                  </SelectInput>
                  <div className="grid grid-cols-3 gap-1.5">
                    <Input type="number" title="Admission Year" aria-label="Admission year" value={newAdmissionYear} onChange={(e) => setNewAdmissionYear(e.target.value)} />
                    <Input type="number" title="Semester" min={1} max={16} aria-label="Semester" value={newSemesterNum} onChange={(e) => setNewSemesterNum(e.target.value)} />
                    <Input title="Section" aria-label="Section" value={newSection} onChange={(e) => setNewSection(e.target.value)} />
                  </div>
                </div>
              </div>
            )}
            {(newRole === 'FACULTY' || newRole === 'HOD') && (
              <div className="rounded-md border border-border bg-canvas p-3 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Faculty profile (required)
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Input
                    placeholder="Employee Code"
                    required minLength={2} maxLength={32} aria-label="Employee code" value={newEmpCode}
                    onChange={(e) => setNewEmpCode(e.target.value)}
                  />
                  <Input
                    placeholder="Designation"
                    required minLength={2} maxLength={80} aria-label="Designation" value={newDesignation}
                    onChange={(e) => setNewDesignation(e.target.value)}
                  />
                  <SelectInput required aria-label="Faculty department" value={newScopeType === 'DEPARTMENT' ? newScopeId : newFacDeptId}
                    disabled={newScopeType === 'DEPARTMENT'} onChange={(e) => setNewFacDeptId(e.target.value)}>
                    {allDepts?.map((d) => (
                      <option key={d.id} value={d.id}>{d.code}</option>
                    ))}
                  </SelectInput>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateUserOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createUser.isPending}>
                {createUser.isPending ? 'Creating...' : 'Create User'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* EDIT / RESET PASSWORD DIALOG */}
      <Dialog
        open={editUserModal.open}
        onOpenChange={(open) => setEditUserModal((s) => ({ ...s, open }))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Account &amp; Reset Password</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateUser.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label htmlFor="edit-user-name" className="text-xs font-semibold">
                Full Name
              </label>
              <Input
                id="edit-user-name"
                required
                aria-label="Full name" value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="edit-user-phone" className="text-xs font-semibold">
                Phone Number
              </label>
              <Input
                id="edit-user-phone"
                aria-label="Phone number" value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="+91-431-2503000"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="edit-user-password" className="text-xs font-semibold">
                Reset Password (Optional, min 8 characters)
              </label>
              <Input
                id="edit-user-password"
                type="password"
                minLength={8}
                aria-label="Password" value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="Leave blank to keep existing password"
              />
            </div>
            {editUserModal.user?.studentProfile && (
              <div className="rounded-md border border-border bg-canvas p-3 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Student Profile
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    aria-label="Roll number" value={editRollNumber}
                    onChange={(e) => setEditRollNumber(e.target.value)}
                    placeholder="Roll Number"
                  />
                  <SelectInput aria-label="Student department" required value={editStuDeptId} onChange={(e) => {
                    setEditStuDeptId(e.target.value);
                    setEditStuProgId('');
                  }}>
                    {allDepts?.map((d) => (
                      <option key={d.id} value={d.id}>{d.code}</option>
                    ))}
                  </SelectInput>
                  <SelectInput aria-label="Student programme" required value={editStuProgId} onChange={(e) => setEditStuProgId(e.target.value)}>
                    <StudentProgrammeOptions programmes={allProgrammes} departmentId={editStuDeptId} />
                  </SelectInput>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <Input type="number" min={1} max={16} aria-label="Semester" value={editSemesterNum} onChange={(e) => setEditSemesterNum(e.target.value)} placeholder="Sem" />
                    <Input aria-label="Section" value={editSection} onChange={(e) => setEditSection(e.target.value)} placeholder="Sec" />
                  </div>
                </div>
              </div>
            )}
            {editUserModal.user && (
              <div className="rounded-md border border-border bg-canvas p-3 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  {editUserModal.user.facultyProfile ? 'Faculty profile' : 'Add a faculty profile for a teaching appointment'}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Input
                    required={!!editUserModal.user.facultyProfile || !!editDesignation.trim()} minLength={2} aria-label="Employee code" value={editEmpCode}
                    onChange={(e) => setEditEmpCode(e.target.value)}
                    placeholder="Employee Code"
                  />
                  <Input
                    required={!!editEmpCode.trim()} minLength={2} aria-label="Designation" value={editDesignation}
                    onChange={(e) => setEditDesignation(e.target.value)}
                    placeholder="Designation"
                  />
                  <SelectInput aria-label="Faculty department" value={editFacDeptId} onChange={(e) => setEditFacDeptId(e.target.value)}>
                    {allDepts?.map((d) => (
                      <option key={d.id} value={d.id}>{d.code}</option>
                    ))}
                  </SelectInput>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditUserModal({ open: false, user: null })}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={updateUser.isPending}>
                {updateUser.isPending ? 'Saving...' : 'Save Account'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ASSIGN ROLE DIALOG */}
      <Dialog
        open={assignModal.open}
        onOpenChange={(open) => setAssignModal((s) => ({ ...s, open }))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign Role — {assignModal.user?.fullName}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              assignRole.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Role</label>
                <SelectInput
                  aria-label="Role" value={roleCode}
                  onChange={(e) => {
                    const role = e.target.value as RoleCode;
                    setRoleCode(role);
                    handleAssignScopeTypeChange(role === 'ADMIN' || role === 'DEAN_ACADEMICS' ? 'INSTITUTE' : 'DEPARTMENT');
                  }}
                >
                  <option value="STUDENT">Student</option>
                  <option value="FACULTY">Faculty</option>
                  <option value="HOD">Head of Department</option>
                  <option value="DEAN_ACADEMICS">Dean (Academics)</option>
                  <option value="ADMIN">System Administrator</option>
                </SelectInput>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Assignment Scope</label>
                <SelectInput
                  aria-label="Assignment scope"
                  value={scopeType}
                  onChange={(e) => handleAssignScopeTypeChange(e.target.value as ScopeType)}
                >
                  {roleCode !== 'STUDENT' && <option value="INSTITUTE">Institute</option>}
                  {roleCode !== 'ADMIN' && roleCode !== 'DEAN_ACADEMICS' && <option value="DEPARTMENT">Department</option>}
                  {roleCode === 'FACULTY' && <option value="COURSE_OFFERING">Course Instructor</option>}
                </SelectInput>
              </div>
            </div>
            {scopeType !== 'INSTITUTE' && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Scope Target</label>
                <SelectInput required aria-label="Scope target" value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
                  <option value="">Select a target</option>
                  {scopeType === 'DEPARTMENT'
                    ? allDepts?.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))
                    : allOfferings?.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.course.code} — {o.course.title} (Sec {o.section})
                        </option>
                      ))}
                </SelectInput>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAssignModal({ open: false, user: null })}
              >
                Cancel
              </Button>
              {(roleCode === 'FACULTY' || roleCode === 'HOD') && !assignModal.user?.facultyProfile && (
                <p className="text-sm text-text-secondary">A faculty profile is required. Add staff details in Edit User first.</p>
              )}
              <Button type="submit" disabled={assignRole.isPending ||
                ((roleCode === 'FACULTY' || roleCode === 'HOD') && !assignModal.user?.facultyProfile)}>
                Assign Scoped Role
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* DELEGATION MODAL */}
      <Dialog open={delegModalOpen} onOpenChange={setDelegModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delegate authority</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createDelegation.mutate();
            }}
            className="space-y-3.5"
          >
            <label className="block space-y-1 text-xs font-semibold">
              Authorizing officer
              <SelectInput value={delegatorId} onChange={e => {
                setDelegatorId(e.target.value);
                if (delegateeId === e.target.value) setDelegateeId('');
              }} required>
                <option value="">Select the officer granting authority</option>
                {allUsersLookup?.filter(u => u.isActive).map(u =>
                  <option key={u.id} value={u.id}>{u.fullName} ({u.email})</option>
                )}
              </SelectInput>
            </label>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Delegatee</label>
              <SelectInput
                aria-label="Delegatee" value={delegateeId}
                onChange={(e) => setDelegateeId(e.target.value)}
                required
              >
                <option value="">Select the person receiving authority</option>
                {allUsersLookup?.filter(u => u.isActive && u.id !== delegatorId).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.email})
                  </option>
                ))}
              </SelectInput>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Permission Code</label>
              <Input
                required
                value={delegPerm}
                onChange={(e) => setDelegPerm(e.target.value)}
                placeholder="timetable:approve"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Assignment Scope</label>
                <SelectInput
                  value={delegScopeType}
                  onChange={(e) => handleDelegScopeTypeChange(e.target.value as ScopeType)}
                >
                  <option value="DEPARTMENT">Department</option>
                  <option value="INSTITUTE">Institute</option>
                  <option value="COURSE_OFFERING">Course Instructor</option>
                </SelectInput>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Valid Until (Optional)</label>
                <Input
                  type="datetime-local"
                  value={delegUntil}
                  onChange={(e) => setDelegUntil(e.target.value)}
                />
              </div>
            </div>
            {delegScopeType !== 'INSTITUTE' && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Target Scope</label>
                <SelectInput
                  value={delegScopeId}
                  onChange={(e) => setDelegScopeId(e.target.value)}
                >
                  {delegScopeType === 'DEPARTMENT'
                    ? allDepts?.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))
                    : allOfferings?.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.course.code} — {o.course.title} (Sec {o.section})
                        </option>
                      ))}
                </SelectInput>
              </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-semibold">Reason / Office Order Ref</label>
              <Input
                value={delegReason}
                onChange={(e) => setDelegReason(e.target.value)}
                placeholder="Acting HoD during official leave"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDelegModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createDelegation.isPending}>
                Grant Delegation
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* BULK IMPORT USERS MODAL */}
      <Dialog open={bulkUsersOpen} onOpenChange={setBulkUsersOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import accounts from CSV</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              bulkCreateUsers.mutate();
            }}
            className="space-y-3.5"
          >
            <p className="text-xs text-text-secondary">
              Enter one user per line as{' '}
              <code className="font-mono text-[11px]">email,fullName,password,roleCode,deptCode</code>
              . For faculty and HoDs, append <code>employeeCode,designation</code>. Existing emails are skipped.
            </p>
            <textarea
              rows={6}
              required
              value={bulkUsersCsv}
              onChange={(e) => setBulkUsersCsv(e.target.value)}
              placeholder={'student2@nitt.edu,Priya Nair,Nitt@2026,STUDENT,CSE\nfaculty2@nitt.edu,Dr. V. Karthik,Nitt@2026,FACULTY,CSE,EMP123,Professor'}
              className="w-full rounded-md border border-border bg-canvas-surface px-3 py-2 font-mono text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-[#0F294A]/30"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setBulkUsersOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={bulkCreateUsers.isPending}>
                {bulkCreateUsers.isPending ? 'Importing...' : 'Import Accounts'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {confirmAction && (
        <ConfirmModal
          open={true}
          onOpenChange={(open) => !open && setConfirmAction(null)}
          title={confirmAction.title}
          description={confirmAction.description}
          confirmLabel={confirmAction.confirmLabel}
          isLoading={
            deactivateUser.isPending ||
            reactivateUser.isPending ||
            revokeRole.isPending ||
            revokeDelegation.isPending
          }
          onConfirm={confirmAction.onConfirm}
        />
      )}
    </div>
  );
}

function SettingNumberEditor({
  initialValue,
  min,
  max,
  onSave,
}: {
  initialValue: string;
  min?: number;
  max?: number;
  onSave: (val: string) => void;
}) {
  const [val, setVal] = useState(initialValue);
  return (
    <div className="flex items-center gap-2">
      <Input
        type="number"
        min={min}
        max={max}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        className="w-24 tabular-nums text-right"
      />
      <Button size="sm" variant="outline" onClick={() => onSave(val)}>
        Save
      </Button>
    </div>
  );
}

function SettingTextEditor({
  initialValue,
  onSave,
}: {
  initialValue: string;
  onSave: (val: string) => void;
}) {
  const [val, setVal] = useState(initialValue);
  return (
    <div className="flex items-center gap-2">
      <Input
        value={val}
        onChange={(e) => setVal(e.target.value)}
        placeholder="Leave blank to hide notice..."
        className="w-64 sm:w-72"
      />
      <Button size="sm" variant="outline" onClick={() => onSave(val)}>
        Save
      </Button>
    </div>
  );
}
