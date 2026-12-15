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
  const createdFacultyAssignmentIds: string[] = [];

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
    for (const [facultyId, courseOfferingId] of [
      [cseFacultyId, cs303OfferingId],
      [hodFacultyId, cs303OfferingId],
    ]) {
      const existing = await prisma.facultyCourseAssignment.findUnique({
        where: { facultyId_courseOfferingId: { facultyId, courseOfferingId } },
      });
      if (!existing) {
        const assignment = await prisma.facultyCourseAssignment.create({
          data: { facultyId, courseOfferingId, isPrimary: false },
        });
        createdFacultyAssignmentIds.push(assignment.id);
      }
    }
    const { status, withdrawnAt, withdrawnById, withdrawalReason } = pubDraft;
    restoreSchedule = () => prisma.timetableDraft.update({
      where: { id: publishedCseDraftId },
      data: { status, withdrawnAt, withdrawnById, withdrawalReason },
    });
  });

  afterAll(async () => {
    await restoreSchedule?.();
    // Restore hod_timetable_proposal_enabled = true
    await request(app)
      .patch('/api/v1/settings/hod_timetable_proposal_enabled')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ value: true });

    if (createdChangeRequestIds.length > 0) {
      await prisma.timetableChangeRequest.deleteMany({
        where: { id: { in: createdChangeRequestIds } },
      });
    }
    if (createdDraftIds.length > 0) {
      await prisma.notification.deleteMany({
        where: { entityType: 'TimetableDraft', entityId: { in: createdDraftIds } },
      });
      await prisma.timetableDraft.deleteMany({
        where: { id: { in: createdDraftIds } },
      });
    }
    if (createdFacultyAssignmentIds.length > 0) {
      await prisma.facultyCourseAssignment.deleteMany({
        where: { id: { in: createdFacultyAssignmentIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('filters timetable requests by semester and department within each login scope', async () => {
    const phd = await loginAs('phd.cse@nitt.edu');
    const users = [studentCse, phd, facultyCse, hodCse, dean];
    const draft = await prisma.timetableDraft.findUniqueOrThrow({ where: { id: publishedCseDraftId } });
    const otherDept = await prisma.department.findUniqueOrThrow({ where: { code: 'ECE' } });
    const fixtureIds: string[] = [];
    for (const user of users) {
      const row = await prisma.timetableChangeRequest.create({
        data: { draftId: draft.id, requestedById: user.userId, reason: 'Semester and department filter test' },
      });
      createdChangeRequestIds.push(row.id);
      fixtureIds.push(row.id);
    }
    const list = (user: LoginState, filters: Record<string, string>) =>
      request(app).get('/api/v1/timetables/change-requests').query({ limit: 100, ...filters })
        .set('Authorization', `Bearer ${user.token}`);
    for (const [index, user] of users.entries()) {
      const matches = await list(user, { semesterId: draft.semesterId, departmentId: cseDeptId }).expect(200);
      const ids = matches.body.data.map((row: { id: string }) => row.id);
      expect(ids).toContain(fixtureIds[index]);
      if (user !== dean && user !== hodCse) {
        expect(matches.body.data.every((row: { requestedBy: { id: string } }) => row.requestedBy.id === user.userId)).toBe(true);
      }
      for (const mismatch of [{ departmentId: otherDept.id }, { semesterId: '00000000-0000-4000-8000-000000000000' }]) {
        const result = await list(user, { draftId: draft.id, ...mismatch }).expect(200);
        expect(result.body.data).toEqual([]);
        expect(result.body.meta.total).toBe(0);
      }
    }
    await list(admin, { departmentId: cseDeptId }).expect(403);
  });

  it('allows only one of two departments to publish the same room and slot concurrently', async () => {
    const ec = await prisma.courseOffering.findFirstOrThrow({ where: { semesterId: odd2026SemId, course: { department: { code: 'ECE' } } }, include: { course: true } });
    const prior = await prisma.timetableDraft.findMany({ where: { semesterId: odd2026SemId, status: 'PUBLISHED',
      departmentId: { in: [cseDeptId, ec.course.departmentId] } } });
    const drafts = await Promise.all([[cseDeptId, cs301OfferingId], [ec.course.departmentId, ec.id]].map(([departmentId, courseOfferingId]) =>
      prisma.timetableDraft.create({ data: {
        departmentId, semesterId: odd2026SemId, versionNumber: 100, title: 'Concurrent publication', createdById: dean.userId,
        status: 'HOD_APPROVED', entries: { create: {
          courseOfferingId, facultyId: cseFacultyId, roomId: lhc101Id, dayOfWeek: 6, startTime: '17:30', endTime: '18:20',
        } },
      } }),
    ));
    createdDraftIds.push(...drafts.map(d => d.id));
    try {
      const responses = await Promise.all(drafts.map(d => request(app).post(`/api/v1/timetables/drafts/${d.id}/publish`)
        .set('Authorization', `Bearer ${dean.token}`)));
      expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
      expect(responses.find(r => r.status === 409)?.body.error.code).toBe('UNRESOLVED_CONFLICTS');
    } finally {
      await prisma.timetableDraft.deleteMany({ where: { id: { in: drafts.map(d => d.id) } } });
      for (const d of prior) await prisma.timetableDraft.update({ where: { id: d.id }, data: {
        status: d.status, withdrawnAt: d.withdrawnAt, withdrawnById: d.withdrawnById,
      } });
    }
  });

  it('1. Conflict engine detects ROOM_CLASH, FACULTY_CLASH, and BATCH_CLASH, and blocks POST /submit (409) until resolved', async () => {
    const createRes = await request(app)
      .post('/api/v1/timetables/drafts')
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        semesterId: odd2026SemId,
        departmentId: cseDeptId,
        title: 'Conflict Verification Draft',
      });
    expect(createRes.status).toBe(201);
    const draftId = createRes.body.data.id as string;
    createdDraftIds.push(draftId);

    // Base entry on Saturday 08:30-09:20
    const baseEntryRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        courseOfferingId: cs301OfferingId,
        facultyId: hodFacultyId,
        roomId: orionG1Id,
        dayOfWeek: 6,
        startTime: '08:30',
        endTime: '09:20',
        slotLabel: 'Slot A',
      });
    expect(baseEntryRes.status).toBe(201);
    expect(baseEntryRes.body.data.conflicts).toHaveLength(0);

    // Trigger ROOM_CLASH (same room orionG1, diff faculty cseFaculty, diff batch cs303)
    const roomClashRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        courseOfferingId: cs303OfferingId,
        facultyId: cseFacultyId,
        roomId: orionG1Id,
        dayOfWeek: 6,
        startTime: '08:45',
        endTime: '09:30',
      });
    expect(roomClashRes.status).toBe(201);
    const roomConflictTypes = (roomClashRes.body.data.conflicts as Array<{ conflictType: string }>).map(
      (c) => c.conflictType
    );
    expect(roomConflictTypes).toContain('ROOM_CLASH');
    const roomClashEntryId = roomClashRes.body.data.entry.id as string;

    // Trigger FACULTY_CLASH (same hodFaculty, diff room lhc101, diff batch cs303)
    const facClashRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        courseOfferingId: cs303OfferingId,
        facultyId: hodFacultyId,
        roomId: lhc101Id,
        dayOfWeek: 6,
        startTime: '08:30',
        endTime: '09:20',
      });
    expect(facClashRes.status).toBe(201);
    const facConflictTypes = (facClashRes.body.data.conflicts as Array<{ conflictType: string }>).map(
      (c) => c.conflictType
    );
    expect(facConflictTypes).toContain('FACULTY_CLASH');
    const facClashEntryId = facClashRes.body.data.entry.id as string;

    // Trigger BATCH_CLASH (same B.Tech CSE Sem V batch via cs302Offering, diff room lhc102, diff faculty cseFaculty)
    const batchClashRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        courseOfferingId: cs302OfferingId,
        facultyId: cseFacultyId,
        roomId: lhc102Id,
        dayOfWeek: 6,
        startTime: '08:30',
        endTime: '09:20',
      });
    expect(batchClashRes.status).toBe(201);
    const batchConflictTypes = (batchClashRes.body.data.conflicts as Array<{ conflictType: string }>).map(
      (c) => c.conflictType
    );
    expect(batchConflictTypes).toContain('BATCH_CLASH');
    const batchClashEntryId = batchClashRes.body.data.entry.id as string;

    // Hard Guardrail: Submit MUST fail with 409 while conflicts remain
    const blockedSubmit = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/submit`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(blockedSubmit.status).toBe(409);

    // Resolve all 3 clashing entries by moving or deleting them
    await request(app)
      .delete(`/api/v1/timetables/drafts/${draftId}/entries/${roomClashEntryId}`)
      .set('Authorization', `Bearer ${dean.token}`);
    await request(app)
      .delete(`/api/v1/timetables/drafts/${draftId}/entries/${facClashEntryId}`)
      .set('Authorization', `Bearer ${dean.token}`);
    const cleanPatch = await request(app)
      .patch(`/api/v1/timetables/drafts/${draftId}/entries/${batchClashEntryId}`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ startTime: '10:30', endTime: '11:20', slotLabel: 'Slot C' });
    expect(cleanPatch.status).toBe(200);
    expect(cleanPatch.body.data.conflicts).toHaveLength(0);

    // Submit now succeeds
    const okSubmit = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/submit`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(okSubmit.status).toBe(200);
    expect(okSubmit.body.data.status).toBe('SUBMITTED');
  });

  it('2. HOD can create/edit CSE proposal when hod_timetable_proposal_enabled = true, and receives 403 when disabled', async () => {
    const createRes = await request(app)
      .post('/api/v1/timetables/drafts')
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        semesterId: odd2026SemId,
        departmentId: cseDeptId,
        title: 'HoD CSE Proposal Test',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.isDepartmentProposal).toBe(true);
    const propId = createRes.body.data.id as string;
    createdDraftIds.push(propId);

    const addEntryRes = await request(app)
      .post(`/api/v1/timetables/drafts/${propId}/entries`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        courseOfferingId: cs303OfferingId,
        facultyId: cseFacultyId,
        roomId: lhc102Id,
        dayOfWeek: 6,
        startTime: '13:30',
        endTime: '14:20',
        slotLabel: 'Slot E',
      });
    expect(addEntryRes.status).toBe(201);

    // Admin disables hod_timetable_proposal_enabled
    const disableRes = await request(app)
      .patch('/api/v1/settings/hod_timetable_proposal_enabled')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ value: false });
    expect(disableRes.status).toBe(200);

    const blockedCreate = await request(app)
      .post('/api/v1/timetables/drafts')
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        semesterId: odd2026SemId,
        departmentId: cseDeptId,
        title: 'Blocked HoD Proposal',
      });
    expect(blockedCreate.status).toBe(403);

    const blockedEdit = await request(app)
      .post(`/api/v1/timetables/drafts/${propId}/entries`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        courseOfferingId: cs303OfferingId,
        facultyId: cseFacultyId,
        roomId: lhc102Id,
        dayOfWeek: 6,
        startTime: '14:20',
        endTime: '15:10',
      });
    expect(blockedEdit.status).toBe(403);

    // Restore setting to true
    await request(app)
      .patch('/api/v1/settings/hod_timetable_proposal_enabled')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ value: true });
  });

  it('3. DEAN_ACADEMICS gets 403 approving without formal delegation; HOD approves (HOD_APPROVED) and gets 403 on publish', async () => {
    const createRes = await request(app)
      .post('/api/v1/timetables/drafts')
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        semesterId: odd2026SemId,
        departmentId: cseDeptId,
        title: 'Approval & Publication Boundary Test',
      });
    expect(createRes.status).toBe(201);
    const draftId = createRes.body.data.id as string;
    createdDraftIds.push(draftId);

    const entryRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        courseOfferingId: cs303OfferingId,
        facultyId: cseFacultyId,
        roomId: lhc102Id,
        dayOfWeek: 6,
        startTime: '15:20',
        endTime: '16:10',
        slotLabel: 'Slot G',
      });
    expect(entryRes.status).toBe(201);

    const subRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/submit`)
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(subRes.status).toBe(200);

    // Dean CANNOT approve without formal timetable.approve delegation
    const deanApproveRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/review`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ decision: 'APPROVE', note: 'Attempt without delegation' });
    expect(deanApproveRes.status).toBe(403);

    // HoD CSE CAN approve CSE draft
    const hodApproveRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/review`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ decision: 'APPROVE', note: 'Approved by HoD CSE' });
    expect(hodApproveRes.status).toBe(200);
    expect(hodApproveRes.body.data.status).toBe('HOD_APPROVED');

    // HoD CSE CANNOT publish (403 - DEAN_ACADEMICS only)
    const hodPublishRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/publish`)
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(hodPublishRes.status).toBe(403);
  });

  it('4. DEAN_ACADEMICS publishes HOD_APPROVED timetable (creates notifications + audit log) and withdraws it; HOD gets 403 on withdraw', async () => {
    const createRes = await request(app)
      .post('/api/v1/timetables/drafts')
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        semesterId: odd2026SemId,
        departmentId: cseDeptId,
        title: 'Publish & Withdraw Lifecycle Test',
      });
    expect(createRes.status).toBe(201);
    const draftId = createRes.body.data.id as string;
    createdDraftIds.push(draftId);

    await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        courseOfferingId: cs301OfferingId,
        facultyId: hodFacultyId,
        roomId: lhc102Id,
        dayOfWeek: 6,
        startTime: '16:10',
        endTime: '17:00',
        slotLabel: 'Slot H',
      });

    await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/submit`)
      .set('Authorization', `Bearer ${hodCse.token}`);

    await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/review`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ decision: 'APPROVE' });

    // Dean publishes
    const pubRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/publish`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.status).toBe('PUBLISHED');
    expect((await prisma.timetableDraft.findUniqueOrThrow({ where: { id: publishedCseDraftId } })).status).toBe('WITHDRAWN');

    const [notifs, pubAudit] = await Promise.all([
      prisma.notification.findMany({
        where: { entityType: 'TimetableDraft', entityId: draftId },
      }),
      prisma.auditLog.findFirst({
        where: { action: 'PUBLISH_TIMETABLE', entityId: draftId },
      }),
    ]);
    expect(notifs.length).toBeGreaterThan(0);
    expect(pubAudit).not.toBeNull();

    // HoD gets 403 on withdraw
    const hodWithdrawRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/withdraw`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(hodWithdrawRes.status).toBe(403);

    // Dean withdraws with mandatory reason
    const deanWithdrawRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/withdraw`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ reason: 'Superseded by revised academic calendar' });
    expect(deanWithdrawRes.status).toBe(200);
    expect(deanWithdrawRes.body.data.status).toBe('WITHDRAWN');
    // Restore the published seed consumed by the student and report suites.
    await restoreSchedule?.();
    restoreSchedule = undefined;
  });

  it('5. STUDENT sees only enrolled published slots, exports CSV and .ics, submits change request, and gets 403 on reviewing requests or viewing drafts', async () => {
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
    // Submit change request
    const reqRes = await request(app)
      .post('/api/v1/timetables/change-requests')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({
        draftId: publishedCseDraftId,
        reason: 'Requesting tutorial slot gap before CS302 lab.',
        proposedDetails: 'Move Friday Slot F to Slot E',
      });
    expect(reqRes.status).toBe(201);
    const changeReqId = reqRes.body.data.id as string;
    createdChangeRequestIds.push(changeReqId);

    // Student gets 403 reviewing change request & viewing drafts
    const reviewRes = await request(app)
      .patch(`/api/v1/timetables/change-requests/${changeReqId}`)
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ status: 'APPROVED' });
    expect(reviewRes.status).toBe(403);
    const decide = () => request(app).patch(`/api/v1/timetables/change-requests/${changeReqId}`)
      .set('Authorization', `Bearer ${dean.token}`).send({ status: 'APPROVED' });
    expect((await decide()).status).toBe(200);
    expect((await decide()).status).toBe(409);

    const draftsRes = await request(app)
      .get('/api/v1/timetables/drafts')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(draftsRes.status).toBe(403);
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

  it('7. H2: /timetables/meta enforces permission, scopes offerings/departments, and omits employeeCode/email from students', async () => {
    const bcrypt = await import('bcrypt');
    const passwordHash = await bcrypt.default.hash('Password@123', 10);
    const noPermEmail = `noperm.tt.${Date.now()}@nitt.edu`;
    const noPermUser = await prisma.user.create({
      data: {
        email: noPermEmail,
        passwordHash,
        fullName: 'No Timetable Perm User',
        isActive: true,
      },
    });
    try {
      const noPermLogin = await loginAs(noPermEmail, 'Password@123');
      const noPermMeta = await request(app)
        .get('/api/v1/timetables/meta')
        .set('Authorization', `Bearer ${noPermLogin.token}`);
      expect(noPermMeta.status).toBe(403);
    } finally {
      await prisma.user.delete({ where: { id: noPermUser.id } });
    }

    const stuMeta = await request(app)
      .get('/api/v1/timetables/meta')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(stuMeta.status).toBe(200);
    for (const f of stuMeta.body.data.faculty as Array<Record<string, unknown>>) {
      expect(f).not.toHaveProperty('employeeCode');
      expect((f.user as Record<string, unknown>) ?? {}).not.toHaveProperty('email');
    }
    for (const co of stuMeta.body.data.courseOfferings as Array<{
      facultyAssignments: Array<{ faculty: Record<string, unknown> }>;
    }>) {
      for (const fa of co.facultyAssignments) {
        expect(fa.faculty).not.toHaveProperty('employeeCode');
        expect((fa.faculty.user as Record<string, unknown>) ?? {}).not.toHaveProperty('email');
      }
    }

    const hodMeta = await request(app)
      .get('/api/v1/timetables/meta')
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(hodMeta.status).toBe(200);
    expect((hodMeta.body.data.departments as Array<{ id: string }>).every((d) => d.id === cseDeptId)).toBe(true);
    expect(hodMeta.body.data.faculty[0]).toHaveProperty('employeeCode');

    const deanMeta = await request(app)
      .get('/api/v1/timetables/meta')
      .set('Authorization', `Bearer ${dean.token}`);
    expect(deanMeta.status).toBe(200);
    expect(deanMeta.body.data.departments.length).toBeGreaterThan(1);
    expect(deanMeta.body.data.faculty[0]).toHaveProperty('employeeCode');
  });

  it('8. H3: Atomic timetable transitions prevent edit/submit races and reject repeat submit/withdraw or post-submit edits', async () => {
    const createRes = await request(app)
      .post('/api/v1/timetables/drafts')
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        semesterId: odd2026SemId,
        departmentId: cseDeptId,
        title: 'H3 Concurrency Test Draft',
      });
    expect(createRes.status).toBe(201);
    const draftId = createRes.body.data.id as string;
    createdDraftIds.push(draftId);

    const baseEntryRes = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({
        courseOfferingId: cs301OfferingId,
        facultyId: hodFacultyId,
        roomId: lhc101Id,
        dayOfWeek: 6,
        startTime: '09:30',
        endTime: '10:20',
      });
    expect(baseEntryRes.status).toBe(201);
    const entryId = baseEntryRes.body.data.entries[0].id as string;

    // Concurrent entry create vs submit: submit wins or entry commits before submit; never corrupts
    const [concurrentAdd, concurrentSubmit] = await Promise.all([
      request(app)
        .post(`/api/v1/timetables/drafts/${draftId}/entries`)
        .set('Authorization', `Bearer ${hodCse.token}`)
        .send({
          courseOfferingId: cs302OfferingId,
          facultyId: cseFacultyId,
          roomId: lhc102Id,
          dayOfWeek: 6,
          startTime: '10:30',
          endTime: '11:20',
        }),
      request(app)
        .post(`/api/v1/timetables/drafts/${draftId}/submit`)
        .set('Authorization', `Bearer ${hodCse.token}`),
    ]);
    expect([201, 409]).toContain(concurrentAdd.status);
    expect(concurrentSubmit.status).toBe(200);
    expect(concurrentSubmit.body.data.status).toBe('SUBMITTED');

    // Repeat submit -> 409
    const repeatSubmit = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/submit`)
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(repeatSubmit.status).toBe(409);

    // Edit/delete on SUBMITTED draft -> 409
    const editSubmitted = await request(app)
      .patch(`/api/v1/timetables/drafts/${draftId}/entries/${entryId}`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ slotLabel: 'Blocked' });
    expect(editSubmitted.status).toBe(409);
    const deleteSubmitted = await request(app)
      .delete(`/api/v1/timetables/drafts/${draftId}/entries/${entryId}`)
      .set('Authorization', `Bearer ${hodCse.token}`);
    expect(deleteSubmitted.status).toBe(409);

    // Approve -> Publish -> Repeat Withdraw (200 then 409)
    await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/review`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ decision: 'APPROVE' });
    const pub = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/publish`)
      .set('Authorization', `Bearer ${dean.token}`);
    expect(pub.status).toBe(200);

    const w1 = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/withdraw`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ reason: 'First withdrawal' });
    expect(w1.status).toBe(200);

    const w2 = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/withdraw`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ reason: 'Repeat withdrawal' });
    expect(w2.status).toBe(409);

    // Restore baseline published seed
    await prisma.timetableDraft.update({
      where: { id: publishedCseDraftId },
      data: { status: 'PUBLISHED' },
    });
  });
});
