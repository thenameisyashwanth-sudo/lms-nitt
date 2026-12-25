import type { PhdScholarItem } from '@/types/lms';
import { doctoralLabel } from '@/lib/utils';
import { CommitteeStatus } from './CommitteeStatus';

const date = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const displayDate = (value: string | null) => value ? date.format(new Date(value)) : 'Awaiting date';

export function ResearchRecord({ scholar }: { scholar: PhdScholarItem }) {
  const members = [...scholar.committees].sort((a,b) =>
    Number(b.committeeRole === 'GUIDE') - Number(a.committeeRole === 'GUIDE'));
  return (
    <article className="overflow-hidden rounded-xl border border-border bg-canvas-surface">
      <header className="border-b border-border bg-teal-50/60 p-5 dark:bg-teal-950/30 sm:px-7">
        <p className="text-sm font-medium text-text-secondary">{scholar.rollNumber} · {scholar.department.name}</p>
        <h2 className="mt-1 text-xl font-semibold text-text-primary">{scholar.user.fullName}</h2>
        <p className="mt-1 text-sm text-text-secondary">Ph.D. Scholar Lifecycle System · Sample record</p>
      </header>
      <div className="p-5 sm:p-7">
        <dl className="grid gap-6 sm:grid-cols-2">
          {[
            ['Research area', scholar.researchArea || 'Awaiting details'],
            ['Registration mode', scholar.phdMode ? doctoralLabel(scholar.phdMode) : 'Awaiting details'],
            ['Registration date', displayDate(scholar.provisionalRegDate)],
            ['Expected completion', displayDate(scholar.expectedCompletionDate)],
          ].map(([label,value]) => <div key={label}>
            <dt className="text-sm text-text-secondary">{label}</dt>
            <dd className="mt-1 break-words font-medium text-text-primary">{value}</dd>
          </div>)}
        </dl>
        <div className="mb-5 mt-7 flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-6">
          <h3 className="font-semibold">Supervision and doctoral committee</h3>
          <CommitteeStatus scholar={scholar} />
        </div>
        <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {!members.some(m => m.committeeRole === 'GUIDE') && <div><dt className="text-sm text-text-secondary">Research guide</dt><dd>Awaiting details</dd></div>}
          {members.map(m => <div key={m.id} className="border-l-2 border-[#b29559] pl-3">
            <dt className="text-sm text-text-secondary">{doctoralLabel(m.committeeRole)}</dt>
            <dd className="mt-1 font-medium">{m.faculty.user.fullName}</dd>
          </div>)}
        </dl>
      </div>
    </article>
  );
}
