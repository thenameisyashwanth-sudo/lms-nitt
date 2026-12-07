import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, ChevronDown, Eye, EyeOff, GraduationCap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError } from '@/lib/api';

const SHOW_DEV_ACCOUNTS = import.meta.env.VITE_SHOW_DEV_ACCOUNTS === 'true';

const DEMO_ACCOUNTS = [
  { email: 'admin@nitt.edu', role: 'System Administrator' },
  { email: 'dean.acad@nitt.edu', role: 'Dean (Academics)' },
  { email: 'hod.cse@nitt.edu', role: 'HoD CSE · Faculty · Ph.D. Committee' },
  { email: 'faculty.cse@nitt.edu', role: 'Faculty (CS302)' },
  { email: 'student.cse@nitt.edu', role: 'B.Tech CSE Student' },
  { email: 'phd.cse@nitt.edu', role: 'Ph.D. CSE Scholar' },
];

export function LoginPage() {
  const { login } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [campusImgFailed, setCampusImgFailed] = useState(false);
  const [logoImgFailed, setLogoImgFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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

  return (
    <div className="min-h-screen w-full relative flex flex-col items-center justify-center p-4 bg-[#08172E]">
      {/* Full-Bleed Campus Background */}
      {!campusImgFailed && (
        <img
          src="/nitt-campus.jpg"
          alt="NIT Tiruchirappalli Campus"
          onError={() => setCampusImgFailed(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[35%_center]"
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-[#08172E]/55 backdrop-blur-[2px]" />

      {/* Centered Institutional Login Card */}
      <div className="relative z-10 w-full max-w-[420px] rounded-2xl bg-white p-8 shadow-2xl border border-slate-200/80 text-slate-900">
        {/* Top Brand Header */}
        <div>
          {!logoImgFailed ? (
            <img
              src="/nitt-logo.jpg"
              alt="NIT Tiruchirappalli"
              onError={() => setLogoImgFailed(true)}
              className="h-16 w-16 rounded-full object-contain mx-auto bg-white p-0.5 ring-1 ring-slate-200"
            />
          ) : (
            <div className="h-16 w-16 rounded-full bg-[#0B1F3A] text-amber-400 flex items-center justify-center mx-auto">
              <GraduationCap className="h-7 w-7" />
            </div>
          )}
          <h1 className="mt-3 text-center text-base font-semibold text-[#0B1F3A]">
            National Institute of Technology, Tiruchirappalli
          </h1>
          <p className="mt-0.5 text-center text-xs font-medium tracking-[0.16em] uppercase text-slate-500">
            LMS-NITT
          </p>
        </div>

        {error && (
          <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs text-[#BE123C]">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Sign-In Form */}
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700" htmlFor="email">
              Institutional Email
            </label>
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
              placeholder="username@nitt.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-[#0B1F3A]/30"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700" htmlFor="password">
              Password
            </label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 pr-10 focus-visible:ring-[#0B1F3A]/30"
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
            type="submit"
            className="w-full h-11 rounded-lg bg-[#0B1F3A] hover:bg-[#132F57] text-white font-medium"
            disabled={submitting}
          >
            {submitting ? 'Signing in...' : 'Sign In'}
            {!submitting && <ArrowRight className="h-4 w-4" />}
          </Button>
        </form>

        {/* Card Footer */}
        <div className="mt-5 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
          Account or access issues? Contact the LMS System Administrator.
        </div>

        {/* Dev Quick-Fill (Collapsed by default, gated by env) */}
        {SHOW_DEV_ACCOUNTS && (
          <details className="group mt-4 border-t border-slate-100 pt-3">
            <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-medium text-slate-500 hover:text-slate-800">
              <span>Developer Quick Sign-In</span>
              <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-2.5 grid grid-cols-1 gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => fillDemo(acc.email)}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:border-[#0B1F3A] hover:bg-white transition-colors"
                >
                  <span className="font-mono text-[11px] font-medium text-[#0B1F3A] truncate">
                    {acc.email}
                  </span>
                  <span className="text-[10px] text-slate-500 ml-2 shrink-0">{acc.role}</span>
                </button>
              ))}
            </div>
          </details>
        )}
      </div>

      {/* Footer Credit Below Card */}
      <p className="relative z-10 text-xs text-white/85 text-center mt-4">
        Office of the Dean (Academic) · NIT Tiruchirappalli
      </p>
    </div>
  );
}
