import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import { resolveAcademicScope } from '../services/academicScope.js';

const router = Router();

const createDepartmentSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(16)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(160),
  isActive: z.boolean().optional().default(true),
});

const updateDepartmentSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(16)
    .transform((v) => v.toUpperCase())
    .optional(),
  name: z.string().trim().min(2).max(160).optional(),
  isActive: z.boolean().optional(),
});

router.get(
  '/',
  authenticate,
  authorize('department:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const scope = await resolveAcademicScope(req.auth!);
      const fullView = scope.fullCounts;

      const where: Prisma.DepartmentWhereInput = {
        ...(fullView ? {} : { isActive: true }),
        ...(scope.isInstituteWide
          ? {}
          : { id: { in: scope.fullCounts ? scope.governedDepartmentIds : scope.visibleDepartmentIds } }),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { name: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.department.count({ where }),
        prisma.department.findMany({
          where,
          skip,
          take: limit,
          orderBy: { code: 'asc' },
          select: fullView
            ? {
                id: true,
                code: true,
                name: true,
                isActive: true,
                createdAt: true,
                updatedAt: true,
                _count: {
                  select: {
                    programmes: true,
                    courses: true,
                    students: true,
                    faculty: true,
                  },
                },
              }
            : {
                id: true,
                code: true,
                name: true,
                isActive: true,
                _count: {
                  select: {
                    programmes: true,
                    courses: true,
                  },
                },
              },
        }),
      ]);

      sendSuccess(res, items, 200, buildPaginationMeta(page, limit, total));
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id',
  authenticate,
  authorize('department:view'),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const scope = await resolveAcademicScope(req.auth!);
      const fullView = scope.fullCounts;
      const allowedIds = scope.fullCounts ? scope.governedDepartmentIds : scope.visibleDepartmentIds;

      const department = await prisma.department.findUnique({
        where: { id },
        select: fullView
          ? {
              id: true,
              code: true,
              name: true,
              isActive: true,
              createdAt: true,
              updatedAt: true,
              programmes: true,
              _count: {
                select: {
                  courses: true,
                  students: true,
                  faculty: true,
                },
              },
            }
          : {
              id: true,
              code: true,
              name: true,
              isActive: true,
            },
      });

      if (!department || (!fullView && !department.isActive)) {
        throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found.');
      }

      if (!scope.isInstituteWide && !allowedIds.includes(department.id)) {
        throw new AppError(403, 'FORBIDDEN', 'You do not have access to this department.');
      }

      sendSuccess(res, department);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  authenticate,
  authorize('department:create'),
  async (req: Request, res: Response, next) => {
    try {
      const input = createDepartmentSchema.parse(req.body);

      const created = await prisma.$transaction(async (tx) => {
        const created = await tx.department.create({
          data: input,
        });

        await auditLog({
          tx,
          action: 'CREATE_DEPARTMENT',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: created.id,
          entityType: 'Department',
          entityId: created.id,
          newValue: created,
          req,
        });
        return created;
      });

      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  authenticate,
  authorize('department:edit', (req) => ({
    scopeType: 'DEPARTMENT',
    scopeId: String(req.params.id),
    departmentId: String(req.params.id),
  })),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const input = updateDepartmentSchema.parse(req.body);

      const existing = await prisma.department.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found.');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const updated = await tx.department.update({
          where: { id },
          data: input,
        });

        await auditLog({
          tx,
          action: 'UPDATE_DEPARTMENT',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: updated.id,
          entityType: 'Department',
          entityId: updated.id,
          oldValue: existing,
          newValue: updated,
          req,
        });
        return updated;
      });

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id',
  authenticate,
  authorize('department:delete'),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const existing = await prisma.department.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found.');
      }

      const deleted = await prisma.$transaction(async (tx) => {
        const deleted = await tx.department.delete({
          where: { id },
        });

        await auditLog({
          tx,
          action: 'DELETE_DEPARTMENT',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: deleted.id,
          entityType: 'Department',
          entityId: deleted.id,
          oldValue: existing,
          req,
        });
        return deleted;
      });

      sendSuccess(res, { deleted: true, id: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
