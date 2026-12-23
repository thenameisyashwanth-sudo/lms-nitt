import { csvEscape } from '../lib/csv.js';
import {
  AuditScope,
  CorrectionStatus,
  MarkStatus,
  Prisma,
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

const router = Router();

const rulesJsonSchema = z
  .object({
    maxWeightageSum: z.literal(100).default(100),
    passThreshold: z.number().min(0).max(100),
    lockPolicy: z.string().trim().min(2).max(300).optional(),
    components: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(100),
          weightage: z.number().positive().max(100),
        })
      )
      .optional(),
  })
  .refine(
    (r) => {
      if (!r.components || r.components.length === 0) return true;
      const sum = r.components.reduce((acc, c) => acc + c.weightage, 0);
      return Math.abs(sum - 100) < 0.001;
    },
    { message: 'Template component weightages must sum to 100.' }
  );

const createConfigSchema = z.object({
  semesterId: z.string().uuid(),
  programmeId: z.string().uuid(),
  name: z.string().trim().min(3).max(150),
  rulesJson: rulesJsonSchema,
});

const updateConfigSchema = z.object({
  name: z.string().trim().min(3).max(150).optional(),
  rulesJson: rulesJsonSchema.optional(),
});

// Classification is fixed at creation. Never choose a publication route from a renamed component.
function assessmentKind(name: string, internal?: boolean) {
  const finalExam = /\b(end[ -]*sem(ester)?|final[ -]*(exam(ination)?|assessment)|ese)\b/i.test(name);
  const knownInternal = /\b(cycle[ -]*test|ct\s*\d+|internal|assignment|quiz|mid[ -]*sem(ester)?)\b/i.test(name);
  if ((finalExam && internal === true) || (!finalExam && knownInternal && internal === false)) {
    throw new AppError(400, 'ASSESSMENT_TYPE_MISMATCH', 'The name and assessment type do not match.');
  }
  return internal ?? (knownInternal && !finalExam);
}

const createComponentSchema = z.object({
  isInternal: z.boolean().optional(),
  name: z.string().trim().min(2).max(120),
  maxMarks: z.coerce.number().positive().max(1000),
  weightage: z.coerce.number().positive().max(100),
});

const updateComponentSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  maxMarks: z.coerce.number().positive().max(1000).optional(),
  weightage: z.coerce.number().positive().max(100).optional(),
});

const bulkMarksSchema = z.object({
  entries: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        marksObtained: z.preprocess(
          (v) => (v === null || v === undefined || v === '' ? null : Number(v)),
          z.number().nullable()
        ),
        isAbsent: z.boolean().default(false),
      })
    )
    .min(1, 'At least one mark entry is required'),
});

const createCorrectionSchema = z.object({
  studentMarkId: z.string().uuid(),
  requestedMarks: z.coerce.number().min(0),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(600),
});

const hodReviewSchema = z.object({
  note: z.string().trim().min(2, 'Review note is required').max(500),
});

const decideCorrectionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().min(2, 'Decision note is required').max(500),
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

async function getFacultyAssignedOfferingIds(auth: AuthContext): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!hasRole(auth, RoleCode.FACULTY)) return ids;

  for (const a of auth.assignments) {
    if (a.roleCode === RoleCode.FACULTY && a.scopeType === ScopeType.COURSE_OFFERING && a.scopeId) {
      ids.add(a.scopeId);
    }
  }

  if (auth.user.facultyProfile && auth.activeAssignment?.scopeType !== ScopeType.COURSE_OFFERING) {
    const dbRows = await prisma.facultyCourseAssignment.findMany({
      where: { facultyId: auth.user.facultyProfile.id },
      select: { courseOfferingId: true },
    });
    for (const r of dbRows) ids.add(r.courseOfferingId);
  }

  return ids;
}

function hasDelegation(
  auth: AuthContext,
  permissionCodes: string[],
  offeringId: string | null,
  departmentId: string | null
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
    if (offeringId && d.scopeType === ScopeType.COURSE_OFFERING && d.scopeId === offeringId) {
      return true;
    }
    return false;
  });
}



const offeringMetaInclude = {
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
  semester: {
    select: {
      id: true,
      name: true,
      isActive: true,
      academicYear: { select: { id: true, label: true } },
    },
  },
} satisfies Prisma.CourseOfferingInclude;

async function resolveOfferingCapabilities(
  auth: AuthContext,
  offeringId: string,
  departmentId: string,
  cachedFacultyIds?: Set<string>
) {
  const facultyIds = cachedFacultyIds ?? (await getFacultyAssignedOfferingIds(auth));
  const assignedFac = facultyIds.has(offeringId);
  const deptHod = isDeptHodFor(auth, departmentId);
  const dean = isDean(auth);

  const canCreateComponent =
    assignedFac ||
    (deptHod &&
      hasDelegation(auth, ['assessment:create', 'assessment.create'], offeringId, departmentId));

  const canEditComponent =
    assignedFac ||
    (deptHod &&
      hasDelegation(auth, ['assessment:edit', 'assessment.edit'], offeringId, departmentId));

  const canLockComponent = assignedFac || deptHod || dean;

  const canEnterMarks =
    assignedFac ||
    (deptHod && hasDelegation(auth, ['marks:enter', 'marks.enter'], offeringId, departmentId)) ||
    (dean && hasDelegation(auth, ['marks:enter', 'marks.enter'], offeringId, departmentId));

  const canApproveMarks =
    deptHod ||
    dean ||
    (assignedFac &&
      hasDelegation(auth, ['marks:approve', 'marks.approve'], offeringId, departmentId));

  const canPublishMarks =
    dean ||
    ((deptHod || assignedFac) &&
      hasDelegation(auth, ['marks:publish', 'marks.publish'], offeringId, departmentId));

  const canViewCourseMarks =
    assignedFac || deptHod || dean || canEnterMarks || canApproveMarks || canPublishMarks;

  return {
    isAssignedFaculty: assignedFac,
    isDeptHod: deptHod,
    isDean: dean,
    canViewCourseMarks,
    canCreateComponent,
    canEditComponent,
    canLockComponent,
    canEnterMarks,
    canApproveMarks,
    canPublishMarks,
  };
}

/**
 * GET /api/v1/assessments/courses-context
 * Helper for UI: returns authorized offerings and role flags for Assessments & Marks.
 */
router.get('/courses-context', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const facultyIds = await getFacultyAssignedOfferingIds(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const dean = isDean(auth);
    const instHod = hasInstituteHod(auth);
    const admin = isAdmin(auth);
    const studentProfile = auth.user.studentProfile;

    const isAcademicNonAdmin =
      dean || instHod || hodDepts.size > 0 || facultyIds.size > 0;
    const isTechnicalOnly = admin && !isAcademicNonAdmin && !studentProfile;

    if (isTechnicalOnly) {
      sendSuccess(res, {
        offerings: [],
        roleMode: 'ADMIN',
        technicalSupportOnly: true,
      });
      return;
    }

    let where: Prisma.CourseOfferingWhereInput = {};
    if (dean || instHod) {
      where = {};
    } else {
      const orClauses: Prisma.CourseOfferingWhereInput[] = [];
      if (hodDepts.size > 0) {
        orClauses.push({ course: { departmentId: { in: Array.from(hodDepts) } } });
      }
      if (facultyIds.size > 0) {
        orClauses.push({ id: { in: Array.from(facultyIds) } });
      }
      if (orClauses.length > 0) {
        where = { OR: orClauses };
      } else if (studentProfile) {
        sendSuccess(res, {
          offerings: [],
          roleMode: 'STUDENT',
          technicalSupportOnly: false,
        });
        return;
      } else {
        if (hasRole(auth, RoleCode.FACULTY) && auth.user.facultyProfile) {
          sendSuccess(res, { offerings: [], roleMode: 'FACULTY', technicalSupportOnly: false });
          return;
        }
        throw new AppError(403, 'FORBIDDEN', 'No assessment access.');
      }
    }

    const offerings = await prisma.courseOffering.findMany({
      where,
      orderBy: [{ course: { code: 'asc' } }, { section: 'asc' }],
      include: offeringMetaInclude,
    });

    const enriched = await Promise.all(
      offerings.map(async (o) => ({
        ...o,
        capabilities: await resolveOfferingCapabilities(
          auth,
          o.id,
          o.course.departmentId,
          facultyIds
        ),
      }))
    );

    sendSuccess(res, {
      offerings: enriched,
      roleMode: dean ? 'DEAN_ACADEMICS' : hodDepts.size > 0 || instHod ? 'HOD' : 'FACULTY',
      technicalSupportOnly: false,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/assessments/configs
 * Viewable by DEAN_ACADEMICS, HOD, FACULTY (STUDENT and ADMIN get 403).
 */
router.get('/configs', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const allowed =
      isDean(auth) || hasRole(auth, RoleCode.HOD) || hasRole(auth, RoleCode.FACULTY);
    if (!allowed) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Dean (Academics), Heads of Department, and Faculty may view institute assessment configurations.'
      );
    }

    const configs = await prisma.assessmentConfig.findMany({
      orderBy: { updatedAt: 'desc' },
      include: {
        semester: {
          include: { academicYear: { select: { id: true, label: true } } },
        },
        programme: {
          include: { department: { select: { id: true, code: true, name: true } } },
        },
        createdBy: { select: { id: true, fullName: true, email: true } },
      },
    });

    sendSuccess(res, configs);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/assessments/configs — DEAN_ACADEMICS ONLY
 */
router.post('/configs', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!isDean(auth)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Dean (Academics) may create institute assessment configurations.'
      );
    }

    const input = createConfigSchema.parse(req.body);
    const [semester, programme] = await Promise.all([
      prisma.semester.findUnique({ where: { id: input.semesterId } }),
      prisma.programme.findUnique({ where: { id: input.programmeId } }),
    ]);
    if (!semester) throw new AppError(404, 'SEMESTER_NOT_FOUND', 'Semester not found.');
    if (!programme) throw new AppError(404, 'PROGRAMME_NOT_FOUND', 'Programme not found.');

    const created = await prisma.$transaction(async (tx) => {
      const cfg = await tx.assessmentConfig.create({
        data: {
          semesterId: input.semesterId,
          programmeId: input.programmeId,
          name: input.name,
          rulesJson: input.rulesJson as Prisma.InputJsonValue,
          createdById: auth.user.id,
        },
        include: {
          semester: { include: { academicYear: { select: { id: true, label: true } } } },
          programme: { include: { department: { select: { id: true, code: true, name: true } } } },
          createdBy: { select: { id: true, fullName: true, email: true } },
        },
      });

      await auditLog({
        action: 'CREATE_ASSESSMENT_CONFIG',
        module: 'ASSESSMENT',
        auditScope: AuditScope.ACADEMIC_WORKFLOW,
        departmentId: programme.departmentId,
        entityType: 'AssessmentConfig',
        entityId: cfg.id,
        newValue: { name: cfg.name, rulesJson: cfg.rulesJson },
        req,
        tx,
      });

      return cfg;
    });

    sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/v1/assessments/configs/:id — DEAN_ACADEMICS ONLY
 */
router.patch('/configs/:id', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!isDean(auth)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Dean (Academics) may edit institute assessment configurations.'
      );
    }

    const id = String(req.params.id);
    const input = updateConfigSchema.parse(req.body);

    const existing = await prisma.assessmentConfig.findUnique({
      where: { id },
      include: { programme: { select: { departmentId: true } } },
    });
    if (!existing) {
      throw new AppError(404, 'CONFIG_NOT_FOUND', 'Assessment configuration not found.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const cfg = await tx.assessmentConfig.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.rulesJson !== undefined
            ? { rulesJson: input.rulesJson as Prisma.InputJsonValue }
            : {}),
        },
        include: {
          semester: { include: { academicYear: { select: { id: true, label: true } } } },
          programme: { include: { department: { select: { id: true, code: true, name: true } } } },
          createdBy: { select: { id: true, fullName: true, email: true } },
        },
      });

      await auditLog({
        action: 'UPDATE_ASSESSMENT_CONFIG',
        module: 'ASSESSMENT',
        auditScope: AuditScope.ACADEMIC_WORKFLOW,
        departmentId: existing.programme.departmentId,
        entityType: 'AssessmentConfig',
        entityId: cfg.id,
        oldValue: { name: existing.name, rulesJson: existing.rulesJson },
        newValue: { name: cfg.name, rulesJson: cfg.rulesJson },
        req,
        tx,
      });

      return cfg;
    });

    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/assessments/courses/:courseOfferingId/components
 */
router.get(
  '/courses/:courseOfferingId/components',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const courseOfferingId = String(req.params.courseOfferingId);

      const offering = await prisma.courseOffering.findUnique({
        where: { id: courseOfferingId },
        include: offeringMetaInclude,
      });
      if (!offering) {
        throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
      }

      const caps = await resolveOfferingCapabilities(
        auth,
        offering.id,
        offering.course.departmentId
      );

      let isEnrolledStudent = false;
      if (!caps.canViewCourseMarks && auth.user.studentProfile && hasRole(auth, RoleCode.STUDENT)) {
        const enrolment = await prisma.enrolment.findFirst({
          where: {
            studentId: auth.user.studentProfile.id,
            courseOfferingId: offering.id,
            isActive: true,
          },
        });
        isEnrolledStudent = Boolean(enrolment);
      }

      if (!caps.canViewCourseMarks && !isEnrolledStudent) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You are not authorized to view assessment components for this course.'
        );
      }

      const components = await prisma.assessmentComponent.findMany({
        where: { courseOfferingId: offering.id },
        orderBy: { createdAt: 'asc' },
        include: {
          createdBy: { select: { id: true, fullName: true } },
          ...(isEnrolledStudent && !caps.canViewCourseMarks && auth.user.studentProfile
            ? {
                marks: {
                  where: {
                    studentId: auth.user.studentProfile.id,
                    status: MarkStatus.PUBLISHED,
                  },
                },
              }
            : {
                _count: { select: { marks: true } },
              }),
        },
      });

      sendSuccess(res, {
        courseOffering: offering,
        components,
        capabilities: caps,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/assessments/courses/:courseOfferingId/components
 */
router.post(
  '/courses/:courseOfferingId/components',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const courseOfferingId = String(req.params.courseOfferingId);
      const input = createComponentSchema.parse(req.body);

      const offering = await prisma.courseOffering.findUnique({
        where: { id: courseOfferingId },
        include: offeringMetaInclude,
      });
      if (!offering) {
        throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
      }

      const caps = await resolveOfferingCapabilities(
        auth,
        offering.id,
        offering.course.departmentId
      );

      const isInternal = assessmentKind(input.name, input.isInternal);
      if (isInternal ? !caps.isAssignedFaculty : !caps.canCreateComponent) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only assigned faculty or authorized HoD may create assessment components for this course.'
        );
      }

      const created = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM course_offerings WHERE id = ${offering.id} FOR UPDATE`;
        const existing = await tx.assessmentComponent.findMany({
          where: { courseOfferingId: offering.id },
          select: { weightage: true },
        });
        const currentSum = existing.reduce((sum, c) => sum + Number(c.weightage), 0);
        if (currentSum + input.weightage > 100.0001) {
          throw new AppError(
            400,
            'WEIGHTAGE_EXCEEDED',
            `Total weightage cannot exceed 100% (current: ${currentSum}%, requested: +${input.weightage}%).`
          );
        }

        const comp = await tx.assessmentComponent.create({
          data: {
            courseOfferingId: offering.id,
            name: input.name,
            isInternal,
            maxMarks: input.maxMarks,
            weightage: input.weightage,
            createdById: auth.user.id,
          },
        });

        await auditLog({
          action: 'CREATE_ASSESSMENT_COMPONENT',
          module: 'ASSESSMENT',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: offering.course.departmentId,
          entityType: 'AssessmentComponent',
          entityId: comp.id,
          newValue: {
            courseCode: offering.course.code,
            name: comp.name,
            isInternal: comp.isInternal,
            maxMarks: Number(comp.maxMarks),
            weightage: Number(comp.weightage),
          },
          req,
          tx,
        });

        return comp;
      });

      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/assessments/components/:id
 */
router.patch('/components/:id', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const id = String(req.params.id);
    const input = updateComponentSchema.parse(req.body);

    const existing = await prisma.assessmentComponent.findUnique({
      where: { id },
      include: { courseOffering: { include: offeringMetaInclude } },
    });
    if (!existing) {
      throw new AppError(404, 'COMPONENT_NOT_FOUND', 'Assessment component not found.');
    }

    const caps = await resolveOfferingCapabilities(
      auth,
      existing.courseOfferingId,
      existing.courseOffering.course.departmentId
    );
    if (existing.isInternal ? !caps.isAssignedFaculty : !caps.canEditComponent) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You are not authorized to edit this assessment component.'
      );
    }

    if ('isInternal' in req.body && req.body.isInternal !== existing.isInternal) {
      throw new AppError(400, 'IMMUTABLE_ASSESSMENT_TYPE', 'Assessment type cannot be changed.');
    }
    if (input.name) assessmentKind(input.name, existing.isInternal);
    if (existing.isLocked) {
      throw new AppError(
        409,
        'COMPONENT_LOCKED',
        'Locked assessment components cannot be modified.'
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM course_offerings WHERE id = ${existing.courseOfferingId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM assessment_components WHERE id = ${existing.id} FOR UPDATE`;
      const current = await tx.assessmentComponent.findUniqueOrThrow({ where: { id: existing.id } });
      if (current.isLocked) throw new AppError(409, 'COMPONENT_LOCKED', 'Component has been locked.');
      if (input.maxMarks !== undefined && await tx.studentMark.count({ where: {
        componentId: existing.id, status: MarkStatus.DRAFT, marksObtained: { gt: input.maxMarks },
      } })) throw new AppError(400, 'MAX_MARKS_TOO_LOW', 'The maximum is below a recorded mark.');
      if (input.weightage !== undefined) {
        const others = await tx.assessmentComponent.findMany({
          where: { courseOfferingId: existing.courseOfferingId, id: { not: existing.id } },
          select: { weightage: true },
        });
        const otherSum = others.reduce((sum, c) => sum + Number(c.weightage), 0);
        if (otherSum + input.weightage > 100.0001) {
          throw new AppError(
            400,
            'WEIGHTAGE_EXCEEDED',
            `Total weightage cannot exceed 100% (other components: ${otherSum}%).`
          );
        }
      }

      const comp = await tx.assessmentComponent.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.maxMarks !== undefined ? { maxMarks: input.maxMarks } : {}),
          ...(input.weightage !== undefined ? { weightage: input.weightage } : {}),
        },
      });

      await auditLog({
        action: 'UPDATE_ASSESSMENT_COMPONENT',
        module: 'ASSESSMENT',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: existing.courseOffering.course.departmentId,
        entityType: 'AssessmentComponent',
        entityId: comp.id,
        oldValue: {
          name: existing.name,
          maxMarks: Number(existing.maxMarks),
          weightage: Number(existing.weightage),
        },
        newValue: {
          name: comp.name,
          maxMarks: Number(comp.maxMarks),
          weightage: Number(comp.weightage),
        },
        req,
        tx,
      });

      return comp;
    });

    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/assessments/components/:id/lock
 */
router.post('/components/:id/lock', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const id = String(req.params.id);

    const existing = await prisma.assessmentComponent.findUnique({
      where: { id },
      include: { courseOffering: { include: offeringMetaInclude } },
    });
    if (!existing) {
      throw new AppError(404, 'COMPONENT_NOT_FOUND', 'Assessment component not found.');
    }

    const caps = await resolveOfferingCapabilities(
      auth,
      existing.courseOfferingId,
      existing.courseOffering.course.departmentId
    );
    if (existing.isInternal) {
      throw new AppError(403, 'FORBIDDEN', 'Internal assessments lock automatically at publication.');
    }
    if (!caps.canLockComponent) {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to lock this component.');
    }

    if (existing.isLocked) {
      throw new AppError(409, 'ALREADY_LOCKED', 'Component is already locked.');
    }

    const locked = await prisma.$transaction(async (tx) => {
      const comp = await tx.assessmentComponent.update({
        where: { id: existing.id },
        data: { isLocked: true, lockedAt: new Date() },
      });

      await tx.studentMark.updateMany({
        where: { componentId: existing.id, status: MarkStatus.DRAFT },
        data: { status: MarkStatus.LOCKED },
      });

      await auditLog({
        action: 'LOCK_ASSESSMENT_COMPONENT',
        module: 'ASSESSMENT',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: existing.courseOffering.course.departmentId,
        entityType: 'AssessmentComponent',
        entityId: comp.id,
        oldValue: { isLocked: false },
        newValue: { isLocked: true, lockedAt: comp.lockedAt },
        req,
        tx,
      });

      return comp;
    });

    sendSuccess(res, locked);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/assessments/my-marks
 * STUDENT ONLY — returns ONLY status === PUBLISHED marks grouped by enrolled course offering.
 */
router.get('/my-marks', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!hasRole(auth, RoleCode.STUDENT) || !auth.user.studentProfile) {
      throw new AppError(403, 'FORBIDDEN', 'This endpoint is restricted to enrolled students.');
    }

    const studentProfile = auth.user.studentProfile;
    const enrolments = await prisma.enrolment.findMany({
      where: { studentId: studentProfile.id, isActive: true },
      orderBy: { courseOffering: { course: { code: 'asc' } } },
      include: {
        courseOffering: {
          include: {
            ...offeringMetaInclude,
            assessmentComponents: {
              orderBy: { createdAt: 'asc' },
              include: {
                marks: {
                  where: {
                    studentId: studentProfile.id,
                    status: MarkStatus.PUBLISHED,
                  },
                },
              },
            },
          },
        },
      },
    });

    const courses = enrolments.map((enr) => {
      let weightedTotal = 0;
      let publishedWeightage = 0;

      const components = enr.courseOffering.assessmentComponents.map((comp) => {
        const pubMark = comp.marks[0] ?? null;
        const maxMarks = Number(comp.maxMarks);
        const weightage = Number(comp.weightage);
        let weightedContribution: number | null = null;

        if (pubMark) {
          publishedWeightage += weightage;
          const obtained = pubMark.isAbsent ? 0 : Number(pubMark.marksObtained ?? 0);
          weightedContribution = maxMarks > 0 ? (obtained / maxMarks) * weightage : 0;
          weightedTotal += weightedContribution;
        }

        return {
          componentId: comp.id,
          name: comp.name,
          maxMarks,
          weightage,
          isLocked: comp.isLocked,
          mark: pubMark
            ? {
                id: pubMark.id,
                marksObtained: pubMark.marksObtained !== null ? Number(pubMark.marksObtained) : null,
                isAbsent: pubMark.isAbsent,
                status: pubMark.status,
                publishedAt: pubMark.publishedAt,
                weightedContribution:
                  weightedContribution !== null ? Number(weightedContribution.toFixed(2)) : null,
              }
            : null,
        };
      });

      return {
        courseOffering: {
          id: enr.courseOffering.id,
          section: enr.courseOffering.section,
          batchLabel: enr.courseOffering.batchLabel,
          course: enr.courseOffering.course,
          semester: enr.courseOffering.semester,
        },
        components,
        summary: {
          weightedTotal: Number(weightedTotal.toFixed(2)),
          publishedWeightage: Number(publishedWeightage.toFixed(2)),
        },
      };
    });

    sendSuccess(res, {
      rollNumber: studentProfile.rollNumber,
      courses,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/assessments/courses/:courseOfferingId/marks
 * Enrolled students x components mark matrix. STUDENT and ADMIN get 403.
 */
router.get(
  '/courses/:courseOfferingId/marks',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const courseOfferingId = String(req.params.courseOfferingId);

      const offering = await prisma.courseOffering.findUnique({
        where: { id: courseOfferingId },
        include: offeringMetaInclude,
      });
      if (!offering) {
        throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
      }

      const caps = await resolveOfferingCapabilities(
        auth,
        offering.id,
        offering.course.departmentId
      );
      if (!caps.canViewCourseMarks) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Students and System Administrators cannot view course mark matrices.'
        );
      }

      const [components, enrolments] = await Promise.all([
        prisma.assessmentComponent.findMany({
          where: { courseOfferingId: offering.id },
          orderBy: { createdAt: 'asc' },
          include: {
            marks: {
              include: {
                enteredBy: { select: { id: true, fullName: true } },
                approvedBy: { select: { id: true, fullName: true } },
                publishedBy: { select: { id: true, fullName: true } },
              },
            },
          },
        }),
        prisma.enrolment.findMany({
          where: { courseOfferingId: offering.id, isActive: true },
          orderBy: { student: { rollNumber: 'asc' } },
          include: {
            student: {
              include: {
                user: { select: { id: true, fullName: true, email: true } },
                programme: { select: { id: true, code: true, name: true } },
              },
            },
          },
        }),
      ]);

      sendSuccess(res, {
        courseOffering: offering,
        capabilities: caps,
        components: components.map((c) => ({
          id: c.id,
          name: c.name,
          maxMarks: Number(c.maxMarks),
          weightage: Number(c.weightage),
          isInternal: c.isInternal,
          isLocked: c.isLocked,
          lockedAt: c.lockedAt,
        })),
        students: enrolments.map((enr) => {
          const marksByComponent: Record<
            string,
            {
              id: string;
              marksObtained: number | null;
              isAbsent: boolean;
              status: MarkStatus;
              approvedAt: Date | null;
              publishedAt: Date | null;
            }
          > = {};

          let weightedTotal = 0;

          for (const c of components) {
            const m = c.marks.find((mk) => mk.studentId === enr.studentId);
            if (m) {
              const val = m.marksObtained !== null ? Number(m.marksObtained) : null;
              marksByComponent[c.id] = {
                id: m.id,
                marksObtained: val,
                isAbsent: m.isAbsent,
                status: m.status,
                approvedAt: m.approvedAt,
                publishedAt: m.publishedAt,
              };
              const maxM = Number(c.maxMarks);
              const wt = Number(c.weightage);
              if (!m.isAbsent && val !== null && maxM > 0) {
                weightedTotal += (val / maxM) * wt;
              }
            }
          }

          return {
            studentId: enr.studentId,
            rollNumber: enr.student.rollNumber,
            fullName: enr.student.user.fullName,
            email: enr.student.user.email,
            programmeCode: enr.student.programme.code,
            marksByComponent,
            weightedTotal: Number(weightedTotal.toFixed(2)),
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PUT /api/v1/assessments/components/:componentId/marks
 */
router.put(
  '/components/:componentId/marks',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const componentId = String(req.params.componentId);
      const input = bulkMarksSchema.parse(req.body);

      const component = await prisma.assessmentComponent.findUnique({
        where: { id: componentId },
        include: { courseOffering: { include: offeringMetaInclude } },
      });
      if (!component) {
        throw new AppError(404, 'COMPONENT_NOT_FOUND', 'Assessment component not found.');
      }

      const caps = await resolveOfferingCapabilities(
        auth,
        component.courseOfferingId,
        component.courseOffering.course.departmentId
      );
      if (component.isInternal ? !caps.isAssignedFaculty : !caps.canEnterMarks) {
        throw new AppError(
          403,
          'FORBIDDEN',
          component.isInternal
            ? 'Only assigned faculty may enter internal marks.'
            : 'Only assigned course faculty or explicitly delegated staff may enter marks.'
        );
      }

      if (component.isLocked) {
        throw new AppError(
          409,
          'COMPONENT_LOCKED',
          'Component is locked; raw marks cannot be modified.'
        );
      }

      const maxMarks = Number(component.maxMarks);
      for (const entry of input.entries) {
        if (!entry.isAbsent && entry.marksObtained !== null) {
          if (
            !Number.isFinite(entry.marksObtained) ||
            entry.marksObtained < 0 ||
            entry.marksObtained > maxMarks
          ) {
            throw new AppError(
              400,
              'INVALID_MARKS',
              `Marks must be between 0 and ${maxMarks} unless marked absent or cleared.`
            );
          }
        }
      }

      const saved = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM assessment_components WHERE id = ${component.id} FOR UPDATE`;
        const current = await tx.assessmentComponent.findUniqueOrThrow({ where: { id: component.id } });
        if (current.isLocked) throw new AppError(409, 'COMPONENT_LOCKED', 'Component has been locked.');
        if (
          input.entries.some(
            (e) =>
              !e.isAbsent &&
              e.marksObtained !== null &&
              Number(e.marksObtained) > Number(current.maxMarks)
          )
        ) {
          throw new AppError(400, 'INVALID_MARK', 'A mark exceeds the current maximum.');
        }
        const studentIds = input.entries.map((e) => e.studentId);
        const [enrolments, existingMarks] = await Promise.all([
          tx.enrolment.findMany({
            where: {
              courseOfferingId: component.courseOfferingId,
              studentId: { in: studentIds },
              isActive: true,
            },
            select: { studentId: true },
          }),
          tx.studentMark.findMany({
            where: {
              componentId: component.id,
              studentId: { in: studentIds },
            },
          }),
        ]);

        const enrolledSet = new Set(enrolments.map((e) => e.studentId));
        for (const sid of studentIds) {
          if (!enrolledSet.has(sid)) {
            throw new AppError(400, 'STUDENT_NOT_ENROLLED', 'Target student is not enrolled in this course.');
          }
        }

        const existingMap = new Map(existingMarks.map((m) => [m.studentId, m]));
        for (const m of existingMarks) {
          if (m.status !== MarkStatus.DRAFT) {
            throw new AppError(
              409,
              'MARK_LOCKED',
              `Cannot modify mark with status '${m.status}'.`
            );
          }
        }

        const results = [];
        for (const entry of input.entries) {
          const prev = existingMap.get(entry.studentId);
          if (!entry.isAbsent && entry.marksObtained === null) {
            if (prev) {
              await tx.studentMark.delete({ where: { id: prev.id } });
              results.push({
                studentId: entry.studentId,
                oldMarks:
                  prev.marksObtained !== null && prev.marksObtained !== undefined
                    ? Number(prev.marksObtained)
                    : null,
                newMarks: null,
                isAbsent: false,
                cleared: true,
              });
            }
            continue;
          }
          const nextMarks = entry.isAbsent ? null : entry.marksObtained;

          const upserted = await tx.studentMark.upsert({
            where: {
              componentId_studentId: {
                componentId: component.id,
                studentId: entry.studentId,
              },
            },
            create: {
              componentId: component.id,
              studentId: entry.studentId,
              marksObtained: nextMarks,
              isAbsent: entry.isAbsent,
              status: MarkStatus.DRAFT,
              enteredById: auth.user.id,
            },
            update: {
              marksObtained: nextMarks,
              isAbsent: entry.isAbsent,
              enteredById: auth.user.id,
            },
          });

          results.push({
            studentId: entry.studentId,
            oldMarks: prev?.marksObtained !== null && prev?.marksObtained !== undefined ? Number(prev.marksObtained) : null,
            newMarks: nextMarks,
            isAbsent: entry.isAbsent,
          });
        }

        await auditLog({
          action: 'ENTER_MARKS',
          module: 'ASSESSMENT',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: component.courseOffering.course.departmentId,
          entityType: 'AssessmentComponent',
          entityId: component.id,
          newValue: {
            componentName: component.name,
            updatedCount: results.length,
            entries: results,
          },
          req,
          tx,
        });

        return results;
      });

      sendSuccess(res, { componentId: component.id, savedCount: saved.length, entries: saved });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/assessments/components/:componentId/approve
 */
router.post(
  '/components/:componentId/approve',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const componentId = String(req.params.componentId);

      const component = await prisma.assessmentComponent.findUnique({
        where: { id: componentId },
        include: { courseOffering: { include: offeringMetaInclude } },
      });
      if (!component) {
        throw new AppError(404, 'COMPONENT_NOT_FOUND', 'Assessment component not found.');
      }

      const caps = await resolveOfferingCapabilities(
        auth,
        component.courseOfferingId,
        component.courseOffering.course.departmentId
      );
      if (component.isInternal) {
        throw new AppError(403, 'FORBIDDEN', 'Assigned faculty publish internal marks directly.');
      }
      if (!caps.canApproveMarks) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Approving marks requires HoD, Dean (Academics), or an explicit marks.approve delegation.'
        );
      }

      const approved = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM assessment_components WHERE id = ${component.id} FOR UPDATE`;
        const now = new Date();
        const marks = await tx.studentMark.findMany({
          where: { componentId: component.id },
        });
        const approvableIds = marks
          .filter((m) => m.status === MarkStatus.DRAFT || m.status === MarkStatus.LOCKED)
          .map((m) => m.id);

        if (approvableIds.length === 0) {
          throw new AppError(
            409,
            'NO_APPROVABLE_MARKS',
            'No draft or locked marks available to approve for this component.'
          );
        }

        await tx.assessmentComponent.update({
          where: { id: component.id },
          data: {
            isLocked: true,
            lockedAt: component.lockedAt ?? now,
          },
        });

        await tx.studentMark.updateMany({
          where: { status: { in: [MarkStatus.DRAFT, MarkStatus.LOCKED] }, id: { in: approvableIds } },
          data: {
            status: MarkStatus.APPROVED,
            approvedById: auth.user.id,
            approvedAt: now,
          },
        });

        await auditLog({
          action: 'APPROVE_MARKS',
          module: 'ASSESSMENT',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: component.courseOffering.course.departmentId,
          entityType: 'AssessmentComponent',
          entityId: component.id,
          newValue: {
            componentName: component.name,
            approvedCount: approvableIds.length,
            approvedAt: now,
          },
          req,
          tx,
        });

        return { componentId: component.id, approvedCount: approvableIds.length };
      });

      sendSuccess(res, approved);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/assessments/components/:componentId/publish
 */
router.post(
  '/components/:componentId/publish',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const componentId = String(req.params.componentId);

      const component = await prisma.assessmentComponent.findUnique({
        where: { id: componentId },
        include: { courseOffering: { include: offeringMetaInclude } },
      });
      if (!component) {
        throw new AppError(404, 'COMPONENT_NOT_FOUND', 'Assessment component not found.');
      }

      const caps = await resolveOfferingCapabilities(
        auth,
        component.courseOfferingId,
        component.courseOffering.course.departmentId
      );
      if (component.isInternal ? !caps.isAssignedFaculty : !caps.canPublishMarks) {
        throw new AppError(
          403,
          'FORBIDDEN',
          component.isInternal
            ? 'Only assigned faculty may publish internal marks.'
            : 'Publishing exam marks requires Dean (Academics) or an explicit marks.publish delegation.'
        );
      }

      const published = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM assessment_components WHERE id = ${component.id} FOR UPDATE`;
        const now = new Date();
        // Also allow unfinished internal records from the previous approval workflow.
        const statuses = component.isInternal
          ? [MarkStatus.DRAFT, MarkStatus.LOCKED, MarkStatus.APPROVED]
          : [MarkStatus.APPROVED];
        const publishable = await tx.studentMark.findMany({
          where: {
            componentId: component.id,
            status: { in: statuses },
            ...(component.isInternal && {
              student: { enrolments: { some: { courseOfferingId: component.courseOfferingId, isActive: true } } },
            }),
          },
          include: { student: { select: { userId: true } } },
        });

        if (publishable.length === 0) {
          throw new AppError(
            409,
            component.isInternal ? 'NO_UNPUBLISHED_MARKS' : 'APPROVAL_REQUIRED',
            component.isInternal ? 'No saved marks are awaiting publication.' :
            'Marks must be approved before they can be published.'
          );
        }

        if (component.isInternal) {
          await tx.assessmentComponent.update({
            where: { id: component.id }, data: { isLocked: true, lockedAt: component.lockedAt ?? now },
          });
        }
        await tx.studentMark.updateMany({
          where: { status: { in: statuses }, id: { in: publishable.map((m) => m.id) } },
          data: {
            status: MarkStatus.PUBLISHED,
            publishedById: auth.user.id,
            publishedAt: now,
          },
        });

        await auditLog({
          action: 'PUBLISH_MARKS',
          module: 'ASSESSMENT',
          auditScope: AuditScope.ACADEMIC_WORKFLOW,
          departmentId: component.courseOffering.course.departmentId,
          entityType: 'AssessmentComponent',
          entityId: component.id,
          newValue: {
            courseCode: component.courseOffering.course.code,
            componentName: component.name,
            isInternal: component.isInternal,
            publishedCount: publishable.length,
            publishedAt: now,
          },
          req,
          tx,
        });

        const facultyAssignments = component.isInternal ? [] : await tx.facultyCourseAssignment.findMany({
          where: { courseOfferingId: component.courseOfferingId },
          include: { faculty: { select: { userId: true } } },
        });

        const recipientIds = new Set<string>();
        for (const m of publishable) recipientIds.add(m.student.userId);
        for (const fa of facultyAssignments) recipientIds.add(fa.faculty.userId);

        if (recipientIds.size > 0) {
          await tx.notification.createMany({
            data: Array.from(recipientIds).map((userId) => ({
              userId,
              title: `Marks Published — ${component.courseOffering.course.code}`,
              message: `${component.name} marks have been published.`,
              module: 'ASSESSMENT',
              entityType: 'AssessmentComponent',
              entityId: component.id,
            })),
          });
        }

        return { componentId: component.id, publishedCount: publishable.length };
      });

      sendSuccess(res, published);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/assessments/corrections
 */
router.get('/corrections', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const dean = isDean(auth);
    const instHod = hasInstituteHod(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const facultyIds = await getFacultyAssignedOfferingIds(auth);
    const studentProfile = auth.user.studentProfile;

    const isAcademic =
      dean || instHod || hodDepts.size > 0 || facultyIds.size > 0 || Boolean(studentProfile);

    if (!isAcademic) {
      throw new AppError(403, 'FORBIDDEN', 'System Administrators cannot access mark correction records.');
    }

    const instituteWide = dean || instHod;
    const orClauses: Prisma.MarkCorrectionRequestWhereInput[] = [];
    if (!instituteWide) {
      if (hodDepts.size > 0) {
        orClauses.push({
          studentMark: {
            component: {
              courseOffering: { course: { departmentId: { in: Array.from(hodDepts) } } },
            },
          },
        });
      }
      if (facultyIds.size > 0) {
        orClauses.push({
          studentMark: {
            component: { courseOfferingId: { in: Array.from(facultyIds) } },
          },
        });
      }
      if (studentProfile) {
        orClauses.push({ studentMark: { studentId: studentProfile.id } });
        orClauses.push({ requestedById: auth.user.id });
      }
      if (orClauses.length === 0) {
        sendSuccess(res, []);
        return;
      }
    }

    const items = await prisma.markCorrectionRequest.findMany({
      where: instituteWide ? {} : { OR: orClauses },
      orderBy: { createdAt: 'desc' },
      include: {
        requestedBy: { select: { id: true, fullName: true, email: true } },
        hodReviewedBy: { select: { id: true, fullName: true, email: true } },
        deanDecidedBy: { select: { id: true, fullName: true, email: true } },
        studentMark: {
          include: {
            student: {
              include: {
                user: { select: { id: true, fullName: true, email: true } },
              },
            },
            component: {
              include: {
                courseOffering: { include: offeringMetaInclude },
              },
            },
          },
        },
      },
    });

    const formatted = items.map((c) => ({
      ...c,
      previousMarks: c.previousMarks !== null ? Number(c.previousMarks) : null,
      requestedMarks: Number(c.requestedMarks),
      studentMark: {
        ...c.studentMark,
        marksObtained:
          c.studentMark.marksObtained !== null ? Number(c.studentMark.marksObtained) : null,
        component: {
          ...c.studentMark.component,
          maxMarks: Number(c.studentMark.component.maxMarks),
          weightage: Number(c.studentMark.component.weightage),
        },
      },
    }));

    sendSuccess(res, formatted);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/assessments/corrections
 */
router.post('/corrections', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const input = createCorrectionSchema.parse(req.body);

    const mark = await prisma.studentMark.findUnique({
      where: { id: input.studentMarkId },
      include: {
        component: {
          include: { courseOffering: { include: offeringMetaInclude } },
        },
      },
    });
    if (!mark) {
      throw new AppError(404, 'MARK_NOT_FOUND', 'Student mark record not found.');
    }

    const facultyIds = await getFacultyAssignedOfferingIds(auth);
    const isOwnStudent =
      hasRole(auth, RoleCode.STUDENT) &&
      auth.user.studentProfile?.id === mark.studentId;
    const isCourseFaculty = facultyIds.has(mark.component.courseOfferingId);

    if (!isOwnStudent && !isCourseFaculty) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the student or assigned course faculty may request a mark correction.'
      );
    }

    if (mark.status !== MarkStatus.PUBLISHED) {
      throw new AppError(
        409,
        'MARK_NOT_PUBLISHED',
        'Correction requests can only be submitted for published marks.'
      );
    }

    const maxMarks = Number(mark.component.maxMarks);
    if (input.requestedMarks < 0 || input.requestedMarks > maxMarks) {
      throw new AppError(
        400,
        'INVALID_MARKS',
        `Requested marks must be between 0 and ${maxMarks}.`
      );
    }

    if (
      !mark.isAbsent &&
      mark.marksObtained !== null &&
      Number(mark.marksObtained) === input.requestedMarks
    ) {
      throw new AppError(
        400,
        'NO_MARK_CHANGE',
        'Requested marks must differ from the current published marks.'
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM student_marks WHERE id = ${mark.id} FOR UPDATE`;
      const existingPending = await tx.markCorrectionRequest.findFirst({
        where: {
          studentMarkId: mark.id,
          status: { in: [CorrectionStatus.REQUESTED, CorrectionStatus.HOD_REVIEWED] },
        },
      });
      if (existingPending) {
        throw new AppError(
          409,
          'PENDING_CORRECTION_EXISTS',
          'A pending correction request already exists for this mark.'
        );
      }

      const reqRec = await tx.markCorrectionRequest.create({
        data: {
          studentMarkId: mark.id,
          requestedById: auth.user.id,
          previousMarks: mark.marksObtained,
          requestedMarks: input.requestedMarks,
          reason: input.reason,
          status: CorrectionStatus.REQUESTED,
        },
      });

      await auditLog({
        action: 'REQUEST_MARK_CORRECTION',
        module: 'ASSESSMENT',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: mark.component.courseOffering.course.departmentId,
        entityType: 'MarkCorrectionRequest',
        entityId: reqRec.id,
        newValue: {
          studentMarkId: mark.id,
          previousMarks: mark.marksObtained !== null ? Number(mark.marksObtained) : null,
          requestedMarks: input.requestedMarks,
          reason: input.reason,
        },
        req,
        tx,
      });

      return reqRec;
    });

    sendSuccess(
      res,
      {
        ...created,
        previousMarks: created.previousMarks !== null ? Number(created.previousMarks) : null,
        requestedMarks: Number(created.requestedMarks),
      },
      201
    );
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/v1/assessments/corrections/:id/hod-review
 */
router.patch(
  '/corrections/:id/hod-review',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id);
      const { note } = hodReviewSchema.parse(req.body);

      const existing = await prisma.markCorrectionRequest.findUnique({
        where: { id },
        include: {
          studentMark: {
            include: {
              component: {
                include: { courseOffering: { include: offeringMetaInclude } },
              },
            },
          },
        },
      });
      if (!existing) {
        throw new AppError(404, 'CORRECTION_NOT_FOUND', 'Mark correction request not found.');
      }

      const deptId = existing.studentMark.component.courseOffering.course.departmentId;
      if (!isDeptHodFor(auth, deptId)) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only the Head of Department for this course may review this correction request.'
        );
      }

      if (existing.status !== CorrectionStatus.REQUESTED) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Cannot HoD-review request in status '${existing.status}'.`
        );
      }

      const reviewed = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const transition = await tx.markCorrectionRequest.updateMany({
          where: { id: existing.id, status: existing.status },
          data: {
            status: CorrectionStatus.HOD_REVIEWED,
            hodReviewedById: auth.user.id,
            hodReviewNote: note,
            hodReviewedAt: now,
          },
        });
        if (transition.count !== 1) {
          throw new AppError(409, 'INVALID_STATE_TRANSITION', 'The correction request has already changed. Refresh to see its current status.');
        }
        const updated = await tx.markCorrectionRequest.findUniqueOrThrow({ where: { id: existing.id } });

        await auditLog({
          action: 'HOD_REVIEW_MARK_CORRECTION',
          module: 'ASSESSMENT',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: deptId,
          entityType: 'MarkCorrectionRequest',
          entityId: updated.id,
          oldValue: { status: existing.status },
          newValue: { status: updated.status, hodReviewNote: note },
          req,
          tx,
        });

        // Notify Dean Academics
        const deanAssignments = await tx.userRoleAssignment.findMany({
          where: {
            isActive: true,
            revokedAt: null,
            role: { code: RoleCode.DEAN_ACADEMICS },
          },
          select: { userId: true },
        });
        const deanIds = Array.from(new Set(deanAssignments.map((d) => d.userId)));
        if (deanIds.length > 0) {
          await tx.notification.createMany({
            data: deanIds.map((userId) => ({
              userId,
              title: `Mark Correction Reviewed by HoD — ${existing.studentMark.component.courseOffering.course.code}`,
              message: `HoD forwarded a correction request for ${existing.studentMark.component.name}.`,
              module: 'ASSESSMENT',
              entityType: 'MarkCorrectionRequest',
              entityId: updated.id,
            })),
          });
        }

        return updated;
      });

      sendSuccess(res, reviewed);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/assessments/corrections/:id/decide
 * DEAN_ACADEMICS ONLY
 */
router.patch(
  '/corrections/:id/decide',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      if (!isDean(auth)) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only Dean (Academics) may approve or reject post-publish mark correction requests.'
        );
      }

      const id = String(req.params.id);
      const { decision, note } = decideCorrectionSchema.parse(req.body);

      const existing = await prisma.markCorrectionRequest.findUnique({
        where: { id },
        include: {
          studentMark: {
            include: {
              student: { select: { userId: true, rollNumber: true } },
              component: {
                include: { courseOffering: { include: offeringMetaInclude } },
              },
            },
          },
        },
      });
      if (!existing) {
        throw new AppError(404, 'CORRECTION_NOT_FOUND', 'Mark correction request not found.');
      }

      if (
        existing.status !== CorrectionStatus.REQUESTED &&
        existing.status !== CorrectionStatus.HOD_REVIEWED
      ) {
        throw new AppError(
          409,
          'INVALID_STATE_TRANSITION',
          `Correction request has already been decided ('${existing.status}').`
        );
      }

      const deptId = existing.studentMark.component.courseOffering.course.departmentId;
      const nextStatus =
        decision === 'APPROVE' ? CorrectionStatus.APPROVED : CorrectionStatus.REJECTED;

      const decided = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const transition = await tx.markCorrectionRequest.updateMany({
          where: { id: existing.id, status: existing.status },
          data: {
            status: nextStatus,
            deanDecidedById: auth.user.id,
            deanDecisionNote: note,
            decidedAt: now,
          },
        });
        if (transition.count !== 1) {
          throw new AppError(409, 'INVALID_STATE_TRANSITION', 'The correction request has already changed. Refresh to see its current status.');
        }
        const updatedReq = await tx.markCorrectionRequest.findUniqueOrThrow({ where: { id: existing.id } });

        if (decision === 'APPROVE') {
          const prevMarkVal =
            existing.studentMark.marksObtained !== null
              ? Number(existing.studentMark.marksObtained)
              : null;
          const nextMarkVal = Number(existing.requestedMarks);

          await tx.studentMark.update({
            where: { id: existing.studentMarkId },
            data: {
              marksObtained: existing.requestedMarks,
              isAbsent: false,
            },
          });

          await auditLog({
            action: 'EXECUTE_MARK_CORRECTION',
            module: 'ASSESSMENT',
            auditScope: AuditScope.ACADEMIC_WORKFLOW,
            departmentId: deptId,
            entityType: 'StudentMark',
            entityId: existing.studentMarkId,
            oldValue: {
              marksObtained: prevMarkVal,
              isAbsent: existing.studentMark.isAbsent,
              correctionRequestId: existing.id,
            },
            newValue: {
              marksObtained: nextMarkVal,
              isAbsent: false,
              correctionRequestId: existing.id,
              deanDecisionNote: note,
            },
            req,
            tx,
          });
        } else {
          await auditLog({
            action: 'REJECT_MARK_CORRECTION',
            module: 'ASSESSMENT',
            auditScope: AuditScope.ACADEMIC_WORKFLOW,
            departmentId: deptId,
            entityType: 'MarkCorrectionRequest',
            entityId: existing.id,
            oldValue: { status: existing.status },
            newValue: { status: nextStatus, deanDecisionNote: note },
            req,
            tx,
          });
        }

        // Notify student, assigned faculty, and department HoD
        const [facultyRows, hodRows] = await Promise.all([
          tx.facultyCourseAssignment.findMany({
            where: { courseOfferingId: existing.studentMark.component.courseOfferingId },
            include: { faculty: { select: { userId: true } } },
          }),
          tx.userRoleAssignment.findMany({
            where: {
              isActive: true,
              revokedAt: null,
              role: { code: RoleCode.HOD },
              scopeType: ScopeType.DEPARTMENT,
              scopeId: deptId,
            },
            select: { userId: true },
          }),
        ]);

        const recipients = new Set<string>([existing.studentMark.student.userId]);
        for (const f of facultyRows) recipients.add(f.faculty.userId);
        for (const h of hodRows) recipients.add(h.userId);

        await tx.notification.createMany({
          data: Array.from(recipients).map((userId) => ({
            userId,
            title: `Mark Correction ${decision === 'APPROVE' ? 'Approved' : 'Rejected'} — ${existing.studentMark.component.courseOffering.course.code}`,
            message: `${existing.studentMark.component.name} (${existing.studentMark.student.rollNumber}): ${note}`,
            module: 'ASSESSMENT',
            entityType: 'MarkCorrectionRequest',
            entityId: existing.id,
          })),
        });

        return updatedReq;
      });

      sendSuccess(res, decided);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/v1/assessments/export?format=csv&courseOfferingId=
 */
router.get('/export', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    if (!auth.permissionSet.has('assessment:export')) {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to export assessment reports.');
    }

    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'csv';
    if (format !== 'csv') {
      throw new AppError(400, 'INVALID_FORMAT', "Only 'csv' export format is currently supported.");
    }

    const courseOfferingId =
      typeof req.query.courseOfferingId === 'string' && req.query.courseOfferingId
        ? req.query.courseOfferingId
        : undefined;

    const dean = isDean(auth);
    const instHod = hasInstituteHod(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const facultyIds = await getFacultyAssignedOfferingIds(auth);
    const admin = isAdmin(auth);
    const studentProfile = auth.user.studentProfile;

    const hasAcademicRole =
      dean || instHod || hodDepts.size > 0 || facultyIds.size > 0 || Boolean(studentProfile);

    // ADMIN Technical Summary CSV ONLY — zero student names, roll numbers, or individual marks!
    if (admin && !hasAcademicRole) {
      const offerings = await prisma.courseOffering.findMany({
        where: courseOfferingId ? { id: courseOfferingId } : {},
        orderBy: [{ course: { code: 'asc' } }, { section: 'asc' }],
        include: {
          course: { include: { department: { select: { code: true } } } },
          assessmentComponents: {
            include: {
              marks: { select: { status: true } },
            },
          },
        },
      });

      const header = [
        'Department',
        'Course Code',
        'Course Title',
        'Section',
        'Total Components',
        'Locked Components',
        'Published Marks Count',
      ]
        .map(csvEscape)
        .join(',');

      const rows = offerings.map((o) => {
        const totalComponents = o.assessmentComponents.length;
        const lockedComponents = o.assessmentComponents.filter((c) => c.isLocked).length;
        const publishedMarksCount = o.assessmentComponents.reduce(
          (sum, c) => sum + c.marks.filter((m) => m.status === MarkStatus.PUBLISHED).length,
          0
        );
        return [
          o.course.department.code,
          o.course.code,
          o.course.title,
          o.section,
          String(totalComponents),
          String(lockedComponents),
          String(publishedMarksCount),
        ]
          .map(csvEscape)
          .join(',');
      });

      await prisma.$transaction(async (tx) => {
        await tx.reportExport.create({
          data: {
            requestedById: auth.user.id,
            reportType: 'ASSESSMENT_TECHNICAL_SUMMARY',
            scopeType: ScopeType.INSTITUTE,
            format: 'CSV',
          },
        });
        await auditLog({
          action: 'EXPORT_ASSESSMENT_TECHNICAL_SUMMARY',
          module: 'ASSESSMENT',
          auditScope: AuditScope.SYSTEM,
          entityType: 'ReportExport',
          newValue: { courseCount: offerings.length, technicalSummaryOnly: true },
          req,
          tx,
        });
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="lms-nitt-assessments-technical-summary.csv"'
      );
      res.status(200).send([header, ...rows].join('\r\n'));
      return;
    }

    // Academic Roles Export
    const markWhere: Prisma.StudentMarkWhereInput = {
      ...(courseOfferingId ? { component: { courseOfferingId } } : {}),
    };

    if (dean || instHod) {
      // Institute-wide
    } else if (hodDepts.size > 0 || facultyIds.size > 0) {
      const orClauses: Prisma.StudentMarkWhereInput[] = [];
      if (hodDepts.size > 0) {
        orClauses.push({
          component: { courseOffering: { course: { departmentId: { in: Array.from(hodDepts) } } } },
        });
      }
      if (facultyIds.size > 0) {
        orClauses.push({
          component: { courseOfferingId: { in: Array.from(facultyIds) } },
        });
      }
      markWhere.OR = orClauses;
    } else if (studentProfile && hasRole(auth, RoleCode.STUDENT)) {
      markWhere.studentId = studentProfile.id;
      markWhere.status = MarkStatus.PUBLISHED;
    } else {
      throw new AppError(403, 'FORBIDDEN', 'Not authorized to export assessment records.');
    }

    const marks = await prisma.studentMark.findMany({
      where: markWhere,
      orderBy: [
        { component: { courseOffering: { course: { code: 'asc' } } } },
        { student: { rollNumber: 'asc' } },
        { component: { createdAt: 'asc' } },
      ],
      include: {
        student: {
          include: { user: { select: { fullName: true } } },
        },
        component: {
          include: { courseOffering: { include: offeringMetaInclude } },
        },
      },
    });

    const scopeType: ScopeType =
      dean || instHod
        ? ScopeType.INSTITUTE
        : hodDepts.size > 0
        ? ScopeType.DEPARTMENT
        : ScopeType.COURSE_OFFERING;
    const scopeId =
      scopeType === ScopeType.DEPARTMENT ? Array.from(hodDepts)[0] ?? null : null;

    await prisma.$transaction(async (tx) => {
      await tx.reportExport.create({
        data: {
          requestedById: auth.user.id,
          reportType: 'ASSESSMENT_MARKS',
          scopeType,
          scopeId,
          format: 'CSV',
        },
      });
      await auditLog({
        action: 'EXPORT_ASSESSMENT_REPORT',
        module: 'ASSESSMENT',
        auditScope: dean
          ? AuditScope.ACADEMIC_WORKFLOW
          : hodDepts.size > 0
          ? AuditScope.DEPARTMENT
          : AuditScope.OWN,
        departmentId: scopeId,
        entityType: 'ReportExport',
        newValue: { rowCount: marks.length, courseOfferingId },
        req,
        tx,
      });
    });

    const header = [
      'Course Code',
      'Course Title',
      'Section',
      'Roll Number',
      'Student Name',
      'Component',
      'Marks Obtained',
      'Max Marks',
      'Weightage (%)',
      'Absent',
      'Status',
    ]
      .map(csvEscape)
      .join(',');

    const rows = marks.map((m) =>
      [
        m.component.courseOffering.course.code,
        m.component.courseOffering.course.title,
        m.component.courseOffering.section,
        m.student.rollNumber,
        m.student.user.fullName,
        m.component.name,
        m.isAbsent ? 'AB' : String(m.marksObtained ?? ''),
        String(Number(m.component.maxMarks)),
        String(Number(m.component.weightage)),
        m.isAbsent ? 'Yes' : 'No',
        m.status,
      ]
        .map(csvEscape)
        .join(',')
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="lms-nitt-assessment-marks.csv"');
    res.status(200).send([header, ...rows].join('\r\n'));
  } catch (err) {
    next(err);
  }
});

export default router;
