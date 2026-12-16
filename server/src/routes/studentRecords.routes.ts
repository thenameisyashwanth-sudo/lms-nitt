import { Router } from 'express';
import { lstat, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { buildPaginationMeta, sendSuccess } from '../lib/response.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import { env } from '../config/env.js';

const router = Router();
// Only issued PDFs placed by the records office belong here. No HTTP upload path.
const issued = fileURLToPath(new URL('../../storage/issued-marksheets/', import.meta.url));
async function sheets(id: string) {
  const directory = path.join(issued, id);
  try {
    if (!(await lstat(directory)).isDirectory()) return [];
    const files = await readdir(directory, { withFileTypes: true });
    return files.filter(f => f.isFile() && /^semester-([1-9]|1[0-9]|20)\.pdf$/.test(f.name))
      .map(f => Number(f.name.slice(9, -4))).sort((a, b) => b - a);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new AppError(503, 'STORAGE_UNAVAILABLE', 'Issued marksheets are temporarily unavailable.');
  }
}
router.use(authenticate, (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const office = req.auth!.assignments.find(a =>
    (a.roleCode === 'DIRECTOR' || a.roleCode === 'REGISTRAR') &&
    a.scopeType === 'INSTITUTE' && a.permissions.includes('student_records:read'));
  if (!office || (env.NODE_ENV === 'production' && !env.STUDENT_RECORDS_ENABLED)) {
    return next(new AppError(403, 'FORBIDDEN', 'Student records access is restricted.'));
  }
  res.locals.office = office.roleCode;
  next();
});

const codeName = { select: { code: true, name: true } };
const identity = {
  id: true, rollNumber: true, currentSemester: true, admissionYear: true, section: true,
  programme: { select: { code: true, name: true, level: true } }, department: codeName,
  user: { select: { fullName: true, isActive: true, avatarUrl: true } },
} satisfies Prisma.StudentProfileSelect;
const course = { select: { code: true, title: true, credits: true } };
const offering = { select: {
  id: true, section: true, course,
  semester: { select: { name: true, startDate: true, academicYear: { select: { label: true } } } },
} };
const search = z.object({
  query: z.string().trim().min(2).max(100),
  page: z.number().int().min(1).max(10000).default(1),
}).strict();

// Keep personal search terms out of URLs, browser history and audit payloads.
router.post('/search', async (req, res, next) => {
  try {
    const live = env.NODE_ENV !== 'production';
    const { query, page } = (live ? search.extend({query:z.string().trim().min(1).max(100)}) : search).parse(req.body);
    // Prisma contains uses LIKE patterns. Keep punctuation literal in names and roll numbers.
    const match = { contains: query.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
    const subject = { OR: [{ code: match }, { title: match }] };
    const short = live && query.length < 3;
    const prefix = {startsWith:match.contains,mode:match.mode};
    const where: Prisma.StudentProfileWhereInput = { OR: [
      ...(live && /^p(?:h\.?d?\.?)?$/i.test(query) ? [{programme:{level:'PHD' as const}}] : []),
      ...(short ? [
        {rollNumber:prefix},{user:{fullName:prefix}},{user:{email:prefix}},
        {department:{OR:[{code:prefix},{name:prefix}]}},{programme:{code:prefix}},
      ] : [
      { rollNumber: match }, { user: { fullName: match } }, { user: { email: match } },
      { programme: { OR: [{ code: match }, { name: match }] } },
      { department: { OR: [{ code: match }, { name: match }] } },
      { enrolments: { some: { courseOffering: { course: subject } } } },
      { prescribedCourses: { some: { course: subject } } },
      ]),
    ] };
    const limit = 15;
    const [total, rows] = await prisma.$transaction([
      prisma.studentProfile.count({ where }),
      prisma.studentProfile.findMany({ where, select: identity, orderBy: { rollNumber: 'asc' },
        take: limit, skip: (page - 1) * limit }),
    ]);
    await auditLog({ req, action: 'SEARCH_STUDENT_RECORDS', module: 'STUDENT_RECORDS',
      entityType: 'StudentProfile', auditScope: 'SYSTEM', newValue: { office: res.locals.office, page } });
    sendSuccess(res, rows, 200, buildPaginationMeta(page, limit, total));
  } catch (err) { next(err); }
});

// Local demonstration only. A production student-records grant never enables this directory.
const directoryRequest = z.object({
  query: z.string().trim().max(100).default(''),
  group: z.enum(['All', 'Faculty', 'HoDs', 'Offices', 'Departments']).default('All'),
  page: search.shape.page,
}).strict();

router.post('/directory', async (req, res, next) => {
  try {
    if (env.NODE_ENV === 'production' || !req.auth!.assignments.some(a =>
      a.roleCode === 'DIRECTOR' && a.scopeType === 'INSTITUTE' && a.permissions.includes('student_records:read'))) {
      throw new AppError(403, 'FORBIDDEN', 'Directory access is restricted.');
    }
    const {query, group, page} = directoryRequest.parse(req.body);
    const match = { contains: query.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
    const active = { isActive: true, revokedAt: null };
    const faculty = { ...active, role: {code:'FACULTY' as const} };
    const hod = { ...active, role: {code:'HOD' as const} };
    const offices: Prisma.UserRoleAssignmentWhereInput = {
      ...active, scopeType:'INSTITUTE', role:{code:{in:['DEAN_ACADEMICS','REGISTRAR']}},
    };
    const appointment = group === 'Faculty' ? faculty : group === 'HoDs' ? hod :
      group === 'Offices' ? offices : {OR:[faculty, hod, offices]};
    const units = await prisma.department.findMany({
      where:{isActive:true}, orderBy:{code:'asc'},
      select:{id:true,code:true,name:true,_count:{select:{
        students:{where:{user:{isActive:true}}},
        faculty:{where:{user:{isActive:true,roleAssignments:{some:{OR:[faculty,hod]}}}}},
        programmes:{where:{isActive:true}},courses:{where:{isActive:true}},
      }}},
    });
    const term = query.toLowerCase();
    const matching = units.filter(d => (d.code+' '+d.name).toLowerCase().includes(term));
    const where: Prisma.UserWhereInput = {
      isActive:true, roleAssignments:{some:appointment},
      ...(query ? {OR:[
        {fullName:match},{email:match},
        {facultyProfile:{OR:[{designation:match},{employeeCode:match},
          {departmentId:{in:matching.map(d=>d.id)}}]}},
        {roleAssignments:{some:{...active,role:{code:{in:['HOD','FACULTY','DEAN_ACADEMICS','REGISTRAR']},name:match}}}},
        {roleAssignments:{some:{...hod,scopeType:'DEPARTMENT',scopeId:{in:matching.map(d=>d.id)}}}},
      ]} : {}),
    };
    const limit = 12;
    const [total, people] = await prisma.$transaction([
      prisma.user.count({where}),
      prisma.user.findMany({
        where, take:group==='Departments'?0:limit, skip:(page-1)*limit, orderBy:[{fullName:'asc'},{id:'asc'}],
        select:{
          fullName:true,email:true,avatarUrl:true,
          roleAssignments:{where:{OR:[faculty,hod,offices]},select:{
            role:{select:{code:true,name:true}},scopeType:true,scopeId:true,grantedAt:true,
          },orderBy:{grantedAt:'asc'}},
          facultyProfile:{select:{
            employeeCode:true,designation:true,department:codeName,
            courseAssignments:{where:{courseOffering:{semester:{isActive:true}}},select:{
              courseOffering:{select:{course,section:true}},
            }},
            _count:{select:{supervisedProjects:true,phdCommittees:{where:{committeeRole:{in:['GUIDE','CO_GUIDE']}}}}},
          }},
        },
      }),
    ]);
    const staff = people.map(({roleAssignments,...person}) => ({
      ...person,
      appointments:roleAssignments.map(a=>({
        title:a.role.name, since:a.grantedAt,
        department:a.scopeType==='DEPARTMENT'?units.find(d=>d.id===a.scopeId)?.code:null,
      })).filter((a,i,all)=>all.findIndex(b=>b.title===a.title && b.department===a.department)===i),
    }));
    await auditLog({req,action:'SEARCH_INSTITUTE_DIRECTORY',module:'STUDENT_RECORDS',
      entityType:'Directory',auditScope:'SYSTEM',newValue:{group,page}});
    sendSuccess(res,{staff,departments:group==='Departments'||group==='All'
      ? matching.map(({code,name,_count})=>({code,name,counts:_count})) : []},
      200,buildPaginationMeta(page,limit,group==='Departments'?0:total));
  } catch(err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const record = await prisma.studentProfile.findUnique({ where: { id }, select: {
      ...identity, user: { select: { ...identity.user.select, email: true, phone: true } },
      address: { select: { permanentAddress: true, correspondenceAddress: true } },
      enrolments: { orderBy: { enrolledAt: 'desc' }, select: {
        isActive: true, enrolledAt: true, courseOffering: offering,
      } },
      marks: { where: { status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' }, select: {
        id: true, marksObtained: true, isAbsent: true, publishedAt: true,
        component: { select: { name: true, maxMarks: true, weightage: true, courseOffering: offering } },
      } },
      projects: { select: { id: true, title: true, academicTerm: true,
        reviews: { where: { status: 'PUBLISHED' }, orderBy: { reviewNumber: 'asc' },
          select: { reviewNumber: true, marks: true, scheduledAt: true } } } },
      researchArea: true, researchStage: true, provisionalRegDate: true,
      prescribedCourses: { select: { course, status: true, grade: true, isNptel: true } },
      phdEvaluations: { where: { isPublished: true }, select: {
        evaluationType: true, evaluationDate: true, outcome: true } },
      progressReviews: { where: { isPublished: true }, orderBy: { reviewDate: 'desc' },
        select: { id: true, semesterLabel: true, reviewType: true, reviewDate: true, outcome: true } },
    } });
    if (!record) throw new AppError(404, 'NOT_FOUND', 'Student record not found.');
    await auditLog({ req, action: 'VIEW_STUDENT_RECORD', module: 'STUDENT_RECORDS',
      auditScope: 'SYSTEM', entityType: 'StudentProfile', entityId: id, newValue: { office: res.locals.office } });
    sendSuccess(res, { ...record, marksheets: await sheets(id) });
  } catch (err) { next(err); }
});

router.get('/:id/marksheets/:semester', async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const semester = z.coerce.number().int().min(1).max(20).parse(req.params.semester);
    const student = await prisma.studentProfile.findUnique({ where: { id }, select: { id: true } });
    if (!student || !(await sheets(id)).includes(semester)) {
      throw new AppError(404, 'NOT_FOUND', 'No issued marksheet is available.');
    }
    await auditLog({ req, action: 'REQUEST_MARKSHEET', module: 'STUDENT_RECORDS',
      auditScope: 'SYSTEM', entityType: 'StudentProfile', entityId: id,
      newValue: { office: res.locals.office, semester } });
    res.download(path.join(issued, id, 'semester-' + semester + '.pdf'),
      'marksheet-semester-' + semester + '.pdf', { cacheControl: false }, err => {
        if (!err) return;
        if (res.headersSent) return res.destroy();
        const missing = (err as NodeJS.ErrnoException).code === 'ENOENT' || ('status' in err && err.status === 404);
        next(missing ? new AppError(404, 'NOT_FOUND', 'No issued marksheet is available.')
          : new AppError(503, 'STORAGE_UNAVAILABLE', 'Could not retrieve the marksheet.'));
      });
  } catch (err) { next(err); }
});
export default router;
