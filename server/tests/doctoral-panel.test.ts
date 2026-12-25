import request from 'supertest';
import { expect, it } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { panelFixture } from './panelFixture.js';

async function login(email: string) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'Nitt@2026' })
    .expect(200);
  return 'Bearer ' + res.body.data.accessToken;
}

it('keeps guide allotment and committee selection outside the LMS',async()=>{
  const { studentId, studentEmail, staff, cleanup } = await panelFixture();
  try {
    const [guide, chair, a, b, c, x, y, outside] = staff;
    const [hod, dean, student, supervisor, nominee, other, member] = await Promise.all(
      [
        'hod.cse@nitt.edu',
        'dean.acad@nitt.edu',
        studentEmail,
        guide.email,
        c.email,
        outside.email,
        a.email,
      ].map(login),
    );
    const base = '/api/v1/phd/scholars';
    const path = base + '/' + studentId + '/panel';
    const post = (token: string, body: object) =>
      request(app).post(path).set('Authorization', token).send(body);
    const get = (token: string) => request(app).get(path).set('Authorization', token);
    const list = async (token: string) =>
      (await request(app).get(base).set('Authorization', token).expect(200)).body.data.find(
        (s: { id: string }) => s.id === studentId,
      );
    const assign = { action: 'assign', guideId: guide.id, revision: 0 };
    for (const token of [student, dean, nominee, other, hod, supervisor]) {
      await get(token).expect(403);
      await post(token, assign).expect(403);
    }
    const proposal = {
      action: 'submit',
      revision: 1,
      chairId: chair.id,
      internalIds: [a.id, b.id, c.id],
      alliedIds: [x.id, y.id],
    };
    for (const token of [hod, student, dean, nominee]) await post(token, proposal).expect(403);
    await post(supervisor,proposal).expect(403);
    await post(dean,{action:'select',revision:1}).expect(403);
    expect((await list(student)).committees).toEqual([]);
    expect((await list(hod)).canRecordEvaluation).toBe(false);
    expect(await prisma.phdScholarCommittee.count({where:{studentId}})).toBe(0);
    expect(await prisma.auditLog.count({where:{entityId:studentId,entityType:'DoctoralPanel'}})).toBe(0);
    expect(await prisma.notification.count({where:{entityId:studentId,userId:guide.userId}})).toBe(0);
  } finally {
    await cleanup();
  }
});

it('neither current nor revoked guides can submit panels in LMS',async()=>{
  const { studentId, staff, cleanup } = await panelFixture();
  try {
    const [guide, chair, a, b, c, x, y] = staff;
    await prisma.phdScholarCommittee.create({
      data: { studentId, facultyId: guide.id, committeeRole: 'GUIDE' },
    });
    const role = await prisma.userRoleAssignment.create({
      data: {
        userId: guide.userId,
        scopeType: 'PHD_COMMITTEE',
        scopeId: studentId,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { code: 'FACULTY' } })).id,
      },
    });
    const auth = await login(guide.email);
    const path = '/api/v1/phd/scholars/' + studentId + '/panel';
    const submit = () =>
      request(app)
        .post(path)
        .set('Authorization', auth)
        .send({
          action: 'submit',
          revision: 0,
          chairId: chair.id,
          internalIds: [a.id, b.id, c.id],
          alliedIds: [x.id, y.id],
        });
    await prisma.userRoleAssignment.update({ where: { id: role.id }, data: { isActive: false } });
    await submit().expect(403);
    await prisma.userRoleAssignment.update({ where: { id: role.id }, data: { isActive: true } });
    await submit().expect(403);
  } finally {
    await cleanup();
  }
});
