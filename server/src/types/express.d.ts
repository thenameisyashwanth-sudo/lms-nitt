import { RoleCode, ScopeType } from '@prisma/client';

export interface ActiveRoleAssignment {
  id: string;
  roleId: string;
  roleCode: RoleCode;
  roleName: string;
  scopeType: ScopeType;
  scopeId: string | null;
  permissions: string[];
}

export interface ActiveDelegation {
  id: string;
  delegatorId: string;
  permissionCode: string;
  scopeType: ScopeType;
  scopeId: string | null;
  validFrom: Date;
  validUntil: Date | null;
  reason: string | null;
}

export interface AuthContext {
  activeAssignment?: ActiveRoleAssignment;
  hasDeanAppointment?: boolean;
  user: {
    id: string;
    email: string;
    tokenVersion: number;
    fullName: string;
    phone: string | null;
    avatarUrl: string | null;
    isActive: boolean;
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
  };
  assignments: ActiveRoleAssignment[];
  delegations: ActiveDelegation[];
  permissionSet: Set<string>;
}

export interface AuthMatch {
  permissionCode: string;
  viaDelegation: boolean;
  assignmentId?: string;
  delegationId?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      authMatch?: AuthMatch;
    }
  }
}

export {};
