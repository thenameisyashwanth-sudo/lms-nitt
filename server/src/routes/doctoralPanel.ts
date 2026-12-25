import { Prisma } from '@prisma/client';
type Tx = Prisma.TransactionClient;
// Helpers for creating local demonstration records only.
const active = { isActive: true, revokedAt: null };
export async function directory(tx: Tx, ids?: string[], departmentId?: string) {
  const faculty = await tx.facultyProfile.findMany({
    where: {
      departmentId,
      id: ids ? { in: ids } : undefined,
      user: {
        isActive: true,
        roleAssignments: { some: { ...active, role: { code: { in: ['FACULTY', 'HOD'] } } } },
      },
    },
    select: {
      id: true,
      userId: true,
      designation: true,
      departmentId: true,
      department: { select: { code: true } },
      user: { select: { fullName: true } },
    },
    orderBy: { user: { fullName: 'asc' } },
  });
  return faculty.map((f) => ({
    id: f.id,
    userId: f.userId,
    name: f.user.fullName,
    departmentId: f.departmentId,
    code: f.department.code,
    designation: f.designation,
    professor: /^professor\b/i.test(f.designation.trim()),
  }));
}

export async function appoint(
  tx: Tx,
  studentId: string,
  member: { id: string; userId: string },
  committeeRole: string,
) {
  await tx.phdScholarCommittee.create({ data: { studentId, facultyId: member.id, committeeRole } });
  const role = await tx.role.findUniqueOrThrow({ where: { code: 'FACULTY' } });
  const seat = {
    userId: member.userId,
    roleId: role.id,
    scopeType: 'PHD_COMMITTEE' as const,
    scopeId: studentId,
  };
  if (!(await tx.userRoleAssignment.findFirst({ where: { ...seat, ...active } }))) {
    await tx.userRoleAssignment.create({ data: seat });
  }
}
