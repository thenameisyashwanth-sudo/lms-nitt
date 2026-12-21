import type { PhdScholarItem } from '@/types/lms';

const labels = {
  UNASSIGNED: 'Awaiting guide assignment by HoD',
  ASSIGNED: 'Awaiting supervisor proposal',
  SUBMITTED: 'Awaiting Dean selection',
  RETURNED: 'Returned to the supervisor',
  CONSTITUTED: 'Committee constituted',
  EXISTING: 'Existing committee',
};

export function CommitteeStatus({ scholar }: { scholar: PhdScholarItem }) {
  const { status } = scholar.panel;
  const count = scholar.committees.length;
  const incomplete = (status === 'EXISTING' || status === 'CONSTITUTED') && count < 5;
  const tone = incomplete || status === 'RETURNED'
    ? 'bg-amber-600 dark:bg-amber-400'
    : status === 'CONSTITUTED' ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-sky-600 dark:bg-sky-400';
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium leading-5 text-text-secondary">
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${tone}`} />
      {incomplete ? 'Committee incomplete' : labels[status]}
      <span className="border-l border-border pl-2 font-normal tabular-nums">{count} of 5 members</span>
    </span>
  );
}
