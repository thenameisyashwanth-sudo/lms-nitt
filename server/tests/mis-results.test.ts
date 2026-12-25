import request from 'supertest';
import { expect, it } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const path = '/api/v1/mis-results/current';
async function login(account: string) {
  const response = await request(app).post('/api/v1/auth/login')
    .send({ email: account + '@nitt.edu', password: 'Nitt@2026' }).expect(200);
  return 'Bearer ' + response.body.data.accessToken;
}

it.each(['student.cse', 'phd.cse'])('matches only the current published MIS sample for %s', async account => {
  const token = await login(account);
  const response = await request(app).get(path).set('Authorization', token).expect(200);
  expect(response.headers['cache-control']).toContain('no-store');
  const data = response.body.data;
  expect(data.source).toBe('sample');
  expect(data.term).toBeTruthy();
  const student = await prisma.studentProfile.findFirstOrThrow({
    where: { user: { email: account + '@nitt.edu' } }
  });
  const entries = await prisma.enrolment.findMany({
    where: { studentId: student.id, isActive: true, courseOffering: {
      semester: { isActive: true, academicYear: { isCurrent: true } }
    } },
    include: { courseOffering: { include: { course: true } } }
  });
  expect(entries.length).toBeGreaterThan(0);
  expect(data.courses).toHaveLength(entries.length);
  for (const { courseOffering: offering } of entries) {
    const marks = await prisma.studentMark.findMany({
      where: { studentId: student.id, component: { courseOfferingId: offering.id } },
      include: { component: true }
    });
    const results = marks.filter(m => m.status === 'PUBLISHED' && m.publishedAt && m.publishedAt <= new Date()
      && (m.isAbsent || m.marksObtained !== null)).map(m => ({
      name: m.component.name, score: m.isAbsent ? null : Number(m.marksObtained),
      max: Number(m.component.maxMarks), published: m.publishedAt!.toISOString()
    }));
    const course = data.courses.find((c: {code:string;section:string}) =>
      c.code === offering.course.code && c.section === offering.section);
    expect(course.results).toHaveLength(results.length);
    expect(course.results).toEqual(expect.arrayContaining(results));
  }
  await request(app).get(path + '?studentId=other').set('Authorization', token).expect(400);
  await request(app).get(path + '?semesterId=previous').set('Authorization', token).expect(400);
});

it('denies access without a student login', async () => {
  await request(app).get(path).expect(401);
  for (const account of ['faculty.cse','hod.cse','dean.acad','admin']) {
    await request(app).get(path).set('Authorization', await login(account)).expect(403);
  }
});
