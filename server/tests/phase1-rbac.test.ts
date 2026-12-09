import { enrolmentVisibility } from '../src/services/enrolmentVisibility.js';
import { loadAuthContext } from '../src/middleware/auth.middleware.js';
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
  expect(res.body.success).toBe(true);
  expect(res.body.data.accessToken).toBeTypeOf('string');
  return {
    token: res.body.data.accessToken,
    userId: res.body.data.user.id,
  };
}

describe('LMS-NITT Phase 1 — Zero-Trust Scoped RBAC, Dual-Hatting & Audit Trail', () => {
  let admin: LoginState;
  let dean: LoginState;
  let hodCse: LoginState;
  let facultyCse: LoginState;
  let studentCse: LoginState;

  let cseDeptId: string;
  let eceDeptId: string;
  let tempDeptId: string | null = null;
  let tempUserId: string | null = null;

  beforeAll(async () => {
    admin = await loginAs('admin@nitt.edu');
    dean = await loginAs('dean.acad@nitt.edu');
    hodCse = await loginAs('hod.cse@nitt.edu');
    facultyCse = await loginAs('faculty.cse@nitt.edu');
    studentCse = await loginAs('student.cse@nitt.edu');

    const cse = await prisma.department.findUniqueOrThrow({ where: { code: 'CSE' } });
    const ece = await prisma.department.findUniqueOrThrow({ where: { code: 'ECE' } });
    cseDeptId = cse.id;
    eceDeptId = ece.id;

    // Seed an ECE-scoped department audit log to verify CSE HoD cannot view ECE logs
    await prisma.auditLog.create({
      data: {
        actorId: dean.userId,
        action: 'ECE_TEST_EVENT',
        module: 'ACADEMIC_DATA',
        auditScope: 'DEPARTMENT',
        departmentId: eceDeptId,
        entityType: 'Department',
        entityId: eceDeptId,
        newValue: { note: 'ECE confidential department record' },
      },
    });
  });

  afterAll(async () => {
    // Clean up any temporary test artifacts created during test execution
    if (tempDeptId) {
      await prisma.department.deleteMany({ where: { id: tempDeptId } });
    }
    if (tempUserId) {
      await prisma.user.deleteMany({ where: { id: tempUserId } });
    }
    await prisma.auditLog.deleteMany({
      where: { action: 'ECE_TEST_EVENT' },
    });
    await prisma.$disconnect();
  });

  it('rotates refresh cookies and revokes the session on reuse or logout', async () => {
    const login = () => request(app).post('/api/v1/auth/login').send({ email: 'student.cse@nitt.edu', password: 'Nitt@2026' });
    const refresh = (cookie: string) => request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    const cookieOf = (res: request.Response) => res.get('Set-Cookie')![0].split(';')[0];
    const initial = cookieOf(await login());
    const rotated = await refresh(initial);
    expect(rotated.status).toBe(200);
    const current = cookieOf(rotated);
    expect(current).not.toBe(initial);
    expect((await refresh(initial)).status).toBe(401);
    expect((await refresh(current)).status).toBe(401);
    const separate = cookieOf(await login());
    expect((await request(app).post('/api/v1/auth/logout').set('Cookie', separate)).status).toBe(200);
    expect((await refresh(separate)).status).toBe(401);
  });

  it('requires both departments for direct course and programme transfers', async () => {
    const course = await prisma.course.findFirstOrThrow({ where: { departmentId: cseDeptId } });
    const programme = await prisma.programme.findFirstOrThrow({ where: { departmentId: cseDeptId } });
    for (const [resource, id, permissionCode] of [
      ['courses', course.id, 'course:edit'],
      ['programmes', programme.id, 'programme:edit'],
    ]) {
      const grant = await prisma.delegation.create({ data: {
        delegatorId: dean.userId, delegateeId: studentCse.userId, validFrom: new Date(Date.now() - 60000),
        permissionCode, scopeType: 'DEPARTMENT', scopeId: cseDeptId,
      } });
      try {
        const patch = (departmentId: string) => request(app).patch(`/api/v1/${resource}/${id}`)
          .set('Authorization', `Bearer ${studentCse.token}`).send({ departmentId });
        expect((await patch(cseDeptId)).status).toBe(200);
        expect((await patch(eceDeptId)).status).toBe(403);
      } finally {
        await prisma.delegation.delete({ where: { id: grant.id } });
      }
    }
  });

  it('intersects academic audit searches with the delegated department', async () => {
    const grant = await prisma.delegation.create({ data: {
      delegatorId: dean.userId, delegateeId: studentCse.userId, validFrom: new Date(Date.now() - 60000),
      permissionCode: 'audit:view_academic', scopeType: 'DEPARTMENT', scopeId: cseDeptId,
    } });
    const action = `SCOPE_SEARCH_${grant.id}`;
    try {
      await prisma.auditLog.createMany({ data: [cseDeptId, eceDeptId].map(departmentId => ({
        actorId: dean.userId, action, departmentId, module: 'ACADEMIC_DATA',
        auditScope: 'ACADEMIC_WORKFLOW' as const, entityType: 'Department', entityId: departmentId,
      })) });
      const search = (departmentId?: string) => request(app).get('/api/v1/audit-logs')
        .query({ search: action, departmentId }).set('Authorization', `Bearer ${studentCse.token}`);
      const roster = await request(app).get('/api/v1/departments').set('Authorization', `Bearer ${studentCse.token}`);
      expect(roster.status).toBe(200);
      expect(roster.body.data[0]._count?.students).toBeUndefined();
      expect(roster.body.data[0]._count?.faculty).toBeUndefined();
      const visible = await search();
      expect(visible.status).toBe(200);
      expect(visible.body.data.map((row: { departmentId: string }) => row.departmentId)).toEqual([cseDeptId]);
      expect((await search(eceDeptId)).status).toBe(403);
    } finally {
      await prisma.auditLog.deleteMany({ where: { action } });
      await prisma.delegation.delete({ where: { id: grant.id } });
    }
  });

  it('keeps student enrolments and student directory search within personal scope', async () => {
    const own = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: studentCse.userId } });
    const peer = await prisma.studentProfile.findFirstOrThrow({
      where: { departmentId: own.departmentId, id: { not: own.id } },
    });
    for (const query of [{}, { search: peer.rollNumber }, { studentId: peer.id }]) {
      const response = await request(app).get('/api/v1/enrolments').query(query)
        .set('Authorization', `Bearer ${studentCse.token}`);
      expect(response.status).toBe(200);
      if (!Object.keys(query).length) expect(response.body.data.length).toBeGreaterThan(0);
      for (const row of response.body.data) expect(row.student.id).toBe(own.id);
    }
    const directory = await request(app).get('/api/v1/directory/students').query({ search: peer.rollNumber })
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(directory.status).toBe(200);
    expect(directory.body.data).toEqual([]);
  });

  it('returns no enrolments for an authenticated context without roster grants or a student profile', async () => {
    const auth = await loadAuthContext(admin.userId);
    expect(auth).toBeTruthy();
    const where = enrolmentVisibility({ ...auth!, assignments: [], delegations: [] });
    expect(await prisma.enrolment.count({ where })).toBe(0);
  });

  it('rejects an unresolved course scope and omits confidential directory fields', async () => {
    const missing = await request(app).patch('/api/v1/courses/00000000-0000-4000-8000-000000000000')
      .set('Authorization', `Bearer ${admin.token}`).send({ title: 'Missing' });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('SCOPE_NOT_FOUND');
    const directory = await request(app).get('/api/v1/directory/faculty')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(directory.status).toBe(200);
    expect(directory.body.data.length).toBeGreaterThan(0);
    for (const entry of directory.body.data) {
      expect(entry).not.toHaveProperty('employeeCode');
      expect(entry.user).not.toHaveProperty('email');
      expect(entry.user).not.toHaveProperty('isActive');
    }
  });

  it('1. STUDENT and FACULTY receive 403 on user management, role assignment, and LMS settings', async () => {
    for (const actor of [studentCse, facultyCse]) {
      const usersListRes = await request(app)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(usersListRes.status).toBe(403);

      const createUserRes = await request(app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${actor.token}`)
        .send({
          email: 'unauth@nitt.edu',
          fullName: 'Unauthorized Attempt',
          password: 'Password@123',
        });
      expect(createUserRes.status).toBe(403);

      const assignRoleRes = await request(app)
        .post(`/api/v1/users/${studentCse.userId}/roles`)
        .set('Authorization', `Bearer ${actor.token}`)
        .send({
          roleCode: 'ADMIN',
          scopeType: 'INSTITUTE',
        });
      expect(assignRoleRes.status).toBe(403);

      const getSettingsRes = await request(app)
        .get('/api/v1/settings')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(getSettingsRes.status).toBe(403);

      const patchSettingsRes = await request(app)
        .patch('/api/v1/settings/max_material_upload_mb')
        .set('Authorization', `Bearer ${actor.token}`)
        .send({ value: 999 });
      expect(patchSettingsRes.status).toBe(403);
    }

    // Also verify STUDENT is denied audit logs (Table A: "—")
    const studentAuditRes = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(studentAuditRes.status).toBe(403);
  });

  it('2. DEAN_ACADEMICS can edit a department but receives 403 on deleting a department or creating a user', async () => {
    // Admin creates a disposable department for Dean edit + delete authorization test
    const createDeptRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        code: 'TESTDEPT',
        name: 'Test Engineering Department',
      });
    expect(createDeptRes.status).toBe(201);
    tempDeptId = createDeptRes.body.data.id;

    // Dean Academics CAN edit the department
    const deanEditRes = await request(app)
      .patch(`/api/v1/departments/${tempDeptId}`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        name: 'Test Engineering Department (Dean Updated)',
      });
    expect(deanEditRes.status).toBe(200);
    expect(deanEditRes.body.data.name).toBe('Test Engineering Department (Dean Updated)');

    // Dean Academics CANNOT delete a department (403)
    const deanDeleteRes = await request(app)
      .delete(`/api/v1/departments/${tempDeptId}`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(deanDeleteRes.status).toBe(403);

    // Dean Academics CANNOT create a user (403)
    const deanCreateUserRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        email: 'dean.attempt@nitt.edu',
        fullName: 'Dean Attempt User',
        password: 'Password@123',
      });
    expect(deanCreateUserRes.status).toBe(403);
  });

  it('3. HOD can view department-scoped audit logs for CSE, but cannot view ECE logs or system-wide Admin logs', async () => {
    const hodAuditRes = await request(app)
      .get('/api/v1/audit-logs?page=1&limit=50')
      .set('Authorization', `Bearer ${hodCse.token}`);

    expect(hodAuditRes.status).toBe(200);
    const logs = hodAuditRes.body.data as Array<{
      auditScope: string;
      departmentId: string | null;
      action: string;
    }>;
    expect(logs.length).toBeGreaterThan(0);

    // Every returned log must NOT be SYSTEM scope and must NOT belong to ECE
    for (const log of logs) {
      expect(log.auditScope).not.toBe('SYSTEM');
      expect(log.departmentId).not.toBe(eceDeptId);
    }

    // Must contain CSE department-scoped log
    expect(logs.some((l) => l.departmentId === cseDeptId)).toBe(true);

    // Explicit query for ECE departmentId must be rejected with 403
    const eceQueryRes = await request(app)
      .get(`/api/v1/audit-logs?departmentId=${eceDeptId}`)
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(eceQueryRes.status).toBe(403);

    // Explicit query for SYSTEM auditScope must be rejected with 403
    const sysQueryRes = await request(app)
      .get('/api/v1/audit-logs?auditScope=SYSTEM')
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(sysQueryRes.status).toBe(403);
  });

  it('4. hod.cse@nitt.edu has dual-hat context (HOD for CSE + FACULTY for CS301) returned by /auth/me', async () => {
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${hodCse.token}`);

    expect(meRes.status).toBe(200);
    const assignments = meRes.body.data.assignments as Array<{
      roleCode: string;
      scopeType: string;
      scopeId: string | null;
      scopeLabel: string;
    }>;

    const hodCseAssignment = assignments.find(
      (a) => a.roleCode === 'HOD' && a.scopeType === 'DEPARTMENT' && a.scopeId === cseDeptId
    );
    const facultyCs301Assignment = assignments.find(
      (a) =>
        a.roleCode === 'FACULTY' &&
        a.scopeType === 'COURSE_OFFERING' &&
        a.scopeLabel.includes('CS301')
    );
    const phdCommitteeAssignment = assignments.find(
      (a) => a.roleCode === 'FACULTY' && a.scopeType === 'PHD_COMMITTEE'
    );

    expect(hodCseAssignment).toBeDefined();
    expect(facultyCs301Assignment).toBeDefined();
    expect(phdCommitteeAssignment).toBeDefined();
  });

  it('5. Every mutation writes a valid row to audit_logs (with oldValue/newValue)', async () => {
    // 5a. Profile limited edit mutation by student
    const newPhone = '+91-9840099999';
    const profileRes = await request(app)
      .patch('/api/v1/profile')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ phone: newPhone });
    expect(profileRes.status).toBe(200);

    const profileAudit = await prisma.auditLog.findFirst({
      where: {
        actorId: studentCse.userId,
        action: 'UPDATE_OWN_PROFILE',
        entityId: studentCse.userId,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(profileAudit).not.toBeNull();
    expect(profileAudit?.module).toBe('PROFILE');
    expect((profileAudit?.newValue as { phone?: string })?.phone).toBe(newPhone);

    // 5b. Admin user creation mutation writes SYSTEM audit log
    const uniqueEmail = `test.faculty.${Date.now()}@nitt.edu`;
    const createUserRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: uniqueEmail,
        fullName: 'Dr. Temp Verification',
        password: 'Password@123',
        initialRole: {
          roleCode: 'FACULTY',
          scopeType: 'DEPARTMENT',
          scopeId: cseDeptId,
        },
      });
    expect(createUserRes.status).toBe(201);
    tempUserId = createUserRes.body.data.id;

    const createUserAudit = await prisma.auditLog.findFirst({
      where: {
        actorId: admin.userId,
        action: 'CREATE_USER',
        entityId: tempUserId,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(createUserAudit).not.toBeNull();
    expect(createUserAudit?.auditScope).toBe('SYSTEM');
    expect(createUserAudit?.module).toBe('IDENTITY');

    // 5c. Admin department deletion writes DEPARTMENT audit log
    if (tempDeptId) {
      const delDeptRes = await request(app)
        .delete(`/api/v1/departments/${tempDeptId}`)
        .set('Authorization', `Bearer ${admin.token}`);
      expect(delDeptRes.status).toBe(200);

      const delAudit = await prisma.auditLog.findFirst({
        where: {
          actorId: admin.userId,
          action: 'DELETE_DEPARTMENT',
          entityId: tempDeptId,
        },
        orderBy: { createdAt: 'desc' },
      });
      expect(delAudit).not.toBeNull();
      expect(delAudit?.oldValue).not.toBeNull();
      tempDeptId = null;
    }
  });
});
