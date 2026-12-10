import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import { buildOfferingVisibilityWhere, resolveAcademicScope } from '../services/academicScope.js';

const router = Router();

const createOfferingSchema = z.object({
  courseId: z.string().uuid(),
  semesterId: z.string().uuid(),
  section: z.string().trim().min(1).max(16).default('A'),
  batchLabel: z.string().trim().max(64).nullable().optional(),
  facultyIds: z.array(z.string().uuid()).optional(),
});

const updateOfferingSchema = z.object({
  section: z.string().trim().min(1).max(16).optional(),
  batchLabel: z.string().trim().max(64).nullable().optional(),
  facultyIds: z.array(z.string().uuid()).optional(),
});

router.get(
  '/',
  authenticate,
  authorize('course_offering:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const semesterId =
        typeof req.query.semesterId === 'string' && req.query.semesterId
          ? req.query.semesterId
          : undefined;
      const departmentId =
        typeof req.query.departmentId === 'string' && req.query.departmentId
          ? req.query.departmentId
          : undefined;
      const scope = await resolveAcademicScope(req.auth!);

      if (!scope.isInstituteWide && departmentId && !scope.governedDepartmentIds.includes(departmentId)) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot view course offerings outside your authorized scope.');
      }

      const where: Prisma.CourseOfferingWhereInput = {
        AND: [
          buildOfferingVisibilityWhere(scope),
          ...(semesterId ? [{ semesterId }] : []),
          ...(departmentId ? [{ course: { departmentId } }] : []),
          ...(search
            ? [
                {
                  OR: [
                    { course: { code: { contains: search, mode: 'insensitive' as const } } },
                    { course: { title: { contains: search, mode: 'insensitive' as const } } },
                    { batchLabel: { contains: search, mode: 'insensitive' as const } },
                  ],
                },
              ]
            : []),
        ],
      };

      const [total, items] = await Promise.all([
        prisma.courseOffering.count({ where }),
        prisma.courseOffering.findMany({
          where,
          skip,
          take: limit,
          orderBy: [{ course: { code: 'asc' } }, { section: 'asc' }],
          include: {
            course: {
              include: {
                department: { select: { id: true, code: true, name: true } },
              },
            },
            semester: {
              include: {
                academicYear: { select: { id: true, label: true } },
              },
            },
            facultyAssignments: {
              include: {
                faculty: {
                  include: {
                    user: { select: { id: true, fullName: true, email: true } },
                  },
                },
              },
            },
            _count: { select: { enrolments: true } },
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
  authorize('course_offering:create', async (req) => {
    const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId : '';
    if (!courseId) return null;
    const course = await prisma.course.findUnique({
      where: { id: courseId },
      select: { departmentId: true },
    });
    if (!course) return null;
    return {
      scopeType: 'DEPARTMENT',
      scopeId: course.departmentId,
      departmentId: course.departmentId,
    };
  }),
  async (req: Request, res: Response, next) => {
    try {
      const input = createOfferingSchema.parse(req.body);

      const [course, semester] = await Promise.all([
        prisma.course.findUnique({ where: { id: input.courseId } }),
        prisma.semester.findUnique({ where: { id: input.semesterId } }),
      ]);
      if (!course) {
        throw new AppError(404, 'COURSE_NOT_FOUND', 'Course not found.');
      }
      if (!semester) {
        throw new AppError(404, 'SEMESTER_NOT_FOUND', 'Semester not found.');
      }

      if (input.facultyIds?.length) {
        const faculty = await prisma.facultyProfile.findMany({
          where: { id: { in: input.facultyIds } },
          select: {
            id: true,
            user: { select: { isActive: true } },
            department: { select: { isActive: true } },
          },
        });
        const facultyById = new Map(faculty.map((profile) => [profile.id, profile]));
        const invalidFacultyIds = input.facultyIds.filter((facultyId) => {
          const profile = facultyById.get(facultyId);
          return !profile || !profile.user.isActive || !profile.department.isActive;
        });
        if (invalidFacultyIds.length) {
          throw new AppError(
            409,
            'FACULTY_NOT_ACTIVE',
            'Course offerings can only be assigned to active faculty profiles.'
          );
        }
      }

      const created = await prisma.$transaction(async (tx) => {
        const offering = await tx.courseOffering.create({
          data: {
            courseId: input.courseId,
            semesterId: input.semesterId,
            section: input.section,
            batchLabel: input.batchLabel ?? null,
            ...(input.facultyIds && input.facultyIds.length > 0
              ? {
                  facultyAssignments: {
                    create: input.facultyIds.map((facultyId, index) => ({
                      facultyId,
                      isPrimary: index === 0,
                    })),
                  },
                }
              : {}),
          },
          include: {
            course: { include: { department: { select: { id: true, code: true, name: true } } } },
            semester: true,
            facultyAssignments: true,
          },
        });

        await auditLog({
          action: 'CREATE_COURSE_OFFERING',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: course.departmentId,
          entityType: 'CourseOffering',
          entityId: offering.id,
          newValue: offering,
          req,
          tx,
        });

        return offering;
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
  authorize('course_offering:edit', async (req) => {
    const offering = await prisma.courseOffering.findUnique({
      where: { id: String(req.params.id) },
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
      const id = String(req.params.id);
      const input = updateOfferingSchema.parse(req.body);

      const existing = await prisma.courseOffering.findUnique({
        where: { id },
        include: { course: { select: { departmentId: true } } },
      });
      if (!existing) {
        throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (input.facultyIds !== undefined) {
          const uniqueFacultyIds = Array.from(new Set(input.facultyIds));
          if (uniqueFacultyIds.length > 0) {
            const facCount = await tx.facultyProfile.count({
              where: { id: { in: uniqueFacultyIds }, user: { isActive: true } },
            });
            if (facCount !== uniqueFacultyIds.length) {
              throw new AppError(400, 'FACULTY_NOT_FOUND', 'All assigned faculty must exist and be active.');
            }
          }
          await tx.facultyCourseAssignment.deleteMany({ where: { courseOfferingId: id } });
          if (uniqueFacultyIds.length > 0) {
            await tx.facultyCourseAssignment.createMany({
              data: uniqueFacultyIds.map((facultyId, index) => ({
                facultyId,
                courseOfferingId: id,
                isPrimary: index === 0,
              })),
            });
          }
        }

        const updated = await tx.courseOffering.update({
          where: { id },
          data: {
            ...(input.section !== undefined ? { section: input.section } : {}),
            ...(input.batchLabel !== undefined ? { batchLabel: input.batchLabel } : {}),
          },
          include: {
            course: { include: { department: { select: { id: true, code: true, name: true } } } },
            semester: true,
            facultyAssignments: {
              include: {
                faculty: {
                  select: {
                    id: true,
                    employeeCode: true,
                    user: { select: { id: true, fullName: true, email: true } },
                  },
                },
              },
            },
          },
        });

        await auditLog({
          tx,
          action: 'UPDATE_COURSE_OFFERING',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: existing.course.departmentId,
          entityType: 'CourseOffering',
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
