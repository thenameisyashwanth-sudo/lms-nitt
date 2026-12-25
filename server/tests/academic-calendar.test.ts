import request from 'supertest';
import { it, expect, vi } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { loadAuthContext } from '../src/middleware/auth.middleware.js';
import { randomUUID } from 'node:crypto';
import { panelFixture } from './panelFixture.js';
const path = '/api/v1/calendar';
async function login(name: string, scope?: string) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: name + '@nitt.edu', password: 'Nitt@2026' })
    .expect(200);
  const auth = (await loadAuthContext(res.body.data.user.id))!;
  const a = auth.assignments.find((x) =>
    scope ? x.scopeType === scope : x.scopeType !== 'PHD_COMMITTEE',
  )!;
  return { Authorization: 'Bearer ' + res.body.data.accessToken, 'X-Active-Assignment': a.id };
}
it('isolates student, scholar, teaching, committee and department calendars, audits changes and exports only visible events', async () => {
  const keys = [
    'academic_calendar_requests_v1',
    'academic_calendar_events_v1',
    'academic_calendar_holidays_v1',
  ];
  const original = await prisma.lmsSetting.findMany({ where: { key: { in: keys } } });
  const fixture = await panelFixture();
  const title = randomUUID();
  const since = new Date();
  try {
    const [student, phd, faculty, hod, dean, committee] = await Promise.all([
      login('student.cse'),
      login('phd.cse'),
      login('faculty.cse', 'COURSE_OFFERING'),
      login('hod.cse', 'DEPARTMENT'),
      login('dean.acad'),
      login('hod.cse', 'PHD_COMMITTEE'),
    ]);
    const cse = await prisma.department.findUniqueOrThrow({ where: { code: 'CSE' } });
    const event = {
      title,
      category: 'CR_MEETING',
      audience: 'UG',
      startDate: '2026-12-02',
      endDate: '2026-12-04',
      departmentId: cse.id,
    };
    for (const actor of [student, faculty, committee])
      await request(app).post(path).set(actor).send(event).expect(403);
    await request(app)
      .post(path)
      .set(hod)
      .send({ ...event, departmentId: null })
      .expect(403);
    await request(app).post(path).set(hod).send(event).expect(403);
    const requestPath = path + '/change-requests';
    const proposal = await request(app)
      .post(requestPath)
      .set(hod)
      .send({ actionType: 'ADD', proposed: event, reason: 'Test date' })
      .expect(201);
    await request(app)
      .post(requestPath)
      .set(hod)
      .send({ actionType: 'ADD', proposed: event, reason: 'Duplicate date' })
      .expect(409);
    const decide = requestPath + '/' + proposal.body.data.id + '/decision';
    await request(app).post(decide).set(hod).send({ decision: 'APPROVE' }).expect(403);
    const approved = await request(app).post(decide).set(dean).send({ decision: 'APPROVE' }).expect(200);
    const created = { body: { data: approved.body.data.after } };
    await request(app).post(decide).set(dean).send({ decision: 'APPROVE' }).expect(409);
    const rejected = await request(app)
      .post(requestPath)
      .set(hod)
      .send({ actionType: 'REMOVE', targetEventId: created.body.data.id, reason: 'Test removal' })
      .expect(201);
    await request(app)
      .post(requestPath)
      .set(hod)
      .send({ actionType: 'REMOVE', targetEventId: created.body.data.id, reason: 'Duplicate removal' })
      .expect(409);
    await request(app)
      .post(requestPath + '/' + rejected.body.data.id + '/decision')
      .set(dean)
      .send({ decision: 'REJECT' })
      .expect(200);
    const url = path + '/' + created.body.data.id;
    await request(app).patch(url).set(hod).send({ departmentId: null }).expect(403);
    await request(app).patch(url).set(dean).send({ location: 'Hall A' }).expect(200);
    const get = async (actor: Awaited<ReturnType<typeof login>>) =>
      (
        await request(app)
          .get(path + '?from=2026-01-01&to=2026-12-31')
          .set(actor)
          .expect(200)
      ).body.data;
    const ug = await get(student);
    expect(ug.items).toContainEqual(expect.objectContaining({ title, location: 'Hall A' }));
    expect(ug.summary.SEMESTER_DATE).toBeGreaterThan(0);
    expect(ug.items.some((i:any)=>i.source==='LIVE_LMS' && ['MARKS_RESULTS','BTP_HONOURS_REVIEW'].includes(i.category))).toBe(false);
    const january = await request(app)
      .get(path + '?from=2027-01-01&to=2027-01-31')
      .set(student)
      .expect(200);
    expect(january.body.data.summary).toMatchObject({
      GOVT_HOLIDAY: 6,
      CR_MEETING: 1,
      BTP_HONOURS_REVIEW: 1,
    });
    expect(january.text).not.toContain('PG classes begin');
    for (const actor of [phd, faculty]) expect(JSON.stringify(await get(actor))).not.toContain(title);
    const pg = await prisma.programme.findUniqueOrThrow({ where: { code: 'MTECH-CSE' } });
    await prisma.studentProfile.update({
      where: { id: fixture.studentId },
      data: { programmeId: pg.id },
    });
    const postgrad = await login(fixture.studentEmail.split('@')[0]);
    expect((await get(postgrad)).context).toContain('PG');
    expect(JSON.stringify(await get(postgrad))).not.toContain(title);
    const draft = await prisma.phdProgressReview.create({
      data: {
        studentId: (
          await prisma.studentProfile.findFirstOrThrow({
            where: { user: { email: 'phd.cse@nitt.edu' } },
          })
        ).id,
        semesterLabel: title,
        topicTitle: title,
        reviewType: 'SEMINAR_2',
        reviewDate: new Date('2026-12-19'),
        outcome: 'COMPLETED',
        recordedById: (await prisma.user.findUniqueOrThrow({ where: { email: 'dean.acad@nitt.edu' } }))
          .id,
      },
    });
    expect(JSON.stringify(await get(phd))).not.toContain(draft.id);
    expect(JSON.stringify(await get(faculty))).not.toContain(draft.id);
    for (const actor of [dean,committee]) expect(JSON.stringify(await get(actor))).not.toContain(draft.id);
    await prisma.phdProgressReview.update({ where: { id: draft.id }, data: { isPublished: true } });
    // Even published local reviews are no longer a calendar source.
    for (const actor of [phd, faculty, dean, committee])
      expect(JSON.stringify(await get(actor))).not.toContain(draft.id);
    const ics = await request(app)
      .get(path + '/export.ics?from=2026-12-03&to=2026-12-03')
      .set(student)
      .expect(200);
    expect(ics.text).toContain(title);
    expect(ics.text).toContain('DTEND;VALUE=DATE:20261205');
    await request(app).delete(url).set(hod).expect(403);
    await request(app).delete(url).set(dean).expect(200);
    expect(await prisma.auditLog.count({ where: { entityId: created.body.data.id } })).toBe(2);
    const admin = await login('admin');
    await request(app).post(path+'/sync-holidays').set(admin).send({year:2026}).expect(403);
    await request(app).post(path).set(admin).send({...event,category:'GOVT_HOLIDAY'}).expect(403);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    for (let i = 0; i < 2; i++) {
      const result = await request(app)
        .post(path + '/sync-holidays')
        .set(dean)
        .send({ year: 2026 })
        .expect(200);
      expect(result.body.data).toMatchObject({ syncedFrom: 'OFFICIAL_DATASET', total: 17, added: 0 });
    }
  } finally {
    vi.unstubAllGlobals();
    await prisma.notification.deleteMany({
      where: { entityType: 'CalendarRequest', createdAt: { gte: since } },
    });
    await prisma.phdProgressReview.deleteMany({ where: { semesterLabel: title } });
    await prisma.auditLog.deleteMany({
      where: { module: 'ACADEMIC_CALENDAR', createdAt: { gte: since } },
    });
    await prisma.$transaction(async (tx) => {
      await tx.lmsSetting.deleteMany({ where: { key: { in: keys } } });
      if (original.length)
        await tx.lmsSetting.createMany({ data: original.map((s) => ({ ...s, value: s.value! })) });
    });
    await fixture.cleanup();
  }
}, 40000);
