import bcrypt from 'bcrypt';
import { AuditScope, Prisma, RoleCode, ScopeType } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize, authorizeAny } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import { validateRoleScopeTarget } from '../services/roleScope.js';

const router = Router();

const createUserSchema = z.object({
  email: z.string().trim().email().transform((v) => v.toLowerCase()),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(24).nullable().optional(),
  isActive: z.boolean().optional().default(true),
  initialRole: z
    .object({
      roleCode: z.nativeEnum(RoleCode),
      scopeType: z.nativeEnum(ScopeType).default(ScopeType.INSTITUTE),
      scopeId: z.string().uuid().nullable().optional(),
    })
    .optional(),
  studentProfile: z
    .object({
      rollNumber: z.string().trim().min(2).max(32),
      departmentId: z.string().uuid(),
      programmeId: z.string().uuid(),
      admissionYear: z.coerce.number().int().min(2000).max(2100),
      currentSemester: z.coerce.number().int().min(1).max(16).default(1),
      section: z.string().trim().min(1).max(8).default('A'),
    })
    .optional(),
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
  studentProfile: z
    .object({
      rollNumber: z.string().trim().min(2).max(32),
      departmentId: z.string().uuid(),
      programmeId: z.string().uuid(),
      admissionYear: z.coerce.number().int().min(2000).max(2100),
      currentSemester: z.coerce.number().int().min(1).max(16).default(1),
      section: z.string().trim().min(1).max(8).default('A'),
    })
    .optional(),
  facultyProfile: z
    .object({
      employeeCode: z.string().trim().min(2).max(32),
      designation: z.string().trim().min(2).max(80),
      departmentId: z.string().uuid(),
    })
    .optional(),
});

const assignRoleSchema = z.object({
  roleCode: z.nativeEnum(RoleCode),
  scopeType: z.nativeEnum(ScopeType),
  scopeId: z.string().uuid().nullable().optional(),
});

const revokeRoleSchema = z.object({
  assignmentId: z.string().uuid().optional(),
  roleCode: z.nativeEnum(RoleCode).optional(),
  scopeType: z.nativeEnum(ScopeType).optional(),
  scopeId: z.string().uuid().nullable().optional(),
});

type RoleProfileData = {
  studentProfile?: { departmentId: string; programmeId: string } | null;
  facultyProfile?: { departmentId: string } | null;
};

async function lockProgrammeRow(
  db: Prisma.TransactionClient | typeof prisma,
  programmeId: string
): Promise<{ id: string; departmentId: string } | null> {
  const rows = await db.$queryRaw<Array<{ id: string; departmentId: string }>>`
    SELECT "id", "department_id" AS "departmentId"
    FROM "programmes"
    WHERE "id" = ${programmeId}
    FOR UPDATE
  `;
  return rows[0] ?? null;
}

async function validateRoleProfileScope(
  db: Prisma.TransactionClient | typeof prisma,
  roleCode: RoleCode,
  scopeType: ScopeType,
  scopeId: string | null,
  profiles: RoleProfileData
): Promise<void> {
  if (roleCode === RoleCode.STUDENT) {
    const profile = profiles.studentProfile;
    if (!profile) {
      throw new AppError(
        400,
        'STUDENT_PROFILE_REQUIRED',
        'Student profile details are required when assigning the STUDENT role.'
      );
    }

    const programme = await lockProgrammeRow(db, profile.programmeId);
    if (!programme) {
      throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Student programme does not exist.');
    }
    if (programme.departmentId !== profile.departmentId) {
      throw new AppError(
        400,
        'PROGRAMME_DEPARTMENT_MISMATCH',
        'Student programme does not belong to the profile department.'
      );
    }
    if (scopeType !== ScopeType.DEPARTMENT || scopeId !== profile.departmentId) {
      throw new AppError(
        400,
        'ROLE_SCOPE_PROFILE_MISMATCH',
        'Student role department must match the student profile department.'
      );
    }
  }

  if (roleCode === RoleCode.FACULTY) {
    const profile = profiles.facultyProfile;
    if (!profile) {
      throw new AppError(
        400,
        'FACULTY_PROFILE_REQUIRED',
        'Faculty profile details are required when assigning the FACULTY role.'
      );
    }
    if (scopeType === ScopeType.DEPARTMENT && scopeId !== profile.departmentId) {
      throw new AppError(
        400,
        'ROLE_SCOPE_PROFILE_MISMATCH',
        'Faculty department role scope must match the faculty profile department.'
      );
    }
  }
}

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
        orderBy: { code: 'asc' },
        include: {
          permissions: {
            include: { permission: true },
          },
        },
      });
      sendSuccess(res, roles);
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
      const roleFilter =
        typeof req.query.role === 'string' && req.query.role
          ? (req.query.role as RoleCode)
          : undefined;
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

router.post(
  '/',
  authenticate,
  authorize('user:create'),
  async (req: Request, res: Response, next) => {
    try {
      const input = createUserSchema.parse(req.body);
      const passwordHash = await bcrypt.hash(input.password, 12);

      const created = await prisma.$transaction(async (tx) => {
        if (input.initialRole?.roleCode === RoleCode.STUDENT && !input.studentProfile) {
          throw new AppError(
            400,
            'STUDENT_PROFILE_REQUIRED',
            'Student profile details are required when creating a STUDENT account.'
          );
        }
        if (input.initialRole?.roleCode === RoleCode.FACULTY && !input.facultyProfile) {
          throw new AppError(
            400,
            'FACULTY_PROFILE_REQUIRED',
            'Faculty profile details are required when creating a FACULTY account.'
          );
        }

        if (input.studentProfile) {
          const programme = await lockProgrammeRow(tx, input.studentProfile.programmeId);
          const dept = await tx.department.findUnique({
            where: { id: input.studentProfile.departmentId },
            select: { id: true },
          });
          if (!dept) {
            throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Student department does not exist.');
          }
          if (!programme) {
            throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Selected programme does not exist.');
          }
          if (programme.departmentId !== input.studentProfile.departmentId) {
            throw new AppError(
              400,
              'PROGRAMME_DEPARTMENT_MISMATCH',
              'Selected programme does not belong to the selected department.'
            );
          }
        }

        if (input.facultyProfile) {
          const dept = await tx.department.findUnique({
            where: { id: input.facultyProfile.departmentId },
            select: { id: true },
          });
          if (!dept) {
            throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Faculty department does not exist.');
          }
        }

        let initialRoleRecord: { id: string } | null = null;
        let normalizedInitialScopeId: string | null = null;
        if (input.initialRole) {
          initialRoleRecord = await tx.role.findUnique({
            where: { code: input.initialRole.roleCode },
          });
          if (!initialRoleRecord) {
            throw new AppError(404, 'ROLE_NOT_FOUND', 'Specified role does not exist.');
          }
          normalizedInitialScopeId = await validateRoleScopeTarget(
            input.initialRole.roleCode,
            input.initialRole.scopeType,
            input.initialRole.scopeId,
            tx
          );
          await validateRoleProfileScope(
            tx,
            input.initialRole.roleCode,
            input.initialRole.scopeType,
            normalizedInitialScopeId,
            {
              studentProfile: input.studentProfile,
              facultyProfile: input.facultyProfile,
            }
          );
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
                      scopeId: normalizedInitialScopeId,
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
          const [dept, prog] = await Promise.all([
            tx.department.findUnique({ where: { id: input.studentProfile.departmentId }, select: { id: true } }),
            tx.programme.findUnique({ where: { id: input.studentProfile.programmeId }, select: { id: true } }),
          ]);
          if (!dept) throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found.');
          if (!prog) throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Programme not found.');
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
            const roleId = roleByCode.get(item.initialRole.roleCode);
            if (!roleId) {
              throw new AppError(404, 'ROLE_NOT_FOUND', `Role '${item.initialRole.roleCode}' does not exist.`);
            }
            const resolvedScopeId = await validateRoleScopeTarget(
              item.initialRole.roleCode,
              item.initialRole.scopeType,
              item.initialRole.scopeId,
              tx
            );
            await validateRoleProfileScope(
              tx,
              item.initialRole.roleCode,
              item.initialRole.scopeType,
              resolvedScopeId,
              {
                studentProfile: item.studentProfile,
                facultyProfile: item.facultyProfile,
              }
            );
            roleAssignmentData = {
              roleId,
              scopeType: item.initialRole.scopeType,
              scopeId: resolvedScopeId,
            };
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
        prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, email: true },
        }),
        prisma.role.findUnique({ where: { code: input.roleCode } }),
      ]);
      if (!targetUser) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Target user not found.');
      }
      if (!role) {
        throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found.');
      }

      const assignment = await prisma.$transaction(async (tx) => {
        const scopeId = await validateRoleScopeTarget(
          input.roleCode,
          input.scopeType,
          input.scopeId,
          tx
        );
        const profileTarget = await tx.user.findUnique({
          where: { id: userId },
          select: {
            studentProfile: { select: { departmentId: true, programmeId: true } },
            facultyProfile: { select: { departmentId: true } },
          },
        });
        if (!profileTarget) {
          throw new AppError(404, 'USER_NOT_FOUND', 'Target user not found.');
        }
        await validateRoleProfileScope(
          tx,
          input.roleCode,
          input.scopeType,
          scopeId,
          profileTarget
        );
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

  const existing = parsed.assignmentId
    ? await prisma.userRoleAssignment.findFirst({
        where: { id: parsed.assignmentId, userId, isActive: true },
        include: { role: true },
      })
    : await prisma.userRoleAssignment.findFirst({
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

  const revoked = await prisma.$transaction(async (tx) => {
    const revoked = await tx.userRoleAssignment.update({
      where: { id: existing.id },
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

  sendSuccess(res, { revokedAt: new Date(), assignment: revoked });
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
