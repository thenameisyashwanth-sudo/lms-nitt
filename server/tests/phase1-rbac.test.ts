import { enrolmentVisibility } from '../src/services/enrolmentVisibility.js';
import { findAuthorizationMatch, loadAuthContext } from '../src/middleware/auth.middleware.js';
import { resolveAcademicScope } from '../src/services/academicScope.js';
import { isRoleScopeCombinationAllowed } from '../src/services/roleScope.js';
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

async function waitForProgrammeLockWaiters(expected: number): Promise<boolean> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS "count"
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND wait_event_type = 'Lock'
        AND query ILIKE '%programmes%'
    `;
    if (Number(rows[0]?.count ?? 0n) >= expected) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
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
  const createdUserIds: string[] = [];
  const createdProgrammeIds: string[] = [];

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
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdProgrammeIds.length > 0) {
      await prisma.programme.deleteMany({ where: { id: { in: createdProgrammeIds } } });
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
        facultyProfile: {
          employeeCode: `FAC-TEMP-${Date.now()}`,
          designation: 'Assistant Professor',
          departmentId: cseDeptId,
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

  it('6. C1: Enforces StudentProfile and FacultyProfile onboarding requirements and programme-department match', async () => {
    const cseProg = await prisma.programme.findFirstOrThrow({ where: { departmentId: cseDeptId } });
    const eceProg = await prisma.programme.findFirstOrThrow({ where: { departmentId: eceDeptId } });
    const ts = Date.now();

    // STUDENT without studentProfile -> 400
    const missingStudentProf = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.noprof.stu.${ts}@nitt.edu`,
        fullName: 'No Profile Student',
        password: 'Password@123',
        initialRole: { roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
      });
    expect(missingStudentProf.status).toBe(400);
    expect(missingStudentProf.body.error.code).toBe('STUDENT_PROFILE_REQUIRED');

    // FACULTY without facultyProfile -> 400
    const missingFacultyProf = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.noprof.fac.${ts}@nitt.edu`,
        fullName: 'No Profile Faculty',
        password: 'Password@123',
        initialRole: { roleCode: 'FACULTY', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
      });
    expect(missingFacultyProf.status).toBe(400);
    expect(missingFacultyProf.body.error.code).toBe('FACULTY_PROFILE_REQUIRED');

    // STUDENT with programme belonging to ECE while department is CSE -> 400
    const mismatchRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.mismatch.${ts}@nitt.edu`,
        fullName: 'Mismatch Student',
        password: 'Password@123',
        initialRole: { roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
        studentProfile: {
          rollNumber: `1061${ts % 100000}`,
          departmentId: cseDeptId,
          programmeId: eceProg.id,
          admissionYear: 2025,
          currentSemester: 1,
          section: 'A',
        },
      });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.error.code).toBe('PROGRAMME_DEPARTMENT_MISMATCH');

    // Valid STUDENT onboarding -> 201 + profile created
    const roll = `1061C1${ts % 100000}`;
    const validStuRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.student.${ts}@nitt.edu`,
        fullName: 'C1 Valid Student',
        password: 'Password@123',
        initialRole: { roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
        studentProfile: {
          rollNumber: roll,
          departmentId: cseDeptId,
          programmeId: cseProg.id,
          admissionYear: 2025,
          currentSemester: 1,
          section: 'A',
        },
      });
    expect(validStuRes.status).toBe(201);
    expect(validStuRes.body.data.studentProfile?.rollNumber).toBe(roll);
    createdUserIds.push(validStuRes.body.data.id as string);

    // Duplicate rollNumber -> 409
    const dupRollRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.student2.${ts}@nitt.edu`,
        fullName: 'C1 Dup Roll Student',
        password: 'Password@123',
        initialRole: { roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
        studentProfile: {
          rollNumber: roll,
          departmentId: cseDeptId,
          programmeId: cseProg.id,
          admissionYear: 2025,
          currentSemester: 1,
          section: 'A',
        },
      });
    expect(dupRollRes.status).toBe(409);

    // Valid FACULTY onboarding -> 201 + profile created
    const empCode = `FAC-C1-${ts % 100000}`;
    const validFacRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.faculty.${ts}@nitt.edu`,
        fullName: 'C1 Valid Faculty',
        password: 'Password@123',
        initialRole: { roleCode: 'FACULTY', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
        facultyProfile: {
          employeeCode: empCode,
          designation: 'Assistant Professor',
          departmentId: cseDeptId,
        },
      });
    expect(validFacRes.status).toBe(201);
    expect(validFacRes.body.data.facultyProfile?.employeeCode).toBe(empCode);
    createdUserIds.push(validFacRes.body.data.id as string);

    // Backward-compatible ADMIN creation without profile -> 201
    const adminCreateRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.admin.${ts}@nitt.edu`,
        fullName: 'C1 Tech Admin',
        password: 'Password@123',
        initialRole: { roleCode: 'ADMIN', scopeType: 'INSTITUTE' },
      });
    expect(adminCreateRes.status).toBe(201);
    createdUserIds.push(adminCreateRes.body.data.id as string);
  });

  it('requires matching profiles when assigning Student and Faculty roles', async () => {
    const ts = Date.now();
    const cseProgramme = await prisma.programme.findFirstOrThrow({
      where: { departmentId: cseDeptId },
    });
    const eceProgramme = await prisma.programme.findFirstOrThrow({
      where: { departmentId: eceDeptId },
    });

    const noProfileRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.assignment.noprofile.${ts}@nitt.edu`,
        fullName: 'No Profile Assignment Target',
        password: 'Password@123',
      });
    expect(noProfileRes.status).toBe(201);
    const noProfileUserId = noProfileRes.body.data.id as string;
    createdUserIds.push(noProfileUserId);

    for (const roleCode of ['STUDENT', 'FACULTY'] as const) {
      const missingProfile = await request(app)
        .post(`/api/v1/users/${noProfileUserId}/roles`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ roleCode, scopeType: 'DEPARTMENT', scopeId: cseDeptId });
      expect(missingProfile.status).toBe(400);
      expect(missingProfile.body.error.code).toBe(`${roleCode}_PROFILE_REQUIRED`);
    }

    const studentRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.assignment.student.${ts}@nitt.edu`,
        fullName: 'Student Assignment Target',
        password: 'Password@123',
        studentProfile: {
          rollNumber: `C1A${ts}`,
          departmentId: cseDeptId,
          programmeId: cseProgramme.id,
          admissionYear: 2025,
          currentSemester: 1,
          section: 'A',
        },
      });
    expect(studentRes.status).toBe(201);
    const studentUserId = studentRes.body.data.id as string;
    createdUserIds.push(studentUserId);

    const validStudentAssignment = await request(app)
      .post(`/api/v1/users/${studentUserId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId });
    expect(validStudentAssignment.status).toBe(201);

    const mismatchedStudentScope = await request(app)
      .post(`/api/v1/users/${studentUserId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: eceDeptId });
    expect(mismatchedStudentScope.status).toBe(400);
    expect(mismatchedStudentScope.body.error.code).toBe('ROLE_SCOPE_PROFILE_MISMATCH');

    const inconsistentStudentRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.assignment.programme.${ts}@nitt.edu`,
        fullName: 'Inconsistent Programme Target',
        password: 'Password@123',
        studentProfile: {
          rollNumber: `C1P${ts}`,
          departmentId: cseDeptId,
          programmeId: cseProgramme.id,
          admissionYear: 2025,
          currentSemester: 1,
          section: 'A',
        },
      });
    expect(inconsistentStudentRes.status).toBe(201);
    const inconsistentStudentUserId = inconsistentStudentRes.body.data.id as string;
    createdUserIds.push(inconsistentStudentUserId);
    const inconsistentProfile = await prisma.studentProfile.update({
      where: { userId: inconsistentStudentUserId },
      data: { programmeId: eceProgramme.id },
    });
    expect(inconsistentProfile.departmentId).toBe(cseDeptId);

    const inconsistentProgrammeAssignment = await request(app)
      .post(`/api/v1/users/${inconsistentStudentUserId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId });
    expect(inconsistentProgrammeAssignment.status).toBe(400);
    expect(inconsistentProgrammeAssignment.body.error.code).toBe(
      'PROGRAMME_DEPARTMENT_MISMATCH'
    );

    const facultyRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.assignment.faculty.${ts}@nitt.edu`,
        fullName: 'Faculty Assignment Target',
        password: 'Password@123',
        facultyProfile: {
          employeeCode: `C1F${ts}`,
          designation: 'Assistant Professor',
          departmentId: cseDeptId,
        },
      });
    expect(facultyRes.status).toBe(201);
    const facultyUserId = facultyRes.body.data.id as string;
    createdUserIds.push(facultyUserId);

    const validFacultyAssignment = await request(app)
      .post(`/api/v1/users/${facultyUserId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'FACULTY', scopeType: 'DEPARTMENT', scopeId: cseDeptId });
    expect(validFacultyAssignment.status).toBe(201);

    const mismatchedFacultyScope = await request(app)
      .post(`/api/v1/users/${facultyUserId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'FACULTY', scopeType: 'DEPARTMENT', scopeId: eceDeptId });
    expect(mismatchedFacultyScope.status).toBe(400);
    expect(mismatchedFacultyScope.body.error.code).toBe('ROLE_SCOPE_PROFILE_MISMATCH');

    const mismatchedInitialRole = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.initial.scope.${ts}@nitt.edu`,
        fullName: 'Initial Role Scope Mismatch',
        password: 'Password@123',
        initialRole: { roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: eceDeptId },
        studentProfile: {
          rollNumber: `C1I${ts}`,
          departmentId: cseDeptId,
          programmeId: cseProgramme.id,
          admissionYear: 2025,
          currentSemester: 1,
          section: 'A',
        },
      });
    expect(mismatchedInitialRole.status).toBe(400);
    expect(mismatchedInitialRole.body.error.code).toBe('ROLE_SCOPE_PROFILE_MISMATCH');

    const mismatchedInitialFacultyRole = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.initial.faculty.scope.${ts}@nitt.edu`,
        fullName: 'Initial Faculty Role Scope Mismatch',
        password: 'Password@123',
        initialRole: { roleCode: 'FACULTY', scopeType: 'DEPARTMENT', scopeId: eceDeptId },
        facultyProfile: {
          employeeCode: `C1FI${ts}`,
          designation: 'Assistant Professor',
          departmentId: cseDeptId,
        },
      });
    expect(mismatchedInitialFacultyRole.status).toBe(400);
    expect(mismatchedInitialFacultyRole.body.error.code).toBe(
      'ROLE_SCOPE_PROFILE_MISMATCH'
    );
  });

  it('serializes StudentProfile creation with programme department changes', async () => {
    const ts = Date.now();
    const baseProgramme = await prisma.programme.findFirstOrThrow({
      where: { departmentId: cseDeptId },
    });
    const programme = await prisma.programme.create({
      data: {
        code: `RACE-C1-${ts}`,
        name: `Programme Race ${ts}`,
        level: baseProgramme.level,
        durationYears: baseProgramme.durationYears,
        departmentId: cseDeptId,
      },
    });
    createdProgrammeIds.push(programme.id);

    let releaseHeldLock!: () => void;
    let signalHeldLock!: () => void;
    const heldLockReady = new Promise<void>((resolve) => {
      signalHeldLock = resolve;
    });
    const holdProgrammeLock = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "programmes" WHERE "id" = ${programme.id} FOR UPDATE
        `;
        signalHeldLock();
        await new Promise<void>((resolve) => {
          releaseHeldLock = resolve;
        });
      },
      { timeout: 15000 }
    );
    await heldLockReady;

    let profileCreateWaited = false;
    let programmeMoveWaited = false;
    const profileCreate = request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c1.programme.race.${ts}@nitt.edu`,
        fullName: 'Programme Race Student',
        password: 'Password@123',
        initialRole: { roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
        studentProfile: {
          rollNumber: `C1R${ts}`,
          departmentId: cseDeptId,
          programmeId: programme.id,
          admissionYear: 2025,
          currentSemester: 1,
          section: 'A',
        },
      }).then((response) => response);
    let programmeMove: Promise<request.Response> | undefined;

    try {
      profileCreateWaited = await waitForProgrammeLockWaiters(1);
      programmeMove = request(app)
        .patch(`/api/v1/programmes/${programme.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ departmentId: eceDeptId })
        .then((response) => response);
      programmeMoveWaited = await waitForProgrammeLockWaiters(2);
    } finally {
      releaseHeldLock();
    }

    const [createRes, moveRes] = await Promise.all([
      profileCreate,
      programmeMove ?? Promise.reject(new Error('Programme update request was not started.')),
      holdProgrammeLock,
    ]);

    if (createRes.status === 201) {
      createdUserIds.push(createRes.body.data.id as string);
    }
    expect(profileCreateWaited).toBe(true);
    expect(programmeMoveWaited).toBe(true);
    expect(createRes.status).toBe(201);
    expect(moveRes.status).toBe(409);
    expect(moveRes.body.error.code).toBe('PROGRAMME_HAS_STUDENT_PROFILES');

    const [savedProgramme, savedProfile] = await Promise.all([
      prisma.programme.findUniqueOrThrow({ where: { id: programme.id } }),
      prisma.studentProfile.findUniqueOrThrow({
        where: { userId: createRes.body.data.id as string },
      }),
    ]);
    expect(savedProgramme.departmentId).toBe(cseDeptId);
    expect(savedProfile.departmentId).toBe(savedProgramme.departmentId);
    expect(savedProfile.programmeId).toBe(savedProgramme.id);
  });

  it('7. C3: Enforces valid role-scope combinations, existing scope targets, and non-null scope isolation', async () => {
    const ts = Date.now();
    const missingUuid = '00000000-0000-4000-8000-000000000000';

    // Invalid role/scope combinations on POST /users/:id/roles -> 400
    for (const bad of [
      { roleCode: 'ADMIN', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
      { roleCode: 'STUDENT', scopeType: 'INSTITUTE', scopeId: null },
      { roleCode: 'HOD', scopeType: 'INSTITUTE', scopeId: null },
      { roleCode: 'FACULTY', scopeType: 'INSTITUTE', scopeId: null },
    ]) {
      const res = await request(app)
        .post(`/api/v1/users/${facultyCse.userId}/roles`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send(bad);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_ROLE_SCOPE');
    }

    // Missing scopeId for DEPARTMENT -> 400
    const missingScopeRes = await request(app)
      .post(`/api/v1/users/${facultyCse.userId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'HOD', scopeType: 'DEPARTMENT' });
    expect(missingScopeRes.status).toBe(400);
    expect(missingScopeRes.body.error.code).toBe('SCOPE_ID_REQUIRED');

    // Non-existent scope target -> 404
    const notFoundScopeRes = await request(app)
      .post(`/api/v1/users/${facultyCse.userId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'HOD', scopeType: 'DEPARTMENT', scopeId: missingUuid });
    expect(notFoundScopeRes.status).toBe(404);
    expect(notFoundScopeRes.body.error.code).toBe('SCOPE_NOT_FOUND');

    // Invalid initialRole scope on POST /users -> 400
    const badInitialRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `c3.bad.${ts}@nitt.edu`,
        fullName: 'Bad Scope User',
        password: 'Password@123',
        initialRole: { roleCode: 'HOD', scopeType: 'INSTITUTE' },
      });
    expect(badInitialRes.status).toBe(400);
    expect(badInitialRes.body.error.code).toBe('INVALID_ROLE_SCOPE');

    expect(isRoleScopeCombinationAllowed('ADMIN', 'INSTITUTE', null)).toBe(true);
    expect(isRoleScopeCombinationAllowed('HOD', 'DEPARTMENT', cseDeptId)).toBe(true);
    expect(isRoleScopeCombinationAllowed('HOD', 'INSTITUTE', null)).toBe(false);
    expect(isRoleScopeCombinationAllowed('STUDENT', 'DEPARTMENT', null)).toBe(false);

    // Null scopeId on non-INSTITUTE assignment must never grant access
    const hodAuth = await loadAuthContext(hodCse.userId);
    expect(hodAuth).toBeTruthy();
    const malformedHodAuth = {
      ...hodAuth!,
      assignments: hodAuth!.assignments.map((a) =>
        a.roleCode === 'HOD' ? { ...a, scopeType: 'DEPARTMENT' as const, scopeId: null } : a
      ),
      delegations: [],
    };
    const match = findAuthorizationMatch(malformedHodAuth, 'timetable:approve', [
      { scopeType: 'DEPARTMENT', scopeId: undefined },
    ]);
    expect(match).toBeNull();

    // Malformed HOD + INSTITUTE assignment must not grant institute-wide scope
    const instituteHodAuth = {
      ...hodAuth!,
      assignments: [
        {
          id: 'malformed-hod-inst',
          roleId: 'malformed-role-id',
          roleCode: 'HOD' as const,
          roleName: 'Head of Department',
          scopeType: 'INSTITUTE' as const,
          scopeId: null,
          permissions: ['department:view'],
        },
      ],
      delegations: [],
    };
    const academicScope = await resolveAcademicScope(instituteHodAuth);
    expect(academicScope.isInstituteWide).toBe(false);
    expect(
      findAuthorizationMatch(instituteHodAuth, 'department:view', [
        { scopeType: 'DEPARTMENT', scopeId: cseDeptId },
      ])
    ).toBeNull();
    expect(findAuthorizationMatch(instituteHodAuth, 'department:view', null)).toBeNull();

    expect(
      findAuthorizationMatch(hodAuth!, 'timetable:approve', [
        { scopeType: 'DEPARTMENT', scopeId: cseDeptId },
      ])
    ).not.toBeNull();
    const adminAuth = await loadAuthContext(admin.userId);
    expect(
      findAuthorizationMatch(adminAuth!, 'department:view', [
        { scopeType: 'DEPARTMENT', scopeId: cseDeptId },
      ])
    ).not.toBeNull();

    const hodAssignment = await prisma.userRoleAssignment.findFirstOrThrow({
      where: { userId: hodCse.userId, role: { code: 'HOD' } },
    });
    try {
      await prisma.userRoleAssignment.update({
        where: { id: hodAssignment.id },
        data: { scopeType: 'INSTITUTE', scopeId: null },
      });
      const loadedMalformedAuth = await loadAuthContext(hodCse.userId);
      expect(loadedMalformedAuth?.assignments.some((a) => a.id === hodAssignment.id)).toBe(false);
      expect(loadedMalformedAuth?.permissionSet.has('timetable:approve')).toBe(false);
    } finally {
      await prisma.userRoleAssignment.update({
        where: { id: hodAssignment.id },
        data: { scopeType: hodAssignment.scopeType, scopeId: hodAssignment.scopeId },
      });
    }
  });
});
