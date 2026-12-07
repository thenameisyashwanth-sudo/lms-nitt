import bcrypt from 'bcrypt';
import crypto from 'crypto';
import fs from 'fs';
import {
  AuditScope,
  ChangeRequestStatus,
  CorrectionStatus,
  MarkStatus,
  MaterialStatus,
  PhdEvaluationOutcome,
  PhdEvaluationType,
  PrismaClient,
  ProgrammeLevel,
  ProjectReviewStatus,
  RoleCode,
  ScopeType,
  TimetableStatus,
} from '@prisma/client';
import {
  ensureMaterialsStorageDir,
  resolveStoredMaterialPath,
} from '../src/lib/materialStorage.js';
import { PERMISSIONS, ROLE_METADATA, ROLE_PERMISSIONS_MAP } from '../src/rbac/permissions.js';
import { recomputeDraftConflicts } from '../src/services/timetableConflict.service.js';

const prisma = new PrismaClient();

async function ensureRoleAssignment(
  userId: string,
  roleId: string,
  scopeType: ScopeType,
  scopeId: string | null
) {
  const existing = await prisma.userRoleAssignment.findFirst({
    where: {
      userId,
      roleId,
      scopeType,
      scopeId,
      isActive: true,
      revokedAt: null,
    },
  });
  if (!existing) {
    await prisma.userRoleAssignment.create({
      data: {
        userId,
        roleId,
        scopeType,
        scopeId,
      },
    });
  }
}

export async function runSeed() {
  console.log('[Seed] Seeding NIT Trichy permissions & roles...');

  // 1. Seed Permissions
  const permissionMap = new Map<string, string>();
  for (const perm of PERMISSIONS) {
    const record = await prisma.permission.upsert({
      where: { code: perm.code },
      create: {
        code: perm.code,
        module: perm.module,
        description: perm.description,
      },
      update: {
        module: perm.module,
        description: perm.description,
      },
    });
    permissionMap.set(record.code, record.id);
  }

  // 2. Seed Roles & RolePermissions
  const roleMap = new Map<RoleCode, string>();
  for (const roleCode of Object.values(RoleCode)) {
    const meta = ROLE_METADATA[roleCode];
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      create: {
        code: roleCode,
        name: meta.name,
        description: meta.description,
      },
      update: {
        name: meta.name,
        description: meta.description,
      },
    });
    roleMap.set(roleCode, role.id);

    const permCodes = ROLE_PERMISSIONS_MAP[roleCode];
    for (const permCode of permCodes) {
      const permId = permissionMap.get(permCode);
      if (!permId) continue;
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: permId,
          },
        },
        create: {
          roleId: role.id,
          permissionId: permId,
        },
        update: {},
      });
    }
  }

  // 3. Seed Departments (CSE, ECE, MECH)
  console.log('[Seed] Seeding Departments, Programmes, Courses, and Rooms...');
  const cseDept = await prisma.department.upsert({
    where: { code: 'CSE' },
    create: { code: 'CSE', name: 'Computer Science and Engineering', isActive: true },
    update: { name: 'Computer Science and Engineering', isActive: true },
  });

  const eceDept = await prisma.department.upsert({
    where: { code: 'ECE' },
    create: { code: 'ECE', name: 'Electronics and Communication Engineering', isActive: true },
    update: { name: 'Electronics and Communication Engineering', isActive: true },
  });

  const mechDept = await prisma.department.upsert({
    where: { code: 'MECH' },
    create: { code: 'MECH', name: 'Mechanical Engineering', isActive: true },
    update: { name: 'Mechanical Engineering', isActive: true },
  });

  // 4. Seed Programmes
  const btechCse = await prisma.programme.upsert({
    where: { code: 'BTECH-CSE' },
    create: {
      code: 'BTECH-CSE',
      name: 'B.Tech. Computer Science and Engineering',
      level: ProgrammeLevel.UG,
      durationYears: 4,
      departmentId: cseDept.id,
    },
    update: {
      name: 'B.Tech. Computer Science and Engineering',
      level: ProgrammeLevel.UG,
      durationYears: 4,
      departmentId: cseDept.id,
    },
  });

  await prisma.programme.upsert({
    where: { code: 'MTECH-CSE' },
    create: {
      code: 'MTECH-CSE',
      name: 'M.Tech. Computer Science and Engineering',
      level: ProgrammeLevel.PG,
      durationYears: 2,
      departmentId: cseDept.id,
    },
    update: {
      name: 'M.Tech. Computer Science and Engineering',
      level: ProgrammeLevel.PG,
      durationYears: 2,
      departmentId: cseDept.id,
    },
  });

  const phdCse = await prisma.programme.upsert({
    where: { code: 'PHD-CSE' },
    create: {
      code: 'PHD-CSE',
      name: 'Ph.D. Computer Science and Engineering',
      level: ProgrammeLevel.PHD,
      durationYears: 5,
      departmentId: cseDept.id,
    },
    update: {
      name: 'Ph.D. Computer Science and Engineering',
      level: ProgrammeLevel.PHD,
      durationYears: 5,
      departmentId: cseDept.id,
    },
  });

  await prisma.programme.upsert({
    where: { code: 'BTECH-ECE' },
    create: {
      code: 'BTECH-ECE',
      name: 'B.Tech. Electronics and Communication Engineering',
      level: ProgrammeLevel.UG,
      durationYears: 4,
      departmentId: eceDept.id,
    },
    update: {
      name: 'B.Tech. Electronics and Communication Engineering',
      level: ProgrammeLevel.UG,
      durationYears: 4,
      departmentId: eceDept.id,
    },
  });

  // 5. Academic Year & Active Semester
  const academicYear = await prisma.academicYear.upsert({
    where: { label: '2026-27' },
    create: {
      label: '2026-27',
      startDate: new Date('2026-07-15T00:00:00.000Z'),
      endDate: new Date('2027-05-31T23:59:59.000Z'),
      isCurrent: true,
    },
    update: {
      isCurrent: true,
    },
  });

  const odd2026 = await prisma.semester.upsert({
    where: {
      academicYearId_name: {
        academicYearId: academicYear.id,
        name: 'Odd 2026',
      },
    },
    create: {
      academicYearId: academicYear.id,
      name: 'Odd 2026',
      termNumber: 1,
      startDate: new Date('2026-07-20T00:00:00.000Z'),
      endDate: new Date('2026-12-10T23:59:59.000Z'),
      isActive: true,
    },
    update: {
      isActive: true,
    },
  });

  // 6. Courses
  const cs301 = await prisma.course.upsert({
    where: { code: 'CS301' },
    create: {
      code: 'CS301',
      title: 'Operating Systems',
      credits: 4,
      departmentId: cseDept.id,
    },
    update: { title: 'Operating Systems', credits: 4, departmentId: cseDept.id },
  });

  const cs302 = await prisma.course.upsert({
    where: { code: 'CS302' },
    create: {
      code: 'CS302',
      title: 'Database Systems',
      credits: 4,
      departmentId: cseDept.id,
    },
    update: { title: 'Database Systems', credits: 4, departmentId: cseDept.id },
  });

  const cs303 = await prisma.course.upsert({
    where: { code: 'CS303' },
    create: {
      code: 'CS303',
      title: 'Computer Networks',
      credits: 3,
      departmentId: cseDept.id,
    },
    update: { title: 'Computer Networks', credits: 3, departmentId: cseDept.id },
  });

  const ec301 = await prisma.course.upsert({
    where: { code: 'EC301' },
    create: {
      code: 'EC301',
      title: 'Digital Signal Processing',
      credits: 4,
      departmentId: eceDept.id,
    },
    update: { title: 'Digital Signal Processing', credits: 4, departmentId: eceDept.id },
  });

  const me301 = await prisma.course.upsert({
    where: { code: 'ME301' },
    create: {
      code: 'ME301',
      title: 'Thermodynamics',
      credits: 3,
      departmentId: mechDept.id,
    },
    update: { title: 'Thermodynamics', credits: 3, departmentId: mechDept.id },
  });

  // 7. Course Offerings
  const cs301Offering = await prisma.courseOffering.upsert({
    where: {
      courseId_semesterId_section: {
        courseId: cs301.id,
        semesterId: odd2026.id,
        section: 'A',
      },
    },
    create: {
      courseId: cs301.id,
      semesterId: odd2026.id,
      section: 'A',
      batchLabel: 'B.Tech CSE Sem V',
    },
    update: { batchLabel: 'B.Tech CSE Sem V' },
  });

  const cs302Offering = await prisma.courseOffering.upsert({
    where: {
      courseId_semesterId_section: {
        courseId: cs302.id,
        semesterId: odd2026.id,
        section: 'A',
      },
    },
    create: {
      courseId: cs302.id,
      semesterId: odd2026.id,
      section: 'A',
      batchLabel: 'B.Tech CSE Sem V',
    },
    update: { batchLabel: 'B.Tech CSE Sem V' },
  });

  const cs303Offering = await prisma.courseOffering.upsert({
    where: {
      courseId_semesterId_section: {
        courseId: cs303.id,
        semesterId: odd2026.id,
        section: 'A',
      },
    },
    create: {
      courseId: cs303.id,
      semesterId: odd2026.id,
      section: 'A',
      batchLabel: 'M.Tech CSE Sem I',
    },
    update: { batchLabel: 'M.Tech CSE Sem I' },
  });

  await prisma.courseOffering.upsert({
    where: {
      courseId_semesterId_section: {
        courseId: ec301.id,
        semesterId: odd2026.id,
        section: 'A',
      },
    },
    create: {
      courseId: ec301.id,
      semesterId: odd2026.id,
      section: 'A',
      batchLabel: 'B.Tech ECE Sem V',
    },
    update: { batchLabel: 'B.Tech ECE Sem V' },
  });

  await prisma.courseOffering.upsert({
    where: {
      courseId_semesterId_section: {
        courseId: me301.id,
        semesterId: odd2026.id,
        section: 'A',
      },
    },
    create: {
      courseId: me301.id,
      semesterId: odd2026.id,
      section: 'A',
      batchLabel: 'B.Tech MECH Sem V',
    },
    update: { batchLabel: 'B.Tech MECH Sem V' },
  });

  // 8. Rooms
  const rooms = [
    { code: 'ORION-G1', building: 'Orion Academic Complex', capacity: 120 },
    { code: 'LHC-101', building: 'Lecture Hall Complex', capacity: 90 },
    { code: 'LHC-102', building: 'Lecture Hall Complex', capacity: 90 },
  ];
  for (const room of rooms) {
    await prisma.room.upsert({
      where: { code: room.code },
      create: room,
      update: { building: room.building, capacity: room.capacity },
    });
  }

  // 9. Demo Accounts (password: Nitt@2026)
  console.log('[Seed] Seeding NIT Trichy demo accounts...');
  const passwordHash = await bcrypt.hash('Nitt@2026', 12);

  // 9.1 Admin
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@nitt.edu' },
    create: {
      email: 'admin@nitt.edu',
      passwordHash,
      fullName: 'Dr. Ramesh Kannan',
      phone: '+91-431-2503001',
      isActive: true,
    },
    update: { passwordHash, fullName: 'Dr. Ramesh Kannan', isActive: true },
  });
  await ensureRoleAssignment(
    adminUser.id,
    roleMap.get(RoleCode.ADMIN)!,
    ScopeType.INSTITUTE,
    null
  );

  // 9.2 Dean Academics
  const deanUser = await prisma.user.upsert({
    where: { email: 'dean.acad@nitt.edu' },
    create: {
      email: 'dean.acad@nitt.edu',
      passwordHash,
      fullName: 'Prof. Lakshmi Narayanan',
      phone: '+91-431-2503002',
      isActive: true,
      facultyProfile: {
        create: {
          employeeCode: 'NITT-FAC-002',
          designation: 'Professor & Dean (Academic)',
          departmentId: cseDept.id,
        },
      },
    },
    update: { passwordHash, isActive: true },
  });
  await ensureRoleAssignment(
    deanUser.id,
    roleMap.get(RoleCode.DEAN_ACADEMICS)!,
    ScopeType.INSTITUTE,
    null
  );

  // 9.3 HoD CSE (Dual-hatted: HOD CSE + FACULTY CS301 + PHD_COMMITTEE for phd.cse@nitt.edu)
  const hodUser = await prisma.user.upsert({
    where: { email: 'hod.cse@nitt.edu' },
    create: {
      email: 'hod.cse@nitt.edu',
      passwordHash,
      fullName: 'Dr. S. Nickolas',
      phone: '+91-431-2503201',
      isActive: true,
    },
    update: { passwordHash, isActive: true },
  });
  const hodFaculty = await prisma.facultyProfile.upsert({
    where: { userId: hodUser.id },
    create: {
      userId: hodUser.id,
      employeeCode: 'NITT-CSE-101',
      designation: 'Professor & Head of Department',
      departmentId: cseDept.id,
    },
    update: { departmentId: cseDept.id },
  });

  // 9.4 Faculty CSE (assigned to CS302 + PHD_COMMITTEE)
  const facultyUser = await prisma.user.upsert({
    where: { email: 'faculty.cse@nitt.edu' },
    create: {
      email: 'faculty.cse@nitt.edu',
      passwordHash,
      fullName: 'Dr. M. Brindha',
      phone: '+91-431-2503208',
      isActive: true,
    },
    update: { passwordHash, isActive: true },
  });
  const cseFaculty = await prisma.facultyProfile.upsert({
    where: { userId: facultyUser.id },
    create: {
      userId: facultyUser.id,
      employeeCode: 'NITT-CSE-108',
      designation: 'Associate Professor',
      departmentId: cseDept.id,
    },
    update: { departmentId: cseDept.id },
  });

  // 9.5 Student CSE (enrolled in CS301 & CS302)
  const studentUser = await prisma.user.upsert({
    where: { email: 'student.cse@nitt.edu' },
    create: {
      email: 'student.cse@nitt.edu',
      passwordHash,
      fullName: 'Aravindh Subramanian',
      phone: '+91-9840011223',
      isActive: true,
    },
    update: { passwordHash, isActive: true },
  });
  const ugStudent = await prisma.studentProfile.upsert({
    where: { userId: studentUser.id },
    create: {
      userId: studentUser.id,
      rollNumber: '106124001',
      departmentId: cseDept.id,
      programmeId: btechCse.id,
      admissionYear: 2024,
      currentSemester: 5,
      section: 'A',
    },
    update: { departmentId: cseDept.id, programmeId: btechCse.id },
  });

  // 9.6 Ph.D. Scholar CSE
  const phdUser = await prisma.user.upsert({
    where: { email: 'phd.cse@nitt.edu' },
    create: {
      email: 'phd.cse@nitt.edu',
      passwordHash,
      fullName: 'Karthikeyan Venkataraman',
      phone: '+91-9840099887',
      isActive: true,
    },
    update: { passwordHash, isActive: true },
  });
  const phdStudent = await prisma.studentProfile.upsert({
    where: { userId: phdUser.id },
    create: {
      userId: phdUser.id,
      rollNumber: '406125003',
      departmentId: cseDept.id,
      programmeId: phdCse.id,
      admissionYear: 2025,
      currentSemester: 1,
      section: 'A',
    },
    update: { departmentId: cseDept.id, programmeId: phdCse.id },
  });

  // Assign Scoped Roles
  // HoD CSE: HOD (DEPARTMENT CSE) + FACULTY (COURSE_OFFERING CS301) + FACULTY (PHD_COMMITTEE phd.cse)
  await ensureRoleAssignment(
    hodUser.id,
    roleMap.get(RoleCode.HOD)!,
    ScopeType.DEPARTMENT,
    cseDept.id
  );
  await ensureRoleAssignment(
    hodUser.id,
    roleMap.get(RoleCode.FACULTY)!,
    ScopeType.COURSE_OFFERING,
    cs301Offering.id
  );
  await ensureRoleAssignment(
    hodUser.id,
    roleMap.get(RoleCode.FACULTY)!,
    ScopeType.PHD_COMMITTEE,
    phdStudent.id
  );

  // Faculty CSE: FACULTY (COURSE_OFFERING CS302) + FACULTY (PHD_COMMITTEE phd.cse)
  await ensureRoleAssignment(
    facultyUser.id,
    roleMap.get(RoleCode.FACULTY)!,
    ScopeType.COURSE_OFFERING,
    cs302Offering.id
  );
  await ensureRoleAssignment(
    facultyUser.id,
    roleMap.get(RoleCode.FACULTY)!,
    ScopeType.PHD_COMMITTEE,
    phdStudent.id
  );

  // Students
  await ensureRoleAssignment(
    studentUser.id,
    roleMap.get(RoleCode.STUDENT)!,
    ScopeType.DEPARTMENT,
    cseDept.id
  );
  await ensureRoleAssignment(
    phdUser.id,
    roleMap.get(RoleCode.STUDENT)!,
    ScopeType.DEPARTMENT,
    cseDept.id
  );

  // Faculty Course Assignments
  await prisma.facultyCourseAssignment.upsert({
    where: {
      facultyId_courseOfferingId: {
        facultyId: hodFaculty.id,
        courseOfferingId: cs301Offering.id,
      },
    },
    create: {
      facultyId: hodFaculty.id,
      courseOfferingId: cs301Offering.id,
      isPrimary: true,
    },
    update: { isPrimary: true },
  });

  await prisma.facultyCourseAssignment.upsert({
    where: {
      facultyId_courseOfferingId: {
        facultyId: cseFaculty.id,
        courseOfferingId: cs302Offering.id,
      },
    },
    create: {
      facultyId: cseFaculty.id,
      courseOfferingId: cs302Offering.id,
      isPrimary: true,
    },
    update: { isPrimary: true },
  });

  // Student Enrolments (CS301 and CS302)
  await prisma.enrolment.upsert({
    where: {
      studentId_courseOfferingId: {
        studentId: ugStudent.id,
        courseOfferingId: cs301Offering.id,
      },
    },
    create: {
      studentId: ugStudent.id,
      courseOfferingId: cs301Offering.id,
      isActive: true,
    },
    update: { isActive: true },
  });

  await prisma.enrolment.upsert({
    where: {
      studentId_courseOfferingId: {
        studentId: ugStudent.id,
        courseOfferingId: cs302Offering.id,
      },
    },
    create: {
      studentId: ugStudent.id,
      courseOfferingId: cs302Offering.id,
      isActive: true,
    },
    update: { isActive: true },
  });

  // Ph.D. Scholar Committee & Initial Milestone
  await prisma.phdScholarCommittee.upsert({
    where: {
      studentId_facultyId: {
        studentId: phdStudent.id,
        facultyId: hodFaculty.id,
      },
    },
    create: {
      studentId: phdStudent.id,
      facultyId: hodFaculty.id,
      committeeRole: 'CHAIR',
    },
    update: { committeeRole: 'CHAIR' },
  });

  await prisma.phdScholarCommittee.upsert({
    where: {
      studentId_facultyId: {
        studentId: phdStudent.id,
        facultyId: cseFaculty.id,
      },
    },
    create: {
      studentId: phdStudent.id,
      facultyId: cseFaculty.id,
      committeeRole: 'MEMBER',
    },
    update: { committeeRole: 'MEMBER' },
  });

  await prisma.phdEvaluation.upsert({
    where: {
      studentId_evaluationType: {
        studentId: phdStudent.id,
        evaluationType: PhdEvaluationType.FIRST_SEMESTER,
      },
    },
    create: {
      studentId: phdStudent.id,
      evaluationType: PhdEvaluationType.FIRST_SEMESTER,
      outcome: PhdEvaluationOutcome.PENDING,
    },
    update: {},
  });

  // 10. Default LMS Settings
  console.log('[Seed] Seeding default LMS settings...');
  await prisma.lmsSetting.upsert({
    where: { key: 'hod_timetable_proposal_enabled' },
    create: {
      key: 'hod_timetable_proposal_enabled',
      value: true,
      description: 'Allow Heads of Department to propose draft timetables for their department.',
      updatedById: adminUser.id,
    },
    update: {},
  });

  await prisma.lmsSetting.upsert({
    where: { key: 'max_material_upload_mb' },
    create: {
      key: 'max_material_upload_mb',
      value: 25,
      description: 'Maximum file upload size (in MB) for course learning materials.',
      updatedById: adminUser.id,
    },
    update: {},
  });

  await prisma.lmsSetting.upsert({
    where: { key: 'default_material_retention_days' },
    create: {
      key: 'default_material_retention_days',
      value: 365,
      description: 'Default retention period (in days) for archived course materials.',
      updatedById: adminUser.id,
    },
    update: {},
  });

  await prisma.lmsSetting.upsert({
    where: { key: 'academic_notice_banner' },
    create: {
      key: 'academic_notice_banner',
      value: '',
      description: 'Optional campus-wide notice banner shown at the top of the portal dashboard.',
      updatedById: adminUser.id,
    },
    update: {},
  });

  // Seed initial baseline audit log entries if empty
  const existingLogs = await prisma.auditLog.count();
  if (existingLogs === 0) {
    await prisma.auditLog.createMany({
      data: [
        {
          actorId: adminUser.id,
          action: 'SYSTEM_BOOTSTRAP',
          module: 'ADMINISTRATION',
          auditScope: AuditScope.SYSTEM,
          entityType: 'LmsSetting',
          entityId: 'hod_timetable_proposal_enabled',
          newValue: { hod_timetable_proposal_enabled: true, max_material_upload_mb: 25 },
          ipAddress: '127.0.0.1',
          userAgent: 'prisma-seed',
        },
        {
          actorId: deanUser.id,
          action: 'ACTIVATE_SEMESTER',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.ACADEMIC_WORKFLOW,
          entityType: 'Semester',
          entityId: odd2026.id,
          newValue: { academicYear: '2026-27', semester: 'Odd 2026', isActive: true },
          ipAddress: '127.0.0.1',
          userAgent: 'prisma-seed',
        },
        {
          actorId: hodUser.id,
          action: 'INITIALIZE_DEPARTMENT_OFFERING',
          module: 'ACADEMIC_DATA',
          auditScope: AuditScope.DEPARTMENT,
          departmentId: cseDept.id,
          entityType: 'CourseOffering',
          entityId: cs301Offering.id,
          newValue: { course: 'CS301', section: 'A', semester: 'Odd 2026' },
          ipAddress: '127.0.0.1',
          userAgent: 'prisma-seed',
        },
      ],
    });
  }

  // 11. Sample Learning Materials (Module 3)
  console.log('[Seed] Seeding NIT Trichy sample learning materials...');
  ensureMaterialsStorageDir();

  const buildMinimalPdf = (heading: string, bodyLine: string): Buffer => {
    const escapedHeading = heading.replace(/[()\\]/g, '');
    const escapedBody = bodyLine.replace(/[()\\]/g, '');
    const stream = `BT /F1 16 Tf 50 740 Td (${escapedHeading}) Tj 0 -28 Td /F1 11 Tf (${escapedBody}) Tj ET`;
    const pdf = [
      '%PDF-1.4',
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
      `4 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj`,
      '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
      'xref',
      '0 6',
      '0000000000 65535 f ',
      'trailer << /Size 6 /Root 1 0 R >>',
      'startxref',
      '0',
      '%%EOF',
    ].join('\n');
    return Buffer.from(pdf, 'utf8');
  };

  async function ensureSeedMaterial(params: {
    courseOfferingId: string;
    title: string;
    description: string;
    category: string;
    status: MaterialStatus;
    createdById: string;
    publishedAt: Date | null;
    retentionUntil: Date | null;
    versions: Array<{
      versionNumber: number;
      fileName: string;
      mimeType: string;
      content: Buffer;
      changeNotes: string;
      uploadedById: string;
    }>;
  }) {
    let material = await prisma.learningMaterial.findFirst({
      where: {
        courseOfferingId: params.courseOfferingId,
        title: params.title,
      },
      include: { versions: true },
    });

    if (!material) {
      material = await prisma.learningMaterial.create({
        data: {
          courseOfferingId: params.courseOfferingId,
          title: params.title,
          description: params.description,
          category: params.category,
          status: params.status,
          createdById: params.createdById,
          publishedAt: params.publishedAt,
          retentionUntil: params.retentionUntil,
        },
        include: { versions: true },
      });
    } else {
      material = await prisma.learningMaterial.update({
        where: { id: material.id },
        data: {
          status: params.status,
          publishedAt: params.publishedAt,
          archivedAt: null,
        },
        include: { versions: true },
      });
    }

    for (const v of params.versions) {
      const existingVersion = material.versions.find((ev) => ev.versionNumber === v.versionNumber);
      if (existingVersion) {
        const diskPath = resolveStoredMaterialPath(existingVersion.storageKey);
        if (!fs.existsSync(diskPath)) {
          fs.writeFileSync(diskPath, v.content);
        }
        continue;
      }

      const ext = v.fileName.slice(v.fileName.lastIndexOf('.')).toLowerCase();
      const storageKey = `${crypto.randomUUID()}${ext}`;
      const checksumSha256 = crypto.createHash('sha256').update(v.content).digest('hex');
      fs.writeFileSync(resolveStoredMaterialPath(storageKey), v.content);

      await prisma.materialVersion.create({
        data: {
          materialId: material.id,
          versionNumber: v.versionNumber,
          fileName: v.fileName,
          mimeType: v.mimeType,
          fileSizeBytes: v.content.length,
          storageKey,
          checksumSha256,
          changeNotes: v.changeNotes,
          uploadedById: v.uploadedById,
        },
      });
    }
  }

  await ensureSeedMaterial({
    courseOfferingId: cs301Offering.id,
    title: 'Unit 1: Process Scheduling & Synchronization',
    description:
      'Lecture notes covering CPU scheduling algorithms (FCFS, SJF, RR, MLFQ) and classical synchronization problems.',
    category: 'LECTURE_NOTES',
    status: MaterialStatus.PUBLISHED,
    createdById: hodUser.id,
    publishedAt: new Date('2026-08-05T09:30:00.000Z'),
    retentionUntil: new Date('2027-06-30T23:59:59.000Z'),
    versions: [
      {
        versionNumber: 1,
        fileName: 'CS301_Unit1_Scheduling_v1.pdf',
        mimeType: 'application/pdf',
        content: buildMinimalPdf(
          'CS301 Operating Systems - Unit 1 (v1)',
          'NIT Tiruchirappalli | Process Scheduling: FCFS, SJF, Priority, and Round Robin.'
        ),
        changeNotes: 'Initial lecture notes upload for Unit 1.',
        uploadedById: hodUser.id,
      },
      {
        versionNumber: 2,
        fileName: 'CS301_Unit1_Scheduling_Synchronization_v2.pdf',
        mimeType: 'application/pdf',
        content: buildMinimalPdf(
          'CS301 Operating Systems - Unit 1 (v2)',
          'Added Semaphores, Monitors, Producer-Consumer, and Readers-Writers proofs.'
        ),
        changeNotes: 'Added synchronization primitives, deadlock notes, and tutorial problems.',
        uploadedById: hodUser.id,
      },
    ],
  });

  await ensureSeedMaterial({
    courseOfferingId: cs301Offering.id,
    title: 'Lab 1: POSIX Threads & Semaphores',
    description:
      'Hands-on laboratory sheet for multithreaded C programming using pthreads and POSIX semaphores.',
    category: 'LAB_MANUAL',
    status: MaterialStatus.DRAFT,
    createdById: hodUser.id,
    publishedAt: null,
    retentionUntil: new Date('2027-06-30T23:59:59.000Z'),
    versions: [
      {
        versionNumber: 1,
        fileName: 'CS301_Lab1_POSIX_Threads.txt',
        mimeType: 'text/plain',
        content: Buffer.from(
          [
            'NIT TIRUCHIRAPPALLI - DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING',
            'CS301 Operating Systems Lab 1: POSIX Threads & Semaphores',
            '',
            'Exercise 1: Create N worker threads using pthread_create and join with pthread_join.',
            'Exercise 2: Implement a bounded-buffer producer-consumer queue using sem_wait/sem_post.',
            'Exercise 3: Measure turnaround time across thread pool sizes (2, 4, 8).',
          ].join('\n'),
          'utf8'
        ),
        changeNotes: 'Draft lab manual prepared for Odd 2026 review.',
        uploadedById: hodUser.id,
      },
    ],
  });

  await ensureSeedMaterial({
    courseOfferingId: cs302Offering.id,
    title: 'Relational Algebra & Normalization Slides',
    description:
      'Classroom presentation on relational algebra operators, functional dependencies, 3NF, and BCNF.',
    category: 'SLIDES',
    status: MaterialStatus.PUBLISHED,
    createdById: facultyUser.id,
    publishedAt: new Date('2026-08-12T10:15:00.000Z'),
    retentionUntil: new Date('2027-06-30T23:59:59.000Z'),
    versions: [
      {
        versionNumber: 1,
        fileName: 'CS302_Relational_Algebra_Normalization.pdf',
        mimeType: 'application/pdf',
        content: buildMinimalPdf(
          'CS302 Database Systems - Relational Algebra & Normalization',
          'NIT Tiruchirappalli | Selection, Projection, Join, Functional Dependencies & BCNF.'
        ),
        changeNotes: 'Published classroom slides for Week 3.',
        uploadedById: facultyUser.id,
      },
    ],
  });

  // 12. Sample Timetables & Conflict Demo (Module 4)
  console.log('[Seed] Seeding NIT Trichy timetables & conflict scenario...');
  const orionG1 = await prisma.room.findUniqueOrThrow({ where: { code: 'ORION-G1' } });
  const lhc101 = await prisma.room.findUniqueOrThrow({ where: { code: 'LHC-101' } });
  const lhc102 = await prisma.room.findUniqueOrThrow({ where: { code: 'LHC-102' } });

  let publishedCseDraft = await prisma.timetableDraft.findFirst({
    where: {
      semesterId: odd2026.id,
      departmentId: cseDept.id,
      versionNumber: 1,
    },
    include: { entries: true },
  });

  if (!publishedCseDraft) {
    publishedCseDraft = await prisma.timetableDraft.create({
      data: {
        semesterId: odd2026.id,
        departmentId: cseDept.id,
        title: 'CSE Odd 2026 Official Timetable',
        versionNumber: 1,
        isDepartmentProposal: true,
        status: TimetableStatus.PUBLISHED,
        createdById: deanUser.id,
        submittedAt: new Date('2026-07-16T10:00:00.000Z'),
        approvedById: hodUser.id,
        approvedAt: new Date('2026-07-17T11:30:00.000Z'),
        approvalNote: 'Verified faculty availability and Orion/LHC classroom allocation.',
        publishedById: deanUser.id,
        publishedAt: new Date('2026-07-18T09:00:00.000Z'),
        entries: {
          create: [
            {
              courseOfferingId: cs301Offering.id,
              facultyId: hodFaculty.id,
              roomId: orionG1.id,
              dayOfWeek: 1,
              startTime: '08:30',
              endTime: '09:20',
              slotLabel: 'Slot A',
            },
            {
              courseOfferingId: cs302Offering.id,
              facultyId: cseFaculty.id,
              roomId: lhc101.id,
              dayOfWeek: 1,
              startTime: '09:20',
              endTime: '10:10',
              slotLabel: 'Slot B',
            },
            {
              courseOfferingId: cs301Offering.id,
              facultyId: hodFaculty.id,
              roomId: orionG1.id,
              dayOfWeek: 2,
              startTime: '10:30',
              endTime: '11:20',
              slotLabel: 'Slot C',
            },
            {
              courseOfferingId: cs302Offering.id,
              facultyId: cseFaculty.id,
              roomId: lhc101.id,
              dayOfWeek: 2,
              startTime: '11:20',
              endTime: '12:10',
              slotLabel: 'Slot D',
            },
            {
              courseOfferingId: cs302Offering.id,
              facultyId: cseFaculty.id,
              roomId: lhc101.id,
              dayOfWeek: 3,
              startTime: '08:30',
              endTime: '09:20',
              slotLabel: 'Slot A',
            },
            {
              courseOfferingId: cs301Offering.id,
              facultyId: hodFaculty.id,
              roomId: orionG1.id,
              dayOfWeek: 3,
              startTime: '10:30',
              endTime: '11:20',
              slotLabel: 'Slot C',
            },
            {
              courseOfferingId: cs301Offering.id,
              facultyId: hodFaculty.id,
              roomId: orionG1.id,
              dayOfWeek: 4,
              startTime: '11:20',
              endTime: '12:10',
              slotLabel: 'Slot D',
            },
            {
              courseOfferingId: cs302Offering.id,
              facultyId: cseFaculty.id,
              roomId: lhc101.id,
              dayOfWeek: 4,
              startTime: '13:30',
              endTime: '14:20',
              slotLabel: 'Slot E',
            },
            {
              courseOfferingId: cs301Offering.id,
              facultyId: hodFaculty.id,
              roomId: orionG1.id,
              dayOfWeek: 5,
              startTime: '09:20',
              endTime: '10:10',
              slotLabel: 'Slot B',
            },
            {
              courseOfferingId: cs302Offering.id,
              facultyId: cseFaculty.id,
              roomId: lhc101.id,
              dayOfWeek: 5,
              startTime: '14:20',
              endTime: '15:10',
              slotLabel: 'Slot F',
            },
          ],
        },
      },
      include: { entries: true },
    });
  }

  let draftRevisionV2 = await prisma.timetableDraft.findFirst({
    where: {
      semesterId: odd2026.id,
      departmentId: cseDept.id,
      versionNumber: 2,
    },
  });

  if (!draftRevisionV2) {
    draftRevisionV2 = await prisma.timetableDraft.create({
      data: {
        semesterId: odd2026.id,
        departmentId: cseDept.id,
        title: 'CSE Odd 2026 Revision (Tutorial & PG Addendum)',
        versionNumber: 2,
        isDepartmentProposal: true,
        status: TimetableStatus.DRAFT,
        createdById: hodUser.id,
        entries: {
          create: [
            {
              courseOfferingId: cs301Offering.id,
              facultyId: hodFaculty.id,
              roomId: orionG1.id,
              dayOfWeek: 2,
              startTime: '09:20',
              endTime: '10:10',
              slotLabel: 'Slot B',
            },
            {
              courseOfferingId: cs303Offering.id,
              facultyId: cseFaculty.id,
              roomId: orionG1.id,
              dayOfWeek: 2,
              startTime: '09:20',
              endTime: '10:10',
              slotLabel: 'Slot B',
            },
            {
              courseOfferingId: cs303Offering.id,
              facultyId: cseFaculty.id,
              roomId: lhc102.id,
              dayOfWeek: 4,
              startTime: '15:20',
              endTime: '16:10',
              slotLabel: 'Slot G',
            },
          ],
        },
      },
    });
    await recomputeDraftConflicts(draftRevisionV2.id);
  }

  const existingChangeReq = await prisma.timetableChangeRequest.findFirst({
    where: {
      draftId: publishedCseDraft.id,
      requestedById: facultyUser.id,
    },
  });

  if (!existingChangeReq) {
    await prisma.timetableChangeRequest.create({
      data: {
        draftId: publishedCseDraft.id,
        requestedById: facultyUser.id,
        reason: 'Request to shift Friday 14:20 CS302 lecture to morning Slot C due to lab batch overlap.',
        proposedDetails: 'Move CS302 Friday 14:20–15:10 (LHC-101) to Friday 10:30–11:20 (LHC-101).',
        status: ChangeRequestStatus.PENDING,
      },
    });
  }

  // 13. Semester Assessments, Marks & Correction Workflow (Module 5A)
  console.log('[Seed] Seeding NIT Trichy assessment config, components & marks...');
  await prisma.assessmentConfig.upsert({
    where: {
      semesterId_programmeId: {
        semesterId: odd2026.id,
        programmeId: btechCse.id,
      },
    },
    create: {
      semesterId: odd2026.id,
      programmeId: btechCse.id,
      name: 'B.Tech. CSE Standard Evaluation Policy (Odd 2026)',
      rulesJson: {
        maxWeightageSum: 100,
        passThreshold: 35,
        lockPolicy: 'Lock component before HoD approval; post-publish changes require formal correction workflow.',
        components: [
          { name: 'Cycle Test 1', weightage: 20 },
          { name: 'Cycle Test 2', weightage: 20 },
          { name: 'Assignment / Quiz', weightage: 10 },
          { name: 'End Semester Examination', weightage: 50 },
        ],
      },
      createdById: deanUser.id,
    },
    update: {},
  });

  // CS301 — Cycle Test 1 (Locked + Published 17.5/20 + Correction Request)
  const cs301Ct1 = await prisma.assessmentComponent.upsert({
    where: {
      courseOfferingId_name: {
        courseOfferingId: cs301Offering.id,
        name: 'Cycle Test 1',
      },
    },
    create: {
      courseOfferingId: cs301Offering.id,
      name: 'Cycle Test 1',
      maxMarks: 20,
      weightage: 20,
      isLocked: true,
      lockedAt: new Date('2026-09-02T14:00:00.000Z'),
      createdById: hodUser.id,
    },
    update: {
      maxMarks: 20,
      weightage: 20,
      isLocked: true,
    },
  });

  const cs301Ct1Mark = await prisma.studentMark.upsert({
    where: {
      componentId_studentId: {
        componentId: cs301Ct1.id,
        studentId: ugStudent.id,
      },
    },
    create: {
      componentId: cs301Ct1.id,
      studentId: ugStudent.id,
      marksObtained: 17.5,
      isAbsent: false,
      status: MarkStatus.PUBLISHED,
      enteredById: hodUser.id,
      approvedById: hodUser.id,
      approvedAt: new Date('2026-09-03T10:00:00.000Z'),
      publishedById: deanUser.id,
      publishedAt: new Date('2026-09-04T09:00:00.000Z'),
    },
    update: {
      marksObtained: 17.5,
      isAbsent: false,
      status: MarkStatus.PUBLISHED,
    },
  });

  const existingCorrection = await prisma.markCorrectionRequest.findFirst({
    where: {
      studentMarkId: cs301Ct1Mark.id,
      requestedById: studentUser.id,
    },
  });
  if (!existingCorrection) {
    await prisma.markCorrectionRequest.create({
      data: {
        studentMarkId: cs301Ct1Mark.id,
        requestedById: studentUser.id,
        previousMarks: 17.5,
        requestedMarks: 18.5,
        reason: 'Question 3(b) was awarded 3/4 marks, but total on cover sheet summed as 17.5 instead of 18.5.',
        status: CorrectionStatus.REQUESTED,
      },
    });
  } else {
    await prisma.markCorrectionRequest.update({
      where: { id: existingCorrection.id },
      data: {
        previousMarks: 17.5,
        requestedMarks: 18.5,
        status: CorrectionStatus.REQUESTED,
        hodReviewedById: null,
        hodReviewNote: null,
        hodReviewedAt: null,
        deanDecidedById: null,
        deanDecisionNote: null,
        decidedAt: null,
      },
    });
  }

  // CS301 — Cycle Test 2 (Unlocked + DRAFT 16/20)
  const cs301Ct2 = await prisma.assessmentComponent.upsert({
    where: {
      courseOfferingId_name: {
        courseOfferingId: cs301Offering.id,
        name: 'Cycle Test 2',
      },
    },
    create: {
      courseOfferingId: cs301Offering.id,
      name: 'Cycle Test 2',
      maxMarks: 20,
      weightage: 20,
      isLocked: false,
      createdById: hodUser.id,
    },
    update: {
      maxMarks: 20,
      weightage: 20,
      isLocked: false,
      lockedAt: null,
    },
  });

  await prisma.studentMark.upsert({
    where: {
      componentId_studentId: {
        componentId: cs301Ct2.id,
        studentId: ugStudent.id,
      },
    },
    create: {
      componentId: cs301Ct2.id,
      studentId: ugStudent.id,
      marksObtained: 16,
      isAbsent: false,
      status: MarkStatus.DRAFT,
      enteredById: hodUser.id,
    },
    update: {
      marksObtained: 16,
      isAbsent: false,
      status: MarkStatus.DRAFT,
      approvedById: null,
      approvedAt: null,
      publishedById: null,
      publishedAt: null,
    },
  });

  // CS302 — Cycle Test 1 (Unlocked + DRAFT)
  const cs302Ct1 = await prisma.assessmentComponent.upsert({
    where: {
      courseOfferingId_name: {
        courseOfferingId: cs302Offering.id,
        name: 'Cycle Test 1',
      },
    },
    create: {
      courseOfferingId: cs302Offering.id,
      name: 'Cycle Test 1',
      maxMarks: 20,
      weightage: 20,
      isLocked: false,
      createdById: facultyUser.id,
    },
    update: {
      maxMarks: 20,
      weightage: 20,
      isLocked: false,
      lockedAt: null,
    },
  });

  await prisma.studentMark.upsert({
    where: {
      componentId_studentId: {
        componentId: cs302Ct1.id,
        studentId: ugStudent.id,
      },
    },
    create: {
      componentId: cs302Ct1.id,
      studentId: ugStudent.id,
      marksObtained: 15,
      isAbsent: false,
      status: MarkStatus.DRAFT,
      enteredById: facultyUser.id,
    },
    update: {
      marksObtained: 15,
      isAbsent: false,
      status: MarkStatus.DRAFT,
      approvedById: null,
      approvedAt: null,
      publishedById: null,
      publishedAt: null,
    },
  });

  // 14. Project Reviews & Ph.D. Evaluations (Module 5B)
  console.log('[Seed] Seeding NIT Trichy project reviews & Ph.D. evaluations...');

  let raftProject = await prisma.project.findFirst({
    where: {
      studentId: ugStudent.id,
      title: 'Distributed Raft Consensus Visualizer',
    },
    include: { reviews: true },
  });

  if (!raftProject) {
    raftProject = await prisma.project.create({
      data: {
        title: 'Distributed Raft Consensus Visualizer',
        studentId: ugStudent.id,
        supervisorId: cseFaculty.id,
        panelUserIds: [hodUser.id, facultyUser.id],
        academicTerm: 'Odd 2026',
      },
      include: { reviews: true },
    });
  } else {
    raftProject = await prisma.project.update({
      where: { id: raftProject.id },
      data: {
        supervisorId: cseFaculty.id,
        panelUserIds: [hodUser.id, facultyUser.id],
        academicTerm: 'Odd 2026',
      },
      include: { reviews: true },
    });
  }

  await prisma.projectReview.upsert({
    where: {
      projectId_reviewNumber: {
        projectId: raftProject.id,
        reviewNumber: 1,
      },
    },
    create: {
      projectId: raftProject.id,
      reviewNumber: 1,
      scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
      venue: 'CSE Seminar Hall',
      marks: 44,
      remarks: 'Strong architecture and clean prototype.',
      status: ProjectReviewStatus.PUBLISHED,
      scheduledById: hodUser.id,
      gradedById: facultyUser.id,
      gradedAt: new Date('2026-09-10T12:00:00.000Z'),
    },
    update: {
      marks: 44,
      remarks: 'Strong architecture and clean prototype.',
      status: ProjectReviewStatus.PUBLISHED,
      gradedById: facultyUser.id,
    },
  });

  await prisma.projectReview.upsert({
    where: {
      projectId_reviewNumber: {
        projectId: raftProject.id,
        reviewNumber: 2,
      },
    },
    create: {
      projectId: raftProject.id,
      reviewNumber: 2,
      scheduledAt: new Date('2026-11-18T14:30:00.000Z'),
      venue: 'CSE Seminar Hall',
      status: ProjectReviewStatus.SCHEDULED,
      scheduledById: hodUser.id,
    },
    update: {
      venue: 'CSE Seminar Hall',
      status: ProjectReviewStatus.SCHEDULED,
      marks: null,
      remarks: null,
      gradedById: null,
      gradedAt: null,
    },
  });

  // Update phd.cse@nitt.edu evaluations (FIRST_SEMESTER PASS published, COMPREHENSIVE_VIVA PENDING)
  await prisma.phdEvaluation.upsert({
    where: {
      studentId_evaluationType: {
        studentId: phdStudent.id,
        evaluationType: PhdEvaluationType.FIRST_SEMESTER,
      },
    },
    create: {
      studentId: phdStudent.id,
      evaluationType: PhdEvaluationType.FIRST_SEMESTER,
      outcome: PhdEvaluationOutcome.PASS,
      remarks: 'Completed coursework and literature survey satisfactorily.',
      evaluationDate: new Date('2026-08-25T10:00:00.000Z'),
      recordedById: hodUser.id,
      isPublished: true,
    },
    update: {
      outcome: PhdEvaluationOutcome.PASS,
      remarks: 'Completed coursework and literature survey satisfactorily.',
      evaluationDate: new Date('2026-08-25T10:00:00.000Z'),
      recordedById: hodUser.id,
      isPublished: true,
    },
  });

  await prisma.phdEvaluation.upsert({
    where: {
      studentId_evaluationType: {
        studentId: phdStudent.id,
        evaluationType: PhdEvaluationType.COMPREHENSIVE_VIVA,
      },
    },
    create: {
      studentId: phdStudent.id,
      evaluationType: PhdEvaluationType.COMPREHENSIVE_VIVA,
      outcome: PhdEvaluationOutcome.PENDING,
      isPublished: false,
    },
    update: {
      outcome: PhdEvaluationOutcome.PENDING,
      remarks: null,
      evaluationDate: null,
      recordedById: null,
      isPublished: false,
    },
  });

  // Second Ph.D. CSE Scholar (phd2.cse@nitt.edu) — Committee has ONLY faculty.cse@nitt.edu (NOT hod.cse@nitt.edu)
  const phd2User = await prisma.user.upsert({
    where: { email: 'phd2.cse@nitt.edu' },
    create: {
      email: 'phd2.cse@nitt.edu',
      passwordHash,
      fullName: 'Ananya Krishnan',
      phone: '+91-9840077665',
      isActive: true,
    },
    update: {
      passwordHash,
      fullName: 'Ananya Krishnan',
      isActive: true,
    },
  });

  const phd2Student = await prisma.studentProfile.upsert({
    where: { userId: phd2User.id },
    create: {
      userId: phd2User.id,
      rollNumber: '406125004',
      departmentId: cseDept.id,
      programmeId: phdCse.id,
      admissionYear: 2025,
      currentSemester: 1,
      section: 'A',
    },
    update: {
      rollNumber: '406125004',
      departmentId: cseDept.id,
      programmeId: phdCse.id,
    },
  });

  await ensureRoleAssignment(
    phd2User.id,
    roleMap.get(RoleCode.STUDENT)!,
    ScopeType.DEPARTMENT,
    cseDept.id
  );
  await ensureRoleAssignment(
    facultyUser.id,
    roleMap.get(RoleCode.FACULTY)!,
    ScopeType.PHD_COMMITTEE,
    phd2Student.id
  );

  // Ensure ONLY cseFaculty is on phd2Student's committee (remove hodFaculty if ever added)
  await prisma.phdScholarCommittee.deleteMany({
    where: {
      studentId: phd2Student.id,
      facultyId: { not: cseFaculty.id },
    },
  });

  await prisma.phdScholarCommittee.upsert({
    where: {
      studentId_facultyId: {
        studentId: phd2Student.id,
        facultyId: cseFaculty.id,
      },
    },
    create: {
      studentId: phd2Student.id,
      facultyId: cseFaculty.id,
      committeeRole: 'GUIDE',
    },
    update: { committeeRole: 'GUIDE' },
  });

  await prisma.phdEvaluation.upsert({
    where: {
      studentId_evaluationType: {
        studentId: phd2Student.id,
        evaluationType: PhdEvaluationType.FIRST_SEMESTER,
      },
    },
    create: {
      studentId: phd2Student.id,
      evaluationType: PhdEvaluationType.FIRST_SEMESTER,
      outcome: PhdEvaluationOutcome.PENDING,
      isPublished: false,
    },
    update: {},
  });

  // 15. Initial Notifications (Module 6)
  console.log('[Seed] Seeding initial portal notifications...');
  const seedNotifications = [
    {
      userId: studentUser.id,
      title: 'CS301 Lecture Notes Updated (v2)',
      message: 'Dr. S. Nickolas published Unit 1: Process Scheduling & Synchronization (v2).',
      module: 'LEARNING_MATERIALS',
      entityType: 'LearningMaterial',
    },
    {
      userId: studentUser.id,
      title: 'CS301 Cycle Test 1 Marks Published',
      message: 'Your Cycle Test 1 marks (17.5 / 20) are now available in Assessments & Marks.',
      module: 'ASSESSMENT',
      entityType: 'AssessmentComponent',
    },
    {
      userId: studentUser.id,
      title: 'Project Review 2 Scheduled',
      message: 'Distributed Raft Consensus Visualizer Review 2 is scheduled at CSE Seminar Hall.',
      module: 'ASSESSMENT',
      entityType: 'ProjectReview',
    },
    {
      userId: hodUser.id,
      title: 'Mark Correction Request Pending Review',
      message: 'Aravindh Subramanian (106124001) requested a correction for CS301 Cycle Test 1.',
      module: 'ASSESSMENT',
      entityType: 'MarkCorrectionRequest',
    },
    {
      userId: hodUser.id,
      title: 'Timetable Revision Draft Requires Attention',
      message: 'CSE Odd 2026 Revision (v2) has 1 room clash awaiting resolution before submission.',
      module: 'TIMETABLE',
      entityType: 'TimetableDraft',
    },
    {
      userId: deanUser.id,
      title: 'Timetable Change Request Submitted',
      message: 'Dr. M. Brindha submitted a slot adjustment request for CSE Odd 2026 Timetable.',
      module: 'TIMETABLE',
      entityType: 'TimetableChangeRequest',
    },
    {
      userId: deanUser.id,
      title: 'Odd 2026 Academic Policies Active',
      message: 'Institute assessment policies and CSE published schedules are active for Odd 2026.',
      module: 'ASSESSMENT',
      entityType: 'AssessmentConfig',
    },
  ];

  for (const n of seedNotifications) {
    const exists = await prisma.notification.findFirst({
      where: { userId: n.userId, title: n.title },
    });
    if (!exists) {
      await prisma.notification.create({ data: n });
    }
  }

  console.log('[Seed] NIT Trichy LMS Phase 1–6 seed completed successfully.');
}

// Run when invoked directly via `tsx prisma/seed.ts`
const isDirectExecution = process.argv[1]?.endsWith('seed.ts');
if (isDirectExecution) {
  runSeed()
    .catch((err) => {
      console.error('[Seed] Failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
