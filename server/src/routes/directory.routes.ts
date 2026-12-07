import { Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorizeAny } from '../middleware/auth.middleware.js';

const router = Router();

router.get(
  '/students',
  authenticate,
  authorizeAny(['enrolment:create', 'enrolment:view', 'user:view']),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const auth = req.auth!;
      const isInstitute =
        auth.permissionSet.has('user:view') ||
        auth.permissionSet.has('audit:view_academic') ||
        auth.permissionSet.has('audit:view_system');

      const deptIds = auth.assignments
        .filter((a) => a.scopeType === 'DEPARTMENT' && a.scopeId)
        .map((a) => a.scopeId!);

      const where: Prisma.StudentProfileWhereInput = {
        ...(!isInstitute && deptIds.length > 0
          ? { departmentId: { in: deptIds } }
          : !isInstitute && auth.user.studentProfile
          ? { id: auth.user.studentProfile.id }
          : !isInstitute
          ? { id: '__none__' }
          : {}),
        ...(search
          ? {
              OR: [
                { rollNumber: { contains: search, mode: 'insensitive' } },
                { user: { fullName: { contains: search, mode: 'insensitive' } } },
                { user: { email: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.studentProfile.count({ where }),
        prisma.studentProfile.findMany({
          where,
          skip,
          take: limit,
          orderBy: { rollNumber: 'asc' },
          include: {
            user: { select: { id: true, fullName: true, email: true, isActive: true } },
            department: { select: { id: true, code: true, name: true } },
            programme: { select: { id: true, code: true, name: true, level: true } },
          },
        }),
      ]);

      sendSuccess(res, items, 200, buildPaginationMeta(page, limit, total));
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/faculty',
  authenticate,
  authorizeAny(['course_offering:view', 'course_offering:create', 'user:view']),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const where: Prisma.FacultyProfileWhereInput = search
        ? {
            OR: [
              { employeeCode: { contains: search, mode: 'insensitive' } },
              { user: { fullName: { contains: search, mode: 'insensitive' } } },
              { user: { email: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {};

      const [total, items] = await Promise.all([
        prisma.facultyProfile.count({ where }),
        prisma.facultyProfile.findMany({
          where,
          skip,
          take: limit,
          orderBy: { employeeCode: 'asc' },
          include: {
            user: { select: { id: true, fullName: true, email: true, isActive: true } },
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

router.get(
  '/rooms',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const where: Prisma.RoomWhereInput = search
        ? {
            OR: [
              { code: { contains: search, mode: 'insensitive' } },
              { building: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {};

      const [total, items] = await Promise.all([
        prisma.room.count({ where }),
        prisma.room.findMany({
          where,
          skip,
          take: limit,
          orderBy: { code: 'asc' },
        }),
      ]);

      sendSuccess(res, items, 200, buildPaginationMeta(page, limit, total));
    } catch (err) {
      next(err);
    }
  }
);

export default router;
