import bcrypt from 'bcrypt';
import { AuditScope, ScopeType } from '@prisma/client';
import { Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { sendError, sendSuccess } from '../lib/response.js';
import { authenticate, loadAuthContext } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error.middleware.js';
import { auditLog } from '../services/audit.service.js';
import { AuthContext } from '../types/express.d.js';

const router = Router();

const REFRESH_COOKIE_NAME = 'lms_nitt_refresh';

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    meta: null,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many login attempts. Please wait 15 minutes and try again.',
    },
  },
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function signAccessToken(userId: string, email: string): string {
  return jwt.sign({ sub: userId, email, type: 'access' }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

function signRefreshToken(userId: string, email: string): string {
  return jwt.sign({ sub: userId, email, type: 'refresh' }, env.JWT_REFRESH_SECRET, {
    expiresIn: `${env.JWT_REFRESH_EXPIRES_DAYS}d`,
  });
}

function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  });
}

async function resolveScopeLabel(scopeType: ScopeType, scopeId: string | null): Promise<string> {
  if (scopeType === ScopeType.INSTITUTE || !scopeId) {
    return 'NIT Trichy (Institute)';
  }

  if (scopeType === ScopeType.DEPARTMENT) {
    const dept = await prisma.department.findUnique({
      where: { id: scopeId },
      select: { code: true, name: true },
    });
    return dept ? `${dept.code} — ${dept.name}` : `Department (${scopeId})`;
  }

  if (scopeType === ScopeType.COURSE_OFFERING) {
    const offering = await prisma.courseOffering.findUnique({
      where: { id: scopeId },
      select: {
        section: true,
        course: { select: { code: true, title: true } },
        semester: { select: { name: true } },
      },
    });
    return offering
      ? `${offering.course.code} — ${offering.course.title} (Sec ${offering.section}, ${offering.semester.name})`
      : `Course Offering (${scopeId})`;
  }

  if (scopeType === ScopeType.PHD_COMMITTEE) {
    const student = await prisma.studentProfile.findUnique({
      where: { id: scopeId },
      select: {
        rollNumber: true,
        user: { select: { fullName: true } },
      },
    });
    return student
      ? `Ph.D. Committee — ${student.user.fullName} (${student.rollNumber})`
      : `Ph.D. Committee (${scopeId})`;
  }

  if (scopeType === ScopeType.PROJECT_PANEL) {
    const project = await prisma.project.findUnique({
      where: { id: scopeId },
      select: { title: true },
    });
    return project ? `Project Panel — ${project.title}` : `Project Panel (${scopeId})`;
  }

  return `${scopeType} (${scopeId})`;
}

export async function buildEnrichedAuthResponse(auth: AuthContext) {
  const [enrichedAssignments, enrichedDelegations, deptName, progName] = await Promise.all([
    Promise.all(
      auth.assignments.map(async (a) => ({
        ...a,
        scopeLabel: await resolveScopeLabel(a.scopeType, a.scopeId),
      }))
    ),
    Promise.all(
      auth.delegations.map(async (d) => ({
        ...d,
        scopeLabel: await resolveScopeLabel(d.scopeType, d.scopeId),
      }))
    ),
    auth.user.studentProfile?.departmentId || auth.user.facultyProfile?.departmentId
      ? prisma.department.findUnique({
          where: {
            id: (auth.user.studentProfile?.departmentId ??
              auth.user.facultyProfile?.departmentId)!,
          },
          select: { id: true, code: true, name: true },
        })
      : Promise.resolve(null),
    auth.user.studentProfile?.programmeId
      ? prisma.programme.findUnique({
          where: { id: auth.user.studentProfile.programmeId },
          select: { id: true, code: true, name: true, level: true },
        })
      : Promise.resolve(null),
  ]);

  return {
    user: {
      ...auth.user,
      department: deptName,
      programme: progName,
    },
    assignments: enrichedAssignments,
    delegations: enrichedDelegations,
    permissions: Array.from(auth.permissionSet).sort(),
  };
}

router.post('/login', loginLimiter, async (req: Request, res: Response, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        isActive: true,
      },
    });

    if (!user) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid institutional email or password.');
    }

    if (!user.isActive) {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'Your institutional account is deactivated.');
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      await auditLog({
        actorId: user.id,
        action: 'LOGIN_FAILED',
        module: 'IDENTITY',
        auditScope: AuditScope.OWN,
        entityType: 'User',
        entityId: user.id,
        newValue: { email: normalizedEmail, reason: 'Invalid password' },
        req,
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid institutional email or password.');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const authContext = await loadAuthContext(user.id);
    if (!authContext) {
      throw new AppError(401, 'ACCOUNT_INACTIVE', 'Unable to load active account context.');
    }

    const accessToken = signAccessToken(user.id, user.email);
    const refreshToken = signRefreshToken(user.id, user.email);
    setRefreshCookie(res, refreshToken);

    const deptId =
      authContext.user.facultyProfile?.departmentId ??
      authContext.user.studentProfile?.departmentId ??
      null;

    await auditLog({
      actorId: user.id,
      action: 'LOGIN_SUCCESS',
      module: 'IDENTITY',
      auditScope: AuditScope.OWN,
      departmentId: deptId,
      entityType: 'User',
      entityId: user.id,
      newValue: { email: user.email },
      req,
    });

    const payload = await buildEnrichedAuthResponse(authContext);
    sendSuccess(res, {
      accessToken,
      ...payload,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req: Request, res: Response, next) => {
  try {
    const token = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      sendError(res, 401, 'NO_REFRESH_TOKEN', 'Refresh token cookie is missing.');
      return;
    }

    let decoded: { sub: string; email: string; type: string };
    try {
      decoded = jwt.verify(token, env.JWT_REFRESH_SECRET) as {
        sub: string;
        email: string;
        type: string;
      };
    } catch {
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
      sendError(res, 401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
      return;
    }

    if (decoded.type !== 'refresh' || !decoded.sub) {
      sendError(res, 401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token payload.');
      return;
    }

    const authContext = await loadAuthContext(decoded.sub);
    if (!authContext) {
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
      sendError(res, 401, 'ACCOUNT_INACTIVE', 'Account is inactive or not found.');
      return;
    }

    const accessToken = signAccessToken(authContext.user.id, authContext.user.email);
    const newRefreshToken = signRefreshToken(authContext.user.id, authContext.user.email);
    setRefreshCookie(res, newRefreshToken);

    const payload = await buildEnrichedAuthResponse(authContext);
    sendSuccess(res, {
      accessToken,
      ...payload,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req: Request, res: Response, next) => {
  try {
    let actorId: string | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const decoded = jwt.verify(
          authHeader.slice('Bearer '.length).trim(),
          env.JWT_ACCESS_SECRET
        ) as { sub: string };
        actorId = decoded.sub;
      } catch {
        // Ignore expired token during logout
      }
    }

    if (actorId) {
      await auditLog({
        actorId,
        action: 'LOGOUT',
        module: 'IDENTITY',
        auditScope: AuditScope.OWN,
        entityType: 'User',
        entityId: actorId,
        req,
      });
    }

    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
    sendSuccess(res, { loggedOut: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req: Request, res: Response, next) => {
  try {
    const payload = await buildEnrichedAuthResponse(req.auth!);
    sendSuccess(res, payload);
  } catch (err) {
    next(err);
  }
});

export default router;
