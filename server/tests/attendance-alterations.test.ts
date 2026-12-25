import request from 'supertest';
import { it, expect } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { loadAuthContext } from '../src/middleware/auth.middleware.js';
const path = '/api/v1/attendance/offerings',
  day = '/api/v1/timetables/one-day-alterations';
async function login(name: string, role: string) {
  const { body } = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: name + '@nitt.edu', password: 'Nitt@2026' })
    .expect(200);
  const a = (await loadAuthContext(body.data.user.id))!.assignments.find(
    (x) => x.roleCode === role && x.scopeType !== 'PHD_COMMITTEE',
  )!;
  return { Authorization: 'Bearer ' + body.data.accessToken, 'X-Active-Assignment': a.id };
}
it('shares only personal attendance drafts, edits and exports the register, applies temporary changes and protects the weekly timetable', async () => {
  const [student, faculty, hod, dean, admin] = await Promise.all([
    login('student.cse', 'STUDENT'),
    login('faculty.cse', 'FACULTY'),
    login('hod.cse', 'HOD'),
    login('dean.acad', 'DEAN_ACADEMICS'),
    login('admin', 'ADMIN'),
  ]);
  await request(app).get('/api/v1/materials').set(hod).expect(403);
  for (const auth of [dean, admin]) {
    for (const url of [path, '/api/v1/materials']) await request(app).get(url).set(auth).expect(403);
  }
  const get = async (url: string, auth = faculty) =>
    (await request(app).get(url).set(auth).expect(200)).body.data;
  const course = (await get(path)).find((x: { label: string }) => x.label.startsWith('CS302'));
  const url = path + '/' + course.id;
  const keys = [
    'attendance_offering_v1:' + course.id,
    'timetable_one_day_overrides_v1',
    'timetable_one_day_requests_v1',
  ];
  const original = await prisma.lmsSetting.findMany({ where: { key: { in: keys } } });
  const since = new Date();
  try {
    const roster = (await get(url)).roster;
    const body = {
      date: '2026-11-11',
      startTime: '09:00',
      endTime: '10:00',
      records: roster.map((r: { studentId: string }) => ({ studentId: r.studentId, status: 'ABSENT' })),
    };
    const sessions = url + '/sessions';
    await request(app)
      .post(sessions)
      .set(faculty)
      .send({ ...body, records: [{ studentId: roster[0].studentId, status: 'LATE' }] })
      .expect(400);
    await request(app).post(sessions).set(student).send(body).expect(403);
    await request(app)
      .post(sessions)
      .set(faculty)
      .send({ ...body, date: '2099-01-01' })
      .expect(409);
    const saved = await request(app).post(sessions).set(faculty).send(body).expect(201);
    const outside=await prisma.courseOffering.findFirstOrThrow({where:{course:{department:{code:'ECE'}}}});
    await request(app).get(path+'/'+outside.id).set(hod).expect(403);
    await request(app).get(path+'/'+outside.id+'/export.csv').set(hod).expect(403);
    expect((await get(path,hod)).find((c:any)=>c.id===course.id)).toMatchObject({isDraft:true,enrolledCount:roster.length});
    expect((await get(url,hod)).roster).toHaveLength(roster.length);
    await request(app).get(url+'/export.csv').set(hod).expect(200);
    await request(app).post(sessions).set(hod).send(body).expect(403);
    await request(app).patch(sessions+'/'+saved.body.data.id).set(hod).send(body).expect(403);
    await request(app).post(sessions).set(faculty).send(body).expect(409);
    const own = await get(url, student);
    expect(own.isDraft).toBe(true);
    for(const field of ['lowAttendance','percentage','needed','margin']) expect(own).not.toHaveProperty(field);
    expect(own.sessions[0].status).toBe('ABSENT');
    expect(own.roster).toBeUndefined();
    expect(own.sessions[0].records).toBeUndefined();
    body.records.forEach((r: { status: string }) => (r.status = 'PRESENT'));
    await request(app)
      .patch(sessions + '/' + saved.body.data.id)
      .set(faculty)
      .send(body)
      .expect(200);
    const storedAtt = await prisma.lmsSetting.findUniqueOrThrow({
      where: { key: 'attendance_offering_v1:' + course.id },
    });
    const staleDate = new Date(Date.now() - 20 * 86_400_000).toISOString();
    await prisma.lmsSetting.update({
      where: { key: storedAtt.key },
      data: {
        value: (storedAtt.value as Array<Record<string, unknown>>).map((row) => ({
          ...row,
          recordedAt: staleDate,
        })) as any,
      },
    });
    await request(app)
      .patch(sessions + '/' + saved.body.data.id)
      .set(faculty)
      .send(body)
      .expect(409);
    await prisma.lmsSetting.update({
      where: { key: storedAtt.key },
      data: { value: storedAtt.value as any },
    });
    expect((await get(url,student)).sessions[0].status).toBe('PRESENT');
    await request(app)
      .get(url + '/export.csv')
      .set(student)
      .expect(403);
    expect(
      (
        await request(app)
          .get(url + '/export.csv')
          .set(faculty)
          .expect(200)
      ).text,
    ).toContain('PRESENT');
    const week = '?from=2026-11-09&to=2026-11-15';
    const slot = (await get(day + week)).entries[0];
    const before = await prisma.timetableEntry.findUniqueOrThrow({ where: { id: slot.id } });
    const change = {
      targetDate: slot.date,
      originalEntryId: slot.id,
      actionType: 'RESCHEDULE_SLOT',
      newStartTime: '18:30',
      newEndTime: '19:30',
      reason: 'QA review',
    };
    await request(app).post(day+'/request').set(faculty).send(change).expect(403);
    for(const actionType of ['CANCEL_CLASS','SWAP_ROOM','RESCHEDULE_SLOT','SUBSTITUTE_FACULTY'])
      await request(app).post(day+'/direct').set(hod).send({...change,actionType}).expect(403);
    expect((await get(day+week,student)).overrides).toHaveLength(0);
    for(const actor of [dean,student,faculty,admin]) await request(app).post(day+'/direct').set(actor)
      .send({targetDate:slot.date,actionType:'FULL_DAY',newDate:'2026-11-29',reason:'QA'}).expect(403);
    const targetDate = new Date(Date.parse(slot.date) + 14 * 86400000).toISOString().slice(0, 10);
    await request(app)
      .post(day + '/direct')
      .set(hod)
      .send({ targetDate, actionType: 'FULL_DAY', newDate: '2026-11-29', reason: 'Compensation Sunday' })
      .expect(201);
    expect(
      (await get(day + '?from=2026-11-29&to=2026-11-29', student)).entries.some(
        (s: any) => s.id === slot.id && !s.cancelled,
      ),
    ).toBe(true);
    for (const recipient of [faculty, student]) {
      const feed = await get('/api/v1/notifications', recipient);
      expect(feed.notifications.some((n: any) => n.entityType === 'OneDayChange' && n.message.includes('2026-11-29'))).toBe(true);
    }
    expect(await prisma.timetableEntry.findUnique({ where: { id: slot.id } })).toEqual(before);
  } finally {
    await prisma.$transaction(async (tx) => {
      await tx.lmsSetting.deleteMany({ where: { key: { in: keys } } });
      if (original.length)
        await tx.lmsSetting.createMany({ data: original.map((r) => ({ ...r, value: r.value! })) });
      await tx.notification.deleteMany({
        where: { entityType: 'OneDayChange', createdAt: { gte: since } },
      });
      await tx.auditLog.deleteMany({
        where: { entityType: { in: ['OneDayChange', 'Attendance'] }, createdAt: { gte: since } },
      });
    });
  }
}, 40000);


it('limits weekly occurrences to teaching dates and keeps the final teaching day', async () => {
  const student = await login('student.cse', 'STUDENT');
  async function classes(date: string) {
    const res = await request(app).get(day + '?from=' + date + '&to=' + date).set(student).expect(200);
    return res.body.data.entries;
  }
  expect((await classes('2026-07-20')).length).toBeGreaterThan(0);
  expect((await classes('2026-12-10')).length).toBeGreaterThan(0);
  expect((await classes('2026-11-17')).length).toBeGreaterThan(0);
  for (const date of ['2026-07-13','2026-11-24','2026-12-11','2026-12-25','2027-01-07']) {
    expect(await classes(date)).toEqual([]);
  }
});

it('applies semester and search filters to both daily export formats', async () => {
  const student = await login('student.cse', 'STUDENT');
  const url = day + '?from=2026-11-12&to=2026-11-12';
  const rows = (await request(app).get(url).set(student).expect(200)).body.data.entries;
  expect(rows.length).toBeGreaterThan(1);
  for (const format of ['csv','ics']) {
    const filtered = await request(app).get(url + '&format=' + format + '&search=cs301&semesterId=' + rows[0].semesterId).set(student).expect(200);
    expect(filtered.text).toContain('CS301');
    expect(filtered.text).not.toContain('CS302');
    const empty = await request(app).get(url + '&format=' + format + '&semesterId=11111111-1111-4111-8111-111111111111').set(student).expect(200);
    expect(empty.text).not.toContain('CS301');
  }
});
