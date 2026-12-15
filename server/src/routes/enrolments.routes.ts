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
import {
  assertCourseOfferingCohortMutable,
  lockCourseOfferingCohort,
} from '../services/enrolmentCohortLock.js';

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

async function getEnrolmentOffering(tx: Prisma.TransactionClient, courseOfferingId: string) {
  const offering = await tx.courseOffering.findUnique({
    where: { id: courseOfferingId },
    include: {
      course: {
        select: {
          code: true,
          departmentId: true,
          isActive: true,
          department: { select: { isActive: true } },
        },
      },
      semester: { select: { isActive: true } },
    },
  });
  if (!offering) {
    throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
  }
  if (!offering.course.isActive || !offering.course.department.isActive || !offering.semester.isActive) {
    throw new AppError(
      409,
      'OFFERING_NOT_AVAILABLE',
      'The course, department, and semester must be active for enrolment.'
    );
  }
  return offering;
}

type EnrolmentStudent = {
  id: string;
  rollNumber: string;
  departmentId: string;
  user: { isActive: boolean };
  department: { isActive: boolean };
  programme: { isActive: boolean; departmentId: string };
};

function assertStudentEligible(student: EnrolmentStudent): void {
  if (
    !student.user.isActive ||
    !student.department.isActive ||
    !student.programme.isActive
  ) {
    throw new AppError(
      409,
      'STUDENT_NOT_ELIGIBLE',
      `Student ${student.rollNumber} and their academic records must be active.`
    );
  }
  if (student.programme.departmentId !== student.departmentId) {
    throw new AppError(
      409,
      'INVALID_STUDENT_PROFILE',
      `Student ${student.rollNumber} has a programme that does not belong to their department.`
    );
  }
}

const enrolmentStudentSelect = {
  id: true,
  rollNumber: true,
  departmentId: true,
  user: { select: { isActive: true } },
  department: { select: { isActive: true } },
  programme: { select: { isActive: true, departmentId: true } },
} satisfies Prisma.StudentProfileSelect;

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

      const created = await prisma.$transaction(async (tx) => {
        await lockCourseOfferingCohort(tx, input.courseOfferingId);
        const offering = await getEnrolmentOffering(tx, input.courseOfferingId);
        const student = await tx.studentProfile.findUnique({
          where: { id: input.studentId },
          select: enrolmentStudentSelect,
        });
        if (!student) {
          throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');
        }
        assertStudentEligible(student);
        if (input.isActive) {
          await assertCourseOfferingCohortMutable(tx, offering.id);
        }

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

      const existing = await prisma.enrolment.findUnique({ where: { id } });
      if (!existing) {
        throw new AppError(404, 'ENROLMENT_NOT_FOUND', 'Enrolment not found.');
      }

      const updated = await prisma.$transaction(async (tx) => {
        await lockCourseOfferingCohort(tx, existing.courseOfferingId);
        const current = await tx.enrolment.findUnique({
          where: { id },
          include: { courseOffering: { select: { course: { select: { departmentId: true } } } } },
        });
        if (!current) {
          throw new AppError(404, 'ENROLMENT_NOT_FOUND', 'Enrolment not found.');
        }
        if (input.isActive !== current.isActive) {
          await assertCourseOfferingCohortMutable(tx, current.courseOfferingId);
          if (input.isActive) {
            const offering = await getEnrolmentOffering(tx, current.courseOfferingId);
            const student = await tx.studentProfile.findUnique({
              where: { id: current.studentId },
              select: enrolmentStudentSelect,
            });
            if (!student) {
              throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');
            }
            assertStudentEligible(student);
            if (!offering.course.isActive) {
              throw new AppError(409, 'OFFERING_NOT_AVAILABLE', 'Course offering is not available for enrolment.');
            }
          }
        }
        const updated = await tx.enrolment.update({
          where: { id },
          data: input,
        });

        await auditLog({
          tx,
          action: 'UPDATE_ENROLMENT',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: current.courseOffering.course.departmentId,
          entityType: 'Enrolment',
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

      const result = await prisma.$transaction(async (tx) => {
        await lockCourseOfferingCohort(tx, input.courseOfferingId);
        const offering = await getEnrolmentOffering(tx, input.courseOfferingId);
        const students = await tx.studentProfile.findMany({
          where: { rollNumber: { in: uniqueRolls, mode: 'insensitive' } },
          select: enrolmentStudentSelect,
        });
        const foundByRoll = new Map(students.map((student) => [student.rollNumber.toUpperCase(), student]));
        const notFoundRolls = uniqueRolls.filter((roll) => !foundByRoll.has(roll));
        for (const student of students) {
          assertStudentEligible(student);
        }

        const existingEnrolments = await tx.enrolment.findMany({
          where: {
            courseOfferingId: offering.id,
            studentId: { in: students.map((s) => s.id) },
          },
          select: { id: true, studentId: true, isActive: true },
        });
        const existingMap = new Map(existingEnrolments.map((e) => [e.studentId, e]));
        const cohortChanges = students.some((student) => {
          const previous = existingMap.get(student.id);
          return !previous || !previous.isActive;
        });
        if (cohortChanges) {
          await assertCourseOfferingCohortMutable(tx, offering.id);
        }

        let createdCount = 0;
        let reactivatedCount = 0;
        let skippedCount = 0;

        const toCreate = students
          .filter((student) => !existingMap.has(student.id))
          .map((student) => ({
            studentId: student.id,
            courseOfferingId: offering.id,
            isActive: true,
          }));
        const toReactivateIds = students
          .map((student) => existingMap.get(student.id))
          .filter((previous): previous is { id: string; studentId: string; isActive: boolean } =>
            Boolean(previous && !previous.isActive)
          )
          .map((previous) => previous.id);
        createdCount = toCreate.length;
        reactivatedCount = toReactivateIds.length;
        skippedCount = students.length - createdCount - reactivatedCount;

        if (toCreate.length > 0) {
          await tx.enrolment.createMany({ data: toCreate });
        }
        if (toReactivateIds.length > 0) {
          await tx.enrolment.updateMany({
            where: { id: { in: toReactivateIds } },
            data: { isActive: true },
          });
        }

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
