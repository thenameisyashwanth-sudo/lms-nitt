import React, { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { PasswordChangeDialog, type PasswordOtpSession } from './PasswordChangeDialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest } from '@/lib/api';
import { formatScopeType } from '@/lib/utils';

export function ProfilePage() {
  const { user, assignments, delegations, hasPermission, refreshProfile } = useAuth();
  const { toast } = useToast();

  const canFullEdit = hasPermission('profile:edit_own_full');

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [saving, setSaving] = useState(false);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [avatarImgFailed, setAvatarImgFailed] = useState(false);
  const [otpSession, setOtpSession] = useState<PasswordOtpSession>({
    sent: false,
    deadline: 0,
    devConsoleHint: false,
    currentPassword: '',
  });

  useEffect(() => {
    setFullName(user?.fullName ?? '');
    setPhone(user?.phone ?? '');
    setAvatarUrl(user?.avatarUrl ?? '');
    setAvatarImgFailed(false);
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
      await refreshProfile();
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



  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-5 border-b border-border pb-6">
        <div className="flex min-w-0 items-center gap-4">
        {user?.avatarUrl && !avatarImgFailed ? (
          <img
            src={user.avatarUrl}
            alt={`${user.fullName} avatar`}
            onError={() => setAvatarImgFailed(true)}
            className="h-[4.5rem] w-[4.5rem] shrink-0 rounded-full object-cover border-2 border-[#e9d8ac]/70 bg-white"
          />
        ) : (
          <div aria-hidden="true" className="profile-monogram">
            {user?.fullName.split(/\s+/).slice(0, 2).map(part => part[0]).join('')}
          </div>
        )}
          <div className="min-w-0">
            <p className="text-xs font-medium text-text-secondary">My profile</p>
            <h1 className="mt-1 break-words font-sans text-2xl font-semibold leading-tight text-text-primary">{user?.fullName}</h1>
            <p className="mt-1 break-all text-sm text-text-secondary">{user?.email}</p>
          </div>
        </div>
            <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
              <DialogTrigger asChild><Button variant="outline" className="gap-2"><KeyRound aria-hidden="true" className="h-4 w-4" />Change Password</Button></DialogTrigger>
              {passwordOpen && (
                <PasswordChangeDialog
                  email={user?.email ?? ''}
                  otpSession={otpSession}
                  onOtpIssued={(devConsoleHint, currentPassword) =>
                    setOtpSession({
                      sent: true,
                      deadline: Date.now() + 60_000,
                      devConsoleHint,
                      currentPassword,
                    })
                  }
                  onResetFlow={() =>
                    setOtpSession({ sent: false, deadline: 0, devConsoleHint: false, currentPassword: '' })
                  }
                  onComplete={() => {
                    setOtpSession({ sent: false, deadline: 0, devConsoleHint: false, currentPassword: '' });
                    setPasswordOpen(false);
                  }}
                />
              )}
            </Dialog>
      </header>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {/* Editable Profile Form */}
        <div className="min-w-0 space-y-5">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Personal details</CardTitle>
            <CardDescription>{canFullEdit ? 'Update your name and contact details.' : 'For changes to your official name or email, contact the LMS administrator.'}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="grid gap-5 sm:grid-cols-2">
              {canFullEdit && (
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="profile-full-name" className="text-xs font-semibold text-text-secondary">Full name</label>
                  <Input id="profile-full-name" value={fullName} onChange={e => setFullName(e.target.value)} />
                </div>
              )}
              <div className="space-y-1.5">
                <label htmlFor="profile-phone" className="text-xs font-semibold text-text-secondary">Phone number</label>
                <Input
                  id="profile-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91-431-2503000"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-avatar" className="text-xs font-semibold text-text-secondary">Profile photo URL</label>
                <Input
                  id="profile-avatar"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>

              <Button className="justify-self-start sm:col-span-2" type="submit" disabled={saving}>
                {saving ? 'Saving Changes...' : 'Save changes'}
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
                      <span className="text-text-muted shrink-0">{user.programme?.level === 'PHD' ? 'Admission year' : 'Admission / Semester'}</span>
                      <span className="tabular-nums text-right">
                        {user.studentProfile.admissionYear}
                        {user.programme?.level !== 'PHD' && ` · Sem ${user.studentProfile.currentSemester} (Sec ${user.studentProfile.section})`}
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
              <CardTitle>Appointments and roles</CardTitle>
              <CardDescription>Current teaching, committee and administrative responsibilities.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {assignments.length === 0 && <p className="text-sm text-text-secondary">No current appointments.</p>}
              {[...new Set(assignments.map(a => a.roleName))].map(role => (
                <section key={role}>
                  <h3 className="border-l-2 border-[#b29559] pl-3 font-sans text-base font-semibold text-text-primary">{role}</h3>
                  <ul className="mt-2 divide-y divide-border">
                    {assignments.filter(a => a.roleName === role).map(a => {
                      const scope = formatScopeType(a.scopeType);
                      const prefix = scope + ' — ';
                      const detail = a.scopeLabel?.toLowerCase().startsWith(prefix.toLowerCase())
                        ? a.scopeLabel.slice(prefix.length) : a.scopeLabel;
                      return <li key={a.id} className="py-3">
                        <p className="text-xs font-semibold text-text-secondary">{scope}</p>
                        {detail && <p className="mt-1 break-words text-sm leading-relaxed text-text-primary">{detail}</p>}
                      </li>;
                    })}
                  </ul>
                </section>
              ))}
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


        </div>
      </div>
    </div>
  );
}
