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

  it('shows only own enrolled results and distinguishes prescribed counts from academic eligibility', async () => {
    const own = await request(app).get(base).set('Authorization', student).expect(200);
    expect(own.body.data).toHaveLength(1);
    const scholar = own.body.data[0];
    expect(scholar.id).toBe(first);
    expect(scholar.courseworkSummary).toMatchObject({
      prescribedCount: scholar.prescribedCourses.length,
      completedCount: scholar.prescribedCourses.filter((c: {status:string}) => c.status === 'COMPLETED').length,
      requiredCount: null, cgpaEligible: null,
    });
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
      .query({studentId:second}).set('Authorization',student).expect(200);
    expect(marks.body.data.rollNumber).toBe(scholar.rollNumber);
    expect(marks.body.data.courses).toHaveLength(2);
    for (const row of marks.body.data.courses) {
      const code = row.courseOffering.course.code;
      expect(['CS301','CS302']).toContain(code);
      expect(scholar.prescribedCourses).toContainEqual(expect.objectContaining({course:expect.objectContaining({code})}));
      const test = row.components.find((c:{name:string})=>c.name === 'Cycle Test 1');
      if (code === 'CS301') expect(test.mark).toMatchObject({marksObtained:18,status:'PUBLISHED'});
      else {
        const hidden = row.components.find((c: { componentId: string }) => c.componentId === draft.id);
        expect(hidden.mark).toBeNull();
        const stored = await prisma.studentMark.findUniqueOrThrow({
          where: { componentId_studentId: { componentId: test.componentId, studentId: first } },
        });
        if (stored.status === 'PUBLISHED') expect(test.mark).toMatchObject({ id: stored.id, status: 'PUBLISHED' });
        else expect(test.mark).toBeNull();
      }
      await request(app).get('/api/v1/assessments/courses/'+row.courseOffering.id+'/marks')
        .set('Authorization',student).expect(403);
    }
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

  it('allows scoped course search and audited profile editing without granting review rights', async () => {
    const url = base + '/' + second;
    const results = await request(app).get(url + '/courses?search=CSOE18').set('Authorization', guide).expect(200);
    expect(results.body.data).toContainEqual(expect.objectContaining({ code: 'CSOE18' }));
    await request(app).get(url + '/courses').set('Authorization', student).expect(403);
    const profile = await prisma.studentProfile.findUniqueOrThrow({ where: { id: second } });
    const started = new Date();
    try {
      await request(app).patch(url + '/profile').set('Authorization', hod)
        .send({ researchArea: 'Test research area' }).expect(200);
      const updated = await prisma.studentProfile.findUniqueOrThrow({ where: { id: second } });
      expect(updated.researchArea).toBe('Test research area');
      const listing = await request(app).get(base).set('Authorization', guide).expect(200);
      expect(listing.body.data.find((s: {id: string}) => s.id === second)).toMatchObject({
        researchArea: 'Test research area', phdMode: profile.phdMode,
        researchStage: profile.researchStage, provisionalRegDate: profile.provisionalRegDate?.toISOString(),
      });
      expect(await prisma.auditLog.count({ where: { entityId:second, action:'UPDATE_RESEARCH_PROFILE', createdAt:{gte:started} } })).toBe(1);
    } finally {
      await prisma.studentProfile.update({ where: { id: second }, data: { researchArea: profile.researchArea } });
      await prisma.auditLog.deleteMany({ where: { entityId:second, action:'UPDATE_RESEARCH_PROFILE', createdAt:{gte:started} } });
    }
  });

  it('limits NPTEL prescriptions to two even on concurrent writes and updates', async () => {
    const path = base + '/' + first + '/prescribed-courses';
    const courses = await prisma.course.findMany({where:{code:{in:['EC301','ME301','CS303']}}});
    const add = (token:string, courseId:string, isNptel=true) =>
      request(app).post(path).set('Authorization',token).send({courseId,isNptel});
    for (const token of [student,admin]) {
      await add(token,courses[0].id).expect(403);
      await request(app).patch(base+'/'+first+'/profile').set('Authorization',token).send({researchArea:'Denied'}).expect(403);
    }
    const results = await Promise.all(courses.map(c=>add(hod,c.id)));
    for (const r of results) if (r.status===201) created.push(r.body.data.id);
    expect(results.map(r=>r.status).sort()).toEqual([201,201,409]);
    const duplicate = courses[results.findIndex(r=>r.status===201)];
    await add(hod,duplicate.id,false).expect(409);
    const third = await add(guide,courses[results.findIndex(r=>r.status===409)].id,false).expect(201);
    created.push(third.body.data.id);
    const url = path+'/'+third.body.data.id;
    const otherUrl = base + '/' + second + '/prescribed-courses/' + third.body.data.id;
    await request(app).patch(otherUrl).set('Authorization', guide).send({ grade: 'A' }).expect(404);
    await request(app).delete(otherUrl).set('Authorization', guide).expect(404);
    for (const token of [student, admin]) {
      await request(app).patch(url).set('Authorization', token).send({ status: 'COMPLETED' }).expect(403);
      await request(app).delete(url).set('Authorization', token).expect(403);
    }
    await request(app).patch(url).set('Authorization',guide).send({isNptel:true}).expect(409);
    await request(app).patch(url).set('Authorization',guide).send({status:'COMPLETED',grade:'A'}).expect(200);
    const afterEdit = await request(app).get(base).set('Authorization', student).expect(200);
    expect(afterEdit.body.data[0].prescribedCourses).toContainEqual(expect.objectContaining({
      id: third.body.data.id, isNptel: false, status: 'COMPLETED', grade: 'A',
    }));
    expect(afterEdit.body.data[0].courseworkSummary.completedCount).toBe(third.body.data.completedCount + 1);
    await request(app).delete(url).set('Authorization',guide).expect(200);
    await request(app).delete(url).set('Authorization',guide).expect(404);
    expect(await prisma.phdPrescribedCourse.findUnique({ where: { id: third.body.data.id } })).toBeNull();
    const logs = await prisma.auditLog.findMany({
      where: { entityType: 'PhdPrescribedCourse', entityId: third.body.data.id },
      select: { action: true },
    });
    expect(logs.map(log => log.action).sort()).toEqual([
      'PRESCRIBE_PHD_COURSE', 'REMOVE_PHD_COURSE', 'UPDATE_PHD_COURSE',
    ]);
  });

  it('enforces committee membership and keeps the draft private until publication', async () => {
    const path = (id:string) => base+'/'+id+'/progress-reviews';
    const payload = {semesterLabel:'Odd 2026',reviewType:'PROGRESS_REPORT',reviewDate:'2026-11-15',
      outcome:'NEEDS_IMPROVEMENT',remarks:'Private committee test note'};
    for (const [token,id] of [[hod,second],[admin,first],[student,first]]) {
      await request(app).post(path(id)).set('Authorization',token).send(payload).expect(403);
    }
    const draft = await request(app).post(path(first)).set('Authorization',hod).send(payload).expect(201);
    const id = draft.body.data.id;
    created.push(id);
    const own = () => request(app).get(base).set('Authorization',student).expect(200);
    const before = await own();
    expect(before.text).not.toContain(id);
    expect(before.text).not.toContain(payload.remarks);
    expect(before.body.data[0].progressReviews.every((r:{isPublished:boolean})=>r.isPublished)).toBe(true);
    expect(await prisma.notification.count({ where: { entityId: id } })).toBe(0);
    for (const token of [admin, student]) {
      await request(app).patch(path(first)+'/'+id).set('Authorization', token).send({ isPublished: true }).expect(403);
    }
    const publish = () => request(app).patch(path(first)+'/'+id).set('Authorization',hod).send({isPublished:true});
    await request(app).patch(path(second)+'/'+id).set('Authorization',guide).send({isPublished:true}).expect(404);
    const attempts = await Promise.all([publish(),publish()]);
    expect(attempts.map(r => r.status).sort()).toEqual([200,409]);
    await request(app).patch(path(first)+'/'+id).set('Authorization',guide).send({isPublished:false}).expect(409);
    await request(app).patch(path(first)+'/'+id).set('Authorization',dean)
      .send({remarks:'Attempted replacement'}).expect(409);
    expect((await own()).text).toContain(payload.remarks);
    const recipient = await prisma.studentProfile.findUniqueOrThrow({ where: { id: first } });
    expect(await prisma.notification.findFirst({ where: { entityId: id } })).toMatchObject({
      userId: recipient.userId, entityType: 'PhdProgressReview',
    });
    expect(await prisma.notification.count({where:{entityId:id}})).toBe(1);
    expect(await prisma.auditLog.count({where:{entityId:id}})).toBe(2);
  });

  it('allows Dean seminar drafts and keeps them private from department oversight and other scholars', async () => {
    const path = base + '/' + second + '/progress-reviews';
    const draft = await request(app).post(path).set('Authorization', dean).send({
      semesterLabel: 'Odd 2026', reviewType: 'SEMINAR_2', outcome: 'COMPLETED',
      reviewDate: '2026-11-25', remarks: 'Confidential seminar test',
    }).expect(201);
    const id = draft.body.data.id;
    created.push(id);
    const list = (token: string) => request(app).get(base).set('Authorization', token).expect(200);
    const oversight = await list(hod);
    expect(oversight.text).not.toContain(id);
    expect(oversight.text).not.toContain(draft.body.data.remarks);
    expect((await list(guide)).text).toContain(id);
    await request(app).patch(path+'/'+id).set('Authorization', hod).send({ isPublished: true }).expect(403);
    await request(app).patch(path+'/'+id).set('Authorization', dean).send({ isPublished: true }).expect(200);
    expect((await list(student)).text).not.toContain(id);
    expect((await list(await login('phd2.cse'))).text).toContain(id);
    const audit = await prisma.auditLog.findMany({where:{entityId:id,action:'RECORD_PHD_PROGRESS'}});
    expect(audit).toContainEqual(expect.objectContaining({
      oldValue: expect.objectContaining({isPublished:false}), newValue: expect.objectContaining({isPublished:true}),
    }));
    expect(JSON.stringify(audit)).not.toContain(draft.body.data.remarks);
  });

  it('rejects unknown committee roles and missing scholars or courses without creating records', async () => {
    const member = await prisma.phdScholarCommittee.findFirstOrThrow({ where: { studentId: first } });
    const committee = base + '/' + first + '/committee';
    const role = { facultyId: member.facultyId, committeeRole: 'CO_GUIDE' };
    for (const token of [student, admin]) {
      await request(app).post(committee).set('Authorization', token).send(role).expect(403);
    }
    await request(app).post(committee).set('Authorization', dean)
      .send({ ...role, committeeRole: 'UNKNOWN' }).expect(400);
    expect(await prisma.phdScholarCommittee.findUnique({ where: { id: member.id } })).toEqual(member);
    const missing = '00000000-0000-4000-8000-000000000000';
    for (const token of [student, admin, guide]) {
      await request(app).patch(base+'/'+missing+'/profile').set('Authorization', token)
        .send({ researchArea: 'Unknown scholar' }).expect(403);
    }
    await request(app).patch(base+'/invalid/profile').set('Authorization', dean)
      .send({ researchArea: 'Invalid ID' }).expect(400);
    await request(app).patch(base+'/'+missing+'/profile').set('Authorization', dean)
      .send({ researchArea: 'Unknown scholar' }).expect(404);
    await request(app).post(base+'/'+first+'/prescribed-courses').set('Authorization', dean)
      .send({ courseId: missing }).expect(404);
    await request(app).patch(base+'/'+first+'/progress-reviews/'+missing).set('Authorization', dean)
      .send({ isPublished: true }).expect(404);
  });
});
