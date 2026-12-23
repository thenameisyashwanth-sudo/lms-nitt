import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatDay } from './DayChanges';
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

// PHD_MILESTONE → Phd milestone, short codes such as UG stay as they are
const sentence = (code?: string) =>
  !code || code.length < 4
    ? code
    : (code[0] + code.slice(1).toLowerCase()).replaceAll('_', ' ').replace(/^(Pg|Phd|Btp|Cr)\b/, (m) =>
        m === 'Phd' ? 'Ph.D.' : m.toUpperCase(),
      );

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
    <div className="rounded-lg border border-border bg-canvas p-3.5 text-sm">
      <h4 className="mb-1.5 text-xs font-semibold text-text-muted">{label}</h4>
      {event ? (
        <div className="space-y-1">
          <strong className="block text-text-primary">{event.title}</strong>
          <p className="text-xs font-medium text-text-secondary">
            {[
              [formatDay(event.startDate), event.startTime],
              [event.endDate !== event.startDate && formatDay(event.endDate), event.endTime],
            ]
              .map((part) => part.filter(Boolean).join(' '))
              .filter(Boolean)
              .join(' – ')}
          </p>
          <p className="text-xs text-text-muted">
            {[
              sentence(event.category),
              sentence(event.audience),
              terms.find((t) => t.id === event.semesterId)?.name,
              event.location,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {event.description && <p className="text-xs text-text-secondary">{event.description}</p>}
        </div>
      ) : (
        <p className="text-xs italic text-text-muted">None</p>
      )}
    </div>
  );
}

const STATUS_BADGE: Record<string, 'warning' | 'success' | 'danger'> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
};
const ACTION_LABEL: Record<string, string> = {
  ADD: 'Add event',
  UPDATE: 'Edit event',
  REMOVE: 'Remove event',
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
    <Card className="no-print overflow-hidden">
      <details className="att-details">
        <summary className="px-4 py-4 text-text-primary sm:px-5">
          <span>{dean ? 'Pending HoD calendar requests' : 'My department change requests'}</span>
          <Badge variant={dean && items.length ? 'warning' : 'navy'} className="ml-auto">
            {items.length}
          </Badge>
          <ChevronDown aria-hidden="true" />
        </summary>
        <div className="space-y-4 border-t border-border p-4 sm:p-5">
          {list.isError && (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
              Requests unavailable.
            </p>
          )}
          {!items.length && <p className="text-sm text-text-secondary">No requests to display.</p>}
          {items.map((r) => (
            <section
              key={r.id}
              className="space-y-3 rounded-lg border border-border border-l-4 border-l-[#b29559] bg-canvas-surface p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-text-primary">
                  {departments.find((d) => d.id === r.departmentId)?.code} · {ACTION_LABEL[r.actionType] ?? r.actionType}
                </h3>
                <Badge variant={STATUS_BADGE[r.status] ?? 'default'}>{sentence(r.status)}</Badge>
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
                  <Input
                    name="note"
                    className="h-9 min-w-0 flex-1 basis-full sm:basis-48"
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
    </Card>
  );
}
