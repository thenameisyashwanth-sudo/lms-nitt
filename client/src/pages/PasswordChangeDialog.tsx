import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useToast } from '@/context/ToastContext';
import { apiRequest, ApiClientError, setAccessToken } from '@/lib/api';

export interface PasswordOtpSession {
  sent: boolean;
  deadline: number;
  devConsoleHint: boolean;
  currentPassword: string;
}

function PasswordInputField({
  label,
  value,
  onChange,
  autoComplete,
  minLength,
  maxLength = 128,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  autoComplete: string;
  minLength?: number;
  maxLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="block text-sm space-y-1">
      <span>{label}</span>
      <span className="relative block">
        <Input
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={maxLength}
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="pr-9"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary p-1"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </span>
    </label>
  );
}

export function PasswordChangeDialog({
  email,
  otpSession,
  onOtpIssued,
  onResetFlow,
  onComplete,
}: {
  email: string;
  otpSession: PasswordOtpSession;
  onOtpIssued: (devConsoleHint: boolean, currentPassword: string) => void;
  onResetFlow: () => void;
  onComplete: () => void;
}) {
  const [currentPassword, setCurrent] = useState(otpSession.currentPassword);
  const [code, setCode] = useState('');
  const [newPassword, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(() =>
    otpSession.deadline > 0 ? Math.max(0, Math.ceil((otpSession.deadline - Date.now()) / 1000)) : 0
  );
  const mounted = useRef(true);
  const codeInput = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!otpSession.sent) return;
    setSeconds(
      otpSession.deadline > 0 ? Math.max(0, Math.ceil((otpSession.deadline - Date.now()) / 1000)) : 0
    );
    codeInput.current?.focus();
    const timer = window.setInterval(() => {
      setSeconds(
        otpSession.deadline > 0
          ? Math.max(0, Math.ceil((otpSession.deadline - Date.now()) / 1000))
          : 0
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpSession.sent, otpSession.deadline]);

  async function submit(event: FormEvent, resend = false) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (otpSession.sent && !resend) {
      if (newPassword === currentPassword) {
        setError('New password must be different from your current password.');
        return;
      }
      if (newPassword !== confirmation) {
        setError('The new passwords do not match.');
        return;
      }
    }
    setBusy(true);
    try {
      if (!otpSession.sent || resend) {
        const res = await apiRequest<{ sent: boolean; devConsoleHint?: boolean }>(
          '/profile/change-password/code',
          { method: 'POST', body: JSON.stringify({ currentPassword }) }
        );
        if (!mounted.current) return;
        onOtpIssued(Boolean(res.data?.devConsoleHint), currentPassword);
        setSeconds(60);
        setCode('');
        codeInput.current?.focus();
      } else {
        const res = await apiRequest<{ passwordChanged: boolean; accessToken?: string }>(
          '/profile/change-password',
          {
            method: 'POST',
            body: JSON.stringify({ currentPassword, newPassword, code }),
          }
        );
        if (res.data?.accessToken) {
          setAccessToken(res.data.accessToken);
        }
        toast('Your password has been updated.', {
          description: 'Active sessions on other devices have been signed out.',
          variant: 'success',
        });
        if (mounted.current) onComplete();
      }
    } catch (err) {
      if (mounted.current) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to complete the request. Please try again.'
        );
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <DialogContent className="w-[calc(100%-2rem)] max-w-md">
      <DialogHeader>
        <DialogTitle>Change Password</DialogTitle>
        <DialogDescription>
          {otpSession.sent
            ? `Enter the six-digit code sent to ${email}. It expires in 10 minutes.`
            : 'Confirm your current password to request an email verification code.'}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        {!otpSession.sent ? (
          <PasswordInputField
            label="Current password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={setCurrent}
          />
        ) : (
          <>
            {otpSession.devConsoleHint && (
              <p className="rounded-md border border-amber-300/60 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                Local development mode (no SMTP server): check the LMS server console for your 6-digit verification code.
              </p>
            )}
            <label className="block text-sm space-y-1">
              <span>Verification code</span>
              <Input
                ref={codeInput}
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <PasswordInputField
              label="New password"
              autoComplete="new-password"
              minLength={8}
              value={newPassword}
              onChange={setPassword}
            />
            <PasswordInputField
              label="Confirm new password"
              autoComplete="new-password"
              minLength={8}
              value={confirmation}
              onChange={setConfirmation}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || seconds > 0}
                onClick={(e) => submit(e, true)}
              >
                {seconds > 0 ? `Resend code in ${seconds}s` : 'Resend code'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setError('');
                  setCode('');
                  onResetFlow();
                }}
              >
                Start over
              </Button>
            </div>
            <p className="text-[11px] text-text-muted">
              Updating your password will sign out active sessions on other devices.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? 'Please wait...' : otpSession.sent ? 'Update Password' : 'Send Verification Code'}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
