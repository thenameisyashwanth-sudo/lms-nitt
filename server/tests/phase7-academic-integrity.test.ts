import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { lockCourseOfferingCohort } from '../src/services/enrolmentCohortLock.js';

interface LoginState {
  token: string;
  userId: string;
}

interface TestStudent {
  userId: string;
  profileId: string;
  rollNumber: string;
}

async function loginAs(email: string): Promise<LoginState> {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'Nitt@2026' });
  expect(response.status).toBe(200);
  return { token: response.body.data.accessToken, userId: response.body.data.user.id };
}

async function waitForCohortLockWaiters(expected: number): Promise<boolean> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS "count"
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND wait_event_type = 'Lock'
        AND query ILIKE '%course_offerings%'
    `;
    if (Number(rows[0]?.count ?? 0n) >= expected) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
}

describe('LMS-NITT Phase 7 — enrolment, teaching assignment, and frozen cohort integrity', () => {
  let admin: LoginState;
  let dean: LoginState;
  let hod: LoginState;
  let cseDepartmentId: string;
  let eceDepartmentId: string;
  let cseProgrammeId: string;
  let eceProgrammeId: string;
  let activeSemesterId: string;
  let testCourseId: string;
  let inactiveCourseId: string;
  let inactiveSemesterId: string;
  let inactiveAcademicYearId: string;
  let inactiveProgrammeId: string;
  let inactiveDepartmentId: string;
  let hodFacultyId: string;
  let cseFacultyId: string;
  let roomId: string;
  let facultyRoleId: string;
  let testPrefix: string;
  let offeringSequence = 0;
  let userSequence = 0;

  const offeringIds: string[] = [];
  const userIds: string[] = [];
  const studentProfileIds: string[] = [];
  const componentIds: string[] = [];
  const markIds: string[] = [];
  const correctionRequestIds: string[] = [];
  const facultyAssignmentIds: string[] = [];
  const roleAssignmentIds: string[] = [];
  const draftIds: string[] = [];
  const programmeIds: string[] = [];
  const departmentIds: string[] = [];
  const courseIds: string[] = [];
  let inactiveSemesterIdForCleanup: string | null = null;

  async function createStudent(
    label: string,
    departmentId: string,
    programmeId: string,
    isActive = true
  ): Promise<TestStudent> {
    userSequence += 1;
    const suffix = `${testPrefix}${userSequence}`;
    const rollNumber = `T${suffix}`;
    const user = await prisma.user.create({
      data: {
        email: `test.${suffix}@example.test`,
        passwordHash: 'test-fixture-password-not-used-for-auth',
        fullName: `Test ${label} ${suffix}`,
        isActive,
        studentProfile: {
          create: {
            rollNumber,
            departmentId,
            programmeId,
            admissionYear: 2026,
            currentSemester: 1,
            section: 'A',
          },
        },
      },
      include: { studentProfile: true },
    });
    userIds.push(user.id);
    studentProfileIds.push(user.studentProfile!.id);
    return { userId: user.id, profileId: user.studentProfile!.id, rollNumber };
  }

  async function createOffering(): Promise<string> {
    offeringSequence += 1;
    const offering = await prisma.courseOffering.create({
      data: {
        courseId: testCourseId,
        semesterId: activeSemesterId,
        section: `T${offeringSequence}`,
        batchLabel: `Integrity ${testPrefix}`,
      },
    });
    offeringIds.push(offering.id);
    return offering.id;
  }

  async function assignHodToOffering(courseOfferingId: string): Promise<void> {
    const facultyAssignment = await prisma.facultyCourseAssignment.create({
      data: { facultyId: hodFacultyId, courseOfferingId, isPrimary: true },
    });
    facultyAssignmentIds.push(facultyAssignment.id);
    const roleAssignment = await prisma.userRoleAssignment.create({
      data: {
        userId: hod.userId,
        roleId: facultyRoleId,
        scopeType: 'COURSE_OFFERING',
        scopeId: courseOfferingId,
      },
    });
    roleAssignmentIds.push(roleAssignment.id);
  }

  async function createComponent(courseOfferingId: string, name: string) {
    const component = await prisma.assessmentComponent.create({
      data: {
        courseOfferingId,
        name: `${name} ${testPrefix}`,
        maxMarks: 10,
        weightage: 100,
        createdById: hod.userId,
      },
    });
    componentIds.push(component.id);
    return component;
  }

  async function createDraft(): Promise<string> {
    const latestDraft = await prisma.timetableDraft.aggregate({
      where: { semesterId: activeSemesterId, departmentId: cseDepartmentId },
      _max: { versionNumber: true },
    });
    const draft = await prisma.timetableDraft.create({
      data: {
        semesterId: activeSemesterId,
        departmentId: cseDepartmentId,
        title: `Cross-department faculty test ${testPrefix}`,
        versionNumber: (latestDraft._max.versionNumber ?? 0) + 1,
        createdById: dean.userId,
      },
    });
    draftIds.push(draft.id);
    return draft.id;
  }

  beforeAll(async () => {
    testPrefix = Date.now().toString(36);
    [admin, dean, hod] = await Promise.all([
      loginAs('admin@nitt.edu'),
      loginAs('dean.acad@nitt.edu'),
      loginAs('hod.cse@nitt.edu'),
    ]);

    const [cse, ece, cseProgramme, eceProgramme, semester, hodFaculty, cseFaculty, room, facultyRole] =
      await Promise.all([
        prisma.department.findUniqueOrThrow({ where: { code: 'CSE' } }),
        prisma.department.findUniqueOrThrow({ where: { code: 'ECE' } }),
        prisma.programme.findFirstOrThrow({ where: { code: 'BTECH-CSE', isActive: true } }),
        prisma.programme.findFirstOrThrow({ where: { code: 'BTECH-ECE', isActive: true } }),
        prisma.semester.findFirstOrThrow({ where: { isActive: true } }),
        prisma.facultyProfile.findUniqueOrThrow({ where: { userId: hod.userId } }),
        prisma.facultyProfile.findFirstOrThrow({ where: { user: { email: 'faculty.cse@nitt.edu' } } }),
        prisma.room.findFirstOrThrow(),
        prisma.role.findUniqueOrThrow({ where: { code: 'FACULTY' } }),
      ]);
    cseDepartmentId = cse.id;
    eceDepartmentId = ece.id;
    cseProgrammeId = cseProgramme.id;
    eceProgrammeId = eceProgramme.id;
    activeSemesterId = semester.id;
    hodFacultyId = hodFaculty.id;
    cseFacultyId = cseFaculty.id;
    roomId = room.id;
    facultyRoleId = facultyRole.id;

    const testCourse = await prisma.course.create({
      data: {
        code: `T${testPrefix}`.slice(0, 20),
        title: `Integrity test course ${testPrefix}`,
        credits: 3,
        departmentId: cseDepartmentId,
        isActive: true,
      },
    });
    testCourseId = testCourse.id;
    courseIds.push(testCourse.id);

    const inactiveCourse = await prisma.course.create({
      data: {
        code: `I${testPrefix}`.slice(0, 20),
        title: `Inactive integrity test course ${testPrefix}`,
        credits: 3,
        departmentId: cseDepartmentId,
        isActive: false,
      },
    });
    inactiveCourseId = inactiveCourse.id;
    courseIds.push(inactiveCourse.id);

    const inactiveDepartment = await prisma.department.create({
      data: { code: `ID${testPrefix}`.slice(0, 20), name: `Inactive test dept ${testPrefix}`, isActive: false },
    });
    inactiveDepartmentId = inactiveDepartment.id;
    departmentIds.push(inactiveDepartment.id);

    const inactiveProgramme = await prisma.programme.create({
      data: {
        code: `IP${testPrefix}`.slice(0, 20),
        name: `Inactive test programme ${testPrefix}`,
        level: 'UG',
        durationYears: 4,
        departmentId: eceDepartmentId,
        isActive: false,
      },
    });
    inactiveProgrammeId = inactiveProgramme.id;
    programmeIds.push(inactiveProgramme.id);

    const inactiveAcademicYear = await prisma.academicYear.create({
      data: {
        label: `TEST-${testPrefix}`,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T23:59:59.000Z'),
        isCurrent: false,
      },
    });
    inactiveAcademicYearId = inactiveAcademicYear.id;
    const inactiveSemester = await prisma.semester.create({
      data: {
        academicYearId: inactiveAcademicYear.id,
        name: `Inactive test semester ${testPrefix}`,
        termNumber: 1,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-06-30T23:59:59.000Z'),
        isActive: false,
      },
    });
    inactiveSemesterId = inactiveSemester.id;
    inactiveSemesterIdForCleanup = inactiveSemester.id;
  });

  afterAll(async () => {
    if (correctionRequestIds.length) {
      await prisma.markCorrectionRequest.deleteMany({ where: { id: { in: correctionRequestIds } } });
    }
    if (markIds.length) await prisma.studentMark.deleteMany({ where: { id: { in: markIds } } });
    if (componentIds.length) {
      await prisma.assessmentComponent.deleteMany({ where: { id: { in: componentIds } } });
    }
    if (draftIds.length) await prisma.timetableDraft.deleteMany({ where: { id: { in: draftIds } } });
    if (facultyAssignmentIds.length) {
      await prisma.facultyCourseAssignment.deleteMany({ where: { id: { in: facultyAssignmentIds } } });
    }
    if (roleAssignmentIds.length) {
      await prisma.userRoleAssignment.deleteMany({ where: { id: { in: roleAssignmentIds } } });
    }
    if (offeringIds.length) {
      await prisma.courseOffering.deleteMany({ where: { id: { in: offeringIds } } });
    }
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (programmeIds.length) await prisma.programme.deleteMany({ where: { id: { in: programmeIds } } });
    if (inactiveSemesterIdForCleanup) {
      await prisma.semester.deleteMany({ where: { id: inactiveSemesterIdForCleanup } });
    }
    if (inactiveAcademicYearId) {
      await prisma.academicYear.deleteMany({ where: { id: inactiveAcademicYearId } });
    }
    if (departmentIds.length) await prisma.department.deleteMany({ where: { id: { in: departmentIds } } });
    if (courseIds.length) await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
    await prisma.$disconnect();
  });

  it('allows valid cross-department enrolments and rejects inactive or inconsistent student/offering records', async () => {
    const offeringId = await createOffering();
    const crossDepartmentStudent = await createStudent('Cross-department', eceDepartmentId, eceProgrammeId);
    const allowed = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: crossDepartmentStudent.profileId, courseOfferingId: offeringId });
    expect(allowed.status).toBe(201);

    const bulkStudent = await createStudent('Bulk cross-department', eceDepartmentId, eceProgrammeId);
    const bulkAllowed = await request(app)
      .post('/api/v1/enrolments/bulk')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ courseOfferingId: offeringId, rollNumbers: [bulkStudent.rollNumber] });
    expect(bulkAllowed.status).toBe(201);
    expect(bulkAllowed.body.data.createdCount).toBe(1);

    const inactiveStudent = await createStudent('Inactive account', cseDepartmentId, cseProgrammeId, false);
    const inactiveResult = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: inactiveStudent.profileId, courseOfferingId: offeringId });
    expect(inactiveResult.status).toBe(409);
    expect(inactiveResult.body.error.code).toBe('STUDENT_NOT_ELIGIBLE');

    const mismatchedProgrammeStudent = await createStudent(
      'Mismatched programme',
      eceDepartmentId,
      cseProgrammeId
    );
    const mismatchedResult = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: mismatchedProgrammeStudent.profileId, courseOfferingId: offeringId });
    expect(mismatchedResult.status).toBe(409);
    expect(mismatchedResult.body.error.code).toBe('INVALID_STUDENT_PROFILE');

    const inactiveProgrammeStudent = await createStudent(
      'Inactive programme',
      eceDepartmentId,
      inactiveProgrammeId
    );
    const inactiveProgrammeResult = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: inactiveProgrammeStudent.profileId, courseOfferingId: offeringId });
    expect(inactiveProgrammeResult.status).toBe(409);
    expect(inactiveProgrammeResult.body.error.code).toBe('STUDENT_NOT_ELIGIBLE');

    const inactiveDepartmentStudent = await createStudent(
      'Inactive department',
      inactiveDepartmentId,
      await (async () => {
        const programme = await prisma.programme.create({
          data: {
            code: `D${testPrefix}`.slice(0, 20),
            name: `Inactive department programme ${testPrefix}`,
            level: 'UG',
            durationYears: 4,
            departmentId: inactiveDepartmentId,
          },
        });
        programmeIds.push(programme.id);
        return programme.id;
      })()
    );
    const inactiveDepartmentResult = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: inactiveDepartmentStudent.profileId, courseOfferingId: offeringId });
    expect(inactiveDepartmentResult.status).toBe(409);
    expect(inactiveDepartmentResult.body.error.code).toBe('STUDENT_NOT_ELIGIBLE');

    const inactiveCourseOffering = await prisma.courseOffering.create({
      data: { courseId: inactiveCourseId, semesterId: activeSemesterId, section: 'IA' },
    });
    offeringIds.push(inactiveCourseOffering.id);
    const unavailableCourse = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: crossDepartmentStudent.profileId, courseOfferingId: inactiveCourseOffering.id });
    expect(unavailableCourse.status).toBe(409);
    expect(unavailableCourse.body.error.code).toBe('OFFERING_NOT_AVAILABLE');

    const inactiveSemesterOffering = await prisma.courseOffering.create({
      data: { courseId: testCourseId, semesterId: inactiveSemesterId, section: 'IS' },
    });
    offeringIds.push(inactiveSemesterOffering.id);
    const unavailableSemester = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: crossDepartmentStudent.profileId, courseOfferingId: inactiveSemesterOffering.id });
    expect(unavailableSemester.status).toBe(409);
    expect(unavailableSemester.body.error.code).toBe('OFFERING_NOT_AVAILABLE');
  });

  it('requires an active explicit course-offering assignment for cross-department timetable teaching', async () => {
    const offeringId = await createOffering();
    const draftId = await createDraft();
    const facultyUser = await prisma.user.create({
      data: {
        email: `test.faculty.${testPrefix}@example.test`,
        passwordHash: 'test-fixture-password-not-used-for-auth',
        fullName: `Cross-department faculty ${testPrefix}`,
        isActive: true,
        facultyProfile: {
          create: {
            employeeCode: `TF${testPrefix}`.slice(0, 24),
            designation: 'Test Faculty',
            departmentId: eceDepartmentId,
          },
        },
      },
      include: { facultyProfile: true },
    });
    userIds.push(facultyUser.id);
    const facultyId = facultyUser.facultyProfile!.id;

    const unauthorized = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        courseOfferingId: offeringId,
        facultyId: cseFacultyId,
        roomId,
        dayOfWeek: 1,
        startTime: '08:30',
        endTime: '09:20',
      });
    expect(unauthorized.status).toBe(400);
    expect(unauthorized.body.error.code).toBe('FACULTY_NOT_ASSIGNED_TO_OFFERING');

    const assignment = await prisma.facultyCourseAssignment.create({
      data: { facultyId, courseOfferingId: offeringId, isPrimary: true },
    });
    facultyAssignmentIds.push(assignment.id);
    const roleAssignment = await prisma.userRoleAssignment.create({
      data: {
        userId: facultyUser.id,
        roleId: facultyRoleId,
        scopeType: 'COURSE_OFFERING',
        scopeId: offeringId,
      },
    });
    roleAssignmentIds.push(roleAssignment.id);

    const validCrossDepartment = await request(app)
      .post(`/api/v1/timetables/drafts/${draftId}/entries`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({
        courseOfferingId: offeringId,
        facultyId,
        roomId,
        dayOfWeek: 1,
        startTime: '08:30',
        endTime: '09:20',
      });
    expect(validCrossDepartment.status).toBe(201);

    const entryId = validCrossDepartment.body.data.entry.id as string;
    const reassignedToUnassignedFaculty = await request(app)
      .patch(`/api/v1/timetables/drafts/${draftId}/entries/${entryId}`)
      .set('Authorization', `Bearer ${dean.token}`)
      .send({ facultyId: cseFacultyId });
    expect(reassignedToUnassignedFaculty.status).toBe(400);
    expect(reassignedToUnassignedFaculty.body.error.code).toBe('FACULTY_NOT_ASSIGNED_TO_OFFERING');
  });

  it('serializes enrolment-first and assessment-lock-first operations on the offering cohort', async () => {
    const offeringId = await createOffering();
    await assignHodToOffering(offeringId);
    const enrolledStudent = await createStudent('Concurrency original', eceDepartmentId, eceProgrammeId);
    const newStudent = await createStudent('Concurrency entrant', eceDepartmentId, eceProgrammeId);
    const initialEnrolment = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: enrolledStudent.profileId, courseOfferingId: offeringId });
    expect(initialEnrolment.status).toBe(201);

    const component = await createComponent(offeringId, 'Race component');
    const enteredMark = await prisma.studentMark.create({
      data: {
        componentId: component.id,
        studentId: enrolledStudent.profileId,
        marksObtained: 8,
        enteredById: hod.userId,
      },
    });
    markIds.push(enteredMark.id);

    let releaseHeldLock!: () => void;
    let signalHeldLock!: () => void;
    const heldLockReady = new Promise<void>((resolve) => {
      signalHeldLock = resolve;
    });
    const holdLock = prisma.$transaction(
      async (tx) => {
        await lockCourseOfferingCohort(tx, offeringId);
        signalHeldLock();
        await new Promise<void>((resolve) => {
          releaseHeldLock = resolve;
        });
      },
      { timeout: 25000 }
    );
    await heldLockReady;

    const enrolmentRequest = request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: newStudent.profileId, courseOfferingId: offeringId })
      .then((response) => response);
    let enrollmentWasBlocked = false;
    let completionWasBlocked = false;
    let completionRequest!: Promise<request.Response>;
    try {
      enrollmentWasBlocked = await waitForCohortLockWaiters(1);
      completionRequest = request(app)
        .post(`/api/v1/assessments/components/${component.id}/lock`)
        .set('Authorization', `Bearer ${hod.token}`)
        .then((response) => response);
      completionWasBlocked = await waitForCohortLockWaiters(2);
    } finally {
      releaseHeldLock();
    }

    const [, enrolment, locked] = await Promise.all([holdLock, enrolmentRequest, completionRequest]);
    expect(enrollmentWasBlocked).toBe(true);
    expect(completionWasBlocked).toBe(true);
    expect(enrolment.status).toBe(201);
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('INCOMPLETE_COHORT_MARKS');

    const completedOffering = await createOffering();
    await assignHodToOffering(completedOffering);
    const completedStudent = await createStudent('Completed original', eceDepartmentId, eceProgrammeId);
    const lateStudent = await createStudent('Late entrant', eceDepartmentId, eceProgrammeId);
    const inactiveBulkStudent = await createStudent('Inactive bulk entrant', eceDepartmentId, eceProgrammeId);
    const completedEnrollment = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: completedStudent.profileId, courseOfferingId: completedOffering });
    expect(completedEnrollment.status).toBe(201);
    const inactiveEnrollment = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: inactiveBulkStudent.profileId, courseOfferingId: completedOffering, isActive: false });
    expect(inactiveEnrollment.status).toBe(201);

    const completedComponent = await createComponent(completedOffering, 'Completed component');
    const completedMark = await prisma.studentMark.create({
      data: {
        componentId: completedComponent.id,
        studentId: completedStudent.profileId,
        marksObtained: 9,
        enteredById: hod.userId,
      },
    });
    markIds.push(completedMark.id);
    const lockResponse = await request(app)
      .post(`/api/v1/assessments/components/${completedComponent.id}/lock`)
      .set('Authorization', `Bearer ${hod.token}`);
    expect(lockResponse.status).toBe(200);

    const lateIndividual = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: lateStudent.profileId, courseOfferingId: completedOffering });
    expect(lateIndividual.status).toBe(409);
    expect(lateIndividual.body.error.code).toBe('ENROLMENT_COHORT_FROZEN');

    const lateBulk = await request(app)
      .post('/api/v1/enrolments/bulk')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        courseOfferingId: completedOffering,
        rollNumbers: [lateStudent.rollNumber, inactiveBulkStudent.rollNumber],
      });
    expect(lateBulk.status).toBe(409);
    expect(lateBulk.body.error.code).toBe('ENROLMENT_COHORT_FROZEN');

    const deactivate = await request(app)
      .patch(`/api/v1/enrolments/${completedEnrollment.body.data.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(409);
    expect(deactivate.body.error.code).toBe('ENROLMENT_COHORT_FROZEN');

    const noOpBulk = await request(app)
      .post('/api/v1/enrolments/bulk')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ courseOfferingId: completedOffering, rollNumbers: [completedStudent.rollNumber] });
    expect(noOpBulk.status).toBe(201);
    expect(noOpBulk.body.data.skippedCount).toBe(1);

    const inactiveEnrolmentId = inactiveEnrollment.body.data.id as string;
    const reactivate = await request(app)
      .patch(`/api/v1/enrolments/${inactiveEnrolmentId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(409);
    expect(reactivate.body.error.code).toBe('ENROLMENT_COHORT_FROZEN');

    const unaffectedOffering = await createOffering();
    const unaffectedStudent = await createStudent('Unaffected offering', eceDepartmentId, eceProgrammeId);
    const unaffected = await request(app)
      .post('/api/v1/enrolments')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ studentId: unaffectedStudent.profileId, courseOfferingId: unaffectedOffering });
    expect(unaffected.status).toBe(201);
  });

  it.each(['LOCKED', 'APPROVED', 'PUBLISHED'] as const)(
    'freezes the cohort when a mark is in %s even if the component lock flag is false',
    async (status) => {
      const offeringId = await createOffering();
      const student = await createStudent(`Existing ${status}`, eceDepartmentId, eceProgrammeId);
      const lateStudent = await createStudent(`Late ${status}`, eceDepartmentId, eceProgrammeId);
      const enrollment = await request(app)
        .post('/api/v1/enrolments')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ studentId: student.profileId, courseOfferingId: offeringId });
      expect(enrollment.status).toBe(201);
      const component = await createComponent(offeringId, `Status ${status}`);
      const mark = await prisma.studentMark.create({
        data: {
          componentId: component.id,
          studentId: student.profileId,
          marksObtained: 7,
          status,
          enteredById: hod.userId,
        },
      });
      markIds.push(mark.id);

      const lateEnrollment = await request(app)
        .post('/api/v1/enrolments')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ studentId: lateStudent.profileId, courseOfferingId: offeringId });
      expect(lateEnrollment.status).toBe(409);
      expect(lateEnrollment.body.error.code).toBe('ENROLMENT_COHORT_FROZEN');
    }
  );

  it('enforces the partial unique index for open correction requests without blocking closed history', async () => {
    const offeringId = await createOffering();
    const student = await createStudent('Correction-index', eceDepartmentId, eceProgrammeId);
    const component = await createComponent(offeringId, 'Correction-index component');
    const mark = await prisma.studentMark.create({
      data: {
        componentId: component.id,
        studentId: student.profileId,
        marksObtained: 5,
        status: 'PUBLISHED',
        enteredById: hod.userId,
      },
    });
    markIds.push(mark.id);

    const openRequest = await prisma.markCorrectionRequest.create({
      data: {
        studentMarkId: mark.id,
        requestedById: student.userId,
        requestedMarks: 6,
        reason: 'Unique-index test request',
        status: 'REQUESTED',
      },
    });
    correctionRequestIds.push(openRequest.id);

    await expect(
      prisma.markCorrectionRequest.create({
        data: {
          studentMarkId: mark.id,
          requestedById: student.userId,
          requestedMarks: 7,
          reason: 'Duplicate open request must fail',
          status: 'HOD_REVIEWED',
        },
      })
    ).rejects.toMatchObject({ code: 'P2002' });

    const closedRequest = await prisma.markCorrectionRequest.create({
      data: {
        studentMarkId: mark.id,
        requestedById: student.userId,
        requestedMarks: 7,
        reason: 'Closed correction history remains allowed',
        status: 'REJECTED',
      },
    });
    correctionRequestIds.push(closedRequest.id);
  });
});
