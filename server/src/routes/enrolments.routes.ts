import { AuditScope, Prisma, ScopeType } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import {
  authenticate,
  authorize,
  getAuthorizedDepartments,
} from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';

const router = Router();

const createEnrolmentSchema = z.object({
  studentId: z.string().uuid(),
  courseOfferingId: z.string().uuid(),
  isActive: z.boolean().optional().default(true),
});

const updateEnrolmentSchema = z.object({
  isActive: z.boolean(),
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

      const auth = req.auth!;
      const deptScope = getAuthorizedDepartments(auth, 'enrolment:view');

      let scopeFilter: Prisma.EnrolmentWhereInput = {};
      if (deptScope !== 'INSTITUTE') {
        const scopeClauses: Prisma.EnrolmentWhereInput[] = [];
        if (deptScope.length > 0) {
          scopeClauses.push({
            courseOffering: { course: { departmentId: { in: deptScope } } },
          });
        }
        const offeringIds = auth.assignments
          .filter((a) => a.scopeType === ScopeType.COURSE_OFFERING && a.scopeId)
          .map((a) => a.scopeId!);
        if (offeringIds.length > 0) {
          scopeClauses.push({ courseOfferingId: { in: offeringIds } });
        }
        if (auth.user.studentProfile) {
          scopeClauses.push({ studentId: auth.user.studentProfile.id });
        }
        if (scopeClauses.length === 0) {
          sendSuccess(res, [], 200, buildPaginationMeta(page, limit, 0));
          return;
        }
        scopeFilter = { OR: scopeClauses };
      }

      const where: Prisma.EnrolmentWhereInput = {
        ...scopeFilter,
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
        prisma.studentProfile.findUnique({ where: { id: input.studentId } }),
        prisma.courseOffering.findUnique({
          where: { id: input.courseOfferingId },
          include: { course: { select: { departmentId: true } } },
        }),
      ]);
      if (!student) {
        throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');
      }
      if (!offering) {
        throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
      }

      const created = await prisma.enrolment.create({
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
        action: 'CREATE_ENROLMENT',
        module: 'ACADEMIC_DATA',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: offering.course.departmentId,
        entityType: 'Enrolment',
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

      const updated = await prisma.enrolment.update({
        where: { id },
        data: input,
      });

      await auditLog({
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

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
