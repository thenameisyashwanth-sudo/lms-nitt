import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { sendPasswordCode } from '../services/passwordEmail.js';
import bcrypt from 'bcrypt';
import { AuditScope } from '@prisma/client';
import { Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { authenticate, authorize, authorizeAny } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import {
  buildEnrichedAuthResponse,
  setRefreshCookie,
  signAccessToken,
  signRefreshToken,
  tokenHash,
} from './auth.routes.js';

const router = Router();

const passwordOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    meta: null,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many verification attempts. Please wait 15 minutes and try again.',
    },
  },
});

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

function codeDigest(user: { id: string; email: string; passwordHash: string }, code: string) {
  return createHmac('sha256', env.JWT_REFRESH_SECRET)
    .update(JSON.stringify(['password-change', user.id, user.email, user.passwordHash, code])).digest('hex');
}

router.post('/change-password/code', authenticate, authorize('profile:view_own'), passwordOtpLimiter, async (req, res, next) => {
  try {
    const { currentPassword } = z.object({ currentPassword: z.string().min(1).max(128) }).parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.user.id } });
    if (!await bcrypt.compare(currentPassword, user.passwordHash)) {
      throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    }
    const code = randomInt(1000000).toString().padStart(6, '0');
    const digest = codeDigest(user, code);
    const inserted = await prisma.$executeRaw`
      INSERT INTO password_change_codes (user_id, digest, issued_at, expires_at)
      VALUES (${user.id}, ${digest}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + interval '10 minutes')
      ON CONFLICT (user_id) DO UPDATE SET digest = EXCLUDED.digest, issued_at = EXCLUDED.issued_at,
        expires_at = EXCLUDED.expires_at, attempts = 0
      WHERE password_change_codes.issued_at <= CURRENT_TIMESTAMP - interval '60 seconds'`;
    if (!inserted) throw new AppError(429, 'CODE_COOLDOWN', 'Please wait one minute before requesting another code.');
    try {
      await sendPasswordCode(user.email, code);
    } catch (error) {
      await prisma.$executeRaw`DELETE FROM password_change_codes WHERE user_id = ${user.id} AND digest = ${digest}`;
      throw error;
    }
    const devConsoleHint =
      !process.env.SMTP_HOST && ['development', 'test'].includes(env.NODE_ENV);
    sendSuccess(res, { sent: true, devConsoleHint });
  } catch (err) { next(err); }
});

const changePasswordSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the six-digit email code.'),
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

router.post(
  '/change-password',
  authenticate,
  authorize('profile:view_own'),
  passwordOtpLimiter,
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
          email: true,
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

      const changed = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ digest: string }[]>`
          UPDATE password_change_codes SET attempts = attempts + 1 WHERE user_id = ${user.id}
          AND attempts < 5 AND expires_at > CURRENT_TIMESTAMP RETURNING digest`;
        if (!rows.length || !timingSafeEqual(Buffer.from(rows[0].digest), Buffer.from(codeDigest(user, input.code)))) return null;
        const updatedUser = await tx.user.updateMany({
          where: { id: user.id, email: user.email, passwordHash: user.passwordHash, isActive: true },
          data: { passwordHash: nextHash, tokenVersion: { increment: 1 } },
        });
        if (!updatedUser.count) return null;
        const refreshed = await tx.user.findUniqueOrThrow({
          where: { id: user.id },
          select: { tokenVersion: true },
        });
        await tx.$executeRaw`DELETE FROM password_change_codes WHERE user_id = ${user.id}`;
        await tx.refreshSession.updateMany({
          where: { userId: user.id, revoked: false },
          data: { revoked: true },
        });
        const sid = randomUUID();
        const freshRefreshToken = signRefreshToken(user.id, user.email, sid);
        await tx.refreshSession.create({
          data: {
            id: sid,
            userId: user.id,
            tokenHash: tokenHash(freshRefreshToken),
            expiresAt: new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86400000),
          },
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
        return {
          accessToken: signAccessToken(user.id, user.email, refreshed.tokenVersion),
          refreshToken: freshRefreshToken,
        };
      });
      if (!changed) throw new AppError(400, 'INVALID_CODE', 'Invalid or expired verification code. Request a new code if needed.');

      setRefreshCookie(res, changed.refreshToken);
      sendSuccess(res, { passwordChanged: true, accessToken: changed.accessToken });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
