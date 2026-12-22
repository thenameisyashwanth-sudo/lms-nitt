import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect, it } from 'vitest';
import { loadAuthContext } from '../src/middleware/auth.middleware.js';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { signAccessToken } from '../src/routes/auth.routes.js';

const root = '/api/v1/student-records';
const bearer = (u: { id: string; email: string; tokenVersion: number }) =>
  'Bearer ' + signAccessToken(u.id, u.email, u.tokenVersion);

it.each(['DIRECTOR', 'REGISTRAR'] as const)('%s has no live application access', async (code) => {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  const office = await prisma.user.create({
    data: {
      fullName: 'Test office',
      email: randomUUID() + '@nitt.edu',
      passwordHash: 'disabled',
    },
  });
  const auth = bearer(office);
  const lookup = (query: string) =>
    request(app)
      .post(root + '/search')
      .set('Authorization', auth)
      .send({ query });
  try {
    await prisma.userRoleAssignment.create({
      data: { userId: office.id, roleId: role.id, scopeType: 'INSTITUTE' },
    });
    expect(await loadAuthContext(office.id)).toBeNull();
    await lookup('CSE').expect(403);
    await request(app).get('/api/v1/calendar').set('Authorization', auth).expect(401);
  } finally {
    await prisma.auditLog.deleteMany({ where: { actorId: office.id } });
    await prisma.user.delete({ where: { id: office.id } });
  }
});

it('disables directory and individual records for all roles', async () => {
  await request(app)
    .post(root + '/search')
    .send({ query: 'CSE' })
    .expect(403);
  for (const email of ['student.cse', 'phd.cse', 'faculty.cse', 'hod.cse', 'admin', 'dean.acad']) {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: email + '@nitt.edu' } });
    await request(app)
      .post(root + '/search')
      .set('Authorization', bearer(user))
      .send({ query: 'CSE' })
      .expect(403);
    await request(app)
      .post(root + '/directory')
      .set('Authorization', bearer(user))
      .send({ query: 'CSE' })
      .expect(403);
    await request(app)
      .get(root + '/' + randomUUID())
      .set('Authorization', bearer(user))
      .expect(403);
  }
});
