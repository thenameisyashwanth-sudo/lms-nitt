import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { lockCourseOfferingCohort } from '../src/services/enrolmentCohortLock.js';

interface LoginState {
  token: string;
  userId: string;
  assignmentIds: string[];
}

async function loginAs(email: string, password = 'Nitt@2026'): Promise<LoginState> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return {
    token: res.body.data.accessToken,
    userId: res.body.data.user.id,
    assignmentIds: res.body.data.assignments.map((assignment: { id: string }) => assignment.id),
  };
}

async function waitForCohortLockWaiters(expected: number): Promise<boolean> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS "count"
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND wait_event_type = 'Lock'
        AND query ILIKE '%course_offerings%'
    `;
    if (Number(rows[0]?.count ?? 0n) >= expected) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
}

describe('LMS-NITT Phase 4 — Module 5A: Semester Assessments, Marks Pipeline & Corrections', () => {
  let admin: LoginState;
  let dean: LoginState;
  let hodCse: LoginState;
  let facultyCse: LoginState;
  let studentCse: LoginState;

  let cs301OfferingId: string;
  let cs302OfferingId: string;
  let ugStudentId: string;
  let cs301PublishedMarkId: string;
  let cs301DraftCompId: string;

  const createdComponentIds: string[] = [];
  const createdCorrectionIds: string[] = [];
  const createdTestUserIds: string[] = [];
  const createdOfferingIds: string[] = [];
  const createdFacultyAssignmentIds: string[] = [];
  const createdRoleAssignmentIds: string[] = [];

  beforeAll(async () => {
    admin = await loginAs('admin@nitt.edu');
    dean = await loginAs('dean.acad@nitt.edu');
    hodCse = await loginAs('hod.cse@nitt.edu');
    facultyCse = await loginAs('faculty.cse@nitt.edu');
    studentCse = await loginAs('student.cse@nitt.edu');

    const [cs301Off, cs302Off, studentProf] = await Promise.all([
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS301' } } }),
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS302' } } }),
      prisma.studentProfile.findUniqueOrThrow({ where: { userId: studentCse.userId } }),
    ]);

    cs301OfferingId = cs301Off.id;
    cs302OfferingId = cs302Off.id;
    ugStudentId = studentProf.id;

    const cs301Ct1 = await prisma.assessmentComponent.findUniqueOrThrow({
      where: {
        courseOfferingId_name: { courseOfferingId: cs301OfferingId, name: 'Cycle Test 1' },
      },
    });
    const pubMark = await prisma.studentMark.findUniqueOrThrow({
      where: {
        componentId_studentId: { componentId: cs301Ct1.id, studentId: ugStudentId },
      },
    });
    cs301PublishedMarkId = pubMark.id;

    const draft = await prisma.assessmentComponent.create({ data: {
      courseOfferingId: cs301OfferingId, name: `Draft visibility ${Date.now()}`,
      maxMarks: 20, weightage: 0, createdById: hodCse.userId,
      marks: { create: { studentId: ugStudentId, enteredById: hodCse.userId, marksObtained: 14, status: 'DRAFT' } },
    } });
    cs301DraftCompId = draft.id;
    createdComponentIds.push(draft.id);
  });

  afterAll(async () => {
    if (createdCorrectionIds.length > 0) {
      await prisma.notification.deleteMany({
        where: {
          entityType: 'MarkCorrectionRequest',
          entityId: { in: createdCorrectionIds },
        },
      });
      await prisma.markCorrectionRequest.deleteMany({
        where: { id: { in: createdCorrectionIds } },
      });
    }
    if (createdComponentIds.length > 0) {
      await prisma.notification.deleteMany({
        where: {
          entityType: 'AssessmentComponent',
          entityId: { in: createdComponentIds },
        },
      });
      await prisma.assessmentComponent.deleteMany({
        where: { id: { in: createdComponentIds } },
      });
    }
    if (createdTestUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdTestUserIds } } });
    }
    if (createdRoleAssignmentIds.length > 0) {
      await prisma.userRoleAssignment.deleteMany({ where: { id: { in: createdRoleAssignmentIds } } });
    }
    if (createdFacultyAssignmentIds.length > 0) {
      await prisma.facultyCourseAssignment.deleteMany({
        where: { id: { in: createdFacultyAssignmentIds } },
      });
    }
    if (createdOfferingIds.length > 0) {
      await prisma.courseOffering.deleteMany({ where: { id: { in: createdOfferingIds } } });
    }
    await prisma.$disconnect();
  });

  it('uses only a validated active assignment for workspace context, without accepting forged assignment ids', async () => {
    const activeContext = await request(app)
      .get('/api/v1/assessments/courses-context')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .set('X-Active-Role-Assignment', studentCse.assignmentIds[0]);
    expect(activeContext.status).toBe(200);
    expect(activeContext.body.data.roleMode).toBe('STUDENT');

    const invalidContext = await request(app)
      .get('/api/v1/assessments/courses-context')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .set('X-Active-Role-Assignment', 'not-an-active-assignment');
    expect(invalidContext.status).toBe(400);
    expect(invalidContext.body.error.code).toBe('INVALID_ACTIVE_ROLE_ASSIGNMENT');
  });

  it('exports only the permitted assessment rows for each login', async () => {
    const phd = await loginAs('phd.cse@nitt.edu');
    const scholar = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: phd.userId } });
    const external = await prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'EC301' } } });
    const cases = [
      { key: 'own', offering: cs301OfferingId, student: ugStudentId, published: true },
      { key: 'draft', offering: cs302OfferingId, student: ugStudentId, published: false },
      { key: 'scholar', offering: cs302OfferingId, student: scholar.id, published: true },
      { key: 'external', offering: external.id, student: scholar.id, published: false },
    ];
    const marker = `Export scope ${Date.now()} `;
    for (const c of cases) {
      const component = await prisma.assessmentComponent.create({ data: {
        courseOfferingId: c.offering, name: marker + c.key, maxMarks: 10, weightage: 0,
        createdById: dean.userId, marks: { create: { studentId: c.student, enteredById: dean.userId,
          marksObtained: 8, status: c.published ? 'PUBLISHED' : 'DRAFT' } },
      } });
      createdComponentIds.push(component.id);
    }
    const expectations: [LoginState, string[]][] = [
      [studentCse, ['own']], [phd, ['scholar']], [facultyCse, ['draft', 'scholar']],
      [hodCse, ['own', 'draft', 'scholar']], [dean, cases.map(c => c.key)], [admin, []],
    ];
    for (const [user, allowed] of expectations) {
      for (const offering of [null, external.id]) {
        const result = await request(app).get('/api/v1/assessments/export')
          .query(offering ? { courseOfferingId: offering } : {})
          .set('Authorization', `Bearer ${user.token}`).expect(200).expect('Content-Type', /text\/csv/);
        for (const c of cases) {
          expect(result.text.includes(marker + c.key)).toBe(
            allowed.includes(c.key) && (!offering || c.offering === offering)
          );
        }
        if (user === admin) {
          expect(result.text).toContain('Published Marks Count');
          expect(result.text).not.toContain('Student Name');
        }
      }
    }
  });

  it('1. STUDENT sees ONLY PUBLISHED marks on /my-marks, gets 403 on /courses/:id/marks, and can request correction on published mark', async () => {
    const myRes = await request(app)
      .get('/api/v1/assessments/my-marks')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(myRes.status).toBe(200);

    const courses = myRes.body.data.courses as Array<{
      courseOffering: { id: string; course: { code: string } };
      components: Array<{
        componentId: string;
        name: string;
        mark: { id: string; status: string; marksObtained: number | null } | null;
      }>;
    }>;

    const cs301 = courses.find((c) => c.courseOffering.id === cs301OfferingId);
    expect(cs301).toBeDefined();

    const ct1 = cs301!.components.find((c) => c.name === 'Cycle Test 1');
    expect(ct1?.mark).not.toBeNull();
    expect(ct1?.mark?.status).toBe('PUBLISHED');

    // The test-owned component mark is DRAFT -> mark MUST be null (never leaked to student)
    const ct2 = cs301!.components.find((c) => c.componentId === cs301DraftCompId);
    expect(ct2?.mark).toBeNull();

    // Student gets 403 on course marks matrix
    const matrixRes = await request(app)
      .get(`/api/v1/assessments/courses/${cs301OfferingId}/marks`)
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(matrixRes.status).toBe(403);

    // Seeded CS301 Cycle Test 1 already has an open correction request; duplicates are blocked with 409.
    const dupCorrRes = await request(app)
      .post('/api/v1/assessments/corrections')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({
        studentMarkId: cs301PublishedMarkId,
        requestedMarks: 18,
        reason: 'Duplicate pending correction check',
      });
    expect(dupCorrRes.status).toBe(409);
    expect(dupCorrRes.body.error.code).toBe('PENDING_CORRECTION_EXISTS');

    // Student submits correction request on a clean published mark -> 201
    const cleanComp = await prisma.assessmentComponent.create({
      data: {
        courseOffering: { connect: { id: cs301OfferingId } },
        createdBy: { connect: { id: hodCse.userId } },
        name: `Test1 Clean Published ${Date.now()}`,
        maxMarks: 20,
        weightage: 5,
        isLocked: true,
        lockedAt: new Date(),
      },
    });
    createdComponentIds.push(cleanComp.id);
    const cleanMark = await prisma.studentMark.create({
      data: {
        component: { connect: { id: cleanComp.id } },
        student: { connect: { id: ugStudentId } },
        marksObtained: 15,
        isAbsent: false,
        status: 'PUBLISHED',
        enteredBy: { connect: { id: hodCse.userId } },
        approvedBy: { connect: { id: hodCse.userId } },
        approvedAt: new Date(),
        publishedBy: { connect: { id: dean.userId } },
        publishedAt: new Date(),
      },
    });

    const corrRes = await request(app)
      .post('/api/v1/assessments/corrections')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({
        studentMarkId: cleanMark.id,
        requestedMarks: 18,
        reason: 'Test verification: Question 2 sub-part totalling correction',
      });
    expect(corrRes.status).toBe(201);
  });

  it('serializes simultaneous requests for the remaining assessment weight', async () => {
    const sum = await prisma.assessmentComponent.aggregate({ where: { courseOfferingId: cs302OfferingId }, _sum: { weightage: true } });
    const available = 100 - Number(sum._sum.weightage ?? 0);
    expect(available).toBeGreaterThan(0);
    const responses = await Promise.all(['A', 'B'].map(name =>
      request(app).post(`/api/v1/assessments/courses/${cs302OfferingId}/components`)
        .set('Authorization', `Bearer ${facultyCse.token}`).send({ name: 'Concurrent quiz ' + name, maxMarks: 10, weightage: available }),
    ));
    const created = responses.filter(r => r.status === 201).map(r => r.body.data.id as string);
    try {
      expect(created).toHaveLength(1);
      expect(responses.find(r => r.status !== 201)?.status).toBe(400);
    } finally {
      await prisma.assessmentComponent.deleteMany({ where: { id: { in: created } } });
    }
  });

  it('2. FACULTY can create/edit components and enter marks on assigned CS302 before lock, gets 409 after lock, and gets 403 on approve/publish', async () => {
    const compRes = await request(app)
      .post(`/api/v1/assessments/courses/${cs302OfferingId}/components`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({
        name: 'Quiz Test (Phase 4)',
        maxMarks: 10,
        weightage: 10,
      });
    expect(compRes.status).toBe(201);
    const compId = compRes.body.data.id as string;
    createdComponentIds.push(compId);

    // Edit component before lock
    const editRes = await request(app)
      .patch(`/api/v1/assessments/components/${compId}`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({ name: 'Quiz 1 (Phase 4)' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.name).toBe('Quiz 1 (Phase 4)');

    // Enter marks before lock
    const enterRes = await request(app)
      .put(`/api/v1/assessments/components/${compId}/marks`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({
        entries: [{ studentId: ugStudentId, marksObtained: 8.5, isAbsent: false }],
      });
    expect(enterRes.status).toBe(200);
    const reduced = await request(app).patch(`/api/v1/assessments/components/${compId}`)
      .set('Authorization', `Bearer ${facultyCse.token}`).send({ maxMarks: 8 });
    expect(reduced.status).toBe(400);
    expect(reduced.body.error.code).toBe('MAX_MARKS_TOO_LOW');

    // Faculty CANNOT approve or publish without delegation
    const unauthApprove = await request(app)
      .post(`/api/v1/assessments/components/${compId}/approve`)
      .set('Authorization', `Bearer ${facultyCse.token}`);
    expect(unauthApprove.status).toBe(403);

    const unauthPublish = await request(app)
      .post(`/api/v1/assessments/components/${compId}/publish`)
      .set('Authorization', `Bearer ${facultyCse.token}`);
    expect(unauthPublish.status).toBe(403);

    // Lock component
    const lockRes = await request(app)
      .post(`/api/v1/assessments/components/${compId}/lock`)
      .set('Authorization', `Bearer ${facultyCse.token}`);
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.data.isLocked).toBe(true);

    // Editing component or entering marks AFTER lock returns 409 Conflict
    const postLockEdit = await request(app)
      .patch(`/api/v1/assessments/components/${compId}`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({ maxMarks: 20 });
    expect(postLockEdit.status).toBe(409);

    const postLockMarks = await request(app)
      .put(`/api/v1/assessments/components/${compId}/marks`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({
        entries: [{ studentId: ugStudentId, marksObtained: 9.5, isAbsent: false }],
      });
    expect(postLockMarks.status).toBe(409);
  });

  it('3 & 4. HOD approves CSE marks & reviews correction (403 on publish); DEAN publishes marks & executes correction atomically with audit delta', async () => {
    // Create a dedicated CS302 component for full pipeline test
    const compRes = await request(app)
      .post(`/api/v1/assessments/courses/${cs302OfferingId}/components`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({
        name: 'Assignment Pipeline Test',
        maxMarks: 10,
        weightage: 10,
      });
    expect(compRes.status).toBe(201);
    const compId = compRes.body.data.id as string;
    createdComponentIds.push(compId);

    await request(app)
      .put(`/api/v1/assessments/components/${compId}/marks`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({
        entries: [{ studentId: ugStudentId, marksObtained: 7.5, isAbsent: false }],
      });

    // HoD CSE approves & finalizes CSE marks
    const approveRes = await request(app)
      .post(`/api/v1/assessments/components/${compId}/approve`)
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.approvedCount).toBe(1);

    // HoD CSE CANNOT publish without marks.publish delegation
    const hodPubRes = await request(app)
      .post(`/api/v1/assessments/components/${compId}/publish`)
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(hodPubRes.status).toBe(403);

    // Dean publishes approved marks & creates student notification
    const deanPubRes = await request(app)
      .post(`/api/v1/assessments/components/${compId}/publish`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(deanPubRes.status).toBe(200);
    expect(deanPubRes.body.data.publishedCount).toBe(1);

    const pubNotif = await prisma.notification.findFirst({
      where: {
        userId: studentCse.userId,
        entityType: 'AssessmentComponent',
        entityId: compId,
      },
    });
    expect(pubNotif).not.toBeNull();

    // Now test full Post-Publish Correction Workflow on that newly published mark!
    const markRow = await prisma.studentMark.findUniqueOrThrow({
      where: { componentId_studentId: { componentId: compId, studentId: ugStudentId } },
    });

    const corrCreate = await request(app)
      .post('/api/v1/assessments/corrections')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({
        studentMarkId: markRow.id,
        requestedMarks: 9,
        reason: 'Missed bonus question evaluation',
      });
    expect(corrCreate.status).toBe(201);
    const corrId = corrCreate.body.data.id as string;
    createdCorrectionIds.push(corrId);

    // HoD reviews -> HOD_REVIEWED
    const hodReview = await request(app)
      .patch(`/api/v1/assessments/corrections/${corrId}/hod-review`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ note: 'Verified answer script; bonus question was omitted.' });
    expect(hodReview.status).toBe(200);
    expect(hodReview.body.data.status).toBe('HOD_REVIEWED');

    // Dean approves -> updates student_marks.marksObtained atomically + writes audit_logs delta
    const deanDecide = await request(app)
      .patch(`/api/v1/assessments/corrections/${corrId}/decide`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ decision: 'APPROVE', note: 'Approved based on HoD verification.' });
    expect(deanDecide.status).toBe(200);
    expect(deanDecide.body.data.status).toBe('APPROVED');

    const updatedMark = await prisma.studentMark.findUniqueOrThrow({ where: { id: markRow.id } });
    expect(Number(updatedMark.marksObtained)).toBe(9);

    const deltaAudit = await prisma.auditLog.findFirst({
      where: {
        action: 'EXECUTE_MARK_CORRECTION',
        entityId: markRow.id,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(deltaAudit).not.toBeNull();
    expect((deltaAudit?.oldValue as { marksObtained?: number })?.marksObtained).toBe(7.5);
    expect((deltaAudit?.newValue as { marksObtained?: number })?.marksObtained).toBe(9);

    for (const reviewer of [admin, dean]) {
      const audit = await request(app).get('/api/v1/audit-logs')
        .query({ action: 'EXECUTE_MARK_CORRECTION', search: markRow.id })
        .set('Authorization', `Bearer ${reviewer.token}`);
      expect(audit.status).toBe(200);
      const entry = audit.body.data.find((row: { id: string }) => row.id === deltaAudit!.id);
      expect(entry.actor.id).toBe(dean.userId);
      if (reviewer === admin) {
        expect(entry.oldValue).toBeNull();
        expect(entry.newValue).toBeNull();
      } else {
        expect(entry.oldValue.marksObtained).toBe(7.5);
        expect(entry.newValue.marksObtained).toBe(9);
      }
    }

    const second = await request(app).post('/api/v1/assessments/corrections')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ studentMarkId: markRow.id, requestedMarks: 8, reason: 'Verify the revised total.' });
    expect(second.status).toBe(201);
    const secondId = second.body.data.id;
    createdCorrectionIds.push(secondId);
    const decisions = await Promise.all(['APPROVE', 'REJECT'].map(decision =>
      request(app).patch(`/api/v1/assessments/corrections/${secondId}/decide`)
        .set('Authorization', `Bearer ${dean.token}`).send({ decision, note: 'Checked the revised total.' })
    ));
    expect(decisions.map(r => r.status).sort()).toEqual([200, 409]);
    const approved = decisions[0].status === 200;
    const finalRequest = await prisma.markCorrectionRequest.findUniqueOrThrow({ where: { id: secondId } });
    const finalMark = await prisma.studentMark.findUniqueOrThrow({ where: { id: markRow.id } });
    expect(finalRequest.status).toBe(approved ? 'APPROVED' : 'REJECTED');
    expect(Number(finalMark.marksObtained)).toBe(approved ? 8 : 9);
    const decisionLogs = await prisma.auditLog.findMany({ where: { OR: [
      { entityId: secondId, action: 'REJECT_MARK_CORRECTION' },
      { entityId: markRow.id, action: 'EXECUTE_MARK_CORRECTION', newValue: { path: ['correctionRequestId'], equals: secondId } },
    ] } });
    expect(decisionLogs.map(row => row.action)).toEqual([approved ? 'EXECUTE_MARK_CORRECTION' : 'REJECT_MARK_CORRECTION']);

  });

  it('5. ADMIN gets 403 on viewing/entering/approving/publishing/correcting marks, and /export returns technical aggregates ONLY', async () => {
    const viewRes = await request(app)
      .get(`/api/v1/assessments/courses/${cs301OfferingId}/marks`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(viewRes.status).toBe(403);

    const enterRes = await request(app)
      .put(`/api/v1/assessments/components/${cs301DraftCompId}/marks`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ entries: [{ studentId: ugStudentId, marksObtained: 19, isAbsent: false }] });
    expect(enterRes.status).toBe(403);

    const approveRes = await request(app)
      .post(`/api/v1/assessments/components/${cs301DraftCompId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(approveRes.status).toBe(403);

    const publishRes = await request(app)
      .post(`/api/v1/assessments/components/${cs301DraftCompId}/publish`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(publishRes.status).toBe(403);

    const corrListRes = await request(app)
      .get('/api/v1/assessments/corrections')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(corrListRes.status).toBe(403);

    const exportRes = await request(app)
      .get('/api/v1/assessments/export?format=csv')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers['content-type']).toContain('text/csv');
    expect(exportRes.text).toContain('Total Components');
    expect(exportRes.text).toContain('Published Marks Count');
    expect(exportRes.text).not.toContain('Aravindh Subramanian');
    expect(exportRes.text).not.toContain('106124001');
  });

  it('6. H4: Blocks lock/approve/publish with incomplete cohort and allows complete cohort including isAbsent=true', async () => {
    const compRes = await request(app)
      .post(`/api/v1/assessments/courses/${cs301OfferingId}/components`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        name: `H4 Cohort Check ${Date.now()}`,
        maxMarks: 10,
        weightage: 5,
      });
    expect(compRes.status).toBe(201);
    const compId = compRes.body.data.id as string;

    try {
      // No marks entered yet -> lock and approve must return 409 INCOMPLETE_COHORT_MARKS
      const lockIncomplete = await request(app)
        .post(`/api/v1/assessments/components/${compId}/lock`)
        .set('Authorization', `Bearer ${hodCse.token}`);
      expect(lockIncomplete.status).toBe(409);
      expect(lockIncomplete.body.error.code).toBe('INCOMPLETE_COHORT_MARKS');
      expect(lockIncomplete.body.error.details.missingCount).toBeGreaterThan(0);

      const approveIncomplete = await request(app)
        .post(`/api/v1/assessments/components/${compId}/approve`)
        .set('Authorization', `Bearer ${hodCse.token}`);
      expect(approveIncomplete.status).toBe(409);
      expect(approveIncomplete.body.error.code).toBe('INCOMPLETE_COHORT_MARKS');

      // Enter explicit isAbsent=true for all active enrolled students
      const enrolments = await prisma.enrolment.findMany({
        where: { courseOfferingId: cs301OfferingId, isActive: true },
        select: { studentId: true },
      });
      const enterRes = await request(app)
        .put(`/api/v1/assessments/components/${compId}/marks`)
        .set('Authorization', `Bearer ${hodCse.token}`)
        .send({
          entries: enrolments.map((e, idx) =>
            idx === 0
              ? { studentId: e.studentId, marksObtained: null, isAbsent: true }
              : { studentId: e.studentId, marksObtained: 8, isAbsent: false }
          ),
        });
      expect(enterRes.status).toBe(200);

      const lockComplete = await request(app)
        .post(`/api/v1/assessments/components/${compId}/lock`)
        .set('Authorization', `Bearer ${hodCse.token}`);
      expect(lockComplete.status).toBe(200);

      const approveComplete = await request(app)
        .post(`/api/v1/assessments/components/${compId}/approve`)
        .set('Authorization', `Bearer ${hodCse.token}`);
      expect(approveComplete.status).toBe(200);

      const publishComplete = await request(app)
        .post(`/api/v1/assessments/components/${compId}/publish`)
        .set('Authorization', `Bearer ${dean.token}`);
      expect(publishComplete.status).toBe(200);
    } finally {
      await prisma.studentMark.deleteMany({ where: { componentId: compId } });
      await prisma.assessmentComponent.deleteMany({ where: { id: compId } });
    }
  });

  it('serializes enrolment creation before cohort completion checks', async () => {
    const ts = Date.now();
    const baseOffering = await prisma.courseOffering.findUniqueOrThrow({
      where: { id: cs301OfferingId },
      select: { courseId: true, semesterId: true, course: { select: { departmentId: true } } },
    });
    const offering = await prisma.courseOffering.create({
      data: {
        courseId: baseOffering.courseId,
        semesterId: baseOffering.semesterId,
        section: `H4${String(ts).slice(-8)}`,
      },
    });
    createdOfferingIds.push(offering.id);
    const departmentId = baseOffering.course.departmentId;
    const hodFaculty = await prisma.facultyProfile.findUniqueOrThrow({
      where: { userId: hodCse.userId },
    });
    const facultyAssignment = await prisma.facultyCourseAssignment.create({
      data: { facultyId: hodFaculty.id, courseOfferingId: offering.id, isPrimary: true },
    });
    createdFacultyAssignmentIds.push(facultyAssignment.id);
    const facultyRole = await prisma.role.findUniqueOrThrow({ where: { code: 'FACULTY' } });
    const roleAssignment = await prisma.userRoleAssignment.create({
      data: {
        userId: hodCse.userId,
        roleId: facultyRole.id,
        scopeType: 'COURSE_OFFERING',
        scopeId: offering.id,
      },
    });
    createdRoleAssignmentIds.push(roleAssignment.id);
    const programme = await prisma.programme.findFirstOrThrow({
      where: { departmentId },
    });
    const studentRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: `h4.concurrent.${ts}@nitt.edu`,
        fullName: 'H4 Concurrent Enrolment Student',
        password: 'Password@123',
        studentProfile: {
          rollNumber: `H4C${ts}`,
          departmentId,
          programmeId: programme.id,
          admissionYear: 2025,
          currentSemester: 1,
          section: 'A',
        },
      });
    expect(studentRes.status).toBe(201);
    const studentUserId = studentRes.body.data.id as string;
    const newStudentId = studentRes.body.data.studentProfile.id as string;
    createdTestUserIds.push(studentUserId);

    const existingEnrolment = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: ugStudentId, courseOfferingId: offering.id });
    expect(existingEnrolment.status).toBe(201);

    const compRes = await request(app)
      .post(`/api/v1/assessments/courses/${offering.id}/components`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ name: `H4 Concurrent ${ts}`, maxMarks: 10, weightage: 5 });
    expect(compRes.status).toBe(201);
    const compId = compRes.body.data.id as string;
    createdComponentIds.push(compId);

    let enrolmentId: string | undefined;
    try {
      const activeEnrolments = await prisma.enrolment.findMany({
        where: { courseOfferingId: offering.id, isActive: true },
        select: { studentId: true },
      });
      const marksRes = await request(app)
        .put(`/api/v1/assessments/components/${compId}/marks`)
        .set('Authorization', `Bearer ${hodCse.token}`)
        .send({
          entries: activeEnrolments.map((enrolment) => ({
            studentId: enrolment.studentId,
            marksObtained: 8,
            isAbsent: false,
          })),
        });
      expect(marksRes.status).toBe(200);

      let releaseHeldLock!: () => void;
      let signalHeldLock!: () => void;
      const heldLockReady = new Promise<void>((resolve) => {
        signalHeldLock = resolve;
      });
      const holdLock = prisma.$transaction(
        async (tx) => {
          await lockCourseOfferingCohort(tx, offering.id);
          signalHeldLock();
          await new Promise<void>((resolve) => {
            releaseHeldLock = resolve;
          });
        },
        { timeout: 15000 }
      );
      await heldLockReady;

      const enrollmentRequest = request(app)
        .post('/api/v1/enrolments')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ studentId: newStudentId, courseOfferingId: offering.id })
        .then((response) => response);
      let assessmentRequest!: Promise<request.Response>;
      let enrollmentWasBlocked = false;
      let assessmentWasBlocked = false;

      try {
        enrollmentWasBlocked = await waitForCohortLockWaiters(1);
        assessmentRequest = request(app)
          .post(`/api/v1/assessments/components/${compId}/lock`)
          .set('Authorization', `Bearer ${hodCse.token}`)
          .then((response) => response);
          assessmentWasBlocked = await waitForCohortLockWaiters(2);
      } finally {
        releaseHeldLock();
      }

      const [, enrolment, locked] = await Promise.all([
        holdLock,
        enrollmentRequest,
        assessmentRequest,
      ]);
      enrolmentId = enrolment.body.data.id as string | undefined;
      expect(enrollmentWasBlocked).toBe(true);
      expect(assessmentWasBlocked).toBe(true);
      expect(enrolment.status).toBe(201);
      expect(locked.status).toBe(409);
      expect(locked.body.error.code).toBe('INCOMPLETE_COHORT_MARKS');
    } finally {
      await prisma.studentMark.deleteMany({ where: { componentId: compId } });
      await prisma.assessmentComponent.deleteMany({ where: { id: compId } });
      await prisma.enrolment.deleteMany({
        where: { courseOfferingId: cs301OfferingId, studentId: newStudentId },
      });
      if (enrolmentId) {
        await prisma.auditLog.deleteMany({
          where: { entityType: 'Enrolment', entityId: enrolmentId },
        });
      }
      await prisma.user.deleteMany({ where: { id: studentUserId } });

      const index = createdTestUserIds.indexOf(studentUserId);
      if (index >= 0) createdTestUserIds.splice(index, 1);
      const componentIndex = createdComponentIds.indexOf(compId);
      if (componentIndex >= 0) createdComponentIds.splice(componentIndex, 1);
    }
  });

  it('7. H5: Prevents concurrent and sequential duplicate open mark correction requests', async () => {
    const comp = await prisma.assessmentComponent.create({
      data: {
        courseOffering: { connect: { id: cs301OfferingId } },
        createdBy: { connect: { id: hodCse.userId } },
        name: `H5 Correction Target ${Date.now()}`,
        maxMarks: 10,
        weightage: 5,
        isLocked: true,
        lockedAt: new Date(),
      },
    });
    createdComponentIds.push(comp.id);

    const markRow = await prisma.studentMark.create({
      data: {
        component: { connect: { id: comp.id } },
        student: { connect: { id: ugStudentId } },
        marksObtained: 7,
        isAbsent: false,
        status: 'PUBLISHED',
        enteredBy: { connect: { id: hodCse.userId } },
        approvedBy: { connect: { id: hodCse.userId } },
        approvedAt: new Date(),
        publishedBy: { connect: { id: dean.userId } },
        publishedAt: new Date(),
      },
    });

    // Two simultaneous correction requests -> exactly one 201 and one 409
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/assessments/corrections')
        .set('Authorization', `Bearer ${studentCse.token}`)
        .send({ studentMarkId: markRow.id, requestedMarks: 9.5, reason: 'Concurrent check A' }),
      request(app)
        .post('/api/v1/assessments/corrections')
        .set('Authorization', `Bearer ${studentCse.token}`)
        .send({ studentMarkId: markRow.id, requestedMarks: 9.5, reason: 'Concurrent check B' }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    const openId = (r1.status === 201 ? r1.body.data.id : r2.body.data.id) as string;
    createdCorrectionIds.push(openId);

    // Sequential duplicate while REQUESTED -> 409
    const dupRequested = await request(app)
      .post('/api/v1/assessments/corrections')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ studentMarkId: markRow.id, requestedMarks: 9, reason: 'Duplicate while REQUESTED' });
    expect(dupRequested.status).toBe(409);

    // Advance to HOD_REVIEWED -> still blocks new open request
    const hodReview = await request(app)
      .patch(`/api/v1/assessments/corrections/${openId}/hod-review`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ note: 'Forwarded for H5 check' });
    expect(hodReview.status).toBe(200);

    const dupHodReviewed = await request(app)
      .post('/api/v1/assessments/corrections')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ studentMarkId: markRow.id, requestedMarks: 9, reason: 'Duplicate while HOD_REVIEWED' });
    expect(dupHodReviewed.status).toBe(409);

    // Reject the open request -> new request is now allowed
    const rejectRes = await request(app)
      .patch(`/api/v1/assessments/corrections/${openId}/decide`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ decision: 'REJECT', note: 'Closing open request for H5 test' });
    expect(rejectRes.status).toBe(200);

    const afterReject = await request(app)
      .post('/api/v1/assessments/corrections')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ studentMarkId: markRow.id, requestedMarks: 9, reason: 'Allowed after REJECTED' });
    expect(afterReject.status).toBe(201);
    createdCorrectionIds.push(afterReject.body.data.id as string);
  });
});
