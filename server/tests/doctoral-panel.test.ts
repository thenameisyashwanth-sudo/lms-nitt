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

it('appoints the guide, routes directly to Dean with HoD copy and grants only the five appointed seats', async () => {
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
    for (const token of [student, dean, nominee, other]) await post(token, assign).expect(403);
    await post(hod, { ...assign, guideId: x.id }).expect(400);
    await post(hod, assign).expect(200);
    await post(hod, assign).expect(409);
    const proposal = {
      action: 'submit',
      revision: 1,
      chairId: chair.id,
      internalIds: [a.id, b.id, c.id],
      alliedIds: [x.id, y.id],
    };
    for (const token of [hod, student, dean, nominee]) await post(token, proposal).expect(403);
    for (const changes of [
      { chairId: outside.id },
      { internalIds: [guide.id, b.id, c.id] },
      { alliedIds: [x.id, x.id] },
      { internalIds: [a.id, b.id] },
      { internalIds: [a.id, b.id, outside.id] },
    ]) {
      await post(supervisor, { ...proposal, ...changes }).expect(400);
    }
    await post(supervisor, proposal).expect(200);
    expect((await get(dean).expect(200)).body.data.internalIds).toEqual(proposal.internalIds);
    expect((await get(hod).expect(200)).body.data.alliedIds).toEqual(proposal.alliedIds);
    for (const token of [student, nominee, other]) await get(token).expect(403);
    expect(await list(nominee)).toBeUndefined();
    expect(
      await prisma.notification.count({
        where: {
          entityId: studentId,
          user: { email: 'hod.cse@nitt.edu' },
          title: 'Doctoral panel sent to the Dean',
        },
      }),
    ).toBe(1);
    expect(
      await prisma.notification.count({
        where: {
          entityId: studentId,
          user: { email: 'dean.acad@nitt.edu' },
          title: 'Doctoral panel submitted',
        },
      }),
    ).toBe(1);
    expect(JSON.stringify(await list(student))).not.toContain(c.id);
    const select = { action: 'constitute', internalIds: [a.id, b.id], alliedId: x.id, revision: 2 };
    for (const token of [hod, student, nominee, supervisor]) await post(token, select).expect(403);
    await request(app)
      .post(base + '/' + studentId + '/committee')
      .set('Authorization', dean)
      .send({ facultyId: c.id, committeeRole: 'CHAIR' })
      .expect(409);
    await post(dean, { ...select, internalIds: [a.id, a.id] }).expect(400);
    await post(dean, { ...select, alliedId: outside.id }).expect(400);
    await post(dean, { action: 'return', revision: 2, reason: 'Please review the nominees.' }).expect(
      200,
    );
    await post(supervisor, { ...proposal, revision: 3 }).expect(200);
    await post(dean, select).expect(409);
    await prisma.user.update({ where: { id: a.userId }, data: { isActive: false } });
    await post(dean, { ...select, revision: 4 }).expect(400);
    expect(await prisma.phdScholarCommittee.count({ where: { studentId } })).toBe(1);
    await prisma.user.update({ where: { id: a.userId }, data: { isActive: true } });
    const calls = await Promise.all([1, 2].map(() => post(dean, { ...select, revision: 4 })));
    expect(calls.map((r) => r.status).sort()).toEqual([200, 409]);
    const scholar = await list(student);
    expect(scholar.panel.status).toBe('CONSTITUTED');
    expect(scholar.committees.map((m: { facultyId: string }) => m.facultyId).sort()).toEqual(
      [guide.id, chair.id, a.id, b.id, x.id].sort(),
    );
    expect((await list(member)).canRecordEvaluation).toBe(true);
    expect(await list(nominee)).toBeUndefined();
    expect((await list(hod)).canRecordEvaluation).toBe(false);
    expect(
      await prisma.userRoleAssignment.count({
        where: { scopeType: 'PHD_COMMITTEE', scopeId: studentId },
      }),
    ).toBe(5);
    expect(
      await prisma.notification.count({
        where: { entityId: studentId, title: 'Doctoral committee constituted' },
      }),
    ).toBe(6);
    expect(
      await prisma.notification.count({
        where: { entityId: studentId, userId: { in: [c.userId, y.userId] } },
      }),
    ).toBe(0);
    expect(
      await prisma.auditLog.count({ where: { entityId: studentId, entityType: 'DoctoralPanel' } }),
    ).toBe(5);
  } finally {
    await cleanup();
  }
});

it('accepts a pre-existing guide without a new HoD action and rejects a revoked guide', async () => {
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
    await submit().expect(200);
  } finally {
    await cleanup();
  }
});
