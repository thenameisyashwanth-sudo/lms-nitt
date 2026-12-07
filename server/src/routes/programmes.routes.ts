import { AuditScope, Prisma, ProgrammeLevel } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';

const router = Router();

const createProgrammeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(160),
  level: z.nativeEnum(ProgrammeLevel),
  durationYears: z.coerce.number().int().min(1).max(10),
  departmentId: z.string().uuid(),
  isActive: z.boolean().optional().default(true),
});

const updateProgrammeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .transform((v) => v.toUpperCase())
    .optional(),
  name: z.string().trim().min(2).max(160).optional(),
  level: z.nativeEnum(ProgrammeLevel).optional(),
  durationYears: z.coerce.number().int().min(1).max(10).optional(),
  departmentId: z.string().uuid().optional(),
  isActive: z.boolean().optional(),
});

function hasFullProgrammeView(req: Request): boolean {
  const perms = req.auth!.permissionSet;
  return (
    perms.has('programme:edit') ||
    perms.has('programme:create') ||
    perms.has('audit:view_department') ||
    perms.has('audit:view_academic') ||
    perms.has('audit:view_system')
  );
}

router.get(
  '/',
  authenticate,
  authorize('programme:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const departmentId =
        typeof req.query.departmentId === 'string' && req.query.departmentId
          ? req.query.departmentId
          : undefined;
      const fullView = hasFullProgrammeView(req);

      const where: Prisma.ProgrammeWhereInput = {
        ...(fullView ? {} : { isActive: true }),
        ...(departmentId ? { departmentId } : {}),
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
        prisma.programme.count({ where }),
        prisma.programme.findMany({
          where,
          skip,
          take: limit,
          orderBy: { code: 'asc' },
          select: fullView
            ? {
                id: true,
                code: true,
                name: true,
                level: true,
                durationYears: true,
                departmentId: true,
                isActive: true,
                createdAt: true,
                updatedAt: true,
                department: { select: { id: true, code: true, name: true } },
                _count: { select: { students: true } },
              }
            : {
                id: true,
                code: true,
                name: true,
                level: true,
                durationYears: true,
                departmentId: true,
                isActive: true,
                department: { select: { id: true, code: true, name: true } },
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
  authorize('programme:create'),
  async (req: Request, res: Response, next) => {
    try {
      const input = createProgrammeSchema.parse(req.body);

      const dept = await prisma.department.findUnique({ where: { id: input.departmentId } });
      if (!dept) {
        throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Target department not found.');
      }

      const created = await prisma.programme.create({
        data: input,
        include: {
          department: { select: { id: true, code: true, name: true } },
        },
      });

      await auditLog({
        action: 'CREATE_PROGRAMME',
        module: 'ACADEMIC_DATA',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: created.departmentId,
        entityType: 'Programme',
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
  authorize('programme:edit', async (req) => {
    const existing = await prisma.programme.findUnique({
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
      const input = updateProgrammeSchema.parse(req.body);

      const existing = await prisma.programme.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Programme not found.');
      }

      const updated = await prisma.programme.update({
        where: { id },
        data: input,
        include: {
          department: { select: { id: true, code: true, name: true } },
        },
      });

      await auditLog({
        action: 'UPDATE_PROGRAMME',
        module: 'ACADEMIC_DATA',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: updated.departmentId,
        entityType: 'Programme',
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

router.delete(
  '/:id',
  authenticate,
  authorize('programme:delete'),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const existing = await prisma.programme.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Programme not found.');
      }

      const deleted = await prisma.programme.delete({ where: { id } });

      await auditLog({
        action: 'DELETE_PROGRAMME',
        module: 'ACADEMIC_DATA',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: deleted.departmentId,
        entityType: 'Programme',
        entityId: deleted.id,
        oldValue: existing,
        req,
      });

      sendSuccess(res, { deleted: true, id: deleted.id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
