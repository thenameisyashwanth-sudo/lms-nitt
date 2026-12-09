import bcrypt from 'bcrypt';
import { AuditScope } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { authenticate, authorize, authorizeAny } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import { buildEnrichedAuthResponse } from './auth.routes.js';

const router = Router();

const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().max(24).nullable().optional(),
  avatarUrl: z.string().url().regex(/^https?:\/\//i).max(500).nullable().or(z.literal('')).optional(),
});

router.get(
  '/',
  authenticate,
  authorize('profile:view_own'),
  async (req: Request, res: Response, next) => {
    try {
      const payload = await buildEnrichedAuthResponse(req.auth!);
      sendSuccess(res, payload);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/',
  authenticate,
  authorizeAny(['profile:edit_own_full', 'profile:edit_own_limited']),
  async (req: Request, res: Response, next) => {
    try {
      const input = updateProfileSchema.parse(req.body);
      const hasFullEdit = req.auth!.permissionSet.has('profile:edit_own_full');

      if (!hasFullEdit && input.fullName !== undefined) {
        throw new AppError(
          403,
          'FORBIDDEN_FIELD_EDIT',
          'Limited profile edit allows updating phone and avatar only. Contact System Administrator to update your legal name.'
        );
      }

      const existing = await prisma.user.findUniqueOrThrow({
        where: { id: req.auth!.user.id },
        select: {
          id: true,
          fullName: true,
          phone: true,
          avatarUrl: true,
          facultyProfile: { select: { departmentId: true } },
          studentProfile: { select: { departmentId: true } },
        },
      });

      const updateData: {
        fullName?: string;
        phone?: string | null;
        avatarUrl?: string | null;
      } = {};

      if (hasFullEdit && input.fullName !== undefined) {
        updateData.fullName = input.fullName.trim();
      }
      if (input.phone !== undefined) {
        updateData.phone = input.phone ? input.phone.trim() : null;
      }
      if (input.avatarUrl !== undefined) {
        updateData.avatarUrl = input.avatarUrl ? input.avatarUrl.trim() : null;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({
          where: { id: existing.id },
          data: updateData,
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
            avatarUrl: true,
            updatedAt: true,
          },
        });

        const deptId =
          existing.facultyProfile?.departmentId ?? existing.studentProfile?.departmentId ?? null;

        await auditLog({
          tx,
          action: 'UPDATE_OWN_PROFILE',
          module: 'PROFILE',
          auditScope: AuditScope.OWN,
          departmentId: deptId,
          entityType: 'User',
          entityId: existing.id,
          oldValue: {
            fullName: existing.fullName,
            phone: existing.phone,
            avatarUrl: existing.avatarUrl,
          },
          newValue: {
            fullName: updated.fullName,
            phone: updated.phone,
            avatarUrl: updated.avatarUrl,
          },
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

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

router.post(
  '/change-password',
  authenticate,
  authorize('profile:view_own'),
  async (req: Request, res: Response, next) => {
    try {
      const input = changePasswordSchema.parse(req.body);
      if (input.currentPassword === input.newPassword) {
        throw new AppError(
          400,
          'SAME_PASSWORD',
          'New password must be different from your current password.'
        );
      }

      const user = await prisma.user.findUniqueOrThrow({
        where: { id: req.auth!.user.id },
        select: {
          id: true,
          passwordHash: true,
          facultyProfile: { select: { departmentId: true } },
          studentProfile: { select: { departmentId: true } },
        },
      });

      const valid = await bcrypt.compare(input.currentPassword, user.passwordHash);
      if (!valid) {
        throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
      }

      const nextHash = await bcrypt.hash(input.newPassword, 12);
      const deptId = user.facultyProfile?.departmentId ?? user.studentProfile?.departmentId ?? null;

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash: nextHash },
        });
        await tx.refreshSession.updateMany({
          where: { userId: user.id, revoked: false },
          data: { revoked: true },
        });
        await auditLog({
          tx,
          action: 'CHANGE_PASSWORD',
          module: 'PROFILE',
          auditScope: AuditScope.OWN,
          departmentId: deptId,
          entityType: 'User',
          entityId: user.id,
          req,
        });
      });

      sendSuccess(res, { passwordChanged: true });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
