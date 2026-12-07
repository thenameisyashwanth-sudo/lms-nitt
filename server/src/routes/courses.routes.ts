import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';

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

      const where: Prisma.CourseWhereInput = {
        ...(departmentId ? { departmentId } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { title: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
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

      const created = await prisma.course.create({
        data: input,
        include: {
          department: { select: { id: true, code: true, name: true } },
        },
      });

      await auditLog({
        action: 'CREATE_COURSE',
        module: 'ACADEMIC_DATA',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: created.departmentId,
        entityType: 'Course',
        entityId: created.id,
        newValue: created,
        req,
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

      const updated = await prisma.course.update({
        where: { id },
        data: input,
        include: {
          department: { select: { id: true, code: true, name: true } },
        },
      });

      await auditLog({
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

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
