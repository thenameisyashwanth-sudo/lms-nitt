import { AuditScope, Prisma, ProgrammeLevel } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize, findAuthorizationMatch } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import { resolveAcademicScope } from '../services/academicScope.js';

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
      const scope = await resolveAcademicScope(req.auth!);
      const fullView = scope.fullCounts;
      const allowedDepts = scope.fullCounts ? scope.governedDepartmentIds : scope.visibleDepartmentIds;

      if (!scope.isInstituteWide && departmentId && !allowedDepts.includes(departmentId)) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot view programmes outside your assigned department.');
      }

      const where: Prisma.ProgrammeWhereInput = {
        ...(fullView ? {} : { isActive: true }),
        ...(scope.isInstituteWide
          ? departmentId
            ? { departmentId }
            : {}
          : scope.visibleProgrammeIds
          ? { id: { in: scope.visibleProgrammeIds } }
          : { departmentId: departmentId ?? { in: allowedDepts } }),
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

      const created = await prisma.$transaction(async (tx) => {
        const created = await tx.programme.create({
          data: input,
          include: {
            department: { select: { id: true, code: true, name: true } },
          },
        });

        await auditLog({
          tx,
          action: 'CREATE_PROGRAMME',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: created.departmentId,
          entityType: 'Programme',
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

      const departments = new Set([existing.departmentId, input.departmentId ?? existing.departmentId]);
      for (const departmentId of departments) {
        if (!findAuthorizationMatch(req.auth!, 'programme:edit', [{ scopeType: 'DEPARTMENT', scopeId: departmentId }])) {
          throw new AppError(403, 'FORBIDDEN', 'Editing this record requires authority in both departments.');
        }
      }

      const updated = await prisma.$transaction(async (tx) => {
        const lockedProgramme = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "programmes"
          WHERE "id" = ${id}
          FOR UPDATE
        `;
        if (lockedProgramme.length === 0) {
          throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Programme not found.');
        }

        const current = await tx.programme.findUniqueOrThrow({ where: { id } });
        if (current.departmentId !== existing.departmentId) {
          throw new AppError(
            409,
            'PROGRAMME_CHANGED',
            'The programme department changed while this update was being prepared. Reload and retry.'
          );
        }

        const nextDepartmentId = input.departmentId ?? current.departmentId;
        if (nextDepartmentId !== current.departmentId) {
          const incompatibleProfileCount = await tx.studentProfile.count({
            where: {
              programmeId: id,
              departmentId: { not: nextDepartmentId },
            },
          });
          if (incompatibleProfileCount > 0) {
            throw new AppError(
              409,
              'PROGRAMME_HAS_STUDENT_PROFILES',
              'The programme department cannot be changed while assigned student profiles would become inconsistent.'
            );
          }
        }

        const updated = await tx.programme.update({
          where: { id, departmentId: current.departmentId },
          data: input,
          include: {
            department: { select: { id: true, code: true, name: true } },
          },
        });

        await auditLog({
          tx,
          action: 'UPDATE_PROGRAMME',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: updated.departmentId,
          entityType: 'Programme',
          entityId: updated.id,
          oldValue: current,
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
  authorize('programme:delete'),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const existing = await prisma.programme.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Programme not found.');
      }

      const deleted = await prisma.$transaction(async (tx) => {
        const deleted = await tx.programme.delete({ where: { id } });

        await auditLog({
          tx,
          action: 'DELETE_PROGRAMME',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: deleted.departmentId,
          entityType: 'Programme',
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
