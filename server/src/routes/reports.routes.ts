import {
  AuditScope,
  MarkStatus,
  ProgrammeLevel,
  RoleCode,
  ScopeType,
  TimetableStatus,
} from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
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

function hasInstituteHod(auth: AuthContext): boolean {
  return auth.assignments.some(
    (a) => a.roleCode === RoleCode.HOD && a.scopeType === ScopeType.INSTITUTE
  );
}

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

type ReportScopeMode = 'DEPARTMENT' | 'INSTITUTE' | 'SYSTEM';

function resolveReportCaller(auth: AuthContext, requestedDeptId?: string): {
  mode: ReportScopeMode;
  departmentIds: string[] | null;
} {
  const isDean = hasRole(auth, RoleCode.DEAN_ACADEMICS);
  const isAdmin = hasRole(auth, RoleCode.ADMIN);
  const instHod = hasInstituteHod(auth);
  const hodDepts = getHodDepartmentIds(auth);

  if (!isDean && !isAdmin && !instHod && hodDepts.size === 0) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Administrative reports are restricted to Heads of Department, Dean (Academics), and System Administrators.'
    );
  }

  if (isDean) {
    return {
      mode: 'INSTITUTE',
      departmentIds: requestedDeptId ? [requestedDeptId] : null,
    };
  }

  if (instHod || hodDepts.size > 0) {
    const allowedDepts = Array.from(hodDepts);
    if (requestedDeptId && !instHod && !hodDepts.has(requestedDeptId)) {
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

async function buildDepartmentOrInstituteReport(departmentIds: string[] | null) {
  const deptWhere = departmentIds ? { id: { in: departmentIds } } : { isActive: true };
  const departments = await prisma.department.findMany({
    where: deptWhere,
    orderBy: { code: 'asc' },
  });

  const rows = await Promise.all(
    departments.map(async (dept) => {
      const [
        coursesCount,
        offeringsCount,
        enrolmentsCount,
        facultyCount,
        publishedTimetables,
        draftTimetables,
        totalComponents,
        lockedComponents,
        publishedMarks,
        totalMarks,
        pendingCorrections,
        projectReviewsCount,
        phdScholarsCount,
        phdEvaluationsPublished,
      ] = await Promise.all([
        prisma.course.count({ where: { departmentId: dept.id, isActive: true } }),
        prisma.courseOffering.count({ where: { course: { departmentId: dept.id } } }),
        prisma.enrolment.count({
          where: { isActive: true, courseOffering: { course: { departmentId: dept.id } } },
        }),
        prisma.facultyProfile.count({ where: { departmentId: dept.id } }),
        prisma.timetableDraft.count({
          where: { departmentId: dept.id, status: TimetableStatus.PUBLISHED },
        }),
        prisma.timetableDraft.count({
          where: {
            departmentId: dept.id,
            status: { in: [TimetableStatus.DRAFT, TimetableStatus.SUBMITTED, TimetableStatus.HOD_APPROVED] },
          },
        }),
        prisma.assessmentComponent.count({
          where: { courseOffering: { course: { departmentId: dept.id } } },
        }),
        prisma.assessmentComponent.count({
          where: { isLocked: true, courseOffering: { course: { departmentId: dept.id } } },
        }),
        prisma.studentMark.count({
          where: {
            status: MarkStatus.PUBLISHED,
            component: { courseOffering: { course: { departmentId: dept.id } } },
          },
        }),
        prisma.studentMark.count({
          where: {
            component: { courseOffering: { course: { departmentId: dept.id } } },
          },
        }),
        prisma.markCorrectionRequest.count({
          where: {
            status: { in: ['REQUESTED', 'HOD_REVIEWED'] },
            studentMark: {
              component: { courseOffering: { course: { departmentId: dept.id } } },
            },
          },
        }),
        prisma.projectReview.count({
          where: { project: { student: { departmentId: dept.id } } },
        }),
        prisma.studentProfile.count({
          where: { departmentId: dept.id, programme: { level: ProgrammeLevel.PHD } },
        }),
        prisma.phdEvaluation.count({
          where: {
            isPublished: true,
            student: { departmentId: dept.id },
          },
        }),
      ]);

      return {
        departmentId: dept.id,
        departmentCode: dept.code,
        departmentName: dept.name,
        coursesCount,
        offeringsCount,
        enrolmentsCount,
        facultyCount,
        publishedTimetables,
        draftTimetables,
        totalComponents,
        lockedComponents,
        publishedMarks,
        totalMarks,
        pendingCorrections,
        projectReviewsCount,
        phdScholarsCount,
        phdEvaluationsPublished,
      };
    })
  );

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
    roleCountsRaw,
    activeDelegations,
    totalMaterials,
    versionSizes,
    settingsCount,
    auditByModuleRaw,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isActive: true } }),
    prisma.userRoleAssignment.groupBy({
      by: ['roleId'],
      where: { isActive: true, revokedAt: null },
      _count: { _all: true },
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

  const usersByRole = roleCountsRaw.map((rc) => ({
    roleCode: roleMap.get(rc.roleId)?.code ?? 'UNKNOWN',
    roleName: roleMap.get(rc.roleId)?.name ?? 'Unknown',
    activeAssignments: rc._count._all,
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
    const auth = req.auth!;
    const requestedDeptId =
      typeof req.query.departmentId === 'string' && req.query.departmentId
        ? req.query.departmentId
        : undefined;

    const caller = resolveReportCaller(auth, requestedDeptId);

    if (caller.mode === 'SYSTEM') {
      const sysReport = await buildSystemTechnicalReport();
      sendSuccess(res, {
        scopeMode: 'SYSTEM',
        generatedAt: new Date().toISOString(),
        ...sysReport,
      });
      return;
    }

    const acadReport = await buildDepartmentOrInstituteReport(caller.departmentIds);
    sendSuccess(res, {
      scopeMode: caller.mode,
      generatedAt: new Date().toISOString(),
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
    const auth = req.auth!;
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'csv';
    if (format !== 'csv') {
      throw new AppError(400, 'INVALID_FORMAT', "Only 'csv' format is supported.");
    }

    const requestedDeptId =
      typeof req.query.departmentId === 'string' && req.query.departmentId
        ? req.query.departmentId
        : undefined;

    const caller = resolveReportCaller(auth, requestedDeptId);

    let csvContent = '';
    const scopeType: ScopeType =
      caller.mode === 'DEPARTMENT' ? ScopeType.DEPARTMENT : ScopeType.INSTITUTE;
    const scopeId =
      caller.mode === 'DEPARTMENT' && caller.departmentIds?.length === 1
        ? caller.departmentIds[0]
        : null;

    if (caller.mode === 'SYSTEM') {
      const sys = await buildSystemTechnicalReport();
      const header = ['Metric Category', 'Item', 'Count / Value'].map(csvEscape).join(',');
      const rows: string[][] = [
        ['Users', 'Total Accounts', String(sys.technicalSummary.totalUsers)],
        ['Users', 'Active Accounts', String(sys.technicalSummary.activeUsers)],
        ['Governance', 'Active Delegations', String(sys.technicalSummary.activeDelegations)],
        ['Storage', 'Learning Materials Count', String(sys.technicalSummary.totalMaterials)],
        ['Storage', 'Material Versions Count', String(sys.technicalSummary.totalMaterialVersions)],
        ['Storage', 'Storage Used (MB)', String(sys.technicalSummary.storageUsedMb)],
        ['Settings', 'Configured LMS Flags', String(sys.technicalSummary.settingsCount)],
        ...sys.usersByRole.map((r) => [
          'Role Assignments',
          r.roleName,
          String(r.activeAssignments),
        ]),
        ...sys.auditByModule.map((m) => ['Audit Volume', m.module, String(m.eventCount)]),
      ];
      csvContent = [header, ...rows.map((r) => r.map(csvEscape).join(','))].join('\r\n');
    } else {
      const acad = await buildDepartmentOrInstituteReport(caller.departmentIds);
      const header = [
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
        newValue: { scopeMode: caller.mode, format: 'csv' },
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
    const auth = req.auth!;
    const caller = resolveReportCaller(auth);
    const { page, limit, skip } = parsePagination(req);

    const where =
      caller.mode === 'SYSTEM' ? {} : { requestedById: auth.user.id };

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
