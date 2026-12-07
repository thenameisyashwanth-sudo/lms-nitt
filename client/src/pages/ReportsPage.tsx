import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Database,
  FileBarChart2,
  FileSpreadsheet,
  Printer,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { TableSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { ApiClientError, apiRequest, downloadAuthorizedFile } from '@/lib/api';
import { formatAuditModule, formatScopeType, formatTimestamp } from '@/lib/utils';
import { AdministrativeReportResponse, ReportExportHistoryItem } from '@/types/lms';

export function ReportsPage() {
  const { activeAssignment } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const reportQuery = useQuery({
    queryKey: ['administrative-report'],
    queryFn: async () =>
      (await apiRequest<AdministrativeReportResponse>('/reports/administrative')).data,
  });

  const historyQuery = useQuery({
    queryKey: ['report-exports-history'],
    queryFn: async () =>
      apiRequest<ReportExportHistoryItem[]>('/reports/history?page=1&limit=15'),
  });

  const report = reportQuery.data;

  const scopeBadgeText =
    report?.scopeMode === 'DEPARTMENT'
      ? `Department Report · ${report.breakdown?.[0]?.departmentCode ?? activeAssignment?.scopeLabel ?? ''}`
      : report?.scopeMode === 'INSTITUTE'
      ? 'Institute Academic Report'
      : 'System Operations Report';

  const handleExportCsv = async () => {
    try {
      await downloadAuthorizedFile(
        '/reports/administrative/export?format=csv',
        `lms-nitt-${(report?.scopeMode ?? 'report').toLowerCase()}-report.csv`
      );
      qc.invalidateQueries({ queryKey: ['report-exports-history'] });
      toast('Administrative report exported', { variant: 'success' });
    } catch (err) {
      toast('Export failed', {
        description: err instanceof ApiClientError ? err.message : 'Unable to export report',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Official Print Letterhead (Visible when printing) */}
      <div className="hidden print:flex items-center justify-between border-b-2 border-[#0B1F3A] pb-4 mb-6">
        <div className="flex items-center gap-3">
          <img
            src="/nitt-logo.jpg"
            alt="NIT Tiruchirappalli"
            className="h-14 w-14 rounded-full object-contain"
          />
          <div>
            <div className="text-base font-bold text-[#0B1F3A]">
              National Institute of Technology, Tiruchirappalli
            </div>
            <div className="text-xs text-slate-600">
              LMS-NITT · {scopeBadgeText}
            </div>
          </div>
        </div>
        <div className="text-right text-[11px] font-mono text-slate-600">
          Generated: {formatTimestamp(report?.generatedAt)}
        </div>
      </div>

      {/* Screen Header */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[24px] font-semibold tracking-[-0.02em] flex items-center gap-2">
              <FileBarChart2 className="h-5 w-5 text-[#0F294A] dark:text-[#38BDF8]" />
              Reports &amp; Exports
            </h1>
            {report && <Badge variant="navy">{scopeBadgeText}</Badge>}
          </div>
          <p className="text-sm text-text-secondary mt-0.5">
            Scoped institutional operational metrics, official CSV exports, and export history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={handleExportCsv}
            className="bg-[#0B1F3A] hover:bg-[#132F57] text-white"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export CSV
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print Official Report
          </Button>
        </div>
      </div>

      {reportQuery.isLoading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : !report ? (
        <Card className="p-10 text-center text-sm text-[#BE123C]">
          Unable to load administrative report.
        </Card>
      ) : report.scopeMode === 'SYSTEM' && report.technicalSummary ? (
        /* ADMIN SYSTEM OPERATIONS VIEW */
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-l-4 border-l-[#0F294A]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-text-muted">Active / Total Accounts</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
                    {report.technicalSummary.activeUsers}{' '}
                    <span className="text-sm text-text-muted">
                      / {report.technicalSummary.totalUsers}
                    </span>
                  </p>
                </div>
                <Users className="h-5 w-5 text-[#0F294A] dark:text-[#38BDF8]" />
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-[#B45309]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-text-muted">Active Delegations</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
                    {report.technicalSummary.activeDelegations}
                  </p>
                </div>
                <ShieldCheck className="h-5 w-5 text-[#B45309]" />
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-[#047857]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-text-muted">Materials Storage</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
                    {report.technicalSummary.storageUsedMb} MB
                  </p>
                  <p className="text-[11px] text-text-muted">
                    {report.technicalSummary.totalMaterials} materials ·{' '}
                    {report.technicalSummary.totalMaterialVersions} versions
                  </p>
                </div>
                <Database className="h-5 w-5 text-[#047857]" />
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-[#1D4ED8]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-text-muted">Audit Log Events</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
                    {report.technicalSummary.totalAuditEvents}
                  </p>
                  <p className="text-[11px] text-text-muted">
                    {report.technicalSummary.settingsCount} configured flags
                  </p>
                </div>
                <FileBarChart2 className="h-5 w-5 text-[#1D4ED8]" />
              </CardContent>
            </Card>
          </div>

          <div className="grid lg:grid-cols-2 gap-5">
            <Card>
              <CardHeader>
                <CardTitle>Active Role Assignments</CardTitle>
                <CardDescription>Distribution across institutional roles</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3 text-right">Active Assignments</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {(report.usersByRole ?? []).map((r) => (
                        <tr key={r.roleCode} className="h-11">
                          <td className="px-4 font-medium">{r.roleName}</td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {r.activeAssignments}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Audit Volume by Category</CardTitle>
                <CardDescription>Recorded system activity across modules</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        <th className="px-4 py-3">Module</th>
                        <th className="px-4 py-3 text-right">Events</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-sm">
                      {(report.auditByModule ?? []).map((m) => (
                        <tr key={m.module} className="h-11">
                          <td className="px-4 font-medium">{formatAuditModule(m.module)}</td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {m.eventCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        /* HOD DEPARTMENT / DEAN INSTITUTE REPORT VIEW */
        report.totals && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="border-l-4 border-l-[#0F294A]">
                <CardContent className="p-4">
                  <p className="text-xs text-text-muted">Courses &amp; Enrolments</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
                    {report.totals.coursesCount}{' '}
                    <span className="text-sm text-text-muted">
                      / {report.totals.enrolmentsCount}
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-text-secondary">
                    {report.totals.facultyCount} faculty · {report.totals.offeringsCount} offerings
                  </p>
                </CardContent>
              </Card>
              <Card className="border-l-4 border-l-[#047857]">
                <CardContent className="p-4">
                  <p className="text-xs text-text-muted">Timetables</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
                    {report.totals.publishedTimetables}{' '}
                    <span className="text-sm text-text-muted">Published</span>
                  </p>
                  <p className="mt-1 text-[11px] text-text-secondary">
                    {report.totals.draftTimetables} active draft(s)
                  </p>
                </CardContent>
              </Card>
              <Card className="border-l-4 border-l-[#B45309]">
                <CardContent className="p-4">
                  <p className="text-xs text-text-muted">Assessments &amp; Corrections</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
                    {report.totals.publishedMarks}{' '}
                    <span className="text-sm text-text-muted">
                      / {report.totals.totalMarks} marks
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-text-secondary">
                    {report.totals.lockedComponents}/{report.totals.totalComponents} locked ·{' '}
                    {report.totals.pendingCorrections} pending corrections
                  </p>
                </CardContent>
              </Card>
              <Card className="border-l-4 border-l-[#1D4ED8]">
                <CardContent className="p-4">
                  <p className="text-xs text-text-muted">Projects &amp; Ph.D.</p>
                  <p className="mt-1 text-2xl font-semibold font-mono tabular-nums">
                    {report.totals.projectReviewsCount}{' '}
                    <span className="text-sm text-text-muted">reviews</span>
                  </p>
                  <p className="mt-1 text-[11px] text-text-secondary">
                    {report.totals.phdScholarsCount} Ph.D. scholars ·{' '}
                    {report.totals.phdEvaluationsPublished} published evals
                  </p>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="h-4.5 w-4.5 text-[#0F294A] dark:text-[#38BDF8]" />
                  Departmental Breakdown
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                        <th className="px-4 py-3">Department</th>
                        <th className="px-4 py-3 text-right">Courses</th>
                        <th className="px-4 py-3 text-right">Enrolments</th>
                        <th className="px-4 py-3 text-right">Faculty</th>
                        <th className="px-4 py-3 text-right">Timetables (Pub/Draft)</th>
                        <th className="px-4 py-3 text-right">Assessments (Lock/Total)</th>
                        <th className="px-4 py-3 text-right">Published Marks</th>
                        <th className="px-4 py-3 text-right">Ph.D. Scholars</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-[13px]">
                      {(report.breakdown ?? []).map((row) => (
                        <tr key={row.departmentId} className="h-12 hover:bg-canvas-subtle/50">
                          <td className="px-4">
                            <span className="font-mono font-semibold text-[#0F294A] dark:text-[#38BDF8]">
                              {row.departmentCode}
                            </span>
                            <span className="ml-2 text-text-secondary">{row.departmentName}</span>
                          </td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {row.coursesCount}
                          </td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {row.enrolmentsCount}
                          </td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {row.facultyCount}
                          </td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {row.publishedTimetables} / {row.draftTimetables}
                          </td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {row.lockedComponents} / {row.totalComponents}
                          </td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {row.publishedMarks} / {row.totalMarks}
                          </td>
                          <td className="px-4 text-right font-mono tabular-nums">
                            {row.phdScholarsCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        )
      )}

      {/* Recent Exports History */}
      <Card className="no-print">
        <CardHeader>
          <CardTitle>Recent Exports History</CardTitle>
          <CardDescription>Audit log of generated CSV administrative exports</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {historyQuery.isLoading ? (
            <TableSkeleton rows={3} cols={4} />
          ) : !historyQuery.data?.data.length ? (
            <div className="p-8 text-center text-xs text-text-muted">
              No administrative report exports recorded yet.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[640px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-canvas text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Report Type</th>
                    <th className="px-4 py-3">Scope</th>
                    <th className="px-4 py-3">Requested By</th>
                    <th className="px-4 py-3 text-right">Format</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-[13px]">
                  {historyQuery.data.data.map((exp) => (
                    <tr key={exp.id} className="h-11">
                      <td className="px-4 font-mono text-xs text-text-secondary whitespace-nowrap">
                        {formatTimestamp(exp.createdAt)}
                      </td>
                      <td className="px-4 font-medium">{exp.reportType}</td>
                      <td className="px-4">
                        <Badge variant="default">{formatScopeType(exp.scopeType)}</Badge>
                      </td>
                      <td className="px-4 text-xs text-text-secondary">
                        {exp.requestedBy.fullName}
                      </td>
                      <td className="px-4 text-right font-mono text-xs">{exp.format}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
