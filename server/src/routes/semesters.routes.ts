import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';

const router = Router();

const createSemesterSchema = z.object({
  academicYearId: z.string().uuid(),
  name: z.string().trim().min(2).max(64),
  termNumber: z.coerce.number().int().min(1).max(12),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  isActive: z.boolean().optional().default(false),
});

const updateSemesterSchema = z.object({
  name: z.string().trim().min(2).max(64).optional(),
  termNumber: z.coerce.number().int().min(1).max(12).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  isActive: z.boolean().optional(),
});

router.get(
  '/',
  authenticate,
  authorize('semester:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const academicYearId =
        typeof req.query.academicYearId === 'string' && req.query.academicYearId
          ? req.query.academicYearId
          : undefined;

      const where: Prisma.SemesterWhereInput = {
        ...(academicYearId ? { academicYearId } : {}),
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      };

      const [total, items] = await Promise.all([
        prisma.semester.count({ where }),
        prisma.semester.findMany({
          where,
          skip,
          take: limit,
          orderBy: [{ startDate: 'desc' }, { termNumber: 'asc' }],
          include: {
            academicYear: { select: { id: true, label: true, isCurrent: true } },
            _count: { select: { courseOfferings: true } },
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
  authorize('semester:create'),
  async (req: Request, res: Response, next) => {
    try {
      const input = createSemesterSchema.parse(req.body);
      if (input.endDate <= input.startDate) {
        throw new AppError(400, 'INVALID_DATE_RANGE', 'End date must be after start date.');
      }

      const year = await prisma.academicYear.findUnique({ where: { id: input.academicYearId } });
      if (!year) {
        throw new AppError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found.');
      }

      const created = await prisma.$transaction(async (tx) => {
        if (input.isActive) {
          await tx.semester.updateMany({
            where: { isActive: true },
            data: { isActive: false },
          });
        }
        const sem = await tx.semester.create({
          data: input,
          include: { academicYear: { select: { id: true, label: true, isCurrent: true } } },
        });
        await auditLog({
          action: 'CREATE_SEMESTER',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.ACADEMIC_WORKFLOW,
          entityType: 'Semester',
          entityId: sem.id,
          newValue: sem,
          req,
          tx,
        });
        return sem;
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
  authorize('semester:edit'),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const input = updateSemesterSchema.parse(req.body);

      const existing = await prisma.semester.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'SEMESTER_NOT_FOUND', 'Semester not found.');
      }

      const nextStart = input.startDate ?? existing.startDate;
      const nextEnd = input.endDate ?? existing.endDate;
      if (nextEnd <= nextStart) {
        throw new AppError(400, 'INVALID_DATE_RANGE', 'End date must be after start date.');
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (input.isActive) {
          await tx.semester.updateMany({
            where: { isActive: true, id: { not: id } },
            data: { isActive: false },
          });
        }
        const sem = await tx.semester.update({
          where: { id },
          data: input,
          include: { academicYear: { select: { id: true, label: true, isCurrent: true } } },
        });
        await auditLog({
          action: 'UPDATE_SEMESTER',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.ACADEMIC_WORKFLOW,
          entityType: 'Semester',
          entityId: sem.id,
          oldValue: existing,
          newValue: sem,
          req,
          tx,
        });
        return sem;
      });

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
