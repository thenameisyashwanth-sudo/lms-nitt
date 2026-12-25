import { Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';

const router = Router();

/**
 * GET /api/v1/notifications
 * Returns authenticated user's own notifications ordered newest-first + unreadCount.
 */
router.get('/', authenticate, async (req: Request, res: Response, next) => {
  try {
    const userId = req.auth!.user.id;
    const { page, limit, skip } = parsePagination(req);
    const unreadOnly = req.query.unreadOnly === 'true';

    const visible: Prisma.NotificationWhereInput = {
      userId, AND: [
        {module:{notIn:['ASSESSMENT','ASSESSMENTS','MARKS','PHD','PHD_EVALUATION','PHD_REVIEW']}},
        {OR:[{entityType:null},{entityType:{notIn:['TimetableChangeRequest','TimetableDraftReview','TimetableDraft','ProjectReview','MarkCorrectionRequest','AssessmentComponent','DoctoralPanel','PhdProgressReview','PhdEvaluation','PhdScholarCommittee','PhdPrescribedCourse']}}]}
      ]
    };
    const where: Prisma.NotificationWhereInput = { ...visible,
      userId,
      ...(unreadOnly ? { isRead: false } : {}),
    };

    const [total, unreadCount, notifications] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.count({where:{...visible,isRead:false}}),
      prisma.notification.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    sendSuccess(
      res,
      { notifications, unreadCount },
      200,
      buildPaginationMeta(page, limit, total)
    );
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/v1/notifications/:id/read
 */
router.patch('/:id/read', authenticate, async (req: Request, res: Response, next) => {
  try {
    const userId = req.auth!.user.id;
    const id = String(req.params.id);

    const existing = await prisma.notification.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }

    if (existing.userId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You can only update your own notifications.');
    }

    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true },
    });

    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/notifications/read-all
 */
router.post('/read-all', authenticate, async (req: Request, res: Response, next) => {
  try {
    const userId = req.auth!.user.id;
    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });

    sendSuccess(res, { updatedCount: result.count });
  } catch (err) {
    next(err);
  }
});

export default router;
