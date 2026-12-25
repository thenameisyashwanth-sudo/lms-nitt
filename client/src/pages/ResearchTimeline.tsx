import { useEffect, useState } from 'react';
import { indiaToday, researchTimeline } from '@/lib/researchTimeline';
import type { PhdScholarItem } from '@/types/lms';

const date = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

export function ResearchTimeline({ scholar }: { scholar: PhdScholarItem }) {
  const [today, setToday] = useState(indiaToday);
  useEffect(() => {
    const refresh = () => setToday(indiaToday());
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const plan = researchTimeline(scholar.provisionalRegDate, scholar.expectedCompletionDate, today);
  const pct = plan?.percent ?? 0;
  const tone = pct >= 90 ? 'bg-rose-600 dark:bg-rose-400'
    : pct >= 75 ? 'bg-amber-600 dark:bg-amber-400'
    : pct >= 50 ? 'bg-blue-600 dark:bg-blue-400' : 'bg-emerald-700 dark:bg-emerald-400';
  return (
    <section aria-label="Research timeline" className="grid overflow-hidden rounded-xl border border-teal-900/15 bg-gradient-to-br from-white to-[#edf8f5] dark:border-teal-100/15 dark:from-[#162637] dark:to-[#112f35] md:grid-cols-[minmax(0,1.85fr)_minmax(16rem,1fr)]">
      <div className="flex min-w-0 flex-col justify-center px-5 py-5 sm:px-7 sm:py-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <h2 className="font-semibold text-text-primary">Research timeline</h2>
          <span className="text-xs text-text-secondary">Sample dates</span>
        </div>
        {plan ? <>
          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-xl font-semibold tracking-tight tabular-nums text-text-primary sm:text-2xl">{plan.label}</p>
            <span className="text-sm tabular-nums text-text-secondary">{pct}% elapsed</span>
          </div>
          <div role="progressbar" aria-label="Planned time elapsed" aria-valuenow={pct}
            className="my-4 h-1.5 rounded-full bg-[#d5e5e5] dark:bg-slate-600">
            <div className={'relative h-full rounded-full ' + tone} style={{ width: pct + '%' }}>
              <span className={'absolute right-0 top-1/2 h-3 w-3 -translate-y-1/2 translate-x-1/2 rounded-full ring-2 ring-white dark:ring-slate-800 ' + tone} />
            </div>
          </div>
          <div className="flex justify-between gap-3 text-xs text-text-secondary">
            <p>Registration<strong className="mt-1 block text-sm font-medium text-text-primary">{date.format(plan.start)}</strong></p>
            <p className="text-right">Expected completion<strong className="mt-1 block text-sm font-medium text-text-primary">{date.format(plan.end)}</strong></p>
          </div>
        </> : <p className="mt-2 text-sm text-text-secondary">
          The countdown will appear when registration and expected completion dates are available.
        </p>}
      </div>
      <figure className="relative isolate flex flex-col justify-center overflow-hidden bg-gradient-to-br from-[#103c47] via-[#13545a] to-[#26736e] px-6 pb-16 pt-5 sm:px-8">
        <span aria-hidden="true" className="h-7 font-serif text-5xl leading-none text-[#ffda93]">“</span>
        <blockquote className="max-w-sm text-balance font-serif text-lg leading-snug text-white">
          {pct >= 75 ? 'Look back at the questions you started with. What can you answer today?' : 'Every careful observation brings your next question into focus.'}
        </blockquote>
        <span aria-hidden="true" className="absolute bottom-0 right-[16%] -z-10 h-12 w-12 rounded-full bg-[#ffd38c] shadow-[0_0_28px_#ffda9340]" />
        <svg aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 h-16 w-full" viewBox="0 0 400 80" preserveAspectRatio="none">
          <path fill="#78bbb0" opacity=".5" d="M0 48 Q60 10 138 46 T264 39 T400 23 V80 H0Z" />
          <path fill="#398580" d="M0 20 Q76 65 158 50 T290 42 T400 30 V80 H0Z" />
          <path fill="#1d6267" d="M0 62 Q88 19 195 56 T400 37 V80 H0Z" />
          <path fill="#103c47" d="M0 59 Q98 93 226 66 T400 61 V80 H0Z" />
        </svg>
      </figure>
    </section>
  );
}
