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
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';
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
  return hasRole(auth, RoleCode.DEAN_ACADEMICS);
}

function isAdmin(auth: AuthContext): boolean {
  return hasRole(auth, RoleCode.ADMIN);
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

      const canScheduleReview =
        !isOwnStudentOnly &&
        (dean ||
          isDeptHod ||
          isSupervisor ||
          isPanelMember ||
          hasDelegation(
            auth,
            ['project:schedule_review', 'project_review.schedule'],
            proj.id,
            deptId,
            ScopeType.PROJECT_PANEL
          ));

      const canGradeReview =
        !isOwnStudentOnly &&
        (isSupervisor ||
          isPanelMember ||
          ((isDeptHod || dean) &&
            hasDelegation(
              auth,
              ['project:grade_review', 'project_review.grade'],
              proj.id,
              deptId,
              ScopeType.PROJECT_PANEL
            )));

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
    const [student, supervisor] = await Promise.all([
      prisma.studentProfile.findUnique({ where: { id: input.studentId } }),
      prisma.facultyProfile.findUnique({ where: { id: input.supervisorId } }),
    ]);

    if (!student) throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student profile not found.');
    if (!supervisor) throw new AppError(404, 'FACULTY_NOT_FOUND', 'Supervisor profile not found.');

    if (!dean && !isDeptHodFor(auth, student.departmentId)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You cannot create projects for students outside your department.'
      );
    }

    const panelUserIds = Array.from(new Set(input.panelUserIds));

    const created = await prisma.$transaction(async (tx) => {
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
      const allowed =
        !isAdmin(auth) &&
        (isDean(auth) ||
          isDeptHodFor(auth, deptId) ||
          (hasRole(auth, RoleCode.FACULTY) && (isSupervisor || isPanelMember)) ||
          hasDelegation(
            auth,
            ['project:schedule_review', 'project_review.schedule'],
            project.id,
            deptId,
            ScopeType.PROJECT_PANEL
          ));

      if (!allowed) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You are not authorized to schedule reviews for this project.'
        );
      }

      const maxRev = project.reviews.reduce((m, r) => Math.max(m, r.reviewNumber), 0);
      const reviewNumber = input.reviewNumber ?? maxRev + 1;

      const scheduled = await prisma.$transaction(async (tx) => {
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
      const hasGradeDelegation = hasDelegation(
        auth,
        ['project:grade_review', 'project_review.grade'],
        review.project.id,
        deptId,
        ScopeType.PROJECT_PANEL
      );

      const allowed =
        !isAdmin(auth) &&
        !hasRole(auth, RoleCode.STUDENT) &&
        (((isSupervisor || isPanelMember) && (hasRole(auth, RoleCode.FACULTY) || hasRole(auth, RoleCode.HOD))) || hasGradeDelegation);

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
    const auth = req.auth!;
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

    const instituteWide = dean || instHod;
    const orClauses: Prisma.StudentProfileWhereInput[] = [];
    if (!instituteWide) {
      if (hodDepts.size > 0) {
        orClauses.push({ departmentId: { in: Array.from(hodDepts) } });
      }
      if (facultyProf && hasRole(auth, RoleCode.FACULTY)) {
        orClauses.push({
          phdCommittees: { some: { facultyId: facultyProf.id } },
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
        programme: { select: { id: true, code: true, name: true, level: true } },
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
        phdEvaluations: {
          orderBy: { evaluationType: 'asc' },
          include: {
            recordedBy: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
    });

    const mapped = scholars.map((s) => {
      const isCommitteeMember = Boolean(
        facultyProf && auth.assignments.some(a => a.roleCode === RoleCode.FACULTY || a.roleCode === RoleCode.HOD) && s.phdCommittees.some((c) => c.facultyId === facultyProf.id)
      );
      const canRecordEvaluation = dean || isCommitteeMember;
      const isOwnScholarOnly =
        studentProf?.id === s.id && !dean && !isCommitteeMember && !isDeptHodFor(auth, s.departmentId);

      const evaluations = s.phdEvaluations.map((ev) => {
        if (isOwnScholarOnly && !ev.isPublished) {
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

/**
 * PUT /api/v1/phd/scholars/:studentId/evaluations/:evaluationType
 * STRICT Table D Committee Check:
 * - FACULTY: ONLY if PhdScholarCommittee record exists for (studentId, facultyProfile.id)
 * - HOD: ONLY if PhdScholarCommittee record exists for (studentId, hodFacultyProfile.id) (403 otherwise!)
 * - DEAN_ACADEMICS: Allowed ("As prescribed")
 * - STUDENT / ADMIN: 403
 */
phdRouter.put(
  '/scholars/:studentId/evaluations/:evaluationType',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const studentId = String(req.params.studentId);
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

      if (isAdmin(auth) && !isDean(auth) && !hasRole(auth, RoleCode.FACULTY)) {
        throw new AppError(403, 'FORBIDDEN', 'System Administrators cannot record Ph.D. evaluations.');
      }

      const scholar = await prisma.studentProfile.findUnique({
        where: { id: studentId },
        include: {
          programme: { select: { level: true } },
          phdCommittees: true,
        },
      });
      if (!scholar || scholar.programme.level !== ProgrammeLevel.PHD) {
        throw new AppError(404, 'PHD_SCHOLAR_NOT_FOUND', 'Ph.D. scholar not found.');
      }

      const dean = isDean(auth);
      const facultyProf = auth.user.facultyProfile;
      const isCommitteeMember = Boolean(
        facultyProf && auth.assignments.some(a => a.roleCode === RoleCode.FACULTY || a.roleCode === RoleCode.HOD) && scholar.phdCommittees.some((c) => c.facultyId === facultyProf.id)
      );

      if (!dean && !isCommitteeMember) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only assigned Ph.D. doctoral committee members or Dean (Academics) may record Ph.D. evaluation outcomes.'
        );
      }

      const saved = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM student_profiles WHERE id = ${scholar.id} FOR UPDATE`;
        const existing = await tx.phdEvaluation.findUnique({
          where: {
            studentId_evaluationType: {
              studentId: scholar.id,
              evaluationType,
            },
          },
        });
        if (existing?.isPublished) throw new AppError(409, 'EVALUATION_PUBLISHED', 'Published evaluations cannot be changed.');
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
