import { randomUUID } from 'node:crypto';
import { prisma } from '../src/lib/prisma.js';

export async function panelFixture() {
  const key = randomUUID().slice(0, 8);
  const source = await prisma.user.findUniqueOrThrow({
    where: { email: 'phd2.cse@nitt.edu' },
    include: { studentProfile: true },
  });
  const { programmeId, departmentId } = source.studentProfile!;
  const allied = (await prisma.department.findUniqueOrThrow({ where: { code: 'ECE' } })).id;
  const users: string[] = [];
  let studentId = '';
  async function cleanup() {
    await prisma.$transaction(async (tx) => {
      if (studentId) {
        await tx.notification.deleteMany({ where: { entityId: studentId } });
        await tx.phdScholarCommittee.deleteMany({ where: { studentId } });
        await tx.userRoleAssignment.deleteMany({
          where: { scopeId: studentId, scopeType: 'PHD_COMMITTEE' },
        });
      }
      await tx.auditLog.deleteMany({
        where: { OR: [{ actorId: { in: users } }, { entityId: studentId }] },
      });
      await tx.studentProfile.deleteMany({ where: { userId: { in: users } } });
      await tx.facultyProfile.deleteMany({ where: { userId: { in: users } } });
      await tx.user.deleteMany({ where: { id: { in: users } } });
    });
  }
  try {
    const role = (code: string, scopeId: string) => ({
      create: { scopeType: 'DEPARTMENT' as const, scopeId, role: { connect: { code } } },
    });
    const make = (i: number) => ({
      fullName: 'Panel QA ' + key + ' ' + i,
      email: 'panel.' + key + '.' + i + '@nitt.edu',
      passwordHash: source.passwordHash,
    });
    const student = await prisma.user.create({
      data: {
        ...make(0),
        roleAssignments: role('STUDENT', departmentId),
        studentProfile: {
          create: {
            programmeId,
            departmentId,
            rollNumber: 'DC' + key,
            admissionYear: 2026,
            researchArea: 'Distributed systems',
          },
        },
      },
      include: { studentProfile: true },
    });
    users.push(student.id);
    studentId = student.studentProfile!.id;
    const staff = [];
    for (let i = 1; i <= 8; i++) {
      const dep = i >= 6 ? allied : departmentId;
      const user = await prisma.user.create({
        data: {
          ...make(i),
          roleAssignments: role(i === 8 ? 'HOD' : 'FACULTY', dep),
          facultyProfile: {
            create: {
              departmentId: dep,
              designation: i === 2 ? 'Professor' : 'Assistant Professor',
              employeeCode: key + '-' + i,
            },
          },
        },
        include: { facultyProfile: true },
      });
      users.push(user.id);
      staff.push({ id: user.facultyProfile!.id, userId: user.id, email: user.email });
    }
    return {
      studentId,
      studentEmail: student.email,
      roll: student.studentProfile!.rollNumber,
      staff,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
