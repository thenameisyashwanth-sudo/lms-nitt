import {
  CorrectionStatus,
  Prisma,
  ProgrammeLevel,
  RoleCode,
  ScopeType,
  TimetableStatus,
} from '@prisma/client';
import { Request, Response, Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';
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
  if (auth.user.facultyProfile) {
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

router.get('/summary', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const perms = auth.permissionSet;

    const isDean = hasRole(auth, RoleCode.DEAN_ACADEMICS);
    const isAdmin = hasRole(auth, RoleCode.ADMIN);
    const instHod = hasInstituteHod(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const facultyProf = auth.user.facultyProfile;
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
    const jsDay = new Date().getDay();
    const todayDayNum = requestedDay ?? (jsDay === 0 ? 1 : jsDay);

    const [
      departmentsCount,
      programmesCount,
      coursesCount,
      offeringsCount,
      activeSemester,
      currentYear,
      usersCount,
      activeDelegationsCount,
      noticeBannerSetting,
      myEnrolments,
      myOfferings,
      myPhdCommittees,
      facultyOfferingIds,
    ] = await Promise.all([
      prisma.department.count({ where: { isActive: true } }),
      prisma.programme.count({ where: { isActive: true } }),
      prisma.course.count({ where: { isActive: true } }),
      prisma.courseOffering.count(),
      prisma.semester.findFirst({
        where: { isActive: true },
        include: { academicYear: { select: { label: true } } },
      }),
      prisma.academicYear.findFirst({ where: { isCurrent: true } }),
      perms.has('user:view') ? prisma.user.count({ where: { isActive: true } }) : Promise.resolve(null),
      perms.has('delegation:view')
        ? prisma.delegation.count({ where: { isRevoked: false } })
        : Promise.resolve(null),
      prisma.lmsSetting.findUnique({
        where: { key: 'academic_notice_banner' },
        select: { value: true },
      }),
      studentProf
        ? prisma.enrolment.findMany({
            where: { studentId: studentProf.id, isActive: true },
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
            where: { facultyId: facultyProf.id },
            include: {
              courseOffering: {
                include: {
                  course: { include: { department: { select: { code: true, name: true } } } },
                  semester: { select: { name: true } },
                  _count: { select: { enrolments: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
      facultyProf
        ? prisma.phdScholarCommittee.findMany({
            where: { facultyId: facultyProf.id },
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

    // 1. Scoped Mark Correction Requests count
    let activeCorrectionRequests: number | null = null;
    let totalCorrectionRequests: number | null = null;
    if (!isAdminOnly) {
      const corrOrClauses: Prisma.MarkCorrectionRequestWhereInput[] = [];
      if (!instituteWideAcademic) {
        if (hodDepts.size > 0) {
          corrOrClauses.push({
            studentMark: {
              component: {
                courseOffering: { course: { departmentId: { in: Array.from(hodDepts) } } },
              },
            },
          });
        }
        if (facultyOfferingIds.size > 0) {
          corrOrClauses.push({
            studentMark: {
              component: { courseOfferingId: { in: Array.from(facultyOfferingIds) } },
            },
          });
        }
        if (studentProf) {
          corrOrClauses.push({ studentMark: { studentId: studentProf.id } });
          corrOrClauses.push({ requestedById: auth.user.id });
        }
      }

      if (instituteWideAcademic || corrOrClauses.length > 0) {
        const baseCorrWhere: Prisma.MarkCorrectionRequestWhereInput = instituteWideAcademic
          ? {}
          : { OR: corrOrClauses };
        const [activeCount, totalCount] = await Promise.all([
          prisma.markCorrectionRequest.count({
            where: {
              ...baseCorrWhere,
              status: { in: [CorrectionStatus.REQUESTED, CorrectionStatus.HOD_REVIEWED] },
            },
          }),
          prisma.markCorrectionRequest.count({ where: baseCorrWhere }),
        ]);
        activeCorrectionRequests = activeCount;
        totalCorrectionRequests = totalCount;
      } else {
        activeCorrectionRequests = 0;
        totalCorrectionRequests = 0;
      }
    }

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

    // 4. Scoped Today's Schedule (Published timetable entries for todayDayNum)
    const instituteWideSchedule = instituteWideAcademic || isAdmin;
    const schedOrClauses: Prisma.TimetableEntryWhereInput[] = [];
    if (!instituteWideSchedule) {
      if (hodDepts.size > 0) {
        schedOrClauses.push({
          draft: { departmentId: { in: Array.from(hodDepts) } },
        });
      }
      if (facultyProf && hasRole(auth, RoleCode.FACULTY)) {
        schedOrClauses.push({ facultyId: facultyProf.id });
      }
      if (studentProf && hasRole(auth, RoleCode.STUDENT) && enrolledOfferingIds.length > 0) {
        schedOrClauses.push({ courseOfferingId: { in: enrolledOfferingIds } });
      }
    }

    const canQuerySchedule =
      perms.has('timetable:view_published') &&
      (instituteWideSchedule || schedOrClauses.length > 0);

    const todaysSchedule = canQuerySchedule
      ? await prisma.timetableEntry.findMany({
          where: {
            dayOfWeek: todayDayNum,
            draft: { status: TimetableStatus.PUBLISHED },
            ...(instituteWideSchedule ? {} : { OR: schedOrClauses }),
          },
          orderBy: [{ startTime: 'asc' }],
          select: {
            id: true,
            dayOfWeek: true,
            startTime: true,
            endTime: true,
            slotLabel: true,
            courseOffering: {
              select: {
                id: true,
                section: true,
                course: { select: { id: true, code: true, title: true } },
              },
            },
            faculty: {
              select: {
                id: true,
                user: { select: { id: true, fullName: true } },
              },
            },
            room: {
              select: { id: true, code: true, building: true },
            },
          },
        })
      : [];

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
        departments: departmentsCount,
        programmes: programmesCount,
        courses: coursesCount,
        courseOfferings: offeringsCount,
        activeUsers: usersCount,
        activeDelegations: activeDelegationsCount,
        activeCorrectionRequests,
        totalCorrectionRequests,
        activeProjects,
        phdScholarsInScope,
        todaysScheduleCount: todaysSchedule.length,
      },
      todaysSchedule,
      myEnrolments,
      myOfferings,
      myPhdCommittees,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
