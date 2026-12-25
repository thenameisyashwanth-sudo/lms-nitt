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
    await prisma.$disconnect();
  });

  it.each(['student','faculty','hod','dean','admin'])('keeps local marks and corrections closed for %s',async name=>{
    const actor=({student:studentCse,faculty:facultyCse,hod:hodCse,dean,admin})[name]!;
    const token='Bearer '+actor.token;
    const base='/api/v1/assessments';
    const old=await prisma.studentMark.findUniqueOrThrow({where:{id:cs301PublishedMarkId}});
    for(const path of ['my-marks','courses-context','courses/'+cs301OfferingId+'/marks','corrections','export'])
      await request(app).get(base+'/'+path).set('Authorization',token).expect(403);
    for(const path of ['courses/'+cs302OfferingId+'/components','components/'+old.componentId+'/approve','components/'+old.componentId+'/publish','corrections'])
      await request(app).post(base+'/'+path).set('Authorization',token).send({name:'Quiz 1',isInternal:true}).expect(403);
    await request(app).put(base+'/components/'+old.componentId+'/marks').set('Authorization',token).send({}).expect(403);
    expect(await prisma.studentMark.findUniqueOrThrow({where:{id:old.id}})).toEqual(old);
  });
});
