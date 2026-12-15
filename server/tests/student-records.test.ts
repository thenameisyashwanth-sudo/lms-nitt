import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, rmdir, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import request from 'supertest';
import { expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { loadAuthContext } from '../src/middleware/auth.middleware.js';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { signAccessToken } from '../src/routes/auth.routes.js';

const root = '/api/v1/student-records';
const bearer = (u: {id: string; email: string; tokenVersion: number}) =>
  'Bearer ' + signAccessToken(u.id, u.email, u.tokenVersion);

it.each(['DIRECTOR','REGISTRAR'] as const)('%s can search and read published history only until revoked', async code => {
  const role = await prisma.role.findUniqueOrThrow({ where: {code} });
  const office = await prisma.user.create({ data: {
    fullName: 'Test office', email: randomUUID() + '@nitt.edu', passwordHash: 'disabled',
  } });
  const auth = bearer(office);
  const lookup = (query: string) => request(app).post(root+'/search').set('Authorization', auth).send({query});
  try {
    await prisma.userRoleAssignment.create({data:{userId:office.id, roleId:role.id, scopeType:'INSTITUTE'}});
    const original = { NODE_ENV: env.NODE_ENV, STUDENT_RECORDS_ENABLED: env.STUDENT_RECORDS_ENABLED };
    const directory = (query:string) => request(app).post(root+'/directory').set('Authorization',auth).send({query});
    for (const term of ['p', 'ph', 'PhD', 'Ph.D.']) {
      const matches = await lookup(term).expect(200);
      expect(matches.body.data.some((s:{rollNumber:string})=>s.rollNumber==='406125003')).toBe(true);
    }
    if (code === 'DIRECTOR') {
      const result = await directory('CSE').expect(200);
      expect(result.body.data.departments[0].counts.students).toBeGreaterThan(0);
      const instructor = result.body.data.staff.find((s:{email:string})=>s.email==='faculty.cse@nitt.edu');
      expect(instructor.facultyProfile.department.code).toBe('CSE');
      expect(instructor).not.toHaveProperty('phone');
      expect(instructor).not.toHaveProperty('passwordHash');
      expect((await directory(instructor.facultyProfile.employeeCode)).body.data.staff).toContainEqual(instructor);
      expect((await directory('dean.acad@nitt.edu')).body.data.staff).toHaveLength(1);
      expect((await directory('student.cse@nitt.edu')).body.data.staff).toHaveLength(0);
      expect((await directory('%%%')).body.data.staff).toHaveLength(0);
    } else {
      await directory('CSE').expect(403);
    }
    try {
      Object.assign(env, { NODE_ENV: 'production', STUDENT_RECORDS_ENABLED: true });
      await lookup('p').expect(400);
      await directory('CSE').expect(403);
      Object.assign(env, { NODE_ENV: 'production', STUDENT_RECORDS_ENABLED: false });
      await lookup('106124001').expect(403);
    } finally { Object.assign(env, original); }

    const admin = await prisma.user.findUniqueOrThrow({where:{email:'admin@nitt.edu'}});
    const studentAccount = await prisma.user.findUniqueOrThrow({where:{email:'student.cse@nitt.edu'}});
    const grant = { delegatorId: office.id, delegateeId: studentAccount.id,
      permissionCode: 'student_records:read', scopeType: 'INSTITUTE' as const };
    const denied = await request(app).post('/api/v1/delegations').set('Authorization', bearer(admin))
      .send(grant).expect(403);
    expect(denied.body.error.code).toBe('INVALID_GRANT');
    const legacy = await prisma.delegation.create({data:grant});
    try {
      const context = await loadAuthContext(studentAccount.id);
      expect(context).toBeTruthy();
      expect(context!.delegations.some(d => d.id === legacy.id)).toBe(false);
    } finally { await prisma.delegation.delete({where:{id:legacy.id}}); }

    for (const route of ['directory/rooms', 'users', 'courses']) {
      await request(app).get('/api/v1/'+route).set('Authorization',auth).expect(403);
    }
    const summary = await request(app).get('/api/v1/dashboard/summary').set('Authorization',auth).expect(200);
    for (const key of ['departments','programmes','courses','courseOfferings']) {
      expect(summary.body.data.counts).not.toHaveProperty(key);
    }
    await lookup(' ').expect(400);
    expect((await lookup('106_24001').expect(200)).body.data).toHaveLength(0);
    const result = await lookup('106124001').expect(200);
    const student = result.body.data[0];
    expect(result.body.data).toHaveLength(1);
    expect(student.user).not.toHaveProperty('phone');
    expect(student).not.toHaveProperty('address');
    for (const query of [student.user.fullName, 'CS301', student.programme.code]) {
      expect((await lookup(query).expect(200)).body.data).toContainEqual(student);
    }
    const get = (id: string) => request(app).get(root+'/'+id).set('Authorization',auth);
    // A name is not an identifier. Duplicate names must open distinct records.
    const source = await prisma.studentProfile.findUniqueOrThrow({where:{id:student.id}});
    const suffix = randomUUID();
    const avatarUrl = 'https://example.org/test-photo.jpg';
    const twin = await prisma.user.create({ data: {
      fullName:student.user.fullName, email:suffix+'@nitt.edu', passwordHash:'disabled', avatarUrl,
      studentProfile:{create:{
        rollNumber:'QA_'+suffix.slice(0,8), departmentId:source.departmentId,
        programmeId:source.programmeId, admissionYear:source.admissionYear,
      }},
    },include:{studentProfile:true}});
    try {
      const second = twin.studentProfile!;
      const matches = (await lookup(student.user.fullName.toLowerCase()).expect(200)).body.data;
      expect(matches).toContainEqual(student);
      expect(matches).toContainEqual(expect.objectContaining({
        id:second.id, rollNumber:second.rollNumber, user:expect.objectContaining({avatarUrl}),
      }));
      const exact = (await lookup(second.rollNumber).expect(200)).body.data;
      expect(exact).toHaveLength(1);
      const history = (await get(exact[0].id).expect(200)).body.data;
      expect(history.rollNumber).toBe(second.rollNumber);
      expect(history.user.avatarUrl).toBe(avatarUrl);
      expect(history.marks).toEqual([]);
    } finally {
      await prisma.user.delete({where:{id:twin.id}});
    }
    const view = await get(student.id).expect(200);
    expect(view.headers['cache-control']).toContain('no-store');
    expect(view.text).not.toContain('passwordHash');
    const dir = fileURLToPath(new URL('../storage/issued-marksheets/' + student.id + '/', import.meta.url));
    await mkdir(dir, { recursive: true });
    const fixture = path.join(dir, 'semester-19.pdf');
    await writeFile(fixture, '%PDF-1.4\nTest only\n%%EOF', {flag:'wx'});
    try {
      expect((await get(student.id).expect(200)).body.data.marksheets).toContain(19);
      const pdf = await get(student.id+'/marksheets/19').expect(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(pdf.headers['cache-control']).toContain('no-store');
      const studentUser = await prisma.studentProfile.findUniqueOrThrow({where:{id:student.id},include:{user:true}});
      await request(app).get(root+'/'+student.id+'/marksheets/19').set('Authorization',bearer(studentUser.user)).expect(403);
    } finally {
      await unlink(fixture);
      await rmdir(dir).catch(err => { if (err.code !== 'ENOTEMPTY') throw err; });
    }
    const published = await prisma.studentMark.findMany({where:{studentId:student.id,status:'PUBLISHED'}});
    expect(published.length).toBeGreaterThan(0);
    expect(view.body.data.marks.map((m:{id:string})=>m.id).sort()).toEqual(published.map(m=>m.id).sort());
    const scholar = (await lookup('406125003')).body.data[0];
    const doctoral = (await get(scholar.id).expect(200)).body.data;
    expect(doctoral.progressReviews.some((r:{reviewType:string})=>r.reviewType==='PROGRESS_REPORT')).toBe(true);
    expect(doctoral.progressReviews.some((r:{reviewType:string})=>r.reviewType==='SEMINAR_1')).toBe(false);
    await get(randomUUID()).expect(404);
    expect(await prisma.auditLog.count({where:{actorId:office.id,entityId:student.id,action:'VIEW_STUDENT_RECORD'}})).toBe(2);
    await prisma.userRoleAssignment.updateMany({where:{userId:office.id},data:{isActive:false,revokedAt:new Date()}});
    await get(student.id).expect(403);
    await lookup('CS301').expect(403);
    await directory('CSE').expect(403);
  } finally {
    await prisma.auditLog.deleteMany({where:{actorId:office.id}});
    await prisma.user.delete({where:{id:office.id}});
  }
});

it('requires a direct office appointment for both lookup and individual access', async () => {
  await request(app).post(root+'/search').send({query:'CSE'}).expect(401);
  for (const email of ['student.cse','phd.cse','faculty.cse','hod.cse','admin','dean.acad']) {
    const user = await prisma.user.findUniqueOrThrow({where:{email:email+'@nitt.edu'}});
    await request(app).post(root+'/search').set('Authorization',bearer(user)).send({query:'CSE'}).expect(403);
    await request(app).post(root+'/directory').set('Authorization',bearer(user)).send({query:'CSE'}).expect(403);
    await request(app).get(root+'/'+randomUUID()).set('Authorization',bearer(user)).expect(403);
  }
});
