import { panelSummary, registerPanelRoutes } from './doctoralPanel.js';
import {
  AuditScope,
  PhdEvaluationOutcome,
  PhdEvaluationType,
  Prisma,
  ProgrammeLevel,
  ProjectReviewStatus,
  RoleCode,
  ScopeType,
} from '@prisma/client';
import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { activeCommitteeIds, authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import { auditLog } from '../services/audit.service.js';
import { AuthContext } from '../types/express.d.js';

export const projectsRouter = Router();
export const phdRouter = Router();
registerPanelRoutes(phdRouter);

const createProjectSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(240),
  studentId: z.string().uuid(),
  supervisorId: z.string().uuid(),
  panelUserIds: z.array(z.string().uuid()).default([]),
  academicTerm: z.string().trim().min(2).max(60),
});

const scheduleReviewSchema = z.object({
  reviewNumber: z.coerce.number().int().min(1).max(20).optional(),
  scheduledAt: z.coerce.date(),
  venue: z.string().trim().min(2, 'Venue is required').max(150),
});

const gradeReviewSchema = z.object({
  marks: z.coerce.number().min(0).max(100),
  remarks: z.string().trim().min(2, 'Remarks are required').max(1000),
  publish: z.boolean().optional().default(false),
});

const upsertPhdEvalSchema = z.object({
  outcome: z.nativeEnum(PhdEvaluationOutcome),
  remarks: z.string().trim().max(1000).nullable().optional(),
  evaluationDate: z
    .union([z.string().trim(), z.coerce.date(), z.null()])
    .optional()
    .transform((v) => {
      if (v === undefined || v === null || v === '') return null;
      return v instanceof Date ? v : new Date(v);
    })
    .refine((d) => d === null || !Number.isNaN(d.getTime()), 'Invalid evaluationDate'),
  isPublished: z.boolean().default(false),
});

function hasRole(auth: AuthContext, roleCode: RoleCode): boolean {
  return auth.assignments.some((a) => a.roleCode === roleCode);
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

function isDeptHodFor(auth: AuthContext, departmentId: string): boolean {
  return hasInstituteHod(auth) || getHodDepartmentIds(auth).has(departmentId);
}

function hasDelegation(
  auth: AuthContext,
  permissionCodes: string[],
  scopeId: string | null,
  departmentId: string | null,
  scopeTypeMatch?: ScopeType
): boolean {
  const targets = new Set(permissionCodes.map(resolveCanonicalPermissionCode));
  return auth.delegations.some((d) => {
    const canonical = resolveCanonicalPermissionCode(d.permissionCode);
    if (!targets.has(canonical) && !permissionCodes.includes(d.permissionCode)) {
      return false;
    }
    if (d.scopeType === ScopeType.INSTITUTE) return true;
    if (departmentId && d.scopeType === ScopeType.DEPARTMENT && d.scopeId === departmentId) {
      return true;
    }
    if (
      scopeId &&
      (!scopeTypeMatch || d.scopeType === scopeTypeMatch) &&
      d.scopeId === scopeId
    ) {
      return true;
    }
    return false;
  });
}

async function activeSupervisor(tx: Prisma.TransactionClient, id: string) {
  const supervisor = await tx.facultyProfile.findFirst({
    where: { id, user: { isActive: true, roleAssignments: { some: {
      isActive: true, revokedAt: null, role: { code: { in: [RoleCode.FACULTY, RoleCode.HOD] } },
    } } } }, select: { id: true },
  });
  if (!supervisor) throw new AppError(404, 'FACULTY_NOT_FOUND', 'Active academic supervisor not found.');
  return supervisor;
}

function reviewAccess(auth: AuthContext, projectId: string, deptId: string, assigned: boolean) {
  const staff = !isAdmin(auth) && !hasRole(auth, RoleCode.STUDENT);
  const faculty = hasRole(auth, RoleCode.FACULTY);
  const authorizedHead = auth.activeAssignment ? isDeptHodFor(auth, deptId) : hasRole(auth, RoleCode.HOD);
  const delegated = (codes: string[]) => hasDelegation(auth, codes, projectId, deptId, ScopeType.PROJECT_PANEL);
  return {
    canScheduleReview: staff && (isDean(auth) || isDeptHodFor(auth, deptId) || (assigned && faculty)
      || delegated(['project:schedule_review', 'project_review.schedule'])),
    canGradeReview: staff && ((assigned && (faculty || authorizedHead))
      || delegated(['project:grade_review', 'project_review.grade'])),
  };
}

function isNonAdminAcademic(auth: AuthContext): boolean {
  return (
    isDean(auth) ||
    hasRole(auth, RoleCode.HOD) ||
    hasRole(auth, RoleCode.FACULTY) ||
    hasRole(auth, RoleCode.STUDENT)
  );
}

// ============================================================================
// PROJECT REVIEWS (/api/v1/projects/...)
// ============================================================================

const projectInclude = {
  student: {
    include: {
      user: { select: { id: true, fullName: true, email: true } },
      department: { select: { id: true, code: true, name: true } },
      programme: { select: { id: true, code: true, name: true, level: true } },
    },
  },
  supervisor: {
    include: {
      user: { select: { id: true, fullName: true, email: true } },
      department: { select: { id: true, code: true, name: true } },
    },
  },
  reviews: {
    orderBy: { reviewNumber: 'asc' },
    include: {
      scheduledBy: { select: { id: true, fullName: true } },
      gradedBy: { select: { id: true, fullName: true } },
    },
  },
} satisfies Prisma.ProjectInclude;

/**
 * GET /api/v1/projects/meta
 * Helper for Create Project modal (HOD & DEAN_ACADEMICS only)
 */
projectsRouter.get('/meta', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const dean = isDean(auth);
    const instHod = hasInstituteHod(auth);
    const hodDepts = getHodDepartmentIds(auth);

    if (!dean && !instHod && hodDepts.size === 0) {
      throw new AppError(403, 'FORBIDDEN', 'Only HoD or Dean (Academics) may access project setup metadata.');
    }

    const deptWhere =
      !dean && !instHod ? { departmentId: { in: Array.from(hodDepts) } } : {};

    const [students, faculty] = await Promise.all([
      prisma.studentProfile.findMany({
        where: deptWhere,
        orderBy: { rollNumber: 'asc' },
        include: {
          user: { select: { id: true, fullName: true, email: true } },
          department: { select: { id: true, code: true, name: true } },
          programme: { select: { id: true, code: true, name: true } },
        },
      }),
      prisma.facultyProfile.findMany({
        orderBy: { employeeCode: 'asc' },
        include: {
          user: { select: { id: true, fullName: true, email: true } },
          department: { select: { id: true, code: true, name: true } },
        },
      }),
    ]);

    sendSuccess(res, { students, faculty });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/projects
 */
projectsRouter.get('/', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (isAdmin(auth) && !isNonAdminAcademic(auth)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'System Administrators do not have access to student project reviews.'
      );
    }

    const dean = isDean(auth);
    const instHod = hasInstituteHod(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const facultyProf = auth.user.facultyProfile;
    const studentProf = auth.user.studentProfile;

    const instituteWide = dean || instHod;
    const orClauses: Prisma.ProjectWhereInput[] = [];
    if (!instituteWide) {
      if (hodDepts.size > 0) {
        orClauses.push({ student: { departmentId: { in: Array.from(hodDepts) } } });
      }
      if (facultyProf && hasRole(auth, RoleCode.FACULTY)) {
        orClauses.push({ supervisorId: facultyProf.id });
        orClauses.push({ panelUserIds: { has: auth.user.id } });
      }
      if (studentProf && hasRole(auth, RoleCode.STUDENT)) {
        orClauses.push({ studentId: studentProf.id });
      }

      if (orClauses.length === 0) {
        sendSuccess(res, { projects: [], canCreateProject: false });
        return;
      }
    }

    const projects = await prisma.project.findMany({
      where: instituteWide ? {} : { OR: orClauses },
      orderBy: { createdAt: 'desc' },
      include: projectInclude,
    });

    // Resolve all panel user details in a single query
    const allPanelUserIds = Array.from(
      new Set(projects.flatMap((p) => p.panelUserIds))
    );
    const panelUsers =
      allPanelUserIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: allPanelUserIds } },
            select: {
              id: true,
              fullName: true,
              email: true,
              facultyProfile: { select: { designation: true, employeeCode: true } },
            },
          })
        : [];
    const panelUserMap = new Map(panelUsers.map((u) => [u.id, u]));

    const mapped = projects.map((proj) => {
      const deptId = proj.student.departmentId;
      const isSupervisor = Boolean(facultyProf && proj.supervisorId === facultyProf.id);
      const isPanelMember = proj.panelUserIds.includes(auth.user.id);
      const isDeptHod = isDeptHodFor(auth, deptId);
      const isOwnStudentOnly =
        studentProf?.id === proj.studentId &&
        !dean &&
        !isDeptHod &&
        !isSupervisor &&
        !isPanelMember;

      const { canScheduleReview, canGradeReview } = reviewAccess(auth, proj.id, deptId, isSupervisor || isPanelMember);

      const reviews = proj.reviews.map((rev) => {
        if (isOwnStudentOnly && rev.status !== ProjectReviewStatus.PUBLISHED) {
          return {
            id: rev.id,
            projectId: rev.projectId,
            reviewNumber: rev.reviewNumber,
            scheduledAt: rev.scheduledAt,
            venue: rev.venue,
            status: rev.status,
            marks: null,
            remarks: null,
            gradedAt: null,
            scheduledBy: rev.scheduledBy,
            gradedBy: null,
          };
        }
        return {
          ...rev,
          marks: rev.marks !== null ? Number(rev.marks) : null,
        };
      });

      return {
        ...proj,
        panelMembers: proj.panelUserIds
          .map((uid) => panelUserMap.get(uid))
          .filter(Boolean),
        reviews,
        capabilities: {
          canScheduleReview,
          canGradeReview,
          isSupervisorOrPanel: isSupervisor || isPanelMember,
        },
      };
    });

    sendSuccess(res, {
      projects: mapped,
      canCreateProject: dean || instHod || hodDepts.size > 0,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/projects
 * Allowed for HOD (own department) and DEAN_ACADEMICS.
 */
projectsRouter.post('/', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const dean = isDean(auth);
    const instHod = hasInstituteHod(auth);
    const hodDepts = getHodDepartmentIds(auth);

    if (!dean && !instHod && hodDepts.size === 0) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Heads of Department or Dean (Academics) may register student projects.'
      );
    }

    const input = createProjectSchema.parse(req.body);
    const student = await prisma.studentProfile.findUnique({ where: { id: input.studentId } });
    if (!student) throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');


    if (!dean && !isDeptHodFor(auth, student.departmentId)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You cannot create projects for students outside your department.'
      );
    }

    const panelUserIds = Array.from(new Set(input.panelUserIds));

    const created = await prisma.$transaction(async (tx) => {
      const supervisor = await activeSupervisor(tx, input.supervisorId);
      const activePanel = await tx.user.count({ where: {
        id: { in: panelUserIds }, isActive: true,
        roleAssignments: { some: { isActive: true, revokedAt: null, role: { code: { in: [RoleCode.FACULTY, RoleCode.HOD] } } } },
      } });
      if (activePanel !== panelUserIds.length) throw new AppError(400, 'INVALID_PANEL', 'Select active academic staff for the review panel.');
      const proj = await tx.project.create({
        data: {
          title: input.title,
          studentId: student.id,
          supervisorId: supervisor.id,
          panelUserIds,
          academicTerm: input.academicTerm,
        },
        include: projectInclude,
      });

      await auditLog({
        action: 'CREATE_PROJECT',
        module: 'ASSESSMENT',
        auditScope: dean ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
        departmentId: student.departmentId,
        entityType: 'Project',
        entityId: proj.id,
        newValue: {
          title: proj.title,
          studentId: proj.studentId,
          supervisorId: proj.supervisorId,
          panelUserIds: proj.panelUserIds,
        },
        req,
        tx,
      });

      return proj;
    });

    sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/projects/:projectId/reviews
 */
projectsRouter.post(
  '/:projectId/reviews',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const projectId = String(req.params.projectId);
      const input = scheduleReviewSchema.parse(req.body);

      const project = await prisma.project.findUnique({
        where: { id: projectId },
        include: {
          student: { select: { userId: true, departmentId: true } },
          supervisor: { select: { userId: true } },
          reviews: { select: { reviewNumber: true } },
        },
      });
      if (!project) {
        throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found.');
      }

      const deptId = project.student.departmentId;
      const isSupervisor = project.supervisor.userId === auth.user.id;
      const isPanelMember = project.panelUserIds.includes(auth.user.id);
      const allowed = reviewAccess(auth, project.id, deptId, isSupervisor || isPanelMember).canScheduleReview;
      if (!allowed) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You are not authorized to schedule reviews for this project.'
        );
      }

      const scheduled = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM projects WHERE id = ${project.id} FOR UPDATE`;
        const agg = await tx.projectReview.aggregate({
          where: { projectId: project.id },
          _max: { reviewNumber: true },
        });
        const reviewNumber = input.reviewNumber ?? (agg._max.reviewNumber ?? 0) + 1;
        const rev = await tx.projectReview.create({
          data: {
            projectId: project.id,
            reviewNumber,
            scheduledAt: input.scheduledAt,
            venue: input.venue,
            status: ProjectReviewStatus.SCHEDULED,
            scheduledById: auth.user.id,
          },
          include: {
            scheduledBy: { select: { id: true, fullName: true } },
          },
        });

        await auditLog({
          action: 'SCHEDULE_PROJECT_REVIEW',
          module: 'ASSESSMENT',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: deptId,
          entityType: 'ProjectReview',
          entityId: rev.id,
          newValue: {
            projectId: project.id,
            reviewNumber: rev.reviewNumber,
            scheduledAt: rev.scheduledAt,
            venue: rev.venue,
          },
          req,
          tx,
        });

        const recipients = new Set<string>([
          project.student.userId,
          project.supervisor.userId,
          ...project.panelUserIds,
        ]);

        await tx.notification.createMany({
          data: Array.from(recipients).map((userId) => ({
            userId,
            title: `Project Review ${reviewNumber} Scheduled`,
            message: `${project.title} — Venue: ${input.venue} on ${input.scheduledAt.toLocaleDateString('en-IN')}.`,
            module: 'ASSESSMENT',
            entityType: 'ProjectReview',
            entityId: rev.id,
          })),
        });

        return rev;
      });

      sendSuccess(res, scheduled, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/projects/reviews/:reviewId/results
 */
projectsRouter.patch(
  '/reviews/:reviewId/results',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const reviewId = String(req.params.reviewId);
      const input = gradeReviewSchema.parse(req.body);

      const review = await prisma.projectReview.findUnique({
        where: { id: reviewId },
        include: {
          project: {
            include: {
              student: { select: { userId: true, departmentId: true } },
              supervisor: { select: { userId: true } },
            },
          },
        },
      });
      if (!review) {
        throw new AppError(404, 'PROJECT_REVIEW_NOT_FOUND', 'Project review not found.');
      }

      const deptId = review.project.student.departmentId;
      const isSupervisor = review.project.supervisor.userId === auth.user.id;
      const isPanelMember = review.project.panelUserIds.includes(auth.user.id);
      const allowed = reviewAccess(auth, review.project.id, deptId, isSupervisor || isPanelMember).canGradeReview;
      if (!allowed) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only assigned project supervisors, panel members, or formally delegated reviewers may enter review results.'
        );
      }

      const nextStatus = input.publish
        ? ProjectReviewStatus.PUBLISHED
        : ProjectReviewStatus.COMPLETED;

      const updated = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const open = await tx.projectReview.updateMany({
          where: { id: review.id, status: { not: ProjectReviewStatus.PUBLISHED } }, data: { status: nextStatus },
        });
        if (!open.count) throw new AppError(409, 'REVIEW_PUBLISHED', 'Published review results cannot be changed.');
        const nextRev = await tx.projectReview.update({
          where: { id: review.id },
          data: {
            marks: input.marks,
            remarks: input.remarks,
            status: nextStatus,
            gradedById: auth.user.id,
            gradedAt: now,
          },
          include: {
            scheduledBy: { select: { id: true, fullName: true } },
            gradedBy: { select: { id: true, fullName: true } },
          },
        });

        await auditLog({
          action: input.publish ? 'PUBLISH_PROJECT_REVIEW' : 'GRADE_PROJECT_REVIEW',
          module: 'ASSESSMENT',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: deptId,
          entityType: 'ProjectReview',
          entityId: nextRev.id,
          oldValue: {
            status: review.status,
            marks: review.marks !== null ? Number(review.marks) : null,
            remarks: review.remarks,
          },
          newValue: {
            status: nextRev.status,
            marks: Number(nextRev.marks),
            remarks: nextRev.remarks,
          },
          req,
          tx,
        });

        if (input.publish) {
          await tx.notification.create({
            data: {
              userId: review.project.student.userId,
              title: `Project Review ${review.reviewNumber} Results Published`,
              message: `${review.project.title}: ${input.marks} / 100 — ${input.remarks}`,
              module: 'ASSESSMENT',
              entityType: 'ProjectReview',
              entityId: nextRev.id,
            },
          });
        }

        return {
          ...nextRev,
          marks: nextRev.marks !== null ? Number(nextRev.marks) : null,
        };
      });

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// PH.D. EVALUATIONS & COMPREHENSIVE VIVA (/api/v1/phd/...)
// ============================================================================

/**
 * GET /api/v1/phd/scholars
 */
phdRouter.get('/scholars', authenticate, async (req: Request, res: Response, next) => {
  try {
    const caller = req.auth!;
    const assignmentId = req.query.assignmentId ?? caller.activeAssignment?.id;
    const selected = caller.assignments.find(a => a.id === assignmentId);
    if (assignmentId !== undefined && (!selected || (caller.activeAssignment && caller.activeAssignment.id !== assignmentId))) {
      throw new AppError(403, 'FORBIDDEN', 'This appointment is unavailable.');
    }
    // The role switcher narrows the list. Legacy callers retain the combined scope.
    const auth = selected ? { ...caller, assignments: [selected] } : caller;
    if (isAdmin(auth) && !isNonAdminAcademic(auth)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'System Administrators do not have access to Ph.D. scholar evaluation records.'
      );
    }

    const dean = isDean(auth);
    const instHod = hasInstituteHod(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const facultyProf = auth.user.facultyProfile;
    const studentProf = auth.user.studentProfile;

    const committeeView = selected?.scopeType === ScopeType.PHD_COMMITTEE;
    const committeeIds = activeCommitteeIds(committeeView ? auth : caller);
    const instituteWide = dean || instHod;
    const orClauses: Prisma.StudentProfileWhereInput[] = [];
    if (!instituteWide) {
      if (hodDepts.size > 0) {
        orClauses.push({ departmentId: { in: Array.from(hodDepts) } });
      }
      if (facultyProf && hasRole(auth, RoleCode.FACULTY)) {
        orClauses.push({
          id: { in: committeeIds },
          phdCommittees: {
            some: {
              facultyId: facultyProf.id,
              ...(selected && !committeeView ? { committeeRole: { in: ['GUIDE', 'CO_GUIDE'] } } : {}),
            },
          },
        });
      }
      if (studentProf && hasRole(auth, RoleCode.STUDENT)) {
        orClauses.push({ id: studentProf.id });
      }
      if (orClauses.length === 0) {
        sendSuccess(res, []);
        return;
      }
    }

    const scholars = await prisma.studentProfile.findMany({
      where: {
        programme: { level: ProgrammeLevel.PHD },
        ...(instituteWide ? {} : { OR: orClauses }),
      },
      orderBy: { rollNumber: 'asc' },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        department: { select: { id: true, code: true, name: true } },
        programme: { select: { id: true, code: true, name: true, level: true, durationYears: true } },
        doctoralPanel: true,
        phdCommittees: {
          orderBy: { committeeRole: 'asc' },
          include: {
            faculty: {
              include: {
                user: { select: { id: true, fullName: true, email: true } },
              },
            },
          },
        },
        prescribedCourses: { include: { course: { select: { code: true, title: true, credits: true } } }, orderBy: { createdAt: 'asc' } },
        progressReviews: { where: hasRole(auth, RoleCode.STUDENT) ? { isPublished: true } : {}, orderBy: { reviewDate: 'desc' } },
        phdEvaluations: {
          orderBy: { evaluationType: 'asc' },
          include: {
            recordedBy: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
    });

    const mapped = scholars.map((s) => {
      const isCommitteeMember = committeeIds.includes(s.id) &&
        s.phdCommittees.some(c => c.facultyId === facultyProf?.id);
      const canRecordEvaluation = dean || isCommitteeMember;

      const evaluations = s.phdEvaluations.map((ev) => {
        if (!canRecordEvaluation && !ev.isPublished) {
          return {
            id: ev.id,
            studentId: ev.studentId,
            evaluationType: ev.evaluationType,
            outcome: PhdEvaluationOutcome.PENDING,
            remarks: null,
            evaluationDate: null,
            isPublished: false,
            recordedBy: null,
            updatedAt: ev.updatedAt,
          };
        }
        return ev;
      });

      return {
        id: s.id,
        userId: s.userId,
        rollNumber: s.rollNumber,
        admissionYear: s.admissionYear,
        currentSemester: s.currentSemester,
        user: s.user,
        department: s.department,
        programme: s.programme,
        phdMode: s.phdMode, provisionalRegDate: s.provisionalRegDate,
        researchArea: s.researchArea, researchStage: s.researchStage,
        prescribedCourses: s.prescribedCourses,
        progressReviews: canRecordEvaluation ? s.progressReviews : s.progressReviews.filter(r => r.isPublished),
        courseworkSummary: courseworkSummary(s.prescribedCourses, s.phdMode),
        canManageResearch: dean || isCommitteeMember || isDeptHodFor(auth, s.departmentId),
        panel: panelSummary(s),
        committees: s.phdCommittees,
        evaluations,
        isCommitteeMember,
        canRecordEvaluation,
      };
    });

    sendSuccess(res, mapped);
  } catch (err) {
    next(err);
  }
});

projectsRouter.patch('/:projectId', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const projectId = String(req.params.projectId);
    const existing = await prisma.project.findUnique({
      where: { id: projectId },
      include: { student: { select: { departmentId: true } } },
    });
    if (!existing) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project record not found.');

    const dean = isDean(auth);
    if (!dean && !isDeptHodFor(auth, existing.student.departmentId)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only department HoD or Dean (Academics) may update project details and panels.'
      );
    }

    const patchSchema = createProjectSchema.pick({
      title: true,
      supervisorId: true,
      panelUserIds: true,
      academicTerm: true,
    }).partial();
    const input = patchSchema.parse(req.body);
    const nextPanelIds =
      input.panelUserIds !== undefined ? Array.from(new Set(input.panelUserIds)) : undefined;

    const updated = await prisma.$transaction(async (tx) => {
      if (input.supervisorId) {
        await activeSupervisor(tx, input.supervisorId);
      }
      if (nextPanelIds && nextPanelIds.length > 0) {
        const activePanel = await tx.user.count({
          where: {
            id: { in: nextPanelIds },
            isActive: true,
            roleAssignments: {
              some: {
                isActive: true,
                revokedAt: null,
                role: { code: { in: [RoleCode.FACULTY, RoleCode.HOD] } },
              },
            },
          },
        });
        if (activePanel !== nextPanelIds.length) {
          throw new AppError(400, 'INVALID_PANEL', 'Select active academic staff for the review panel.');
        }
      }

      const proj = await tx.project.update({
        where: { id: projectId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.academicTerm !== undefined ? { academicTerm: input.academicTerm } : {}),
          ...(input.supervisorId !== undefined ? { supervisorId: input.supervisorId } : {}),
          ...(nextPanelIds !== undefined ? { panelUserIds: nextPanelIds } : {}),
        },
        include: projectInclude,
      });

      await auditLog({
        action: 'UPDATE_PROJECT',
        module: 'PROJECTS',
        auditScope: dean ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
        departmentId: existing.student.departmentId,
        entityType: 'Project',
        entityId: proj.id,
        oldValue: {
          title: existing.title,
          supervisorId: existing.supervisorId,
          panelUserIds: existing.panelUserIds,
          academicTerm: existing.academicTerm,
        },
        newValue: {
          title: proj.title,
          supervisorId: proj.supervisorId,
          panelUserIds: proj.panelUserIds,
          academicTerm: proj.academicTerm,
        },
        req,
        tx,
      });
      return proj;
    });

    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

// Only pre-workflow committees with evaluation history allow Dean maintenance.
async function requireLegacyCommittee(tx: Prisma.TransactionClient, studentId: string) {
  if (await tx.doctoralPanel.findUnique({where:{studentId}}) ||
      !await tx.phdScholarCommittee.count({where:{studentId, committeeRole:{not:'GUIDE'}}}) ||
      !await tx.phdEvaluation.count({where:{studentId}})) {
    throw new AppError(409, 'PANEL_REQUIRED', 'Use the doctoral panel workflow for this scholar.');
  }
}

phdRouter.post('/scholars/:studentId/committee', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const studentId = String(req.params.studentId);
    const input = z
      .object({
        facultyId: z.string().uuid(),
        committeeRole: z.enum(['CHAIRPERSON', 'GUIDE', 'CO_GUIDE', 'SAME_DEPT_MEMBER', 'ALLIED_DEPT_MEMBER', 'EXTERNAL_MEMBER', 'CHAIR', 'MEMBER']),
      })
      .parse(req.body);

    const [scholar, faculty] = await Promise.all([
      prisma.studentProfile.findUnique({
        where: { id: studentId },
        include: { programme: { select: { level: true } } },
      }),
      prisma.facultyProfile.findUnique({
        where: { id: input.facultyId },
        include: { user: { select: { id: true, fullName: true, isActive: true } } },
      }),
    ]);

    if (!scholar || scholar.programme.level !== ProgrammeLevel.PHD) {
      throw new AppError(404, 'PHD_SCHOLAR_NOT_FOUND', 'Ph.D. scholar not found.');
    }
    if (!faculty || !faculty.user.isActive) {
      throw new AppError(404, 'FACULTY_NOT_FOUND', 'Active faculty member not found.');
    }

    const dean = isDean(auth);
    if (!dean) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the Dean (Academics) may manage doctoral committees.'
      );
    }

    const saved = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM student_profiles WHERE id = ${scholar.id} FOR UPDATE`;
      await requireLegacyCommittee(tx, studentId);
      const record = await tx.phdScholarCommittee.upsert({
        where: {
          studentId_facultyId: {
            studentId: scholar.id,
            facultyId: faculty.id,
          },
        },
        create: {
          studentId: scholar.id,
          facultyId: faculty.id,
          committeeRole: input.committeeRole,
        },
        update: { committeeRole: input.committeeRole },
        include: {
          faculty: {
            include: { user: { select: { id: true, fullName: true, email: true } } },
          },
        },
      });

      const facRole = await tx.role.findUnique({ where: { code: RoleCode.FACULTY } });
      if (facRole) {
        const existingRole = await tx.userRoleAssignment.findFirst({
          where: {
            userId: faculty.user.id,
            roleId: facRole.id,
            scopeType: ScopeType.PHD_COMMITTEE,
            scopeId: scholar.id,
            isActive: true,
            revokedAt: null,
          },
        });
        if (!existingRole) {
          await tx.userRoleAssignment.create({
            data: {
              userId: faculty.user.id,
              roleId: facRole.id,
              scopeType: ScopeType.PHD_COMMITTEE,
              scopeId: scholar.id,
            },
          });
        }
      }

      await auditLog({
        action: 'ASSIGN_PHD_COMMITTEE',
        module: 'PHD',
        auditScope: dean ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
        departmentId: scholar.departmentId,
        entityType: 'PhdScholarCommittee',
        entityId: record.id,
        newValue: {
          studentId: scholar.id,
          facultyId: faculty.id,
          committeeRole: input.committeeRole,
        },
        req,
        tx,
      });

      return record;
    });

    sendSuccess(res, saved, 201);
  } catch (err) {
    next(err);
  }
});

phdRouter.delete('/scholars/:studentId/committee/:committeeId', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const studentId = String(req.params.studentId);
    const committeeId = String(req.params.committeeId);

    const existing = await prisma.phdScholarCommittee.findFirst({
      where: { id: committeeId, studentId },
      include: {
        student: { select: { departmentId: true } },
        faculty: { select: { userId: true } },
      },
    });
    if (!existing) {
      throw new AppError(404, 'COMMITTEE_MEMBER_NOT_FOUND', 'Committee membership not found.');
    }

    const dean = isDean(auth);
    if (!dean) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the Dean (Academics) may remove committee members.'
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM student_profiles WHERE id = ${existing.studentId} FOR UPDATE`;
      await requireLegacyCommittee(tx, studentId);
      await tx.phdScholarCommittee.delete({ where: { id: existing.id } });
      await tx.userRoleAssignment.updateMany({
        where: {
          userId: existing.faculty.userId,
          scopeType: ScopeType.PHD_COMMITTEE,
          scopeId: existing.studentId,
          isActive: true,
          revokedAt: null,
        },
        data: { isActive: false, revokedAt: new Date() },
      });
      await auditLog({
        action: 'REMOVE_PHD_COMMITTEE',
        module: 'PHD',
        auditScope: dean ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
        departmentId: existing.student.departmentId,
        entityType: 'PhdScholarCommittee',
        entityId: existing.id,
        oldValue: {
          studentId: existing.studentId,
          facultyId: existing.facultyId,
          committeeRole: existing.committeeRole,
        },
        req,
        tx,
      });
    });

    sendSuccess(res, { removed: true });
  } catch (err) {
    next(err);
  }
});

phdRouter.put(
  '/scholars/:studentId/evaluations/:evaluationType',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const rawType = String(req.params.evaluationType);

      if (
        rawType !== PhdEvaluationType.FIRST_SEMESTER &&
        rawType !== PhdEvaluationType.COMPREHENSIVE_VIVA
      ) {
        throw new AppError(
          400,
          'INVALID_EVALUATION_TYPE',
          "evaluationType must be 'FIRST_SEMESTER' or 'COMPREHENSIVE_VIVA'."
        );
      }
      const evaluationType = rawType as PhdEvaluationType;
      const input = upsertPhdEvalSchema.parse(req.body);
      if (input.isPublished && input.outcome === PhdEvaluationOutcome.PENDING) {
        throw new AppError(400, 'OUTCOME_REQUIRED', 'Select a result before publishing.');
      }

      const dean = isDean(auth);
      const saved = await prisma.$transaction(async (tx) => {
        const scholar = await authorizedScholar(tx, req, 'review');
        const existing = await tx.phdEvaluation.findUnique({
          where: {
            studentId_evaluationType: {
              studentId: scholar.id,
              evaluationType,
            },
          },
        });
        if (existing?.isPublished && (existing.outcome !== PhdEvaluationOutcome.REVISED ||
          !input.isPublished || !['PASS', 'FAIL'].includes(input.outcome))) {
          throw new AppError(409, 'EVALUATION_PUBLISHED', 'Only a published revised evaluation can receive a final result.');
        }
        const upserted = await tx.phdEvaluation.upsert({
          where: {
            studentId_evaluationType: {
              studentId: scholar.id,
              evaluationType,
            },
          },
          create: {
            studentId: scholar.id,
            evaluationType,
            outcome: input.outcome,
            remarks: input.remarks ?? null,
            evaluationDate: input.evaluationDate ?? new Date(),
            recordedById: auth.user.id,
            isPublished: input.isPublished,
          },
          update: {
            outcome: input.outcome,
            remarks: input.remarks ?? null,
            evaluationDate: input.evaluationDate ?? existing?.evaluationDate ?? new Date(),
            recordedById: auth.user.id,
            isPublished: input.isPublished,
          },
          include: {
            recordedBy: { select: { id: true, fullName: true, email: true } },
          },
        });

        await auditLog({
          action: 'RECORD_PHD_EVALUATION',
          module: 'ASSESSMENT',
          auditScope: dean ? AuditScope.ACADEMIC_WORKFLOW : AuditScope.DEPARTMENT,
          departmentId: scholar.departmentId,
          entityType: 'PhdEvaluation',
          entityId: upserted.id,
          oldValue: existing
            ? {
                outcome: existing.outcome,
                remarks: existing.remarks,
                isPublished: existing.isPublished,
              }
            : null,
          newValue: {
            evaluationType: upserted.evaluationType,
            outcome: upserted.outcome,
            remarks: upserted.remarks,
            isPublished: upserted.isPublished,
          },
          req,
          tx,
        });

        if (input.isPublished) {
          await tx.notification.create({
            data: {
              userId: scholar.userId,
              title: `Ph.D. Evaluation Published — ${evaluationType === PhdEvaluationType.FIRST_SEMESTER ? 'First-Semester Evaluation' : 'Comprehensive Viva'}`,
              message: `Outcome: ${upserted.outcome}${upserted.remarks ? ` — ${upserted.remarks}` : ''}`,
              module: 'ASSESSMENT',
              entityType: 'PhdEvaluation',
              entityId: upserted.id,
            },
          });
        }

        return upserted;
      });

      sendSuccess(res, saved);
    } catch (err) {
      next(err);
    }
  }
);

const academicDate = z.union([z.string().date(), z.string().datetime({ offset: true })]).pipe(z.coerce.date());
const researchProfile = z.object({
  phdMode: z.enum(['FULL_TIME_HTRA','FULL_TIME_EXTERNAL','LATERAL','DIRECT','INTEGRATED','PART_TIME']).nullable(),
  provisionalRegDate: academicDate.nullable(),
  researchArea: z.string().trim().max(240).nullable(),
  researchStage: z.enum(['COURSEWORK','COMPREHENSIVE_EXAM','RESEARCH_SEMINARS','SYNOPSIS_THESIS','COMPLETED']).nullable(),
}).partial().strict();

const prescription = z.object({
  courseId: z.string().uuid(), isNptel: z.boolean().optional(),
  status: z.enum(['PRESCRIBED','COMPLETED']).optional(), grade: z.string().trim().max(12).nullable().optional(),
}).strict();
const progressReview = z.object({
  semesterLabel: z.string().trim().min(1).max(60),
  reviewType: z.enum(['PROGRESS_REPORT','SEMINAR_1','SEMINAR_2']),
  outcome: z.enum(['SATISFACTORY','NEEDS_IMPROVEMENT','COMPLETED']),
  topicTitle: z.string().trim().max(240).nullable().optional(),
  remarks: z.string().trim().max(4000).nullable().optional(),
  reviewDate: academicDate, isPublished: z.boolean().optional(),
}).strict();

// P.14 distinguishes admission routes from funding and attendance modes.
// A completed prescription alone does not establish degree credit or official CGPA.
function courseworkSummary(entries: { status: string }[], mode: string | null) {
  const requiredCount = mode === 'LATERAL' ? 4 : mode === 'INTEGRATED' ? 0 : null;
  return {
    requiredCount,
    prescribedCount: entries.length,
    completedCount: entries.filter(entry => entry.status === 'COMPLETED').length,
    minimumCgpa: 8,
    cgpaEligible: null,
  };
}

async function authorizedScholar(tx: Prisma.TransactionClient, req: Request, operation: 'manage' | 'review') {
  const auth = req.auth!;
  const id = z.string().uuid().parse(req.params.studentId);
  const denied = () => new AppError(403, 'FORBIDDEN', 'You cannot update this scholar record.');
  const permitted: Prisma.UserRoleAssignmentWhereInput[] = [
    { role: { code: RoleCode.DEAN_ACADEMICS }, scopeType: ScopeType.INSTITUTE },
    { role: { code: RoleCode.FACULTY }, scopeType: ScopeType.PHD_COMMITTEE, scopeId: id,
      user: { facultyProfile: { phdCommittees: { some: { studentId: id } } } } },
  ];
  if (operation === 'manage') permitted.push({
    role: { code: RoleCode.HOD }, scopeType: { in: [ScopeType.INSTITUTE, ScopeType.DEPARTMENT] },
  });
  const authority = () => tx.userRoleAssignment.findMany({
    where: { userId: auth.user.id, user: { isActive: true }, isActive: true, revokedAt: null,
      id: { in: auth.assignments.map(a => a.id) }, OR: permitted },
    select: { scopeType: true, scopeId: true },
  });
  // Department heads may only lock rows in their own departments.
  const departmentIds = (rows: Awaited<ReturnType<typeof authority>>) =>
    rows.flatMap(g => g.scopeType === ScopeType.DEPARTMENT && g.scopeId ? [g.scopeId] : []);
  let grants = await authority();
  if (!grants.length) throw denied();
  if (req.method !== 'GET') {
    const departments = departmentIds(grants);
    if (grants.every(g => g.scopeType === ScopeType.DEPARTMENT)) {
      if (!departments.length) throw denied();
      await tx.$queryRaw`SELECT id FROM student_profiles WHERE id = ${id}
        AND department_id IN (${Prisma.join(departments)}) FOR UPDATE`;
    } else {
      await tx.$queryRaw`SELECT id FROM student_profiles WHERE id = ${id} FOR UPDATE`;
    }
    // A concurrent committee revocation may have completed while we waited.
    grants = await authority();
    if (!grants.length) throw denied();
  }
  const departmentOnly = grants.every(g => g.scopeType === ScopeType.DEPARTMENT);
  const scholar = await tx.studentProfile.findFirst({
    where: { id, programme: { level: 'PHD' },
      ...(departmentOnly && { departmentId: { in: departmentIds(grants) } }) },
    select: { id: true, userId: true, departmentId: true, phdMode: true,
      provisionalRegDate: true, researchArea: true, researchStage: true },
  });
  if (!scholar) {
    if (departmentOnly) throw denied();
    throw new AppError(404, 'SCHOLAR_NOT_FOUND', 'Scholar not found.');
  }
  return scholar;
}

// A committee member can search course metadata without gaining access to offerings.
phdRouter.get('/scholars/:studentId/courses', authenticate, async (req, res, next) => {
  try {
    const search = z.string().trim().max(160).parse(req.query.search ?? '');
    const courses = await prisma.$transaction(async tx => {
      const scholar = await authorizedScholar(tx, req, 'manage');
      return tx.course.findMany({
        where: {
          isActive: true,
          prescribedCourses: { none: { studentId: scholar.id } },
          OR: [
            { code: { contains: search, mode: 'insensitive' } },
            { title: { contains: search, mode: 'insensitive' } },
          ],
        },
        select: { id: true, code: true, title: true, credits: true },
        orderBy: { code: 'asc' },
        take: 25,
      });
    });
    sendSuccess(res, courses);
  } catch (err) { next(err); }
});

function recordScholarChange(tx: Prisma.TransactionClient, req: Request, departmentId: string,
  entityType: string, entityId: string, action: string, oldValue: unknown, newValue: unknown) {
  return auditLog({tx, req, departmentId, entityType, entityId, action, oldValue, newValue, module:'ASSESSMENT',
    auditScope: AuditScope.ACADEMIC_WORKFLOW});
}

phdRouter.patch('/scholars/:studentId/profile', authenticate, async (req,res,next) => {
  try {
    const profile = await prisma.$transaction(async tx => {
      const scholar = await authorizedScholar(tx, req, 'manage');
      const data = researchProfile.parse(req.body);
      if (!Object.keys(data).length) throw new AppError(400, 'EMPTY_UPDATE', 'Choose a profile field to update.');
      const updated = await tx.studentProfile.update({where:{id:scholar.id},data});
      await recordScholarChange(tx,req,scholar.departmentId,'StudentProfile',scholar.id,'UPDATE_RESEARCH_PROFILE',
        Object.fromEntries(Object.entries(scholar).filter(([key]) => Object.hasOwn(data, key))), data);
      return updated;
    });
    sendSuccess(res,profile);
  } catch (err) { next(err); }
});

async function changePrescription(req: Request,res: Response,next: NextFunction) {
  try {
    const result = await prisma.$transaction(async tx => {
      const scholar = await authorizedScholar(tx, req, 'manage');
      const studentId = scholar.id;
      const existing = req.method === 'POST' ? null : await tx.phdPrescribedCourse.findFirst({
        where: {studentId,id:z.string().uuid().parse(req.params.courseEntryId)}});
      if (req.method !== 'POST' && !existing) throw new AppError(404, 'ENTRY_NOT_FOUND', 'Prescribed course not found.');
      let entry;
      if (req.method === 'DELETE' && existing) {
        entry = await tx.phdPrescribedCourse.delete({where:{id:existing.id}});
      } else {
        const { courseId, ...data } = existing
          ? { courseId: existing.courseId, ...prescription.omit({ courseId: true }).parse(req.body) }
          : prescription.parse(req.body);
        if (existing && !Object.keys(data).length) throw new AppError(400, 'EMPTY_UPDATE', 'Choose a course field to update.');
        if (!existing) {
          const course = await tx.course.findFirst({ where: { id: courseId, isActive: true }, select: { id: true } });
          if (!course) throw new AppError(404, 'COURSE_NOT_FOUND', 'Active course not found.');
        }
        if (data.isNptel && !existing?.isNptel) {
          const count = await tx.phdPrescribedCourse.count({ where: { studentId, isNptel: true } });
          if (count >= 2) throw new AppError(409, 'NPTEL_LIMIT', 'A scholar may take up to two NPTEL courses.');
        }
        if ((data.status ?? existing?.status) !== 'COMPLETED') data.grade = null;
        entry = existing
          ? await tx.phdPrescribedCourse.update({ where: { id: existing.id }, data })
          : await tx.phdPrescribedCourse.create({ data: { ...data, courseId, studentId } });
      }
      const action = existing ? (req.method === 'DELETE' ? 'REMOVE_PHD_COURSE' : 'UPDATE_PHD_COURSE') : 'PRESCRIBE_PHD_COURSE';
      await recordScholarChange(tx, req, scholar.departmentId, 'PhdPrescribedCourse', entry.id, action, existing, req.method === 'DELETE' ? null : entry);
      const courses = await tx.phdPrescribedCourse.findMany({ where: { studentId }, select: { status: true } });
      return { ...entry, ...courseworkSummary(courses, scholar.phdMode) };
    });
    sendSuccess(res,result,req.method === 'POST' ? 201 : 200);
  } catch(err) {next(err);}
}
const coursesPath = '/scholars/:studentId/prescribed-courses';
phdRouter.post(coursesPath,authenticate,changePrescription);
phdRouter.patch(coursesPath+'/:courseEntryId',authenticate,changePrescription);
phdRouter.delete(coursesPath+'/:courseEntryId',authenticate,changePrescription);

async function changeProgress(req: Request,res: Response,next: NextFunction) {
  try {
    const result = await prisma.$transaction(async tx => {
      const scholar = await authorizedScholar(tx, req, 'review');
      const staff = {recordedById:req.auth!.user.id};
      const existing = req.method === 'PATCH' ? await tx.phdProgressReview.findFirst({
        where:{id:z.string().uuid().parse(req.params.reviewId),studentId:scholar.id}}) : null;
      if (req.method === 'PATCH' && !existing) throw new AppError(404, 'REVIEW_NOT_FOUND', 'Progress review not found.');
      if (existing?.isPublished) throw new AppError(409,'PUBLISHED','Published reviews are final.');
      const changes = existing ? progressReview.partial().parse(req.body) : null;
      if (changes && !Object.keys(changes).length) throw new AppError(400, 'EMPTY_UPDATE', 'Choose a review field to update.');
      const record = existing ? await tx.phdProgressReview.update({where:{id:existing.id},data:{...changes,...staff}})
        : await tx.phdProgressReview.create({data:{...progressReview.parse(req.body),studentId:scholar.id,...staff}});
      await recordScholarChange(tx,req,scholar.departmentId,'PhdProgressReview',record.id,'RECORD_PHD_PROGRESS',
        existing && { reviewType: existing.reviewType, isPublished: existing.isPublished },
        { reviewType: record.reviewType, isPublished: record.isPublished });
      if (record.isPublished) await tx.notification.create({data:{userId:scholar.userId,title:'Doctoral review published',
        message: 'Your doctoral committee review is available in Projects & Ph.D.',module:'ASSESSMENT',entityType:'PhdProgressReview',entityId:record.id}});
      return record;
    });
    sendSuccess(res,result,req.method === 'POST' ? 201 : 200);
  } catch(err) {next(err);}
}
const reviewsPath = '/scholars/:studentId/progress-reviews';
phdRouter.post(reviewsPath,authenticate,changeProgress);
phdRouter.patch(reviewsPath+'/:reviewId',authenticate,changeProgress);
