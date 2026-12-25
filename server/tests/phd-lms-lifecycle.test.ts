import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

describe('Doctoral coursework and committee reviews', () => {
  const created: string[] = [];
  let draftComponentId: string | undefined;
  let student: string, admin: string, hod: string, guide: string;
  let first: string, second: string;
  let dean: string;
  const base = '/api/v1/phd/scholars';
  async function login(name: string) {
    const response = await request(app).post('/api/v1/auth/login')
      .send({ email: name + '@nitt.edu', password: 'Nitt@2026' }).expect(200);
    return 'Bearer ' + response.body.data.accessToken;
  }
  beforeAll(async () => {
    [student, admin, hod, guide] = await Promise.all(['phd.cse','admin','hod.cse','faculty.cse'].map(login));
    dean = await login('dean.acad');
    const scholars = await request(app).get(base).set('Authorization',hod).expect(200);
    const idFor = (email: string) => scholars.body.data.find((s: { user: { email: string } }) => s.user.email === email).id;
    first = idFor('phd.cse@nitt.edu');
    second = idFor('phd2.cse@nitt.edu');
  });
  afterAll(async () => {
    await prisma.$transaction([
      ...(draftComponentId ? [prisma.assessmentComponent.deleteMany({ where: { id: draftComponentId } })] : []),
      prisma.notification.deleteMany({ where: { entityId: { in: created } } }),
      prisma.auditLog.deleteMany({ where: { entityId: { in: created } } }),
      prisma.phdProgressReview.deleteMany({ where: { id: { in: created } } }),
      prisma.phdPrescribedCourse.deleteMany({ where: { id: { in: created } } }),
    ]);
    await prisma.$disconnect();
  });

  it('shows the scholar enrolled classes and published learning materials', async () => {
    const enrolled = await prisma.enrolment.findMany({where:{studentId:first,isActive:true},
      include:{courseOffering:{include:{course:true}}}});
    const ids = enrolled.filter(e => ['CS301','CS302'].includes(e.courseOffering.course.code)).map(e=>e.courseOfferingId);
    expect(new Set(ids).size).toBe(2);
    const materials = await request(app).get('/api/v1/materials?limit=100').set('Authorization',student).expect(200);
    const timetable = await request(app).get('/api/v1/timetables/published').set('Authorization',student).expect(200);
    for (const material of materials.body.data) {
      expect(ids).toContain(material.courseOfferingId);
      expect(material.status).toBe('PUBLISHED');
    }
    for (const entry of timetable.body.data.entries) expect(ids).toContain(entry.courseOfferingId);
    for (const courseOfferingId of ids) {
      expect(materials.body.data).toContainEqual(expect.objectContaining({courseOfferingId,status:'PUBLISHED'}));
      expect(timetable.body.data.entries).toContainEqual(expect.objectContaining({courseOfferingId}));
    }
  });

  it('only returns the signed-in scholar profile without external workflow data', async () => {
    const own = await request(app).get(base).set('Authorization', student).expect(200);
    expect(own.body.data).toHaveLength(1);
    const scholar = own.body.data[0];
    expect(scholar.id).toBe(first);
    for (const field of ['courseworkSummary','prescribedCourses','researchStage','progressReviews','evaluations','panel'])
      expect(scholar).not.toHaveProperty(field);
    expect(scholar.expectedCompletionDate).toBe('2030-08-01');
    // Cycle Test 1 can legitimately be published during a faculty demo.
    const offering = await prisma.courseOffering.findFirstOrThrow({
      where: { course: { code: 'CS302' }, enrolments: { some: { studentId: first, isActive: true } } },
    });
    const teacher = await prisma.user.findUniqueOrThrow({ where: { email: 'faculty.cse@nitt.edu' } });
    const draft = await prisma.assessmentComponent.create({ data: {
      name: 'Scholar draft ' + Date.now(), courseOfferingId: offering.id,
      weightage: 0, maxMarks: 20, createdById: teacher.id, isInternal: true,
      marks: { create: { studentId: first, enteredById: teacher.id, marksObtained: 14, status: 'DRAFT' } },
    } });
    draftComponentId = draft.id;
    const marks = await request(app).get('/api/v1/assessments/my-marks')
      .query({studentId:second}).set('Authorization',student).expect(403);
    expect(marks.text).not.toContain(draft.id);
    expect(scholar.canManageResearch).toBe(false);
    const unrelated = await request(app).get('/api/v1/courses?search=EC301').set('Authorization',student).expect(200);
    expect(unrelated.body.data).toEqual([]);
  });

  it('rejects delegated non-members for both milestones and progress reviews', async () => {
    const dean = await prisma.user.findUniqueOrThrow({where:{email:'dean.acad@nitt.edu'}});
    const recipient = await prisma.user.findUniqueOrThrow({where:{email:'hod.cse@nitt.edu'}});
    const grant = await prisma.delegation.create({data:{
      delegatorId:dean.id, delegateeId:recipient.id, permissionCode:'phd:record_first_semester',
      scopeType:'PHD_COMMITTEE',scopeId:second,reason:'Test legacy delegation',validFrom:new Date(Date.now()-60000),
    }});
    try {
      const url = base+'/'+second;
      const listing = await request(app).get(base).set('Authorization',hod).expect(200);
      expect(listing.body.data.find((s:{id:string})=>s.id===second).canRecordEvaluation).toBe(false);
      await request(app).put(url+'/evaluations/FIRST_SEMESTER').set('Authorization',hod)
        .send({outcome:'PENDING',isPublished:false}).expect(403);
      await request(app).post(url+'/progress-reviews').set('Authorization',hod)
        .send({reviewType:'SEMINAR_1',semesterLabel:'Odd 2026',outcome:'COMPLETED',reviewDate:'2026-11-15'}).expect(403);
    } finally {
      await prisma.delegation.delete({where:{id:grant.id}});
    }
  });

  it('requires the active scholar assignment even if the instructor still teaches a course', async () => {
    const assignment = await prisma.userRoleAssignment.findFirstOrThrow({
      where: { user:{email:'faculty.cse@nitt.edu'}, scopeType:'PHD_COMMITTEE', scopeId:second, isActive:true, revokedAt:null },
    });
    try {
      await prisma.userRoleAssignment.update({where:{id:assignment.id}, data:{isActive:false}});
      const listing = await request(app).get(base).set('Authorization',guide).expect(200);
      expect(listing.body.data.some((s:{id:string})=>s.id===second)).toBe(false);
      expect(listing.body.data.some((s:{id:string})=>s.id===first)).toBe(true);
      await request(app).post(base+'/'+second+'/progress-reviews').set('Authorization',guide)
        .send({reviewType:'SEMINAR_1',semesterLabel:'Odd 2026',outcome:'COMPLETED',reviewDate:'2026-11-15'}).expect(403);
      await request(app).put(base+'/'+second+'/evaluations/COMPREHENSIVE_VIVA').set('Authorization',guide)
        .send({outcome:'PENDING',isPublished:false}).expect(403);
    } finally {
      await prisma.userRoleAssignment.update({where:{id:assignment.id},data:{isActive:true}});
    }
  });

  it.each(['student','guide','hod','dean','admin'])('prevents local doctoral mutations for %s',async role=>{
    const token=({student,guide,hod,dean,admin})[role]!;
    const path=base+'/'+first;
    const before=await prisma.studentProfile.findUniqueOrThrow({where:{id:first}});
    await request(app).patch(path+'/profile').set('Authorization',token).send({researchArea:'Edited'}).expect(403);
    for(const action of ['committee','prescribed-courses','progress-reviews']){
      await request(app).post(path+'/'+action).set('Authorization',token).send({}).expect(403);
      await request(app).delete(path+'/'+action+'/'+second).set('Authorization',token).expect(403);
    }
    expect(await prisma.studentProfile.findUniqueOrThrow({where:{id:first}})).toEqual(before);
  });
});
