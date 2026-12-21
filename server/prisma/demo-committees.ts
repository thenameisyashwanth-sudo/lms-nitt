import assert from 'node:assert/strict';
import type { Prisma } from '@prisma/client';
import { appoint, directory } from '../src/routes/doctoralPanel.js';

// Called inside the local-only department seed transaction. Never reset a live proposal.
export async function seedCommittees(tx: Prisma.TransactionClient, codes: string[], passwordHash: string) {
  const staff = await directory(tx);
  const emails = await tx.user.findMany({
    where: { id: { in: staff.map(f => f.userId) } }, select: { id: true, email: true },
  });
  const person = (code: string, prefix: string) => {
    const id = emails.find(u => u.email === prefix + '.' + code.toLowerCase() + '@nitt.edu')?.id;
    const f = staff.find(f => f.userId === id);
    assert(f && f.code === code, 'Missing demo faculty ' + prefix + '.' + code);
    return f;
  };
  const examples = [
    { code: 'ARCH', name: 'Tara Menon', revision: 0 },
    { code: 'MECH', name: 'Ravi Anand', revision: 1 },
    { code: 'ECE', name: 'Nila Raman', revision: 2 },
  ];
  const hosts = codes.filter(c => c !== 'CSE');
  for (const [index, code] of codes.entries()) {
    const example = examples.find(e => e.code === code);
    for (const second of [false, true]) {
      if (second && !example && code !== 'CSE') continue;
      const email = (second ? 'phd2.' : 'phd.') + code.toLowerCase() + '@nitt.edu';
      const rollNumber = code === 'CSE' ? (second ? '406125004' : '406125003')
        : '49' + String(index).padStart(2, '0') + (second ? '26007' : '25006');
      const revision = second && example ? example.revision : 3;
      if (second && example) {
        if (await tx.user.findUnique({ where: { email } })) continue;
        const programme = await tx.programme.findUniqueOrThrow({ where: { code: 'DEMO-PHD-' + code } });
        const { departmentId } = programme;
        await tx.user.create({ data: {
          email, passwordHash, fullName: example.name,
          roleAssignments: { create: { role: { connect: { code: 'STUDENT' } }, scopeType: 'DEPARTMENT', scopeId: departmentId } },
          studentProfile: { create: {
            departmentId, programmeId: programme.id, rollNumber, admissionYear: 2026, currentSemester: 1,
            section: 'B', provisionalRegDate: new Date('2026-08-01'), phdMode: 'PART_TIME', researchStage: 'COURSEWORK',
          } },
        } });
      }
      const s = await tx.studentProfile.findFirst({
        where: { rollNumber, user: { email }, department: { code }, programme: { level: 'PHD' } },
        include: { doctoralPanel: true, phdCommittees: true },
      });
      if (!s || s.doctoralPanel) continue;
      const studentId = s.id;
      const firstCse = code === 'CSE' && !second;
      const guide = person(code, firstCse ? 'faculty2' : 'faculty');
      const others = hosts.filter(c => c !== code);
      const chair = person(firstCse ? code : others[index % others.length], 'hod');
      const internal = [person(code, firstCse ? 'faculty' : 'faculty2'), person(code, 'faculty3'),
        person(code, code === 'CSE' ? 'faculty4' : 'hod')];
      const allied = [1, 2].map(n => person(others[(index+n) % others.length], 'faculty2'));
      assert(chair.professor && new Set([guide, chair, ...internal, ...allied].map(f => f.id)).size === 7);
      const seats = [
        [guide, 'GUIDE'], [chair, 'CHAIRPERSON'], [internal[0], 'SAME_DEPT_MEMBER'],
        [internal[1], 'SAME_DEPT_MEMBER'], [allied[0], 'ALLIED_DEPT_MEMBER'],
      ] as const;
      const expected = firstCse ? seats.slice(1, 3) : seats.slice(0, second && example ? 0 : 1);
      if (s.phdCommittees.length !== expected.length || !expected.every(([f, role]) =>
        s.phdCommittees.some(m => m.facultyId === f.id && m.committeeRole === role))) {
        console.log('Preserved modified appointments for', rollNumber);
        continue;
      }
      for (const [f, role] of seats.slice(0, revision === 3 ? 5 : Math.min(1, revision))) {
        if (!s.phdCommittees.some(m => m.facultyId === f.id)) await appoint(tx, studentId, f, role);
      }
      const now = new Date();
      if (revision) await tx.doctoralPanel.create({ data: {
        studentId, guideId: guide.id, revision,
        chairId: revision >= 2 ? chair.id : null,
        internalIds: revision >= 2 ? internal.map(f => f.id) : [],
        alliedIds: revision >= 2 ? allied.map(f => f.id) : [],
        submittedAt: revision >= 2 ? now : null, constitutedAt: revision === 3 ? now : null,
      } });
      await tx.auditLog.create({ data: {
        action: 'SEED_DOCTORAL_DEMO', module: 'ACADEMIC_DATA', auditScope: 'DEPARTMENT',
        departmentId: s.departmentId, entityType: 'StudentProfile', entityId: studentId, newValue: { revision },
      } });
      console.log(rollNumber, ['Awaiting guide','Awaiting proposal','Awaiting Dean','Constituted'][revision]);
    }
  }
}
