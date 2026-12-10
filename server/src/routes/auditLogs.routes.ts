import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import {
  authenticate,
  authorizeAny,
  getAuthorizedDepartments,
} from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';

const router = Router();

router.get(
  '/',
  authenticate,
  authorizeAny([
    'audit:view_own',
    'audit:view_department',
    'audit:view_academic',
    'audit:view_system',
  ]),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const auth = req.auth!;

      const moduleFilter =
        typeof req.query.module === 'string' && req.query.module ? req.query.module : undefined;
      const actionFilter =
        typeof req.query.action === 'string' && req.query.action ? req.query.action : undefined;
      const departmentFilter =
        typeof req.query.departmentId === 'string' && req.query.departmentId
          ? req.query.departmentId
          : undefined;
      const auditScopeFilter =
        typeof req.query.auditScope === 'string' &&
        Object.values(AuditScope).includes(req.query.auditScope as AuditScope)
          ? (req.query.auditScope as AuditScope)
          : undefined;
      const fromRaw =
        typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
      const toRaw =
        typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;

      let fromDate: Date | undefined;
      let toDate: Date | undefined;
      if (fromRaw) {
        const parsed = new Date(fromRaw);
        if (Number.isNaN(parsed.getTime())) {
          throw new AppError(400, 'INVALID_DATE', "Invalid 'from' date parameter.");
        }
        fromDate = parsed;
      }
      if (toRaw) {
        const parsed = /^\d{4}-\d{2}-\d{2}$/.test(toRaw)
          ? new Date(`${toRaw}T23:59:59.999Z`)
          : new Date(toRaw);
        if (Number.isNaN(parsed.getTime())) {
          throw new AppError(400, 'INVALID_DATE', "Invalid 'to' date parameter.");
        }
        toDate = parsed;
      }

      const hasSystem = getAuthorizedDepartments(auth, 'audit:view_system') === 'INSTITUTE';
      const academicScope = getAuthorizedDepartments(auth, 'audit:view_academic');
      const hasAcademic = academicScope === 'INSTITUTE';
      const hasDepartment = auth.permissionSet.has('audit:view_department');
      const personalOnly = !hasSystem && !hasAcademic && !hasDepartment;
      const hasOwn = auth.permissionSet.has('audit:view_own');

      const authorizedDeptScope = getAuthorizedDepartments(auth, 'audit:view_department');

      // Zero-trust explicit filter guard
      if (auditScopeFilter === AuditScope.SYSTEM && !hasSystem) {
        throw new AppError(
          403,
          'FORBIDDEN_AUDIT_SCOPE',
          'You do not have permission to view SYSTEM-scoped audit logs.'
        );
      }

      if (departmentFilter && !hasSystem && academicScope !== 'INSTITUTE' && !academicScope.includes(departmentFilter)) {
        if (
          !hasDepartment ||
          (authorizedDeptScope !== 'INSTITUTE' && !authorizedDeptScope.includes(departmentFilter))
        ) {
          throw new AppError(
            403,
            'FORBIDDEN_DEPARTMENT_AUDIT',
            'You are not authorized to view audit logs for the requested department.'
          );
        }
      }

      let securityWhere: Prisma.AuditLogWhereInput = {};
      if (!hasSystem) {
        const orClauses: Prisma.AuditLogWhereInput[] = [];

        if (academicScope === 'INSTITUTE' || academicScope.length > 0) {
          orClauses.push({
            ...(academicScope === 'INSTITUTE' ? {} : { departmentId: { in: academicScope } }),
            auditScope: { in: [AuditScope.ACADEMIC_WORKFLOW, AuditScope.DEPARTMENT] },
          });
        }

        if (hasDepartment) {
          if (authorizedDeptScope === 'INSTITUTE') {
            orClauses.push({
              auditScope: { in: [AuditScope.DEPARTMENT, AuditScope.ACADEMIC_WORKFLOW] },
            });
          } else if (authorizedDeptScope.length > 0) {
            orClauses.push({
              departmentId: { in: authorizedDeptScope },
              auditScope: { in: [AuditScope.DEPARTMENT, AuditScope.ACADEMIC_WORKFLOW] },
            });
          }
        }

        if (hasOwn) {
          orClauses.push({
            actorId: auth.user.id,
            auditScope: { not: AuditScope.SYSTEM },
          });
        }

        if (orClauses.length === 0) {
          throw new AppError(403, 'FORBIDDEN', 'No audit scope authorized.');
        }

        securityWhere = { OR: orClauses };
      }

      const where: Prisma.AuditLogWhereInput = {
        AND: [
          securityWhere,
          ...(moduleFilter ? [{ module: moduleFilter }] : []),
          ...(actionFilter ? [{ action: { contains: actionFilter, mode: 'insensitive' as const } }] : []),
          ...(departmentFilter ? [{ departmentId: departmentFilter }] : []),
          ...(auditScopeFilter ? [{ auditScope: auditScopeFilter }] : []),
          ...(fromDate || toDate
            ? [
                {
                  createdAt: {
                    ...(fromDate ? { gte: fromDate } : {}),
                    ...(toDate ? { lte: toDate } : {}),
                  },
                },
              ]
            : []),
          ...(search
            ? [
                {
                  OR: [
                    { action: { contains: search, mode: 'insensitive' as const } },
                    { module: { contains: search, mode: 'insensitive' as const } },
                    { entityType: { contains: search, mode: 'insensitive' as const } },
                    ...(personalOnly ? [] : [{ entityId: { contains: search, mode: 'insensitive' as const } }]),
                    { actor: { fullName: { contains: search, mode: 'insensitive' as const } } },
                    { actor: { email: { contains: search, mode: 'insensitive' as const } } },
                  ],
                },
              ]
            : []),
        ],
      };

      const [total, items] = await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: {
            actor: {
              select: { id: true, fullName: true, email: true },
            },
          },
        }),
      ]);

      const REDACTED_ACADEMIC_MODULES = new Set([
        'ASSESSMENT',
        'LEARNING_MATERIALS',
        'TIMETABLE',
        'PROJECTS',
        'PHD',
      ]);

      const visibleItems = items.map((item) => {
        if (personalOnly) return { ...item, ipAddress: null, userAgent: null, entityId: null };
        if (!hasSystem || !REDACTED_ACADEMIC_MODULES.has(item.module)) return item;
        const departmentAccess = hasDepartment && (authorizedDeptScope === 'INSTITUTE' ||
          (item.departmentId !== null && authorizedDeptScope.includes(item.departmentId)));
        if (hasAcademic || (item.departmentId && academicScope.includes(item.departmentId)) || departmentAccess || (hasOwn && item.actorId === auth.user.id)) return item;
        return { ...item, oldValue: null, newValue: null };
      });
      sendSuccess(res, visibleItems, 200, buildPaginationMeta(page, limit, total));
    } catch (err) {
      next(err);
    }
  }
);

export default router;
