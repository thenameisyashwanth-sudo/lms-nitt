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

describe('LMS-NITT Phase 5 — Module 5B: Project Reviews & Ph.D. Evaluations', () => {
  let admin: LoginState;
  let dean: LoginState;
  let hodCse: LoginState;
  let facultyCse: LoginState;
  let studentCse: LoginState;
  let phd1: LoginState;
  let phd2: LoginState;

  let projectId: string;
  let review1Id: string;
  let review2Id: string;
  let phd1StudentId: string;
  let phd2StudentId: string;

  const createdReviewIds: string[] = [];
  let originalViva: import('@prisma/client').PhdEvaluation;
  let originalNotifications: string[];

  beforeAll(async () => {
    admin = await loginAs('admin@nitt.edu');
    dean = await loginAs('dean.acad@nitt.edu');
    hodCse = await loginAs('hod.cse@nitt.edu');
    facultyCse = await loginAs('faculty.cse@nitt.edu');
    studentCse = await loginAs('student.cse@nitt.edu');
    phd1 = await loginAs('phd.cse@nitt.edu');
    phd2 = await loginAs('phd2.cse@nitt.edu');

    const [project, p1Prof, p2Prof] = await Promise.all([
      prisma.project.findFirstOrThrow({
        where: { title: 'Distributed Raft Consensus Visualizer' },
        include: { reviews: { orderBy: { reviewNumber: 'asc' } } },
      }),
      prisma.studentProfile.findUniqueOrThrow({ where: { userId: phd1.userId } }),
      prisma.studentProfile.findUniqueOrThrow({ where: { userId: phd2.userId } }),
    ]);

    projectId = project.id;
    review1Id = project.reviews[0].id;
    review2Id = project.reviews[1].id;
    phd1StudentId = p1Prof.id;
    phd2StudentId = p2Prof.id;
    originalViva = await prisma.phdEvaluation.findUniqueOrThrow({
      where: { studentId_evaluationType: { studentId: phd1StudentId, evaluationType: 'COMPREHENSIVE_VIVA' } },
    });
    const notices = await prisma.notification.findMany({
      where: { entityId: originalViva.id }, select: { id: true },
    });
    originalNotifications = notices.map(n => n.id);
  });

  afterAll(async () => {
    if (createdReviewIds.length > 0) {
      await prisma.notification.deleteMany({
        where: { entityType: 'ProjectReview', entityId: { in: createdReviewIds } },
      });
      await prisma.projectReview.deleteMany({
        where: { id: { in: createdReviewIds } },
      });
    }
    if (originalViva && originalNotifications) {
      const { id, outcome, remarks, evaluationDate, recordedById, isPublished, updatedAt } = originalViva;
      await prisma.$transaction([
        prisma.phdEvaluation.update({
          where: { id }, data: { outcome, remarks, evaluationDate, recordedById, isPublished, updatedAt },
        }),
        prisma.notification.deleteMany({
          where: { entityId: id, userId: phd1.userId, id: { notIn: originalNotifications } },
        }),
      ]);
    }
    await prisma.$disconnect();
  });

  it('1. STUDENT sees own PUBLISHED Review 1 marks, cannot see unpublished marks, and gets 403 on scheduling or entering results', async () => {
    const res = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(res.status).toBe(200);

    const projects = res.body.data.projects as Array<{
      id: string;
      reviews: Array<{
        id: string;
        reviewNumber: number;
        status: string;
        marks: number | null;
        remarks: string | null;
      }>;
    }>;
    const raft = projects.find((p) => p.id === projectId);
    expect(raft).toBeDefined();

    const r1 = raft!.reviews.find((r) => r.id === review1Id);
    expect(r1?.status).toBe('PUBLISHED');
    expect(r1?.marks).toBe(44);
    expect(r1?.remarks).toContain('Strong architecture');

    const r2 = raft!.reviews.find((r) => r.id === review2Id);
    expect(r2?.status).toBe('SCHEDULED');
    expect(r2?.marks).toBeNull();
    expect(r2?.remarks).toBeNull();

    // Student gets 403 scheduling or entering results
    const schedAttempt = await request(app)
      .post(`/api/v1/projects/${projectId}/reviews`)
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({
        scheduledAt: '2026-12-01T10:00:00.000Z',
        venue: 'CSE Lab',
      });
    expect(schedAttempt.status).toBe(403);

    const gradeAttempt = await request(app)
      .patch(`/api/v1/projects/reviews/${review2Id}/results`)
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ marks: 50, remarks: 'Self grade attempt', publish: true });
    expect(gradeAttempt.status).toBe(403);
  });

  it('rejects supervisors without an active academic appointment on creation and update', async () => {
    const project = await prisma.project.findUniqueOrThrow({where:{id:projectId},include:{student:true}});
    const key = crypto.randomUUID();
    const staff = await prisma.user.create({data:{
      fullName:'Supervisor fixture', email:key+'@nitt.edu', passwordHash:'disabled',
      facultyProfile:{create:{employeeCode:key,designation:'Faculty',departmentId:project.student.departmentId}},
    },include:{facultyProfile:true}});
    try {
      const supervisorId = staff.facultyProfile!.id;
      const token = 'Bearer '+dean.token;
      await request(app).post('/api/v1/projects').set('Authorization',token)
        .send({studentId:project.studentId,supervisorId,title:'Supervisor check',academicTerm:'Test'}).expect(404);
      await request(app).patch('/api/v1/projects/'+projectId).set('Authorization',token)
        .send({supervisorId}).expect(404);
      expect((await prisma.project.findUniqueOrThrow({where:{id:projectId}})).supervisorId).toBe(project.supervisorId);
    } finally {
      await prisma.user.delete({where:{id:staff.id}});
    }
  });

  it('2. HOD schedules CSE project review; supervisor/panel FACULTY enters & publishes results (with notification + audit log); non-panel user gets 403', async () => {
    const schedRes = await request(app)
      .post(`/api/v1/projects/${projectId}/reviews`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        reviewNumber: 3,
        scheduledAt: '2026-12-15T10:00:00.000Z',
        venue: 'Orion Seminar Room',
      });
    expect(schedRes.status).toBe(201);
    const rev3Id = schedRes.body.data.id as string;
    createdReviewIds.push(rev3Id);

    // Non-panel user (Dean without project_review.grade delegation, and PhD student) gets 403 entering results
    const deanUnauthGrade = await request(app)
      .patch(`/api/v1/projects/reviews/${rev3Id}/results`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ marks: 40, remarks: 'Dean without delegation', publish: true });
    expect(deanUnauthGrade.status).toBe(403);

    // Assigned supervisor/panel faculty CAN enter and publish results
    const gradeRes = await request(app)
      .patch(`/api/v1/projects/reviews/${rev3Id}/results`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .send({
        marks: 46,
        remarks: 'Completed Raft fault-tolerance benchmarks and demo.',
        publish: true,
      });
    expect(gradeRes.status).toBe(200);
    expect(gradeRes.body.data.status).toBe('PUBLISHED');
    expect(gradeRes.body.data.marks).toBe(46);
    const overwrite = await request(app).patch(`/api/v1/projects/reviews/${rev3Id}/results`)
      .set('Authorization', `Bearer ${facultyCse.token}`).send({ marks: 99, remarks: 'Replacement', publish: false });
    expect(overwrite.status).toBe(409);

    const [notif, audit] = await Promise.all([
      prisma.notification.findFirst({
        where: {
          userId: studentCse.userId,
          entityType: 'ProjectReview',
          entityId: rev3Id,
        },
      }),
      prisma.auditLog.findFirst({
        where: {
          action: 'PUBLISH_PROJECT_REVIEW',
          entityId: rev3Id,
        },
      }),
    ]);
    expect(notif).not.toBeNull();
    expect(audit).not.toBeNull();
  });

  it('3. HOD CAN record COMPREHENSIVE_VIVA for phd.cse@nitt.edu (committee member), and receives 403 on phd2.cse@nitt.edu (same dept, NOT on committee)', async () => {
    // HoD CSE IS on phd.cse@nitt.edu's committee -> allowed
    const allowedRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd1StudentId}/evaluations/COMPREHENSIVE_VIVA`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        outcome: 'PASS',
        remarks: 'Successfully defended research proposal before doctoral committee.',
        evaluationDate: '2026-11-25T10:00:00.000Z',
        isPublished: false,
      });
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.body.data.outcome).toBe('PASS');

    // HoD CSE is NOT on phd2.cse@nitt.edu's committee -> 403 Forbidden
    const blockedRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd2StudentId}/evaluations/FIRST_SEMESTER`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        outcome: 'PASS',
        remarks: 'Attempt by non-committee department HoD',
        isPublished: true,
      });
    expect(blockedRes.status).toBe(403);
  });

  it('4. DEAN_ACADEMICS can record/publish Ph.D. evaluations, and phd.cse@nitt.edu sees own published Ph.D. evaluation status', async () => {
    // Before Dean publishes, phd1 should still see COMPREHENSIVE_VIVA as PENDING (not leaked)
    const beforeRes = await request(app)
      .get('/api/v1/phd/scholars')
      .set('Authorization', `Bearer ${phd1.token}`);
    expect(beforeRes.status).toBe(200);
    const selfBefore = beforeRes.body.data[0];
    const vivaBefore = selfBefore.evaluations.find(
      (e: { evaluationType: string }) => e.evaluationType === 'COMPREHENSIVE_VIVA'
    );
    expect(vivaBefore.isPublished).toBe(false);
    expect(vivaBefore.outcome).toBe('PENDING');
    expect(vivaBefore.remarks).toBeNull();

    // Dean publishes COMPREHENSIVE_VIVA evaluation
    const deanRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd1StudentId}/evaluations/COMPREHENSIVE_VIVA`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        outcome: 'PASS',
        remarks: 'Comprehensive viva outcome approved and published.',
        evaluationDate: '2026-11-26T10:00:00.000Z',
        isPublished: true,
      });
    expect(deanRes.status).toBe(200);
    expect(deanRes.body.data.isPublished).toBe(true);
    const overwrite = await request(app).put(`/api/v1/phd/scholars/${phd1StudentId}/evaluations/COMPREHENSIVE_VIVA`)
      .set('Authorization', `Bearer ${dean.token}`).send({ outcome: 'PASS', remarks: 'Replacement', isPublished: false });
    expect(overwrite.status).toBe(409);

    // Now phd1 sees published outcome & remarks
    const afterRes = await request(app)
      .get('/api/v1/phd/scholars')
      .set('Authorization', `Bearer ${phd1.token}`);
    expect(afterRes.status).toBe(200);
    const selfAfter = afterRes.body.data[0];
    const vivaAfter = selfAfter.evaluations.find(
      (e: { evaluationType: string }) => e.evaluationType === 'COMPREHENSIVE_VIVA'
    );
    expect(vivaAfter.isPublished).toBe(true);
    expect(vivaAfter.outcome).toBe('PASS');
    expect(vivaAfter.remarks).toContain('Comprehensive viva');
  });

  it('separates department, supervision and individual committee lists when switching appointments', async () => {
    const appointment = (user: LoginState, scopeType: 'DEPARTMENT' | 'COURSE_OFFERING' | 'PHD_COMMITTEE', scopeId?: string) =>
      prisma.userRoleAssignment.findFirstOrThrow({
        where: { userId: user.userId, isActive: true, scopeType, scopeId },
      });
    const list = (user: LoginState, assignmentId: string) =>
      request(app).get('/api/v1/phd/scholars').query({ assignmentId })
        .set('Authorization', `Bearer ${user.token}`);
    const department = await appointment(hodCse, 'DEPARTMENT');
    const teaching = await appointment(hodCse, 'COURSE_OFFERING');
    const committee = await appointment(hodCse, 'PHD_COMMITTEE', phd1StudentId);
    const supervisor = await appointment(facultyCse, 'COURSE_OFFERING');
    const ids = async (user: LoginState, id: string) => {
      const res = await list(user, id).expect(200);
      return res.body.data.map((s: { id: string }) => s.id);
    };
    expect(await ids(hodCse, department.id)).toEqual(expect.arrayContaining([phd1StudentId, phd2StudentId]));
    expect(await ids(hodCse, teaching.id)).not.toContain(phd1StudentId);
    expect(await ids(hodCse, teaching.id)).not.toContain(phd2StudentId);
    expect(await ids(hodCse, committee.id)).toEqual([phd1StudentId]);
    expect(await ids(facultyCse, supervisor.id)).toContain(phd2StudentId);
    await list(facultyCse, department.id).expect(403);
  });

  it('5. ADMIN receives 403 Forbidden on both /api/v1/projects and /api/v1/phd/scholars', async () => {
    const projRes = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(projRes.status).toBe(403);

    const phdRes = await request(app)
      .get('/api/v1/phd/scholars')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(phdRes.status).toBe(403);

    const phdWriteRes = await request(app)
      .put(`/api/v1/phd/scholars/${phd1StudentId}/evaluations/FIRST_SEMESTER`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ outcome: 'PASS', isPublished: true });
    expect(phdWriteRes.status).toBe(403);
  });
});
