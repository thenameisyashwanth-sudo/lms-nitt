import { dashboardSchedule } from './oneDay.js';
import { dateIST } from './calendarData.js';
import {
  ChangeRequestStatus,
  CorrectionStatus,
  MarkStatus,
  MaterialStatus,
  Prisma,
  ProgrammeLevel,
  RoleCode,
  ScopeType,
  TimetableStatus,
} from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { activeCommitteeIds, authenticate } from '../middleware/auth.middleware.js';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import { AuthContext } from '../types/express.d.js';

const router = Router();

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

async function getFacultyAssignedOfferingIds(auth: AuthContext): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const a of auth.assignments) {
    if (
      a.roleCode === RoleCode.FACULTY &&
      a.scopeType === ScopeType.COURSE_OFFERING &&
      a.scopeId
    ) {
      ids.add(a.scopeId);
    }
  }
  if (auth.user.facultyProfile && auth.activeAssignment?.scopeType !== ScopeType.COURSE_OFFERING) {
    const dbAssignments = await prisma.facultyCourseAssignment.findMany({
      where: { facultyId: auth.user.facultyProfile.id },
      select: { courseOfferingId: true },
    });
    for (const r of dbAssignments) {
      ids.add(r.courseOfferingId);
    }
  }
  for (const d of auth.delegations) {
    const canonical = resolveCanonicalPermissionCode(d.permissionCode);
    if (
      d.scopeType === ScopeType.COURSE_OFFERING &&
      d.scopeId &&
      (canonical.startsWith('marks:') || canonical.startsWith('assessment:'))
    ) {
      ids.add(d.scopeId);
    }
  }
  return ids;
}

function getIstWeekdayNum(): { dayNum: number; isSunday: boolean } {
  const shortDay = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
  }).format(new Date());
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const d = map[shortDay] ?? new Date().getDay();
  return { dayNum: d === 0 ? 1 : d, isSunday: d === 0 };
}

router.get('/summary', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const perms = auth.permissionSet;

    const isDean = auth.assignments.some(
      (a) => a.roleCode === RoleCode.DEAN_ACADEMICS && a.scopeType === ScopeType.INSTITUTE
    );
    const isAdmin = auth.assignments.some(
      (a) => a.roleCode === RoleCode.ADMIN && a.scopeType === ScopeType.INSTITUTE
    );
    const instHod = hasInstituteHod(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const facultyProf = auth.user.facultyProfile;
    const courseOfferingId = auth.activeAssignment?.scopeType === ScopeType.COURSE_OFFERING
      ? auth.activeAssignment.scopeId! : undefined;
    const studentProf = auth.user.studentProfile;

    const isAcademicActor =
      isDean ||
      instHod ||
      hodDepts.size > 0 ||
      hasRole(auth, RoleCode.FACULTY) ||
      hasRole(auth, RoleCode.STUDENT) ||
      Boolean(studentProf);
    const isAdminOnly = isAdmin && !isAcademicActor;
    const instituteWideAcademic = isDean || instHod;

    const requestedDay =
      typeof req.query.dayOfWeek === 'string' && /^[1-6]$/.test(req.query.dayOfWeek)
        ? Number(req.query.dayOfWeek)
        : null;
    const istToday = getIstWeekdayNum();
    const currentDay = istToday.isSunday ? 7 : istToday.dayNum;
    const todayDayNum = requestedDay ?? currentDay;
    const scheduleDate = new Date(dateIST(new Date()));
    scheduleDate.setUTCDate(scheduleDate.getUTCDate() + todayDayNum - currentDay);

    const hodDeptArray = Array.from(hodDepts);
    const deptFilter = !instituteWideAcademic && hodDeptArray.length > 0 ? { id: { in: hodDeptArray } } : { isActive: true };
    const deptRelFilter = !instituteWideAcademic && hodDeptArray.length > 0 ? { departmentId: { in: hodDeptArray } } : {};

    const activeSemester = await prisma.semester.findFirst({
      where: { isActive: true },
      include: { academicYear: { select: { label: true } } },
    });
    const activeSemesterFilter = activeSemester ? { semesterId: activeSemester.id } : {};

    const [
      departmentsCount,
      programmesCount,
      coursesCount,
      offeringsCount,
      currentYear,
      usersCount,
      activeDelegationsCount,
      noticeBannerSetting,
      myEnrolments,
      myOfferings,
      myPhdCommittees,
      facultyOfferingIds,
    ] = await Promise.all([
      perms.has('department:view') ? prisma.department.count({ where: deptFilter }) : undefined,
      perms.has('department:view') ? prisma.programme.count({ where: { isActive: true, ...deptRelFilter } }) : undefined,
      perms.has('course:view') ? prisma.course.count({ where: { isActive: true, ...deptRelFilter } }) : undefined,
      perms.has('course:view') ? prisma.courseOffering.count({
        where: !instituteWideAcademic && hodDeptArray.length > 0 ? { course: { departmentId: { in: hodDeptArray } } } : {},
      }) : undefined,
      prisma.academicYear.findFirst({ where: { isCurrent: true } }),
      perms.has('user:view') ? prisma.user.count({ where: { isActive: true } }) : Promise.resolve(null),
      perms.has('delegation:view')
        ? prisma.delegation.count({
            where: { isRevoked: false, OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }] },
          })
        : Promise.resolve(null),
      prisma.lmsSetting.findUnique({
        where: { key: 'academic_notice_banner' },
        select: { value: true },
      }),
      studentProf
        ? prisma.enrolment.findMany({
            where: {
              studentId: studentProf.id,
              isActive: true,
              courseOffering: activeSemesterFilter,
            },
            include: {
              courseOffering: {
                include: {
                  course: { include: { department: { select: { code: true, name: true } } } },
                  semester: { select: { name: true } },
                  facultyAssignments: {
                    include: {
                      faculty: { include: { user: { select: { fullName: true } } } },
                    },
                  },
                },
              },
            },
          })
        : Promise.resolve([]),
      facultyProf
        ? prisma.facultyCourseAssignment.findMany({
            where: {
              facultyId: facultyProf.id,
              courseOfferingId,
              courseOffering: activeSemesterFilter,
            },
            include: {
              courseOffering: {
                include: {
                  course: { include: { department: { select: { code: true, name: true } } } },
                  semester: { select: { name: true } },
                  _count: { select: { enrolments: { where: { isActive: true } } } },
                },
              },
            },
          })
        : Promise.resolve([]),
      facultyProf
        ? prisma.phdScholarCommittee.findMany({
            where: { facultyId: facultyProf.id, studentId: { in: activeCommitteeIds(auth) } },
            include: {
              student: {
                include: {
                  user: { select: { fullName: true, email: true } },
                  programme: { select: { code: true, name: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
      isAcademicActor ? getFacultyAssignedOfferingIds(auth) : Promise.resolve(new Set<string>()),
    ]);

    const enrolledOfferingIds = myEnrolments.map((e) => e.courseOfferingId);


    // 2. Scoped Active Projects count
    let activeProjects: number | null = null;
    if (!isAdminOnly) {
      const projOrClauses: Prisma.ProjectWhereInput[] = [];
      if (!instituteWideAcademic) {
        if (hodDepts.size > 0) {
          projOrClauses.push({ student: { departmentId: { in: Array.from(hodDepts) } } });
        }
        if (facultyProf && hasRole(auth, RoleCode.FACULTY)) {
          projOrClauses.push({ supervisorId: facultyProf.id });
          projOrClauses.push({ panelUserIds: { has: auth.user.id } });
        }
        if (studentProf && hasRole(auth, RoleCode.STUDENT)) {
          projOrClauses.push({ studentId: studentProf.id });
        }
      }

      if (instituteWideAcademic || projOrClauses.length > 0) {
        activeProjects = await prisma.project.count({
          where: instituteWideAcademic ? {} : { OR: projOrClauses },
        });
      } else {
        activeProjects = 0;
      }
    }

    // 3. Scoped Ph.D. Scholars count
    let phdScholarsInScope: number | null = null;
    if (!isAdminOnly) {
      const phdOrClauses: Prisma.StudentProfileWhereInput[] = [];
      if (!instituteWideAcademic) {
        if (hodDepts.size > 0) {
          phdOrClauses.push({ departmentId: { in: Array.from(hodDepts) } });
        }
        if (facultyProf && hasRole(auth, RoleCode.FACULTY)) {
          phdOrClauses.push({
            id: { in: activeCommitteeIds(auth) },
            phdCommittees: { some: { facultyId: facultyProf.id } },
          });
        }
        if (studentProf && hasRole(auth, RoleCode.STUDENT)) {
          phdOrClauses.push({ id: studentProf.id });
        }
      }

      if (instituteWideAcademic || phdOrClauses.length > 0) {
        phdScholarsInScope = await prisma.studentProfile.count({
          where: {
            programme: { level: ProgrammeLevel.PHD },
            ...(instituteWideAcademic ? {} : { OR: phdOrClauses }),
          },
        });
      } else {
        phdScholarsInScope = 0;
      }
    }

    const appointment = auth.activeAssignment ?? auth.assignments.find(a => a.roleCode === 'HOD') ?? auth.assignments[0];
    const canQuerySchedule = !isAdminOnly && perms.has('timetable:view_published') &&
      appointment && !['PHD_COMMITTEE','PROJECT_PANEL'].includes(appointment.scopeType) &&
      ((appointment.roleCode === 'FACULTY' && facultyProf) || (appointment.roleCode === 'STUDENT' && studentProf));
    const todaysSchedule = canQuerySchedule
      ? await dashboardSchedule(auth, scheduleDate.toISOString().slice(0,10))
      : [];

    // 5. Timetable Governance Summary for HoD & Dean (Academics)
    let timetableGovernance: {
      publishedTimetables: number;
    } | null = null;

    if (!isAdminOnly && (instituteWideAcademic || hodDeptArray.length > 0)) {
      const govWhere: Prisma.TimetableDraftWhereInput = instituteWideAcademic
        ? {}
        : { departmentId: { in: hodDeptArray } };
      timetableGovernance = { publishedTimetables: await prisma.timetableDraft.count({where:{...govWhere,status:TimetableStatus.PUBLISHED}}) };
    }

    // 6. Role-specific KPI summaries (Faculty, Student, Admin Technical)
    let facultySummary: {
      assignedCoursesCount: number;
      enrolledStudentsCount: number;
    } | null = null;

    if (!isAdminOnly && facultyProf && hasRole(auth, RoleCode.FACULTY)) {
      const enrolledStudentsCount = myOfferings.reduce(
        (sum, item) => sum + item.courseOffering._count.enrolments,
        0
      );
      facultySummary = {
        assignedCoursesCount: myOfferings.length,
        enrolledStudentsCount,
      };
    }


    let studentSummary: {
      enrolledCoursesCount: number;
      availableMaterialsCount: number;
    } | null = null;

    if (!isAdminOnly && studentProf && hasRole(auth, RoleCode.STUDENT)) {
      const availableMaterialsCount = await (
        enrolledOfferingIds.length > 0
          ? prisma.learningMaterial.count({
              where: {
                courseOfferingId: { in: enrolledOfferingIds },
                status: MaterialStatus.PUBLISHED,
              },
            })
          : Promise.resolve(0));
      studentSummary = {
        enrolledCoursesCount: myEnrolments.length,
        availableMaterialsCount,
      };
    }

    let systemSummary: {
      totalMaterials: number;
      storageUsedMb: number;
      totalAuditEvents: number;
    } | null = null;

    if (isAdmin) {
      const [totalMaterials, versionSizes, totalAuditEvents] = await Promise.all([
        prisma.learningMaterial.count(),
        prisma.materialVersion.aggregate({ _sum: { fileSizeBytes: true } }),
        prisma.auditLog.count(),
      ]);
      systemSummary = {
        totalMaterials,
        storageUsedMb: Number(((versionSizes._sum.fileSizeBytes ?? 0) / (1024 * 1024)).toFixed(2)),
        totalAuditEvents,
      };
    }

    sendSuccess(res, {
      academicContext: {
        currentAcademicYear: currentYear?.label ?? '2026-27',
        activeSemester: activeSemester
          ? `${activeSemester.name} (${activeSemester.academicYear.label})`
          : 'Not configured',
        academicNoticeBanner:
          typeof noticeBannerSetting?.value === 'string' && noticeBannerSetting.value.trim()
            ? noticeBannerSetting.value.trim()
            : null,
        todayDayOfWeek: todayDayNum,
      },
      counts: {
        ...(perms.has('department:view') && { departments: departmentsCount, programmes: programmesCount }),
        ...(perms.has('course:view') && { courses: coursesCount, courseOfferings: offeringsCount }),
        activeUsers: usersCount,
        activeDelegations: activeDelegationsCount,
        activeProjects,
        phdScholarsInScope,
        todaysScheduleCount: todaysSchedule.length,
      },
      timetableGovernance,
      facultySummary,
      studentSummary,
      systemSummary,
      todaysSchedule,
      myEnrolments: isAdminOnly ? [] : myEnrolments,
      myOfferings: isAdminOnly ? [] : myOfferings,
      myPhdCommittees: isAdminOnly ? [] : myPhdCommittees,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
