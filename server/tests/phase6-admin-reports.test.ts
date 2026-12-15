import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('LMS-NITT Phase 6 — Module 6: Notifications, Administrative Reports & LMS Settings', () => {
  let admin: LoginState;
  let dean: LoginState;
  let hodCse: LoginState;
  let facultyCse: LoginState;
  let studentCse: LoginState;

  let cseDeptId: string;
  let eceDeptId: string;
  let studentNotifId: string;
  let hodNotifId: string;
  let cleanupAdminToken: string | null = null;

  beforeAll(async () => {
    admin = await loginAs('admin@nitt.edu');
    cleanupAdminToken = admin.token;
    dean = await loginAs('dean.acad@nitt.edu');
    hodCse = await loginAs('hod.cse@nitt.edu');
    facultyCse = await loginAs('faculty.cse@nitt.edu');
    studentCse = await loginAs('student.cse@nitt.edu');

    const [cseDept, eceDept] = await Promise.all([
      prisma.department.findUniqueOrThrow({ where: { code: 'CSE' } }),
      prisma.department.findUniqueOrThrow({ where: { code: 'ECE' } }),
    ]);
    cseDeptId = cseDept.id;
    eceDeptId = eceDept.id;

    const sNotif = await prisma.notification.create({
      data: {
        userId: studentCse.userId,
        title: 'Phase 6 Test Student Notice',
        message: 'Testing notification ownership.',
        module: 'ASSESSMENT',
        isRead: false,
      },
    });
    studentNotifId = sNotif.id;

    const hNotif = await prisma.notification.create({
      data: {
        userId: hodCse.userId,
        title: 'Phase 6 Test HoD Notice',
        message: 'Testing HoD notification isolation.',
        module: 'TIMETABLE',
        isRead: false,
      },
    });
    hodNotifId = hNotif.id;
  });

  afterAll(async () => {
    try {
      const notificationIds = [studentNotifId, hodNotifId].filter(
        (id): id is string => Boolean(id)
      );
      if (notificationIds.length > 0) {
        await prisma.notification.deleteMany({
          where: { id: { in: notificationIds } },
        });
      }
      if (cleanupAdminToken) {
        await request(app)
          .patch('/api/v1/settings/academic_notice_banner')
          .set('Authorization', `Bearer ${cleanupAdminToken}`)
          .send({ value: '' });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  it('1. Users can fetch and mark only their own notifications read (403 on another user notification)', async () => {
    const listRes = await request(app)
      .get('/api/v1/notifications?page=1&limit=20')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.unreadCount).toBeGreaterThanOrEqual(1);
    const notifs = listRes.body.data.notifications as Array<{ id: string; userId: string }>;
    for (const n of notifs) {
      expect(n.userId).toBe(studentCse.userId);
    }

    // Student CANNOT mark HoD's notification as read -> 403
    const crossReadRes = await request(app)
      .patch(`/api/v1/notifications/${hodNotifId}/read`)
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(crossReadRes.status).toBe(403);

    // Student CAN mark own notification as read
    const ownReadRes = await request(app)
      .patch(`/api/v1/notifications/${studentNotifId}/read`)
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(ownReadRes.status).toBe(200);
    expect(ownReadRes.body.data.isRead).toBe(true);

    // HoD can mark all own notifications read
    const readAllRes = await request(app)
      .post('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(readAllRes.status).toBe(200);
    expect(readAllRes.body.data.updatedCount).toBeGreaterThanOrEqual(1);
  });

  it('2. STUDENT and FACULTY receive 403 Forbidden on /api/v1/reports/administrative and CSV export', async () => {
    for (const actor of [studentCse, facultyCse]) {
      const repRes = await request(app)
        .get('/api/v1/reports/administrative')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(repRes.status).toBe(403);

      const expRes = await request(app)
        .get('/api/v1/reports/administrative/export?format=csv')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(expRes.status).toBe(403);
    }
  });

  it('3. HOD receives CSE department report only (403 on ECE) and can export department CSV logged to report_exports + audit_logs', async () => {
    const hodRepRes = await request(app)
      .get('/api/v1/reports/administrative')
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(hodRepRes.status).toBe(200);
    expect(hodRepRes.body.data.scopeMode).toBe('DEPARTMENT');
    const breakdown = hodRepRes.body.data.breakdown as Array<{ departmentId: string; departmentCode: string }>;
    expect(breakdown).toHaveLength(1);
    expect(breakdown[0].departmentId).toBe(cseDeptId);
    expect(breakdown[0].departmentCode).toBe('CSE');

    // Requesting ECE department report returns 403
    const eceAttempt = await request(app)
      .get(`/api/v1/reports/administrative?departmentId=${eceDeptId}`)
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(eceAttempt.status).toBe(403);

    // Export department CSV
    const csvRes = await request(app)
      .get('/api/v1/reports/administrative/export?format=csv')
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('CSE');
    expect(csvRes.text).not.toContain(',ECE,');

    const [exportRow, auditRow] = await Promise.all([
      prisma.reportExport.findFirst({
        where: { requestedById: hodCse.userId, reportType: 'ADMINISTRATIVE_DEPARTMENT' },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.auditLog.findFirst({
        where: { actorId: hodCse.userId, action: 'EXPORT_ADMINISTRATIVE_REPORT' },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    expect(exportRow).not.toBeNull();
    expect(auditRow).not.toBeNull();
  });

  it('4. DEAN_ACADEMICS receives institute-wide academic report; ADMIN receives system-scope technical report with zero student marks', async () => {
    const deanRes = await request(app)
      .get('/api/v1/reports/administrative')
      .set('Authorization', `Bearer ${dean.token}`);
    expect(deanRes.status).toBe(200);
    expect(deanRes.body.data.scopeMode).toBe('INSTITUTE');
    const deanDepts = (deanRes.body.data.breakdown as Array<{ departmentCode: string }>).map(
      (d) => d.departmentCode
    );
    expect(deanDepts).toContain('CSE');
    expect(deanDepts).toContain('ECE');

    const adminRes = await request(app)
      .get('/api/v1/reports/administrative')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.scopeMode).toBe('SYSTEM');
    expect(adminRes.body.data.technicalSummary).toBeDefined();
    expect(adminRes.body.data.breakdown).toBeUndefined();

    const adminCsv = await request(app)
      .get('/api/v1/reports/administrative/export?format=csv')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminCsv.status).toBe(200);
    expect(adminCsv.text).toContain('Storage Used (MB)');
    expect(adminCsv.text).not.toContain('Aravindh Subramanian');
    expect(adminCsv.text).not.toContain('106124001');
  });

  it('5. Only ADMIN can update lms_settings (logged to audit_logs); all other roles receive 403', async () => {
    for (const actor of [studentCse, facultyCse, hodCse, dean]) {
      const deniedRes = await request(app)
        .patch('/api/v1/settings/academic_notice_banner')
        .set('Authorization', `Bearer ${actor.token}`)
        .send({ value: 'Unauthorized banner' });
      expect(deniedRes.status).toBe(403);
    }

    const bannerText = 'Mid-semester timetable review window closes Friday 5 PM.';
    const adminRes = await request(app)
      .patch('/api/v1/settings/academic_notice_banner')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ value: bannerText });
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.value).toBe(bannerText);

    const auditEntry = await prisma.auditLog.findFirst({
      where: {
        actorId: admin.userId,
        action: 'UPDATE_LMS_SETTING',
        entityId: 'academic_notice_banner',
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(auditEntry).not.toBeNull();
  });

  it('6. DEAN_ACADEMICS receives non-empty institute-wide data across timetables, corrections, projects, Ph.D. scholars, and dashboard summary', async () => {
    const authHeader = { Authorization: `Bearer ${dean.token}` };

    const [ttRes, corrRes, projRes, phdRes, dashRes] = await Promise.all([
      request(app)
        .get('/api/v1/timetables/published?semesterId=&departmentId=')
        .set(authHeader),
      request(app).get('/api/v1/assessments/corrections').set(authHeader),
      request(app).get('/api/v1/projects').set(authHeader),
      request(app).get('/api/v1/phd/scholars').set(authHeader),
      request(app).get('/api/v1/dashboard/summary?dayOfWeek=1').set(authHeader),
    ]);

    expect(ttRes.status).toBe(200);
    expect(Array.isArray(ttRes.body.data.entries)).toBe(true);
    expect(ttRes.body.data.entries.length).toBeGreaterThanOrEqual(10);

    expect(corrRes.status).toBe(200);
    expect(Array.isArray(corrRes.body.data)).toBe(true);
    expect(corrRes.body.data.length).toBeGreaterThanOrEqual(1);
    expect(
      (corrRes.body.data as Array<{ previousMarks: number | null; requestedMarks: number }>).some(
        (c) => c.previousMarks === 17.5 && c.requestedMarks === 18.5
      )
    ).toBe(true);

    expect(projRes.status).toBe(200);
    expect(Array.isArray(projRes.body.data.projects)).toBe(true);
    expect(
      (projRes.body.data.projects as Array<{ title: string }>).some(
        (p) => p.title === 'Distributed Raft Consensus Visualizer'
      )
    ).toBe(true);

    expect(phdRes.status).toBe(200);
    expect(Array.isArray(phdRes.body.data)).toBe(true);
    const scholarEmails = (phdRes.body.data as Array<{ user: { email: string } }>).map(
      (s) => s.user.email
    );
    expect(scholarEmails).toContain('phd.cse@nitt.edu');
    expect(scholarEmails).toContain('phd2.cse@nitt.edu');

    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.counts.activeCorrectionRequests).toBeGreaterThanOrEqual(1);
    expect(dashRes.body.data.counts.activeProjects).toBeGreaterThanOrEqual(1);
    expect(dashRes.body.data.counts.phdScholarsInScope).toBeGreaterThanOrEqual(2);
    expect(dashRes.body.data.timetableGovernance.publishedTimetables).toBeGreaterThanOrEqual(1);

    // ADMIN must never receive class schedule items on dashboard
    const adminDashRes = await request(app)
      .get('/api/v1/dashboard/summary?dayOfWeek=1')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminDashRes.status).toBe(200);
    expect(adminDashRes.body.data.counts.todaysScheduleCount).toBe(0);
    expect(adminDashRes.body.data.todaysSchedule).toEqual([]);
  });
});
