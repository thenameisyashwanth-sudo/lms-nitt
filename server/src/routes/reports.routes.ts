import { csvEscape } from '../lib/csv.js';
import {
  AuditScope,
  Prisma,
  RoleCode,
  ScopeType,
} from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, getWorkspaceAuthContext } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import { auditLog } from '../services/audit.service.js';
import { AuthContext } from '../types/express.d.js';

const router = Router();

function hasRole(auth: AuthContext, roleCode: RoleCode): boolean {
  return auth.assignments.some((a) => a.roleCode === roleCode);
}

function getHodDepartmentIds(auth: AuthContext): Set<string> {
  const ids = new Set<string>();
  for (const a of auth.assignments) {
    if (a.roleCode === RoleCode.HOD && a.scopeType === ScopeType.DEPARTMENT && a.scopeId) {
      ids.add(a.scopeId);
    }
  }
  return ids;
}

function hasInstituteHod(_auth: AuthContext): boolean {
  // HOD is strictly department-scoped; institute-wide HOD elevation is disallowed.
  return false;
}

type ReportScopeMode = 'DEPARTMENT' | 'INSTITUTE' | 'SYSTEM';

function resolveReportCaller(auth: AuthContext, requestedDeptId?: string): {
  mode: ReportScopeMode;
  departmentIds: string[] | null;
} {
  const isDean = auth.assignments.some(
    (a) => a.roleCode === RoleCode.DEAN_ACADEMICS && a.scopeType === ScopeType.INSTITUTE
  );
  const isAdmin = auth.assignments.some(
    (a) => a.roleCode === RoleCode.ADMIN && a.scopeType === ScopeType.INSTITUTE
  );
  const instHod = hasInstituteHod(auth);
  const hodDepts = getHodDepartmentIds(auth);

  const reportDelegations = auth.delegations.filter(
    (d) => resolveCanonicalPermissionCode(d.permissionCode) === 'report:export_admin'
  );
  const hasInstReportDelegation = reportDelegations.some(
    (d) => d.scopeType === ScopeType.INSTITUTE
  );
  const delegatedDeptIds = new Set(
    reportDelegations
      .filter((d) => d.scopeType === ScopeType.DEPARTMENT && d.scopeId)
      .map((d) => d.scopeId!)
  );

  if (
    !isDean &&
    !isAdmin &&
    !instHod &&
    hodDepts.size === 0 &&
    !hasInstReportDelegation &&
    delegatedDeptIds.size === 0
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Administrative reports are restricted to Heads of Department, Dean (Academics), and System Administrators.'
    );
  }

  if (isDean || hasInstReportDelegation) {
    return {
      mode: 'INSTITUTE',
      departmentIds: requestedDeptId ? [requestedDeptId] : null,
    };
  }

  const combinedDeptIds = new Set([...hodDepts, ...delegatedDeptIds]);
  if (instHod || combinedDeptIds.size > 0) {
    const allowedDepts = Array.from(combinedDeptIds);
    if (requestedDeptId && !instHod && !combinedDeptIds.has(requestedDeptId)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You cannot access administrative reports outside your assigned department.'
      );
    }
    return {
      mode: 'DEPARTMENT',
      departmentIds: requestedDeptId
        ? [requestedDeptId]
        : instHod
        ? null
        : allowedDepts,
    };
  }

  return {
    mode: 'SYSTEM',
    departmentIds: null,
  };
}

async function buildDepartmentOrInstituteReport(
  departmentIds: string[] | null,
  semesterId?: string,
  semRange?: { startDate: Date; endDate: Date }
) {
  const scope = departmentIds === null ? Prisma.sql`is_active`
    : departmentIds.length ? Prisma.sql`id IN (${Prisma.join(departmentIds)})` : Prisma.sql`FALSE`;
  const term = semesterId ? Prisma.sql`AND semester_id = ${semesterId}` : Prisma.empty;
  const projTerm = semRange
    ? Prisma.sql`AND r.scheduled_at >= ${semRange.startDate} AND r.scheduled_at <= ${semRange.endDate}`
    : Prisma.empty;
  const phdTerm = semRange
    ? Prisma.sql`AND COALESCE(e.evaluation_date, e.updated_at) >= ${semRange.startDate} AND COALESCE(e.evaluation_date, e.updated_at) <= ${semRange.endDate}`
    : Prisma.empty;
  const rows = await prisma.$queryRaw<Array<{
    departmentId: string; departmentCode: string; departmentName: string;
    coursesCount: number;
    facultyCount: number;
    offeringsCount: number;
    enrolmentsCount: number;
    publishedTimetables: number;
    draftTimetables: number;
    totalComponents: number;
    lockedComponents: number;
    publishedMarks: number;
    totalMarks: number;
    pendingCorrections: number;
    projectReviewsCount: number;
    phdScholarsCount: number;
    phdEvaluationsPublished: number;
  }>>`
    WITH selected_departments AS (SELECT id, code, name FROM departments WHERE ${scope}),
    selected_offerings AS (
      SELECT o.id, c.department_id FROM course_offerings o JOIN courses c ON c.id = o.course_id
      JOIN selected_departments d ON d.id = c.department_id WHERE TRUE ${term}
    ), selected_drafts AS (
      SELECT status, department_id FROM timetable_drafts JOIN selected_departments d ON department_id = d.id WHERE TRUE ${term}
    ), selected_components AS (
      SELECT c.id, c.is_locked, o.department_id FROM assessment_components c JOIN selected_offerings o ON o.id = c.course_offering_id
    ), selected_marks AS (
      SELECT m.id, m.status, c.department_id FROM student_marks m JOIN selected_components c ON c.id = m.component_id
    )
    SELECT d.id AS "departmentId", d.code AS "departmentCode", d.name AS "departmentName",
      (SELECT count(*)::int FROM courses c WHERE c.department_id = d.id AND c.is_active) AS "coursesCount",
      (SELECT count(*)::int FROM faculty_profiles f WHERE f.department_id = d.id) AS "facultyCount",
      (SELECT count(*)::int FROM selected_offerings o WHERE o.department_id = d.id) AS "offeringsCount",
      (SELECT count(*)::int FROM enrolments e JOIN selected_offerings o ON o.id = e.course_offering_id WHERE o.department_id = d.id AND e.is_active) AS "enrolmentsCount",
      (SELECT count(*)::int FROM selected_drafts t WHERE t.department_id = d.id AND t.status = 'PUBLISHED') AS "publishedTimetables",
      (SELECT count(*)::int FROM selected_drafts t WHERE t.department_id = d.id AND t.status IN ('DRAFT','SUBMITTED','HOD_APPROVED')) AS "draftTimetables",
      (SELECT count(*)::int FROM selected_components c WHERE c.department_id = d.id) AS "totalComponents",
      (SELECT count(*)::int FROM selected_components c WHERE c.department_id = d.id AND c.is_locked) AS "lockedComponents",
      (SELECT count(*)::int FROM selected_marks m WHERE m.department_id = d.id AND m.status = 'PUBLISHED') AS "publishedMarks",
      (SELECT count(*)::int FROM selected_marks m WHERE m.department_id = d.id) AS "totalMarks",
      (SELECT count(*)::int FROM mark_correction_requests r JOIN selected_marks m ON m.id = r.student_mark_id WHERE m.department_id = d.id AND r.status IN ('REQUESTED','HOD_REVIEWED')) AS "pendingCorrections",
      (SELECT count(*)::int FROM project_reviews r JOIN projects p ON p.id = r.project_id JOIN student_profiles s ON s.id = p.student_id WHERE s.department_id = d.id ${projTerm}) AS "projectReviewsCount",
      (SELECT count(*)::int FROM student_profiles s JOIN programmes p ON p.id = s.programme_id WHERE s.department_id = d.id AND p.level = 'PHD') AS "phdScholarsCount",
      (SELECT count(*)::int FROM phd_evaluations e JOIN student_profiles s ON s.id = e.student_id WHERE s.department_id = d.id AND e.is_published ${phdTerm}) AS "phdEvaluationsPublished"
    FROM selected_departments d ORDER BY d.code
  `;

  const totals = rows.reduce(
    (acc, r) => ({
      departments: acc.departments + 1,
      coursesCount: acc.coursesCount + r.coursesCount,
      offeringsCount: acc.offeringsCount + r.offeringsCount,
      enrolmentsCount: acc.enrolmentsCount + r.enrolmentsCount,
      facultyCount: acc.facultyCount + r.facultyCount,
      publishedTimetables: acc.publishedTimetables + r.publishedTimetables,
      draftTimetables: acc.draftTimetables + r.draftTimetables,
      totalComponents: acc.totalComponents + r.totalComponents,
      lockedComponents: acc.lockedComponents + r.lockedComponents,
      publishedMarks: acc.publishedMarks + r.publishedMarks,
      totalMarks: acc.totalMarks + r.totalMarks,
      pendingCorrections: acc.pendingCorrections + r.pendingCorrections,
      projectReviewsCount: acc.projectReviewsCount + r.projectReviewsCount,
      phdScholarsCount: acc.phdScholarsCount + r.phdScholarsCount,
      phdEvaluationsPublished: acc.phdEvaluationsPublished + r.phdEvaluationsPublished,
    }),
    {
      departments: 0,
      coursesCount: 0,
      offeringsCount: 0,
      enrolmentsCount: 0,
      facultyCount: 0,
      publishedTimetables: 0,
      draftTimetables: 0,
      totalComponents: 0,
      lockedComponents: 0,
      publishedMarks: 0,
      totalMarks: 0,
      pendingCorrections: 0,
      projectReviewsCount: 0,
      phdScholarsCount: 0,
      phdEvaluationsPublished: 0,
    }
  );

  return { totals, breakdown: rows };
}

async function buildSystemTechnicalReport() {
  const now = new Date();
  const [
    totalUsers,
    activeUsers,
    activeAssignmentsRaw,
    activeDelegations,
    totalMaterials,
    versionSizes,
    settingsCount,
    auditByModuleRaw,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isActive: true } }),
    prisma.userRoleAssignment.findMany({
      where: { isActive: true, revokedAt: null },
      select: { roleId: true, userId: true },
    }),
    prisma.delegation.count({
      where: {
        isRevoked: false,
        OR: [{ validUntil: null }, { validUntil: { gt: now } }],
      },
    }),
    prisma.learningMaterial.count(),
    prisma.materialVersion.aggregate({
      _sum: { fileSizeBytes: true },
      _count: { _all: true },
    }),
    prisma.lmsSetting.count(),
    prisma.auditLog.groupBy({
      by: ['module'],
      _count: { _all: true },
    }),
  ]);

  const roles = await prisma.role.findMany({ select: { id: true, code: true, name: true } });
  const roleMap = new Map(roles.map((r) => [r.id, r]));

  const roleStats = new Map<string, { assignments: number; userIds: Set<string> }>();
  for (const row of activeAssignmentsRaw) {
    let entry = roleStats.get(row.roleId);
    if (!entry) {
      entry = { assignments: 0, userIds: new Set<string>() };
      roleStats.set(row.roleId, entry);
    }
    entry.assignments += 1;
    entry.userIds.add(row.userId);
  }

  const usersByRole = Array.from(roleStats.entries()).map(([roleId, stat]) => ({
    roleCode: roleMap.get(roleId)?.code ?? 'UNKNOWN',
    roleName: roleMap.get(roleId)?.name ?? 'Unknown',
    activeAssignments: stat.assignments,
    uniqueUsers: stat.userIds.size,
  }));

  const auditByModule = auditByModuleRaw.map((a) => ({
    module: a.module,
    eventCount: a._count._all,
  }));

  const storageBytes = versionSizes._sum.fileSizeBytes ?? 0;

  return {
    technicalSummary: {
      totalUsers,
      activeUsers,
      activeDelegations,
      totalMaterials,
      totalMaterialVersions: versionSizes._count._all,
      storageUsedMb: Number((storageBytes / (1024 * 1024)).toFixed(3)),
      settingsCount,
      totalAuditEvents: auditByModule.reduce((s, m) => s + m.eventCount, 0),
    },
    usersByRole,
    auditByModule,
  };
}

/**
 * GET /api/v1/reports/administrative
 */
router.get('/administrative', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = getWorkspaceAuthContext(req.auth!);
    const requestedDeptId =
      typeof req.query.departmentId === 'string' && req.query.departmentId.trim()
        ? req.query.departmentId.trim()
        : undefined;
    const requestedSemesterId =
      typeof req.query.semesterId === 'string' &&
      req.query.semesterId.trim() &&
      req.query.semesterId.trim() !== 'all'
        ? req.query.semesterId.trim()
        : undefined;

    const caller = resolveReportCaller(auth, requestedDeptId);

    const semestersRaw = await prisma.semester.findMany({
      orderBy: [{ startDate: 'desc' }],
      select: {
        id: true,
        name: true,
        isActive: true,
        startDate: true,
        endDate: true,
        academicYear: { select: { id: true, label: true } },
      },
    });
    const semesters = semestersRaw.map(({ id, name, isActive, academicYear }) => ({
      id,
      name,
      isActive,
      academicYear,
    }));

    if (requestedSemesterId && !semestersRaw.some((s) => s.id === requestedSemesterId)) {
      throw new AppError(404, 'SEMESTER_NOT_FOUND', 'Requested semester was not found.');
    }

    if (caller.mode === 'SYSTEM') {
      const sysReport = await buildSystemTechnicalReport();
      sendSuccess(res, {
        scopeMode: 'SYSTEM',
        generatedAt: new Date().toISOString(),
        semesters,
        selectedSemesterId: requestedSemesterId ?? null,
        ...sysReport,
      });
      return;
    }

    const selectedSem = requestedSemesterId
      ? semestersRaw.find((s) => s.id === requestedSemesterId) ?? null
      : null;

    const [acadReport, departments] = await Promise.all([
      buildDepartmentOrInstituteReport(
        caller.departmentIds,
        requestedSemesterId,
        selectedSem ? { startDate: selectedSem.startDate, endDate: selectedSem.endDate } : undefined
      ),
      caller.mode === 'INSTITUTE'
        ? prisma.department.findMany({
            where: { isActive: true },
            orderBy: { code: 'asc' },
            select: { id: true, code: true, name: true },
          })
        : Promise.resolve([]),
    ]);

    sendSuccess(res, {
      scopeMode: caller.mode,
      generatedAt: new Date().toISOString(),
      semesters,
      departments,
      selectedDepartmentId: requestedDeptId ?? null,
      selectedSemesterId: requestedSemesterId ?? null,
      selectedSemesterLabel: selectedSem
        ? `${selectedSem.name} (${selectedSem.academicYear.label})`
        : 'All Semesters',
      ...acadReport,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/reports/administrative/export?format=csv
 */
router.get('/administrative/export', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = getWorkspaceAuthContext(req.auth!);
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'csv';
    if (format !== 'csv') {
      throw new AppError(400, 'INVALID_FORMAT', "Only 'csv' format is supported.");
    }

    const requestedDeptId =
      typeof req.query.departmentId === 'string' && req.query.departmentId.trim()
        ? req.query.departmentId.trim()
        : undefined;
    const requestedSemesterId =
      typeof req.query.semesterId === 'string' &&
      req.query.semesterId.trim() &&
      req.query.semesterId.trim() !== 'all'
        ? req.query.semesterId.trim()
        : undefined;

    const caller = resolveReportCaller(auth, requestedDeptId);
    const selectedSem = requestedSemesterId
      ? await prisma.semester.findUnique({
          where: { id: requestedSemesterId },
          include: { academicYear: { select: { label: true } } },
        })
      : null;
    if (requestedSemesterId && !selectedSem) {
      throw new AppError(404, 'SEMESTER_NOT_FOUND', 'Requested semester was not found.');
    }

    let csvContent = '';
    const scopeType: ScopeType =
      caller.mode === 'DEPARTMENT' ? ScopeType.DEPARTMENT : ScopeType.INSTITUTE;
    const scopeId =
      caller.mode === 'DEPARTMENT' && caller.departmentIds?.length === 1
        ? caller.departmentIds[0]
        : null;

    if (caller.mode === 'SYSTEM') {
      const sys = await buildSystemTechnicalReport();
      const header = ['Metric Category', 'Item', 'Active Assignments', 'Unique Users'].map(csvEscape).join(',');
      const rows: string[][] = [
        ['Users', 'Total Accounts', String(sys.technicalSummary.totalUsers), String(sys.technicalSummary.totalUsers)],
        ['Users', 'Active Accounts', String(sys.technicalSummary.activeUsers), String(sys.technicalSummary.activeUsers)],
        ['Governance', 'Active Delegations', String(sys.technicalSummary.activeDelegations), ''],
        ['Storage', 'Learning Materials Count', String(sys.technicalSummary.totalMaterials), ''],
        ['Storage', 'Material Versions Count', String(sys.technicalSummary.totalMaterialVersions), ''],
        ['Storage', 'Storage Used (MB)', String(sys.technicalSummary.storageUsedMb), ''],
        ['Settings', 'Configured LMS Flags', String(sys.technicalSummary.settingsCount), ''],
        ...sys.usersByRole.map((r) => [
          'Role Assignments',
          r.roleName,
          String(r.activeAssignments),
          String(r.uniqueUsers),
        ]),
        ...sys.auditByModule.map((m) => ['Audit Volume', m.module, String(m.eventCount), '']),
      ];
      csvContent = [header, ...rows.map((r) => r.map(csvEscape).join(','))].join('\r\n');
    } else {
      const acad = await buildDepartmentOrInstituteReport(
        caller.departmentIds,
        requestedSemesterId,
        selectedSem ? { startDate: selectedSem.startDate, endDate: selectedSem.endDate } : undefined
      );
      const semLabel = selectedSem
        ? `${selectedSem.name} (${selectedSem.academicYear.label})`
        : 'All Semesters';
      const header = [
        'Semester',
        'Department Code',
        'Department Name',
        'Courses',
        'Offerings',
        'Active Enrolments',
        'Faculty',
        'Published Timetables',
        'Draft Timetables',
        'Assessment Components',
        'Locked Components',
        'Published Marks',
        'Pending Corrections',
        'Project Reviews',
        'Ph.D. Scholars',
        'Published Ph.D. Evaluations',
      ]
        .map(csvEscape)
        .join(',');

      const rows = acad.breakdown.map((d) =>
        [
          semLabel,
          d.departmentCode,
          d.departmentName,
          String(d.coursesCount),
          String(d.offeringsCount),
          String(d.enrolmentsCount),
          String(d.facultyCount),
          String(d.publishedTimetables),
          String(d.draftTimetables),
          String(d.totalComponents),
          String(d.lockedComponents),
          String(d.publishedMarks),
          String(d.pendingCorrections),
          String(d.projectReviewsCount),
          String(d.phdScholarsCount),
          String(d.phdEvaluationsPublished),
        ]
          .map(csvEscape)
          .join(',')
      );
      csvContent = [header, ...rows].join('\r\n');
    }

    await prisma.$transaction(async (tx) => {
      await tx.reportExport.create({
        data: {
          requestedById: auth.user.id,
          reportType: `ADMINISTRATIVE_${caller.mode}`,
          scopeType,
          scopeId,
          format: 'CSV',
        },
      });

      await auditLog({
        action: 'EXPORT_ADMINISTRATIVE_REPORT',
        module: 'ADMINISTRATION',
        auditScope:
          caller.mode === 'SYSTEM'
            ? AuditScope.SYSTEM
            : caller.mode === 'INSTITUTE'
            ? AuditScope.ACADEMIC_WORKFLOW
            : AuditScope.DEPARTMENT,
        departmentId: scopeId,
        entityType: 'ReportExport',
        newValue: {
          scopeMode: caller.mode,
          semesterId: requestedSemesterId ?? 'all',
          format: 'csv',
        },
        req,
        tx,
      });
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="lms-nitt-${caller.mode.toLowerCase()}-report.csv"`
    );
    res.status(200).send(csvContent);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/reports/history
 */
router.get('/history', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = getWorkspaceAuthContext(req.auth!);
    const caller = resolveReportCaller(auth);
    const { page, limit, skip } = parsePagination(req);

    const where =
      caller.mode === 'SYSTEM'
        ? { OR: [{ requestedById: auth.user.id }, { reportType: { in: ['ADMINISTRATIVE_SYSTEM', 'ASSESSMENT_TECHNICAL_SUMMARY'] } }] }
        : { requestedById: auth.user.id };

    const [total, items] = await Promise.all([
      prisma.reportExport.count({ where }),
      prisma.reportExport.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          requestedBy: { select: { id: true, fullName: true, email: true } },
        },
      }),
    ]);

    sendSuccess(res, items, 200, buildPaginationMeta(page, limit, total));
  } catch (err) {
    next(err);
  }
});

export default router;
