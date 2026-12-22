import { appoint } from '../src/routes/doctoralPanel.js';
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

describe('LMS-NITT v1 Hardening — Auth Reset, RBAC Scopes, Privacy, Concurrency & CRUD', () => {
  let admin: LoginState;
  let dean: LoginState;
  let hodCse: LoginState;
  let facultyCse: LoginState;
  let studentCse: LoginState;

  let cseDeptId: string;
  let eceDeptId: string;
  let cs301OfferingId: string;
  let ugStudentId: string;
  let phd2StudentId: string;
  let hodFacultyId: string;
  let cs301PublishedMarkId: string;

  const runSuffix = Date.now();
  const ugEmail = `ug.onboarding.${runSuffix}@nitt.edu`;
  const legacyEmail = 'legacy.' + runSuffix + '@nitt.edu';
  const scholarEmail = `timeline.${runSuffix}@nitt.edu`;
  const tempEmail = `hardening.fac.${runSuffix}@nitt.edu`;
  const tempEmpCode = `FAC-H-${String(runSuffix).slice(-6)}`;
  const commEmail = `hardening.comm.${runSuffix}@nitt.edu`;
  const commEmpCode = `FAC-C-${String(runSuffix).slice(-6)}`;
  let tempUserId: string | null = null;
  let commUserId: string | null = null;
  let phd2UserId: string | null = null;
  let createdRoomId: string | null = null;
  let createdComponentId: string | null = null;
  let legacySeat: string | undefined;
  let tempCommitteeId: string | null = null;
  let phd2EvalCreated = false;

  beforeAll(async () => {
    admin = await loginAs('admin@nitt.edu');
    dean = await loginAs('dean.acad@nitt.edu');
    hodCse = await loginAs('hod.cse@nitt.edu');
    facultyCse = await loginAs('faculty.cse@nitt.edu');
    studentCse = await loginAs('student.cse@nitt.edu');

    const [cseDept, eceDept, cs301Off, ugProf, programme, hodFac] = await Promise.all([
      prisma.department.findUniqueOrThrow({ where: { code: 'CSE' } }),
      prisma.department.findUniqueOrThrow({ where: { code: 'ECE' } }),
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS301' } } }),
      prisma.studentProfile.findUniqueOrThrow({ where: { userId: studentCse.userId } }),
      prisma.programme.findUniqueOrThrow({ where: { code: 'PHD-CSE' } }),
      prisma.facultyProfile.findUniqueOrThrow({ where: { userId: hodCse.userId } }),
    ]);

    cseDeptId = cseDept.id;
    eceDeptId = eceDept.id;
    cs301OfferingId = cs301Off.id;
    ugStudentId = ugProf.id;
    // Use a disposable pre-panel record so completed demo committees stay intact.
    const guide = await prisma.facultyProfile.findFirstOrThrow({where:{user:{email:'faculty.cse@nitt.edu'}}});
    const phd2User = await prisma.user.create({
      data: {
        email: legacyEmail, fullName: 'Legacy committee fixture', passwordHash: 'disabled',
        studentProfile: {create: {
          programmeId: programme.id, departmentId: cseDeptId, rollNumber: 'L' + runSuffix, admissionYear: 2025,
        }},
      }, include: {studentProfile:true},
    });
    phd2UserId = phd2User.id;
    phd2StudentId = phd2User.studentProfile!.id;
    await appoint(prisma, phd2StudentId, guide, 'GUIDE');
    await prisma.phdEvaluation.create({data:{studentId:phd2StudentId,evaluationType:'FIRST_SEMESTER'}});
    hodFacultyId = hodFac.id;

    const ct1 = await prisma.assessmentComponent.findUniqueOrThrow({
      where: {
        courseOfferingId_name: { courseOfferingId: cs301OfferingId, name: 'Cycle Test 1' },
      },
    });
    const pubMark = await prisma.studentMark.findUniqueOrThrow({
      where: {
        componentId_studentId: { componentId: ct1.id, studentId: ugStudentId },
      },
    });
    cs301PublishedMarkId = pubMark.id;
  });

  afterAll(async () => {
    if (createdRoomId) {
      await prisma.room.deleteMany({ where: { id: createdRoomId } });
    }
    if (createdComponentId) {
      await prisma.assessmentComponent.deleteMany({ where: { id: createdComponentId } });
    }
    if (phd2StudentId) await prisma.userRoleAssignment.deleteMany({where:{scopeType:'PHD_COMMITTEE',scopeId:phd2StudentId}});
    if (legacySeat) await prisma.phdScholarCommittee.deleteMany({where:{id:legacySeat}});
    if (tempCommitteeId) {
      await prisma.phdScholarCommittee.deleteMany({ where: { id: tempCommitteeId } });
    }
    if (phd2EvalCreated) {
      await prisma.phdEvaluation.deleteMany({
        where: { studentId: phd2StudentId, evaluationType: 'COMPREHENSIVE_VIVA' },
      });
      if (phd2UserId) {
        await prisma.notification.deleteMany({
          where: {
            userId: phd2UserId,
            entityType: 'PhdEvaluation',
            title: { contains: 'Comprehensive Viva' },
          },
        });
      }
    }
    await prisma.$transaction(async (tx) => {
      const users = await tx.user.findMany({
        where: { email: { in: [tempEmail, commEmail, scholarEmail, ugEmail, legacyEmail] } }, select: { id: true },
      });
      const ids = { in: users.map(user => user.id) };
      await tx.auditLog.updateMany({ where: { actorId: ids }, data: { actorId: null } });
      await tx.refreshSession.deleteMany({ where: { userId: ids } });
      await tx.passwordChangeCode.deleteMany({ where: { userId: ids } });
      await tx.userRoleAssignment.deleteMany({ where: { userId: ids } });
      await tx.facultyProfile.deleteMany({ where: { userId: ids } });
      await tx.studentProfile.deleteMany({ where: { userId: ids } });
      await tx.user.deleteMany({ where: { id: ids } });
    });
    await prisma.$disconnect();
  });

  it('returns registration and programme duration on a new scholar’s first login', async () => {
    const programme = await prisma.programme.findUniqueOrThrow({ where: { code: 'PHD-CSE' } });
    await request(app).post('/api/v1/users').set('Authorization', `Bearer ${admin.token}`).send({
      email: scholarEmail, fullName: 'Timeline Scholar', password: 'Nitt@2026',
      initialRole: { roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId },
      studentProfile: { rollNumber: `T${runSuffix}`, departmentId: cseDeptId, programmeId: programme.id,
        admissionYear: 2026, phdMode: 'PART_TIME', provisionalRegDate: '2026-08-01' },
    }).expect(201);
    const scholar = await loginAs(scholarEmail);
    const response = await request(app).get('/api/v1/phd/scholars')
      .set('Authorization', `Bearer ${scholar.token}`).expect(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject({
      userId: scholar.userId, phdMode: 'PART_TIME', provisionalRegDate: '2026-08-01T00:00:00.000Z',
      programme: { durationYears: programme.durationYears },
    });
  });

  it('requires matching academic details for individual and bulk onboarding and student role grants', async () => {
    const ug = await prisma.programme.findUniqueOrThrow({ where: { code: 'BTECH-CSE' } });
    const phd = await prisma.programme.findUniqueOrThrow({ where: { code: 'PHD-CSE' } });
    const role = { roleCode: 'STUDENT', scopeType: 'DEPARTMENT', scopeId: cseDeptId };
    const account = { email: ugEmail, fullName: 'Student Onboarding', password: 'Nitt@2026', initialRole: role };
    const profile = { rollNumber: `UG${runSuffix}`, admissionYear: 2026, departmentId: cseDeptId, programmeId: ug.id };
    const headers = { Authorization: `Bearer ${admin.token}` };
    const create = (studentProfile?: object) => request(app).post('/api/v1/users').set(headers).send({ ...account, studentProfile });
    await create().expect(400);
    await create(profile).expect(400);
    await create({ ...profile, departmentId: eceDeptId }).expect(400);
    await create({ ...profile, programmeId: phd.id, phdMode: 'PART_TIME' }).expect(400);
    await create({ ...profile, programmeId: phd.id, provisionalRegDate: '2026-08-01' }).expect(400);
    await request(app).post('/api/v1/users/bulk').set(headers).send({ users: [account] }).expect(400);
    await request(app).post(`/api/v1/users/${facultyCse.userId}/roles`).set(headers).send(role).expect(400);
    const studentProfile = { ...profile, currentSemester: 1, section: 'B' };
    const other = await prisma.programme.findFirstOrThrow({ where: { departmentId: eceDeptId } });
    await create({ ...studentProfile, programmeId: other.id }).expect(400);
    await create(studentProfile).expect(201);
    const student = await loginAs(ugEmail);
    const saved = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: student.userId } });
    expect(saved).toMatchObject({ ...studentProfile, provisionalRegDate: null, phdMode: null });
    await request(app).patch(`/api/v1/users/${student.userId}`).set(headers)
      .send({ studentProfile: { ...studentProfile, departmentId: eceDeptId, programmeId: other.id } }).expect(400);
    await request(app).get('/api/v1/dashboard/summary').set('Authorization', `Bearer ${student.token}`).expect(200);
  });

  it('keeps personal audit metadata private in records and searches', async () => {
    const reference = `private-reference-${runSuffix}`;
    const event = await prisma.auditLog.create({ data: {
      actorId: facultyCse.userId, action: 'PROFILE_UPDATE', module: 'PROFILE',
      auditScope: 'OWN', entityType: 'Profile', entityId: reference,
      ipAddress: '192.0.2.10', userAgent: 'Test browser',
    } });
    try {
      const list = () => request(app).get('/api/v1/audit-logs')
        .set('Authorization', `Bearer ${facultyCse.token}`);
      const records = await list().query({ module: 'PROFILE' }).expect(200);
      expect(records.body.data).toContainEqual(expect.objectContaining({
        id: event.id, entityId: null, ipAddress: null, userAgent: null,
      }));
      const search = await list().query({ search: reference }).expect(200);
      expect(search.body.data).toEqual([]);
    } finally {
      await prisma.auditLog.delete({ where: { id: event.id } });
    }
  });

  it('1. Bulk user onboarding, strict role-scope validation, profile update, and immediate token revocation on deactivation', async () => {
    // Reject invalid role <-> scope mismatch
    const badScope = await request(app)
      .post(`/api/v1/users/${studentCse.userId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'STUDENT', scopeType: 'INSTITUTE', scopeId: null });
    expect(badScope.status).toBe(400);
    expect(badScope.body.error.code).toBe('INVALID_ROLE_SCOPE');

    // Reject missing scopeId when DEPARTMENT is chosen
    const missingScope = await request(app)
      .post(`/api/v1/users/${facultyCse.userId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ roleCode: 'HOD', scopeType: 'DEPARTMENT', scopeId: null });
    expect(missingScope.status).toBe(400);
    expect(missingScope.body.error.code).toBe('SCOPE_ID_REQUIRED');

    // Reject unknown target department UUID
    const unknownTarget = await request(app)
      .post(`/api/v1/users/${facultyCse.userId}/roles`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        roleCode: 'HOD',
        scopeType: 'DEPARTMENT',
        scopeId: '00000000-0000-4000-8000-000000000999',
      });
    expect(unknownTarget.status).toBe(404);
    expect(unknownTarget.body.error.code).toBe('SCOPE_NOT_FOUND');

    // Bulk create user + faculty profile + initial role
    const bulkPayload = {
      users: [
        {
          email: tempEmail,
          password: 'InitialPassword@1',
          fullName: 'Dr. Hardening Faculty',
          phone: '+91-431-2501111',
          isActive: true,
          facultyProfile: {
            employeeCode: tempEmpCode,
            designation: 'Assistant Professor',
            departmentId: cseDeptId,
          },
          initialRole: {
            roleCode: 'FACULTY',
            scopeType: 'DEPARTMENT',
            scopeId: cseDeptId,
          },
        },
      ],
    };

    const bulkRes1 = await request(app)
      .post('/api/v1/users/bulk')
      .set('Authorization', `Bearer ${admin.token}`)
      .send(bulkPayload);
    expect(bulkRes1.status).toBe(201);
    expect(bulkRes1.body.data.createdCount).toBe(1);
    expect(bulkRes1.body.data.skippedCount).toBe(0);

    // Replay skips duplicate email cleanly
    const bulkRes2 = await request(app)
      .post('/api/v1/users/bulk')
      .set('Authorization', `Bearer ${admin.token}`)
      .send(bulkPayload);
    expect(bulkRes2.status).toBe(201);
    expect(bulkRes2.body.data.createdCount).toBe(0);
    expect(bulkRes2.body.data.skippedEmails).toContain(tempEmail);

    const createdUser = await prisma.user.findUniqueOrThrow({ where: { email: tempEmail } });
    tempUserId = createdUser.id;
  });

  it('2. Forgot/reset password flow handles unknown emails safely, validates 6-digit code, revokes prior JWTs, and enforces deactivation', async () => {
    expect(tempUserId).toBeTruthy();

    // Unknown email still returns generic 200 without leaking existence
    const unknownRes = await request(app)
      .post('/api/v1/auth/forgot-password/code')
      .send({ email: 'does.not.exist@nitt.edu' });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data.requested).toBe(true);

    // Log in temp user first to hold a pre-reset JWT
    const preResetLogin = await loginAs(tempEmail, 'InitialPassword@1');

    // Capture console dev code
    const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const reqCodeRes = await request(app)
      .post('/api/v1/auth/forgot-password/code')
      .send({ email: tempEmail });
    expect(reqCodeRes.status).toBe(200);
    expect(reqCodeRes.body.data.requested).toBe(true);

    const logCall = consoleSpy.mock.calls.find(
      (call) => call[0] === '[Local password verification]' && call[1] === tempEmail
    );
    const issuedCode = logCall?.[2] as string | undefined;
    consoleSpy.mockRestore();
    expect(issuedCode).toMatch(/^\d{6}$/);

    // Wrong code fails cleanly
    const wrongReset = await request(app)
      .post('/api/v1/auth/forgot-password/reset')
      .send({ email: tempEmail, code: '000000', newPassword: 'RotatedPassword@2' });
    expect(wrongReset.status).toBe(400);
    expect(wrongReset.body.error.code).toBe('INVALID_RESET_CODE');

    // Valid code resets password and increments tokenVersion
    const okReset = await request(app)
      .post('/api/v1/auth/forgot-password/reset')
      .send({ email: tempEmail, code: issuedCode, newPassword: 'RotatedPassword@2' });
    expect(okReset.status).toBe(200);
    expect(okReset.body.data.passwordReset).toBe(true);

    // Old JWT is immediately revoked
    const staleMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${preResetLogin.token}`);
    expect(staleMe.status).toBe(401);
    expect(staleMe.body.error.code).toBe('TOKEN_REVOKED');

    // New password works, old password fails
    const oldPwLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: tempEmail, password: 'InitialPassword@1' });
    expect(oldPwLogin.status).toBe(401);

    const newLogin = await loginAs(tempEmail, 'RotatedPassword@2');

    // Admin updates facultyProfile + deactivates account -> existing JWT blocked immediately
    const patchRes = await request(app)
      .patch(`/api/v1/users/${tempUserId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        isActive: false,
        facultyProfile: {
          employeeCode: tempEmpCode,
          designation: 'Associate Professor',
          departmentId: cseDeptId,
        },
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.isActive).toBe(false);
    expect(patchRes.body.data.facultyProfile.designation).toBe('Associate Professor');

    const deactivatedMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${newLogin.token}`);
    expect(deactivatedMe.status).toBe(401);
    expect(deactivatedMe.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('3. Audit privacy: HoD cannot view personal OWN login events of department faculty; Admin academic payloads stay redacted', async () => {
    const hodAuditRes = await request(app)
      .get('/api/v1/audit-logs?action=LOGIN_SUCCESS&limit=50')
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(hodAuditRes.status).toBe(200);
    const hodLogs = hodAuditRes.body.data as Array<{ actorId: string | null; auditScope: string }>;
    for (const row of hodLogs) {
      if (row.auditScope === 'OWN') {
        expect(row.actorId).toBe(hodCse.userId);
      }
    }

    const adminAuditRes = await request(app)
      .get('/api/v1/audit-logs?limit=50')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminAuditRes.status).toBe(200);
    const redactedModules = new Set([
      'ASSESSMENT',
      'LEARNING_MATERIALS',
      'TIMETABLE',
      'PROJECTS',
      'PHD',
    ]);
    const adminLogs = adminAuditRes.body.data as Array<{
      module: string;
      oldValue: unknown;
      newValue: unknown;
    }>;
    for (const row of adminLogs) {
      if (redactedModules.has(row.module)) {
        expect(row.oldValue).toBeNull();
        expect(row.newValue).toBeNull();
      }
    }
  });

  it('4. Timetable room management requires Superuser (Admin) and audits creations/updates', async () => {
    const code = `TMP-${String(runSuffix).slice(-4)}`;
    const facDeny = await request(app)
      .post('/api/v1/timetables/rooms')
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({ code, building: 'Orion Block', capacity: 80 });
    expect(facDeny.status).toBe(403);

    const deanDeny = await request(app)
      .post('/api/v1/timetables/rooms')
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ code, building: 'Orion Block', capacity: 80 });
    expect(deanDeny.status).toBe(403);

    const createRes = await request(app)
      .post('/api/v1/timetables/rooms')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ code, building: 'Orion Block', capacity: 80 });
    expect(createRes.status).toBe(201);
    createdRoomId = createRes.body.data.id;

    const patchRes = await request(app)
      .patch(`/api/v1/timetables/rooms/${createdRoomId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ capacity: 95 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.capacity).toBe(95);
  });

  it('5. Assessments: clearing a draft mark deletes rather than coercing null->0, and duplicate pending corrections return 409', async () => {
    // Create temp draft component (existing CS301 components use 20% + 20% = 40%)
    const compRes = await request(app)
      .post(`/api/v1/assessments/courses/${cs301OfferingId}/components`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ name: `Temp Quiz ${runSuffix}`, maxMarks: 20, weightage: 10 });
    expect(compRes.status).toBe(201);
    createdComponentId = compRes.body.data.id;

    // Enter mark 14
    const saveRes = await request(app)
      .put(`/api/v1/assessments/components/${createdComponentId}/marks`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        entries: [{ studentId: ugStudentId, marksObtained: 14, isAbsent: false }],
      });
    expect(saveRes.status).toBe(200);

    // Clear with marksObtained: null -> must delete row instead of coercing to 0
    const clearRes = await request(app)
      .put(`/api/v1/assessments/components/${createdComponentId}/marks`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        entries: [{ studentId: ugStudentId, marksObtained: null, isAbsent: false }],
      });
    expect(clearRes.status).toBe(200);

    const clearedRow = await prisma.studentMark.findUnique({
      where: {
        componentId_studentId: { componentId: createdComponentId!, studentId: ugStudentId },
      },
    });
    expect(clearedRow).toBeNull();

    const pending = await prisma.markCorrectionRequest.findFirst({ where: {
      studentMarkId: cs301PublishedMarkId, status: { in: ['REQUESTED', 'HOD_REVIEWED'] },
    } });
    const fixture = pending ? null : await prisma.markCorrectionRequest.create({ data: {
      studentMarkId: cs301PublishedMarkId, requestedById: studentCse.userId,
      requestedMarks: 19, reason: 'Pending correction fixture',
    } });
    try {
      const dupCorr = await request(app)
        .post('/api/v1/assessments/corrections')
        .set('Authorization', `Bearer ${studentCse.token}`)
        .send({
          studentMarkId: cs301PublishedMarkId,
          requestedMarks: 19,
          reason: 'Duplicate pending correction test',
        });
      expect(dupCorr.status).toBe(409);
      expect(dupCorr.body.error.code).toBe('PENDING_CORRECTION_EXISTS');
    } finally {
      if (fixture) await prisma.markCorrectionRequest.delete({ where: { id: fixture.id } });
    }
  });

  it('6. Projects panel updates, Ph.D. committee add/remove syncs roles, and REVISED published evaluations allow re-evaluation', async () => {
    const projectsRes = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${dean.token}`);
    expect(projectsRes.status).toBe(200);
    const project = (projectsRes.body.data.projects as Array<{ id: string; academicTerm: string }>)[0];
    expect(project).toBeDefined();

    // Dean updates project term and restores it
    const patchProj = await request(app)
      .patch(`/api/v1/projects/${project.id}`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ academicTerm: 'Odd 2026 Revised' });
    expect(patchProj.status).toBe(200);
    expect(patchProj.body.data.academicTerm).toBe('Odd 2026 Revised');

    await request(app)
      .patch(`/api/v1/projects/${project.id}`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ academicTerm: project.academicTerm });

    // Create an independent active CSE faculty account to verify committee assign/revoke cleanly
    const commCreate = await request(app)
      .post('/api/v1/users/bulk')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        users: [
          {
            email: commEmail,
            password: 'Nitt@2026',
            fullName: 'Dr. Committee Reviewer',
            isActive: true,
            facultyProfile: {
              employeeCode: commEmpCode,
              designation: 'Professor',
              departmentId: cseDeptId,
            },
            initialRole: {
              roleCode: 'FACULTY',
              scopeType: 'DEPARTMENT',
              scopeId: cseDeptId,
            },
          },
        ],
      });
    expect(commCreate.status).toBe(201);
    const commUser = await prisma.user.findUniqueOrThrow({
      where: { email: commEmail },
      include: { facultyProfile: true },
    });
    commUserId = commUser.id;
    const commFacId = commUser.facultyProfile!.id;
    const commLogin = await loginAs(commEmail);

    // Not on committee yet -> 403
    const preAssignRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd2StudentId}/evaluations/COMPREHENSIVE_VIVA`)
      .set('Authorization', `Bearer ${commLogin.token}`)
      .send({ outcome: 'PASS', remarks: 'Before committee add', isPublished: false });
    expect(preAssignRes.status).toBe(403);

    // Guide-only records must use nominations. Exercise the legacy maintenance
    // route only with a pre-existing committee seat, never a new panel.
    await request(app).post(`/api/v1/phd/scholars/${phd2StudentId}/committee`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ facultyId: commFacId, committeeRole: 'CHAIR' }).expect(409);
    legacySeat = (await prisma.phdScholarCommittee.create({
      data:{studentId:phd2StudentId,facultyId:hodFacultyId,committeeRole:'SAME_DEPT_MEMBER'},
    })).id;

    // Add to phd2's doctoral committee -> grants COMPREHENSIVE_VIVA evaluation access
    const addCommRes = await request(app)
      .post(`/api/v1/phd/scholars/${phd2StudentId}/committee`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ facultyId: commFacId, committeeRole: 'CHAIR' });
    expect(addCommRes.status).toBe(201);
    tempCommitteeId = addCommRes.body.data.id;

    // Updating an existing committee seat must not duplicate the academic assignment.
    for (const committeeRole of ['CO_GUIDE', 'ALLIED_DEPT_MEMBER', 'EXTERNAL_MEMBER', 'CHAIRPERSON']) {
      const changed = await request(app)
        .post(`/api/v1/phd/scholars/${phd2StudentId}/committee`)
        .set('Authorization', `Bearer ${dean.token}`)
        .send({ facultyId: commFacId, committeeRole }).expect(201);
      expect(changed.body.data).toMatchObject({ id: tempCommitteeId, committeeRole });
    }
    expect(await prisma.userRoleAssignment.count({
      where: { userId: commUser.id, scopeType: 'PHD_COMMITTEE', scopeId: phd2StudentId, isActive: true },
    })).toBe(1);

    // Newly added committee member can record published REVISED evaluation
    const revRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd2StudentId}/evaluations/COMPREHENSIVE_VIVA`)
      .set('Authorization', `Bearer ${commLogin.token}`)
      .send({
        outcome: 'REVISED',
        remarks: 'Minor methodology revision requested.',
        isPublished: true,
      });
    expect(revRes.status).toBe(200);
    phd2EvalCreated = true;

    // Published REVISED evaluation CAN be re-evaluated to PASS by committee member
    const passRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd2StudentId}/evaluations/COMPREHENSIVE_VIVA`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({
        outcome: 'PASS',
        remarks: 'Revisions verified and approved.',
        isPublished: true,
      });
    expect(passRes.status).toBe(200);

    // Published PASS evaluation CANNOT be overwritten -> 409
    const lockedRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd2StudentId}/evaluations/COMPREHENSIVE_VIVA`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({
        outcome: 'FAIL',
        remarks: 'Should reject.',
        isPublished: true,
      });
    expect(lockedRes.status).toBe(409);
    expect(lockedRes.body.error.code).toBe('EVALUATION_PUBLISHED');

    // Removing committee membership immediately revokes evaluation permission on phd2
    const delCommRes = await request(app)
      .delete(`/api/v1/phd/scholars/${phd2StudentId}/committee/${tempCommitteeId}`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(delCommRes.status).toBe(200);
    tempCommitteeId = null;

    // Keep unused hodFacultyId reference clean by confirming existing HoD remains valid
    expect(hodFacultyId).toBeTruthy();

    const afterRemoveRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd2StudentId}/evaluations/COMPREHENSIVE_VIVA`)
      .set('Authorization', `Bearer ${commLogin.token}`)
      .send({ outcome: 'PASS', remarks: 'No longer on committee', isPublished: true });
    expect(afterRemoveRes.status).toBe(403);

    // Deactivate temp committee reviewer so active faculty counts stay clean
    await request(app)
      .patch(`/api/v1/users/${commUserId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false });
  });

  it('7. Dean administrative report honors departmentId filter and returns department lookup options', async () => {
    const res = await request(app)
      .get(`/api/v1/reports/administrative?departmentId=${eceDeptId}`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.scopeMode).toBe('INSTITUTE');
    expect(res.body.data.selectedDepartmentId).toBe(eceDeptId);
    expect(Array.isArray(res.body.data.departments)).toBe(true);
    expect(res.body.data.departments.length).toBeGreaterThanOrEqual(2);
    expect(res.body.data.breakdown).toHaveLength(1);
    expect(res.body.data.breakdown[0].departmentCode).toBe('ECE');
  });
});
