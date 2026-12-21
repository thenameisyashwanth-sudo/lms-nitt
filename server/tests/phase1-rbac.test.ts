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

  it('requires staff details for individual, bulk and later teaching appointments', async () => {
    const initialRole = { roleCode: 'FACULTY', scopeType: 'DEPARTMENT', scopeId: cseDeptId };
    const user = { email: 'missing-profile@nitt.edu', fullName: 'Missing Profile', password: 'TestOnly123!', initialRole };
    for (const [path, payload] of [
      ['', user], ['/bulk', { users: [user] }],
      ['/' + studentCse.userId + '/roles', { ...initialRole, roleCode: 'HOD' }],
    ] as const) {
      const result = await request(app).post('/api/v1/users' + path)
        .set('Authorization', 'Bearer ' + admin.token).send(payload);
      expect(result.status).toBe(400);
      expect(result.text).toContain('FACULTY_PROFILE_REQUIRED');
    }
    expect(await prisma.user.findUnique({where:{email:user.email}})).toBeNull();
  });

  it('switches the same account between department oversight, course teaching and committee work', async () => {
    const { assignments } = (await loadAuthContext(hodCse.userId))!;
    const head = assignments.find(a => a.roleCode === 'HOD')!;
    const teacher = assignments.find(a => a.scopeType === 'COURSE_OFFERING')!;
    const committee = assignments.find(a => a.scopeType === 'PHD_COMMITTEE')!;
    const get = (id: string, path: string) => request(app).get('/api/v1/' + path)
      .set('Authorization', 'Bearer ' + hodCse.token).set('X-Active-Assignment', id);
    const department = await get(head.id, 'assessments/courses-context').expect(200);
    const other = department.body.data.offerings.find((o: { id: string }) => o.id !== teacher.scopeId);
    expect(other).toBeDefined();
    const teaching = await get(teacher.id, 'assessments/courses-context').expect(200);
    expect(teaching.body.data.offerings).toMatchObject([{
      id: teacher.scopeId, capabilities: { canEnterMarks: true, canApproveMarks: false },
    }]);
    await get(teacher.id, `assessments/courses/${other.id}/marks`).expect(403);
    const materials = await get(teacher.id, 'materials/contexts').expect(200);
    expect(materials.body.data.uploadableOfferingIds).toEqual([teacher.scopeId]);
    expect((await get(head.id, 'materials/contexts')).body.data.uploadableOfferingIds).toEqual([]);
    expect((await get(teacher.id, 'timetables/meta')).body.data.courseOfferings)
      .toMatchObject([{ id: teacher.scopeId }]);
    await get(head.id, 'timetables/drafts').expect(200);
    await get(teacher.id, 'timetables/drafts').expect(403);
    await request(app).post('/api/v1/timetables/drafts')
      .set('Authorization', 'Bearer ' + hodCse.token).set('X-Active-Assignment', teacher.id)
      .send({ departmentId: cseDeptId, semesterId: other.semester.id, title: 'Forbidden draft' })
      .expect(403);
    const personal = await get(teacher.id, 'audit-logs').expect(200);
    for (const log of personal.body.data) {
      expect(log).toMatchObject({ ipAddress: null, userAgent: null, entityId: null });
    }
    await get(teacher.id, 'reports/administrative').expect(403);
    expect((await get(teacher.id, 'dashboard/summary')).body.data.timetableGovernance).toBeNull();
    expect((await get(head.id, 'dashboard/summary')).body.data.timetableGovernance).toBeTruthy();
    expect((await get(committee.id, 'phd/scholars')).body.data).toMatchObject([{ id: committee.scopeId }]);
    await get(committee.id, 'materials/contexts').expect(403);
    await get(committee.id, 'assessments/export').expect(403);
    await get(committee.id, 'projects').expect(403);
    await get(committee.id, 'profile').expect(200);
    const foreign = (await loadAuthContext(dean.userId))!.assignments[0];
    await get(foreign.id, 'dashboard/summary').expect(403);
  });

  it('limits timetable choices to teaching, enrolment and oversight departments', async () => {
    async function options(token: string) {
      const res = await request(app).get('/api/v1/timetables/meta').set('Authorization', 'Bearer ' + token);
      expect(res.status).toBe(200);
      return res.body.data.departments.map((d: {id:string}) => d.id);
    }
    for (const account of [hodCse, facultyCse, studentCse]) {
      expect(await options(account.token)).toEqual([cseDeptId]);
    }
    expect(await options(dean.token)).toContain(eceDeptId);
    const faculty = await prisma.facultyProfile.findUniqueOrThrow({where:{userId:facultyCse.userId}});
    const offering = await prisma.courseOffering.findFirstOrThrow({where:{course:{code:'EC301'}}});
    const link = await prisma.facultyCourseAssignment.create({data:{facultyId:faculty.id,courseOfferingId:offering.id}});
    try {
      expect(await options(facultyCse.token)).toEqual([cseDeptId,eceDeptId]);
      expect(await options(studentCse.token)).toEqual([cseDeptId]);
    } finally {
      await prisma.facultyCourseAssignment.delete({where:{id:link.id}});
    }
  });

  it('imports the 2025 catalogue and preserves the demo offerings', async () => {
    const codes = ['CL','CE','CSE','EE','ECE','ICE','MECH','MME','PROD','ARCH','MA','PH','CH','HSS','SW'];
    expect(await prisma.department.count({ where: { code: { in: codes } } })).toBe(codes.length);
    const demos = ['CS301','CS302','CS303','EC301','ME301'];
    expect(await prisma.course.count({ where: { code: { in: demos }, offerings: { some: {} }, curriculumEntries: { none: {} } } })).toBe(5);
    expect(await prisma.course.findUnique({ where: { code: 'CSPC51' } })).toMatchObject({ title: 'Computer Architecture', credits: 4 });
    for (const [code, semester] of [['BTECH-CL',1], ['BTECH-CSE',2]] as const) {
      const programme = await prisma.programme.findUniqueOrThrow({ where: { code } });
      const query = { programmeId: programme.id, category: 'GIR', semester, curriculumYear: 2025, search: 'HSIR11' };
      const search = (params: typeof query) => request(app).get('/api/v1/courses').set('Authorization', 'Bearer ' + admin.token).query(params);
      const response = await search(query);
      expect(response.status).toBe(200);
      expect(response.body.data).toMatchObject([{ code: 'HSIR11', department: { code: 'HSS' }, curriculumEntries: [{ programme: { code }, category: 'GIR', recommendedSemester: semester }] }]);
      expect((await search({ ...query, semester: 9 })).body.data).toEqual([]);
      expect((await search({ ...query, category: 'PE' })).body.data).toEqual([]);
    }
  });
  it('filters canonical courses by host and year independently of programme ownership', async () => {
    const host = await prisma.department.findUniqueOrThrow({where:{code:'HSS'}});
    const search = (departmentId:string, curriculumYear:number) => request(app).get('/api/v1/courses')
      .set('Authorization', 'Bearer ' + admin.token)
      .query({search:'hsir11', departmentId, curriculumYear}).expect(200);
    const shared = await search(host.id,2025);
    expect(shared.body.data).toHaveLength(1);
    expect(shared.body.data[0].curriculumEntries.length).toBeGreaterThan(1);
    expect((await search(cseDeptId,2025)).body.data).toEqual([]);
    expect((await search(host.id,2024)).body.data).toEqual([]);
    const mechanical = await prisma.programmeCurriculumEntry.findMany({
      where:{programme:{code:'BTECH-MECH'},curriculumYear:2025,course:{code:{in:['CSIR12','SWIR11','MEPC15','HSIR14']}}},
      select:{course:{select:{code:true}},recommendedSemester:true},
    });
    expect(Object.fromEntries(mechanical.map(row=>[row.course.code,row.recommendedSemester])))
      .toEqual({CSIR12:2,SWIR11:2,MEPC15:3,HSIR14:5});
  });

  it('links 1,186 canonical courses to the ten 2025 undergraduate programmes', async () => {
    const programmes = await prisma.programme.findMany({
      where: { curriculumEntries: { some: { curriculumYear: 2025 } } },
      select: { code: true, level: true, department: { select: { code: true } } },
      orderBy: { code: 'asc' },
    });
    const departments = ['ARCH', 'CE', 'CL', 'CSE', 'ECE', 'EE', 'ICE', 'MECH', 'MME', 'PROD'];
    expect(programmes).toEqual(departments.map(code => ({
      code: code === 'ARCH' ? 'BARCH-ARCH' : 'BTECH-' + code,
      level: 'UG',
      department: { code },
    })));
    expect(await prisma.programme.count({
      where: { level: 'UG', department: { code: { in: ['MA', 'PH', 'CH', 'HSS', 'SW'] } } },
    })).toBe(0);
    const entries = await prisma.programmeCurriculumEntry.findMany({
      where: { curriculumYear: 2025 }, select: { courseId: true },
    });
    expect(entries).toHaveLength(1306);
    expect(new Set(entries.map(entry => entry.courseId)).size).toBe(1186);
    const catalogue = await request(app).get('/api/v1/courses?curriculumYear=2025&limit=20')
      .set('Authorization', 'Bearer ' + admin.token).expect(200);
    expect(catalogue.body.meta).toMatchObject({ total: 1186, totalPages: 60 });
  });

  it('paginates combined host, programme, year, category, semester and search filters', async () => {
    const programme = await prisma.programme.findUniqueOrThrow({ where: { code: 'BTECH-CSE' } });
    const pageOf = (page: number) => request(app).get('/api/v1/courses')
      .set('Authorization', 'Bearer ' + dean.token)
      .query({
        departmentId: cseDeptId, programmeId: programme.id, curriculumYear: 2025,
        category: 'PC', semester: 3, search: 'cspc', page, limit: 3,
      }).expect(200);
    const pages = await Promise.all([1, 2, 3].map(pageOf));
    const expected = [['CSPC31', 'CSPC32', 'CSPC33'], ['CSPC34'], []];
    pages.forEach(({ body }, index) => {
      expect(body.meta).toMatchObject({ page: index + 1, limit: 3, total: 4, totalPages: 2 });
      expect(body.data.map((course: {code: string}) => course.code)).toEqual(expected[index]);
      for (const course of body.data) {
        expect(course.curriculumEntries).toMatchObject([{
          programme: { id: programme.id }, curriculumYear: 2025, category: 'PC', recommendedSemester: 3,
        }]);
      }
    });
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
      expect(visible.body.data[0].entityId).toBe(cseDeptId);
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
    const where = { id: studentCse.userId };
    const original = await prisma.user.findUniqueOrThrow({ where, select: { phone: true } });
    try {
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
    } finally {
      await prisma.user.update({ where, data: original });
    }

    // 5b. Admin user creation mutation writes SYSTEM audit log
    const uniqueEmail = `test.faculty.${Date.now()}@nitt.edu`;
    const createUserRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: uniqueEmail,
        fullName: 'Dr. Temp Verification',
        facultyProfile: { employeeCode: 'TEST-' + Date.now(), designation: 'Faculty', departmentId: cseDeptId },
        password: 'Password@123',
        initialRole: {
          roleCode: 'FACULTY',
          scopeType: 'DEPARTMENT',
          scopeId: cseDeptId,
        },
      });
    expect(createUserRes.status).toBe(201);
    tempUserId = createUserRes.body.data.id;
    const unassigned = await loginAs(uniqueEmail, 'Password@123');
    for (const path of ['assessments/courses-context', 'materials/contexts', 'timetables/meta']) {
      const result = await request(app).get('/api/v1/' + path)
        .set('Authorization', 'Bearer ' + unassigned.token);
      expect(result.status).toBe(200);
      if (path === 'timetables/meta') expect(result.body.data.departments).toEqual([]);
      else expect(result.body.data.offerings).toEqual([]);
    }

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
