import crypto from 'crypto';
import fs from 'fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import {
  ensureMaterialsStorageDir,
  removeStoredMaterialQuietly,
  resolveStoredMaterialPath,
} from '../src/lib/materialStorage.js';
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

describe('LMS-NITT Phase 2 — Module 3: Learning Materials (Table B & Versioning)', () => {
  let admin: LoginState;
  let hodCse: LoginState;
  let facultyCse: LoginState;
  let studentCse: LoginState;

  let cs301OfferingId: string;
  let cs302OfferingId: string;
  let ec301OfferingId: string;

  let seededPublishedCs301Id: string;
  let seededPublishedCs301VersionId: string;
  let seededUnpublishedCs301Id: string;
  let seededUnpublishedCs301VersionId: string;
  let seededPublishedCs302Id: string;

  const createdMaterialIds: string[] = [];
  const createdStorageKeys: string[] = [];
  const createdDelegationIds: string[] = [];

  beforeAll(async () => {
    ensureMaterialsStorageDir();
    admin = await loginAs('admin@nitt.edu');
    hodCse = await loginAs('hod.cse@nitt.edu');
    facultyCse = await loginAs('faculty.cse@nitt.edu');
    studentCse = await loginAs('student.cse@nitt.edu');

    const [cs301Off, cs302Off, ec301Off] = await Promise.all([
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS301' } } }),
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'CS302' } } }),
      prisma.courseOffering.findFirstOrThrow({ where: { course: { code: 'EC301' } } }),
    ]);

    cs301OfferingId = cs301Off.id;
    cs302OfferingId = cs302Off.id;
    ec301OfferingId = ec301Off.id;

    const pubCs301 = await prisma.learningMaterial.findFirstOrThrow({
      where: { courseOfferingId: cs301OfferingId, status: 'PUBLISHED' },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
    });
    seededPublishedCs301Id = pubCs301.id;
    seededPublishedCs301VersionId = pubCs301.versions[0].id;

    const unpublishedContent = Buffer.from('CS301 Unpublished Lab Sheet for Test', 'utf8');
    const unpublishedStorageKey = `${crypto.randomUUID()}.txt`;
    fs.writeFileSync(resolveStoredMaterialPath(unpublishedStorageKey), unpublishedContent);
    createdStorageKeys.push(unpublishedStorageKey);

    const unpublishedCs301 = await prisma.learningMaterial.create({
      data: {
        courseOfferingId: cs301OfferingId,
        title: 'CS301 Test Unpublished Material',
        category: 'LAB_MANUAL',
        status: 'UNPUBLISHED',
        createdById: hodCse.userId,
        versions: {
          create: {
            versionNumber: 1,
            fileName: 'CS301_Test_Unpublished.txt',
            mimeType: 'text/plain',
            fileSizeBytes: unpublishedContent.length,
            storageKey: unpublishedStorageKey,
            checksumSha256: crypto.createHash('sha256').update(unpublishedContent).digest('hex'),
            uploadedById: hodCse.userId,
          },
        },
      },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
    });
    createdMaterialIds.push(unpublishedCs301.id);
    seededUnpublishedCs301Id = unpublishedCs301.id;
    seededUnpublishedCs301VersionId = unpublishedCs301.versions[0].id;

    const pubCs302 = await prisma.learningMaterial.findFirstOrThrow({
      where: { courseOfferingId: cs302OfferingId, status: 'PUBLISHED' },
    });
    seededPublishedCs302Id = pubCs302.id;

    // Seed an EC301 published material to verify student cannot see unenrolled courses
    const ecContent = Buffer.from('EC301 Digital Signal Processing Unit 1 Notes', 'utf8');
    const ecStorageKey = `${crypto.randomUUID()}.txt`;
    fs.writeFileSync(resolveStoredMaterialPath(ecStorageKey), ecContent);
    createdStorageKeys.push(ecStorageKey);

    const ecMaterial = await prisma.learningMaterial.create({
      data: {
        courseOfferingId: ec301OfferingId,
        title: 'EC301 Test Material (Unenrolled)',
        category: 'LECTURE_NOTES',
        status: 'PUBLISHED',
        createdById: admin.userId,
        publishedAt: new Date(),
        versions: {
          create: {
            versionNumber: 1,
            fileName: 'EC301_Test.txt',
            mimeType: 'text/plain',
            fileSizeBytes: ecContent.length,
            storageKey: ecStorageKey,
            checksumSha256: crypto.createHash('sha256').update(ecContent).digest('hex'),
            uploadedById: admin.userId,
          },
        },
      },
    });
    createdMaterialIds.push(ecMaterial.id);
  });

  afterAll(async () => {
    for (const delId of createdDelegationIds) {
      await prisma.delegation.deleteMany({ where: { id: delId } });
    }
    if (createdMaterialIds.length > 0) {
      const versions = await prisma.materialVersion.findMany({
        where: { materialId: { in: createdMaterialIds } },
        select: { storageKey: true },
      });
      for (const v of versions) {
        removeStoredMaterialQuietly(v.storageKey);
      }
      await prisma.learningMaterial.deleteMany({
        where: { id: { in: createdMaterialIds } },
      });
    }
    for (const key of createdStorageKeys) {
      removeStoredMaterialQuietly(key);
    }
    await prisma.$disconnect();
  });

  it('1. STUDENT can list & download published CS301 material, gets 403 on unpublished CS301, cannot see EC301, and gets 403 on upload/publish', async () => {
    const listRes = await request(app)
      .get('/api/v1/materials?page=1&limit=50')
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(listRes.status).toBe(200);

    const items = listRes.body.data as Array<{
      id: string;
      status: string;
      courseOfferingId: string;
    }>;
    expect(items.some((m) => m.id === seededPublishedCs301Id)).toBe(true);
    expect(items.some((m) => m.id === seededUnpublishedCs301Id)).toBe(false);
    expect(items.some((m) => m.courseOfferingId === ec301OfferingId)).toBe(false);
    for (const m of items) {
      expect(m.status).toBe('PUBLISHED');
    }

    // Download published CS301 material succeeds
    const dlRes = await request(app)
      .get(`/api/v1/materials/${seededPublishedCs301Id}/versions/${seededPublishedCs301VersionId}/download`)
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-disposition']).toContain('attachment');
    expect(dlRes.headers['content-disposition']).toContain("filename*=UTF-8''");

    // Inspecting or downloading unpublished CS301 material returns 403
    const unpublishedDetailRes = await request(app)
      .get(`/api/v1/materials/${seededUnpublishedCs301Id}`)
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(unpublishedDetailRes.status).toBe(403);

    const unpublishedDlRes = await request(app)
      .get(`/api/v1/materials/${seededUnpublishedCs301Id}/versions/${seededUnpublishedCs301VersionId}/download`)
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(unpublishedDlRes.status).toBe(403);

    // Student cannot upload or publish
    const uploadRes = await request(app)
      .post('/api/v1/materials')
      .set('Authorization', `Bearer ${studentCse.token}`)
      .field('courseOfferingId', cs301OfferingId)
      .field('title', 'Unauthorized Student Upload')
      .attach('file', Buffer.from('test content', 'utf8'), {
        filename: 'student.txt',
        contentType: 'text/plain',
      });
    expect(uploadRes.status).toBe(403);

    const pubRes = await request(app)
      .patch(`/api/v1/materials/${seededUnpublishedCs301Id}/publish`)
      .set('Authorization', `Bearer ${studentCse.token}`)
      .send({ publish: true });
    expect(pubRes.status).toBe(403);
  });

  it('2. HOD (dual-hatted) CAN upload & publish to CS301, but gets 403 uploading or publishing to CS302 without assignment/delegation', async () => {
    // HoD CSE IS assigned as FACULTY on CS301 -> upload & publish allowed
    const invalid = await request(app).post('/api/v1/materials')
      .set('Authorization', `Bearer ${hodCse.token}`).field('courseOfferingId', cs301OfferingId)
      .field('title', 'Invalid PDF').field('category', 'LECTURE_NOTES')
      .attach('file', Buffer.from('plain text'), { filename: 'notes.pdf', contentType: 'application/pdf' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('INVALID_FILE_TYPE');
    const upCs301Res = await request(app)
      .post('/api/v1/materials')
      .set('Authorization', `Bearer ${hodCse.token}`)
      .field('courseOfferingId', cs301OfferingId)
      .field('title', 'CS301 Test Dual-Hatted Handout')
      .field('category', 'LECTURE_NOTES')
      .attach('file', Buffer.from('CS301 dual-hatted content', 'utf8'), {
        filename: 'cs301_handout.txt',
        contentType: 'text/plain',
      });
    expect(upCs301Res.status).toBe(201);
    const createdCs301Id = upCs301Res.body.data.id as string;
    createdMaterialIds.push(createdCs301Id);

    expect(upCs301Res.body.data.status).toBe('PUBLISHED');
    await request(app).get('/api/v1/materials/'+createdCs301Id)
      .set('Authorization', 'Bearer '+studentCse.token).expect(200);
    await request(app).patch('/api/v1/materials/'+createdCs301Id+'/publish')
      .set('Authorization', 'Bearer '+hodCse.token).send({ publish: false }).expect(200);
    await request(app).get('/api/v1/materials/'+createdCs301Id)
      .set('Authorization', 'Bearer '+studentCse.token).expect(403);

    const pubCs301Res = await request(app)
      .patch(`/api/v1/materials/${createdCs301Id}/publish`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ publish: true });
    expect(pubCs301Res.status).toBe(200);
    expect(pubCs301Res.body.data.status).toBe('PUBLISHED');

    // HoD CSE is NOT assigned as FACULTY on CS302 -> upload & publish denied (403)
    const upCs302Res = await request(app)
      .post('/api/v1/materials')
      .set('Authorization', `Bearer ${hodCse.token}`)
      .field('courseOfferingId', cs302OfferingId)
      .field('title', 'Unauthorized HoD Upload to CS302')
      .attach('file', Buffer.from('unauthorized', 'utf8'), {
        filename: 'cs302_unauth.txt',
        contentType: 'text/plain',
      });
    expect(upCs302Res.status).toBe(403);

    const pubCs302Res = await request(app)
      .patch(`/api/v1/materials/${seededPublishedCs302Id}/publish`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ publish: false });
    expect(pubCs302Res.status).toBe(403);
  });

  it('rejects a missing academic grantor, wrong offering, self grant, restricted power and absent target', async () => {
    const grant = { delegatorId: facultyCse.userId, delegateeId: hodCse.userId,
      permissionCode: 'materials.publish', scopeType: 'COURSE_OFFERING', scopeId: cs302OfferingId };
    for (const [overrides, status] of [
      [{ delegatorId: admin.userId }, 403],
      [{ scopeId: cs301OfferingId }, 403],
      [{ delegateeId: facultyCse.userId }, 403],
      [{ permissionCode: 'role:assign', delegatorId: admin.userId }, 403],
      [{ scopeId: '00000000-0000-4000-8000-000000000000' }, 404],
    ] as const) {
      const response = await request(app).post('/api/v1/delegations')
        .set('Authorization', `Bearer ${admin.token}`).send({ ...grant, ...overrides });
      expect(response.status).toBe(status);
    }
  });

  it('3. Explicit materials.publish delegation on CS302 enables hod.cse@nitt.edu to publish/unpublish CS302 material', async () => {
    const delegRes = await request(app)
      .post('/api/v1/delegations')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        delegatorId: facultyCse.userId,
        delegateeId: hodCse.userId,
        permissionCode: 'materials.publish',
        scopeType: 'COURSE_OFFERING',
        scopeId: cs302OfferingId,
        reason: 'Acting course publication oversight for CS302',
      });
    expect(delegRes.status).toBe(201);
    createdDelegationIds.push(delegRes.body.data.id);

    // Unpublish CS302 material as HoD using explicit delegation
    const unpubRes = await request(app)
      .patch(`/api/v1/materials/${seededPublishedCs302Id}/publish`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ publish: false });
    expect(unpubRes.status).toBe(200);
    expect(unpubRes.body.data.status).toBe('UNPUBLISHED');

    // Re-publish CS302 material to restore baseline state
    const repubRes = await request(app)
      .patch(`/api/v1/materials/${seededPublishedCs302Id}/publish`)
      .set('Authorization', `Bearer ${hodCse.token}`)
      .send({ publish: true });
    expect(repubRes.status).toBe(200);
    expect(repubRes.body.data.status).toBe('PUBLISHED');
  });

  it('4. ADMIN can view technical metadata & retention-archive an expired material, but receives 403 Forbidden on content download', async () => {
    // Admin views metadata list (technicalSupportOnly = true)
    const adminListRes = await request(app)
      .get('/api/v1/materials?page=1&limit=20')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminListRes.status).toBe(200);
    expect(adminListRes.body.meta.technicalSupportOnly).toBe(true);
    expect(adminListRes.body.data[0].technicalSupportOnly).toBe(true);
    expect(adminListRes.body.data[0].description).toBeUndefined();

    // Admin CANNOT download file content (403 Forbidden)
    const adminDlRes = await request(app)
      .get(`/api/v1/materials/${seededPublishedCs301Id}/versions/${seededPublishedCs301VersionId}/download`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminDlRes.status).toBe(403);

    // Create an expired retention material as facultyCse on CS302
    const expiredUpRes = await request(app)
      .post('/api/v1/materials')
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .field('courseOfferingId', cs302OfferingId)
      .field('title', 'CS302 Expired Retention Material')
      .field('retentionUntil', '2025-01-01T00:00:00.000Z')
      .attach('file', Buffer.from('expired retention test', 'utf8'), {
        filename: 'expired_cs302.txt',
        contentType: 'text/plain',
      });
    expect(expiredUpRes.status).toBe(201);
    const expiredId = expiredUpRes.body.data.id as string;
    createdMaterialIds.push(expiredId);

    // Admin CAN archive the expired material via technical retention action
    const archiveRes = await request(app)
      .post(`/api/v1/materials/${expiredId}/archive`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ retentionAction: true, reason: 'Retention window elapsed' });
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.data.status).toBe('ARCHIVED');
    expect(archiveRes.body.data.archivedAt).toBeTruthy();

    // Admin CANNOT retention-archive a non-expired material without explicit retentionAction+reason
    const activeUpRes = await request(app)
      .post('/api/v1/materials')
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .field('courseOfferingId', cs302OfferingId)
      .field('title', 'CS302 Active Retention Material')
      .field('retentionUntil', '2029-12-31T00:00:00.000Z')
      .attach('file', Buffer.from('active retention test', 'utf8'), {
        filename: 'active_cs302.txt',
        contentType: 'text/plain',
      });
    expect(activeUpRes.status).toBe(201);
    const activeId = activeUpRes.body.data.id as string;
    createdMaterialIds.push(activeId);

    const blockedArchiveRes = await request(app)
      .post(`/api/v1/materials/${activeId}/archive`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({});
    expect(blockedArchiveRes.status).toBe(403);
  });

  it('blocks Dean uploads and rejects obsolete draft filters and private upload requests', async () => {
    const dean = await loginAs('dean.acad@nitt.edu');
    const upload = (user: LoginState, publish: string) => request(app).post('/api/v1/materials')
      .set('Authorization','Bearer '+user.token).field('courseOfferingId',cs302OfferingId)
      .field('title','Unpublished privacy regression').field('publish',publish)
      .attach('file',Buffer.from('Test notes'),{filename:'notes.txt',contentType:'text/plain'});
    await upload(dean,'true').expect(403);
    await upload(facultyCse,'false').expect(400);
    await request(app).get('/api/v1/materials?status=DRAFT')
      .set('Authorization', 'Bearer ' + facultyCse.token).expect(400);
    await request(app).post('/api/v1/materials')
      .set('Authorization', 'Bearer ' + facultyCse.token)
      .field('courseOfferingId', cs302OfferingId)
      .field('title', 'Unpublished privacy regression')
      .field('status', 'DRAFT')
      .attach('file', Buffer.from('Test notes'), { filename: 'notes.txt', contentType: 'text/plain' })
      .expect(400);
    expect(await prisma.learningMaterial.count({where:{courseOfferingId:cs302OfferingId,title:'Unpublished privacy regression'}})).toBe(0);
  });

  it('5. Uploading a new version increments versionNumber (1 -> 2), records checksumSha256, writes audit_logs, and download writes material_access_logs', async () => {
    const v1Content = Buffer.from('Version 1 lecture notes', 'utf8');
    const v2Content = Buffer.from('Version 2 updated lecture notes with diagrams', 'utf8');
    const expectedV2Sha = crypto.createHash('sha256').update(v2Content).digest('hex');

    const upRes = await request(app)
      .post('/api/v1/materials')
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .field('courseOfferingId', cs302OfferingId)
      .field('title', 'CS302 Versioning Verification Notes')
      .attach('file', v1Content, {
        filename: 'cs302_v1.txt',
        contentType: 'text/plain',
      });
    expect(upRes.status).toBe(201);
    const materialId = upRes.body.data.id as string;
    createdMaterialIds.push(materialId);
    expect(upRes.body.data.versions[0].versionNumber).toBe(1);

    expect(upRes.body.data.status).toBe('PUBLISHED');
    expect(upRes.body.data.publishedAt).toBeTruthy();
    const list = await request(app).get('/api/v1/materials')
      .query({courseOfferingId: cs302OfferingId, search: 'CS302 Versioning Verification Notes'})
      .set('Authorization', 'Bearer '+studentCse.token).expect(200);
    expect(list.body.data).toContainEqual(expect.objectContaining({id:materialId, status:'PUBLISHED'}));
    const download = await request(app)
      .get('/api/v1/materials/'+materialId+'/versions/'+upRes.body.data.versions[0].id+'/download')
      .set('Authorization', 'Bearer '+studentCse.token).expect(200);
    expect(download.text).toBe(v1Content.toString());

    // Upload v2
    const v2Res = await request(app)
      .post(`/api/v1/materials/${materialId}/versions`)
      .set('Authorization', `Bearer ${facultyCse.token}`)
      .field('changeNotes', 'Added B+ tree indexing examples')
      .attach('file', v2Content, {
        filename: 'cs302_v2.txt',
        contentType: 'text/plain',
      });
    expect(v2Res.status).toBe(201);
    expect(v2Res.body.data.versionNumber).toBe(2);
    expect(v2Res.body.data.checksumSha256).toBe(expectedV2Sha);
    const v2Id = v2Res.body.data.id as string;

    // Verify audit_logs entry for version upload
    const auditEntry = await prisma.auditLog.findFirst({
      where: {
        actorId: facultyCse.userId,
        action: 'UPLOAD_MATERIAL_VERSION',
        entityId: v2Id,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(auditEntry).not.toBeNull();
    expect((auditEntry?.newValue as { versionNumber?: number })?.versionNumber).toBe(2);

    // Download v2 as enrolled student & verify material_access_logs
    const dlRes = await request(app)
      .get(`/api/v1/materials/${materialId}/versions/${v2Id}/download`)
      .set('Authorization', `Bearer ${studentCse.token}`);
    expect(dlRes.status).toBe(200);

    const accessLog = await prisma.materialAccessLog.findFirst({
      where: {
        versionId: v2Id,
        userId: studentCse.userId,
        action: 'DOWNLOAD',
      },
      orderBy: { accessedAt: 'desc' },
    });
    expect(accessLog).not.toBeNull();
  });
});
