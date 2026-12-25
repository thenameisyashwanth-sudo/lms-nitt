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

describe('LMS-NITT Phase 3 — Module 4: Timetable Management & Conflict Engine', () => {
  let admin: LoginState;
  let dean: LoginState;
  let hodCse: LoginState;
  let facultyCse: LoginState;
  let studentCse: LoginState;

  let cseDeptId: string;
  let odd2026SemId: string;
  let cs301OfferingId: string;
  let cs302OfferingId: string;
  let cs303OfferingId: string;
  let hodFacultyId: string;
  let cseFacultyId: string;
  let orionG1Id: string;
  let lhc101Id: string;
  let lhc102Id: string;
  let publishedCseDraftId: string;

  const createdDraftIds: string[] = [];
  const createdChangeRequestIds: string[] = [];

  let restoreSchedule: (() => Promise<unknown>) | undefined;

  beforeAll(async () => {
    admin = await loginAs('admin@nitt.edu');
    dean = await loginAs('dean.acad@nitt.edu');
    hodCse = await loginAs('hod.cse@nitt.edu');
    facultyCse = await loginAs('faculty.cse@nitt.edu');
    studentCse = await loginAs('student.cse@nitt.edu');

    const [
      cseDept,
      odd2026,
      cs301Off,
      cs302Off,
      cs303Off,
      hodFac,
      cseFac,
      orionG1,
      lhc101,
      lhc102,
      pubDraft,
    ] = await Promise.all([
      prisma.department.findUniqueOrThrow({ where: { code: 'CSE' } }),
      prisma.semester.findFirstOrThrow({ where: { isActive: true } }),
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS301' } } }),
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS302' } } }),
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS303' } } }),
      prisma.facultyProfile.findUniqueOrThrow({ where: { userId: hodCse.userId } }),
      prisma.facultyProfile.findUniqueOrThrow({ where: { userId: facultyCse.userId } }),
      prisma.room.findUniqueOrThrow({ where: { code: 'ORION-G1' } }),
      prisma.room.findUniqueOrThrow({ where: { code: 'LHC-101' } }),
      prisma.room.findUniqueOrThrow({ where: { code: 'LHC-102' } }),
      prisma.timetableDraft.findFirstOrThrow({
        where: { status: 'PUBLISHED', department: { code: 'CSE' } },
      }),
    ]);

    cseDeptId = cseDept.id;
    odd2026SemId = odd2026.id;
    cs301OfferingId = cs301Off.id;
    cs302OfferingId = cs302Off.id;
    cs303OfferingId = cs303Off.id;
    hodFacultyId = hodFac.id;
    cseFacultyId = cseFac.id;
    orionG1Id = orionG1.id;
    lhc101Id = lhc101.id;
    lhc102Id = lhc102.id;
    publishedCseDraftId = pubDraft.id;
    const { status, withdrawnAt, withdrawnById, withdrawalReason } = pubDraft;
    restoreSchedule = () => prisma.timetableDraft.update({
      where: { id: publishedCseDraftId },
      data: { status, withdrawnAt, withdrawnById, withdrawalReason },
    });
  });

  afterAll(async () => {
    await restoreSchedule?.();
    if (createdChangeRequestIds.length > 0) {
      const where = {entityType:'TimetableChangeRequest',entityId:{in:createdChangeRequestIds}};
      await prisma.notification.deleteMany({where});
      await prisma.auditLog.deleteMany({where});
      await prisma.timetableChangeRequest.deleteMany({
        where: { id: { in: createdChangeRequestIds } },
      });
    }
    if(createdDraftIds.length>0){
      await prisma.auditLog.deleteMany({where:{entityType:'TimetableDraft',entityId:{in:createdDraftIds}}});
      await prisma.notification.deleteMany({
        where: { entityType: { in: ['TimetableDraft','TimetableDraftReview'] }, entityId: { in: createdDraftIds } },
      });
      await prisma.timetableDraft.deleteMany({
        where: { id: { in: createdDraftIds } },
      });
    }
    await prisma.$disconnect();
  });

  const api='/api/v1/timetables/drafts';
  async function receive(empty=false){
    const d=await prisma.timetableDraft.create({data:{departmentId:cseDeptId,semesterId:odd2026SemId,
      versionNumber:300+createdDraftIds.length,createdById:admin.userId,status:'SUBMITTED',title:'External sample timetable',
      batchLabel:'QA'+createdDraftIds.length,isDepartmentProposal:false,
      ...(!empty?{entries:{create:{courseOfferingId:cs301OfferingId,facultyId:hodFacultyId,roomId:lhc102Id,
        dayOfWeek:6,startTime:'15:20',endTime:'16:10'}}}:{})}});
    createdDraftIds.push(d.id);
    return d.id;
  }
  const act=(id:string,action:string,user:LoginState,body={})=>request(app).post(api+'/'+id+'/'+action)
    .set('Authorization','Bearer '+user.token).send(body);
  it('disables creation, editing and cloning even for the HoD',async()=>{
    const token='Bearer '+hodCse.token;
    await request(app).post(api).set('Authorization',token).send({departmentId:cseDeptId,semesterId:odd2026SemId,title:'New timetable'}).expect(403);
    await act(publishedCseDraftId,'clone',hodCse).expect(403);
    const id=await receive();
    await act(id,'entries',hodCse).expect(403);
    await request(app).patch(api+'/'+id+'/entries/a').set('Authorization',token).expect(403);
    await request(app).delete(api+'/'+id+'/entries/a').set('Authorization',token).expect(403);
  });
  it('leaves incoming versions under external control',async()=>{
    const id=await receive();
    for(const action of ['review','return','publish','withdraw'])
      await act(id,action,hodCse,{decision:'APPROVE'}).expect(403);
    expect((await prisma.timetableDraft.findUniqueOrThrow({where:{id}})).status).toBe('SUBMITTED');
  });

  it('retains published timetable access for an explicitly selected inactive semester',async()=>{
    const sem=await prisma.semester.findUniqueOrThrow({where:{id:odd2026SemId}});
    try {
      await prisma.semester.update({where:{id:sem.id},data:{isActive:false}});
      for (const user of [facultyCse,studentCse]) {
        const token='Bearer '+user.token;
        const schedule=await request(app).get('/api/v1/timetables/published?semesterId='+sem.id).set('Authorization',token).expect(200);
        expect(schedule.body.data.entries.some((e:{courseOfferingId:string})=>e.courseOfferingId===cs302OfferingId)).toBe(true);
        const csv=await request(app).get('/api/v1/timetables/export?format=csv&semesterId='+sem.id).set('Authorization',token).expect(200);
        expect(csv.text).toContain('CS302');
      }
    } finally { await prisma.semester.update({where:{id:sem.id},data:{isActive:sem.isActive}}); }
  });

  it('rejects local schedule management across roles',async()=>{
    for(const user of [admin,dean,hodCse,facultyCse,studentCse]){
      const token='Bearer '+user.token;
      await request(app).get(api).set('Authorization',token).expect(403);
      const path='/api/v1/timetables/change-requests';
      await request(app).get(path).set('Authorization',token).expect(403);
      await request(app).post(path).set('Authorization',token).send({draftId:publishedCseDraftId,reason:'Move class to Friday'}).expect(403);
      await request(app).patch(path+'/'+publishedCseDraftId).set('Authorization',token).expect(403);
    }
  });
  it('5. STUDENT sees only enrolled published slots, exports CSV and .ics, cannot submit a change request, and gets 403 on reviewing requests or viewing drafts', async () => {
    const pubRes = await request(app)
      .get('/api/v1/timetables/published')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(pubRes.status).toBe(200);
    const entries = pubRes.body.data.entries as Array<{
      courseOfferingId: string;
      courseOffering: { course: { code: string } };
    }>;
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) {
      expect([cs301OfferingId, cs302OfferingId]).toContain(e.courseOfferingId);
    }

    // Export CSV
    const csvRes = await request(app)
      .get('/api/v1/timetables/export?format=csv')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Course Code');
    expect(csvRes.text).toContain('CS301');

    // Export ICS
    const icsRes = await request(app)
      .get('/api/v1/timetables/export?format=ics')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(icsRes.status).toBe(200);
    expect(icsRes.headers['content-type']).toContain('text/calendar');
    expect(icsRes.text).toContain('BEGIN:VCALENDAR');
    expect(icsRes.text).toContain('BEGIN:VTIMEZONE');
    expect(icsRes.text).toContain('DTSTART;TZID=Asia/Kolkata:20260720T083000');
    expect(icsRes.text).toContain('RRULE:FREQ=WEEKLY');

    // Tuesday midnight in India is still Monday in UTC. Monday's first class is the following week.
    const sem = await prisma.semester.findUniqueOrThrow({ where: { id: odd2026SemId } });
    try {
      await prisma.semester.update({ where: { id: sem.id }, data: { startDate: new Date('2026-07-20T18:30:00Z') } });
      const local = await request(app).get('/api/v1/timetables/export?format=ics')
        .set('Authorization', `Bearer ${studentCse.token}`);
      expect(local.text).toContain('DTSTART;TZID=Asia/Kolkata:20260727T083000');
      expect(local.text).not.toContain('DTSTART;TZID=Asia/Kolkata:20260720T083000');
    } finally {
      await prisma.semester.update({ where: { id: sem.id }, data: { startDate: sem.startDate } });
    }
    await request(app)
      .post('/api/v1/timetables/change-requests')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({
        draftId: publishedCseDraftId,
        reason: 'Student attempt on timetable change',
      })
      .expect(403);

  });

  it('6. ADMIN gets 403 on creating, editing, publishing, withdrawing timetables, and creating change requests', async () => {
    const createRes = await request(app)
      .post('/api/v1/timetables/drafts')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        semesterId: odd2026SemId,
        departmentId: cseDeptId,
        title: 'Admin Attempt Draft',
      });
    expect(createRes.status).toBe(403);

    const editRes = await request(app)
      .post(`/api/v1/timetables/drafts/${publishedCseDraftId}/entries`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        courseOfferingId: cs301OfferingId,
        facultyId: hodFacultyId,
        roomId: orionG1Id,
        dayOfWeek: 6,
        startTime: '08:30',
        endTime: '09:20',
      });
    expect(editRes.status).toBe(403);

    const publishRes = await request(app)
      .post(`/api/v1/timetables/drafts/${publishedCseDraftId}/publish`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(publishRes.status).toBe(403);

    const withdrawRes = await request(app)
      .post(`/api/v1/timetables/drafts/${publishedCseDraftId}/withdraw`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Admin attempt' });
    expect(withdrawRes.status).toBe(403);

    const changeReqRes = await request(app)
      .post('/api/v1/timetables/change-requests')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        draftId: publishedCseDraftId,
        reason: 'Admin change request attempt',
      });
    expect(changeReqRes.status).toBe(403);
  });

});
