import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type {
  AuditScope,
  ChangeRequestStatus,
  ConflictType,
  CorrectionStatus,
  MarkStatus,
  MaterialStatus,
  PhdEvaluationOutcome,
  PhdEvaluationType,
  ProjectReviewStatus,
  RoleAssignment,
  RoleCode,
  ScopeType,
  TimetableStatus,
} from '@/types/lms';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

const SCOPE_LABELS: Record<ScopeType, string> = {
  INSTITUTE: 'Institute',
  DEPARTMENT: 'Department',
  COURSE_OFFERING: 'Course Instructor',
  PROJECT_PANEL: 'Project Panel',
  PHD_COMMITTEE: 'Ph.D. Committee',
};

export function formatScopeType(scopeType: ScopeType): string {
  return SCOPE_LABELS[scopeType] ?? scopeType;
}

const REPORT_TYPE_LABELS: Record<string, string> = {
  ADMINISTRATIVE_DEPARTMENT: 'Department Academic Report',
  ADMINISTRATIVE_INSTITUTE: 'Institute Academic Report',
  ADMINISTRATIVE_SYSTEM: 'System Operations Report',
  ASSESSMENT_TECHNICAL_SUMMARY: 'Assessment Technical Summary',
  ASSESSMENT_MARKS: 'Course Assessment Marks',
  ASSESSMENT_RESULTS: 'Published Student Results',
  TIMETABLE: 'Timetable Schedule',
  TIMETABLE_INSTITUTE: 'Institute Timetable',
  TIMETABLE_DEPARTMENT: 'Department Timetable',
  TIMETABLE_FACULTY: 'Faculty Teaching Timetable',
  TIMETABLE_STUDENT: 'Student Personal Timetable',
};

export function formatReportType(reportType: string): string {
  return (
    REPORT_TYPE_LABELS[reportType] ??
    reportType
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export function formatExportScope(reportType: string, scopeType: ScopeType): string {
  if (reportType === 'TIMETABLE_STUDENT') return 'Personal';
  if (reportType === 'TIMETABLE_FACULTY') return 'Faculty Schedule';
  return formatScopeType(scopeType);
}

const ACADEMICS_ACCESS_PERMS = [
  'department:create',
  'department:edit',
  'programme:create',
  'programme:edit',
  'course:create',
  'course:edit',
  'course_offering:create',
  'course_offering:edit',
  'enrolment:create',
  'enrolment:edit',
  'audit:view_department',
  'audit:view_academic',
  'audit:view_system',
];

export function canAccessAcademics(perms: ReadonlySet<string> | string[]): boolean {
  if (Array.isArray(perms)) {
    return ACADEMICS_ACCESS_PERMS.some((p) => perms.includes(p));
  }
  return ACADEMICS_ACCESS_PERMS.some((p) => perms.has(p));
}

const ROLE_LABELS: Record<RoleCode, string> = {
  DIRECTOR: 'Director',
  REGISTRAR: 'Registrar',
  ADMIN: 'Superuser (Admin)',
  DEAN_ACADEMICS: 'Dean (Academics)',
  HOD: 'Head of Department',
  FACULTY: 'Faculty',
  STUDENT: 'Student',
};

export function formatRoleCode(roleCode: RoleCode): string {
  return ROLE_LABELS[roleCode] ?? roleCode;
}

export function formatRolePill(assignment: RoleAssignment): string {
  if (assignment.scopeType === 'PHD_COMMITTEE') {
    return 'Ph.D. Committee';
  }
  if (assignment.scopeType === 'PROJECT_PANEL') {
    return 'Project Panel';
  }
  const shortScope = assignment.scopeLabel.split('—')[0].trim();
  switch (assignment.roleCode) {
    case 'HOD':
      return `HoD · ${shortScope}`;
    case 'FACULTY':
      return `Faculty · ${shortScope}`;
    case 'DIRECTOR': return 'Director';
    case 'REGISTRAR': return 'Registrar';
    case 'DEAN_ACADEMICS':
      return 'Dean (Academics)';
    case 'ADMIN':
      return 'Superuser (Admin)';
    case 'STUDENT':
      return 'Student';
  }
}

export function formatAppointmentSubtitle(assignment: RoleAssignment | null): string {
  if (!assignment) return 'NIT Tiruchirappalli';
  const parts = assignment.scopeLabel.split('—').map((s) => s.trim());
  const detail = parts.length > 1 ? parts.slice(1).join(' — ') : assignment.scopeLabel;

  if (assignment.scopeType === 'PHD_COMMITTEE') {
    return `Ph.D. Committee · ${detail}`;
  }
  switch (assignment.roleCode) {
    case 'HOD':
      return `Head of Department · ${detail}`;
    case 'FACULTY':
      return `Faculty · ${assignment.scopeLabel}`;
    case 'DIRECTOR': return 'Director';
    case 'REGISTRAR': return 'Registrar';
    case 'DEAN_ACADEMICS':
      return 'Dean (Academics) · NIT Tiruchirappalli';
    case 'ADMIN':
      return 'Superuser (Admin) · NIT Tiruchirappalli';
    case 'STUDENT':
      return 'Student · NIT Tiruchirappalli';
  }
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  LOGIN_SUCCESS: 'Sign In',
  LOGIN_FAILED: 'Failed Sign-In',
  LOGOUT: 'Sign Out',
  UPDATE_OWN_PROFILE: 'Profile Updated',
  CHANGE_PASSWORD: 'Password Changed',
  CREATE_DEPARTMENT: 'Department Created',
  UPDATE_DEPARTMENT: 'Department Updated',
  DELETE_DEPARTMENT: 'Department Removed',
  CREATE_PROGRAMME: 'Programme Created',
  UPDATE_PROGRAMME: 'Programme Updated',
  DELETE_PROGRAMME: 'Programme Removed',
  CREATE_ACADEMIC_YEAR: 'Academic Year Created',
  UPDATE_ACADEMIC_YEAR: 'Academic Year Updated',
  CREATE_SEMESTER: 'Semester Created',
  UPDATE_SEMESTER: 'Semester Updated',
  CREATE_COURSE: 'Course Created',
  UPDATE_COURSE: 'Course Updated',
  CREATE_COURSE_OFFERING: 'Course Offering Created',
  UPDATE_COURSE_OFFERING: 'Course Offering Updated',
  CREATE_ENROLMENT: 'Student Enrolled',
  BULK_CREATE_ENROLMENT: 'Bulk Enrolment Imported',
  UPDATE_ENROLMENT: 'Enrolment Updated',
  CREATE_USER: 'User Account Created',
  UPDATE_USER: 'User Account Updated',
  DEACTIVATE_USER: 'User Account Deactivated',
  ASSIGN_ROLE: 'Role Assigned',
  REVOKE_ROLE: 'Role Revoked',
  CREATE_DELEGATION: 'Delegation Granted',
  REVOKE_DELEGATION: 'Delegation Revoked',
  UPDATE_LMS_SETTING: 'Setting Updated',
  CREATE_LMS_SETTING: 'Setting Created',
  SYSTEM_BOOTSTRAP: 'System Initialized',
  UPLOAD_MATERIAL: 'Material Uploaded',
  UPDATE_MATERIAL: 'Material Updated',
  UPLOAD_MATERIAL_VERSION: 'Material Version Uploaded',
  PUBLISH_MATERIAL: 'Material Published',
  UNPUBLISH_MATERIAL: 'Material Unpublished',
  ARCHIVE_MATERIAL: 'Material Archived',
  ARCHIVE_MATERIAL_RETENTION: 'Material Retention Archived',
  CREATE_TIMETABLE_DRAFT: 'Timetable Draft Created',
  ADD_TIMETABLE_ENTRY: 'Timetable Slot Added',
  UPDATE_TIMETABLE_ENTRY: 'Timetable Slot Updated',
  DELETE_TIMETABLE_ENTRY: 'Timetable Slot Removed',
  SUBMIT_TIMETABLE: 'Timetable Submitted',
  APPROVE_TIMETABLE: 'Timetable Approved',
  REJECT_TIMETABLE: 'Timetable Returned',
  PUBLISH_TIMETABLE: 'Timetable Published',
  WITHDRAW_TIMETABLE: 'Timetable Withdrawn',
  REQUEST_TIMETABLE_CHANGE: 'Timetable Change Requested',
  REVIEW_TIMETABLE_CHANGE_REQUEST: 'Timetable Change Reviewed',
  EXPORT_TIMETABLE: 'Timetable Exported',
  CREATE_ASSESSMENT_CONFIG: 'Assessment Policy Created',
  UPDATE_ASSESSMENT_CONFIG: 'Assessment Policy Updated',
  CREATE_ASSESSMENT_COMPONENT: 'Assessment Component Created',
  UPDATE_ASSESSMENT_COMPONENT: 'Assessment Component Updated',
  LOCK_ASSESSMENT_COMPONENT: 'Assessment Component Locked',
  ENTER_MARKS: 'Marks Saved',
  APPROVE_MARKS: 'Marks Approved',
  PUBLISH_MARKS: 'Marks Published',
  REQUEST_MARK_CORRECTION: 'Mark Correction Requested',
  HOD_REVIEW_MARK_CORRECTION: 'Mark Correction Reviewed by HoD',
  EXECUTE_MARK_CORRECTION: 'Mark Correction Approved',
  REJECT_MARK_CORRECTION: 'Mark Correction Rejected',
  EXPORT_ASSESSMENT_REPORT: 'Assessment Marks Exported',
  EXPORT_ASSESSMENT_TECHNICAL_SUMMARY: 'Assessment Summary Exported',
  CREATE_PROJECT: 'Project Registered',
  SCHEDULE_PROJECT_REVIEW: 'Project Review Scheduled',
  GRADE_PROJECT_REVIEW: 'Project Review Graded',
  PUBLISH_PROJECT_REVIEW: 'Project Review Published',
  DOCTORAL_PANEL_ASSIGN: 'Research guide assigned',
  DOCTORAL_PANEL_SUBMIT: 'Doctoral panel sent to the Dean',
  DOCTORAL_PANEL_RETURN: 'Doctoral panel returned for revision',
  DOCTORAL_PANEL_CONSTITUTE: 'Doctoral committee constituted',
  RECORD_PHD_EVALUATION: 'Ph.D. Evaluation Recorded',
  EXPORT_ADMINISTRATIVE_REPORT: 'Administrative Report Exported',
};

export function formatAuditAction(action: string): string {
  if (AUDIT_ACTION_LABELS[action]) {
    return AUDIT_ACTION_LABELS[action];
  }
  return action
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const AUDIT_MODULE_LABELS: Record<string, string> = {
  IDENTITY: 'Authentication',
  PROJECTS: 'Projects',
  PHD: 'Doctoral studies',
  SECURITY: 'Account security',
  PROFILE: 'Profile',
  ACADEMIC_DATA: 'Academics',
  LEARNING_MATERIALS: 'Learning Materials',
  TIMETABLE: 'Timetable',
  ASSESSMENT: 'Assessments & Marks',
  ADMINISTRATION: 'Administration',
};

export function formatAuditModule(module: string): string {
  return AUDIT_MODULE_LABELS[module] ?? module;
}

const AUDIT_SCOPE_LABELS: Record<AuditScope, string> = {
  OWN: 'Personal',
  DEPARTMENT: 'Department',
  ACADEMIC_WORKFLOW: 'Academic',
  SYSTEM: 'System',
};

export function formatAuditScope(scope: AuditScope): string {
  return AUDIT_SCOPE_LABELS[scope] ?? scope;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const MATERIAL_CATEGORY_LABELS: Record<string, string> = {
  LECTURE_NOTES: 'Lecture Notes',
  SLIDES: 'Slides',
  LAB_MANUAL: 'Lab Manual',
  ASSIGNMENT: 'Assignment',
  REFERENCE_MATERIAL: 'Reference Material',
  REFERENCE: 'Reference Material',
  PAST_QUESTION_PAPER: 'Past Question Paper',
  PAST_PAPER: 'Past Question Paper',
};

export function formatMaterialCategory(category: string): string {
  return (
    MATERIAL_CATEGORY_LABELS[category] ??
    category
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

const MATERIAL_STATUS_LABELS: Record<MaterialStatus, string> = {
  PUBLISHED: 'Published',
  UNPUBLISHED: 'Unpublished',
  ARCHIVED: 'Archived',
};

export function formatMaterialStatus(status: MaterialStatus): string {
  return MATERIAL_STATUS_LABELS[status] ?? status;
}

export function getFileExtension(fileName?: string | null): string {
  if (!fileName) return 'FILE';
  const idx = fileName.lastIndexOf('.');
  if (idx === -1) return 'FILE';
  return fileName.slice(idx + 1).toUpperCase();
}

const DAY_SHORT_NAMES: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

const DAY_FULL_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

export function formatDayName(dayOfWeek: number, short = false): string {
  return (short ? DAY_SHORT_NAMES[dayOfWeek] : DAY_FULL_NAMES[dayOfWeek]) ?? `Day ${dayOfWeek}`;
}

const TIMETABLE_STATUS_LABELS: Record<TimetableStatus, string> = {
  DRAFT: 'Awaiting review',
  SUBMITTED: 'Awaiting review',
  DEAN_APPROVED: 'Dean approved',
  DEAN_REJECTED: 'Returned by Dean',
  HOD_APPROVED: 'HoD Approved',
  HOD_REJECTED: 'Returned',
  PUBLISHED: 'Published',
  WITHDRAWN: 'Withdrawn',
};

export function formatTimetableStatus(status: TimetableStatus): string {
  return TIMETABLE_STATUS_LABELS[status] ?? status;
}

const CONFLICT_TYPE_LABELS: Record<ConflictType, string> = {
  FACULTY_CLASH: 'Faculty Clash',
  ROOM_CLASH: 'Room Clash',
  BATCH_CLASH: 'Batch Clash',
};

export function formatConflictType(type: ConflictType): string {
  return CONFLICT_TYPE_LABELS[type] ?? type;
}

const CHANGE_REQ_LABELS: Record<ChangeRequestStatus, string> = {
  PENDING: 'Pending',
  UNDER_REVIEW: 'Under Review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export function formatChangeRequestStatus(status: ChangeRequestStatus): string {
  return CHANGE_REQ_LABELS[status] ?? status;
}

const MARK_STATUS_LABELS: Record<MarkStatus, string> = {
  DRAFT: 'Draft',
  LOCKED: 'Locked',
  APPROVED: 'Approved',
  PUBLISHED: 'Published',
};

export function formatMarkStatus(status: MarkStatus): string {
  return MARK_STATUS_LABELS[status] ?? status;
}

const CORRECTION_STATUS_LABELS: Record<CorrectionStatus, string> = {
  REQUESTED: 'Requested',
  HOD_REVIEWED: 'HoD Reviewed',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export function formatCorrectionStatus(status: CorrectionStatus): string {
  return CORRECTION_STATUS_LABELS[status] ?? status;
}

const PROJECT_REVIEW_STATUS_LABELS: Record<ProjectReviewStatus, string> = {
  SCHEDULED: 'Scheduled',
  COMPLETED: 'Completed',
  PUBLISHED: 'Published',
};

export function formatProjectReviewStatus(status: ProjectReviewStatus): string {
  return PROJECT_REVIEW_STATUS_LABELS[status] ?? status;
}

const PHD_OUTCOME_LABELS: Record<PhdEvaluationOutcome, string> = {
  PENDING: 'Pending',
  PASS: 'Pass',
  REVISED: 'Revised',
  FAIL: 'Fail',
};

export function formatPhdOutcome(outcome: PhdEvaluationOutcome): string {
  return PHD_OUTCOME_LABELS[outcome] ?? outcome;
}

const PHD_TYPE_LABELS: Record<PhdEvaluationType, string> = {
  FIRST_SEMESTER: 'First-Semester Evaluation',
  COMPREHENSIVE_VIVA: 'Comprehensive Exam',
};

export function formatPhdEvalType(type: PhdEvaluationType): string {
  return PHD_TYPE_LABELS[type] ?? type;
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

const doctoralLabels: Record<string, string> = {
  CHAIRPERSON: 'Chairperson', CHAIR: 'Chairperson', GUIDE: 'Guide', CO_GUIDE: 'Co-guide',
  MEMBER: 'Member', SAME_DEPT_MEMBER: 'Same-department member',
  ALLIED_DEPT_MEMBER: 'Allied department member', EXTERNAL_MEMBER: 'External member',
  FULL_TIME_HTRA: 'Full-time HTRA', FULL_TIME_EXTERNAL: 'Full-time external',
  PART_TIME: 'Part-time', SYNOPSIS_THESIS: 'Synopsis & thesis',
};

export function doctoralLabel(value?: string | null) {
  if (!value) return 'Awaiting confirmation';
  return doctoralLabels[value] ?? value[0] + value.slice(1).toLowerCase().replaceAll('_', ' ');
}

/** Return the appointment- and programme-appropriate label for the Projects / Ph.D. workspace. */
export function getProjectsModuleLabel(
  assignment?: Pick<RoleAssignment, 'roleCode' | 'scopeType'> | null,
  programmeLevel?: string | null
): string {
  if (assignment?.scopeType === 'PHD_COMMITTEE') return 'Doctoral Committee';
  if (assignment?.roleCode === 'STUDENT') {
    return programmeLevel === 'PHD' ? 'My Research' : 'Projects';
  }
  return 'Projects & Research';
}

export function canViewAttendance(a?: { roleCode: string; scopeType: string } | null) {
  if (!a || ['PHD_COMMITTEE', 'PROJECT_PANEL'].includes(a.scopeType)) return false;
  return a.roleCode === 'STUDENT' || a.roleCode === 'FACULTY'
    || (a.roleCode === 'HOD' && a.scopeType === 'DEPARTMENT');
}
