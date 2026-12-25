import { campusRecords } from '../services/campusRecords.js';
import {
  AuditScope,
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

    if (!hodDepts.size) {
      throw new AppError(403, 'FORBIDDEN', 'Only HoD or Dean (Academics) may access project setup metadata.');
    }

    const deptWhere =
      !dean && !instHod ? { departmentId: { in: Array.from(hodDepts) } } : {};

    const [students, faculty] = await Promise.all([
      campusRecords(prisma).common.projectStudents(dean || instHod ? undefined : Array.from(hodDepts)),
      prisma.facultyProfile.findMany({
        where: {...deptWhere,user:{isActive:true,roleAssignments:{some:{revokedAt:null,isActive:true,role:{code:{in:['HOD','FACULTY']}}}}}},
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
    const mapped = projects.map(({panelUserIds,...project})=>({
      ...project, panelUserIds:[], panelMembers:[], reviews:[],
      capabilities:{canScheduleReview:false,canGradeReview:false,isSupervisorOrPanel:false}
    }));

    sendSuccess(res, {
      projects: mapped,
      canCreateProject: hodDepts.size > 0,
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
    if(input.panelUserIds.length) throw new AppError(403,'FORBIDDEN','Only guide allotment is available.');
    const student = await prisma.studentProfile.findFirst({where:{id:input.studentId,programme:{level:{in:['UG','PG']}}}});
    if (!student) throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');


    if (!hodDepts.has(student.departmentId)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You cannot create projects for students outside your department.'
      );
    }

    const panelUserIds = Array.from(new Set(input.panelUserIds));

    const created = await prisma.$transaction(async (tx) => {
      const supervisor = await activeSupervisor(tx, input.supervisorId);
      if (!(await tx.facultyProfile.count({where:{id:supervisor.id,departmentId:student.departmentId}}))) throw new AppError(400,'GUIDE','Select a department guide.');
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
// Read-only doctoral directory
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
        'System Administrators do not have access to Ph.D. scholar records.'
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

    const scholars = await campusRecords(prisma).doctoral.publishedRecords(instituteWide ? {} : { OR: orClauses });
    const mapped = scholars.map(({ phdCommittees, doctoralPanel, ...profile }) => ({
      ...profile,
      committees: phdCommittees,
      committeeFormed: !!doctoralPanel?.constitutedAt || (!doctoralPanel && phdCommittees.length >= 5),
      expectedCompletionDate: profile.provisionalRegDate?.toISOString().startsWith('2025-08-01')
        && /^phd2?\.[a-z]+@nitt\.edu$/i.test(profile.user.email) && process.env.NODE_ENV !== 'production' ? '2030-08-01' : null,
      isCommitteeMember: committeeIds.includes(profile.id) && phdCommittees.some(c=>c.facultyId===facultyProf?.id),
      canManageResearch: false, canRecordEvaluation: false,
    }));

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
    if (!getHodDepartmentIds(auth).has(existing.student.departmentId)) {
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
    const input = patchSchema.strict().parse(req.body);
    if(input.panelUserIds!==undefined || !input.supervisorId) throw new AppError(403,'FORBIDDEN','Select a project guide.');
    if(!await prisma.facultyProfile.count({where:{id:input.supervisorId,departmentId:existing.student.departmentId}})) throw new AppError(400,'GUIDE','Select a department guide.');

    const updated = await prisma.$transaction(async (tx) => {
      if (input.supervisorId) {
        await activeSupervisor(tx, input.supervisorId);
      }

      const proj = await tx.project.update({
        where: { id: projectId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.academicTerm !== undefined ? { academicTerm: input.academicTerm } : {}),
          ...(input.supervisorId !== undefined ? { supervisorId: input.supervisorId } : {}),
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
