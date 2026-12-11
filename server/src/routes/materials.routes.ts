import fs from 'fs';
import { AuditScope, MaterialStatus, Prisma, RoleCode, ScopeType } from '@prisma/client';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import {
  resolveStoredMaterialPath,
  removeStoredMaterialQuietly,
  storeUploadedMaterial,
  uploadMaterialMiddleware,
  validateUploadedFileMeta,
} from '../lib/materialStorage.js';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, parsePagination, sendSuccess } from '../lib/response.js';
import { authenticate, getWorkspaceAuthContext } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import { auditLog } from '../services/audit.service.js';
import { AuthContext } from '../types/express.d.js';

const router = Router();

const createMaterialSchema = z.object({
  courseOfferingId: z.string().uuid(),
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  category: z.string().trim().min(2).max(50).default('LECTURE_NOTES'),
  retentionUntil: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? new Date(v) : null))
    .refine((d) => d === null || !Number.isNaN(d.getTime()), 'Invalid retentionUntil date'),
  publish: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

const updateMaterialSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  category: z.string().trim().min(2).max(50).optional(),
  retentionUntil: z
    .union([z.string().trim(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v ? new Date(v) : null))
    .refine((d) => d === undefined || d === null || !Number.isNaN(d.getTime()), 'Invalid retentionUntil date'),
});

const publishMaterialSchema = z.object({
  publish: z.boolean(),
});

const archiveMaterialSchema = z.object({
  retentionAction: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

interface OfferingScopeInfo {
  id: string;
  departmentId: string;
}

interface UserMaterialCapabilities {
  canViewAllStatuses: boolean;
  canViewPublishedOnly: boolean;
  canViewTechnicalOnly: boolean;
  canEdit: boolean;
  canUploadVersion: boolean;
  canPublish: boolean;
  canArchiveAcademic: boolean;
  canArchiveRetention: boolean;
  canDownload: boolean;
}

function hasRoleAssignment(
  auth: AuthContext,
  roleCode: RoleCode,
  predicate?: (scopeType: ScopeType, scopeId: string | null) => boolean
): boolean {
  return auth.assignments.some(
    (a) => a.roleCode === roleCode && (!predicate || predicate(a.scopeType, a.scopeId))
  );
}

function hasDelegationForScope(
  auth: AuthContext,
  permissionCodes: string[],
  offeringId: string,
  departmentId: string
): boolean {
  const canonicalTargets = new Set(permissionCodes.map(resolveCanonicalPermissionCode));
  return auth.delegations.some((d) => {
    const dCanonical = resolveCanonicalPermissionCode(d.permissionCode);
    if (!canonicalTargets.has(dCanonical) && !permissionCodes.includes(d.permissionCode)) {
      return false;
    }
    if (d.scopeType === ScopeType.INSTITUTE) return true;
    if (d.scopeType === ScopeType.DEPARTMENT && d.scopeId === departmentId) return true;
    if (d.scopeType === ScopeType.COURSE_OFFERING && d.scopeId === offeringId) return true;
    return false;
  });
}

function getDelegatedMaterialScopes(auth: AuthContext) {
  const authoringOfferingIds = new Set<string>();
  const authoringDeptIds = new Set<string>();
  const viewPublishedOfferingIds = new Set<string>();
  const viewPublishedDeptIds = new Set<string>();
  const allOfferingIds = new Set<string>();
  const allDeptIds = new Set<string>();

  if (isAdminUser(auth)) {
    return {
      authoringOfferingIds,
      authoringDeptIds,
      viewPublishedOfferingIds,
      viewPublishedDeptIds,
      allOfferingIds,
      allDeptIds,
    };
  }

  const isStudentOnlyRole =
    hasRoleAssignment(auth, RoleCode.STUDENT) &&
    !hasRoleAssignment(auth, RoleCode.FACULTY) &&
    !hasRoleAssignment(auth, RoleCode.HOD) &&
    !hasRoleAssignment(auth, RoleCode.DEAN_ACADEMICS);

  const authoringPerms = new Set(['material:edit', 'material:publish', 'material:delete']);
  const viewPerm = 'material:view_published';

  for (const d of auth.delegations) {
    if (!d.scopeId) continue;
    const canonical = resolveCanonicalPermissionCode(d.permissionCode);
    const isAuthoring = !isStudentOnlyRole && authoringPerms.has(canonical);
    const isViewPublished = canonical === viewPerm;
    if (!isAuthoring && !isViewPublished) continue;

    if (d.scopeType === ScopeType.COURSE_OFFERING) {
      allOfferingIds.add(d.scopeId);
      if (isAuthoring) authoringOfferingIds.add(d.scopeId);
      if (isViewPublished) viewPublishedOfferingIds.add(d.scopeId);
    } else if (d.scopeType === ScopeType.DEPARTMENT) {
      allDeptIds.add(d.scopeId);
      if (isAuthoring) authoringDeptIds.add(d.scopeId);
      if (isViewPublished) viewPublishedDeptIds.add(d.scopeId);
    }
  }

  return {
    authoringOfferingIds,
    authoringDeptIds,
    viewPublishedOfferingIds,
    viewPublishedDeptIds,
    allOfferingIds,
    allDeptIds,
  };
}

async function getFacultyAssignedOfferingIds(auth: AuthContext): Promise<Set<string>> {
  const ids = new Set<string>();
  const hasFacultyRole = hasRoleAssignment(auth, RoleCode.FACULTY);
  if (!hasFacultyRole) return ids;

  for (const a of auth.assignments) {
    if (a.roleCode === RoleCode.FACULTY && a.scopeType === ScopeType.COURSE_OFFERING && a.scopeId) {
      ids.add(a.scopeId);
    }
  }

  if (auth.user.facultyProfile) {
    const dbAssignments = await prisma.facultyCourseAssignment.findMany({
      where: { facultyId: auth.user.facultyProfile.id },
      select: { courseOfferingId: true },
    });
    for (const row of dbAssignments) {
      ids.add(row.courseOfferingId);
    }
  }

  return ids;
}

async function getStudentEnrolledOfferingIds(auth: AuthContext): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!auth.user.studentProfile) return ids;
  const enrolments = await prisma.enrolment.findMany({
    where: { studentId: auth.user.studentProfile.id, isActive: true },
    select: { courseOfferingId: true },
  });
  for (const row of enrolments) {
    ids.add(row.courseOfferingId);
  }
  return ids;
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

function hasInstituteHod(_auth: AuthContext): boolean {
  // HOD is strictly department-scoped; institute-wide HOD elevation is disallowed.
  return false;
}

function isDeanAcademics(auth: AuthContext): boolean {
  return hasRoleAssignment(auth, RoleCode.DEAN_ACADEMICS, (st) => st === ScopeType.INSTITUTE);
}

function isAdminUser(auth: AuthContext): boolean {
  return hasRoleAssignment(auth, RoleCode.ADMIN, (st) => st === ScopeType.INSTITUTE);
}

async function resolveOfferingCapabilities(
  auth: AuthContext,
  offering: OfferingScopeInfo,
  cachedFacultyIds?: Set<string>,
  cachedEnrolledIds?: Set<string>
): Promise<UserMaterialCapabilities> {
  const facultyIds = cachedFacultyIds ?? (await getFacultyAssignedOfferingIds(auth));
  const enrolledIds = cachedEnrolledIds ?? (await getStudentEnrolledOfferingIds(auth));
  const hodDepts = getHodDepartmentIds(auth);

  const isAssignedFaculty = facultyIds.has(offering.id);
  const isDeptHod = hasInstituteHod(auth) || hodDepts.has(offering.departmentId);
  const isDean = isDeanAcademics(auth);
  const isAdmin = isAdminUser(auth);
  const isEnrolledStudent =
    hasRoleAssignment(auth, RoleCode.STUDENT) && enrolledIds.has(offering.id);

  const hasEditDelegation =
    !isAdmin &&
    !hasRoleAssignment(auth, RoleCode.STUDENT) &&
    hasDelegationForScope(auth, ['material:edit', 'materials.edit'], offering.id, offering.departmentId);

  const hasPublishDelegation =
    !isAdmin &&
    !hasRoleAssignment(auth, RoleCode.STUDENT) &&
    hasDelegationForScope(
      auth,
      ['material:publish', 'materials.publish'],
      offering.id,
      offering.departmentId
    );

  const hasDeleteDelegation =
    !isAdmin &&
    !hasRoleAssignment(auth, RoleCode.STUDENT) &&
    hasDelegationForScope(
      auth,
      ['material:delete', 'materials.delete'],
      offering.id,
      offering.departmentId
    );

  const hasViewPublishedDelegation =
    !isAdmin &&
    hasDelegationForScope(
      auth,
      ['material:view_published', 'materials.view_published'],
      offering.id,
      offering.departmentId
    );

  const hasAuthoringDelegation = hasEditDelegation || hasPublishDelegation || hasDeleteDelegation;
  const canViewAllStatuses = isAssignedFaculty || isDeptHod || isDean || hasAuthoringDelegation;
  const canViewPublishedOnly =
    !canViewAllStatuses && (isEnrolledStudent || hasViewPublishedDelegation);
  const canViewTechnicalOnly =
    !canViewAllStatuses && !canViewPublishedOnly && isAdmin && auth.permissionSet.has('material:view_metadata');

  const isDelegatedAcademic = !isAdmin && (hasAuthoringDelegation || hasViewPublishedDelegation);
  const canDownload =
    !isAdmin &&
    (((isAssignedFaculty || isDeptHod || isDean || isEnrolledStudent) &&
      auth.permissionSet.has('material:download')) ||
      isDelegatedAcademic);

  return {
    canViewAllStatuses,
    canViewPublishedOnly,
    canViewTechnicalOnly,
    canEdit: isAssignedFaculty || hasEditDelegation,
    canUploadVersion: isAssignedFaculty || hasEditDelegation,
    canPublish: isAssignedFaculty || hasPublishDelegation,
    canArchiveAcademic: isAssignedFaculty || hasDeleteDelegation,
    canArchiveRetention: isAdmin && auth.permissionSet.has('material:retention'),
    canDownload,
  };
}

function sanitizeVersion(
  v: {
    id: string;
    materialId: string;
    versionNumber: number;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    checksumSha256: string;
    changeNotes: string | null;
    uploadedById: string;
    createdAt: Date;
    uploadedBy?: { id: string; fullName: string; email: string };
  },
  technicalSupportOnly = false
) {
  return {
    id: v.id,
    materialId: v.materialId,
    versionNumber: v.versionNumber,
    fileName: v.fileName,
    mimeType: v.mimeType,
    fileSizeBytes: v.fileSizeBytes,
    ...(technicalSupportOnly ? {} : { checksumSha256: v.checksumSha256, changeNotes: v.changeNotes }),
    uploadedById: v.uploadedById,
    uploadedBy: v.uploadedBy,
    createdAt: v.createdAt,
  };
}

const offeringSelect = {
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
  semester: {
    select: {
      id: true,
      name: true,
      isActive: true,
      academicYear: { select: { id: true, label: true } },
    },
  },
} satisfies Prisma.CourseOfferingSelect;

/**
 * GET /api/v1/materials/contexts
 * Returns authorized course offerings & uploadable offering IDs for the current user.
 */
router.get('/contexts', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const workspaceAuth = getWorkspaceAuthContext(auth);
    const facultyIds = await getFacultyAssignedOfferingIds(workspaceAuth);
    const enrolledIds = hasRoleAssignment(workspaceAuth, RoleCode.STUDENT)
      ? await getStudentEnrolledOfferingIds(workspaceAuth)
      : new Set<string>();
    const hodDepts = getHodDepartmentIds(workspaceAuth);
    const delegated = getDelegatedMaterialScopes(auth);
    const isDean = isDeanAcademics(workspaceAuth);
    const isAdmin = isAdminUser(workspaceAuth);

    let where: Prisma.CourseOfferingWhereInput | null = null;

    if (isDean || hasInstituteHod(auth) || isAdmin) {
      where = {};
    } else {
      const orClauses: Prisma.CourseOfferingWhereInput[] = [];
      if (hodDepts.size > 0) {
        orClauses.push({ course: { departmentId: { in: Array.from(hodDepts) } } });
      }
      if (facultyIds.size > 0) {
        orClauses.push({ id: { in: Array.from(facultyIds) } });
      }
      if (enrolledIds.size > 0) {
        orClauses.push({ id: { in: Array.from(enrolledIds) } });
      }
      if (delegated.allDeptIds.size > 0) {
        orClauses.push({ course: { departmentId: { in: Array.from(delegated.allDeptIds) } } });
      }
      if (delegated.allOfferingIds.size > 0) {
        orClauses.push({ id: { in: Array.from(delegated.allOfferingIds) } });
      }
      if (orClauses.length === 0) {
        sendSuccess(res, {
          offerings: [],
          uploadableOfferingIds: [],
          isTechnicalSupportOnly: false,
          isStudentOnly: hasRoleAssignment(workspaceAuth, RoleCode.STUDENT),
        });
        return;
      }
      where = { OR: orClauses };
    }

    const offerings = await prisma.courseOffering.findMany({
      where,
      orderBy: [{ course: { code: 'asc' } }, { section: 'asc' }],
      select: offeringSelect,
    });

    const isAcademicViewer =
      isDean ||
      hasInstituteHod(auth) ||
      hodDepts.size > 0 ||
      facultyIds.size > 0 ||
      enrolledIds.size > 0 ||
      delegated.allDeptIds.size > 0 ||
      delegated.allOfferingIds.size > 0;

    sendSuccess(res, {
      offerings,
      uploadableOfferingIds: offerings
        .filter((o) => facultyIds.has(o.id))
        .map((o) => o.id),
      isTechnicalSupportOnly: isAdmin && !isAcademicViewer,
      isStudentOnly:
        hasRoleAssignment(workspaceAuth, RoleCode.STUDENT) &&
        !isDean &&
        !isAdmin &&
        hodDepts.size === 0 &&
        facultyIds.size === 0 &&
        delegated.authoringDeptIds.size === 0 &&
        delegated.authoringOfferingIds.size === 0,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/materials
 * Server-side paginated & Table B scoped list of learning materials.
 */
router.get('/', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const { page, limit, skip, search } = parsePagination(req);

    const courseOfferingId =
      typeof req.query.courseOfferingId === 'string' && req.query.courseOfferingId
        ? req.query.courseOfferingId
        : undefined;
    const semesterId =
      typeof req.query.semesterId === 'string' && req.query.semesterId
        ? req.query.semesterId
        : undefined;
    const departmentId =
      typeof req.query.departmentId === 'string' && req.query.departmentId
        ? req.query.departmentId
        : undefined;
    const category =
      typeof req.query.category === 'string' && req.query.category ? req.query.category : undefined;
    const rawStatus =
      typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;

    if (rawStatus && !Object.values(MaterialStatus).includes(rawStatus as MaterialStatus)) {
      throw new AppError(400, 'INVALID_STATUS', 'Invalid material status filter.');
    }

    const facultyIds = await getFacultyAssignedOfferingIds(auth);
    const enrolledIds = await getStudentEnrolledOfferingIds(auth);
    const hodDepts = getHodDepartmentIds(auth);
    const delegated = getDelegatedMaterialScopes(auth);
    const isDean = isDeanAcademics(auth);
    const isAdmin = isAdminUser(auth);

    const materialDelPerms = new Set([
      'material:edit',
      'material:publish',
      'material:delete',
    ]);
    let hasInstituteMatDel = false;
    const delegatedDeptIds = new Set<string>();
    const delegatedOfferingIds = new Set<string>();
    for (const d of auth.delegations) {
      const canonical = resolveCanonicalPermissionCode(d.permissionCode);
      if (!materialDelPerms.has(canonical)) continue;
      if (d.scopeType === ScopeType.INSTITUTE) hasInstituteMatDel = true;
      else if (d.scopeType === ScopeType.DEPARTMENT && d.scopeId) delegatedDeptIds.add(d.scopeId);
      else if (d.scopeType === ScopeType.COURSE_OFFERING && d.scopeId) delegatedOfferingIds.add(d.scopeId);
    }

    const hasAcademicRole =
      isDean ||
      hasInstituteHod(auth) ||
      hodDepts.size > 0 ||
      hasRoleAssignment(auth, RoleCode.FACULTY) ||
      hasRoleAssignment(auth, RoleCode.STUDENT);
    const hasAcademicScope =
      isDean ||
      hasInstituteHod(auth) ||
      hasInstituteMatDel ||
      hodDepts.size > 0 ||
      delegatedDeptIds.size > 0 ||
      delegatedOfferingIds.size > 0 ||
      facultyIds.size > 0 ||
      enrolledIds.size > 0 ||
      delegated.allDeptIds.size > 0 ||
      delegated.allOfferingIds.size > 0;

    const technicalSupportOnly = isAdmin && !hasAcademicRole && !hasAcademicScope;

    if (!hasAcademicRole && !hasAcademicScope && !(isAdmin && auth.permissionSet.has('material:view_metadata'))) {
      throw new AppError(403, 'FORBIDDEN', 'You are not authorized to view learning materials.');
    }

    const instituteWide = isDean || hasInstituteHod(auth) || hasInstituteMatDel || technicalSupportOnly;
    const scopeOrClauses: Prisma.LearningMaterialWhereInput[] = [];

    if (!instituteWide) {
      const allDeptIds = Array.from(new Set([...hodDepts, ...delegatedDeptIds]));
      if (allDeptIds.length > 0) {
        scopeOrClauses.push({
          courseOffering: { course: { departmentId: { in: allDeptIds } } },
        });
      }
      const allOfferingIds = Array.from(new Set([...facultyIds, ...delegatedOfferingIds]));
      if (allOfferingIds.length > 0) {
        scopeOrClauses.push({
          courseOfferingId: { in: allOfferingIds },
        });
      }
      if (delegated.authoringDeptIds.size > 0) {
        scopeOrClauses.push({
          courseOffering: { course: { departmentId: { in: Array.from(delegated.authoringDeptIds) } } },
        });
      }
      if (delegated.authoringOfferingIds.size > 0) {
        scopeOrClauses.push({
          courseOfferingId: { in: Array.from(delegated.authoringOfferingIds) },
        });
      }
      if (delegated.viewPublishedDeptIds.size > 0) {
        scopeOrClauses.push({
          courseOffering: { course: { departmentId: { in: Array.from(delegated.viewPublishedDeptIds) } } },
          status: MaterialStatus.PUBLISHED,
        });
      }
      if (delegated.viewPublishedOfferingIds.size > 0) {
        scopeOrClauses.push({
          courseOfferingId: { in: Array.from(delegated.viewPublishedOfferingIds) },
          status: MaterialStatus.PUBLISHED,
        });
      }
      if (enrolledIds.size > 0 && auth.permissionSet.has('material:view_published')) {
        scopeOrClauses.push({
          courseOfferingId: { in: Array.from(enrolledIds) },
          status: MaterialStatus.PUBLISHED,
        });
      }

      if (scopeOrClauses.length === 0) {
        sendSuccess(res, [], 200, {
          ...buildPaginationMeta(page, limit, 0),
          technicalSupportOnly,
        });
        return;
      }
    }

    const andFilters: Prisma.LearningMaterialWhereInput[] = instituteWide
      ? []
      : [{ OR: scopeOrClauses }];

    if (courseOfferingId) {
      andFilters.push({ courseOfferingId });
    }
    if (semesterId) {
      andFilters.push({ courseOffering: { semesterId } });
    }
    if (departmentId) {
      andFilters.push({ courseOffering: { course: { departmentId } } });
    }
    if (category) {
      andFilters.push({ category });
    }
    if (rawStatus) {
      andFilters.push({ status: rawStatus as MaterialStatus });
    }
    if (search) {
      andFilters.push({
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          { courseOffering: { course: { code: { contains: search, mode: 'insensitive' } } } },
          { courseOffering: { course: { title: { contains: search, mode: 'insensitive' } } } },
        ],
      });
    }

    const where: Prisma.LearningMaterialWhereInput = { AND: andFilters };

    const [total, items] = await Promise.all([
      prisma.learningMaterial.count({ where }),
      prisma.learningMaterial.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        include: {
          courseOffering: { select: offeringSelect },
          createdBy: { select: { id: true, fullName: true, email: true } },
          versions: {
            orderBy: { versionNumber: 'desc' },
            include: {
              uploadedBy: { select: { id: true, fullName: true, email: true } },
            },
          },
        },
      }),
    ]);

    const mapped = await Promise.all(
      items.map(async (item) => {
        const caps = await resolveOfferingCapabilities(
          auth,
          { id: item.courseOfferingId, departmentId: item.courseOffering.course.departmentId },
          facultyIds,
          enrolledIds
        );

        const totalFileSizeBytes = item.versions.reduce((sum, v) => sum + v.fileSizeBytes, 0);
        const latestVersion = item.versions[0] ?? null;

        if (caps.canViewTechnicalOnly) {
          return {
            id: item.id,
            courseOfferingId: item.courseOfferingId,
            courseOffering: item.courseOffering,
            title: item.title,
            category: item.category,
            status: item.status,
            retentionUntil: item.retentionUntil,
            archivedAt: item.archivedAt,
            createdAt: item.createdAt,
            updatedAt: item.updatedAt,
            versionCount: item.versions.length,
            latestVersionNumber: latestVersion?.versionNumber ?? 0,
            latestFileName: latestVersion?.fileName ?? null,
            totalFileSizeBytes,
            technicalSupportOnly: true,
            capabilities: caps,
          };
        }

        return {
          id: item.id,
          courseOfferingId: item.courseOfferingId,
          courseOffering: item.courseOffering,
          title: item.title,
          description: item.description,
          category: item.category,
          status: item.status,
          retentionUntil: item.retentionUntil,
          publishedAt: item.publishedAt,
          archivedAt: item.archivedAt,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          createdBy: item.createdBy,
          versionCount: item.versions.length,
          latestVersion: latestVersion ? sanitizeVersion(latestVersion) : null,
          totalFileSizeBytes,
          technicalSupportOnly: false,
          capabilities: caps,
        };
      })
    );

    sendSuccess(res, mapped, 200, {
      ...buildPaginationMeta(page, limit, total),
      technicalSupportOnly,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/materials/:id
 * Returns material details + full ordered versions[] history.
 */
router.get('/:id', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const id = String(req.params.id);

    const material = await prisma.learningMaterial.findUnique({
      where: { id },
      include: {
        courseOffering: { select: offeringSelect },
        createdBy: { select: { id: true, fullName: true, email: true } },
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: {
            uploadedBy: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
    });

    if (!material) {
      throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Learning material not found.');
    }

    const caps = await resolveOfferingCapabilities(auth, {
      id: material.courseOfferingId,
      departmentId: material.courseOffering.course.departmentId,
    });

    if (!caps.canViewAllStatuses && !caps.canViewPublishedOnly && !caps.canViewTechnicalOnly) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this learning material.');
    }

    if (caps.canViewPublishedOnly && material.status !== MaterialStatus.PUBLISHED) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Students may only view published learning materials.'
      );
    }

    const totalFileSizeBytes = material.versions.reduce((sum, v) => sum + v.fileSizeBytes, 0);

    if (caps.canViewTechnicalOnly) {
      sendSuccess(res, {
        id: material.id,
        courseOfferingId: material.courseOfferingId,
        courseOffering: material.courseOffering,
        title: material.title,
        category: material.category,
        status: material.status,
        retentionUntil: material.retentionUntil,
        archivedAt: material.archivedAt,
        createdAt: material.createdAt,
        updatedAt: material.updatedAt,
        versionCount: material.versions.length,
        totalFileSizeBytes,
        technicalSupportOnly: true,
        versions: material.versions.map((v) => sanitizeVersion(v, true)),
        capabilities: caps,
      });
      return;
    }

    sendSuccess(res, {
      id: material.id,
      courseOfferingId: material.courseOfferingId,
      courseOffering: material.courseOffering,
      title: material.title,
      description: material.description,
      category: material.category,
      status: material.status,
      retentionUntil: material.retentionUntil,
      publishedAt: material.publishedAt,
      archivedAt: material.archivedAt,
      createdAt: material.createdAt,
      updatedAt: material.updatedAt,
      createdBy: material.createdBy,
      versionCount: material.versions.length,
      totalFileSizeBytes,
      technicalSupportOnly: false,
      versions: material.versions.map((v) => sanitizeVersion(v, false)),
      capabilities: caps,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/materials
 * Multipart upload creating LearningMaterial + v1 inside a Prisma transaction.
 * Allowed ONLY for FACULTY assigned to that exact courseOfferingId.
 */
router.post(
  '/',
  authenticate,
  uploadMaterialMiddleware(async req => {
    if (!req.auth!.permissionSet.has('material:upload')) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to upload learning materials.');
    }
    const ids = await getFacultyAssignedOfferingIds(req.auth!);
    if (ids.size === 0) {
      throw new AppError(403, 'FORBIDDEN', 'Only faculty assigned to a course offering may upload materials.');
    }

    const queryOfferingId =
      typeof req.query.courseOfferingId === 'string' && req.query.courseOfferingId.trim()
        ? req.query.courseOfferingId.trim()
        : undefined;
    const bodyOfferingId =
      typeof req.body?.courseOfferingId === 'string' && req.body.courseOfferingId.trim()
        ? req.body.courseOfferingId.trim()
        : undefined;

    const preOfferingId = queryOfferingId ?? bodyOfferingId;
    if (preOfferingId !== undefined) {
      if (!z.string().uuid().safeParse(preOfferingId).success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid courseOfferingId.');
      }
      if (!ids.has(preOfferingId)) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only faculty assigned to this specific course offering may upload materials.'
        );
      }
    }
  }),
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      if (!req.file) {
        throw new AppError(400, 'FILE_REQUIRED', 'A material file is required.');
      }

      const fileMeta = validateUploadedFileMeta(req.file.originalname, req.file.mimetype);
      const queryOfferingId =
        typeof req.query.courseOfferingId === 'string' && req.query.courseOfferingId.trim()
          ? req.query.courseOfferingId.trim()
          : undefined;
      const bodyOfferingId =
        typeof req.body?.courseOfferingId === 'string' && req.body.courseOfferingId.trim()
          ? req.body.courseOfferingId.trim()
          : undefined;

      if (queryOfferingId && bodyOfferingId && queryOfferingId !== bodyOfferingId) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Course offering mismatch between query parameter and form body.'
        );
      }

      const input = createMaterialSchema.parse({
        ...req.body,
        courseOfferingId: bodyOfferingId ?? queryOfferingId,
      });

      const offering = await prisma.courseOffering.findUnique({
        where: { id: input.courseOfferingId },
        select: offeringSelect,
      });

      if (!offering) {
        throw new AppError(404, 'COURSE_OFFERING_NOT_FOUND', 'Course offering not found.');
      }

      const facultyIds = await getFacultyAssignedOfferingIds(auth);
      if (!facultyIds.has(offering.id) || !auth.permissionSet.has('material:upload')) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only faculty assigned to this specific course offering may upload materials.'
        );
      }

      const { storageKey, checksumSha256 } = await storeUploadedMaterial(req.file.path, fileMeta.ext);

      let created;
      try {
        created = await prisma.$transaction(async (tx) => {
          const now = new Date();
          const status = input.publish ? MaterialStatus.PUBLISHED : MaterialStatus.DRAFT;

          const material = await tx.learningMaterial.create({
            data: {
              courseOfferingId: offering.id,
              title: input.title,
              description: input.description ?? null,
              category: input.category.toUpperCase(),
              status,
              retentionUntil: input.retentionUntil ?? null,
              createdById: auth.user.id,
              publishedAt: input.publish ? now : null,
            },
          });

          const version = await tx.materialVersion.create({
            data: {
              materialId: material.id,
              versionNumber: 1,
              fileName: fileMeta.sanitizedName,
              mimeType: fileMeta.normalizedMime,
              fileSizeBytes: req.file!.size,
              storageKey,
              checksumSha256,
              changeNotes: 'Initial upload',
              uploadedById: auth.user.id,
            },
            include: {
              uploadedBy: { select: { id: true, fullName: true, email: true } },
            },
          });

          await auditLog({
            action: 'UPLOAD_MATERIAL',
            module: 'LEARNING_MATERIALS',
            auditScope: AuditScope.DEPARTMENT,
            departmentId: offering.course.departmentId,
            entityType: 'LearningMaterial',
            entityId: material.id,
            newValue: {
              courseOfferingId: offering.id,
              courseCode: offering.course.code,
              title: material.title,
              category: material.category,
              status: material.status,
              versionNumber: 1,
              fileName: version.fileName,
              fileSizeBytes: version.fileSizeBytes,
              checksumSha256: version.checksumSha256,
            },
            req,
            tx,
          });

          return { material, version };
        });
      } catch (err) {
        removeStoredMaterialQuietly(storageKey);
        throw err;
      }

      const caps = await resolveOfferingCapabilities(
        auth,
        { id: offering.id, departmentId: offering.course.departmentId },
        facultyIds
      );

      sendSuccess(
        res,
        {
          ...created.material,
          courseOffering: offering,
          versionCount: 1,
          totalFileSizeBytes: created.version.fileSizeBytes,
          latestVersion: sanitizeVersion(created.version),
          versions: [sanitizeVersion(created.version)],
          capabilities: caps,
        },
        201
      );
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/materials/:id
 * Edit material metadata (title, description, category, retentionUntil).
 */
router.patch('/:id', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const id = String(req.params.id);
    const input = updateMaterialSchema.parse(req.body);

    const existing = await prisma.learningMaterial.findUnique({
      where: { id },
      include: { courseOffering: { select: offeringSelect } },
    });

    if (!existing) {
      throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Learning material not found.');
    }

    if (existing.status === MaterialStatus.ARCHIVED) {
      throw new AppError(400, 'MATERIAL_ARCHIVED', 'Archived materials cannot be modified.');
    }

    const caps = await resolveOfferingCapabilities(auth, {
      id: existing.courseOfferingId,
      departmentId: existing.courseOffering.course.departmentId,
    });

    if (!caps.canEdit) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You do not have permission to edit this learning material.'
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.learningMaterial.update({
        where: { id: existing.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.category !== undefined ? { category: input.category.toUpperCase() } : {}),
          ...(input.retentionUntil !== undefined ? { retentionUntil: input.retentionUntil } : {}),
        },
      });

      await auditLog({
        action: 'UPDATE_MATERIAL',
        module: 'LEARNING_MATERIALS',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: existing.courseOffering.course.departmentId,
        entityType: 'LearningMaterial',
        entityId: existing.id,
        oldValue: {
          title: existing.title,
          description: existing.description,
          category: existing.category,
          retentionUntil: existing.retentionUntil,
        },
        newValue: {
          title: next.title,
          description: next.description,
          category: next.category,
          retentionUntil: next.retentionUntil,
        },
        req,
        tx,
      });

      return next;
    });

    sendSuccess(res, { ...updated, capabilities: caps });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/materials/:id/versions
 * Appends versionNumber = max + 1 without overwriting prior versions.
 */
router.post(
  '/:id/versions',
  authenticate,
  uploadMaterialMiddleware(async req => {
    const material = await prisma.learningMaterial.findUnique({
      where: { id: String(req.params.id) }, include: { courseOffering: { select: offeringSelect } },
    });
    if (!material) throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Learning material not found.');
    const caps = await resolveOfferingCapabilities(req.auth!, {
      id: material.courseOfferingId, departmentId: material.courseOffering.course.departmentId,
    });
    if (!caps.canUploadVersion) throw new AppError(403, 'FORBIDDEN', 'Version upload is restricted.');
    if (material.status === MaterialStatus.ARCHIVED) throw new AppError(400, 'MATERIAL_ARCHIVED', 'Material is archived.');
  }),
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id);

      if (!req.file) {
        throw new AppError(400, 'FILE_REQUIRED', 'A file is required to upload a new version.');
      }

      const fileMeta = validateUploadedFileMeta(req.file.originalname, req.file.mimetype);
      const changeNotes =
        typeof req.body?.changeNotes === 'string' && req.body.changeNotes.trim()
          ? req.body.changeNotes.trim().slice(0, 500)
          : null;

      const existing = await prisma.learningMaterial.findUnique({
        where: { id },
        include: {
          courseOffering: { select: offeringSelect },
        },
      });

      if (!existing) {
        throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Learning material not found.');
      }

      if (existing.status === MaterialStatus.ARCHIVED) {
        throw new AppError(400, 'MATERIAL_ARCHIVED', 'Cannot upload new versions to an archived material.');
      }

      const caps = await resolveOfferingCapabilities(auth, {
        id: existing.courseOfferingId,
        departmentId: existing.courseOffering.course.departmentId,
      });

      if (!caps.canUploadVersion) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You do not have permission to upload new versions for this material.'
        );
      }

      const { storageKey, checksumSha256 } = await storeUploadedMaterial(req.file.path, fileMeta.ext);

      let newVersion;
      try {
        newVersion = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM learning_materials WHERE id = ${existing.id} FOR UPDATE`;
          const fresh = await tx.learningMaterial.findUniqueOrThrow({
            where: { id: existing.id },
            select: { status: true },
          });
          if (fresh.status === MaterialStatus.ARCHIVED) {
            throw new AppError(409, 'MATERIAL_ARCHIVED', 'Cannot upload new versions to an archived material.');
          }
          const agg = await tx.materialVersion.aggregate({
            where: { materialId: existing.id },
            _max: { versionNumber: true },
          });
          const nextVersionNumber = (agg._max.versionNumber ?? 0) + 1;

          const createdVersion = await tx.materialVersion.create({
            data: {
              materialId: existing.id,
              versionNumber: nextVersionNumber,
              fileName: fileMeta.sanitizedName,
              mimeType: fileMeta.normalizedMime,
              fileSizeBytes: req.file!.size,
              storageKey,
              checksumSha256,
              changeNotes,
              uploadedById: auth.user.id,
            },
            include: {
              uploadedBy: { select: { id: true, fullName: true, email: true } },
            },
          });

          await tx.learningMaterial.update({
            where: { id: existing.id },
            data: { updatedAt: new Date() },
          });

          await auditLog({
            action: 'UPLOAD_MATERIAL_VERSION',
            module: 'LEARNING_MATERIALS',
            auditScope: AuditScope.DEPARTMENT,
            departmentId: existing.courseOffering.course.departmentId,
            entityType: 'MaterialVersion',
            entityId: createdVersion.id,
            oldValue: { versionNumber: agg._max.versionNumber ?? 0 },
            newValue: {
              materialId: existing.id,
              versionNumber: createdVersion.versionNumber,
              fileName: createdVersion.fileName,
              fileSizeBytes: createdVersion.fileSizeBytes,
              checksumSha256: createdVersion.checksumSha256,
              changeNotes: createdVersion.changeNotes,
            },
            req,
            tx,
          });

          return createdVersion;
        });
      } catch (err) {
        removeStoredMaterialQuietly(storageKey);
        throw err;
      }

      sendSuccess(res, sanitizeVersion(newVersion), 201);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/v1/materials/:id/publish
 * Toggles PUBLISHED <-> UNPUBLISHED.
 */
router.patch('/:id/publish', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const id = String(req.params.id);
    const { publish } = publishMaterialSchema.parse(req.body);

    const existing = await prisma.learningMaterial.findUnique({
      where: { id },
      include: { courseOffering: { select: offeringSelect } },
    });

    if (!existing) {
      throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Learning material not found.');
    }

    if (existing.status === MaterialStatus.ARCHIVED) {
      throw new AppError(400, 'MATERIAL_ARCHIVED', 'Archived materials cannot be published or unpublished.');
    }

    const caps = await resolveOfferingCapabilities(auth, {
      id: existing.courseOfferingId,
      departmentId: existing.courseOffering.course.departmentId,
    });

    if (!caps.canPublish) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Publishing requires assigned faculty rights or an active publication delegation.'
      );
    }

    const nextStatus = publish ? MaterialStatus.PUBLISHED : MaterialStatus.UNPUBLISHED;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.learningMaterial.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          publishedAt: publish ? existing.publishedAt ?? new Date() : existing.publishedAt,
        },
      });

      await auditLog({
        action: publish ? 'PUBLISH_MATERIAL' : 'UNPUBLISH_MATERIAL',
        module: 'LEARNING_MATERIALS',
        auditScope: AuditScope.DEPARTMENT,
        departmentId: existing.courseOffering.course.departmentId,
        entityType: 'LearningMaterial',
        entityId: existing.id,
        oldValue: { status: existing.status, publishedAt: existing.publishedAt },
        newValue: { status: next.status, publishedAt: next.publishedAt },
        req,
        tx,
      });

      return next;
    });

    sendSuccess(res, { ...updated, capabilities: caps });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/materials/:id/archive
 * Sets status = ARCHIVED and archivedAt = now().
 */
router.post('/:id/archive', authenticate, async (req: Request, res: Response, next) => {
  try {
    const auth = req.auth!;
    const id = String(req.params.id);
    const body = archiveMaterialSchema.parse(req.body ?? {});

    const existing = await prisma.learningMaterial.findUnique({
      where: { id },
      include: { courseOffering: { select: offeringSelect } },
    });

    if (!existing) {
      throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Learning material not found.');
    }

    if (existing.status === MaterialStatus.ARCHIVED) {
      throw new AppError(400, 'ALREADY_ARCHIVED', 'Material is already archived.');
    }

    const caps = await resolveOfferingCapabilities(auth, {
      id: existing.courseOfferingId,
      departmentId: existing.courseOffering.course.departmentId,
    });

    let isRetentionArchive = false;

    if (!caps.canArchiveAcademic) {
      if (!caps.canArchiveRetention) {
        throw new AppError(403, 'FORBIDDEN', 'You are not authorized to archive this material.');
      }

      const isExpired = Boolean(existing.retentionUntil && existing.retentionUntil <= new Date());
      const hasExplicitTechnicalReason =
        body.retentionAction === true && Boolean(body.reason && body.reason.trim().length >= 3);

      if (!isExpired && !hasExplicitTechnicalReason) {
        throw new AppError(
          403,
          'RETENTION_POLICY_REQUIRED',
          'Technical retention archive requires either an expired retention date or explicit retentionAction with reason.'
        );
      }
      isRetentionArchive = true;
    }

    const archived = await prisma.$transaction(async (tx) => {
      const next = await tx.learningMaterial.update({
        where: { id: existing.id },
        data: {
          status: MaterialStatus.ARCHIVED,
          archivedAt: new Date(),
        },
      });

      await auditLog({
        action: isRetentionArchive ? 'ARCHIVE_MATERIAL_RETENTION' : 'ARCHIVE_MATERIAL',
        module: 'LEARNING_MATERIALS',
        auditScope: isRetentionArchive ? AuditScope.SYSTEM : AuditScope.DEPARTMENT,
        departmentId: existing.courseOffering.course.departmentId,
        entityType: 'LearningMaterial',
        entityId: existing.id,
        oldValue: { status: existing.status, archivedAt: existing.archivedAt },
        newValue: {
          status: next.status,
          archivedAt: next.archivedAt,
          ...(isRetentionArchive ? { retentionAction: true, reason: body.reason ?? 'Retention expired' } : {}),
        },
        req,
        tx,
      });

      return next;
    });

    sendSuccess(res, { ...archived, capabilities: caps });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/materials/:id/versions/:versionId/download
 * Authenticated streaming download with MaterialAccessLog recording.
 * ADMIN without academic role receives 403 Forbidden.
 */
router.get(
  '/:id/versions/:versionId/download',
  authenticate,
  async (req: Request, res: Response, next) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id);
      const versionId = String(req.params.versionId);

      const material = await prisma.learningMaterial.findUnique({
        where: { id },
        include: {
          courseOffering: { select: offeringSelect },
        },
      });

      if (!material) {
        throw new AppError(404, 'MATERIAL_NOT_FOUND', 'Learning material not found.');
      }

      const version = await prisma.materialVersion.findFirst({
        where: { id: versionId, materialId: material.id },
      });

      if (!version) {
        throw new AppError(404, 'VERSION_NOT_FOUND', 'Material version not found.');
      }

      const caps = await resolveOfferingCapabilities(auth, {
        id: material.courseOfferingId,
        departmentId: material.courseOffering.course.departmentId,
      });

      if (!caps.canDownload) {
        throw new AppError(
          403,
          'FORBIDDEN',
          caps.canViewTechnicalOnly
            ? 'System Administrators do not have unrestricted access to learning material file contents.'
            : 'You are not authorized to download this learning material.'
        );
      }

      if (caps.canViewPublishedOnly && material.status !== MaterialStatus.PUBLISHED) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Students may only download published learning materials.'
        );
      }

      const filePath = resolveStoredMaterialPath(version.storageKey);
      if (!fs.existsSync(filePath)) {
        throw new AppError(404, 'FILE_MISSING', 'Stored material file could not be found.');
      }

      await prisma.materialAccessLog.create({
        data: {
          versionId: version.id,
          userId: auth.user.id,
          action: 'DOWNLOAD',
        },
      });

      const safeDownloadName = version.fileName.replace(/[\r\n"]/g, '_');
      res.setHeader('Content-Type', version.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName.replace(/[^a-zA-Z0-9._ -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeDownloadName).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`);
      res.setHeader('Content-Length', String(version.fileSizeBytes));
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const stream = fs.createReadStream(filePath);
      stream.on('error', (streamErr) => {
        if (!res.headersSent) {
          next(streamErr);
        }
      });
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
