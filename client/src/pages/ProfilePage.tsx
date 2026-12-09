import React, { useEffect, useState } from 'react';
import { KeyRound, Shield, UserCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest } from '@/lib/api';
import { formatScopeType } from '@/lib/utils';

export function ProfilePage() {
  const { user, assignments, delegations, hasPermission, refreshSession } = useAuth();
  const { toast } = useToast();

  const canFullEdit = hasPermission('profile:edit_own_full');

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    setFullName(user?.fullName ?? '');
    setPhone(user?.phone ?? '');
    setAvatarUrl(user?.avatarUrl ?? '');
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, string | null> = {
        phone: phone.trim() || null,
        avatarUrl: avatarUrl.trim() || null,
      };
      if (canFullEdit) {
        payload.fullName = fullName.trim();
      }
      await apiRequest('/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await refreshSession();
      toast('Profile updated', {
        description: 'Your profile changes have been saved.',
        variant: 'success',
      });
    } catch (err) {
      toast('Failed to update profile', {
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast('Password too short', {
        description: 'New password must be at least 8 characters.',
        variant: 'error',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('Passwords do not match', {
        description: 'New password and confirmation must match.',
        variant: 'error',
      });
      return;
    }
    setChangingPassword(true);
    try {
      await apiRequest('/profile/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast('Password updated', {
        description: 'Other active refresh sessions have been revoked.',
        variant: 'success',
      });
    } catch (err) {
      toast('Failed to change password', {
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="profile-identity">
        <div aria-hidden="true" className="profile-monogram">{user?.fullName.split(/\s+/).slice(0, 2).map(part => part[0]).join('')}</div>
        <div className="min-w-0"><p className="text-sm text-white/80">My profile</p><h1 className="break-words text-3xl font-semibold">{user?.fullName}</h1><p className="mt-1 break-all text-sm">{user?.email}</p></div>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(290px,.55fr)]">
        {/* Editable Profile Form */}
        <div className="min-w-0 space-y-5">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCheck className="h-4.5 w-4.5 text-[#0F294A] dark:text-[#38BDF8]" />
              Personal Information
            </CardTitle>
            <CardDescription>
              {canFullEdit
                ? 'Update your name, phone number, or avatar.'
                : 'Contact the System Administrator to update your official name or institutional email.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="profile-email" className="text-xs font-semibold text-text-secondary">
                  Institutional Email
                </label>
                <Input id="profile-email" value={user?.email ?? ''} disabled className="font-mono" />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-full-name" className="text-xs font-semibold text-text-secondary">
                  Full Name {!canFullEdit && <span className="text-text-muted">(Read-only)</span>}
                </label>
                <Input
                  id="profile-full-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={!canFullEdit}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-phone" className="text-xs font-semibold text-text-secondary">Phone Number</label>
                <Input
                  id="profile-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91-431-2503000"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-avatar" className="text-xs font-semibold text-text-secondary">Avatar URL</label>
                <Input
                  id="profile-avatar"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>

              <Button className="justify-self-start sm:col-span-2" type="submit" disabled={saving}>
                {saving ? 'Saving Changes...' : 'Save Profile'}
              </Button>
            </form>
          </CardContent>
        </Card>

          {(user?.studentProfile || user?.facultyProfile) && (
            <Card>
              <CardHeader>
                <CardTitle>Institutional Affiliation</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm">
                {user.studentProfile && (
                  <>
                    <div className="flex items-start justify-between gap-6 py-2 border-b border-border">
                      <span className="text-text-muted shrink-0">Roll Number</span>
                      <span className="tabular-nums font-semibold text-right">
                        {user.studentProfile.rollNumber}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-6 py-2 border-b border-border">
                      <span className="text-text-muted shrink-0">Programme</span>
                      <span className="font-medium text-right">{user.programme?.name}</span>
                    </div>
                    <div className="flex items-start justify-between gap-6 py-2 border-b border-border">
                      <span className="text-text-muted shrink-0">Department</span>
                      <span className="font-medium text-right">{user.department?.name}</span>
                    </div>
                    <div className="flex items-start justify-between gap-6 py-2">
                      <span className="text-text-muted shrink-0">Admission / Semester</span>
                      <span className="font-mono text-right">
                        {user.studentProfile.admissionYear} · Sem {user.studentProfile.currentSemester} (Sec{' '}
                        {user.studentProfile.section})
                      </span>
                    </div>
                  </>
                )}
                {user.facultyProfile && (
                  <>
                    <div className="flex items-start justify-between gap-6 py-2 border-b border-border">
                      <span className="text-text-muted shrink-0">Employee Code</span>
                      <span className="tabular-nums font-semibold text-right">
                        {user.facultyProfile.employeeCode}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-6 py-2 border-b border-border">
                      <span className="text-text-muted shrink-0">Designation</span>
                      <span className="font-medium text-right">
                        {user.facultyProfile.designation}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-6 py-2">
                      <span className="text-text-muted shrink-0">Department</span>
                      <span className="font-medium text-right">{user.department?.name}</span>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          )}

        </div>
        {/* Academic Record + Appointments */}
        <div className="min-w-0 space-y-6">


          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-4.5 w-4.5 text-[#B45309] dark:text-[#F59E0B]" />
                Appointments and roles
              </CardTitle>
              <CardDescription>
                Active roles and committee memberships assigned to your account.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2.5">
                {assignments.map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-3.5 py-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-text-primary">{a.roleName}</div>
                      <div className="text-[11px] text-text-secondary">
                        {formatScopeType(a.scopeType)} · {a.scopeLabel}
                      </div>
                    </div>
                    <Badge variant="success" className="self-start sm:self-center shrink-0">
                      Active
                    </Badge>
                  </div>
                ))}
              </div>

              {delegations.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#1D4ED8] dark:text-[#93C5FD]">
                    Current delegations
                  </div>
                  {delegations.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs text-[#1D4ED8] dark:border-[#1D4ED8] dark:bg-[#1E3A8A]/30 dark:text-[#93C5FD]"
                    >
                      <div className="font-medium">{d.scopeLabel || formatScopeType(d.scopeType)}</div>
                      {d.reason && <div className="text-[11px] opacity-90">{d.reason}</div>}
                    </div>
                  ))}
                </div>
              )}


            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="h-4.5 w-4.5 text-[#0F294A] dark:text-[#38BDF8]" />
                Change Password
              </CardTitle>
              <CardDescription>
                Update your account password. Active refresh sessions are revoked on change.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleChangePassword} className="space-y-3.5">
                <div className="space-y-1">
                  <label htmlFor="cur-pwd" className="text-xs font-semibold text-text-secondary">
                    Current Password
                  </label>
                  <Input
                    id="cur-pwd"
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="new-pwd" className="text-xs font-semibold text-text-secondary">
                    New Password
                  </label>
                  <Input
                    id="new-pwd"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="confirm-pwd" className="text-xs font-semibold text-text-secondary">
                    Confirm New Password
                  </label>
                  <Input
                    id="confirm-pwd"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="outline" disabled={changingPassword}>
                  {changingPassword ? 'Updating Password...' : 'Update Password'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
