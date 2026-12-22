import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import './academicTools.css';

export type EventPreview = {
  title: string;
  startDate: string;
  endDate: string;
  category: string;
  audience: string;
  description: string;
  location: string;
  startTime?: string;
  endTime?: string;
  semesterId?: string;
  departmentId: string;
};

type Proposal = {
  id: string;
  actionType: string;
  reason: string;
  before?: EventPreview;
  after?: EventPreview;
  status: string;
  reviewNote: string;
  departmentId: string;
};

function Preview({
  event,
  label,
  terms,
}: {
  event?: EventPreview;
  label: string;
  terms: { id: string; name: string }[];
}) {
  return (
    <div className="rounded-xl border border-border/80 bg-canvas p-3.5 text-sm">
      <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-text-muted">{label}</h4>
      {event ? (
        <div className="space-y-1">
          <strong className="block text-text-primary">{event.title}</strong>
          <p className="text-xs font-medium text-text-secondary">
            {event.startDate} {event.startTime} – {event.endDate} {event.endTime}
          </p>
          <p className="text-xs text-text-muted">
            {[
              event.category,
              event.audience,
              terms.find((t) => t.id === event.semesterId)?.name,
              event.location,
            ]
              .filter(Boolean)
              .join(' · ')
              .replaceAll('_', ' ')}
          </p>
          {event.description && <p className="text-xs text-text-secondary">{event.description}</p>}
        </div>
      ) : (
        <p className="text-xs italic text-text-muted">None</p>
      )}
    </div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  PENDING: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  APPROVED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  REJECTED: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
};

export function CalendarRequests({
  scope,
  dean,
  departments,
  terms,
  refresh,
}: {
  scope: string;
  dean: boolean;
  departments: { id: string; code: string }[];
  terms: { id: string; name: string }[];
  refresh: () => void;
}) {
  const path = '/calendar/change-requests';
  const list = useQuery({
    queryKey: ['calendar-requests', scope],
    queryFn: async () => (await apiRequest<Proposal[]>(path)).data,
    refetchInterval: 30000,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const items = list.data?.filter((r) => !dean || r.status === 'PENDING') ?? [];

  return (
    <details className="cal-panel no-print p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-text-primary">
        <span>{dean ? 'Pending HoD calendar requests' : 'My department change requests'}</span>
        <span className="rounded-full bg-[#0B1F3A]/10 px-2.5 py-0.5 text-xs font-bold text-[#0B1F3A] dark:bg-sky-500/20 dark:text-sky-300">
          {items.length}
        </span>
      </summary>
      <div className="mt-4 space-y-4 border-t border-border/70 pt-4">
        {list.isError && (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            Requests unavailable.
          </p>
        )}
        {!items.length && <p className="text-sm text-text-secondary">No requests to display.</p>}
        {items.map((r) => (
          <section
            key={r.id}
            className="space-y-3 rounded-xl border border-border bg-canvas-subtle/30 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-text-primary">
                {departments.find((d) => d.id === r.departmentId)?.code} · {r.actionType}
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  STATUS_STYLE[r.status] ?? 'bg-canvas-subtle text-text-secondary'
                }`}
              >
                {r.status}
              </span>
            </div>
            <p className="text-sm text-text-secondary">{r.reason}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Preview label="Current" event={r.before} terms={terms} />
              <Preview label="Proposed" event={r.after} terms={terms} />
            </div>
            {r.reviewNote && (
              <p className="text-xs font-medium text-text-secondary">Dean’s remarks · {r.reviewNote}</p>
            )}
            {dean && (
              <form
                className="flex flex-wrap items-center gap-2 pt-1"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
                  setBusy(true);
                  setError('');
                  try {
                    await apiRequest(path + '/' + r.id + '/decision', {
                      method: 'POST',
                      body: JSON.stringify({
                        decision,
                        reviewNote: new FormData(e.currentTarget).get('note'),
                      }),
                    });
                    await list.refetch();
                    refresh();
                  } catch (err) {
                    setError((err as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <input
                  name="note"
                  className="cal-field min-w-48 flex-1"
                  aria-label="Dean remarks"
                  placeholder="Remarks (optional)"
                  maxLength={500}
                />
                <Button type="submit" value="APPROVE" disabled={busy}>
                  Approve
                </Button>
                <Button type="submit" value="REJECT" variant="outline" disabled={busy}>
                  Reject
                </Button>
              </form>
            )}
          </section>
        ))}
        {error && (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
