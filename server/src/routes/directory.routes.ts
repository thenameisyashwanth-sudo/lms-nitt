import { Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorizeAny } from '../middleware/auth.middleware.js';

import { enrolmentVisibility } from '../services/enrolmentVisibility.js';
import { getAuthorizedDepartments } from '../middleware/auth.middleware.js';

const router = Router();

router.get(
  '/students',
  authenticate,
  authorizeAny(['enrolment:create', 'enrolment:view', 'user:view']),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const auth = req.auth!;
      const management = getAuthorizedDepartments(auth, 'user:view');
      const enrolmentManagement = getAuthorizedDepartments(auth, 'enrolment:create');
      const where: Prisma.StudentProfileWhereInput = {
        AND: management === 'INSTITUTE' || enrolmentManagement === 'INSTITUTE' ? [] : [{ OR: [
          { departmentId: { in: [...management, ...enrolmentManagement] } },
          { enrolments: { some: enrolmentVisibility(auth) } },
          ...(auth.user.studentProfile ? [{ id: auth.user.studentProfile.id }] : []),
        ] }],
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
      const auth = req.auth!;
      const scope = getAuthorizedDepartments(auth, 'user:view');
      const academicScope = getAuthorizedDepartments(auth, 'audit:view_academic');
      const hodScope = getAuthorizedDepartments(auth, 'audit:view_department');
      const visibility: Prisma.FacultyProfileWhereInput = [scope, academicScope, hodScope].includes('INSTITUTE') ? {} : {
        OR: [
          { departmentId: { in: [...(scope === 'INSTITUTE' ? [] : scope), ...(academicScope === 'INSTITUTE' ? [] : academicScope), ...(hodScope === 'INSTITUTE' ? [] : hodScope)] } },
          { userId: auth.user.id },
          { courseAssignments: { some: { courseOffering: { enrolments: { some: enrolmentVisibility(auth) } } } } },
        ],
      };
      const searchFilter: Prisma.FacultyProfileWhereInput = search
        ? {
            OR: [
              { user: { fullName: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {};

      const where: Prisma.FacultyProfileWhereInput = { AND: [visibility, searchFilter] };
      const [total, items] = await Promise.all([
        prisma.facultyProfile.count({ where }),
        prisma.facultyProfile.findMany({
          where,
          skip,
          take: limit,
          orderBy: { employeeCode: 'asc' },
          select: {
            id: true, designation: true,
            user: { select: { id: true, fullName: true } },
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
  // Rooms are shared institute resources with no department owner.
  authorizeAny(['timetable:view_published']),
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
