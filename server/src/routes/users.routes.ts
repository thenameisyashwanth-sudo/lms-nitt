import bcrypt from 'bcrypt';
import { AuditScope, Prisma, RoleCode, ScopeType } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize, authorizeAny } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';

const router = Router();

const studentSchema = z.object({
  rollNumber: z.string().trim().min(2).max(32),
  departmentId: z.string().uuid(),
  programmeId: z.string().uuid(),
  provisionalRegDate: z.string().date().pipe(z.coerce.date()).optional(),
  admissionYear: z.coerce.number().int().min(2000).max(2100),
  currentSemester: z.coerce.number().int().min(1).max(16).optional(),
  section: z.string().trim().min(1).max(8).optional(),
  phdMode: z.enum(['FULL_TIME_HTRA','FULL_TIME_EXTERNAL','LATERAL','DIRECT','INTEGRATED','PART_TIME']).optional(),
});

type StudentInput = z.infer<typeof studentSchema>;

async function validateStudent(tx: Prisma.TransactionClient, profile: StudentInput | undefined,
  scopeId?: string | null) {
  if (!profile) throw new AppError(400, 'STUDENT_PROFILE_REQUIRED', 'Complete the student profile first.');
  if (scopeId !== undefined && profile.departmentId !== scopeId) {
    throw new AppError(400, 'STUDENT_DEPARTMENT_MISMATCH', 'The student department must match the role department.');
  }
  const programme = await tx.programme.findUnique({
    where: { id: profile.programmeId },
    select: { level: true, departmentId: true, isActive: true, department: { select: { isActive: true } } },
  });
  if (!programme) throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Programme not found.');
  if (!programme.isActive || !programme.department.isActive || programme.departmentId !== profile.departmentId) {
    throw new AppError(400, 'INVALID_STUDENT_PROGRAMME', 'Choose an active programme in the selected department.');
  }
  if (programme.level === 'PHD') {
    if (!profile.provisionalRegDate || !profile.phdMode) {
      throw new AppError(400, 'REGISTRATION_REQUIRED', 'Provide the provisional registration date and registration mode.');
    }
  } else {
    if (profile.phdMode || profile.provisionalRegDate) {
      throw new AppError(400, 'INVALID_REGISTRATION', 'Doctoral registration details apply only to Ph.D. programmes.');
    }
    if (!profile.currentSemester || !profile.section) {
      throw new AppError(400, 'CLASS_REQUIRED', 'Enter the current semester and section.');
    }
  }
}

const createUserSchema = z.object({
  email: z.string().trim().email().transform((v) => v.toLowerCase()),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(24).nullable().optional(),
  isActive: z.boolean().optional().default(true),
  initialRole: z
    .object({
      roleCode: z.enum(['ADMIN','FACULTY','STUDENT','HOD','DEAN_ACADEMICS']),
      scopeType: z.nativeEnum(ScopeType).default(ScopeType.INSTITUTE),
      scopeId: z.string().uuid().nullable().optional(),
    })
    .optional(),
  studentProfile: studentSchema.optional(),
  facultyProfile: z
    .object({
      employeeCode: z.string().trim().min(2).max(32),
      designation: z.string().trim().min(2).max(80),
      departmentId: z.string().uuid(),
    })
    .optional(),
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(24).nullable().optional(),
  avatarUrl: z.string().url().regex(/^https?:\/\//i).max(500).nullable().or(z.literal('')).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).max(128).optional(),
  studentProfile: studentSchema.optional(),
  facultyProfile: z
    .object({
      employeeCode: z.string().trim().min(2).max(32),
      designation: z.string().trim().min(2).max(80),
      departmentId: z.string().uuid(),
    })
    .optional(),
});

const assignRoleSchema = z.object({
  roleCode: z.enum(['ADMIN','FACULTY','STUDENT','HOD','DEAN_ACADEMICS']),
  scopeType: z.nativeEnum(ScopeType),
  scopeId: z.string().uuid().nullable().optional(),
});

const revokeRoleSchema = z.object({
  assignmentId: z.string().uuid().optional(),
  roleCode: z.enum(['ADMIN','FACULTY','STUDENT','HOD','DEAN_ACADEMICS']).optional(),
  scopeType: z.nativeEnum(ScopeType).optional(),
  scopeId: z.string().uuid().nullable().optional(),
});

const userSelectSafe = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  avatarUrl: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  studentProfile: {
    include: {
      department: { select: { id: true, code: true, name: true } },
      programme: { select: { id: true, code: true, name: true, level: true } },
    },
  },
  facultyProfile: {
    include: {
      department: { select: { id: true, code: true, name: true } },
    },
  },
  roleAssignments: {
    where: { isActive: true, revokedAt: null },
    include: {
      role: { select: { id: true, code: true, name: true } },
    },
  },
} satisfies Prisma.UserSelect;

router.get(
  '/roles/catalog',
  authenticate,
  authorizeAny(['user:view', 'role:assign']),
  async (_req: Request, res: Response, next) => {
    try {
      const roles = await prisma.role.findMany({
        where:{code:{notIn:['DIRECTOR','REGISTRAR']}},
        orderBy: { code: 'asc' },
        include: {
          permissions: {
            include: { permission: true },
          },
        },
      });
      sendSuccess(res, roles.map(r=>({...r,name:r.code==='ADMIN'?'Superuser (Admin)':r.name,permissions:r.permissions.filter(p=>['STUDENT','FACULTY'].includes(r.code)||!p.permission.code.startsWith('material:'))})));
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/',
  authenticate,
  authorize('user:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const roleFilter = z.enum(['ADMIN','FACULTY','STUDENT','HOD','DEAN_ACADEMICS']).optional().parse(req.query.role);
      const isActiveParam =
        typeof req.query.isActive === 'string' ? req.query.isActive : undefined;

      const where: Prisma.UserWhereInput = {
        ...(isActiveParam === 'true' ? { isActive: true } : {}),
        ...(isActiveParam === 'false' ? { isActive: false } : {}),
        ...(roleFilter
          ? {
              roleAssignments: {
                some: {
                  isActive: true,
                  revokedAt: null,
                  role: { code: roleFilter },
                },
              },
            }
          : {}),
        ...(search
          ? {
              OR: [
                { email: { contains: search, mode: 'insensitive' } },
                { fullName: { contains: search, mode: 'insensitive' } },
                { studentProfile: { rollNumber: { contains: search, mode: 'insensitive' } } },
                { facultyProfile: { employeeCode: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          select: userSelectSafe,
        }),
      ]);

      sendSuccess(res, items, 200, buildPaginationMeta(page, limit, total));
    } catch (err) {
      next(err);
    }
  }
);

const VALID_SCOPES_BY_ROLE: Record<RoleCode, ScopeType[]> = {
  DIRECTOR: [],
  REGISTRAR: [],
  ADMIN: [ScopeType.INSTITUTE],
  DEAN_ACADEMICS: [ScopeType.INSTITUTE],
  HOD: [ScopeType.DEPARTMENT, ScopeType.INSTITUTE],
  FACULTY: [
    ScopeType.INSTITUTE,
    ScopeType.DEPARTMENT,
    ScopeType.COURSE_OFFERING,
    ScopeType.PHD_COMMITTEE,
    ScopeType.PROJECT_PANEL,
  ],
  STUDENT: [ScopeType.DEPARTMENT],
};

function requireTeachingProfile(role: RoleCode, profile: unknown) {
  if ((role === 'FACULTY' || role === 'HOD') && !profile) {
    throw new AppError(400, 'FACULTY_PROFILE_REQUIRED',
      'Add an employee code, designation and department before assigning a faculty or HoD role.');
  }
}

async function validateRoleScope(
  tx: Prisma.TransactionClient,
  roleCode: RoleCode,
  scopeType: ScopeType,
  rawScopeId?: string | null
): Promise<string | null> {
  const allowedScopes = VALID_SCOPES_BY_ROLE[roleCode];
  if (!allowedScopes.includes(scopeType)) {
    throw new AppError(
      400,
      'INVALID_ROLE_SCOPE',
      `Role '${roleCode}' cannot be assigned with scope '${scopeType}'.`
    );
  }

  if (scopeType === ScopeType.INSTITUTE) {
    return null;
  }

  if (!rawScopeId) {
    throw new AppError(
      400,
      'SCOPE_ID_REQUIRED',
      `scopeId is required for scopeType '${scopeType}'.`
    );
  }

  if (scopeType === ScopeType.DEPARTMENT) {
    const dept = await tx.department.findUnique({ where: { id: rawScopeId }, select: { id: true } });
    if (!dept) throw new AppError(404, 'SCOPE_NOT_FOUND', 'Target department does not exist.');
  } else if (scopeType === ScopeType.COURSE_OFFERING) {
    const off = await tx.courseOffering.findUnique({ where: { id: rawScopeId }, select: { id: true } });
    if (!off) throw new AppError(404, 'SCOPE_NOT_FOUND', 'Target course offering does not exist.');
  } else if (scopeType === ScopeType.PHD_COMMITTEE) {
    const phd = await tx.studentProfile.findFirst({ where: { id: rawScopeId, programme: { level: 'PHD' } }, select: { id: true } });
    if (!phd) throw new AppError(404, 'SCOPE_NOT_FOUND', 'Target Ph.D. scholar does not exist.');
  } else if (scopeType === ScopeType.PROJECT_PANEL) {
    const proj = await tx.project.findUnique({ where: { id: rawScopeId }, select: { id: true } });
    if (!proj) throw new AppError(404, 'SCOPE_NOT_FOUND', 'Target project does not exist.');
  }

  return rawScopeId;
}

router.post(
  '/',
  authenticate,
  authorize('user:create'),
  async (req: Request, res: Response, next) => {
    try {
      const input = createUserSchema.parse(req.body);
      const passwordHash = await bcrypt.hash(input.password, 12);

      const created = await prisma.$transaction(async (tx) => {
        let initialRoleRecord = null;
        let resolvedInitialScopeId: string | null = null;
        if (input.initialRole) {
          requireTeachingProfile(input.initialRole.roleCode, input.facultyProfile);
          initialRoleRecord = await tx.role.findUnique({
            where: { code: input.initialRole.roleCode },
          });
          if (!initialRoleRecord) {
            throw new AppError(404, 'ROLE_NOT_FOUND', 'Specified role does not exist.');
          }
          resolvedInitialScopeId = await validateRoleScope(
            tx,
            input.initialRole.roleCode,
            input.initialRole.scopeType,
            input.initialRole.scopeId
          );
        }

        if (input.studentProfile || input.initialRole?.roleCode === 'STUDENT') {
          await validateStudent(tx, input.studentProfile, input.initialRole?.roleCode === 'STUDENT' ? resolvedInitialScopeId : undefined);
        }

        const user = await tx.user.create({
          data: {
            email: input.email,
            passwordHash,
            fullName: input.fullName,
            phone: input.phone ?? null,
            isActive: input.isActive,
            ...(input.studentProfile
              ? { studentProfile: { create: input.studentProfile } }
              : {}),
            ...(input.facultyProfile
              ? { facultyProfile: { create: input.facultyProfile } }
              : {}),
            ...(initialRoleRecord && input.initialRole
              ? {
                  roleAssignments: {
                    create: {
                      roleId: initialRoleRecord.id,
                      scopeType: input.initialRole.scopeType,
                      scopeId: resolvedInitialScopeId,
                    },
                  },
                }
              : {}),
          },
          select: userSelectSafe,
        });

        await auditLog({
          action: 'CREATE_USER',
          module: 'IDENTITY',
          auditScope: AuditScope.SYSTEM,
          entityType: 'User',
          entityId: user.id,
          newValue: user,
          req,
          tx,
        });

        return user;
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
  authorize('user:edit'),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      const input = updateUserSchema.parse(req.body);

      const existing = await prisma.user.findUnique({
        where: { id },
        select: userSelectSafe,
      });
      if (!existing) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
      }

      const data: Prisma.UserUpdateInput = {};
      if (input.fullName !== undefined) data.fullName = input.fullName;
      if (input.phone !== undefined) data.phone = input.phone;
      if (input.avatarUrl !== undefined) data.avatarUrl = input.avatarUrl || null;
      if (input.isActive !== undefined) data.isActive = input.isActive;
      if (input.password !== undefined) {
        data.passwordHash = await bcrypt.hash(input.password, 12);
      }
      if (input.password !== undefined || input.isActive === false) {
        data.tokenVersion = { increment: 1 };
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (input.studentProfile) {
          const assignment = await tx.userRoleAssignment.findFirst({
            where: { userId: id, isActive: true, revokedAt: null, role: { code: 'STUDENT' } },
            select: { scopeId: true },
          });
          await validateStudent(tx, input.studentProfile, assignment?.scopeId);
          if (existing.studentProfile && existing.studentProfile.programmeId !== input.studentProfile.programmeId) {
            const nextProgramme = await tx.programme.findUniqueOrThrow({ where: { id: input.studentProfile.programmeId } });
            if ((existing.studentProfile.programme.level === 'PHD') !== (nextProgramme.level === 'PHD')) {
              throw new AppError(400, 'PROGRAMME_CHANGE', 'Doctoral records cannot be converted to or from taught programmes here.');
            }
          }
          await tx.studentProfile.upsert({
            where: { userId: id },
            create: { userId: id, ...input.studentProfile },
            update: input.studentProfile,
          });
        }
        if (input.facultyProfile) {
          const dept = await tx.department.findUnique({ where: { id: input.facultyProfile.departmentId }, select: { id: true } });
          if (!dept) throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found.');
          await tx.facultyProfile.upsert({
            where: { userId: id },
            create: { userId: id, ...input.facultyProfile },
            update: input.facultyProfile,
          });
        }

        const updated = await tx.user.update({
          where: { id },
          data,
          select: userSelectSafe,
        });

        if (input.password || input.isActive === false) {
          await tx.refreshSession.updateMany({ where: { userId: id, revoked: false }, data: { revoked: true } });
        }
        await auditLog({
          tx,
          action: 'UPDATE_USER',
          module: 'IDENTITY',
          auditScope: AuditScope.SYSTEM,
          entityType: 'User',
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

const bulkUsersSchema = z.object({
  users: z
    .array(
      createUserSchema.extend({
        password: z.string().min(8).max(128),
      })
    )
    .min(1)
    .max(200),
});

router.post(
  '/bulk',
  authenticate,
  authorize('user:create'),
  async (req: Request, res: Response, next) => {
    try {
      const input = bulkUsersSchema.parse(req.body);
      const result = await prisma.$transaction(async (tx) => {
        const roles = await tx.role.findMany();
        const roleByCode = new Map(roles.map((r) => [r.code, r.id]));
        const emails = input.users.map((u) => u.email.toLowerCase());
        const existing = await tx.user.findMany({
          where: { email: { in: emails } },
          select: { email: true },
        });
        const existingSet = new Set(existing.map((e) => e.email.toLowerCase()));

        let createdCount = 0;
        const skippedEmails: string[] = [];

        for (const item of input.users) {
          const email = item.email.toLowerCase();
          if (existingSet.has(email)) {
            skippedEmails.push(email);
            continue;
          }
          existingSet.add(email);
          const passwordHash = await bcrypt.hash(item.password, 12);
          let roleAssignmentData:
            | {
                roleId: string;
                scopeType: ScopeType;
                scopeId: string | null;
              }
            | undefined;

          if (item.initialRole) {
            requireTeachingProfile(item.initialRole.roleCode, item.facultyProfile);
            const roleId = roleByCode.get(item.initialRole.roleCode);
            if (!roleId) {
              throw new AppError(404, 'ROLE_NOT_FOUND', `Role '${item.initialRole.roleCode}' does not exist.`);
            }
            const resolvedScopeId = await validateRoleScope(
              tx,
              item.initialRole.roleCode,
              item.initialRole.scopeType,
              item.initialRole.scopeId
            );
            roleAssignmentData = {
              roleId,
              scopeType: item.initialRole.scopeType,
              scopeId: resolvedScopeId,
            };
          }

          if (item.studentProfile || item.initialRole?.roleCode === 'STUDENT') {
            await validateStudent(tx, item.studentProfile, item.initialRole?.roleCode === 'STUDENT' ? roleAssignmentData?.scopeId : undefined);
          }
          await tx.user.create({
            data: {
              email,
              passwordHash,
              fullName: item.fullName,
              phone: item.phone ?? null,
              isActive: item.isActive,
              ...(item.studentProfile ? { studentProfile: { create: item.studentProfile } } : {}),
              ...(item.facultyProfile ? { facultyProfile: { create: item.facultyProfile } } : {}),
              ...(roleAssignmentData ? { roleAssignments: { create: roleAssignmentData } } : {}),
            },
          });
          createdCount += 1;
        }

        await auditLog({
          tx,
          action: 'BULK_CREATE_USER',
          module: 'IDENTITY',
          auditScope: AuditScope.SYSTEM,
          entityType: 'User',
          newValue: {
            requestedCount: input.users.length,
            createdCount,
            skippedCount: skippedEmails.length,
          },
          req,
        });

        return { createdCount, skippedCount: skippedEmails.length, skippedEmails };
      });

      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id',
  authenticate,
  authorize('user:delete'),
  async (req: Request, res: Response, next) => {
    try {
      const id = String(req.params.id);
      if (id === req.auth!.user.id) {
        throw new AppError(400, 'SELF_DELETE_BLOCKED', 'You cannot deactivate your own account.');
      }

      const existing = await prisma.user.findUnique({
        where: { id },
        select: userSelectSafe,
      });
      if (!existing) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
      }

      // Soft deactivate to preserve audit trail & institutional referential integrity
      const deactivated = await prisma.$transaction(async (tx) => {
        const deactivated = await tx.user.update({
          where: { id },
          data: { isActive: false, tokenVersion: { increment: 1 } },
          select: userSelectSafe,
        });

        {
          await tx.refreshSession.updateMany({ where: { userId: id, revoked: false }, data: { revoked: true } });
        }
        await auditLog({
          tx,
          action: 'DEACTIVATE_USER',
          module: 'IDENTITY',
          auditScope: AuditScope.SYSTEM,
          entityType: 'User',
          entityId: deactivated.id,
          oldValue: existing,
          newValue: deactivated,
          req,
        });
        return deactivated;
      });

      sendSuccess(res, { deactivated: true, user: deactivated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/roles',
  authenticate,
  authorize('role:assign'),
  async (req: Request, res: Response, next) => {
    try {
      const userId = String(req.params.id);
      const input = assignRoleSchema.parse(req.body);

      const [targetUser, role] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } }),
        prisma.role.findUnique({ where: { code: input.roleCode } }),
      ]);
      if (!targetUser) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Target user not found.');
      }
      if (!role) {
        throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found.');
      }

      const assignment = await prisma.$transaction(async (tx) => {
        const scopeId = await validateRoleScope(tx, input.roleCode, input.scopeType, input.scopeId);
        if (input.roleCode === 'STUDENT') {
          const profile = await tx.studentProfile.findUnique({ where: { userId } });
          const parsed = studentSchema.safeParse(profile && {
            ...profile, phdMode: profile.phdMode ?? undefined,
            provisionalRegDate: profile.provisionalRegDate?.toISOString().slice(0, 10),
          });
          await validateStudent(tx, parsed.data, scopeId);
        }
        if (input.roleCode === 'FACULTY' || input.roleCode === 'HOD') {
          requireTeachingProfile(input.roleCode, await tx.facultyProfile.findUnique({
            where: { userId }, select: { id: true },
          }));
        }
        const existing = await tx.userRoleAssignment.findFirst({
          where: {
            userId,
            roleId: role.id,
            scopeType: input.scopeType,
            scopeId,
            isActive: true,
            revokedAt: null,
          },
        });
        if (existing) {
          throw new AppError(409, 'ROLE_ALREADY_ASSIGNED', 'User already holds this scoped role.');
        }

        const assignment = await tx.userRoleAssignment.create({
          data: {
            userId,
            roleId: role.id,
            scopeType: input.scopeType,
            scopeId,
          },
          include: {
            role: { select: { id: true, code: true, name: true } },
          },
        });

        await auditLog({
          tx,
          action: 'ASSIGN_ROLE',
          module: 'IDENTITY',
          auditScope: AuditScope.SYSTEM,
          entityType: 'UserRoleAssignment',
          entityId: assignment.id,
          newValue: {
            userId,
            email: targetUser.email,
            roleCode: role.code,
            scopeType: assignment.scopeType,
            scopeId: assignment.scopeId,
          },
          req,
        });
        return assignment;
      });

      sendSuccess(res, assignment, 201);
    } catch (err) {
      next(err);
    }
  }
);

async function handleRevokeRole(req: Request, res: Response): Promise<void> {
  const userId = String(req.params.id);
  const paramAssignmentId =
    typeof req.params.assignmentId === 'string' ? req.params.assignmentId : undefined;
  const parsed = revokeRoleSchema.parse({
    ...(req.body || {}),
    ...(typeof req.query.assignmentId === 'string'
      ? { assignmentId: req.query.assignmentId }
      : {}),
    ...(paramAssignmentId ? { assignmentId: paramAssignmentId } : {}),
  });

  const revoked = await prisma.$transaction(async (tx) => {
    const existing = parsed.assignmentId
      ? await tx.userRoleAssignment.findFirst({
          where: { id: parsed.assignmentId, userId, isActive: true },
          include: { role: true },
        })
      : await tx.userRoleAssignment.findFirst({
          where: {
            userId,
            isActive: true,
            ...(parsed.roleCode ? { role: { code: parsed.roleCode } } : {}),
            ...(parsed.scopeType ? { scopeType: parsed.scopeType } : {}),
            ...(parsed.scopeId !== undefined ? { scopeId: parsed.scopeId } : {}),
          },
          include: { role: true },
        });

    if (!existing) {
      throw new AppError(404, 'ROLE_ASSIGNMENT_NOT_FOUND', 'Active role assignment not found.');
    }

    const revoked = await tx.userRoleAssignment.update({
      where: { id: existing.id, isActive: true, revokedAt: null },
      data: { isActive: false, revokedAt: new Date() },
      include: { role: { select: { id: true, code: true, name: true } } },
    });

    await auditLog({
      tx,
      action: 'REVOKE_ROLE',
      module: 'IDENTITY',
      auditScope: AuditScope.SYSTEM,
      entityType: 'UserRoleAssignment',
      entityId: revoked.id,
      oldValue: existing,
      newValue: revoked,
      req,
    });
    return revoked;
  });

  sendSuccess(res, { revokedAt: revoked.revokedAt, assignment: revoked });
}

router.delete(
  '/:id/roles/:assignmentId',
  authenticate,
  authorize('role:revoke'),
  async (req: Request, res: Response, next) => {
    try {
      await handleRevokeRole(req, res);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id/roles',
  authenticate,
  authorize('role:revoke'),
  async (req: Request, res: Response, next) => {
    try {
      await handleRevokeRole(req, res);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
