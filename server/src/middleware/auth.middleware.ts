import { RoleCode, ScopeType } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { resolveCanonicalPermissionCode } from '../rbac/permissions.js';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { sendError } from '../lib/response.js';
import { ActiveDelegation, ActiveRoleAssignment, AuthContext, AuthMatch } from '../types/express.d.js';
import { isRoleScopeCombinationAllowed } from '../services/roleScope.js';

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

  const assignments: ActiveRoleAssignment[] = user.roleAssignments
    .map((a) => ({
      id: a.id,
      roleId: a.roleId,
      roleCode: a.role.code,
      roleName: a.role.name,
      scopeType: a.scopeType,
      scopeId: a.scopeId,
      permissions: a.role.permissions.map((rp) => rp.permission.code),
    }))
    .filter((assignment) =>
      isRoleScopeCombinationAllowed(
        assignment.roleCode,
        assignment.scopeType,
        assignment.scopeId
      )
    );

  // Table D requires direct committee membership or the Dean, including for legacy grants.
  const delegations: ActiveDelegation[] = user.delegationsReceived.map(d => ({
    ...d, permissionCode: resolveCanonicalPermissionCode(d.permissionCode),
  })).filter(d => !restrictedPermissions.has(d.permissionCode));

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

    const activeAssignmentId = req.get('x-active-role-assignment');
    if (activeAssignmentId) {
      if (!authContext.assignments.some((assignment) => assignment.id === activeAssignmentId)) {
        sendError(
          res,
          400,
          'INVALID_ACTIVE_ROLE_ASSIGNMENT',
          'The selected workspace role is not an active assignment for this account.'
        );
        return;
      }
      authContext.activeAssignmentId = activeAssignmentId;
    }

    req.auth = authContext;
    next();
  } catch (err) {
    next(err);
  }
}

export function getWorkspaceAuthContext(auth: AuthContext): AuthContext {
  if (!auth.activeAssignmentId) return auth;
  const activeAssignment = auth.assignments.find(
    (assignment) => assignment.id === auth.activeAssignmentId
  );
  // Keep the permission union intact; this only selects role-derived workspace context.
  return activeAssignment ? { ...auth, assignments: [activeAssignment] } : auth;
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

  // Non-institute scopes without a concrete target scopeId must never grant access
  if (!holderScopeId) {
    return false;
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
    if (
      !isRoleScopeCombinationAllowed(
        assignment.roleCode,
        assignment.scopeType,
        assignment.scopeId
      )
    ) {
      continue;
    }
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
  'phd:record_first_semester', 'phd:record_comprehensive_viva',
  'student_records:read', 'user:create', 'user:edit', 'audit:view_system',
  'role:assign', 'role:revoke', 'delegation:manage', 'user:delete', 'settings:manage', 'marks:execute_correction',
]);
