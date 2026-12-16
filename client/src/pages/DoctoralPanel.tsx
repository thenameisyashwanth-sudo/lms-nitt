import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SelectInput } from '@/components/ui/input';
import type { PhdScholarItem } from '@/types/lms';

type Person = {
  id: string;
  name: string;
  designation: string;
  departmentId: string;
  code: string;
  professor: boolean;
};
type Details = PhdScholarItem['panel'] & {
  people: Person[];
  chairId?: string;
  internalIds: string[];
  alliedIds: string[];
  reason?: string;
};
const labels = {
  UNASSIGNED: 'Awaiting guide assignment',
  ASSIGNED: 'Awaiting supervisor proposal',
  SUBMITTED: 'Awaiting Dean selection',
  RETURNED: 'Returned to the supervisor',
  CONSTITUTED: 'Committee constituted',
  EXISTING: 'Existing committee',
};

export function DoctoralPanel({ scholar, refresh }: { scholar: PhdScholarItem; refresh: () => void }) {
  const { activeAssignment: a, user } = useAuth();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [returning, setReturning] = useState(false);
  const { status, revision, guideId } = scholar.panel;
  const hod =
    a?.roleCode === 'HOD' && (a.scopeType === 'INSTITUTE' || a.scopeId === scholar.department.id);
  const dean = a?.roleCode === 'DEAN_ACADEMICS';
  const guide =
    scholar.isCommitteeMember &&
    scholar.committees.some((m) => m.facultyId === guideId && m.faculty.user.id === user?.id);
  const assign = hod && status === 'UNASSIGNED';
  const submit = guide && (status === 'ASSIGNED' || status === 'RETURNED');
  const decide = dean && !guide && status === 'SUBMITTED';
  const view = status === 'SUBMITTED' && (guide || hod);
  const action = assign
    ? 'Assign research guide'
    : submit
      ? 'Propose committee'
      : decide
        ? 'Select members'
        : view
          ? 'View proposal'
          : null;
  const path = '/phd/scholars/' + scholar.id + '/panel';
  const details = useQuery({
    queryKey: ['doctoral-panel', scholar.id, a?.id, revision],
    enabled: open && !!action,
    queryFn: async () => (await apiRequest<Details>(path)).data,
  });
  const mutation = useMutation({
    mutationFn: async () => {
      const data = assign
        ? { action: 'assign', guideId: choices[0] }
        : submit
          ? {
              action: 'submit',
              chairId: choices[0],
              internalIds: choices.slice(1, 4),
              alliedIds: choices.slice(4),
            }
          : returning
            ? { action: 'return', reason }
            : { action: 'constitute', internalIds: choices.slice(0, 2), alliedId: choices[2] };
      await apiRequest(path, { method: 'POST', body: JSON.stringify({ ...data, revision }) });
    },
    onSuccess: () => {
      setOpen(false);
      toast(
        assign
          ? 'Research guide assigned'
          : submit
            ? 'Proposal sent to the Dean'
            : returning
              ? 'Returned to supervisor'
              : 'Committee constituted',
        { variant: 'success' },
      );
      refresh();
    },
    onError: () => refresh(),
  });
  const data = details.data;
  const people = data?.people ?? [];
  const same = people.filter((f) => f.departmentId === scholar.department.id);
  const name = (f: Person) => f.name + ' · ' + f.code + ' · ' + f.designation;
  const describe = (id?: string) => {
    const person = people.find((p) => p.id === id);
    return person ? name(person) : 'Unavailable faculty member';
  };
  const field = (index: number, label: string, options: Person[]) => (
    <label className="block space-y-1 text-sm font-medium" key={index}>
      <span>{label}</span>
      <SelectInput
        required
        value={choices[index] ?? ''}
        onChange={(e) => {
          const next = [...choices];
          next[index] = e.target.value;
          setChoices(next);
        }}
      >
        <option value="">Select faculty member</option>
        {options
          .filter((f) => f.id !== guideId)
          .map((f) => (
            <option value={f.id} key={f.id} disabled={choices.includes(f.id) && choices[index] !== f.id}>
              {name(f)}
            </option>
          ))}
      </SelectInput>
    </label>
  );
  if (status === 'EXISTING') return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border py-3">
      <p className="text-sm font-medium text-text-secondary">{labels[status]}</p>
      {action && (
        <Button
          size="sm"
          variant={view && !decide ? 'outline' : 'default'}
          onClick={() => {
            setChoices([]);
            setReason('');
            setReturning(false);
            mutation.reset();
            setOpen(true);
          }}
        >
          {action}
        </Button>
      )}
      <Dialog open={open && !!action} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{returning ? 'Return proposal' : action}</DialogTitle>
            <p className="text-sm text-text-secondary">
              {scholar.user.fullName} · {scholar.rollNumber} · {scholar.department.code}
            </p>
            {scholar.researchArea && <p className="text-sm">{scholar.researchArea}</p>}
          </DialogHeader>
          {details.isLoading && <p>Loading faculty…</p>}
          {details.isError && <p role="alert">Unable to load this panel. Please reopen it.</p>}
          {data && data.revision !== revision && (
            <Button
              onClick={() => {
                setOpen(false);
                refresh();
              }}
            >
              Refresh changed panel
            </Button>
          )}
          {data && data.revision === revision && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if ((assign || submit || decide) && !mutation.isPending) mutation.mutate();
              }}
            >
              {assign && field(0, 'Research guide', same)}
              {submit && (
                <>
                  {data.reason && (
                    <p className="border-l-2 border-amber-600 pl-3 text-sm break-words">
                      Dean’s comments — {data.reason}
                    </p>
                  )}
                  {field(
                    0,
                    'Chairperson · Institute Professor',
                    people.filter((p) => p.professor),
                  )}
                  <fieldset className="space-y-2">
                    <legend className="font-semibold">Same department · Dean selects two</legend>
                    {[1, 2, 3].map((i) => field(i, 'Internal nominee ' + i, same))}
                  </fieldset>
                  <fieldset className="space-y-2">
                    <legend className="font-semibold">Allied departments · Dean selects one</legend>
                    {[4, 5].map((i) =>
                      field(
                        i,
                        'Allied nominee ' + (i - 3),
                        people.filter((p) => p.departmentId !== scholar.department.id),
                      ),
                    )}
                  </fieldset>
                  <p className="text-sm text-text-secondary">
                    The Dean receives your proposal directly. The HoD receives a copy.
                  </p>
                </>
              )}
              {(view || decide) && (
                <>
                  <p className="text-sm">
                    <strong>Supervisor</strong> ·{' '}
                    {scholar.committees.find((m) => m.facultyId === guideId)?.faculty.user.fullName}
                  </p>
                  <p className="text-sm">
                    <strong>Chairperson</strong> · {describe(data.chairId)}
                  </p>
                  {[data.internalIds, data.alliedIds].map((ids, i) => (
                    <fieldset key={i} className="space-y-2 border-t border-border pt-2">
                      <legend className="pr-2 font-semibold">
                        {i ? 'Allied department · one seat' : 'Same department · two seats'}
                      </legend>
                      {ids.map((id) => (
                        <label key={id} className="flex items-center gap-3 text-sm py-1">
                          {decide && !returning && (
                            <input
                              type={i ? 'radio' : 'checkbox'}
                              name={i ? 'allied' : 'internal'}
                              checked={choices.includes(id)}
                              disabled={
                                !people.some((p) => p.id === id) ||
                                (!i && !!choices[0] && !!choices[1] && !choices.includes(id))
                              }
                              onChange={(e) => {
                                const next = [...choices];
                                if (i) next[2] = id;
                                else if (e.target.checked) next[next[0] ? 1 : 0] = id;
                                else next[next.indexOf(id)] = '';
                                setChoices(next);
                              }}
                            />
                          )}
                          {describe(id)}
                        </label>
                      ))}
                    </fieldset>
                  ))}
                  {returning && (
                    <label className="block text-sm">
                      Reason for returning the proposal
                      <textarea
                        className="mt-2 w-full rounded border border-border bg-canvas p-3"
                        required
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </label>
                  )}
                </>
              )}
              {mutation.isError && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                  {mutation.error.message}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
                {decide && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={mutation.isPending}
                    onClick={() => setReturning(!returning)}
                  >
                    {returning ? 'Back to selection' : 'Return for revision'}
                  </Button>
                )}
                {(assign || submit || decide) && (
                  <Button
                    type="submit"
                    disabled={
                      mutation.isPending ||
                      (decide &&
                        (returning ? !reason.trim() : !choices[0] || !choices[1] || !choices[2]))
                    }
                  >
                    {assign
                      ? 'Confirm assignment'
                      : submit
                        ? 'Send to Dean'
                        : returning
                          ? 'Send to supervisor'
                          : 'Constitute committee'}
                  </Button>
                )}
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
