import { Prisma } from '@prisma/client';
import type { AuthContext } from '../types/express.d.js';

export function enrolmentVisibility(auth: AuthContext): Prisma.EnrolmentWhereInput {
  const clauses: Prisma.EnrolmentWhereInput[] = [];
  if (auth.user.studentProfile) clauses.push({ studentId: auth.user.studentProfile.id });
  if (
    auth.user.facultyProfile &&
    auth.activeAssignment?.scopeType !== 'COURSE_OFFERING' &&
    auth.assignments.some((a) => a.roleCode === 'FACULTY' && a.permissions.includes('enrolment:view'))
  ) {
    clauses.push({
      courseOffering: {
        facultyAssignments: { some: { facultyId: auth.user.facultyProfile.id } },
      },
    });
  }
  const grants = [
    ...auth.assignments.filter(a => a.roleCode !== 'STUDENT' && a.permissions.includes('enrolment:view')),
    ...auth.delegations.filter(d => d.permissionCode === 'enrolment:view'),
  ];
  for (const grant of grants) {
    if (grant.scopeType === 'INSTITUTE') {
      if ('roleCode' in grant && grant.roleCode === 'FACULTY') continue;
      return {};
    }
    if (!grant.scopeId) continue;
    if (grant.scopeType === 'COURSE_OFFERING') clauses.push({ courseOfferingId: grant.scopeId });
    if (grant.scopeType === 'DEPARTMENT') {
      if ('roleCode' in grant && grant.roleCode === 'FACULTY') {
        if (auth.user.facultyProfile) clauses.push({ courseOffering: {
          course: { departmentId: grant.scopeId },
          facultyAssignments: { some: { facultyId: auth.user.facultyProfile.id } },
        } });
      } else clauses.push({ courseOffering: { course: { departmentId: grant.scopeId } } });
    }
  }
  return { OR: clauses };
}
