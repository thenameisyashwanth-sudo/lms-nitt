import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize, findAuthorizationMatch } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import { buildCourseVisibilityWhere, resolveAcademicScope } from '../services/academicScope.js';

const router = Router();

const createCourseSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(24)
    .transform((v) => v.toUpperCase()),
  title: z.string().trim().min(2).max(160),
  credits: z.coerce.number().int().min(0).max(24),
  departmentId: z.string().uuid(),
  isActive: z.boolean().optional().default(true),
});

const updateCourseSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(24)
    .transform((v) => v.toUpperCase())
    .optional(),
  title: z.string().trim().min(2).max(160).optional(),
  credits: z.coerce.number().int().min(0).max(24).optional(),
  departmentId: z.string().uuid().optional(),
  isActive: z.boolean().optional(),
});

router.get(
  '/',
  authenticate,
  authorize('course:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const departmentId =
        typeof req.query.departmentId === 'string' && req.query.departmentId
          ? req.query.departmentId
          : undefined;
      const scope = await resolveAcademicScope(req.auth!);

      if (!scope.isInstituteWide && departmentId && !scope.governedDepartmentIds.includes(departmentId)) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot view courses outside your authorized scope.');
      }

      const where: Prisma.CourseWhereInput = {
        AND: [
          buildCourseVisibilityWhere(scope),
          ...(departmentId ? [{ departmentId }] : []),
          ...(search
            ? [
                {
                  OR: [
                    { code: { contains: search, mode: 'insensitive' as const } },
                    { title: { contains: search, mode: 'insensitive' as const } },
                  ],
                },
              ]
            : []),
        ],
      };

      const [total, items] = await Promise.all([
        prisma.course.count({ where }),
        prisma.course.findMany({
          where,
          skip,
          take: limit,
          orderBy: { code: 'asc' },
          include: {
            department: { select: { id: true, code: true, name: true } },
            _count: { select: { offerings: true } },
          },
        }),
      ]);

      sendSuccess(res, items, 200, buildPaginationMeta(page, limit, total));
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  authenticate,
  authorize('course:create'),
  async (req: Request, res: Response, next) => {
    try {
      const input = createCourseSchema.parse(req.body);
      const dept = await prisma.department.findUnique({ where: { id: input.departmentId } });
      if (!dept) {
        throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found.');
      }

      const created = await prisma.$transaction(async (tx) => {
        const created = await tx.course.create({
          data: input,
          include: {
            department: { select: { id: true, code: true, name: true } },
          },
        });

        await auditLog({
          tx,
          action: 'CREATE_COURSE',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: created.departmentId,
          entityType: 'Course',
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
  authorize('course:edit', async (req) => {
    const existing = await prisma.course.findUnique({
      where: { id: String(req.params.id) },
      select: { departmentId: true },
    });
    if (!existing) return null;
    return {
      scopeType: 'DEPARTMENT',
      scopeId: existing.departmentId,
      departmentId: existing.departmentId,
    };
  }),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const input = updateCourseSchema.parse(req.body);
      const existing = await prisma.course.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'COURSE_NOT_FOUND', 'Course not found.');
      }

      const departments = new Set([existing.departmentId, input.departmentId ?? existing.departmentId]);
      for (const departmentId of departments) {
        if (!findAuthorizationMatch(req.auth!, 'course:edit', [{ scopeType: 'DEPARTMENT', scopeId: departmentId }])) {
          throw new AppError(403, 'FORBIDDEN', 'Editing this record requires authority in both departments.');
        }
      }

      const updated = await prisma.$transaction(async (tx) => {
        const updated = await tx.course.update({
          where: { id, departmentId: existing.departmentId },
          data: input,
          include: {
            department: { select: { id: true, code: true, name: true } },
          },
        });

        await auditLog({
          tx,
          action: 'UPDATE_COURSE',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: updated.departmentId,
          entityType: 'Course',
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

export default router;
