import { campusRecords } from '../services/campusRecords.js';
import { csvEscape } from '../lib/csv.js';
import {
  AuditScope,
  Prisma,
  RoleCode,
  ScopeType,
  TimetableStatus,
} from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';

import { auditLog } from '../services/audit.service.js';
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

function teachingOfferingId(auth: AuthContext) {
  const selected = auth.activeAssignment;
  return selected?.scopeType === ScopeType.COURSE_OFFERING ? selected.scopeId! : undefined;
}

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

// Legacy offerings may have a degree label before the first enrolment.
function batchDegree(label?: string | null) {
  return label?.match(/^(B\.?Tech|M\.?Tech|B\.?Arch|Ph\.?D)\b/i)?.[1].replace(/\./g,'').toUpperCase();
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
        courseOfferingId: teachingOfferingId(auth),
      });
    }
    if (auth.user.studentProfile && hasRole(auth, RoleCode.STUDENT)) {
      const enrolments = await campusRecords(prisma).common.enrolledOfferings(auth.user.studentProfile.id);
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

  const entries = await campusRecords(prisma).timetable.entries.findMany({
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

    const courseOfferingId = teachingOfferingId(auth);
    const offeringScope: Prisma.CourseOfferingWhereInput = deanOrAdmin ? {} : { OR: [
      { course: { departmentId: { in: [...hodDepts] } } },
      ...(auth.user.studentProfile ? [{ enrolments: { some: { studentId: auth.user.studentProfile.id, isActive: true } } }] : []),
      ...(auth.user.facultyProfile ? [{ id: courseOfferingId, facultyAssignments: { some: { facultyId: auth.user.facultyProfile.id } } }] : []),
      { id: { in: auth.assignments.filter(a => a.scopeType === ScopeType.COURSE_OFFERING && a.permissions.includes('timetable:view_published')).map(a => a.scopeId!).filter(Boolean) } },
    ] };
      const [semesters, departments, courseOfferings] =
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
                        entries: { some: { courseOfferingId, facultyId: auth.user.facultyProfile.id } } } } }]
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
      ]);

    const programmes = deanOrAdmin || hodDepts.size ? await prisma.programme.findMany({
      where:{isActive:true,departmentId:{in:departments.map(d=>d.id)}},
      select:{id:true,code:true,name:true,departmentId:true},orderBy:{code:'asc'},
    }) : [];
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
      slots: NITT_STANDARD_SLOTS,
    });
  } catch (err) {
    next(err);
  }
});

router.use(['/rooms','/drafts','/change-requests'], authenticate, (_req,res)=>{res.sendStatus(403);});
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
