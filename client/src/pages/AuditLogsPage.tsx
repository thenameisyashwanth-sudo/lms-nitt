import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, SelectInput } from '@/components/ui/input';
import { PaginationBar, TableSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import {
  formatAuditAction,
  formatAuditModule,
  formatAuditScope,
  formatTimestamp,
} from '@/lib/utils';
import { AuditLogEntry, AuditScope } from '@/types/lms';

const SCOPE_BADGE: Record<AuditScope, 'default' | 'info' | 'warning' | 'danger'> = {
  OWN: 'default',
  DEPARTMENT: 'info',
  ACADEMIC_WORKFLOW: 'warning',
  SYSTEM: 'danger',
};

export function AuditLogsPage() {
  const { hasPermission } = useAuth();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['audit-logs', page, search, moduleFilter, fromDate, toDate],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (search.trim()) params.set('search', search.trim());
      if (moduleFilter) params.set('module', moduleFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      return apiRequest<AuditLogEntry[]>(`/audit-logs?${params.toString()}`);
    },
  });

  const scopeLabel = hasPermission('audit:view_system')
    ? 'Institute-Wide Records'
    : hasPermission('audit:view_academic')
    ? 'Academic & Departmental Records'
    : hasPermission('audit:view_department')
    ? 'Department Records'
    : 'Personal Activity';

  const personal = scopeLabel === 'Personal Activity';
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="workspace-title flex items-center gap-2">
            {personal ? 'My activity' : 'Activity Logs'}
          </h1>
          <p className="text-sm text-text-secondary mt-0.5">
            Search sign-ins and changes to institute records.
          </p>
        </div>
        <Badge variant="navy">{scopeLabel}</Badge>
      </div>

      <Card className="audit-register">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>Recent Activity</CardTitle>
              <CardDescription>
                Select an entry to see who made the change and what was recorded.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-text-muted" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search action, actor, or record..."
                  className="pl-8"
                />
              </div>
              <SelectInput
                aria-label="Filter activity by category"
                value={moduleFilter}
                onChange={(e) => {
                  setModuleFilter(e.target.value);
                  setPage(1);
                }}
                className="w-40"
              >
                <option value="">All Categories</option>
                <option value="IDENTITY">Authentication</option>
                <option value="PROFILE">Profile</option>
                <option value="ACADEMIC_DATA">Academics</option>
                <option value="LEARNING_MATERIALS">Learning Materials</option>
                <option value="TIMETABLE">Timetable</option>
                <option value="ASSESSMENT">Assessments &amp; Marks</option>
                <option value="ADMINISTRATION">Administration</option>
              </SelectInput>
              <Input
                type="date"
                aria-label="From date"
                title="From date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="w-36 text-xs"
              />
              <Input
                type="date"
                aria-label="To date"
                title="To date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="w-36 text-xs"
              />
              {(fromDate || toDate || moduleFilter || search) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSearch('');
                    setModuleFilter('');
                    setFromDate('');
                    setToDate('');
                    setPage(1);
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : error ? (
            <div className="p-8 text-center text-sm text-[#BE123C]">
              {(error as Error).message}
            </div>
          ) : !data?.data.length ? (
            <div className="p-10 text-center text-sm text-text-muted">
              No activity records found.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[820px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    <th className="w-9 px-3 py-3" />
                    <th className="w-40 px-3 py-3">Timestamp</th>
                    <th className="w-52 px-3 py-3">User</th>
                    <th className="px-3 py-3">Action</th>
                    <th className="w-32 px-3 py-3">Category</th>
                    <th className="w-28 px-3 py-3">Level</th>
                    {!personal && <th className="w-32 px-3 py-3 whitespace-nowrap">IP Address</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-[13px]">
                  {data.data.map((log) => {
                    const isOpen = expandedId === log.id;
                    return (
                      <React.Fragment key={log.id}>
                        <tr
                          tabIndex={0}
                          aria-expanded={isOpen}
                          onClick={() => setExpandedId(isOpen ? null : log.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setExpandedId(isOpen ? null : log.id);
                            }
                          }}
                          className="cursor-pointer hover:bg-canvas-subtle/60 transition-colors h-12 focus:outline-none focus-visible:bg-canvas-subtle"
                        >
                          <td className="px-3 text-text-muted">
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums text-xs tabular-nums whitespace-nowrap text-text-secondary">
                            {formatTimestamp(log.createdAt)}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-text-primary truncate max-w-[190px]">
                              {log.actor?.fullName ?? 'System'}
                            </div>
                            <div className="tabular-nums text-[11px] text-text-muted truncate max-w-[190px]">
                              {log.actor?.email ?? '—'}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-[#0F294A] dark:text-[#38BDF8]">
                              {formatAuditAction(log.action)}
                            </div>
                            <div className="text-[11px] text-text-muted">
                              {log.entityType}
                              {!personal && log.entityId ? ` · ${log.entityId.slice(0, 8)}...` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-text-secondary whitespace-nowrap">
                            {formatAuditModule(log.module)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <Badge variant={SCOPE_BADGE[log.auditScope]}>
                              {formatAuditScope(log.auditScope)}
                            </Badge>
                          </td>
                          {!personal && <td className="px-3 py-2.5 tabular-nums text-xs text-text-muted whitespace-nowrap">
                            {log.ipAddress ?? '—'}
                          </td>}
                        </tr>
                        {isOpen && (
                          <tr className="bg-canvas">
                            <td colSpan={personal ? 6 : 7} className="px-6 py-4 border-t border-border">
                              <div className="mb-3 flex flex-wrap items-center gap-3 text-[11px] text-text-muted">
                                <span>
                                  Event Code:{' '}
                                  <code className="rounded bg-canvas-surface border border-border px-1.5 py-0.5 tabular-nums text-text-secondary">
                                    {log.action}
                                  </code>
                                </span>
                                {!personal && log.entityId && (
                                  <span>
                                    Record ID:{' '}
                                    <code className="rounded bg-canvas-surface border border-border px-1.5 py-0.5 tabular-nums text-text-secondary">
                                      {log.entityId}
                                    </code>
                                  </span>
                                )}
                              </div>
                              <div className="grid md:grid-cols-2 gap-4">
                                <div>
                                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#BE123C] dark:text-[#FDA4AF]">
                                    Previous State
                                  </div>
                                  <pre className="rounded-md border border-border bg-canvas-surface p-3 tabular-nums text-xs overflow-x-auto max-h-60 text-text-secondary">
                                    {log.oldValue
                                      ? JSON.stringify(log.oldValue, null, 2)
                                      : 'null (New record / No prior state)'}
                                  </pre>
                                </div>
                                <div>
                                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#047857] dark:text-[#6EE7B7]">
                                    Updated State
                                  </div>
                                  <pre className="rounded-md border border-border bg-canvas-surface p-3 tabular-nums text-xs overflow-x-auto max-h-60 text-text-secondary">
                                    {log.newValue
                                      ? JSON.stringify(log.newValue, null, 2)
                                      : 'null (Record removed / No new state)'}
                                  </pre>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <PaginationBar meta={data?.meta ?? null} onPageChange={setPage} />
        </CardContent>
      </Card>
    </div>
  );
}
