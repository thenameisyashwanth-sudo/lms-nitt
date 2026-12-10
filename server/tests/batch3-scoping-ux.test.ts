import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

interface LoginState {
  token: string;
  userId: string;
}

async function loginAs(email: string, password = 'Nitt@2026'): Promise<LoginState> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return {
    token: res.body.data.accessToken,
    userId: res.body.data.user.id,
  };
}

describe('LMS-NITT Batch 3 — Role-Scoped Academics, Dashboard, Reports & Operational Controls', () => {
  let admin: LoginState;
  let dean: LoginState;
  let hodCse: LoginState;
  let facultyCse: LoginState;
  let studentCse: LoginState;

  let cseDeptId: string;
  let eceDeptId: string;
  let activeSemesterId: string;
  let cs301OfferingId: string;
  let stuEnrolledCodes: string[] = [];

  beforeAll(async () => {
    admin = await loginAs('admin@nitt.edu');
    dean = await loginAs('dean.acad@nitt.edu');
    hodCse = await loginAs('hod.cse@nitt.edu');
    facultyCse = await loginAs('faculty.cse@nitt.edu');
    studentCse = await loginAs('student.cse@nitt.edu');

    const [cse, ece, activeSem, cs301, stuEnrolments] = await Promise.all([
      prisma.department.findUniqueOrThrow({ where: { code: 'CSE' } }),
      prisma.department.findUniqueOrThrow({ where: { code: 'ECE' } }),
      prisma.semester.findFirstOrThrow({ where: { isActive: true } }),
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS301' } } }),
      prisma.enrolment.findMany({
        where: { student: { userId: studentCse.userId }, isActive: true },
        select: { courseOffering: { select: { course: { select: { code: true } } } } },
      }),
    ]);
    cseDeptId = cse.id;
    eceDeptId = ece.id;
    activeSemesterId = activeSem.id;
    cs301OfferingId = cs301.id;
    stuEnrolledCodes = stuEnrolments.map((e) => e.courseOffering.course.code).sort();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('1. Academics endpoints strictly isolate Student, Faculty, and HoD scopes', async () => {
    // Student sees only CSE department (no student/faculty counts), only own programme, and only enrolled CS301
    const [stuDepts, stuProgs, stuCourses, stuOfferings] = await Promise.all([
      request(app).get('/api/v1/departments').set('Authorization', `Bearer ${studentCse.token}`),
      request(app).get('/api/v1/programmes').set('Authorization', `Bearer ${studentCse.token}`),
      request(app).get('/api/v1/courses').set('Authorization', `Bearer ${studentCse.token}`),
      request(app).get('/api/v1/course-offerings').set('Authorization', `Bearer ${studentCse.token}`),
    ]);

    expect(stuDepts.status).toBe(200);
    expect(stuDepts.body.data.map((d: { code: string }) => d.code)).toEqual(['CSE']);
    expect(stuDepts.body.data[0]._count?.students).toBeUndefined();

    expect(stuProgs.status).toBe(200);
    expect(stuProgs.body.data).toHaveLength(1);
    expect(stuProgs.body.data[0].code).toBe('BTECH-CSE');

    expect(stuCourses.status).toBe(200);
    expect(stuCourses.body.data.map((c: { code: string }) => c.code).sort()).toEqual(
      stuEnrolledCodes
    );
    expect(stuCourses.body.data.map((c: { code: string }) => c.code)).not.toContain('EC301');
    expect(stuCourses.body.data.map((c: { code: string }) => c.code)).not.toContain('CS303');

    expect(stuOfferings.status).toBe(200);
    expect(
      stuOfferings.body.data.map((o: { course: { code: string } }) => o.course.code).sort()
    ).toEqual(stuEnrolledCodes);

    // Faculty sees only CSE department (no internal counts) and only assigned CS302
    const [facDepts, facCourses, facOfferings] = await Promise.all([
      request(app).get('/api/v1/departments').set('Authorization', `Bearer ${facultyCse.token}`),
      request(app).get('/api/v1/courses').set('Authorization', `Bearer ${facultyCse.token}`),
      request(app).get('/api/v1/course-offerings').set('Authorization', `Bearer ${facultyCse.token}`),
    ]);
    expect(facDepts.status).toBe(200);
    expect(facDepts.body.data.map((d: { code: string }) => d.code)).toEqual(['CSE']);
    expect(facDepts.body.data[0]._count?.students).toBeUndefined();
    expect(facCourses.body.data.map((c: { code: string }) => c.code)).toEqual(['CS302']);
    expect(facOfferings.body.data.map((o: { course: { code: string } }) => o.course.code)).toEqual([
      'CS302',
    ]);

    // HoD CSE sees only CSE on /departments, gets 403 on ECE detail / programmes
    const [hodDepts, hodEceDetail, hodEceProgs] = await Promise.all([
      request(app).get('/api/v1/departments').set('Authorization', `Bearer ${hodCse.token}`),
      request(app).get(`/api/v1/departments/${eceDeptId}`).set('Authorization', `Bearer ${hodCse.token}`),
      request(app)
        .get(`/api/v1/programmes?departmentId=${eceDeptId}`)
        .set('Authorization', `Bearer ${hodCse.token}`),
    ]);
    expect(hodDepts.status).toBe(200);
    expect(hodDepts.body.data.map((d: { code: string }) => d.code)).toEqual(['CSE']);
    expect(hodDepts.body.data[0]._count?.students).toBeTypeOf('number');
    expect(hodEceDetail.status).toBe(403);
    expect(hodEceProgs.status).toBe(403);
  });

  it('2. Dashboard summary returns role-specific metrics and excludes schedules for Admin', async () => {
    const [adminDash, facDash, stuDash, hodDash] = await Promise.all([
      request(app).get('/api/v1/dashboard/summary?dayOfWeek=1').set('Authorization', `Bearer ${admin.token}`),
      request(app).get('/api/v1/dashboard/summary?dayOfWeek=1').set('Authorization', `Bearer ${facultyCse.token}`),
      request(app).get('/api/v1/dashboard/summary?dayOfWeek=1').set('Authorization', `Bearer ${studentCse.token}`),
      request(app).get('/api/v1/dashboard/summary?dayOfWeek=1').set('Authorization', `Bearer ${hodCse.token}`),
    ]);

    expect(adminDash.status).toBe(200);
    expect(adminDash.body.data.todaysSchedule).toEqual([]);
    expect(adminDash.body.data.systemSummary.totalAuditEvents).toBeGreaterThanOrEqual(1);

    expect(facDash.status).toBe(200);
    expect(facDash.body.data.facultySummary.assignedCoursesCount).toBeGreaterThanOrEqual(1);
    expect(facDash.body.data.facultySummary.enrolledStudentsCount).toBeGreaterThanOrEqual(1);

    expect(stuDash.status).toBe(200);
    expect(stuDash.body.data.studentSummary.enrolledCoursesCount).toBeGreaterThanOrEqual(1);
    expect(stuDash.body.data.studentSummary.availableMaterialsCount).toBeGreaterThanOrEqual(1);

    expect(hodDash.status).toBe(200);
    expect(hodDash.body.data.counts.departments).toBe(1);
    expect(hodDash.body.data.timetableGovernance.publishedTimetables).toBeGreaterThanOrEqual(1);
  });

  it('3. Administrative reports filter by semesterId, expose unique user counts, and classify student timetable exports cleanly', async () => {
    const semRep = await request(app)
      .get(`/api/v1/reports/administrative?semesterId=${activeSemesterId}`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(semRep.status).toBe(200);
    expect(semRep.body.data.selectedSemesterId).toBe(activeSemesterId);
    expect(Array.isArray(semRep.body.data.semesters)).toBe(true);

    const invalidSem = await request(app)
      .get('/api/v1/reports/administrative?semesterId=00000000-0000-4000-8000-000000000000')
      .set('Authorization', `Bearer ${dean.token}`);
    expect(invalidSem.status).toBe(404);

    const sysRep = await request(app)
      .get('/api/v1/reports/administrative')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(sysRep.status).toBe(200);
    expect(sysRep.body.data.usersByRole[0].uniqueUsers).toBeTypeOf('number');

    const stuIcs = await request(app)
      .get('/api/v1/timetables/export?format=ics')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(stuIcs.status).toBe(200);

    const exportRow = await prisma.reportExport.findFirst({
      where: { requestedById: studentCse.userId },
      orderBy: { createdAt: 'desc' },
    });
    expect(exportRow?.reportType).toBe('TIMETABLE_STUDENT');
  });

  it('4. Supports change-password, audit-log date-range filters, and bulk CSV enrolment import', async () => {
    // Audit log future date range returns empty
    const futureAudit = await request(app)
      .get('/api/v1/audit-logs?from=2099-01-01')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(futureAudit.status).toBe(200);
    expect(futureAudit.body.data).toEqual([]);

    // Bulk enrolment denied to student, allowed to Admin/Dean with idempotency
    const stuBulk = await request(app)
      .post('/api/v1/enrolments/bulk')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ courseOfferingId: cs301OfferingId, rollNumbers: ['106124001'] });
    expect(stuBulk.status).toBe(403);

    const deanBulk = await request(app)
      .post('/api/v1/enrolments/bulk')
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ courseOfferingId: cs301OfferingId, rollNumbers: ['106124001', '999999999'] });
    expect(deanBulk.status).toBe(201);
    expect(deanBulk.body.data.skippedCount).toBe(1);
    expect(deanBulk.body.data.notFoundRolls).toEqual(['999999999']);

    let activeToken = studentCse.token;
    const post = (suffix: string, data: object, tokenOverride?: string) => request(app)
      .post('/api/v1/profile/change-password' + suffix)
      .set('Authorization', `Bearer ${tokenOverride ?? activeToken}`).send(data);
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubEnv('SMTP_HOST', '');
    try {
      expect((await post('/code', { currentPassword: 'WrongPassword!' })).status).toBe(400);
      for (const [currentPassword, newPassword] of [['Nitt@2026', 'TempPassword@2026'], ['TempPassword@2026', 'Nitt@2026']]) {
        log.mockClear();
        const issued = await post('/code', { currentPassword });
        expect(issued.status).toBe(200);
        const code = log.mock.calls.find(args => args[0] === '[Local password verification]' && args[1] === 'student.cse@nitt.edu')?.[2];
        expect(code).toMatch(/^\d{6}$/);
        expect((await post('/code', { currentPassword })).status).toBe(429);
        expect((await post('', { currentPassword, newPassword })).status).toBe(400);
        const incorrect = code === '000000' ? '000001' : '000000';
        expect((await post('', { currentPassword, newPassword, code: incorrect })).status).toBe(400);
        const oldToken = activeToken;
        const okRes = await post('', { currentPassword, newPassword, code });
        expect(okRes.status).toBe(200);
        expect(okRes.body.data.accessToken).toBeTypeOf('string');
        activeToken = okRes.body.data.accessToken;
        // Pre-change access token must be rejected via tokenVersion increment
        const revokedCheck = await request(app)
          .get('/api/v1/profile')
          .set('Authorization', `Bearer ${oldToken}`);
        expect(revokedCheck.status).toBe(401);
        expect(revokedCheck.body.error.code).toBe('TOKEN_REVOKED');
      }
      studentCse.token = activeToken;
    } finally {
      vi.unstubAllEnvs();
      log.mockRestore();
    }

    const pwdAudit = await prisma.auditLog.findFirst({
      where: { actorId: studentCse.userId, action: 'CHANGE_PASSWORD' },
      orderBy: { createdAt: 'desc' },
    });
    expect(pwdAudit).not.toBeNull();
  });
});
