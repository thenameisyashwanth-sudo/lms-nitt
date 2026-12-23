import { RoleCode, ScopeType } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { sendError } from '../lib/response.js';
import { ActiveDelegation, ActiveRoleAssignment, AuthContext, AuthMatch } from '../types/express.d.js';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  type: 'access';
  tokenVersion?: number;
}

export interface ScopeRequirement {
  scopeType: ScopeType;
  scopeId?: string | null;
  departmentId?: string | null;
}

export type ScopeResolver = (
  req: Request
) => Promise<ScopeRequirement | ScopeRequirement[] | null> | ScopeRequirement | ScopeRequirement[] | null;

export async function loadAuthContext(userId: string): Promise<AuthContext | null> {
  const now = new Date();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      tokenVersion: true,
      fullName: true,
      phone: true,
      avatarUrl: true,
      isActive: true,
      studentProfile: {
        select: {
          id: true,
          rollNumber: true,
          departmentId: true,
          programmeId: true,
          admissionYear: true,
          currentSemester: true,
          section: true,
        },
      },
      facultyProfile: {
        select: {
          id: true,
          employeeCode: true,
          designation: true,
          departmentId: true,
        },
      },
      roleAssignments: {
        where: {
          isActive: true,
          revokedAt: null,
        },
        select: {
          id: true,
          roleId: true,
          scopeType: true,
          scopeId: true,
          role: {
            select: {
              code: true,
              name: true,
              permissions: {
                select: {
                  permission: {
                    select: { code: true },
                  },
                },
              },
            },
          },
        },
      },
      delegationsReceived: {
        where: {
          isRevoked: false,
          validFrom: { lte: now },
          OR: [{ validUntil: null }, { validUntil: { gt: now } }],
        },
        select: {
          id: true,
          delegatorId: true,
          permissionCode: true,
          scopeType: true,
          scopeId: true,
          validFrom: true,
          validUntil: true,
          reason: true,
        },
      },
    },
  });

  if (!user || !user.isActive) {
    return null;
  }

  const assignments: ActiveRoleAssignment[] = user.roleAssignments.filter(a=>!['DIRECTOR','REGISTRAR'].includes(a.role.code)).map((a) => ({
    id: a.id,
    roleId: a.roleId,
    roleCode: a.role.code,
    roleName: a.role.code==='ADMIN'?'Superuser (Admin)':a.role.name,
    scopeType: a.scopeType,
    scopeId: a.scopeId,
    // Older seeds granted the reviewing office the submission permission.
    permissions: a.role.permissions.map((rp) => rp.permission.code).concat(a.role.code==='HOD'?['timetable:withdraw']:[])
      .filter(code => !code.startsWith('material:') || ['STUDENT','FACULTY'].includes(a.role.code) && !['PROJECT_PANEL','PHD_COMMITTEE'].includes(a.scopeType))
      .filter(code => !['timetable:approve','timetable:submit'].includes(code) && (a.role.code !== 'DEAN_ACADEMICS' || !['timetable:request_change','timetable:withdraw'].includes(code)) && (a.role.code!=='HOD'||code!=='timetable:request_change') && (a.role.code!=='STUDENT'||code!=='timetable:request_change')),
  }));

  if (!assignments.length && user.roleAssignments.length) return null;
  // Table D requires direct committee membership or the Dean, including for legacy grants.
  const delegations: ActiveDelegation[] = user.delegationsReceived.map(d => ({
    ...d, permissionCode: resolveCanonicalPermissionCode(d.permissionCode),
  })).filter(d => !d.permissionCode.startsWith('material:') && !restrictedPermissions.has(d.permissionCode));

  const permissionSet = new Set<string>();
  for (const assignment of assignments) {
    for (const perm of assignment.permissions) {
      permissionSet.add(perm);
    }
  }
  for (const delegation of delegations) {
    permissionSet.add(delegation.permissionCode);
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      tokenVersion: user.tokenVersion,
      fullName: user.fullName,
      phone: user.phone,
      avatarUrl: user.avatarUrl,
      isActive: user.isActive,
      studentProfile: user.studentProfile,
      facultyProfile: user.facultyProfile,
    },
    assignments,
    delegations,
    permissionSet,
  };
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authentication token is required.');
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authentication token is missing.');
    return;
  }

  let payload: AccessTokenPayload;
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessTokenPayload;
    if (!decoded || decoded.type !== 'access' || !decoded.sub) {
      sendError(res, 401, 'INVALID_TOKEN', 'Invalid access token.');
      return;
    }
    payload = decoded;
  } catch {
    sendError(res, 401, 'TOKEN_EXPIRED_OR_INVALID', 'Access token is invalid or expired.');
    return;
  }

  try {
    const authContext = await loadAuthContext(payload.sub);
    if (!authContext) {
      sendError(res, 401, 'ACCOUNT_INACTIVE', 'User account is inactive or no longer exists.');
      return;
    }
    if (
      typeof payload.tokenVersion !== 'number' ||
      payload.tokenVersion !== authContext.user.tokenVersion
    ) {
      sendError(
        res,
        401,
        'TOKEN_REVOKED',
        'Your session has been revoked or expired. Please sign in again.'
      );
      return;
    }

    const appointmentId = req.get('X-Active-Assignment');
    if (appointmentId !== undefined && req.baseUrl !== '/api/v1/auth') {
      const selected = authContext.assignments.find(a => a.id === appointmentId);
      if (!selected) {
        sendError(res, 403, 'INVALID_APPOINTMENT', 'This appointment is no longer available.');
        return;
      }
      const committee = selected.scopeType === ScopeType.PHD_COMMITTEE;
      const doctoral = req.baseUrl === '/api/v1/phd';
      if (committee && !doctoral && !['/api/v1/calendar', '/api/v1/notifications', '/api/v1/profile', '/api/v1/audit-logs'].includes(req.baseUrl.toLowerCase())) {
        sendError(res, 403, 'FORBIDDEN', 'Switch to a teaching or department appointment to access this page.');
        return;
      }
      authContext.activeAssignment = selected;
      authContext.hasDeanAppointment = authContext.assignments.some(a => a.roleCode === RoleCode.DEAN_ACADEMICS);
      const assignments = [selected];
      // Keep independently verified supervision and in-department committee duties.
      const teaching = selected.roleCode === RoleCode.FACULTY && !committee;
      const head = selected.roleCode === RoleCode.HOD;
      if (authContext.user.facultyProfile && ((doctoral && (teaching || head)) ||
          (teaching && req.baseUrl === '/api/v1/dashboard'))) {
        const memberships = await prisma.phdScholarCommittee.findMany({
          where: {
            facultyId: authContext.user.facultyProfile.id,
            studentId: { in: activeCommitteeIds(authContext) },
            ...(head
              ? { student: { departmentId: selected.scopeId ?? undefined } }
              : { committeeRole: { in: ['GUIDE', 'CO_GUIDE'] } }),
          },
          select: { studentId: true },
        });
        assignments.push(...authContext.assignments.filter(a =>
          a.roleCode === RoleCode.FACULTY && a.scopeType === ScopeType.PHD_COMMITTEE &&
          memberships.some(s => s.studentId === a.scopeId)));
      }
      authContext.assignments = assignments;
      if (committee) authContext.delegations = [];
      authContext.permissionSet = new Set([
        ...selected.permissions,
        ...authContext.delegations.map(d => d.permissionCode),
      ]);
      if (req.baseUrl !== '/api/v1/profile') {
        if (selected.roleCode !== RoleCode.STUDENT) authContext.user.studentProfile = null;
        if (selected.roleCode !== RoleCode.FACULTY && !(head && (doctoral || req.baseUrl === '/api/v1/projects'))) {
          authContext.user.facultyProfile = null;
        }
      }
    }
    if (['/api/v1/materials','/api/v1/attendance'].includes(req.baseUrl.toLowerCase())) {
      const role = authContext.activeAssignment ?? authContext.assignments.find(a=>['HOD','ADMIN','DEAN_ACADEMICS'].includes(a.roleCode)) ?? authContext.assignments.find(a=>!['PHD_COMMITTEE','PROJECT_PANEL'].includes(a.scopeType));
      const head=req.baseUrl.toLowerCase()==='/api/v1/attendance' && role?.roleCode==='HOD' && role.scopeType==='DEPARTMENT' && !!role.scopeId;
      if(head){authContext.user.facultyProfile=null;authContext.user.studentProfile=null}
      if(!role || (!head && !['STUDENT','FACULTY'].includes(role.roleCode)) || ['PROJECT_PANEL','PHD_COMMITTEE'].includes(role.scopeType)){sendError(res,403,'FORBIDDEN','Switch to a teaching or student appointment.');return}
      authContext.activeAssignment=role;
      authContext.assignments=[role];
      if(role.roleCode==='STUDENT') authContext.user.facultyProfile=null;
      else authContext.user.studentProfile=null;
    }
    req.auth = authContext;
    next();
  } catch (err) {
    next(err);
  }
}

function scopeMatches(
  holderScopeType: ScopeType,
  holderScopeId: string | null,
  reqScope: ScopeRequirement
): boolean {
  // Institute-wide scope grants access across all lower scopes
  if (holderScopeType === ScopeType.INSTITUTE) {
    return true;
  }

  // Exact scope match (e.g. DEPARTMENT + deptId, COURSE_OFFERING + offeringId, PHD_COMMITTEE + studentId)
  if (holderScopeType === reqScope.scopeType) {
    if (reqScope.scopeId === undefined || reqScope.scopeId === null) {
      return true;
    }
    return holderScopeId === reqScope.scopeId;
  }

  // Department-level authority covers child resources belonging to that department when departmentId is supplied
  if (
    holderScopeType === ScopeType.DEPARTMENT &&
    reqScope.departmentId &&
    holderScopeId === reqScope.departmentId
  ) {
    return true;
  }

  return false;
}

export function findAuthorizationMatch(
  auth: AuthContext,
  permissionCode: string,
  requiredScopes: ScopeRequirement[] | null
): AuthMatch | null {
  // 1. Check active scoped role assignments
  for (const assignment of auth.assignments) {
    if (!assignment.permissions.includes(permissionCode)) {
      continue;
    }

    if (!requiredScopes || requiredScopes.length === 0) {
      return {
        permissionCode,
        viaDelegation: false,
        assignmentId: assignment.id,
      };
    }

    const matchesAny = requiredScopes.some((reqScope) =>
      scopeMatches(assignment.scopeType, assignment.scopeId, reqScope)
    );
    if (matchesAny) {
      return {
        permissionCode,
        viaDelegation: false,
        assignmentId: assignment.id,
      };
    }
  }

  // 2. Check active non-expired explicit delegations
  for (const delegation of auth.delegations) {
    if (delegation.permissionCode !== permissionCode) {
      continue;
    }

    if (!requiredScopes || requiredScopes.length === 0) {
      return {
        permissionCode,
        viaDelegation: true,
        delegationId: delegation.id,
      };
    }

    const matchesAny = requiredScopes.some((reqScope) =>
      scopeMatches(delegation.scopeType, delegation.scopeId, reqScope)
    );
    if (matchesAny) {
      return {
        permissionCode,
        viaDelegation: true,
        delegationId: delegation.id,
      };
    }
  }

  return null;
}

/**
 * Zero-Trust Scoped RBAC + Delegation Middleware.
 * Evaluates the union of active UserRoleAssignment[] and active non-expired Delegation[].
 */
export function authorize(permissionCode: string, resolveScope?: ScopeResolver) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }

    try {
      let requiredScopes: ScopeRequirement[] | null = null;
      if (resolveScope) {
        const resolved = await resolveScope(req);
        if (!resolved || (Array.isArray(resolved) && !resolved.length)) {
          sendError(res, 404, 'SCOPE_NOT_FOUND', 'The requested resource scope could not be resolved.');
          return;
        }
        requiredScopes = Array.isArray(resolved) ? resolved : [resolved];
      }

      const match = findAuthorizationMatch(req.auth, permissionCode, requiredScopes);
      if (!match) {
        sendError(
          res,
          403,
          'FORBIDDEN',
          `Access denied: missing scoped permission '${permissionCode}'.`
        );
        return;
      }

      req.authMatch = match;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Grants access if the caller holds at least one of the specified permissions within scope.
 */
export function authorizeAny(permissionCodes: string[], resolveScope?: ScopeResolver) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }

    try {
      let requiredScopes: ScopeRequirement[] | null = null;
      if (resolveScope) {
        const resolved = await resolveScope(req);
        if (!resolved || (Array.isArray(resolved) && !resolved.length)) {
          sendError(res, 404, 'SCOPE_NOT_FOUND', 'The requested resource scope could not be resolved.');
          return;
        }
        requiredScopes = Array.isArray(resolved) ? resolved : [resolved];
      }

      for (const code of permissionCodes) {
        const match = findAuthorizationMatch(req.auth, code, requiredScopes);
        if (match) {
          req.authMatch = match;
          next();
          return;
        }
      }

      sendError(
        res,
        403,
        'FORBIDDEN',
        `Access denied: requires one of [${permissionCodes.join(', ')}] in scope.`
      );
      return;
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Helper: Returns department IDs the caller is authorized to access for a given permission.
 * Returns 'INSTITUTE' if caller has institute-wide access.
 */
export function getAuthorizedDepartments(
  auth: AuthContext,
  permissionCode: string
): 'INSTITUTE' | string[] {
  const deptIds = new Set<string>();

  for (const a of auth.assignments) {
    if (!a.permissions.includes(permissionCode)) continue;
    if (a.scopeType === ScopeType.INSTITUTE) return 'INSTITUTE';
    if (a.scopeType === ScopeType.DEPARTMENT && a.scopeId) {
      deptIds.add(a.scopeId);
    }
  }

  for (const d of auth.delegations) {
    if (d.permissionCode !== permissionCode) continue;
    if (d.scopeType === ScopeType.INSTITUTE) return 'INSTITUTE';
    if (d.scopeType === ScopeType.DEPARTMENT && d.scopeId) {
      deptIds.add(d.scopeId);
    }
  }

  return Array.from(deptIds);
}

export function activeCommitteeIds(auth: AuthContext): string[] {
  return auth.assignments.flatMap(a =>
    a.scopeType === ScopeType.PHD_COMMITTEE && a.scopeId && a.roleCode === RoleCode.FACULTY
      ? [a.scopeId] : []
  );
}

export const restrictedPermissions = new Set([
  'timetable:create_draft', 'timetable:edit_draft', 'timetable:submit', 'timetable:approve', 'timetable:publish',
  'phd:record_first_semester', 'phd:record_comprehensive_viva',
  'student_records:read', 'user:create', 'user:edit', 'audit:view_system',
  'role:assign', 'role:revoke', 'delegation:manage', 'user:delete', 'settings:manage', 'marks:execute_correction',
]);
