import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import request from 'supertest';
import {app} from '../src/app.js';
import {env} from '../src/config/env.js';
import {prisma} from '../src/lib/prisma.js';

async function verify(){
  const url = new URL(env.DATABASE_URL);
  assert(env.NODE_ENV==='test' && ['localhost','127.0.0.1'].includes(url.hostname)
    && url.searchParams.get('schema')?.startsWith('departments_qa_'), 'Use a disposable local departments_qa_ schema');
  const api=request(app);
  let logins=0;
  async function login(email:string){
    const r=await api.post('/api/v1/auth/login').send({email,password:'Nitt@2026'});
    assert.equal(r.status,200,email);
    logins++;
    return async (path:string,status=200)=>{
      const response=await api.get('/api/v1/'+path).set('Authorization','Bearer '+r.body.data.accessToken);
      assert.equal(response.status,status,email+' '+path+' '+response.status);
      return response.body.data ?? response.text;
    };
  }
  const dean=await login('dean.acad@nitt.edu');
  const codes='CL CE CSE EE ECE ICE MECH MME PROD ARCH'.split(' ');
  const report=await dean('reports/administrative');
  const catalogue=await dean('materials/contexts');
  const assessments=await dean('assessments/courses-context');
  for(const code of codes){
    const prefix=code.toLowerCase();
    const cse=code==='CSE';
    const departmentId=(await prisma.department.findUniqueOrThrow({where:{code}})).id;
    assert(report.departments.some((d:{code:string})=>d.code===code),code+' report');
    const offerings=await prisma.courseOffering.findMany({where:{course:{departmentId},section:'B',batchLabel:code+' 2025'},
      include:{learningMaterials:{include:{versions:true}},facultyAssignments:{include:{faculty:true}}}});
    assert.equal(offerings.length,4);
    const ids=offerings.map(o=>o.id);
    const schedule=await dean('timetables/published?departmentId='+departmentId);
    assert.equal(schedule.entries.filter((e:{courseOfferingId:string})=>ids.includes(e.courseOfferingId)).length,8);
    const hod=await login('hod.'+prefix+'@nitt.edu');
    const scoped=await hod('materials/contexts');
    for(const ctx of [catalogue,assessments,scoped]){
      for(const id of ids) assert(ctx.offerings.some((o:{id:string})=>o.id===id),code+' offering missing');
    }
    for(let i=1;i<=3;i++){
      const n=i+Number(cse);
      const email='faculty'+(n===1?'':n)+'.'+prefix+'@nitt.edu';
      const get=await login(email);
      const faculty=await prisma.facultyProfile.findFirstOrThrow({where:{user:{email}}});
      const taught=offerings.filter(o=>o.facultyAssignments.some(a=>a.facultyId===faculty.id)).map(o=>o.id);
      assert(taught.length);
      assert.deepEqual((await get('materials/contexts')).uploadableOfferingIds.sort(),taught.sort());
      assert.equal((await get('timetables/published')).entries.length,2*taught.length);
    }
    for(let i=1;i<=(cse?5:6);i++){
      const n=i+Number(cse);
      const email=(i===6?'phd':'student'+(n===1?'':n))+'.'+prefix+'@nitt.edu';
      const get=await login(email);
      await get('dashboard/summary');
      const materials=await get('materials');
      const classes=await get('timetables/published');
      const marks=await get('assessments/my-marks');
      const expected=await prisma.enrolment.findMany({where:{student:{user:{email}}}});
      const enrolled=expected.map(e=>e.courseOfferingId).sort();
      assert.equal(enrolled.length,i===6?1:4);
      assert(enrolled.every(id=>ids.includes(id)));
      assert.deepEqual(materials.map((m:{courseOfferingId:string})=>m.courseOfferingId).sort(),enrolled);
      assert.deepEqual(classes.entries.map((e:{courseOfferingId:string})=>e.courseOfferingId).sort(),[...enrolled,...enrolled].sort());
      assert.deepEqual(marks.courses.map((m:{courseOffering:{id:string}})=>m.courseOffering.id).sort(),enrolled);
      for(const course of marks.courses){
        assert.equal(course.components.find((c:{name:string})=>c.name==='Cycle Test 1').mark.status,'PUBLISHED');
        assert.equal(course.components.find((c:{name:string})=>c.name==='Cycle Test 2').mark,null);
      }
      if(i===1) for(const o of offerings){
        const m=o.learningMaterials[0], v=m.versions[0];
        const body=await get('materials/'+m.id+'/versions/'+v.id+'/download');
        assert.equal(createHash('sha256').update(body).digest('hex'),v.checksumSha256);
      }
    }
    console.log(code,'passed');
  }
  for(const account of ['admin','registrar.demo','director.demo','faculty.cse','student.cse','phd.cse','phd2.cse']){
    await login(account+'@nitt.edu');
  }
  console.log(logins,'logins verified');
}
verify().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>prisma.$disconnect());
