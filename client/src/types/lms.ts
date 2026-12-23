export type RoleCode = 'DIRECTOR' | 'REGISTRAR' | 'STUDENT' | 'FACULTY' | 'HOD' | 'DEAN_ACADEMICS' | 'ADMIN';

export type ScopeType =
  | 'INSTITUTE'
  | 'DEPARTMENT'
  | 'COURSE_OFFERING'
  | 'PROJECT_PANEL'
  | 'PHD_COMMITTEE';

export type ProgrammeLevel = 'UG' | 'PG' | 'PHD';

export type AuditScope = 'OWN' | 'DEPARTMENT' | 'ACADEMIC_WORKFLOW' | 'SYSTEM';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  meta: PaginationMeta | null;
  error: {
    code: string;
    message: string;
    details?: unknown;
  } | null;
}

export interface RoleAssignment {
  id: string;
  roleId: string;
  roleCode: RoleCode;
  roleName: string;
  scopeType: ScopeType;
  scopeId: string | null;
  scopeLabel: string;
  permissions: string[];
}

export interface Delegation {
  id: string;
  delegatorId: string;
  delegateeId?: string;
  permissionCode: string;
  scopeType: ScopeType;
  scopeId: string | null;
  scopeLabel?: string;
  validFrom: string;
  validUntil: string | null;
  isRevoked?: boolean;
  reason: string | null;
  delegator?: { id: string; fullName: string; email: string };
  delegatee?: { id: string; fullName: string; email: string };
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  department?: { id: string; code: string; name: string } | null;
  programme?: { id: string; code: string; name: string; level: ProgrammeLevel } | null;
  studentProfile: {
    id: string;
    rollNumber: string;
    departmentId: string;
    programmeId: string;
    admissionYear: number;
    currentSemester: number;
    section: string;
  } | null;
  facultyProfile: {
    id: string;
    employeeCode: string;
    designation: string;
    departmentId: string;
  } | null;
}

export interface AuthPayload {
  accessToken?: string;
  user: AuthUser;
  assignments: RoleAssignment[];
  delegations: Delegation[];
  permissions: string[];
}

export interface Department {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  _count?: {
    programmes?: number;
    courses?: number;
    students?: number;
    faculty?: number;
  };
}

export interface Programme {
  id: string;
  code: string;
  name: string;
  level: ProgrammeLevel;
  durationYears: number;
  departmentId: string;
  isActive: boolean;
  department?: { id: string; code: string; name: string };
  _count?: { students: number };
}

export interface AcademicYear {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  _count?: { semesters: number };
}

export interface Semester {
  id: string;
  academicYearId: string;
  name: string;
  termNumber: number;
  startDate: string;
  endDate: string;
  isActive: boolean;
  academicYear?: { id: string; label: string; isCurrent: boolean };
  _count?: { courseOfferings: number };
}

export interface Course {
  id: string;
  code: string;
  title: string;
  credits: number;
  departmentId: string;
  isActive: boolean;
  department?: { id: string; code: string; name: string };
  curriculumEntries?: Array<{
    programme: { id: string; code: string; name: string };
    curriculumYear: number;
    category: string;
    recommendedSemester: number | null;
    prerequisites: string | null;
  }>;
  _count?: { offerings: number };
}

export interface CourseOffering {
  programmeIds?: string[];
  id: string;
  courseId: string;
  semesterId: string;
  section: string;
  batchLabel: string | null;
  course: Course;
  semester: Semester;
  facultyAssignments: Array<{
    id: string;
    isPrimary: boolean;
    faculty: {
      id: string;
      employeeCode: string;
      designation: string;
      user: { id: string; fullName: string; email: string };
    };
  }>;
  _count?: { enrolments: number };
}

export interface Enrolment {
  id: string;
  studentId: string;
  courseOfferingId: string;
  enrolledAt: string;
  isActive: boolean;
  student: {
    id: string;
    rollNumber: string;
    currentSemester: number;
    section: string;
    user: { id: string; fullName: string; email: string };
    programme: { id: string; code: string; name: string };
  };
  courseOffering: {
    id: string;
    section: string;
    batchLabel: string | null;
    course: Course;
    semester: { id: string; name: string };
  };
}

export interface ManagedUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  studentProfile: AuthUser['studentProfile'] & {
    provisionalRegDate: string | null;
    phdMode: string | null;
    department?: { id: string; code: string; name: string };
    programme?: { id: string; code: string; name: string; level: ProgrammeLevel };
  } | null;
  facultyProfile: AuthUser['facultyProfile'] & {
    department?: { id: string; code: string; name: string };
  } | null;
  roleAssignments: Array<{
    id: string;
    roleId: string;
    scopeType: ScopeType;
    scopeId: string | null;
    role: { id: string; code: RoleCode; name: string };
  }>;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  action: string;
  module: string;
  auditScope: AuditScope;
  departmentId: string | null;
  entityType: string;
  entityId: string | null;
  oldValue: unknown;
  newValue: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  actor: { id: string; fullName: string; email: string } | null;
}

export interface LmsSetting {
  key: string;
  value: unknown;
  description: string | null;
  updatedAt: string;
  updatedBy: { id: string; fullName: string; email: string } | null;
}

export type MaterialStatus = 'PUBLISHED' | 'UNPUBLISHED' | 'ARCHIVED';

export interface MaterialCapabilities {
  canViewAllStatuses: boolean;
  canViewPublishedOnly: boolean;
  canViewTechnicalOnly: boolean;
  canEdit: boolean;
  canUploadVersion: boolean;
  canPublish: boolean;
  canArchiveAcademic: boolean;
  canArchiveRetention: boolean;
  canDownload: boolean;
}

export interface MaterialVersion {
  id: string;
  materialId: string;
  versionNumber: number;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  checksumSha256?: string;
  changeNotes?: string | null;
  uploadedById: string;
  uploadedBy?: { id: string; fullName: string; email: string };
  createdAt: string;
}

export interface MaterialOfferingSummary {
  id: string;
  section: string;
  batchLabel: string | null;
  course: {
    id: string;
    code: string;
    title: string;
    credits: number;
    departmentId: string;
    department: { id: string; code: string; name: string };
  };
  semester: {
    id: string;
    name: string;
    isActive?: boolean;
    academicYear: { id: string; label: string };
  };
}

export interface LearningMaterial {
  id: string;
  courseOfferingId: string;
  courseOffering: MaterialOfferingSummary;
  title: string;
  description?: string | null;
  category: string;
  status: MaterialStatus;
  retentionUntil: string | null;
  publishedAt?: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy?: { id: string; fullName: string; email: string };
  versionCount: number;
  latestVersionNumber?: number;
  latestFileName?: string | null;
  latestVersion?: MaterialVersion | null;
  versions?: MaterialVersion[];
  totalFileSizeBytes: number;
  technicalSupportOnly: boolean;
  capabilities: MaterialCapabilities;
}

export interface MaterialContextsResponse {
  offerings: MaterialOfferingSummary[];
  uploadableOfferingIds: string[];
  isTechnicalSupportOnly: boolean;
  isStudentOnly: boolean;
}

export type TimetableStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'DEAN_APPROVED'
  | 'DEAN_REJECTED'
  | 'HOD_APPROVED'
  | 'HOD_REJECTED'
  | 'PUBLISHED'
  | 'WITHDRAWN';

export type ConflictType = 'FACULTY_CLASH' | 'ROOM_CLASH' | 'BATCH_CLASH';

export type ChangeRequestStatus = 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';

export interface Room {
  id: string;
  code: string;
  building: string;
  capacity: number;
}

export interface TimetableSlot {
  label: string;
  startTime: string;
  endTime: string;
}

export interface TimetableEntry {
  id: string;
  draftId: string;
  courseOfferingId: string;
  facultyId: string;
  roomId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotLabel: string | null;
  courseOffering: {
    id: string;
    section: string;
    batchLabel: string | null;
    course: {
      id: string;
      code: string;
      title: string;
      credits: number;
      departmentId: string;
      department: { id: string; code: string; name: string };
    };
    semester: { id: string; name: string };
  };
  faculty: {
    id: string;
    employeeCode: string;
    designation: string;
    user: { id: string; fullName: string; email: string };
  };
  room: Room;
  draft?: {
    id: string;
    title: string;
    versionNumber: number;
    status: TimetableStatus;
    publishedAt: string | null;
    departmentId: string;
    semesterId: string;
    department: { id: string; code: string; name: string };
    semester: {
      id: string;
      name: string;
      academicYear: { id: string; label: string };
    };
  };
}

export interface TimetableConflict {
  id: string;
  draftId: string;
  conflictType: ConflictType;
  entryAId: string;
  entryBId: string;
  description: string;
  isResolved: boolean;
  detectedAt: string;
  entryA: TimetableEntry;
  entryB: TimetableEntry;
}

export interface TimetableChangeRequest {
  id: string;
  draftId: string;
  requestedById: string;
  reason: string;
  proposedDetails: string | null;
  status: ChangeRequestStatus;
  reviewedById: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  draft?: {
    id: string;
    title: string;
    versionNumber: number;
    status?: TimetableStatus;
    department: { id: string; code: string; name: string };
    semester: { id: string; name: string };
  };
  requestedBy: { id: string; fullName: string; email: string };
  reviewedBy?: { id: string; fullName: string; email: string } | null;
}

export interface TimetableDraftSummary {
  programmeId: string | null;
  programme: {code:string;name:string} | null;
  section: string | null;
  batchLabel: string | null;
  id: string;
  semesterId: string;
  departmentId: string;
  title: string;
  versionNumber: number;
  isDepartmentProposal: boolean;
  status: TimetableStatus;
  createdById: string;
  submittedAt: string | null;
  approvedById: string | null;
  approvedAt: string | null;
  approvalNote: string | null;
  publishedById: string | null;
  publishedAt: string | null;
  withdrawnById: string | null;
  withdrawnAt: string | null;
  withdrawalReason: string | null;
  createdAt: string;
  updatedAt: string;
  semester: Semester;
  department: { id: string; code: string; name: string };
  createdBy: { id: string; fullName: string; email: string };
  approvedBy?: { id: string; fullName: string; email: string } | null;
  publishedBy?: { id: string; fullName: string; email: string } | null;
  withdrawnBy?: { id: string; fullName: string; email: string } | null;
  _count?: {
    entries: number;
    conflicts: number;
    changeRequests: number;
  };
}

export interface TimetableDraftDetail extends TimetableDraftSummary {
  entries: TimetableEntry[];
  conflicts: TimetableConflict[];
  changeRequests: TimetableChangeRequest[];
  capabilities: {
    canEdit: boolean;
    canSubmit: boolean;
    canApprove: boolean;
    canPublish: boolean;
    canWithdraw: boolean;
    canClone?: boolean;
    technicalSupportOnly: boolean;
  };
}

export interface TimetableMetaResponse {
  programmes: {id:string;departmentId:string;code:string;name:string}[];
  semesters: Semester[];
  departments: Department[];
  courseOfferings: CourseOffering[];
  rooms: Room[];
  faculty: Array<{
    id: string;
    employeeCode: string;
    designation: string;
    departmentId: string;
    user: { id: string; fullName: string; email: string };
    department: { id: string; code: string; name: string };
  }>;
  slots: TimetableSlot[];
  hodProposalEnabled: boolean;
}

export interface PublishedTimetableResponse {
  entries: TimetableEntry[];
  drafts: Array<{
    programme: {code:string;name:string} | null;
    batchLabel: string | null;
    section: string | null;
    id: string;
    title: string;
    versionNumber: number;
    status: TimetableStatus;
    publishedAt: string | null;
    departmentId: string;
    semesterId: string;
    department: { id: string; code: string; name: string };
    semester: {
      id: string;
      name: string;
      academicYear: { id: string; label: string };
    };
  }>;
  technicalSupportOnly: boolean;
}

export type MarkStatus = 'DRAFT' | 'LOCKED' | 'APPROVED' | 'PUBLISHED';

export type CorrectionStatus = 'REQUESTED' | 'HOD_REVIEWED' | 'APPROVED' | 'REJECTED';

export interface AssessmentConfig {
  id: string;
  semesterId: string;
  programmeId: string;
  name: string;
  rulesJson: {
    maxWeightageSum: number;
    passThreshold: number;
    lockPolicy?: string;
    components?: Array<{ name: string; weightage: number }>;
  };
  semester: {
    id: string;
    name: string;
    isActive?: boolean;
    academicYear: { id: string; label: string };
  };
  programme: {
    id: string;
    code: string;
    name: string;
    department: { id: string; code: string; name: string };
  };
  createdBy: { id: string; fullName: string; email: string };
  updatedAt: string;
}

export interface AssessmentOfferingCapabilities {
  isAssignedFaculty: boolean;
  isDeptHod: boolean;
  isDean: boolean;
  canViewCourseMarks: boolean;
  canCreateComponent: boolean;
  canEditComponent: boolean;
  canLockComponent: boolean;
  canEnterMarks: boolean;
  canApproveMarks: boolean;
  canPublishMarks: boolean;
}

export interface AssessmentCourseContextItem {
  id: string;
  section: string;
  batchLabel: string | null;
  course: {
    id: string;
    code: string;
    title: string;
    credits: number;
    departmentId: string;
    department: { id: string; code: string; name: string };
  };
  semester: {
    id: string;
    name: string;
    isActive?: boolean;
    academicYear: { id: string; label: string };
  };
  capabilities: AssessmentOfferingCapabilities;
}

export interface AssessmentCoursesContextResponse {
  offerings: AssessmentCourseContextItem[];
  roleMode: 'STUDENT' | 'FACULTY' | 'HOD' | 'DEAN_ACADEMICS' | 'ADMIN';
  technicalSupportOnly: boolean;
}

export interface CourseMarksResponse {
  courseOffering: Omit<AssessmentCourseContextItem, 'capabilities'>;
  capabilities: AssessmentOfferingCapabilities;
  components: Array<{
    id: string;
    name: string;
    maxMarks: number;
    weightage: number;
    isInternal: boolean;
    isLocked: boolean;
    lockedAt: string | null;
  }>;
  students: Array<{
    studentId: string;
    rollNumber: string;
    fullName: string;
    email: string;
    programmeCode: string;
    marksByComponent: Record<
      string,
      {
        id: string;
        marksObtained: number | null;
        isAbsent: boolean;
        status: MarkStatus;
        approvedAt: string | null;
        publishedAt: string | null;
      }
    >;
    weightedTotal: number;
  }>;
}

export interface MyMarksResponse {
  rollNumber: string;
  courses: Array<{
    courseOffering: {
      id: string;
      section: string;
      batchLabel: string | null;
      course: AssessmentCourseContextItem['course'];
      semester: AssessmentCourseContextItem['semester'];
    };
    components: Array<{
      componentId: string;
      name: string;
      maxMarks: number;
      weightage: number;
      isLocked: boolean;
      mark: {
        id: string;
        marksObtained: number | null;
        isAbsent: boolean;
        status: MarkStatus;
        publishedAt: string | null;
        weightedContribution: number | null;
      } | null;
    }>;
    summary: {
      weightedTotal: number;
      publishedWeightage: number;
    };
  }>;
}

export interface MarkCorrectionRequestItem {
  id: string;
  studentMarkId: string;
  requestedById: string;
  previousMarks: number | null;
  requestedMarks: number;
  reason: string;
  status: CorrectionStatus;
  hodReviewedById: string | null;
  hodReviewNote: string | null;
  hodReviewedAt: string | null;
  deanDecidedById: string | null;
  deanDecisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  requestedBy: { id: string; fullName: string; email: string };
  hodReviewedBy?: { id: string; fullName: string; email: string } | null;
  deanDecidedBy?: { id: string; fullName: string; email: string } | null;
  studentMark: {
    id: string;
    marksObtained: number | null;
    isAbsent: boolean;
    status: MarkStatus;
    student: {
      id: string;
      rollNumber: string;
      user: { id: string; fullName: string; email: string };
    };
    component: {
      id: string;
      name: string;
      maxMarks: number;
      weightage: number;
      courseOffering: Omit<AssessmentCourseContextItem, 'capabilities'>;
    };
  };
}

export type ProjectReviewStatus = 'SCHEDULED' | 'COMPLETED' | 'PUBLISHED';

export type PhdEvaluationType = 'FIRST_SEMESTER' | 'COMPREHENSIVE_VIVA';

export type PhdEvaluationOutcome = 'PENDING' | 'PASS' | 'REVISED' | 'FAIL';

export interface ProjectReviewItem {
  id: string;
  projectId: string;
  reviewNumber: number;
  scheduledAt: string;
  venue: string | null;
  marks: number | null;
  remarks: string | null;
  status: ProjectReviewStatus;
  gradedAt: string | null;
  scheduledBy?: { id: string; fullName: string } | null;
  gradedBy?: { id: string; fullName: string } | null;
}

export interface ProjectItem {
  id: string;
  title: string;
  studentId: string;
  supervisorId: string;
  panelUserIds: string[];
  academicTerm: string;
  createdAt: string;
  student: {
    id: string;
    rollNumber: string;
    departmentId: string;
    user: { id: string; fullName: string; email: string };
    department: { id: string; code: string; name: string };
    programme: { id: string; code: string; name: string; level: ProgrammeLevel };
  };
  supervisor: {
    id: string;
    employeeCode: string;
    designation: string;
    user: { id: string; fullName: string; email: string };
    department: { id: string; code: string; name: string };
  };
  panelMembers: Array<{
    id: string;
    fullName: string;
    email: string;
    facultyProfile?: { designation: string; employeeCode: string } | null;
  }>;
  reviews: ProjectReviewItem[];
  capabilities: {
    canScheduleReview: boolean;
    canGradeReview: boolean;
    isSupervisorOrPanel: boolean;
  };
}

export interface ProjectsListResponse {
  projects: ProjectItem[];
  canCreateProject: boolean;
}

export interface PhdScholarItem {
  panel: { status: 'UNASSIGNED' | 'ASSIGNED' | 'SUBMITTED' | 'RETURNED' | 'CONSTITUTED' | 'EXISTING'; guideId?: string; revision: number };
  phdMode: string | null;
  researchArea: string | null;
  researchStage: string | null;
  provisionalRegDate: string | null;
  canManageResearch: boolean;
  courseworkSummary: {
    requiredCount: number | null;
    completedCount: number;
    prescribedCount: number;
    minimumCgpa: number;
    cgpaEligible: boolean | null;
  };
  prescribedCourses: { id: string; isNptel: boolean; grade: string | null; status: string; course: {code: string; title: string; credits: number} }[];
  progressReviews: {id:string; semesterLabel:string; reviewType:string; outcome:string; reviewDate:string; topicTitle:string|null; remarks:string|null; isPublished:boolean}[];
  id: string;
  userId: string;
  rollNumber: string;
  admissionYear: number;
  currentSemester: number;
  user: { id: string; fullName: string; email: string };
  department: { id: string; code: string; name: string };
  programme: { id: string; code: string; name: string; level: ProgrammeLevel; durationYears: number };
  committees: Array<{
    id: string;
    committeeRole: string;
    facultyId: string;
    faculty: {
      id: string;
      employeeCode: string;
      designation: string;
      user: { id: string; fullName: string; email: string };
    };
  }>;
  evaluations: Array<{
    id: string;
    studentId: string;
    evaluationType: PhdEvaluationType;
    outcome: PhdEvaluationOutcome;
    remarks: string | null;
    evaluationDate: string | null;
    isPublished: boolean;
    recordedBy?: { id: string; fullName: string; email: string } | null;
    updatedAt: string;
  }>;
  isCommitteeMember: boolean;
  canRecordEvaluation: boolean;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationsResponse {
  notifications: NotificationItem[];
  unreadCount: number;
}

export interface DepartmentReportRow {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  coursesCount: number;
  offeringsCount: number;
  enrolmentsCount: number;
  facultyCount: number;
  publishedTimetables: number;
  draftTimetables: number;
  totalComponents: number;
  lockedComponents: number;
  publishedMarks: number;
  totalMarks: number;
  pendingCorrections: number;
  projectReviewsCount: number;
  phdScholarsCount: number;
  phdEvaluationsPublished: number;
}

export interface AdministrativeReportResponse {
  scopeMode: 'DEPARTMENT' | 'INSTITUTE' | 'SYSTEM';
  generatedAt: string;
  semesters?: Array<{
    id: string;
    name: string;
    isActive: boolean;
    academicYear: { id: string; label: string };
  }>;
  departments?: Array<{ id: string; code: string; name: string }>;
  selectedDepartmentId?: string | null;
  selectedSemesterId?: string | null;
  selectedSemesterLabel?: string;
  totals?: {
    departments: number;
    coursesCount: number;
    offeringsCount: number;
    enrolmentsCount: number;
    facultyCount: number;
    publishedTimetables: number;
    draftTimetables: number;
    totalComponents: number;
    lockedComponents: number;
    publishedMarks: number;
    totalMarks: number;
    pendingCorrections: number;
    projectReviewsCount: number;
    phdScholarsCount: number;
    phdEvaluationsPublished: number;
  };
  breakdown?: DepartmentReportRow[];
  technicalSummary?: {
    totalUsers: number;
    activeUsers: number;
    activeDelegations: number;
    totalMaterials: number;
    totalMaterialVersions: number;
    storageUsedMb: number;
    settingsCount: number;
    totalAuditEvents: number;
  };
  usersByRole?: Array<{
    roleCode: RoleCode;
    roleName: string;
    activeAssignments: number;
    uniqueUsers?: number;
  }>;
  auditByModule?: Array<{
    module: string;
    eventCount: number;
  }>;
}

export interface ReportExportHistoryItem {
  id: string;
  requestedById: string;
  reportType: string;
  scopeType: ScopeType;
  scopeId: string | null;
  format: string;
  createdAt: string;
  requestedBy: { id: string; fullName: string; email: string };
}
