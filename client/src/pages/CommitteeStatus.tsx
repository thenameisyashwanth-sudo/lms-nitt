import type { PhdScholarItem } from '@/types/lms';

export function CommitteeStatus({ scholar }: { scholar: PhdScholarItem }) {
  return <span className="text-sm font-medium text-text-secondary">
    {scholar.committeeFormed ? 'Committee constituted' : 'Committee formation pending'}
  </span>;
}
