import { csvEscape } from '../lib/csv.js';
import {
  AuditScope,
  ChangeRequestStatus,
  Prisma,
  RoleCode,
  ScopeType,
  TimetableStatus,
} from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import { auditLog } from '../services/audit.service.js';
import {
  parseTimeToMinutes,
  recomputeDraftConflicts,
} from '../services/timetableConflict.service.js';
import { AuthContext } from '../types/express.d.js';

const router = Router();

export const NITT_STANDARD_SLOTS = [
  { label: 'Slot A', startTime: '08:30', endTime: '09:20' },
  { label: 'Slot B', startTime: '09:20', endTime: '10:10' },
  { label: 'Slot C', startTime: '10:30', endTime: '11:20' },
  { label: 'Slot D', startTime: '11:20', endTime: '12:10' },
  { label: 'Slot E', startTime: '13:30', endTime: '14:20' },
  { label: 'Slot F', startTime: '14:20', endTime: '15:10' },
  { label: 'Slot G', startTime: '15:20', endTime: '16:10' },
  { label: 'Slot H', startTime: '16:10', endTime: '17:00' },
] as const;

const DAY_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

const ICS_DAY_CODES: Record<number, string> = {
  1: 'MO',
  2: 'TU',
  3: 'WE',
  4: 'TH',
  5: 'FR',
  6: 'SA',
};

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

const createDraftSchema = z.object({
  semesterId: z.string().uuid(),
  departmentId: z.string().uuid(),
  programmeId: z.string().uuid().optional(),
  batchLabel: z.string().trim().min(1).max(100).optional(),
  section: z.string().trim().min(1).max(32).optional(),
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
});

const entryBodySchema = z
  .object({
    courseOfferingId: z.string().uuid(),
    facultyId: z.string().uuid(),
    roomId: z.string().uuid(),
    dayOfWeek: z.coerce.number().int().min(1).max(6),
    startTime: z.string().regex(timeRegex, 'startTime must be HH:MM'),
    endTime: z.string().regex(timeRegex, 'endTime must be HH:MM'),
    slotLabel: z.string().trim().max(32).nullable().optional(),
  })
  .refine((d) => parseTimeToMinutes(d.startTime) < parseTimeToMinutes(d.endTime), {
    message: 'startTime must be before endTime',
    path: ['endTime'],
  });

const updateEntrySchema = z.object({
  courseOfferingId: z.string().uuid().optional(),
  facultyId: z.string().uuid().optional(),
  roomId: z.string().uuid().optional(),
  dayOfWeek: z.coerce.number().int().min(1).max(6).optional(),
  startTime: z.string().regex(timeRegex, 'startTime must be HH:MM').optional(),
  endTime: z.string().regex(timeRegex, 'endTime must be HH:MM').optional(),
  slotLabel: z.string().trim().max(32).nullable().optional(),
});

const reviewDraftSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    note: z.string().trim().max(500).optional(),
  })
  .refine((d) => d.decision !== 'REJECT' || Boolean(d.note && d.note.trim().length >= 3), {
    message: 'A rejection note of at least 3 characters is required.',
    path: ['note'],
  });

const withdrawDraftSchema = z.object({
  reason: z.string().trim().min(3, 'Withdrawal reason is required').max(500),
});

const createChangeRequestSchema = z.object({
  draftId: z.string().uuid(),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
  proposedDetails: z.string().trim().max(1000).nullable().optional(),
});

const reviewChangeRequestSchema = z.object({
  status: z.enum([
    ChangeRequestStatus.UNDER_REVIEW,
    ChangeRequestStatus.APPROVED,
    ChangeRequestStatus.REJECTED,
  ]),
  reviewNote: z.string().trim().max(500).nullable().optional(),
});

function hasRole(auth: AuthContext, roleCode: RoleCode): boolean {
  return auth.assignments.some((a) => a.roleCode === roleCode);
}

function getHodDepartmentIds(auth: AuthContext): Set<string> {
  const ids = new Set<string>();
  for (const a of auth.assignments) {
    if (a.roleCode === RoleCode.HOD && a.scopeType === ScopeType.DEPARTMENT && a.scopeId) {
      ids.add(a.scopeId);
    }
  }
  return ids;
}

function hasInstituteHod(auth: AuthContext): boolean {
  return auth.assignments.some(
    (a) => a.roleCode === RoleCode.HOD && a.scopeType === ScopeType.INSTITUTE
  );
}

function isDean(auth: AuthContext): boolean {
  return auth.assignments.some(
    (a) => a.roleCode === RoleCode.DEAN_ACADEMICS && a.scopeType === ScopeType.INSTITUTE
  );
}

function isAdmin(auth: AuthContext): boolean {
  return auth.assignments.some(
    (a) => a.roleCode === RoleCode.ADMIN && a.scopeType === ScopeType.INSTITUTE
  );
}

function hasDelegation(
  auth: AuthContext,
  permissionCodes: string[],
  departmentId: string
): boolean {
  const targets = new Set(permissionCodes.map(resolveCanonicalPermissionCode));
  return auth.delegations.some((d) => {
    const canonical = resolveCanonicalPermissionCode(d.permissionCode);
    if (!targets.has(canonical) && !permissionCodes.includes(d.permissionCode)) {
      return false;
    }
    if (d.scopeType === ScopeType.INSTITUTE) return true;
    if (d.scopeType === ScopeType.DEPARTMENT && d.scopeId === departmentId) return true;
    return false;
  });
}

type DraftScope = {
  programmeId: string | null; batchLabel: string | null; section: string | null;
  departmentId: string; semesterId: string;
};

function canReviewDraft(auth: AuthContext, draft: {
  createdById: string; submittedById: string | null; departmentId: string; isDepartmentProposal: boolean;
}) {
  if (draft.createdById === auth.user.id || draft.submittedById === auth.user.id) return false;
  if (draft.isDepartmentProposal) return isDean(auth);
  return ((hasInstituteHod(auth) || getHodDepartmentIds(auth).has(draft.departmentId)) &&
    auth.permissionSet.has('timetable:approve')) ||
    (isDean(auth) && hasDelegation(auth, ['timetable:approve','timetable.approve'], draft.departmentId));
}

// Legacy offerings may have a degree label before the first enrolment.
function batchDegree(label?: string | null) {
  return label?.match(/^(B\.?Tech|M\.?Tech|B\.?Arch|Ph\.?D)\b/i)?.[1].replace(/\./g,'').toUpperCase();
}

async function checkCohort(tx: Prisma.TransactionClient, draft: DraftScope, ids: string[]) {
  if (!draft.programmeId) return;
  const unique = [...new Set(ids)];
  const degree = batchDegree(draft.batchLabel);
  const allowEmpty = !degree || !!await tx.programme.findFirst({
    where:{id:draft.programmeId,code:{startsWith:degree+'-'}},select:{id:true},
  });
  const count = await tx.courseOffering.count({where:{
    id:{in:unique}, semesterId:draft.semesterId, course:{departmentId:draft.departmentId},
    section:draft.section!, batchLabel:draft.batchLabel,
    OR:[
      ...(allowEmpty ? [{enrolments:{none:{isActive:true}}}] : []),
      {enrolments:{some:{isActive:true,student:{programmeId:draft.programmeId}}}},
    ],
  }});
  if (count !== unique.length) throw new AppError(400,'COHORT_MISMATCH',
    'Choose an offering for the selected programme, batch and section.');
}

async function isHodProposalEnabled(): Promise<boolean> {
  const setting = await prisma.lmsSetting.findUnique({
    where: { key: 'hod_timetable_proposal_enabled' },
    select: { value: true },
  });
  return setting?.value === true;
}

const entryInclude = {
  courseOffering: {
    select: {
      id: true,
      section: true,
      batchLabel: true,
      course: {
        select: {
          id: true,
          code: true,
          title: true,
          credits: true,
          departmentId: true,
          department: { select: { id: true, code: true, name: true } },
        },
      },
      semester: { select: { id: true, name: true } },
    },
  },
  faculty: {
    select: {
      id: true,
      employeeCode: true,
      designation: true,
      user: { select: { id: true, fullName: true, email: true } },
    },
  },
  room: {
    select: { id: true, code: true, building: true, capacity: true },
  },
} satisfies Prisma.TimetableEntryInclude;

const draftDetailInclude = {
  programme: { select: { code:true,name:true } },
  semester: {
    include: { academicYear: { select: { id: true, label: true } } },
  },
  department: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, fullName: true, email: true } },
  approvedBy: { select: { id: true, fullName: true, email: true } },
  publishedBy: { select: { id: true, fullName: true, email: true } },
  withdrawnBy: { select: { id: true, fullName: true, email: true } },
  entries: {
    include: entryInclude,
    orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
  },
  conflicts: {
    include: {
      entryA: { include: entryInclude },
      entryB: { include: entryInclude },
    },
    orderBy: [{ conflictType: 'asc' }, { detectedAt: 'asc' }],
  },
  changeRequests: {
    include: {
      requestedBy: { select: { id: true, fullName: true, email: true } },
      reviewedBy: { select: { id: true, fullName: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
  },
} satisfies Prisma.TimetableDraftInclude;

async function getScopedPublishedEntries(
  auth: AuthContext,
  semesterId?: string,
  departmentId?: string
) {
  const hodDepts = getHodDepartmentIds(auth);
  const deanFlag = isDean(auth);
  const adminFlag = isAdmin(auth);
  const instHod = hasInstituteHod(auth);

  const instituteWide = deanFlag || adminFlag || instHod;
  const scopeOrClauses: Prisma.TimetableEntryWhereInput[] = [];

  if (!instituteWide) {
    if (hodDepts.size > 0) {
      scopeOrClauses.push({
        draft: { departmentId: { in: Array.from(hodDepts) } },
      });
    }
    if (auth.user.facultyProfile && hasRole(auth, RoleCode.FACULTY)) {
      scopeOrClauses.push({
        facultyId: auth.user.facultyProfile.id,
      });
    }
    if (auth.user.studentProfile && hasRole(auth, RoleCode.STUDENT)) {
      const enrolments = await prisma.enrolment.findMany({
        where: { studentId: auth.user.studentProfile.id, isActive: true },
        select: { courseOfferingId: true },
      });
      const offeringIds = enrolments.map((e) => e.courseOfferingId);
      if (offeringIds.length > 0) {
        scopeOrClauses.push({
          courseOfferingId: { in: offeringIds },
        });
      }
    }

    if (scopeOrClauses.length === 0) {
      return { entries: [], drafts: [], technicalSupportOnly: false };
    }
  }

  const draftFilter: Prisma.TimetableDraftWhereInput = {
    status: TimetableStatus.PUBLISHED,
    ...(semesterId ? { semesterId } : {}),
    ...(departmentId ? { departmentId } : {}),
  };

  const entries = await prisma.timetableEntry.findMany({
    where: {
      draft: draftFilter,
      ...(instituteWide ? {} : { OR: scopeOrClauses }),
    },
    include: {
      ...entryInclude,
      draft: {
        select: {
          id: true,
          title: true,
          versionNumber: true,
          status: true,
          publishedAt: true,
          programme: { select:{code:true,name:true} }, batchLabel:true, section:true,
          departmentId: true,
          semesterId: true,
          department: { select: { id: true, code: true, name: true } },
          semester: {
            select: {
              id: true,
              name: true,
              startDate: true,
              endDate: true,
              academicYear: { select: { id: true, label: true } },
            },
          },
        },
      },
    },
    orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
  });

  const draftMap = new Map<string, (typeof entries)[number]['draft']>();
  for (const e of entries) {
    if (!draftMap.has(e.draft.id)) {
      draftMap.set(e.draft.id, e.draft);
    }
  }

  const hasAcademicRole =
    deanFlag ||
    instHod ||
    hodDepts.size > 0 ||
    hasRole(auth, RoleCode.FACULTY) ||
    hasRole(auth, RoleCode.STUDENT);

  return {
    entries,
    drafts: Array.from(draftMap.values()),
    technicalSupportOnly: adminFlag && !hasAcademicRole,
  };
}

function canMutateDraft(
  auth: AuthContext,
  draft: { departmentId: string; isDepartmentProposal: boolean },
  hodProposalEnabled: boolean
): boolean {
  if (isDean(auth)) return !draft.isDepartmentProposal;
  const hodDepts = getHodDepartmentIds(auth);
  if (
    (hasInstituteHod(auth) || hodDepts.has(draft.departmentId)) &&
    draft.isDepartmentProposal &&
    hodProposalEnabled
  ) {
    return true;
  }
  return false;
}



function calendarText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/([,;])/g, '\\$1');
}

function formatIcsDateTime(date: Date, hhmm: string): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const [hh, min] = hhmm.split(':');
  return `${yyyy}${mm}${dd}T${hh}${min}00`;
}

function firstOccurrenceDate(semesterStart: Date, dayOfWeek: number): Date {
  const d = new Date(semesterStart.getTime() + 330 * 60_000);
  const currentJsDay = d.getUTCDay(); // 0=Sun .. 6=Sat
  const targetJsDay = dayOfWeek % 7; // 1=Mon..6=Sat
  const delta = (targetJsDay - currentJsDay + 7) % 7;
  d.setUTCDate(d.getUTCDate() + delta);
  return d;
}

function formatIcsUntil(semesterEnd: Date): string {
  const yyyy = semesterEnd.getUTCFullYear();
  const mm = String(semesterEnd.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(semesterEnd.getUTCDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T235959Z`;
}

/**
 * GET /api/v1/timetables/meta
 */
router.get('/meta', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const hodDepts = getHodDepartmentIds(auth);
    const deanOrAdmin = isDean(auth) || isAdmin(auth) || hasInstituteHod(auth);

    const offeringScope: Prisma.CourseOfferingWhereInput = deanOrAdmin ? {} : { OR: [
      { course: { departmentId: { in: [...hodDepts] } } },
      ...(auth.user.studentProfile ? [{ enrolments: { some: { studentId: auth.user.studentProfile.id, isActive: true } } }] : []),
      ...(auth.user.facultyProfile ? [{ facultyAssignments: { some: { facultyId: auth.user.facultyProfile.id } } }] : []),
      { id: { in: auth.assignments.filter(a => a.scopeType === ScopeType.COURSE_OFFERING && a.permissions.includes('timetable:view_published')).map(a => a.scopeId!).filter(Boolean) } },
    ] };
    const [semesters, departments, courseOfferings, rooms, hodProposalEnabled] =
      await Promise.all([
        prisma.semester.findMany({
          orderBy: [{ isActive: 'desc' }, { startDate: 'desc' }],
          include: { academicYear: { select: { id: true, label: true, isCurrent: true } } },
        }),
        prisma.department.findMany({
          where: {
            isActive: true,
            ...(deanOrAdmin ? {} : hodDepts.size > 0
              ? { id: { in: [...hodDepts] } }
              : { OR: [
                  { courses: { some: { offerings: { some: offeringScope } } } },
                  // A published slot may name a substitute instructor.
                  ...(auth.user.facultyProfile && hasRole(auth, RoleCode.FACULTY)
                    ? [{ timetableDrafts: { some: { status: TimetableStatus.PUBLISHED,
                        entries: { some: { facultyId: auth.user.facultyProfile.id } } } } }]
                    : []),
                ] }),
          },
          orderBy: { code: 'asc' },
        }),
        prisma.courseOffering.findMany({
          where: offeringScope,
          orderBy: [{ course: { code: 'asc' } }, { section: 'asc' }],
          include: {
            course: {
              select: {
                id: true,
                code: true,
                title: true,
                credits: true,
                departmentId: true,
                department: { select: { id: true, code: true, name: true } },
              },
            },
            semester: { select: { id: true, name: true, isActive: true } },
            enrolments: { where:{isActive:true}, select:{student:{select:{programmeId:true}}} },
            facultyAssignments: {
              include: {
                faculty: {
                  include: {
                    user: { select: { id: true, fullName: true, email: true } },
                  },
                },
              },
            },
          },
        }),
        prisma.room.findMany({ orderBy: { code: 'asc' } }),
        isHodProposalEnabled(),
      ]);

    const programmes = deanOrAdmin || hodDepts.size ? await prisma.programme.findMany({
      where:{isActive:true,departmentId:{in:departments.map(d=>d.id)}},
      select:{id:true,code:true,name:true,departmentId:true},orderBy:{code:'asc'},
    }) : [];
    const facultyList = await prisma.facultyProfile.findMany({
      where: deanOrAdmin ? {} : { OR: [{ departmentId: { in: [...hodDepts] } }, { courseAssignments: { some: { courseOffering: offeringScope } } }] },
      orderBy: { employeeCode: 'asc' },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        department: { select: { id: true, code: true, name: true } },
      },
    });

    sendSuccess(res, {
      semesters,
      departments,
      programmes,
      courseOfferings: courseOfferings.map(({enrolments,...o})=>({...o,
        programmeIds: !programmes.length ? [] : enrolments.length
          ? [...new Set(enrolments.map(e=>e.student.programmeId))]
          : programmes.filter(p=>p.departmentId===o.course.departmentId &&
              (!batchDegree(o.batchLabel) || p.code.startsWith(batchDegree(o.batchLabel)+'-'))).map(p=>p.id),
      })),
      rooms,
      faculty: facultyList,
      slots: NITT_STANDARD_SLOTS,
      hodProposalEnabled,
    });
  } catch (err) {
    next(err);
  }
});

const roomBodySchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .transform((v) => v.toUpperCase()),
  building: z.string().trim().min(2).max(120),
  capacity: z.coerce.number().int().min(1).max(2000),
});

router.get('/rooms', authenticate, async (_req: Request, res: Response, next) => {
  try {
    const rooms = await prisma.room.findMany({ orderBy: { code: 'asc' } });
    sendSuccess(res, rooms);
  } catch (err) {
    next(err);
  }
});

router.post('/rooms', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!isDean(auth) && !isAdmin(auth)) {
      throw new AppError(403, 'FORBIDDEN', 'Only Dean (Academics) or System Administrators may manage rooms.');
    }
    const input = roomBodySchema.parse(req.body);
    const created = await prisma.$transaction(async (tx) => {
      const room = await tx.room.create({ data: input });
      await auditLog({
        action: 'CREATE_ROOM',
        module: 'TIMETABLE',
        auditScope: AuditScope.ACADEMIC_WORKFLOW,
        entityType: 'Room',
        entityId: room.id,
        newValue: room,
        req,
        tx,
      });
      return room;
    });
    sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
});

router.patch('/rooms/:roomId', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!isDean(auth) && !isAdmin(auth)) {
      throw new AppError(403, 'FORBIDDEN', 'Only Dean (Academics) or System Administrators may manage rooms.');
    }
    const roomId = String(req.params.roomId);
    const existing = await prisma.room.findUnique({ where: { id: roomId } });
    if (!existing) throw new AppError(404, 'ROOM_NOT_FOUND', 'Room not found.');
    const input = roomBodySchema.partial().parse(req.body);
    const updated = await prisma.$transaction(async (tx) => {
      const room = await tx.room.update({ where: { id: roomId }, data: input });
      await auditLog({
        action: 'UPDATE_ROOM',
        module: 'TIMETABLE',
        auditScope: AuditScope.ACADEMIC_WORKFLOW,
        entityType: 'Room',
        entityId: room.id,
        oldValue: existing,
        newValue: room,
        req,
        tx,
      });
      return room;
    });
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/timetables/published
 */
router.get('/published', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!auth.permissionSet.has('timetable:view_published')) {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to view published timetables.');
    }

    const semesterId =
      typeof req.query.semesterId === 'string' && req.query.semesterId.trim()
        ? req.query.semesterId.trim()
        : undefined;
    const departmentId =
      typeof req.query.departmentId === 'string' && req.query.departmentId.trim()
        ? req.query.departmentId.trim()
        : undefined;

    const result = await getScopedPublishedEntries(auth, semesterId, departmentId);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/timetables/drafts
 * Visible to DEAN_ACADEMICS (all), HOD (assigned department only), ADMIN (technical read-only).
 * STUDENT and FACULTY receive 403.
 */
router.get('/drafts', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const hodDepts = getHodDepartmentIds(auth);
    const deanFlag = isDean(auth);
    const adminFlag = isAdmin(auth);
    const instHod = hasInstituteHod(auth);

    if (!deanFlag && !adminFlag && !instHod && hodDepts.size === 0) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Students and faculty may only view published timetables.'
      );
    }

    const { page, limit, skip, search } = parsePagination(req);
    const semesterId =
      typeof req.query.semesterId === 'string' && req.query.semesterId.trim()
        ? req.query.semesterId.trim()
        : undefined;
    const departmentId =
      typeof req.query.departmentId === 'string' && req.query.departmentId.trim()
        ? req.query.departmentId.trim()
        : undefined;
    const rawStatus =
      typeof req.query.status === 'string' && req.query.status.trim()
        ? req.query.status.trim()
        : undefined;

    if (rawStatus && !Object.values(TimetableStatus).includes(rawStatus as TimetableStatus)) {
      throw new AppError(400, 'INVALID_STATUS', 'Invalid timetable status filter.');
    }

    if (
      !deanFlag &&
      !adminFlag &&
      !instHod &&
      departmentId &&
      !hodDepts.has(departmentId)
    ) {
      throw new AppError(403, 'FORBIDDEN', 'You cannot access drafts outside your department.');
    }

    const where: Prisma.TimetableDraftWhereInput = {
      ...(!deanFlag && !adminFlag && !instHod
        ? { departmentId: { in: Array.from(hodDepts) } }
        : {}),
      ...(semesterId ? { semesterId } : {}),
      ...(departmentId ? { departmentId } : {}),
      ...(rawStatus ? { status: rawStatus as TimetableStatus } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { department: { code: { contains: search, mode: 'insensitive' } } },
              { department: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, drafts] = await Promise.all([
      prisma.timetableDraft.count({ where }),
      prisma.timetableDraft.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ updatedAt: 'desc' }, { versionNumber: 'desc' }],
        include: {
          semester: {
            include: { academicYear: { select: { id: true, label: true } } },
          },
          department: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true, email: true } },
          approvedBy: { select: { id: true, fullName: true, email: true } },
          publishedBy: { select: { id: true, fullName: true, email: true } },
          programme: { select:{code:true,name:true} },
          _count: {
            select: {
              entries: true,
              conflicts: { where: { isResolved: false } },
              changeRequests: true,
            },
          },
        },
      }),
    ]);

    sendSuccess(res, drafts, 200, {
      ...buildPaginationMeta(page, limit, total),
      technicalSupportOnly: adminFlag && !deanFlag && !instHod && hodDepts.size === 0,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/timetables/drafts/:id
 */
router.get('/drafts/:id', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const hodDepts = getHodDepartmentIds(auth);
    const deanFlag = isDean(auth);
    const adminFlag = isAdmin(auth);
    const instHod = hasInstituteHod(auth);

    if (!deanFlag && !adminFlag && !instHod && hodDepts.size === 0) {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to inspect timetable drafts.');
    }

    const draft = await prisma.timetableDraft.findUnique({
      where: { id: String(req.params.id) },
      include: draftDetailInclude,
    });

    if (!draft) {
      throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
    }

    if (!deanFlag && !adminFlag && !instHod && !hodDepts.has(draft.departmentId)) {
      throw new AppError(403, 'FORBIDDEN', 'You cannot view drafts outside your department.');
    }

    const hodProposalEnabled = await isHodProposalEnabled();
    const canEdit =
      (draft.status === TimetableStatus.DRAFT || draft.status === TimetableStatus.HOD_REJECTED || draft.status === TimetableStatus.DEAN_REJECTED) &&
      canMutateDraft(auth, draft, hodProposalEnabled);

    const canApprove = draft.status === TimetableStatus.SUBMITTED && canReviewDraft(auth,draft);

    sendSuccess(res, {
      ...draft,
      capabilities: {
        canEdit,
        canSubmit:
          canEdit && draft.entries.length > 0 && draft.conflicts.filter((c) => !c.isResolved).length === 0,
        canApprove,
        canPublish: deanFlag && draft.status === (draft.isDepartmentProposal ? TimetableStatus.DEAN_APPROVED : TimetableStatus.HOD_APPROVED),
        canWithdraw: deanFlag && draft.status === TimetableStatus.PUBLISHED,
        technicalSupportOnly: adminFlag && !deanFlag && !instHod && hodDepts.size === 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/timetables/drafts
 */
router.post('/drafts', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const input = createDraftSchema.parse(req.body);

    const deanFlag = isDean(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const instHod = hasInstituteHod(auth);
    const isDeptHod = !deanFlag && (instHod || hodDepts.has(input.departmentId));

    if (!deanFlag && !isDeptHod) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Dean (Academics) or authorized Heads of Department may create timetable drafts.'
      );
    }

    if (!deanFlag) {
      const enabled = await isHodProposalEnabled();
      if (!enabled) {
        throw new AppError(
          403,
          'PROPOSALS_DISABLED',
          'Department timetable proposals are currently disabled in LMS settings.'
        );
      }
    }

    const [semester, department] = await Promise.all([
      prisma.semester.findUnique({ where: { id: input.semesterId } }),
      prisma.department.findUnique({ where: { id: input.departmentId } }),
    ]);
    if (!semester) {
      throw new AppError(404, 'SEMESTER_NOT_FOUND', 'Semester not found.');
    }
    if (!department) {
      throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found.');
    }

    const created = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM semesters WHERE id = ${input.semesterId} FOR UPDATE`;
      if (input.programmeId || input.section || input.batchLabel) {
        if (!input.programmeId || !input.section || !await tx.programme.findFirst({
          where:{id:input.programmeId,departmentId:input.departmentId,isActive:true},
        })) throw new AppError(400,'INVALID_COHORT','Select a programme in this department and a section.');
      }
      const agg = await tx.timetableDraft.aggregate({
        where: { semesterId: input.semesterId, departmentId: input.departmentId },
        _max: { versionNumber: true },
      });
      const versionNumber = (agg._max.versionNumber ?? 0) + 1;

      const draft = await tx.timetableDraft.create({
        data: {
          semesterId: input.semesterId,
          departmentId: input.departmentId,
          title: input.title,
          programmeId: input.programmeId, section: input.section, batchLabel: input.batchLabel,
          versionNumber,
          isDepartmentProposal: !deanFlag,
          status: TimetableStatus.DRAFT,
          createdById: auth.user.id,
        },
        include: draftDetailInclude,
      });

      await auditLog({
        action: 'CREATE_TIMETABLE_DRAFT',
        module: 'TIMETABLE',
        auditScope: deanFlag ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
        departmentId: input.departmentId,
        entityType: 'TimetableDraft',
        entityId: draft.id,
        newValue: {
          title: draft.title,
          versionNumber: draft.versionNumber,
          isDepartmentProposal: draft.isDepartmentProposal,
          semesterId: draft.semesterId,
          departmentId: draft.departmentId,
        },
        req,
        tx,
      });

      return draft;
    });

    sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/timetables/drafts/:id/entries
 */
router.post('/drafts/:id/entries', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const draftId = String(req.params.id);
    const input = entryBodySchema.parse(req.body);

    const draft = await prisma.timetableDraft.findUnique({ where: { id: draftId } });
    if (!draft) {
      throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
    }

    const hodProposalEnabled = await isHodProposalEnabled();
    if (!canMutateDraft(auth, draft, hodProposalEnabled)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You are not authorized to modify entries on this timetable draft.'
      );
    }

    if (draft.status !== TimetableStatus.DRAFT && draft.status !== TimetableStatus.HOD_REJECTED && draft.status !== TimetableStatus.DEAN_REJECTED) {
      throw new AppError(
        409,
        'TIMETABLE_LOCKED',
        `Cannot modify entries when timetable status is '${draft.status}'.`
      );
    }

    const [offering, faculty, room] = await Promise.all([
      prisma.courseOffering.findUnique({
        where: { id: input.courseOfferingId },
        include: { course: { select: { departmentId: true, code: true } } },
      }),
      prisma.facultyProfile.findUnique({ where: { id: input.facultyId } }),
      prisma.room.findUnique({ where: { id: input.roomId } }),
    ]);

    if (!offering) throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
    if (!faculty) throw new AppError(404, 'FACULTY_NOT_FOUND', 'Faculty profile not found.');
    if (!room) throw new AppError(404, 'ROOM_NOT_FOUND', 'Room not found.');

    if (offering.semesterId !== draft.semesterId) {
      throw new AppError(400, 'SEMESTER_MISMATCH', 'Course offering does not belong to this draft semester.');
    }
    if (offering.course.departmentId !== draft.departmentId) {
      throw new AppError(400, 'DEPARTMENT_MISMATCH', 'Course offering does not belong to this draft department.');
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM timetable_drafts WHERE id = ${draft.id} FOR UPDATE`;
      const current = await tx.timetableDraft.findUniqueOrThrow({ where: { id: draft.id } });
      if (current.status !== TimetableStatus.DRAFT && current.status !== TimetableStatus.HOD_REJECTED && current.status !== TimetableStatus.DEAN_REJECTED) {
        throw new AppError(
          409,
          'TIMETABLE_LOCKED',
          `Cannot modify entries when timetable status is '${current.status}'.`
        );
      }
      await checkCohort(tx,current,[input.courseOfferingId]);
      const entry = await tx.timetableEntry.create({
        data: {
          draftId: draft.id,
          courseOfferingId: input.courseOfferingId,
          facultyId: input.facultyId,
          roomId: input.roomId,
          dayOfWeek: input.dayOfWeek,
          startTime: input.startTime,
          endTime: input.endTime,
          slotLabel: input.slotLabel ?? null,
        },
        include: entryInclude,
      });

      const conflicts = await recomputeDraftConflicts(draft.id, tx);
      const entries = await tx.timetableEntry.findMany({
        where: { draftId: draft.id },
        include: entryInclude,
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
      });

      await auditLog({
        action: 'ADD_TIMETABLE_ENTRY',
        module: 'TIMETABLE',
        auditScope: isDean(auth) ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
        departmentId: draft.departmentId,
        entityType: 'TimetableEntry',
        entityId: entry.id,
        newValue: {
          draftId: draft.id,
          courseCode: offering.course.code,
          dayOfWeek: entry.dayOfWeek,
          startTime: entry.startTime,
          endTime: entry.endTime,
          roomCode: room.code,
        },
        req,
        tx,
      });

      return { entry, entries, conflicts };
    });

    sendSuccess(res, result, 201);
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/v1/timetables/drafts/:id/entries/:entryId
 */
router.patch(
  '/drafts/:id/entries/:entryId',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const draftId = String(req.params.id);
      const entryId = String(req.params.entryId);
      const input = updateEntrySchema.parse(req.body);

      const [draft, existing] = await Promise.all([
        prisma.timetableDraft.findUnique({ where: { id: draftId } }),
        prisma.timetableEntry.findFirst({ where: { id: entryId, draftId } }),
      ]);

      if (!draft) {
        throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
      }
      if (!existing) {
        throw new AppError(404, 'TIMETABLE_ENTRY_NOT_FOUND', 'Timetable entry not found.');
      }

      const hodProposalEnabled = await isHodProposalEnabled();
      if (!canMutateDraft(auth, draft, hodProposalEnabled)) {
        throw new AppError(403, 'FORBIDDEN', 'You are not authorized to edit this draft.');
      }

      if (draft.status !== TimetableStatus.DRAFT && draft.status !== TimetableStatus.HOD_REJECTED && draft.status !== TimetableStatus.DEAN_REJECTED) {
        throw new AppError(
          409,
          'TIMETABLE_LOCKED',
          `Cannot modify entries when timetable status is '${draft.status}'.`
        );
      }

      const nextStart = input.startTime ?? existing.startTime;
      const nextEnd = input.endTime ?? existing.endTime;
      if (parseTimeToMinutes(nextStart) >= parseTimeToMinutes(nextEnd)) {
        throw new AppError(400, 'INVALID_TIME_WINDOW', 'startTime must be before endTime.');
      }

      const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM timetable_drafts WHERE id = ${draft.id} FOR UPDATE`;
        const current = await tx.timetableDraft.findUniqueOrThrow({ where: { id: draft.id } });
        if (current.status !== TimetableStatus.DRAFT && current.status !== TimetableStatus.HOD_REJECTED && current.status !== TimetableStatus.DEAN_REJECTED) {
          throw new AppError(
            409,
            'TIMETABLE_LOCKED',
            `Cannot modify entries when timetable status is '${current.status}'.`
          );
        }
        if (input.courseOfferingId) {
          const offering = await tx.courseOffering.findUniqueOrThrow({ where: { id: input.courseOfferingId }, include: { course: true } });
          if (offering.semesterId !== draft.semesterId || offering.course.departmentId !== draft.departmentId)
            throw new AppError(400, 'OFFERING_MISMATCH', 'Select an offering in the draft department and semester.');
        }
        await checkCohort(tx,current,[input.courseOfferingId ?? existing.courseOfferingId]);
        const entry = await tx.timetableEntry.update({
          where: { id: existing.id },
          data: {
            ...(input.courseOfferingId !== undefined ? { courseOfferingId: input.courseOfferingId } : {}),
            ...(input.facultyId !== undefined ? { facultyId: input.facultyId } : {}),
            ...(input.roomId !== undefined ? { roomId: input.roomId } : {}),
            ...(input.dayOfWeek !== undefined ? { dayOfWeek: input.dayOfWeek } : {}),
            ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
            ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
            ...(input.slotLabel !== undefined ? { slotLabel: input.slotLabel } : {}),
          },
          include: entryInclude,
        });

        const conflicts = await recomputeDraftConflicts(draft.id, tx);
        const entries = await tx.timetableEntry.findMany({
          where: { draftId: draft.id },
          include: entryInclude,
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
        });

        await auditLog({
          action: 'UPDATE_TIMETABLE_ENTRY',
          module: 'TIMETABLE',
          auditScope: isDean(auth) ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
          departmentId: draft.departmentId,
          entityType: 'TimetableEntry',
          entityId: entry.id,
          oldValue: {
            dayOfWeek: existing.dayOfWeek,
            startTime: existing.startTime,
            endTime: existing.endTime,
            roomId: existing.roomId,
            facultyId: existing.facultyId,
          },
          newValue: {
            dayOfWeek: entry.dayOfWeek,
            startTime: entry.startTime,
            endTime: entry.endTime,
            roomId: entry.roomId,
            facultyId: entry.facultyId,
          },
          req,
          tx,
        });

        return { entry, entries, conflicts };
      });

      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/v1/timetables/drafts/:id/entries/:entryId
 */
router.delete(
  '/drafts/:id/entries/:entryId',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const draftId = String(req.params.id);
      const entryId = String(req.params.entryId);

      const [draft, existing] = await Promise.all([
        prisma.timetableDraft.findUnique({ where: { id: draftId } }),
        prisma.timetableEntry.findFirst({ where: { id: entryId, draftId } }),
      ]);

      if (!draft) {
        throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
      }
      if (!existing) {
        throw new AppError(404, 'TIMETABLE_ENTRY_NOT_FOUND', 'Timetable entry not found.');
      }

      const hodProposalEnabled = await isHodProposalEnabled();
      if (!canMutateDraft(auth, draft, hodProposalEnabled)) {
        throw new AppError(403, 'FORBIDDEN', 'You are not authorized to delete entries on this draft.');
      }

      if (draft.status !== TimetableStatus.DRAFT && draft.status !== TimetableStatus.HOD_REJECTED && draft.status !== TimetableStatus.DEAN_REJECTED) {
        throw new AppError(
          409,
          'TIMETABLE_LOCKED',
          `Cannot modify entries when timetable status is '${draft.status}'.`
        );
      }

      const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM timetable_drafts WHERE id = ${draft.id} FOR UPDATE`;
        const current = await tx.timetableDraft.findUniqueOrThrow({ where: { id: draft.id } });
        if (current.status !== TimetableStatus.DRAFT && current.status !== TimetableStatus.HOD_REJECTED && current.status !== TimetableStatus.DEAN_REJECTED) {
          throw new AppError(
            409,
            'TIMETABLE_LOCKED',
            `Cannot modify entries when timetable status is '${current.status}'.`
          );
        }
        await tx.timetableEntry.delete({ where: { id: existing.id } });
        const conflicts = await recomputeDraftConflicts(draft.id, tx);
        const entries = await tx.timetableEntry.findMany({
          where: { draftId: draft.id },
          include: entryInclude,
          orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
        });

        await auditLog({
          action: 'DELETE_TIMETABLE_ENTRY',
          module: 'TIMETABLE',
          auditScope: isDean(auth) ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
          departmentId: draft.departmentId,
          entityType: 'TimetableEntry',
          entityId: existing.id,
          oldValue: existing,
          req,
          tx,
        });

        return { entries, conflicts };
      });

      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/timetables/drafts/:id/submit
 * DRAFT / HOD_REJECTED -> SUBMITTED (409 if empty or unresolved conflicts)
 */
router.post('/drafts/:id/submit', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const draftId = String(req.params.id);

    const draft = await prisma.timetableDraft.findUnique({
      where: { id: draftId },
      include: { entries: true },
    });

    if (!draft) {
      throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
    }

    const hodProposalEnabled = await isHodProposalEnabled();
    if (!canMutateDraft(auth, draft, hodProposalEnabled)) {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to submit this timetable draft.');
    }

    if (draft.status !== TimetableStatus.DRAFT && draft.status !== TimetableStatus.HOD_REJECTED && draft.status !== TimetableStatus.DEAN_REJECTED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Cannot submit draft from status '${draft.status}'.`
      );
    }

    if (draft.entries.length === 0) {
      throw new AppError(
        409,
        'EMPTY_TIMETABLE',
        'Cannot submit an empty timetable. Add at least one scheduled class slot.'
      );
    }

    const submitted = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM timetable_drafts WHERE id = ${draft.id} FOR UPDATE`;
      const current = await tx.timetableDraft.findUniqueOrThrow({
        where: { id: draft.id },
        include: { entries: { select: { id: true, courseOfferingId:true } } },
      });
      if (current.status !== TimetableStatus.DRAFT && current.status !== TimetableStatus.HOD_REJECTED && current.status !== TimetableStatus.DEAN_REJECTED) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Cannot submit draft from status '${current.status}'.`
        );
      }
      await checkCohort(tx,current,current.entries.map(e=>e.courseOfferingId));
      if (current.entries.length === 0) {
        throw new AppError(
          409,
          'EMPTY_TIMETABLE',
          'Cannot submit an empty timetable. Add at least one scheduled class slot.'
        );
      }
      const conflicts = await recomputeDraftConflicts(draft.id, tx);
      if (conflicts.length > 0) {
        throw new AppError(
          409,
          'UNRESOLVED_CONFLICTS',
          `Cannot submit timetable: ${conflicts.length} unresolved conflict(s) detected.`,
          { conflictCount: conflicts.length }
        );
      }

      const claimed = await tx.timetableDraft.updateMany({
        where: {
          id: draft.id,
          status: { in: [TimetableStatus.DRAFT, TimetableStatus.HOD_REJECTED, TimetableStatus.DEAN_REJECTED] },
        },
        data: {
          status: TimetableStatus.SUBMITTED,
          submittedAt: new Date(), submittedById: auth.user.id,
          approvedAt:null, approvedById:null, approvalNote:null,
        },
      });
      if (!claimed.count) {
        throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Timetable draft status changed concurrently.');
      }
      const updated = await tx.timetableDraft.findUniqueOrThrow({
        where: { id: draft.id },
        include: draftDetailInclude,
      });

      const recipients = await tx.user.findMany({where:{
        isActive:true,id:{notIn:[draft.createdById,auth.user.id]},
        roleAssignments:{some:{isActive:true,revokedAt:null,...(draft.isDepartmentProposal
          ? {role:{code:RoleCode.DEAN_ACADEMICS},scopeType:ScopeType.INSTITUTE}
          : {role:{code:RoleCode.HOD},OR:[{scopeType:ScopeType.INSTITUTE},
              {scopeType:ScopeType.DEPARTMENT,scopeId:draft.departmentId}]})}},
      },select:{id:true}});
      if (!recipients.length) throw new AppError(409,'NO_REVIEWER','No independent reviewer is assigned. Contact the administrator.');
      await tx.notification.createMany({data:recipients.map(({id})=>({
        userId:id,title:'Timetable awaiting your review',message:draft.title,
        module:'TIMETABLE',entityType:'TimetableDraftReview',entityId:draft.id,
      }))});

      await auditLog({
        action: 'SUBMIT_TIMETABLE',
        module: 'TIMETABLE',
        auditScope: isDean(auth) ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
        departmentId: draft.departmentId,
        entityType: 'TimetableDraft',
        entityId: draft.id,
        oldValue: { status: draft.status },
        newValue: { status: updated.status, submittedAt: updated.submittedAt },
        req,
        tx,
      });

      return updated;
    });

    sendSuccess(res, submitted);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/timetables/drafts/:id/review
 * SUBMITTED -> HOD_APPROVED / HOD_REJECTED
 * Allowed for HOD of draft's departmentId, OR DEAN_ACADEMICS only if holding formal delegation for timetable:approve / timetable.approve.
 */
router.post('/drafts/:id/review', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const draftId = String(req.params.id);
    const input = reviewDraftSchema.parse(req.body);

    const draft = await prisma.timetableDraft.findUnique({ where: { id: draftId } });
    if (!draft) {
      throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
    }

    if (!canReviewDraft(auth,draft)) {
      throw new AppError(403,'FORBIDDEN','Only an independent reviewer from the receiving office may decide this draft.');
    }

    if (draft.status !== TimetableStatus.SUBMITTED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Only SUBMITTED timetables can be reviewed (current status: '${draft.status}').`
      );
    }

    const nextStatus =
      input.decision === 'APPROVE'
        ? (draft.isDepartmentProposal ? TimetableStatus.DEAN_APPROVED : TimetableStatus.HOD_APPROVED)
        : (draft.isDepartmentProposal ? TimetableStatus.DEAN_REJECTED : TimetableStatus.HOD_REJECTED);

    const reviewed = await prisma.$transaction(async (tx) => {
      const claimed = await tx.timetableDraft.updateMany({
        where: { id: draft.id, status: TimetableStatus.SUBMITTED, submittedAt:draft.submittedAt, submittedById:draft.submittedById }, data: { status: nextStatus },
      });
      if (!claimed.count) throw new AppError(409, 'INVALID_STATE_TRANSITION', 'This draft has already been reviewed.');
      const updated = await tx.timetableDraft.update({
        where: { id: draft.id },
        data: {
          status: nextStatus,
          approvedById: auth.user.id,
          approvedAt: new Date(),
          approvalNote: input.note ?? null,
        },
        include: draftDetailInclude,
      });

      await auditLog({
        action: input.decision === 'APPROVE' ? 'APPROVE_TIMETABLE' : 'REJECT_TIMETABLE',
        module: 'TIMETABLE',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: draft.departmentId,
        entityType: 'TimetableDraft',
        entityId: draft.id,
        oldValue: { status: draft.status },
        newValue: {
          status: updated.status,
          approvalNote: updated.approvalNote,
          viaDelegation: !draft.isDepartmentProposal && isDean(auth),
        },
        req,
        tx,
      });

      await tx.notification.createMany({data:[...new Set([draft.createdById,draft.submittedById ?? draft.createdById])].map(userId=>({
        userId,title:input.decision==='APPROVE'?'Timetable approved':'Timetable returned for revision',
        message:draft.title,module:'TIMETABLE',entityType:'TimetableDraftReview',entityId:draft.id,
      }))});
      return updated;
    });

    sendSuccess(res, reviewed);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/timetables/drafts/:id/publish
 * DEAN_ACADEMICS ONLY (HOD_APPROVED -> PUBLISHED)
 */
router.post('/drafts/:id/publish', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!isDean(auth) || !auth.permissionSet.has('timetable:publish')) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Dean (Academics) may publish approved timetables.'
      );
    }

    const draftId = String(req.params.id);
    const draft = await prisma.timetableDraft.findUnique({
      where: { id: draftId },
      include: {
        department: { select: { id: true, code: true, name: true } },
        semester: { select: { id: true, name: true } },
        entries: {
          select: {
            courseOfferingId: true,
            faculty: { select: { userId: true } },
          },
        },
      },
    });

    if (!draft) {
      throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
    }

    const approved = draft.isDepartmentProposal ? TimetableStatus.DEAN_APPROVED : TimetableStatus.HOD_APPROVED;
    if (draft.status !== approved) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Timetable must be independently approved before publication (current status: '${draft.status}').`
      );
    }

    const published = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM semesters WHERE id = ${draft.semesterId} FOR UPDATE`;
      const claimed = await tx.timetableDraft.updateMany({
        where: { id: draft.id, status: approved },
        data: { status: approved },
      });
      if (!claimed.count) throw new AppError(409, 'INVALID_STATE_TRANSITION', 'Draft is no longer approved.');
      await checkCohort(tx,draft,draft.entries.map(e=>e.courseOfferingId));
      await tx.timetableDraft.updateMany({
        where: { id: { not: draft.id }, semesterId: draft.semesterId, departmentId: draft.departmentId,
          programmeId:draft.programmeId, batchLabel:draft.batchLabel, section:draft.section, status: TimetableStatus.PUBLISHED },
        data: { status: TimetableStatus.WITHDRAWN, withdrawnById: auth.user.id, withdrawnAt: new Date() },
      });
      const conflicts = await recomputeDraftConflicts(draft.id, tx);
      if (conflicts.length > 0) {
        throw new AppError(
          409,
          'UNRESOLVED_CONFLICTS',
          `Cannot publish timetable: ${conflicts.length} conflict(s) detected.`
        );
      }

      const updated = await tx.timetableDraft.update({
        where: { id: draft.id },
        data: {
          status: TimetableStatus.PUBLISHED,
          publishedById: auth.user.id,
          publishedAt: new Date(),
        },
        include: draftDetailInclude,
      });

      await auditLog({
        action: 'PUBLISH_TIMETABLE',
        module: 'TIMETABLE',
        auditScope: AuditScope.ACADEMIC_WORKFLOW,
        departmentId: draft.departmentId,
        entityType: 'TimetableDraft',
        entityId: draft.id,
        oldValue: { status: draft.status },
        newValue: {
          status: updated.status,
          publishedAt: updated.publishedAt,
          versionNumber: updated.versionNumber,
        },
        req,
        tx,
      });

      // Notify enrolled students, assigned faculty, and department HoD
      const offeringIds = Array.from(new Set(draft.entries.map((e) => e.courseOfferingId)));
      const [enrolments, hodAssignments] = await Promise.all([
        offeringIds.length > 0
          ? tx.enrolment.findMany({
              where: { courseOfferingId: { in: offeringIds }, isActive: true },
              select: { student: { select: { userId: true } } },
            })
          : Promise.resolve([]),
        tx.userRoleAssignment.findMany({
          where: {
            isActive: true,
            revokedAt: null,
            role: { code: RoleCode.HOD },
            scopeType: ScopeType.DEPARTMENT,
            scopeId: draft.departmentId,
          },
          select: { userId: true },
        }),
      ]);

      const recipientIds = new Set<string>();
      for (const e of draft.entries) recipientIds.add(e.faculty.userId);
      for (const enr of enrolments) recipientIds.add(enr.student.userId);
      for (const h of hodAssignments) recipientIds.add(h.userId);

      if (recipientIds.size > 0) {
        await tx.notification.createMany({
          data: Array.from(recipientIds).map((userId) => ({
            userId,
            title: `Timetable Published — ${draft.department.code} (${draft.semester.name})`,
            message: `${draft.title} (v${draft.versionNumber}) has been published by Dean (Academics).`,
            module: 'TIMETABLE',
            entityType: 'TimetableDraft',
            entityId: draft.id,
          })),
        });
      }

      return updated;
    });

    sendSuccess(res, published);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/timetables/drafts/:id/withdraw
 * DEAN_ACADEMICS ONLY (PUBLISHED -> WITHDRAWN)
 */
router.post('/drafts/:id/withdraw', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!isDean(auth) || !auth.permissionSet.has('timetable:withdraw')) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Dean (Academics) may withdraw a published timetable.'
      );
    }

    const input = withdrawDraftSchema.parse(req.body);
    const draftId = String(req.params.id);

    const draft = await prisma.timetableDraft.findUnique({ where: { id: draftId } });
    if (!draft) {
      throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
    }

    if (draft.status !== TimetableStatus.PUBLISHED) {
      throw new AppError(
        409,
        'INVALID_STATE_TRANSITION',
        `Only PUBLISHED timetables can be withdrawn (current status: '${draft.status}').`
      );
    }

    const withdrawn = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM timetable_drafts WHERE id = ${draft.id} FOR UPDATE`;
      const claimed = await tx.timetableDraft.updateMany({
        where: { id: draft.id, status: TimetableStatus.PUBLISHED },
        data: {
          status: TimetableStatus.WITHDRAWN,
          withdrawnById: auth.user.id,
          withdrawnAt: new Date(),
          withdrawalReason: input.reason,
        },
      });
      if (!claimed.count) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          'Timetable is no longer in PUBLISHED status.'
        );
      }
      const updated = await tx.timetableDraft.findUniqueOrThrow({
        where: { id: draft.id },
        include: draftDetailInclude,
      });

      await auditLog({
        action: 'WITHDRAW_TIMETABLE',
        module: 'TIMETABLE',
        auditScope: AuditScope.ACADEMIC_WORKFLOW,
        departmentId: draft.departmentId,
        entityType: 'TimetableDraft',
        entityId: draft.id,
        oldValue: { status: draft.status },
        newValue: {
          status: updated.status,
          withdrawalReason: updated.withdrawalReason,
          withdrawnAt: updated.withdrawnAt,
        },
        req,
        tx,
      });

      return updated;
    });

    sendSuccess(res, withdrawn);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/timetables/change-requests
 */
router.get('/change-requests', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const deanFlag = isDean(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const instHod = hasInstituteHod(auth);
    const hasAcademicRole =
      deanFlag ||
      instHod ||
      hodDepts.size > 0 ||
      hasRole(auth, RoleCode.FACULTY) ||
      hasRole(auth, RoleCode.STUDENT);

    if (!hasAcademicRole) {
      throw new AppError(403, 'FORBIDDEN', 'Change requests are restricted to academic roles.');
    }

    const { page, limit, skip } = parsePagination(req);
    const draftId =
      typeof req.query.draftId === 'string' && req.query.draftId ? req.query.draftId : undefined;
    const rawStatus =
      typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;

    if (
      rawStatus &&
      !Object.values(ChangeRequestStatus).includes(rawStatus as ChangeRequestStatus)
    ) {
      throw new AppError(400, 'INVALID_STATUS', 'Invalid change request status filter.');
    }

    const scopeWhere: Prisma.TimetableChangeRequestWhereInput =
      deanFlag || instHod
        ? {}
        : hodDepts.size > 0
        ? {
            OR: [
              { draft: { departmentId: { in: Array.from(hodDepts) } } },
              { requestedById: auth.user.id },
            ],
          }
        : { requestedById: auth.user.id };

    const semesterId = typeof req.query.semesterId === 'string' ? req.query.semesterId : undefined;
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const where: Prisma.TimetableChangeRequestWhereInput = {
      AND: [scopeWhere, { draft: { semesterId: semesterId || undefined, departmentId: departmentId || undefined } }],
      ...(draftId ? { draftId } : {}),
      ...(rawStatus ? { status: rawStatus as ChangeRequestStatus } : {}),
    };

    const [total, items] = await Promise.all([
      prisma.timetableChangeRequest.count({ where }),
      prisma.timetableChangeRequest.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          draft: {
            select: {
              id: true,
              title: true,
              versionNumber: true,
              status: true,
              department: { select: { id: true, code: true, name: true } },
              semester: { select: { id: true, name: true } },
            },
          },
          requestedBy: { select: { id: true, fullName: true, email: true } },
          reviewedBy: { select: { id: true, fullName: true, email: true } },
        },
      }),
    ]);

    sendSuccess(res, items, 200, buildPaginationMeta(page, limit, total));
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/timetables/change-requests
 * Students, faculty and HoDs submit. The Dean reviews only.
 */
router.post('/change-requests', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const hasAcademicRole =
      isDean(auth) ||
      hasRole(auth, RoleCode.HOD) ||
      hasRole(auth, RoleCode.FACULTY) ||
      hasRole(auth, RoleCode.STUDENT);

    if (isDean(auth) || !hasAcademicRole || !auth.permissionSet.has('timetable:request_change')) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only students, faculty and Heads of Department may submit timetable change requests.'
      );
    }

    const input = createChangeRequestSchema.parse(req.body);

    const draft = await prisma.timetableDraft.findUnique({ where: { id: input.draftId } });
    if (!draft) {
      throw new AppError(404, 'TIMETABLE_DRAFT_NOT_FOUND', 'Timetable draft not found.');
    }

    const visible = await getScopedPublishedEntries(auth, draft.semesterId, draft.departmentId);
    if (!visible.drafts.some(d => d.id === draft.id)) {
      throw new AppError(403, 'FORBIDDEN', 'Choose a published timetable available to you.');
    }
    const created = await prisma.$transaction(async (tx) => {
      const reqRecord = await tx.timetableChangeRequest.create({
        data: {
          draftId: draft.id,
          requestedById: auth.user.id,
          reason: input.reason,
          proposedDetails: input.proposedDetails ?? null,
          status: ChangeRequestStatus.PENDING,
        },
        include: {
          draft: {
            select: {
              id: true,
              title: true,
              versionNumber: true,
              department: { select: { id: true, code: true, name: true } },
              semester: { select: { id: true, name: true } },
            },
          },
          requestedBy: { select: { id: true, fullName: true, email: true } },
        },
      });

      await auditLog({
        action: 'REQUEST_TIMETABLE_CHANGE',
        module: 'TIMETABLE',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: draft.departmentId,
        entityType: 'TimetableChangeRequest',
        entityId: reqRecord.id,
        newValue: {
          draftId: draft.id,
          reason: reqRecord.reason,
          proposedDetails: reqRecord.proposedDetails,
        },
        req,
        tx,
      });

      const reviewers = await tx.user.findMany({
        where: { isActive: true, id: { not: auth.user.id }, roleAssignments: { some: {
          role: { code: RoleCode.DEAN_ACADEMICS }, scopeType: ScopeType.INSTITUTE,
          isActive: true, revokedAt: null,
        } } }, select: { id: true },
      });
      if (reviewers.length) await tx.notification.createMany({
        data: reviewers.map(({id}) => ({
          userId: id, title: 'Timetable change requested', message: draft.title,
          module: 'TIMETABLE', entityType: 'TimetableChangeRequest', entityId: reqRecord.id,
        })),
      });
      return reqRecord;
    });

    sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/v1/timetables/change-requests/:id
 * DEAN_ACADEMICS ONLY
 */
router.patch('/change-requests/:id', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!isDean(auth)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Dean (Academics) may review timetable change requests.'
      );
    }

    const id = String(req.params.id);
    const input = reviewChangeRequestSchema.parse(req.body);

    const existing = await prisma.timetableChangeRequest.findUnique({
      where: { id },
      include: { draft: { select: { departmentId: true } } },
    });
    if (!existing) {
      throw new AppError(404, 'CHANGE_REQUEST_NOT_FOUND', 'Timetable change request not found.');
    }
    if (existing.requestedById === auth.user.id) {
      throw new AppError(403, 'SELF_REVIEW_DENIED', 'You cannot review your own timetable change request.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const open = await tx.timetableChangeRequest.updateMany({
        where: { id: existing.id, status: { in: ['PENDING', 'UNDER_REVIEW'] } },
        data: { status: input.status },
      });
      if (!open.count) throw new AppError(409, 'REQUEST_CLOSED', 'The request has already been decided.');
      const nextRec = await tx.timetableChangeRequest.update({
        where: { id: existing.id },
        data: {
          status: input.status,
          reviewedById: auth.user.id,
          reviewNote: input.reviewNote ?? null,
        },
        include: {
          draft: {
            select: {
              id: true,
              title: true,
              versionNumber: true,
              department: { select: { id: true, code: true, name: true } },
              semester: { select: { id: true, name: true } },
            },
          },
          requestedBy: { select: { id: true, fullName: true, email: true } },
          reviewedBy: { select: { id: true, fullName: true, email: true } },
        },
      });

      await auditLog({
        action: 'REVIEW_TIMETABLE_CHANGE_REQUEST',
        module: 'TIMETABLE',
        auditScope: AuditScope.ACADEMIC_WORKFLOW,
        departmentId: existing.draft.departmentId,
        entityType: 'TimetableChangeRequest',
        entityId: existing.id,
        oldValue: { status: existing.status, reviewNote: existing.reviewNote },
        newValue: { status: nextRec.status, reviewNote: nextRec.reviewNote },
        req,
        tx,
      });

      if (input.status === 'APPROVED' || input.status === 'REJECTED') {
        await tx.notification.create({ data: {
          userId: existing.requestedById, title: 'Timetable change ' + input.status.toLowerCase(),
          message: nextRec.draft.title, module: 'TIMETABLE', entityType: 'TimetableChangeRequest', entityId: existing.id,
        } });
      }
      return nextRec;
    });

    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/timetables/export?format=csv|ics&semesterId=&departmentId=
 */
router.get('/export', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!auth.permissionSet.has('timetable:export')) {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to export timetables.');
    }

    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'csv';
    if (format !== 'csv' && format !== 'ics') {
      throw new AppError(400, 'INVALID_FORMAT', "Export format must be 'csv' or 'ics'.");
    }

    const semesterId =
      typeof req.query.semesterId === 'string' && req.query.semesterId.trim()
        ? req.query.semesterId.trim()
        : undefined;
    const departmentId =
      typeof req.query.departmentId === 'string' && req.query.departmentId.trim()
        ? req.query.departmentId.trim()
        : undefined;

    const { entries } = await getScopedPublishedEntries(auth, semesterId, departmentId);

    const hodDepts = getHodDepartmentIds(auth);
    const hasFac = auth.assignments.some((a) => a.roleCode === RoleCode.FACULTY);
    const hasStu = auth.assignments.some((a) => a.roleCode === RoleCode.STUDENT);

    const scopeType: ScopeType =
      isDean(auth) || isAdmin(auth) || hasInstituteHod(auth)
        ? ScopeType.INSTITUTE
        : hodDepts.size > 0
        ? ScopeType.DEPARTMENT
        : hasFac
        ? ScopeType.COURSE_OFFERING
        : ScopeType.DEPARTMENT;
    const scopeId =
      scopeType === ScopeType.DEPARTMENT
        ? Array.from(hodDepts)[0] ?? auth.user.studentProfile?.departmentId ?? null
        : null;
    const reportType =
      isDean(auth) || isAdmin(auth) || hasInstituteHod(auth)
        ? 'TIMETABLE_INSTITUTE'
        : hodDepts.size > 0
        ? 'TIMETABLE_DEPARTMENT'
        : hasFac
        ? 'TIMETABLE_FACULTY'
        : hasStu
        ? 'TIMETABLE_STUDENT'
        : 'TIMETABLE';

    await prisma.$transaction(async (tx) => {
      await tx.reportExport.create({
        data: {
          requestedById: auth.user.id,
          reportType,
          scopeType,
          scopeId,
          format: format.toUpperCase(),
        },
      });

      await auditLog({
        action: 'EXPORT_TIMETABLE',
        module: 'TIMETABLE',
        auditScope:
          isAdmin(auth) && !isDean(auth)
            ? AuditScope.SYSTEM
            : isDean(auth)
            ? AuditScope.ACADEMIC_WORKFLOW
            : hodDepts.size > 0
            ? AuditScope.DEPARTMENT
            : AuditScope.OWN,
        departmentId: scopeId,
        entityType: 'TimetableExport',
        newValue: { format, entryCount: entries.length, semesterId, departmentId },
        req,
        tx,
      });
    });

    if (format === 'csv') {
      const header = [
        'Course Code',
        'Course Title',
        'Section',
        'Day',
        'Start Time',
        'End Time',
        'Slot',
        'Room',
        'Faculty',
        'Batch',
      ]
        .map(csvEscape)
        .join(',');

      const rows = entries.map((e) =>
        [
          e.courseOffering.course.code,
          e.courseOffering.course.title,
          e.courseOffering.section,
          DAY_NAMES[e.dayOfWeek] ?? String(e.dayOfWeek),
          e.startTime,
          e.endTime,
          e.slotLabel ?? '',
          e.room.code,
          e.faculty.user.fullName,
          e.courseOffering.batchLabel ?? '',
        ]
          .map(csvEscape)
          .join(',')
      );

      const csvBody = [header, ...rows].join('\r\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="lms-nitt-timetable.csv"');
      res.status(200).send(csvBody);
      return;
    }

    // iCalendar (.ics)
    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//NIT Tiruchirappalli//LMS-NITT Timetable//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:LMS-NITT Timetable',
      'X-WR-TIMEZONE:Asia/Kolkata',
      'BEGIN:VTIMEZONE', 'TZID:Asia/Kolkata', 'BEGIN:STANDARD', 'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0530', 'TZOFFSETTO:+0530', 'TZNAME:IST', 'END:STANDARD', 'END:VTIMEZONE',
    ];

    for (const e of entries) {
      const firstDate = firstOccurrenceDate(e.draft.semester.startDate, e.dayOfWeek);
      const dtStart = formatIcsDateTime(firstDate, e.startTime);
      const dtEnd = formatIcsDateTime(firstDate, e.endTime);
      const until = formatIcsUntil(e.draft.semester.endDate);
      const byDay = ICS_DAY_CODES[e.dayOfWeek] ?? 'MO';

      lines.push(
        'BEGIN:VEVENT',
        `UID:${e.id}@lms.nitt.edu`,
        'SUMMARY:' + calendarText(`${e.courseOffering.course.code} - ${e.courseOffering.course.title} (Sec ${e.courseOffering.section})`),
        'LOCATION:' + calendarText(`${e.room.code} (${e.room.building})`),
        'DESCRIPTION:' + calendarText(`Faculty: ${e.faculty.user.fullName}${e.slotLabel ? ` | ${e.slotLabel}` : ''}`),
        `DTSTART;TZID=Asia/Kolkata:${dtStart}`,
        `DTEND;TZID=Asia/Kolkata:${dtEnd}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${until}`,
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="lms-nitt-timetable.ics"');
    res.status(200).send(lines.join('\r\n'));
  } catch (err) {
    next(err);
  }
});

export default router;
