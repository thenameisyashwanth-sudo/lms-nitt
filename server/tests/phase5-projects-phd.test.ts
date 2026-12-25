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

  it('students see only their project and guide, without local review scores',async()=>{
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

    expect(raft!.reviews).toEqual([]);
    expect(projects[0]).toHaveProperty('supervisor.user.fullName');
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
      const token = 'Bearer '+hodCse.token;
      await request(app).post('/api/v1/projects').set('Authorization',token)
        .send({studentId:project.studentId,supervisorId,title:'Supervisor check',academicTerm:'Test'}).expect(404);
      await request(app).patch('/api/v1/projects/'+projectId).set('Authorization',token)
        .send({supervisorId}).expect(404);
      expect((await prisma.project.findUniqueOrThrow({where:{id:projectId}})).supervisorId).toBe(project.supervisorId);
    } finally {
      await prisma.user.delete({where:{id:staff.id}});
    }
  });

  it('keeps reviews and evaluation endpoints read-only across academic roles',async()=>{
    for(const actor of [hodCse,dean,facultyCse,studentCse,phd1,phd2]){
      const token='Bearer '+actor.token;
      await request(app).post('/api/v1/projects/'+projectId+'/reviews').set('Authorization',token).expect(403);
      await request(app).patch('/api/v1/projects/reviews/'+review1Id+'/results').set('Authorization',token).expect(403);
      for(const kind of ['FIRST_SEMESTER','COMPREHENSIVE_VIVA'])
        await request(app).put('/api/v1/phd/scholars/'+phd1StudentId+'/evaluations/'+kind).set('Authorization',token).expect(403);
    }
  });
  it('allows the department head to assign an active project guide',async()=>{
    const original=await prisma.project.findUniqueOrThrow({where:{id:projectId}});
    const supervisorId=(await prisma.facultyProfile.findFirstOrThrow({where:{userId:facultyCse.userId}})).id;
    try{
      await request(app).patch('/api/v1/projects/'+projectId).set('Authorization','Bearer '+hodCse.token).send({supervisorId}).expect(200);
      const response=await request(app).get('/api/v1/projects').set('Authorization','Bearer '+studentCse.token).expect(200);
      expect(response.body.data.projects.find((p:any)=>p.id===projectId).supervisorId).toBe(supervisorId);
    }finally{await prisma.project.update({where:{id:projectId},data:{supervisorId:original.supervisorId}})}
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
