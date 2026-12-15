import { Prisma, PrismaClient, RoleCode, ScopeType } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/error.middleware.js';

type DbClient = PrismaClient | Prisma.TransactionClient;

export const ALLOWED_ROLE_SCOPES: Record<RoleCode, readonly ScopeType[]> = {
  DIRECTOR: [],
  REGISTRAR: [],
  ADMIN: [ScopeType.INSTITUTE],
  DEAN_ACADEMICS: [ScopeType.INSTITUTE],
  HOD: [ScopeType.DEPARTMENT],
  STUDENT: [ScopeType.DEPARTMENT],
  FACULTY: [
    ScopeType.DEPARTMENT,
    ScopeType.COURSE_OFFERING,
    ScopeType.PROJECT_PANEL,
    ScopeType.PHD_COMMITTEE,
  ],
};

export function isRoleScopeCombinationAllowed(
  roleCode: RoleCode,
  scopeType: ScopeType,
  scopeId: string | null
): boolean {
  if (!ALLOWED_ROLE_SCOPES[roleCode].includes(scopeType)) {
    return false;
  }
  return scopeType === ScopeType.INSTITUTE ? scopeId === null : Boolean(scopeId);
}

/**
 * Validates that (roleCode, scopeType, scopeId) is a permitted role-scope combination
 * and that any required target entity actually exists in the database.
 */
export async function validateRoleScopeTarget(
  roleCode: RoleCode,
  scopeType: ScopeType,
  scopeId: string | null | undefined,
  db: DbClient = prisma
): Promise<string | null> {
  const allowedScopes = ALLOWED_ROLE_SCOPES[roleCode] ?? [];
  if (!allowedScopes.includes(scopeType)) {
    throw new AppError(
      400,
      'INVALID_ROLE_SCOPE',
      `Role '${roleCode}' cannot be assigned with scopeType '${scopeType}'.`
    );
  }

  if (scopeType === ScopeType.INSTITUTE) {
    if (scopeId) {
      throw new AppError(
        400,
        'INVALID_SCOPE_TARGET',
        "scopeId must not be set for scopeType 'INSTITUTE'."
      );
    }
    return null;
  }

  if (!scopeId) {
    throw new AppError(
      400,
      'SCOPE_ID_REQUIRED',
      `scopeId is required for scopeType '${scopeType}'.`
    );
  }

  switch (scopeType) {
    case ScopeType.DEPARTMENT: {
      const dept = await db.department.findUnique({ where: { id: scopeId }, select: { id: true } });
      if (!dept) {
        throw new AppError(404, 'SCOPE_NOT_FOUND', 'Target department does not exist.');
      }
      return dept.id;
    }
    case ScopeType.COURSE_OFFERING: {
      const offering = await db.courseOffering.findUnique({
        where: { id: scopeId },
        select: { id: true },
      });
      if (!offering) {
        throw new AppError(404, 'SCOPE_NOT_FOUND', 'Target course offering does not exist.');
      }
      return offering.id;
    }
    case ScopeType.PROJECT_PANEL: {
      const project = await db.project.findUnique({ where: { id: scopeId }, select: { id: true } });
      if (!project) {
        throw new AppError(404, 'SCOPE_NOT_FOUND', 'Target project does not exist.');
      }
      return project.id;
    }
    case ScopeType.PHD_COMMITTEE: {
      const scholar = await db.studentProfile.findUnique({
        where: { id: scopeId },
        select: { id: true },
      });
      if (!scholar) {
        throw new AppError(
          404,
          'SCOPE_NOT_FOUND',
          'Target Ph.D. scholar profile does not exist.'
        );
      }
      return scholar.id;
    }
  }
}
