import type { Prisma } from '@prisma/client';

// Local projections of the agreed responsibilities. The final column names and
// transport are pending. Do not point this adapter at a production database.
type Store = Pick<Prisma.TransactionClient,
  'studentProfile'|'facultyProfile'|'enrolment'|'timetableEntry'|'phdScholarCommittee'>;

export function campusRecords(store: Store) {
  return {
    common: {
      enrolledOfferings: (studentId:string) => store.enrolment.findMany({
        where:{studentId,isActive:true},select:{courseOfferingId:true}
      }),
      projectStudents: (departmentIds?:string[]) => store.studentProfile.findMany({
        where:{departmentId:departmentIds ? {in:departmentIds} : undefined,programme:{level:{in:['UG','PG']}},user:{isActive:true}},
        orderBy:{rollNumber:'asc'},
        include:{user:{select:{id:true,fullName:true,email:true}},
          department:{select:{id:true,code:true,name:true}},programme:{select:{id:true,code:true,name:true}}}
      })
    },
    timetable: {
      entries: store.timetableEntry,
    },
    doctoral: {
      publishedRecords: (scope: Prisma.StudentProfileWhereInput) => store.studentProfile.findMany({
        where: { AND: [scope, { programme: { level: 'PHD' }, user: { isActive: true } }] },
        orderBy: { rollNumber: 'asc' },
        select: {
          id: true, userId: true, rollNumber: true, admissionYear: true,
          phdMode: true, provisionalRegDate: true, researchArea: true,
          user: { select: { id: true, fullName: true, email: true } },
          department: { select: { id: true, code: true, name: true } },
          programme: { select: { id: true, name: true, code: true, level: true, durationYears: true } },
          doctoralPanel: { select: { constitutedAt: true } },
          phdCommittees: {
            orderBy: { committeeRole: 'asc' },
            select: { id: true, committeeRole: true, facultyId: true,
              faculty: { select: { id: true, designation: true, user: { select: { fullName: true } } } }
            }
          }
        }
      })
    }
  };
}
