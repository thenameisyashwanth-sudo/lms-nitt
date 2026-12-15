import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, SelectInput } from '@/components/ui/input';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { PaginationBar, TableSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import {
  formatAuditAction,
  formatAuditModule,
  formatAuditScope,
  formatTimestamp,
} from '@/lib/utils';
import { AuditLogEntry } from '@/types/lms';

export function AuditLogsPage() {
  const { hasPermission, user, activeAssignment } = useAuth();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['audit-logs', user?.id, activeAssignment?.id, page, search, moduleFilter, fromDate, toDate],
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
    ? 'Institute-wide activity'
    : hasPermission('audit:view_academic')
    ? 'Academic and departmental activity'
    : hasPermission('audit:view_department')
    ? 'Department activity'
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
        {!personal && <div className="border-l-2 border-[#b29559] pl-3 text-sm text-text-secondary">{scopeLabel}</div>}
      </div>

      <Card>
        <section aria-label="Activity filters" className="border-b border-border p-4 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[2fr_1.4fr_1fr_1fr]">
            <label className="grid min-w-0 gap-2 text-sm font-medium">
              Search records
              <span className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-muted" />
                <Input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Action, name or record"
                  className="w-full pl-10"
                />
              </span>
            </label>
            <label className="grid min-w-0 gap-2 text-sm font-medium">
              Service area
              <SelectInput
                aria-label="Filter activity by category"
                value={moduleFilter}
                onChange={(e) => {
                  setModuleFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full"
              >
                <option value="">All service areas</option>
                {['IDENTITY', 'PROFILE', 'ACADEMIC_DATA', 'LEARNING_MATERIALS', 'TIMETABLE', 'ASSESSMENT', 'PROJECTS', 'PHD', 'ADMINISTRATION', 'SECURITY'].map(area => (
                  <option key={area} value={area}>{formatAuditModule(area)}</option>
                ))}
              </SelectInput>
            </label>
            <label className="grid min-w-0 gap-2 text-sm font-medium">
              From date
              <Input
                type="date"
                aria-label="From date"
                title="From date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="w-full min-w-0"
              />
            </label>
            <label className="grid min-w-0 gap-2 text-sm font-medium">
              To date
              <Input
                type="date"
                aria-label="To date"
                title="To date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="w-full min-w-0"
              />
            </label>
          </div>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div><h2 className="text-lg font-semibold text-text-primary">Activity register</h2>
            <p className="mt-1 text-xs text-text-secondary">Select an entry for details</p>
          </div>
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
                  Clear filters
                </Button>
              )}

        </div>

        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : isError ? (
            <QueryErrorState error={error} onRetry={() => void refetch()} />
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
                    <th className="w-40 px-3 py-3">Date and time</th>
                    <th className="w-52 px-3 py-3">User</th>
                    <th className="px-3 py-3">Action</th>
                    <th className="w-32 px-3 py-3">Service area</th>
                    <th className="w-28 px-3 py-3">Record scope</th>
                    {!personal && <th className="w-32 px-3 py-3 whitespace-nowrap">IP address</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-[13px]">
                  {data.data.map((log) => {
                    const isOpen = expandedId === log.id;
                    return (
                      <React.Fragment key={log.id}>
                        <tr
                          tabIndex={0}
                          role="button"
                          aria-label={`${isOpen ? 'Collapse' : 'Expand'} activity details for ${formatAuditAction(log.action)}`}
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
                          <td className="px-3 py-2.5 tabular-nums text-xs whitespace-nowrap text-text-secondary">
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
                            <span className="text-sm text-text-secondary">{formatAuditScope(log.auditScope)}</span>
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
                                  Event reference:{' '}
                                  <code className="rounded bg-canvas-surface border border-border px-1.5 py-0.5 tabular-nums text-text-secondary">
                                    {log.action}
                                  </code>
                                </span>
                                {!personal && log.entityId && (
                                  <span>
                                    Record reference:{' '}
                                    <code className="rounded bg-canvas-surface border border-border px-1.5 py-0.5 tabular-nums text-text-secondary">
                                      {log.entityId}
                                    </code>
                                  </span>
                                )}
                              </div>
                              <div className="grid md:grid-cols-2 gap-4">
                                <div>
                                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#BE123C] dark:text-[#FDA4AF]">
                                    Before the change
                                  </div>
                                  <pre className="rounded-md border border-border bg-canvas-surface p-3 tabular-nums text-xs overflow-x-auto max-h-60 text-text-secondary">
                                    {log.oldValue != null
                                      ? JSON.stringify(log.oldValue, null, 2)
                                      : 'No previous details available.'}
                                  </pre>
                                </div>
                                <div>
                                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#047857] dark:text-[#6EE7B7]">
                                    After the change
                                  </div>
                                  <pre className="rounded-md border border-border bg-canvas-surface p-3 tabular-nums text-xs overflow-x-auto max-h-60 text-text-secondary">
                                    {log.newValue != null
                                      ? JSON.stringify(log.newValue, null, 2)
                                      : 'No updated details available.'}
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
