import { AuditScope, Prisma, ScopeType } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize, findAuthorizationMatch, loadAuthContext, getAuthorizedDepartments } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import { auditLog } from '../services/audit.service.js';

const router = Router();

const restrictedPermissions = new Set([
  'role:assign', 'role:revoke', 'delegation:manage', 'user:delete', 'settings:manage', 'marks:execute_correction',
]);

async function targetDepartment(type: ScopeType, id: string | null | undefined) {
  if (type === ScopeType.INSTITUTE) {
    if (id) throw new AppError(400, 'INVALID_SCOPE', 'Institute authority does not take a resource ID.');
    return null;
  }
  if (!id) throw new AppError(400, 'MISSING_SCOPE_ID', 'Select a resource for this scope.');
  const where = { id };
  let departmentId: string | undefined;
  switch (type) {
    case ScopeType.DEPARTMENT:
      departmentId = (await prisma.department.findUnique({ where, select: { id: true } }))?.id;
      break;
    case ScopeType.COURSE_OFFERING:
      departmentId = (await prisma.courseOffering.findUnique({ where, select: { course: { select: { departmentId: true } } } }))?.course.departmentId;
      break;
    case ScopeType.PROJECT_PANEL:
      departmentId = (await prisma.project.findUnique({ where, select: { student: { select: { departmentId: true } } } }))?.student.departmentId;
      break;
    case ScopeType.PHD_COMMITTEE:
      departmentId = (await prisma.studentProfile.findFirst({ where: { id, programme: { level: 'PHD' } }, select: { departmentId: true } }))?.departmentId;
      break;
  }
  if (!departmentId) throw new AppError(404, 'SCOPE_NOT_FOUND', 'The selected scope was not found.');
  return departmentId;
}

const createDelegationSchema = z.object({
  delegatorId: z.string().uuid().optional(),
  delegateeId: z.string().uuid(),
  permissionCode: z.string().trim().min(3).max(80),
  scopeType: z.nativeEnum(ScopeType),
  scopeId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().max(300).nullable().optional(),
  validFrom: z.coerce.date().optional(),
  validUntil: z.coerce.date().nullable().optional(),
});

router.get(
  '/',
  authenticate,
  authorize('delegation:view'),
  async (req: Request, res: Response, next) => {
    try {
      const { page, limit, skip, search } = parsePagination(req);
      const isAdmin = getAuthorizedDepartments(req.auth!, 'delegation:manage') === 'INSTITUTE';

      const where: Prisma.DelegationWhereInput = {
        AND: [isAdmin
          ? {}
          : {
              OR: [
                { delegatorId: req.auth!.user.id },
                { delegateeId: req.auth!.user.id },
              ],
            }],
        ...(search
          ? {
              OR: [
                { permissionCode: { contains: search, mode: 'insensitive' } },
                { reason: { contains: search, mode: 'insensitive' } },
                { delegatee: { fullName: { contains: search, mode: 'insensitive' } } },
                { delegatee: { email: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };

      const [total, items] = await Promise.all([
        prisma.delegation.count({ where }),
        prisma.delegation.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: {
            delegator: { select: { id: true, fullName: true, email: true } },
            delegatee: { select: { id: true, fullName: true, email: true } },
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
  authorize('delegation:manage', () => ({ scopeType: ScopeType.INSTITUTE })),
  async (req: Request, res: Response, next) => {
    try {
      const input = createDelegationSchema.parse(req.body);
      const delegatorId = input.delegatorId ?? req.auth!.user.id;

      const canonicalCode = resolveCanonicalPermissionCode(input.permissionCode);
      const [delegator, delegatee, permission] = await Promise.all([
        loadAuthContext(delegatorId),
        prisma.user.findUnique({ where: { id: input.delegateeId, isActive: true }, select: { id: true } }),
        prisma.permission.findUnique({ where: { code: canonicalCode } }),
      ]);

      if (!delegator) {
        throw new AppError(404, 'DELEGATOR_NOT_FOUND', 'Delegator user not found.');
      }
      if (!delegatee) {
        throw new AppError(404, 'DELEGATEE_NOT_FOUND', 'Delegatee user not found.');
      }
      if (!permission) {
        throw new AppError(404, 'PERMISSION_NOT_FOUND', 'Unknown permissionCode.');
      }

      if (delegatorId === input.delegateeId || req.auth!.user.id === input.delegateeId) {
        throw new AppError(403, 'SELF_DELEGATION', 'You cannot grant authority to yourself.');
      }
      const departmentId = await targetDepartment(input.scopeType, input.scopeId);
      const target = { scopeType: input.scopeType, scopeId: input.scopeId, departmentId };
      if (restrictedPermissions.has(canonicalCode) ||
          !findAuthorizationMatch({ ...delegator, delegations: [] }, canonicalCode, [target])) {
        throw new AppError(403, 'INVALID_GRANT', 'The named grantor cannot delegate this permission for this resource.');
      }

      const validFrom = input.validFrom ?? new Date();
      if (input.validUntil && input.validUntil <= validFrom) {
        throw new AppError(400, 'INVALID_VALIDITY', 'validUntil must be after validFrom.');
      }

      const created = await prisma.$transaction(async (tx) => {
        const created = await tx.delegation.create({
          data: {
            delegatorId,
            delegateeId: input.delegateeId,
            permissionCode: canonicalCode,
            scopeType: input.scopeType,
            scopeId: input.scopeType === ScopeType.INSTITUTE ? null : (input.scopeId ?? null),
            reason: input.reason ?? null,
            validFrom,
            validUntil: input.validUntil ?? null,
          },
          include: {
            delegator: { select: { id: true, fullName: true, email: true } },
            delegatee: { select: { id: true, fullName: true, email: true } },
          },
        });

        await auditLog({
          tx,
          action: 'CREATE_DELEGATION',
          module: 'IDENTITY',
          auditScope: AuditScope.SYSTEM,
          entityType: 'Delegation',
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

async function handleRevokeDelegation(req: Request, res: Response, id: string): Promise<void> {
  const existing = await prisma.delegation.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'DELEGATION_NOT_FOUND', 'Delegation not found.');
  }

  const revoked = await prisma.$transaction(async (tx) => {
    const revoked = await tx.delegation.update({
      where: { id },
      data: { isRevoked: true },
    });

    await auditLog({
      tx,
      action: 'REVOKE_DELEGATION',
      module: 'IDENTITY',
      auditScope: AuditScope.SYSTEM,
      entityType: 'Delegation',
      entityId: revoked.id,
      oldValue: existing,
      newValue: revoked,
      req,
    });
    return revoked;
  });

  sendSuccess(res, { revoked: true, delegation: revoked });
}

router.delete(
  '/:id',
  authenticate,
  authorize('delegation:manage', () => ({ scopeType: ScopeType.INSTITUTE })),
  async (req: Request, res: Response, next) => {
    try {
      await handleRevokeDelegation(req, res, String(req.params.id));
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/',
  authenticate,
  authorize('delegation:manage', () => ({ scopeType: ScopeType.INSTITUTE })),
  async (req: Request, res: Response, next) => {
    try {
      const id =
        (typeof req.body?.id === 'string' && req.body.id) ||
        (typeof req.query.id === 'string' && req.query.id) ||
        '';
      if (!id) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Delegation id is required.');
      }
      await handleRevokeDelegation(req, res, id);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
