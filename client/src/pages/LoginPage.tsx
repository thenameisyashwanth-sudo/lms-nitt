import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, ChevronDown, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandCrest } from '@/components/ui/brand-crest';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest } from '@/lib/api';

const SHOW_DEV_ACCOUNTS = import.meta.env.DEV && import.meta.env.VITE_SHOW_DEV_ACCOUNTS === 'true';

const officeAccounts = [
  { email: 'director.demo@nitt.edu', role: 'Director' },
  { email: 'registrar.demo@nitt.edu', role: 'Registrar' },
  { email: 'admin@nitt.edu', role: 'System Administrator' },
  { email: 'dean.acad@nitt.edu', role: 'Dean (Academics)' },
];

const demoDepartments = ['ARCH', 'CE', 'CL', 'CSE', 'ECE', 'EE', 'ICE', 'MECH', 'MME', 'PROD'];
function accounts(code: string, prefix: string, count: number, role: string) {
  return Array.from({ length: count }, (_, i) => ({
    email: `${prefix}${i ? i + 1 : ''}.${code.toLowerCase()}@nitt.edu`,
    role,
  }));
}

const demoGroups = SHOW_DEV_ACCOUNTS ? [
  { label: 'Institute offices', members: officeAccounts },
  {
    label: 'Ph.D. scholars',
    members: demoDepartments.flatMap(code => accounts(code, 'phd', ['CSE','ARCH','ECE','MECH'].includes(code) ? 2 : 1, code)),
  },
  ...demoDepartments.map(code => ({
    label: code,
    members: [
      ...accounts(code, 'hod', 1, code === 'CSE' ? 'HoD · Faculty · Committee' : 'HoD'),
      ...accounts(code, 'faculty', code === 'CSE' ? 4 : 3, 'Faculty'),
      ...accounts(code, 'student', code === 'CSE' ? 6 : 5, code === 'ARCH' ? 'B.Arch.' : 'B.Tech.'),
    ],
  })),
] : [];

export function LoginPage() {
  const demoPanel = React.useRef<HTMLDetailsElement>(null);
  const signInButton = React.useRef<HTMLButtonElement>(null);
  const { login } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Forgot password dialog state
  const [resetOpen, setResetOpen] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');
  const [resetShowPass, setResetShowPass] = useState(false);
  const [resetDevHint, setResetDevHint] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      toast('Signed in successfully', {
        description: 'Welcome back to LMS-NITT.',
        variant: 'success',
      });
      navigate('/');
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to sign in. Verify your credentials and network connection.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword('Nitt@2026');
    setError(null);
  };

  const openResetModal = () => {
    setResetEmail(email.trim());
    setResetStep('request');
    setResetCode('');
    setResetNewPass('');
    setResetConfirmPass('');
    setResetDevHint(false);
    setResetError(null);
    setResetOpen(true);
  };

  const handleRequestResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetBusy(true);
    try {
      const res = await apiRequest<{ requested: boolean; devConsoleHint?: boolean }>(
        '/auth/forgot-password/code',
        { method: 'POST', body: JSON.stringify({ email: resetEmail.trim() }) },
        false
      );
      setResetDevHint(Boolean(res.data?.devConsoleHint));
      setResetStep('confirm');
    } catch (err) {
      setResetError(
        err instanceof ApiClientError ? err.message : 'Unable to send reset code.'
      );
    } finally {
      setResetBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    if (resetNewPass !== resetConfirmPass) {
      setResetError('The new passwords do not match.');
      return;
    }
    setResetBusy(true);
    try {
      await apiRequest(
        '/auth/forgot-password/reset',
        {
          method: 'POST',
          body: JSON.stringify({
            email: resetEmail.trim(),
            code: resetCode.trim(),
            newPassword: resetNewPass,
          }),
        },
        false
      );
      toast('Password reset successfully', {
        description: 'You can now sign in with your new password.',
        variant: 'success',
      });
      setEmail(resetEmail.trim());
      setPassword('');
      setResetOpen(false);
    } catch (err) {
      setResetError(
        err instanceof ApiClientError ? err.message : 'Unable to reset password.'
      );
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <main className="grid min-h-screen bg-[#faf9f6] text-[#132c36] lg:grid-cols-[1.1fr_1fr]">
      <section className="relative isolate flex min-h-[200px] flex-col justify-between overflow-hidden bg-[#163942] px-6 py-6 text-white sm:px-10 lg:min-h-screen lg:p-14">
        <img alt="" src="/nitt-campus.jpg" className="absolute inset-0 -z-20 h-full w-full object-cover object-[35%_center]" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#071e28]/85 via-[#071e28]/10 to-[#071e28]/95" />
        <header className="flex items-start gap-3 sm:items-center sm:gap-4">
          <BrandCrest className="mt-1 h-12 w-12 sm:mt-0 lg:h-14 lg:w-14" />
          <div className="min-w-0 space-y-1 border-l border-[#e4bb77]/60 pl-3 sm:pl-4">
            <p lang="ta" className="text-[13px] font-medium leading-relaxed text-white sm:text-sm">
              தேசிய தொழில்நுட்பக் கழகம், திருச்சிராப்பள்ளி
            </p>
            <p lang="hi" className="text-sm font-medium leading-relaxed text-white sm:text-base">
              राष्ट्रीय प्रौद्योगिकी संस्थान, तिरुचिरापल्ली
            </p>
            <p lang="en" className="text-sm font-semibold leading-snug text-white sm:text-base">
              National Institute of Technology, Tiruchirappalli
            </p>
          </div>
        </header>
        <div className="mt-6 lg:mt-32">
          <div className="mb-4 h-1 w-12 bg-[#e4bb77]" />
          <h1 className="font-serif text-3xl leading-[1.04] tracking-tight sm:text-4xl lg:max-w-md lg:text-6xl">Learning Management System</h1>
          <p className="mt-3 text-sm text-white/90">Office of the Dean (Academic)</p>
        </div>
      </section>
      <section aria-labelledby="signin-title" className="flex items-center justify-center px-6 py-10 sm:px-12 lg:py-16">
        <div className="w-full max-w-sm">
          <h2 id="signin-title" className="font-sans text-3xl font-semibold tracking-tight text-[#0B1F3A] lg:text-4xl">Sign in</h2>
          <p className="mt-2.5 text-sm leading-6 text-slate-600">Use your institutional email to access the LMS.</p>
        {error && (
          <div role="alert" className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs text-[#BE123C]">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Sign-In Form */}
        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700" htmlFor="email">
              Institutional email
            </label>
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
              placeholder="username@nitt.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-12 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-[#0B1F3A]/30"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700" htmlFor="password">
                Password
              </label>
              <button
                type="button"
                onClick={openResetModal}
                className="text-xs font-medium text-[#174650] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3A]/30 rounded"
              >
                Forgot password?
              </button>
            </div>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 pr-10 focus-visible:ring-[#0B1F3A]/30"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F3A]/30"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <Button
            ref={signInButton}
            type="submit"
            className="w-full h-12 rounded-lg bg-[#174650] hover:bg-[#103841] text-white font-medium"
            disabled={submitting}
          >
            {submitting ? 'Signing in...' : 'Sign in'}
            {!submitting && <ArrowRight className="h-4 w-4" />}
          </Button>
        </form>

        {/* Card Footer */}
        <div className="mt-5 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
          For help signing in, contact the LMS administrator.
        </div>

        {/* Dev Quick-Fill (Collapsed by default, gated by env) */}
        {SHOW_DEV_ACCOUNTS && (
          <details ref={demoPanel} className="group/demo mt-4 border-t border-slate-200 pt-3">
            <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-slate-600 hover:text-[#0B1F3A]">
              Development accounts
              <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open/demo:rotate-180" />
            </summary>
            <div className="mt-3 max-h-[45vh] divide-y divide-slate-200 overflow-y-auto rounded-md border border-slate-200 bg-white text-[#0B1F3A]">
              {demoGroups.map(({ label, members }) => (
                <details key={label} className="group/accounts">
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-sm font-semibold hover:bg-slate-50 group-open/accounts:bg-slate-100 focus-visible:outline-offset-[-2px]">
                    {label}
                    <span className="ml-auto text-xs font-normal tabular-nums text-slate-600">{members.length}</span>
                    <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open/accounts:rotate-180" />
                  </summary>
                  {members.map(account => (
                    <button
                      key={account.email}
                      type="button"
                      onClick={() => {
                        fillDemo(account.email);
                        setShowPassword(false);
                        if (demoPanel.current) demoPanel.current.open = false;
                        signInButton.current?.focus();
                      }}
                      className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-slate-100 px-3 py-3 text-left text-xs hover:bg-slate-50 focus-visible:outline-offset-[-2px]"
                    >
                      <span className="font-medium [overflow-wrap:anywhere]">{account.email}</span>
                      <span className="text-slate-600">{account.role}</span>
                    </button>
                  ))}
                </details>
              ))}
            </div>
          </details>
        )}
      </div>

      </section>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md bg-white text-slate-900">
          <DialogHeader>
            <DialogTitle>Reset Password</DialogTitle>
            <DialogDescription>
              {resetStep === 'request'
                ? 'Enter your institutional email address to receive a six-digit password reset code.'
                : `Enter the six-digit code sent to ${resetEmail} and choose a new password.`}
            </DialogDescription>
          </DialogHeader>

          {resetStep === 'request' ? (
            <form onSubmit={handleRequestResetCode} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700" htmlFor="reset-email">
                  Institutional email
                </label>
                <Input
                  id="reset-email"
                  type="email"
                  required
                  placeholder="username@nitt.edu"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  className="bg-white text-slate-900 border-slate-200"
                />
              </div>
              {resetError && (
                <p role="alert" className="text-xs text-[#BE123C]">
                  {resetError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setResetOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={resetBusy}
                  className="bg-[#174650] hover:bg-[#103841] text-white"
                >
                  {resetBusy ? 'Sending...' : 'Send Reset Code'}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleConfirmReset} className="space-y-4">
              {resetDevHint && (
                <p className="rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Local development mode (no SMTP server): check the LMS server console for your 6-digit verification code.
                </p>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700" htmlFor="reset-code">
                  Verification code
                </label>
                <Input
                  id="reset-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  className="bg-white text-slate-900 border-slate-200 font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700" htmlFor="reset-new-pass">
                  New password
                </label>
                <div className="relative">
                  <Input
                    id="reset-new-pass"
                    type={resetShowPass ? 'text' : 'password'}
                    minLength={8}
                    maxLength={128}
                    required
                    value={resetNewPass}
                    onChange={(e) => setResetNewPass(e.target.value)}
                    className="bg-white text-slate-900 border-slate-200 pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setResetShowPass((p) => !p)}
                    aria-label={resetShowPass ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {resetShowPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700" htmlFor="reset-confirm-pass">
                  Confirm new password
                </label>
                <Input
                  id="reset-confirm-pass"
                  type={resetShowPass ? 'text' : 'password'}
                  minLength={8}
                  maxLength={128}
                  required
                  value={resetConfirmPass}
                  onChange={(e) => setResetConfirmPass(e.target.value)}
                  className="bg-white text-slate-900 border-slate-200"
                />
              </div>
              {resetError && (
                <p role="alert" className="text-xs text-[#BE123C]">
                  {resetError}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={resetBusy}
                  onClick={() => {
                    setResetStep('request');
                    setResetError(null);
                  }}
                >
                  Change email
                </Button>
                <Button
                  type="submit"
                  disabled={resetBusy}
                  className="bg-[#174650] hover:bg-[#103841] text-white"
                >
                  {resetBusy ? 'Resetting...' : 'Reset Password'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
