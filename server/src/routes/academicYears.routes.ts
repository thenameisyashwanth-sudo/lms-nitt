import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';

const router = Router();

const createAcademicYearSchema = z.object({
  label: z.string().trim().min(4).max(32),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  isCurrent: z.boolean().optional().default(false),
});

const updateAcademicYearSchema = z.object({
  label: z.string().trim().min(4).max(32).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  isCurrent: z.boolean().optional(),
});

router.get(
  '/',
  authenticate,
  authorize('academic_year:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);

      const where: Prisma.AcademicYearWhereInput = search
        ? { label: { contains: search, mode: 'insensitive' } }
        : {};

      const [total, items] = await Promise.all([
        prisma.academicYear.count({ where }),
        prisma.academicYear.findMany({
          where,
          skip,
          take: limit,
          orderBy: { startDate: 'desc' },
          include: {
            _count: { select: { semesters: true } },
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
  authorize('academic_year:create'),
  async (req: Request, res: Response, next) => {
    try {
      const input = createAcademicYearSchema.parse(req.body);
      if (input.endDate <= input.startDate) {
        throw new AppError(400, 'INVALID_DATE_RANGE', 'End date must be after start date.');
      }

      const created = await prisma.$transaction(async (tx) => {
        if (input.isCurrent) {
          await tx.academicYear.updateMany({
            where: { isCurrent: true },
            data: { isCurrent: false },
          });
        }
        const year = await tx.academicYear.create({ data: input });
        await auditLog({
          action: 'CREATE_ACADEMIC_YEAR',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.ACADEMIC_WORKFLOW,
          entityType: 'AcademicYear',
          entityId: year.id,
          newValue: year,
          req,
          tx,
        });
        return year;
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
  authorize('academic_year:edit'),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const input = updateAcademicYearSchema.parse(req.body);

      const existing = await prisma.academicYear.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found.');
      }

      const nextStart = input.startDate ?? existing.startDate;
      const nextEnd = input.endDate ?? existing.endDate;
      if (nextEnd <= nextStart) {
        throw new AppError(400, 'INVALID_DATE_RANGE', 'End date must be after start date.');
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (input.isCurrent) {
          await tx.academicYear.updateMany({
            where: { isCurrent: true, id: { not: id } },
            data: { isCurrent: false },
          });
        }
        const year = await tx.academicYear.update({ where: { id }, data: input });
        await auditLog({
          action: 'UPDATE_ACADEMIC_YEAR',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.ACADEMIC_WORKFLOW,
          entityType: 'AcademicYear',
          entityId: year.id,
          oldValue: existing,
          newValue: year,
          req,
          tx,
        });
        return year;
      });

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
