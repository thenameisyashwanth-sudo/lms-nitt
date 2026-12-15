import { ConflictType, Prisma, TimetableStatus } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function timesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  const as = parseTimeToMinutes(aStart);
  const ae = parseTimeToMinutes(aEnd);
  const bs = parseTimeToMinutes(bStart);
  const be = parseTimeToMinutes(bEnd);
  return as < be && bs < ae;
}

const DAY_NAMES: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

const entryInclude = {
  courseOffering: {
    select: {
      id: true,
      semesterId: true,
      section: true,
      batchLabel: true,
      course: { select: { id: true, code: true, departmentId: true, title: true } },
    },
  },
  faculty: {
    select: {
      id: true,
      employeeCode: true,
      user: { select: { id: true, fullName: true } },
    },
  },
  room: {
    select: { id: true, code: true, building: true },
  },
} satisfies Prisma.TimetableEntryInclude;

type EntryWithRelations = Prisma.TimetableEntryGetPayload<{ include: typeof entryInclude }>;

function isSameBatch(a: EntryWithRelations, b: EntryWithRelations): boolean {
  if (a.courseOfferingId === b.courseOfferingId) {
    return true;
  }
  if (
    a.courseOffering.semesterId === b.courseOffering.semesterId &&
    a.courseOffering.course.departmentId === b.courseOffering.course.departmentId &&
    (a.courseOffering.batchLabel ?? '').trim().toLowerCase() ===
      (b.courseOffering.batchLabel ?? '').trim().toLowerCase() &&
    a.courseOffering.section.trim().toLowerCase() ===
      b.courseOffering.section.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

function formatSlotWindow(entry: EntryWithRelations): string {
  const day = DAY_NAMES[entry.dayOfWeek] ?? `Day ${entry.dayOfWeek}`;
  return `${day} ${entry.startTime}–${entry.endTime}`;
}

export async function recomputeDraftConflicts(
  draftId: string,
  txClient?: Prisma.TransactionClient
) {
  const run = async (tx: Prisma.TransactionClient) => {
    const draft = await tx.timetableDraft.findUnique({
      where: { id: draftId },
      select: { id: true, semesterId: true, departmentId: true, programmeId:true, batchLabel:true, section:true },
    });
    if (!draft) {
      return [];
    }

    const [draftEntries, publishedEntries] = await Promise.all([
      tx.timetableEntry.findMany({
        where: { draftId },
        include: entryInclude,
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
      }),
      tx.timetableEntry.findMany({
        where: {
          draftId: { not: draftId },
          draft: {
            semesterId: draft.semesterId,
            status: TimetableStatus.PUBLISHED,
          },
        },
        include: { ...entryInclude, draft:{select:{departmentId:true,programmeId:true,batchLabel:true,section:true}} },
      }),
    ]);

    const conflictsToInsert: Prisma.TimetableConflictCreateManyInput[] = [];

    // 1. Intra-draft pairwise conflict checks
    for (let i = 0; i < draftEntries.length; i++) {
      for (let j = i + 1; j < draftEntries.length; j++) {
        const a = draftEntries[i];
        const b = draftEntries[j];

        if (a.dayOfWeek !== b.dayOfWeek) continue;
        if (!timesOverlap(a.startTime, a.endTime, b.startTime, b.endTime)) continue;

        const windowStr = formatSlotWindow(a);

        if (a.facultyId === b.facultyId) {
          conflictsToInsert.push({
            draftId,
            conflictType: ConflictType.FACULTY_CLASH,
            entryAId: a.id,
            entryBId: b.id,
            description: `Faculty clash on ${windowStr}: ${a.faculty.user.fullName} is assigned to both ${a.courseOffering.course.code} and ${b.courseOffering.course.code}.`,
            isResolved: false,
          });
        }

        if (a.roomId === b.roomId) {
          conflictsToInsert.push({
            draftId,
            conflictType: ConflictType.ROOM_CLASH,
            entryAId: a.id,
            entryBId: b.id,
            description: `Room clash on ${windowStr}: ${a.room.code} is booked for both ${a.courseOffering.course.code} and ${b.courseOffering.course.code}.`,
            isResolved: false,
          });
        }

        if (isSameBatch(a, b)) {
          const batchName = a.courseOffering.batchLabel
            ? `${a.courseOffering.batchLabel} (Sec ${a.courseOffering.section})`
            : `${a.courseOffering.course.code} Sec ${a.courseOffering.section}`;
          conflictsToInsert.push({
            draftId,
            conflictType: ConflictType.BATCH_CLASH,
            entryAId: a.id,
            entryBId: b.id,
            description: `Batch clash on ${windowStr}: ${batchName} is scheduled in overlapping slots (${a.courseOffering.course.code} & ${b.courseOffering.course.code}).`,
            isResolved: false,
          });
        }
      }
    }

    // 2. Cross-draft conflict checks against other PUBLISHED timetables in the same semester
    for (const a of draftEntries) {
      for (const pub of publishedEntries) {
        // Ignore only the exact timetable this version would replace.
        if (pub.draft.departmentId === draft.departmentId && pub.draft.programmeId === draft.programmeId &&
            pub.draft.batchLabel === draft.batchLabel && pub.draft.section === draft.section) continue;
        if (a.dayOfWeek !== pub.dayOfWeek) continue;
        if (!timesOverlap(a.startTime, a.endTime, pub.startTime, pub.endTime)) continue;

        const windowStr = formatSlotWindow(a);

        if (a.facultyId === pub.facultyId) {
          conflictsToInsert.push({
            draftId,
            conflictType: ConflictType.FACULTY_CLASH,
            entryAId: a.id,
            entryBId: pub.id,
            description: `Faculty clash with published schedule on ${windowStr}: ${a.faculty.user.fullName} is already teaching ${pub.courseOffering.course.code}.`,
            isResolved: false,
          });
        }

        if (a.roomId === pub.roomId) {
          conflictsToInsert.push({
            draftId,
            conflictType: ConflictType.ROOM_CLASH,
            entryAId: a.id,
            entryBId: pub.id,
            description: `Room clash with published schedule on ${windowStr}: ${a.room.code} is already booked by ${pub.courseOffering.course.code}.`,
            isResolved: false,
          });
        }

        if (isSameBatch(a, pub) && (!draft.programmeId || !pub.draft.programmeId ||
            draft.programmeId === pub.draft.programmeId || a.courseOffering.id === pub.courseOffering.id)) {
          const batchName = a.courseOffering.batchLabel
            ? `${a.courseOffering.batchLabel} (Sec ${a.courseOffering.section})`
            : `${a.courseOffering.course.code} Sec ${a.courseOffering.section}`;
          conflictsToInsert.push({
            draftId,
            conflictType: ConflictType.BATCH_CLASH,
            entryAId: a.id,
            entryBId: pub.id,
            description: `Batch clash with published schedule on ${windowStr}: ${batchName} already has ${pub.courseOffering.course.code}.`,
            isResolved: false,
          });
        }
      }
    }

    await tx.timetableConflict.deleteMany({ where: { draftId } });
    if (conflictsToInsert.length > 0) {
      await tx.timetableConflict.createMany({ data: conflictsToInsert });
    }

    return tx.timetableConflict.findMany({
      where: { draftId },
      orderBy: [{ conflictType: 'asc' }, { detectedAt: 'asc' }],
      include: {
        entryA: { include: entryInclude },
        entryB: { include: entryInclude },
      },
    });
  };

  if (txClient) {
    return run(txClient);
  }
  return prisma.$transaction(run);
}
