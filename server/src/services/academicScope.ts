import { Prisma, RoleCode, ScopeType } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { getAuthorizedDepartments } from '../middleware/auth.middleware.js';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import { AuthContext } from '../types/express.d.js';

export interface AcademicScopeResult {
  isInstituteWide: boolean;
  fullCounts: boolean;
  governedDepartmentIds: string[];
  visibleDepartmentIds: string[];
  visibleProgrammeIds: string[] | null;
  offeringIds: string[] | null;
}

function addPermDepts(auth: AuthContext, perm: string, target: Set<string>): boolean {
  const res = getAuthorizedDepartments(auth, perm);
  if (res === 'INSTITUTE') return true;
  for (const id of res) target.add(id);
  return false;
}

export async function resolveAcademicScope(auth: AuthContext): Promise<AcademicScopeResult> {
  const governedDepts = new Set<string>();
  let instGov = auth.assignments.some(a => a.scopeType === ScopeType.INSTITUTE &&
    (a.roleCode === RoleCode.ADMIN || a.roleCode === RoleCode.DEAN_ACADEMICS || a.roleCode === RoleCode.HOD));

  for (const perm of [
    'department:create',
    'department:edit',
    'programme:create',
    'programme:edit',
    'course:create',
    'course:edit',
    'course_offering:create',
    'course_offering:edit',
  ]) {
    if (addPermDepts(auth, perm, governedDepts)) {
      instGov = true;
    }
  }

  for (const a of auth.assignments) {
    if (a.roleCode === RoleCode.HOD && a.scopeType === ScopeType.DEPARTMENT && a.scopeId) {
      governedDepts.add(a.scopeId);
    }
  }

  if (instGov) {
    return {
      isInstituteWide: true,
      fullCounts: true,
      governedDepartmentIds: [],
      visibleDepartmentIds: [],
      visibleProgrammeIds: null,
      offeringIds: null,
    };
  }

  const visibleDepts = new Set<string>(governedDepts);
  const hasHodGovernance = governedDepts.size > 0;

  if (auth.user.facultyProfile) {
    visibleDepts.add(auth.user.facultyProfile.departmentId);
  }
  if (auth.user.studentProfile) {
    visibleDepts.add(auth.user.studentProfile.departmentId);
  }

  // Gather offering IDs for Faculty / Student / Offering-scoped delegations
  const offeringIdSet = new Set<string>();
  for (const a of auth.assignments) {
    if (a.scopeType === ScopeType.COURSE_OFFERING && a.scopeId) {
      offeringIdSet.add(a.scopeId);
    }
  }
  for (const d of auth.delegations) {
    const canonical = resolveCanonicalPermissionCode(d.permissionCode);
    if (
      d.scopeType === ScopeType.COURSE_OFFERING &&
      d.scopeId &&
      (canonical.startsWith('course_offering:') ||
        canonical.startsWith('enrolment:') ||
        canonical.startsWith('material:') ||
        canonical.startsWith('marks:') ||
        canonical.startsWith('assessment:'))
    ) {
      offeringIdSet.add(d.scopeId);
    }
    if (d.scopeType === ScopeType.DEPARTMENT && d.scopeId && canonical === 'course_offering:view') {
      governedDepts.add(d.scopeId);
      visibleDepts.add(d.scopeId);
    }
  }

  if (auth.user.facultyProfile && auth.activeAssignment?.scopeType !== ScopeType.COURSE_OFFERING) {
    const rows = await prisma.facultyCourseAssignment.findMany({
      where: { facultyId: auth.user.facultyProfile.id },
      select: { courseOfferingId: true },
    });
    for (const r of rows) offeringIdSet.add(r.courseOfferingId);
  }

  if (auth.user.studentProfile) {
    const rows = await prisma.enrolment.findMany({
      where: { studentId: auth.user.studentProfile.id, isActive: true },
      select: { courseOfferingId: true },
    });
    for (const r of rows) offeringIdSet.add(r.courseOfferingId);
  }

  const visibleProgrammeIds =
    !hasHodGovernance && !auth.user.facultyProfile && auth.user.studentProfile
      ? [auth.user.studentProfile.programmeId]
      : null;

  return {
    isInstituteWide: false,
    fullCounts: hasHodGovernance,
    governedDepartmentIds: Array.from(governedDepts),
    visibleDepartmentIds: Array.from(visibleDepts),
    visibleProgrammeIds,
    offeringIds: Array.from(offeringIdSet),
  };
}

export function buildCourseVisibilityWhere(
  scope: AcademicScopeResult
): Prisma.CourseWhereInput {
  if (scope.isInstituteWide) return {};
  const orClauses: Prisma.CourseWhereInput[] = [];
  if (scope.governedDepartmentIds.length > 0) {
    orClauses.push({ departmentId: { in: scope.governedDepartmentIds } });
  }
  if (scope.offeringIds && scope.offeringIds.length > 0) {
    orClauses.push({ offerings: { some: { id: { in: scope.offeringIds } } } });
  }
  return orClauses.length > 0 ? { OR: orClauses } : { id: { in: [] } };
}

export function buildOfferingVisibilityWhere(
  scope: AcademicScopeResult
): Prisma.CourseOfferingWhereInput {
  if (scope.isInstituteWide) return {};
  const orClauses: Prisma.CourseOfferingWhereInput[] = [];
  if (scope.governedDepartmentIds.length > 0) {
    orClauses.push({ course: { departmentId: { in: scope.governedDepartmentIds } } });
  }
  if (scope.offeringIds && scope.offeringIds.length > 0) {
    orClauses.push({ id: { in: scope.offeringIds } });
  }
  return orClauses.length > 0 ? { OR: orClauses } : { id: { in: [] } };
}
