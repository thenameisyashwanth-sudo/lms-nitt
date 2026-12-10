import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import {
  authenticate,
  authorize,

} from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';

import { enrolmentVisibility } from '../services/enrolmentVisibility.js';

const router = Router();

const createEnrolmentSchema = z.object({
  studentId: z.string().uuid(),
  courseOfferingId: z.string().uuid(),
  isActive: z.boolean().optional().default(true),
});

const updateEnrolmentSchema = z.object({
  isActive: z.boolean(),
});

const bulkEnrolmentSchema = z.object({
  courseOfferingId: z.string().uuid(),
  rollNumbers: z
    .array(z.string().trim().min(2).max(32))
    .min(1, 'Provide at least one roll number.')
    .max(500),
});

router.get(
  '/',
  authenticate,
  authorize('enrolment:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const courseOfferingId =
        typeof req.query.courseOfferingId === 'string' && req.query.courseOfferingId
          ? req.query.courseOfferingId
          : undefined;
      const studentId =
        typeof req.query.studentId === 'string' && req.query.studentId
          ? req.query.studentId
          : undefined;

      const where: Prisma.EnrolmentWhereInput = {
        AND: [enrolmentVisibility(req.auth!)],
        ...(courseOfferingId ? { courseOfferingId } : {}),
        ...(studentId ? { studentId } : {}),
        ...(search
          ? {
              OR: [
                { student: { rollNumber: { contains: search, mode: 'insensitive' } } },
                { student: { user: { fullName: { contains: search, mode: 'insensitive' } } } },
                { courseOffering: { course: { code: { contains: search, mode: 'insensitive' } } } },
                {
                  courseOffering: { course: { title: { contains: search, mode: 'insensitive' } } },
                },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.enrolment.count({ where }),
        prisma.enrolment.findMany({
          where,
          skip,
          take: limit,
          orderBy: { enrolledAt: 'desc' },
          include: {
            student: {
              select: {
                id: true,
                rollNumber: true,
                currentSemester: true,
                section: true,
                user: { select: { id: true, fullName: true, email: true } },
                programme: { select: { id: true, code: true, name: true } },
              },
            },
            courseOffering: {
              include: {
                course: {
                  include: {
                    department: { select: { id: true, code: true, name: true } },
                  },
                },
                semester: { select: { id: true, name: true } },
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

router.post(
  '/',
  authenticate,
  authorize('enrolment:create', async (req) => {
    const offeringId =
      typeof req.body?.courseOfferingId === 'string' ? req.body.courseOfferingId : '';
    if (!offeringId) return null;
    const offering = await prisma.courseOffering.findUnique({
      where: { id: offeringId },
      select: { id: true, course: { select: { departmentId: true } } },
    });
    if (!offering) return null;
    return {
      scopeType: 'COURSE_OFFERING',
      scopeId: offering.id,
      departmentId: offering.course.departmentId,
    };
  }),
  async (req: Request, res: Response, next) => {
    try {
      const input = createEnrolmentSchema.parse(req.body);

      const [student, offering] = await Promise.all([
        prisma.studentProfile.findUnique({
          where: { id: input.studentId },
          include: { user: { select: { isActive: true } } },
        }),
        prisma.courseOffering.findUnique({
          where: { id: input.courseOfferingId },
          include: { course: { select: { departmentId: true } } },
        }),
      ]);
      if (!student) {
        throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');
      }
      if (!student.user.isActive) {
        throw new AppError(400, 'STUDENT_INACTIVE', 'Cannot enrol an inactive student account.');
      }
      if (!offering) {
        throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
      }

      const created = await prisma.$transaction(async (tx) => {
        const created = await tx.enrolment.create({
          data: input,
          include: {
            student: {
              select: {
                id: true,
                rollNumber: true,
                user: { select: { id: true, fullName: true, email: true } },
              },
            },
            courseOffering: {
              include: { course: true, semester: true },
            },
          },
        });

        await auditLog({
          tx,
          action: 'CREATE_ENROLMENT',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: offering.course.departmentId,
          entityType: 'Enrolment',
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
  authorize('enrolment:edit', async (req) => {
    const enrolment = await prisma.enrolment.findUnique({
      where: { id: String(req.params.id) },
      select: {
        courseOfferingId: true,
        courseOffering: { select: { course: { select: { departmentId: true } } } },
      },
    });
    if (!enrolment) return null;
    return {
      scopeType: 'COURSE_OFFERING',
      scopeId: enrolment.courseOfferingId,
      departmentId: enrolment.courseOffering.course.departmentId,
    };
  }),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const input = updateEnrolmentSchema.parse(req.body);

      const existing = await prisma.enrolment.findUnique({
        where: { id },
        include: { courseOffering: { select: { course: { select: { departmentId: true } } } } },
      });
      if (!existing) {
        throw new AppError(404, 'ENROLMENT_NOT_FOUND', 'Enrolment not found.');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const updated = await tx.enrolment.update({
          where: { id },
          data: input,
        });

        await auditLog({
          tx,
          action: 'UPDATE_ENROLMENT',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: existing.courseOffering.course.departmentId,
          entityType: 'Enrolment',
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

router.post(
  '/bulk',
  authenticate,
  authorize('enrolment:create', async (req) => {
    const offeringId =
      typeof req.body?.courseOfferingId === 'string' ? req.body.courseOfferingId : '';
    if (!offeringId) return null;
    const offering = await prisma.courseOffering.findUnique({
      where: { id: offeringId },
      select: { id: true, course: { select: { departmentId: true } } },
    });
    if (!offering) return null;
    return {
      scopeType: 'COURSE_OFFERING',
      scopeId: offering.id,
      departmentId: offering.course.departmentId,
    };
  }),
  async (req: Request, res: Response, next) => {
    try {
      const input = bulkEnrolmentSchema.parse(req.body);
      const uniqueRolls = Array.from(new Set(input.rollNumbers.map((r) => r.trim().toUpperCase())));

      const offering = await prisma.courseOffering.findUnique({
        where: { id: input.courseOfferingId },
        include: { course: { select: { code: true, departmentId: true } } },
      });
      if (!offering) {
        throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
      }

      const students = await prisma.studentProfile.findMany({
        where: {
          rollNumber: { in: uniqueRolls, mode: 'insensitive' },
          user: { isActive: true },
        },
        select: { id: true, rollNumber: true },
      });

      const foundByRoll = new Map(students.map((s) => [s.rollNumber.toUpperCase(), s]));
      const notFoundRolls = uniqueRolls.filter((r) => !foundByRoll.has(r));

      const existingEnrolments = await prisma.enrolment.findMany({
        where: {
          courseOfferingId: offering.id,
          studentId: { in: students.map((s) => s.id) },
        },
        select: { id: true, studentId: true, isActive: true },
      });
      const existingMap = new Map(existingEnrolments.map((e) => [e.studentId, e]));

      const result = await prisma.$transaction(async (tx) => {
        const toCreate = students
          .filter((s) => !existingMap.has(s.id))
          .map((s) => ({ studentId: s.id, courseOfferingId: offering.id, isActive: true }));
        const toReactivateIds = students
          .map((s) => existingMap.get(s.id))
          .filter((prev): prev is { id: string; studentId: string; isActive: boolean } =>
            Boolean(prev && !prev.isActive)
          )
          .map((prev) => prev.id);

        if (toCreate.length > 0) {
          await tx.enrolment.createMany({ data: toCreate });
        }
        if (toReactivateIds.length > 0) {
          await tx.enrolment.updateMany({
            where: { id: { in: toReactivateIds } },
            data: { isActive: true },
          });
        }

        const createdCount = toCreate.length;
        const reactivatedCount = toReactivateIds.length;
        const skippedCount = students.length - createdCount - reactivatedCount;

        await auditLog({
          tx,
          action: 'BULK_CREATE_ENROLMENT',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: offering.course.departmentId,
          entityType: 'CourseOffering',
          entityId: offering.id,
          newValue: {
            courseCode: offering.course.code,
            requestedCount: uniqueRolls.length,
            createdCount,
            reactivatedCount,
            skippedCount,
            notFoundCount: notFoundRolls.length,
          },
          req,
        });

        return { createdCount, reactivatedCount, skippedCount, notFoundRolls };
      });

      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
