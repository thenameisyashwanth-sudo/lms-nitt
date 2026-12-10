import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useToast } from '@/context/ToastContext';
import { apiRequest, ApiClientError } from '@/lib/api';

export function PasswordChangeDialog({ email, onComplete }: { email: string; onComplete: () => void }) {
  const [sent, setSent] = useState(false);
  const [currentPassword, setCurrent] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const deadline = useRef(0);
  const mounted = useRef(true);
  const codeInput = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!sent) return;
    codeInput.current?.focus();
    const timer = window.setInterval(() => setSeconds(Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [sent]);

  async function submit(event: FormEvent, resend = false) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (sent && !resend && newPassword !== confirmation) {
      setError('The new passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      if (!sent || resend) {
        await apiRequest('/profile/change-password/code', { method: 'POST', body: JSON.stringify({ currentPassword }) });
        if (!mounted.current) return;
        deadline.current = Date.now() + 60000;
        setSeconds(60);
        setCode('');
        setSent(true);
        codeInput.current?.focus();
      } else {
        await apiRequest('/profile/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword, code }) });
        toast('Your password has been updated.', { variant: 'success' });
        if (mounted.current) onComplete();
      }
    } catch (err) {
      if (mounted.current) setError(err instanceof ApiClientError ? err.message : 'Unable to complete the request. Please try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return <DialogContent className="w-[calc(100%-2rem)] max-w-md">
    <DialogHeader>
      <DialogTitle>Change Password</DialogTitle>
      <DialogDescription>{sent ? `Enter the six-digit code for ${email}. It expires in 10 minutes.` : 'Confirm your current password to request an email verification code.'}</DialogDescription>
    </DialogHeader>
    <form onSubmit={submit} className="space-y-4">
      {!sent ? <label className="block text-sm">Current password
        <Input type="password" autoComplete="current-password" required value={currentPassword} onChange={e => setCurrent(e.target.value)} />
      </label> : <>
        <label className="block text-sm">Verification code
          <Input ref={codeInput} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e => setCode(e.target.value)} />
        </label>
        <label className="block text-sm">New password
          <Input type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={newPassword} onChange={e => setPassword(e.target.value)} />
        </label>
        <label className="block text-sm">Confirm new password
          <Input type="password" autoComplete="new-password" required value={confirmation} onChange={e => setConfirmation(e.target.value)} />
        </label>
        <Button type="button" variant="outline" disabled={busy || seconds > 0} onClick={e => submit(e, true)}>
          {seconds > 0 ? `Resend code in ${seconds}s` : 'Resend code'}
        </Button>
      </>}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div><Button type="submit" disabled={busy}>{busy ? 'Please wait?' : sent ? 'Update Password' : 'Send Verification Code'}</Button></div>
    </form>
  </DialogContent>;
}
