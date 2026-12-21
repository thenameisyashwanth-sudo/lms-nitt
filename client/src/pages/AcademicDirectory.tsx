import { CommitteeStatus } from './CommitteeStatus';
import { useState, type ReactNode } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, SelectInput } from '@/components/ui/input';
import type { PhdScholarItem, ProjectItem } from '@/types/lms';

type RecordItem = PhdScholarItem | ProjectItem;

interface Props<T extends RecordItem> {
  items: T[];
  role?: string;
  children: (item: T) => ReactNode;
}

function studentOf(item: RecordItem) {
  return 'student' in item ? item.student : item;
}

export function AcademicDirectory<T extends RecordItem>({ items, role, children }: Props<T>) {
  const [department, setDepartment] = useState('');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const dean = role === 'DEAN_ACADEMICS';
  if (!dean && role !== 'HOD') return items.map(children);

  const projects = items.length > 0 && 'student' in items[0];
  const noun = projects ? 'project' : 'scholar';
  const query = search.trim().toLowerCase();
  const groups = new Map<string, { name: string; matches: T[] }>();
  for (const item of items) {
    const { department: dept, user, rollNumber } = studentOf(item);
    const group = groups.get(dept.code) ?? { name: dept.name, matches: [] };
    groups.set(dept.code, group);
    if (department && dept.code !== department) continue;
    const fields = [user.fullName, rollNumber, user.email];
    if ('student' in item) fields.push(item.title, item.supervisor.user.fullName);
    if (fields.some(value => value.toLowerCase().includes(query))) group.matches.push(item);
  }
  const departments = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  const results = departments.flatMap(([code, { name, matches }]) => {
    matches.sort((a, b) => studentOf(a).user.fullName.localeCompare(studentOf(b).user.fullName));
    return matches.length ? [{ code, name, matches }] : [];
  });
  const total = results.reduce((n, group) => n + group.matches.length, 0);

  return (
    <>
      <section aria-label={projects ? "Find a project" : "Find a Ph.D. scholar"} className="rounded-lg border border-border bg-canvas-surface p-4 sm:p-5">
        <div className={dean ? "grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto]" : "grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto]"}>
          {dean && (
            <label className="grid min-w-0 gap-2 text-sm font-medium">
              Department
              <SelectInput value={department} onChange={e => setDepartment(e.target.value)}>
                <option value="">All departments</option>
                {departments.map(([code, group]) => (
                  <option key={code} value={code}>{code} — {group.name}</option>
                ))}
              </SelectInput>
            </label>
          )}
          <label className="grid min-w-0 gap-2 text-sm font-medium">
            {projects ? 'Search projects' : 'Search scholars'}
            <span className="relative">
              <Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-text-muted" />
              <Input type="search" className="pl-10" placeholder={projects ? 'Student, roll number, title or supervisor' : 'Name, roll number or email'}
                value={search} onChange={e => setSearch(e.target.value)} />
            </span>
          </label>
          <Button variant="outline" disabled={!department && !search}
            onClick={() => { setDepartment(''); setSearch(''); setExpanded(null); }}>
            {dean ? 'Clear filters' : 'Clear search'}
          </Button>
        </div>
        <p role="status" className="mt-3 text-xs text-text-secondary">
          {total ? `${total} of ${items.length} ${noun}${items.length === 1 ? '' : 's'}` : `No matching ${noun}s. Try a different search.`}
        </p>
      </section>
      {results.map(({ code, name, matches }) => (
        <section key={code} className="overflow-hidden rounded-lg border border-border bg-canvas-surface">
          <h2 className="flex items-center gap-3 border-b border-border bg-canvas-subtle px-4 py-3 text-sm font-semibold sm:px-5">
            <span className="border-l-2 border-[#b29559] pl-3">{code} · {name}</span>
            <span className="ml-auto whitespace-nowrap text-xs font-normal text-text-secondary">
              {matches.length} {noun}{matches.length === 1 ? '' : 's'}
            </span>
          </h2>
          <div className="divide-y divide-border">
            {matches.map(s => {
              const student = studentOf(s);
              const open = expanded === s.id;
              return (
                <div key={s.id}>
                  <button type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : s.id)}
                    className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-4 text-left text-sm hover:bg-canvas-subtle focus-visible:ring-2 focus-visible:ring-inset sm:grid-cols-[1fr_10rem_auto] sm:px-5">
                    <span className="min-w-0 break-words font-medium">{student.user.fullName}
                      {'student' in s ? (
                        <span className="mt-1 block text-xs font-normal text-text-secondary">{s.title} · {s.academicTerm}</span>
                      ) : !open && <span className="mt-1 block"><CommitteeStatus scholar={s} /></span>}
                    </span>
                    <span className="text-xs tabular-nums text-text-secondary">{student.rollNumber}</span>
                    <ChevronDown aria-hidden className={`col-start-2 row-start-1 row-span-2 h-4 w-4 sm:col-start-3 sm:row-span-1 ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && children(s)}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
