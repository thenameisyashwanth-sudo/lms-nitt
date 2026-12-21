import assert from 'node:assert/strict';
import { seedCommittees } from './demo-committees.js';
import { createHash, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import bcrypt from 'bcrypt';
import { env } from '../src/config/env.js';
import { prisma } from '../src/lib/prisma.js';
import { ensureMaterialsStorageDir, resolveStoredMaterialPath, removeStoredMaterialQuietly } from '../src/lib/materialStorage.js';
import { recomputeDraftConflicts } from '../src/services/timetableConflict.service.js';

const departments = [
  'CL CLPC12 CLPC13 CLPC14 CLPC15',
  'CE CEPC11 CEPC12 CEPC13 CEPC14',
  'CSE CSPC31 CSPC32 CSPC33 CSPC34',
  'EE EEPC11 EEPC12 EEPC13 EEPC14',
  'ECE ECPC10 ECPC12 ECPC13 ECPC14',
  'ICE ICPC12 ICPC13 ICPC14 ICPC15',
  'MECH MEPC11 MEPC12 MEPC14 MEPC15',
  'MME MTPC12 MTPC13 MTPC14 MTPC16',
  'PROD PRPC11 PRPC12 PRPC13 PRPC14',
  'ARCH AR203 AR211 AR213 AR205',
];
const topics = [
  ['conduction and convection', 'laminar and turbulent flow', 'enthalpy and entropy', 'batch and continuous processes'],
  ['concrete curing methods', 'pumps and turbines', 'levelling errors', 'tension and compression'],
  ['lexical and dynamic scope', 'stacks and queues', 'combinational and sequential logic', 'cache and main memory'],
  ['impulse response', 'transformer losses', 'diode characteristics', 'binary adders'],
  ['signal sampling', 'wave propagation', 'carrier mobility', 'flip-flops'],
  ['amplifier gain', 'frequency response', 'sensor calibration', 'logic gates'],
  ['energy balances', 'AC and DC circuits', 'stress and strain', 'flow through pipes'],
  ['grain boundaries', 'bending stress', 'diffusion', 'composite reinforcement'],
  ['weld defects', 'phase diagrams', 'pump efficiency', 'tool wear'],
  ['Romanesque and Gothic arches', 'circulation in public buildings', 'scale models', 'beam reactions'],
];
const names = 'Meera Nikhil Divya Arun Kavya Aditya Priya Vivek Isha Rohan'.split(' ');
const surnames = 'Menon Kumar Rao Nair Das Iyer Singh Rajan Sharma Roy'.split(' ');
const times = ['08:30 09:20', '09:20 10:10', '10:30 11:20', '11:20 12:10'];
const files: string[] = [];

async function seed() {
  assert(['development','test'].includes(env.NODE_ENV) &&
    ['localhost','127.0.0.1','[::1]'].includes(new URL(env.DATABASE_URL).hostname),
    'Only local development/test databases are supported');
  ensureMaterialsStorageDir();
  const passwordHash = await bcrypt.hash('Nitt@2026', 12);
  const now = new Date();
  await prisma.$transaction(async tx => {
    const semesterId = (await tx.semester.findFirstOrThrow({where:{name:'Odd 2026',isActive:true}})).id;
    const dean = await tx.user.findUniqueOrThrow({where:{email:'dean.acad@nitt.edu'}});
    const roles = Object.fromEntries((await tx.role.findMany()).map(r => [r.code,r.id]));
    for (const [index,row] of departments.entries()) {
      const [code,...codes] = row.split(' ');
      const dept = await tx.department.findUniqueOrThrow({where:{code,isActive:true}});
      const departmentId = dept.id;
      const action = 'SEED_DEPARTMENT_DEMO';
      // Sample registration for the synthetic 2025 intake only.
      const registration = {
        provisionalRegDate: new Date('2025-08-01T00:00:00Z'),
        phdMode: 'PART_TIME', researchStage: 'COURSEWORK',
      };
      if (await tx.auditLog.findFirst({where:{action,departmentId,entityId:semesterId}})) {
        if (code !== 'CSE') await tx.studentProfile.updateMany({
          where: {
            departmentId, admissionYear: 2025, programme: { code: 'DEMO-PHD-' + code },
            user: { email: 'phd.' + code.toLowerCase() + '@nitt.edu' },
            rollNumber: '49' + String(index).padStart(2, '0') + '25006',
            provisionalRegDate: null, phdMode: null, researchStage: null,
          },
          data: registration,
        });
        console.log(code, 'already seeded');
        continue;
      }
      const programmeId = (await tx.programme.findUniqueOrThrow({where:{
        code:(code==='ARCH'?'BARCH-':'BTECH-')+code,departmentId,
      }})).id;
      const cse = code==='CSE';
      const email = (prefix:string, i=1) => prefix+(i===1?'':i)+'.'+code.toLowerCase()+'@nitt.edu';
      const user = (address:string,i:number) => ({
        email:address,passwordHash,fullName:names[(i+index)%10]+' '+surnames[index],
      });
      const role = (name:string) => ({create:{roleId:roles[name],scopeType:'DEPARTMENT' as const,scopeId:departmentId}});
      const staff = (i:number) => ({create:{departmentId,employeeCode:'DEMO-'+code+'-'+i,
        designation:i?'Assistant Professor':'Professor'}});
      const hod = cse ? await tx.user.findUniqueOrThrow({where:{email:email('hod')}})
        : await tx.user.create({data:{...user(email('hod'),0),facultyProfile:staff(0),roleAssignments:role('HOD')}});
      const teachers = [];
      for (let i=1;i<=3;i++) {
        const teacher = await tx.user.create({data:{
          ...user(email('faculty',i+Number(cse)),i),facultyProfile:staff(i),
        },include:{facultyProfile:true}});
        teachers.push({userId:teacher.id,facultyId:teacher.facultyProfile!.id});
      }
      const students = [];
      for (let i=1;i<=(cse?5:6);i++) {
        const phd = i===6;
        const programme = phd ? await tx.programme.create({data:{
          code:'DEMO-PHD-'+code,name:'Ph.D. in '+dept.name+' (Demo)',level:'PHD',durationYears:5,departmentId,
        }}) : null;
        const student = await tx.user.create({data:{
          ...user(phd?email('phd'):email('student',i+Number(cse)),i+3),
          roleAssignments:role('STUDENT'),
          studentProfile:{create:{departmentId,programmeId:programme?.id??programmeId,admissionYear:2025,
            rollNumber:(phd?'49':'19')+String(index).padStart(2,'0')+'2500'+i,
            currentSemester:3,section:'B',researchArea:phd?topics[index][0]:null,
            ...(phd ? registration : {})}},
        },include:{studentProfile:true}});
        const studentId=student.studentProfile!.id;
        students.push(studentId);
        if(phd) {
          const {facultyId,userId}=teachers[0];
          await tx.phdScholarCommittee.create({data:{studentId,facultyId,committeeRole:'GUIDE'}});
          await tx.userRoleAssignment.create({data:{userId,roleId:roles.FACULTY,scopeType:'PHD_COMMITTEE',scopeId:studentId}});
        }
      }
      const room = await tx.room.create({data:{code:code+'-D101',building:dept.name+' (Demo)',capacity:60}});
      const draft = cse ? await tx.timetableDraft.findFirstOrThrow({where:{
        departmentId,semesterId,status:'PUBLISHED',title:'CSE Odd 2026 Official Timetable',
      }}) : await tx.timetableDraft.create({data:{
        departmentId,semesterId,title:code+' Odd 2026 (Demo)',status:'PUBLISHED',
        isDepartmentProposal:true,createdById:hod.id,submittedById:hod.id,approvedById:dean.id,publishedById:hod.id,submittedAt:now,approvedAt:now,publishedAt:now,
      }});
      for(const [j,courseCode] of codes.entries()) {
        const {course} = await tx.programmeCurriculumEntry.findFirstOrThrow({where:{
          programmeId,curriculumYear:2025,recommendedSemester:3,course:{code:courseCode,departmentId,isActive:true},
        },include:{course:true}});
        const {facultyId,userId}=teachers[j%3];
        const enrolled = students.slice(0,j===0?6:5);
        const {id:courseOfferingId}=await tx.courseOffering.create({data:{
          courseId:course.id,semesterId,section:'B',batchLabel:code+' 2025',
          enrolments:{create:enrolled.map(studentId=>({studentId}))},
          facultyAssignments:{create:{facultyId}},
        }});
        await tx.userRoleAssignment.create({data:{userId,roleId:roles.FACULTY,scopeType:'COURSE_OFFERING',scopeId:courseOfferingId}});
        for(const k of [j,j+4]){
          const slot=(k+index)%4;
          const [startTime,endTime]=times[slot].split(' ');
          await tx.timetableEntry.create({data:{draftId:draft.id,courseOfferingId,facultyId,roomId:room.id,
            startTime,endTime,dayOfWeek:k%5+1,slotLabel:'Slot '+'ABCD'[slot]}});
        }
        const topic=topics[index][j];
        const content=Buffer.from([courseCode+' - '+course.title,'Practice exercise (demo)','',
          'Explain '+topic+' in your own words. Include a labelled diagram or worked example.',
          'Describe one practical application and one limitation of your example.',
          'Check your assumptions and cite one reference.'].join('\n'));
        const storageKey=randomUUID()+'.txt';
        writeFileSync(resolveStoredMaterialPath(storageKey),content,{flag:'wx'});
        files.push(storageKey);
        await tx.learningMaterial.create({data:{
          courseOfferingId,title:'Practice exercise on '+topic,category:'ASSIGNMENT',status:'PUBLISHED',
          createdById:userId,publishedAt:now,versions:{create:{
            versionNumber:1,fileName:courseCode+'-practice.txt',mimeType:'text/plain',fileSizeBytes:content.length,
            storageKey,checksumSha256:createHash('sha256').update(content).digest('hex'),uploadedById:userId,
          }},
        }});
        for(const published of [true,false]){
          await tx.assessmentComponent.create({data:{
            courseOfferingId,isInternal:true,name:published?'Cycle Test 1':'Cycle Test 2',maxMarks:20,weightage:20,
            createdById:userId,isLocked:published,lockedAt:published?now:null,
            marks:{create:enrolled.map((studentId,n)=>({
              studentId,enteredById:userId,marksObtained:11+(index+j+n+Number(published))%10,
              status:published?'PUBLISHED' as const:'DRAFT' as const,
              ...(published?{publishedById:userId,publishedAt:now}:{}),
            }))},
          }});
        }
      }
      assert.equal((await recomputeDraftConflicts(draft.id,tx)).length,0,code+' timetable conflicts');
      await tx.auditLog.create({data:{action,departmentId,module:'ACADEMIC_DATA',auditScope:'DEPARTMENT',
        entityType:'Semester',entityId:semesterId,newValue:{courses:codes,section:'B'}}});
      console.log(code,'validated');
    }
    await seedCommittees(tx, departments.map(row => row.split(' ')[0]), passwordHash);
  },{timeout:90000,isolationLevel:'Serializable'}).catch(error=>{
    for (const key of files) removeStoredMaterialQuietly(key);
    throw error;
  });
}

seed().then(()=>console.log('Committed demo database transaction. New materials:',files.length))
  .catch(error=>{console.error(error);process.exitCode=1}).finally(()=>prisma.$disconnect());
