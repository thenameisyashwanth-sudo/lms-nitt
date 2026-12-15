import { Prisma } from '@prisma/client';
import { AppError } from '../middleware/error.middleware.js';

export async function lockCourseOfferingCohort(
  tx: Prisma.TransactionClient,
  courseOfferingId: string
): Promise<void> {
  await tx.$queryRaw`
    SELECT "id"
    FROM "course_offerings"
    WHERE "id" = ${courseOfferingId}
    FOR UPDATE
  `;
}

export async function assertCourseOfferingCohortMutable(
  tx: Prisma.TransactionClient,
  courseOfferingId: string
): Promise<void> {
  const finalizedComponent = await tx.assessmentComponent.findFirst({
    where: {
      courseOfferingId,
      OR: [
        { isLocked: true },
        {
          marks: {
            some: {
              status: { in: ['LOCKED', 'APPROVED', 'PUBLISHED'] },
            },
          },
        },
      ],
    },
    select: { id: true },
  });

  if (finalizedComponent) {
    throw new AppError(
      409,
      'ENROLMENT_COHORT_FROZEN',
      'Enrolments cannot change after an assessment component is locked, approved, or published.'
    );
  }
}
