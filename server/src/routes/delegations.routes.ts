import { AuditScope, Prisma, ScopeType } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import { auditLog } from '../services/audit.service.js';

const router = Router();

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
      const isAdmin = req.auth!.permissionSet.has('delegation:manage');

      const where: Prisma.DelegationWhereInput = {
        ...(isAdmin
          ? {}
          : {
              OR: [
                { delegatorId: req.auth!.user.id },
                { delegateeId: req.auth!.user.id },
              ],
            }),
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
  authorize('delegation:manage'),
  async (req: Request, res: Response, next) => {
    try {
      const input = createDelegationSchema.parse(req.body);
      const delegatorId = input.delegatorId ?? req.auth!.user.id;

      const canonicalCode = resolveCanonicalPermissionCode(input.permissionCode);
      const [delegator, delegatee, permission] = await Promise.all([
        prisma.user.findUnique({ where: { id: delegatorId }, select: { id: true } }),
        prisma.user.findUnique({ where: { id: input.delegateeId }, select: { id: true } }),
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

      if (input.scopeType !== ScopeType.INSTITUTE && !input.scopeId) {
        throw new AppError(
          400,
          'SCOPE_ID_REQUIRED',
          `scopeId is required for scopeType '${input.scopeType}'.`
        );
      }

      const validFrom = input.validFrom ?? new Date();
      if (input.validUntil && input.validUntil <= validFrom) {
        throw new AppError(400, 'INVALID_VALIDITY', 'validUntil must be after validFrom.');
      }

      const created = await prisma.delegation.create({
        data: {
          delegatorId,
          delegateeId: input.delegateeId,
          permissionCode: input.permissionCode,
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
        action: 'CREATE_DELEGATION',
        module: 'IDENTITY',
        auditScope: AuditScope.SYSTEM,
        entityType: 'Delegation',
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

async function handleRevokeDelegation(req: Request, res: Response, id: string): Promise<void> {
  const existing = await prisma.delegation.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'DELEGATION_NOT_FOUND', 'Delegation not found.');
  }

  const revoked = await prisma.delegation.update({
    where: { id },
    data: { isRevoked: true },
  });

  await auditLog({
    action: 'REVOKE_DELEGATION',
    module: 'IDENTITY',
    auditScope: AuditScope.SYSTEM,
    entityType: 'Delegation',
    entityId: revoked.id,
    oldValue: existing,
    newValue: revoked,
    req,
  });

  sendSuccess(res, { revoked: true, delegation: revoked });
}

router.delete(
  '/:id',
  authenticate,
  authorize('delegation:manage'),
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
  authorize('delegation:manage'),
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
