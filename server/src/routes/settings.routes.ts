import { AuditScope, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { auditLog } from '../services/audit.service.js';

const router = Router();

const upsertSettingSchema = z.object({
  key: z.string().trim().min(2).max(100),
  value: z.unknown(),
  description: z.string().trim().max(300).optional(),
});

router.get(
  '/',
  authenticate,
  authorize('settings:view'),
  async (_req: Request, res: Response, next) => {
    try {
      const settings = await prisma.lmsSetting.findMany({
        where:{key:{not:'hod_timetable_proposal_enabled'},NOT:['academic_calendar_','attendance_offering_','timetable_one_day_'].map(startsWith=>({key:{startsWith}}))},
        orderBy: { key: 'asc' },
        include: {
          updatedBy: { select: { id: true, fullName: true, email: true } },
        },
      });
      sendSuccess(res, settings);
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/',
  authenticate,
  authorize('settings:manage'),
  async (req: Request, res: Response, next) => {
    try {
      const input = upsertSettingSchema.parse(req.body);
      if(/^(academic_calendar_|attendance_offering_|timetable_one_day_|hod_timetable_proposal_enabled$)/.test(input.key)) return res.sendStatus(403);
      const existing = await prisma.lmsSetting.findUnique({ where: { key: input.key } });

      const jsonValue = (input.value === null ? Prisma.JsonNull : input.value) as Prisma.InputJsonValue;

      const updated = await prisma.$transaction(async (tx) => {
        const updated = await tx.lmsSetting.upsert({
          where: { key: input.key },
          create: {
            key: input.key,
            value: jsonValue,
            description: input.description ?? null,
            updatedById: req.auth!.user.id,
          },
          update: {
            value: jsonValue,
            ...(input.description !== undefined ? { description: input.description } : {}),
            updatedById: req.auth!.user.id,
          },
          include: {
            updatedBy: { select: { id: true, fullName: true, email: true } },
          },
        });

        await auditLog({
          tx,
          action: existing ? 'UPDATE_LMS_SETTING' : 'CREATE_LMS_SETTING',
          module: 'ADMINISTRATION',
          auditScope: AuditScope.SYSTEM,
          entityType: 'LmsSetting',
          entityId: updated.key,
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

router.patch(
  '/:key',
  authenticate,
  authorize('settings:manage'),
  async (req: Request, res: Response, next) => {
    try {
      const key = String(req.params.key);
      if(/^(academic_calendar_|attendance_offering_|timetable_one_day_|hod_timetable_proposal_enabled$)/.test(key)) return res.sendStatus(403);
      const bodySchema = z.object({
        value: z.unknown(),
        description: z.string().trim().max(300).optional(),
      });
      const input = bodySchema.parse(req.body);
      const existing = await prisma.lmsSetting.findUnique({ where: { key } });

      const jsonValue = (input.value === null ? Prisma.JsonNull : input.value) as Prisma.InputJsonValue;

      const updated = await prisma.$transaction(async (tx) => {
        const updated = await tx.lmsSetting.upsert({
          where: { key },
          create: {
            key,
            value: jsonValue,
            description: input.description ?? null,
            updatedById: req.auth!.user.id,
          },
          update: {
            value: jsonValue,
            ...(input.description !== undefined ? { description: input.description } : {}),
            updatedById: req.auth!.user.id,
          },
          include: {
            updatedBy: { select: { id: true, fullName: true, email: true } },
          },
        });

        await auditLog({
          tx,
          action: existing ? 'UPDATE_LMS_SETTING' : 'CREATE_LMS_SETTING',
          module: 'ADMINISTRATION',
          auditScope: AuditScope.SYSTEM,
          entityType: 'LmsSetting',
          entityId: updated.key,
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
