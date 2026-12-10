import { randomUUID, createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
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
import { sendPasswordCode } from '../services/passwordEmail.js';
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

const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    meta: null,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many session refresh requests. Please wait a few minutes and try again.',
    },
  },
});

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    data: null,
    meta: null,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many password reset requests. Please wait 15 minutes and try again.',
    },
  },
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export function signAccessToken(userId: string, email: string, tokenVersion: number): string {
  return jwt.sign({ sub: userId, email, type: 'access', tokenVersion }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export const refreshCookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'lax' as const,
  path: '/api/v1/auth',
};
const dummyPasswordHash = bcrypt.hashSync(randomUUID(), 12);

export function signRefreshToken(userId: string, email: string, sid: string): string {
  return jwt.sign({ sub: userId, email, sid, jti: randomUUID(), type: 'refresh' }, env.JWT_REFRESH_SECRET, {
    expiresIn: `${env.JWT_REFRESH_EXPIRES_DAYS}d`,
  });
}

export function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...refreshCookieOptions,
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  });
}

function resetCodeDigest(user: { id: string; email: string; passwordHash: string }, code: string): string {
  return createHmac('sha256', env.JWT_REFRESH_SECRET)
    .update(JSON.stringify(['password-reset', user.id, user.email, user.passwordHash, code]))
    .digest('hex');
}

export async function buildEnrichedAuthResponse(auth: AuthContext) {
  const scopes = [...auth.assignments, ...auth.delegations];
  const ids = (type: ScopeType) => [...new Set(scopes.filter(s => s.scopeType === type && s.scopeId).map(s => s.scopeId!))];
  const [departments, offerings, scholars, projects, deptName, progName] = await Promise.all([
    prisma.department.findMany({ where: { id: { in: ids('DEPARTMENT') } }, select: { id: true, code: true, name: true } }),
    prisma.courseOffering.findMany({ where: { id: { in: ids('COURSE_OFFERING') } }, select: {
      id: true, section: true, course: { select: { code: true, title: true } }, semester: { select: { name: true } },
    } }),
    prisma.studentProfile.findMany({ where: { id: { in: ids('PHD_COMMITTEE') } }, select: {
      id: true, rollNumber: true, user: { select: { fullName: true } },
    } }),
    prisma.project.findMany({ where: { id: { in: ids('PROJECT_PANEL') } }, select: { id: true, title: true } }),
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

  const labels = new Map<string, string>();
  for (const d of departments) labels.set('DEPARTMENT/' + d.id, `${d.code} — ${d.name}`);
  for (const o of offerings) labels.set('COURSE_OFFERING/' + o.id, `${o.course.code} — ${o.course.title} (Sec ${o.section}, ${o.semester.name})`);
  for (const s of scholars) labels.set('PHD_COMMITTEE/' + s.id, `Ph.D. Committee — ${s.user.fullName} (${s.rollNumber})`);
  for (const p of projects) labels.set('PROJECT_PANEL/' + p.id, `Project Panel — ${p.title}`);
  function enrich<T extends { scopeType: ScopeType; scopeId: string | null }>(s: T) {
    const scopeLabel = s.scopeType === 'INSTITUTE' ? 'NIT Trichy (Institute)'
      : labels.get(s.scopeType + '/' + s.scopeId) ?? `${s.scopeType} (${s.scopeId})`;
    return { ...s, scopeLabel };
  }
  return {
    user: {
      ...auth.user,
      department: deptName,
      programme: progName,
    },
    assignments: auth.assignments.map(enrich),
    delegations: auth.delegations.map(enrich),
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

    const passwordValid = await bcrypt.compare(password, user?.passwordHash ?? dummyPasswordHash);
    if (!user || !user.isActive || !passwordValid) {
      await auditLog({
        actorId: user?.id ?? null,
        action: 'LOGIN_FAILED',
        module: 'IDENTITY',
        auditScope: AuditScope.OWN,
        entityType: 'User',
        entityId: user?.id ?? null,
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

    const accessToken = signAccessToken(user.id, user.email, authContext.user.tokenVersion);
    const sid = randomUUID();
    const refreshToken = signRefreshToken(user.id, user.email, sid);
    await prisma.refreshSession.create({ data: { id: sid, userId: user.id, tokenHash: tokenHash(refreshToken),
      expiresAt: new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86400000) } });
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

router.post('/refresh', refreshLimiter, async (req: Request, res: Response, next) => {
  try {
    const token = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      sendError(res, 401, 'NO_REFRESH_TOKEN', 'Refresh token cookie is missing.');
      return;
    }

    let decoded: jwt.JwtPayload;
    try {
      decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    } catch {
      res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions);
      sendError(res, 401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
      return;
    }

    if (decoded.type !== 'refresh' || !decoded.sub || typeof decoded.sid !== 'string') {
      sendError(res, 401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token payload.');
      return;
    }

    const authContext = await loadAuthContext(decoded.sub);
    if (!authContext) {
      res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions);
      sendError(res, 401, 'ACCOUNT_INACTIVE', 'Account is inactive or not found.');
      return;
    }

    const accessToken = signAccessToken(
      authContext.user.id,
      authContext.user.email,
      authContext.user.tokenVersion
    );
    const newRefreshToken = signRefreshToken(authContext.user.id, authContext.user.email, decoded.sid);
    const rotated = await prisma.refreshSession.updateMany({
      where: { id: decoded.sid, userId: decoded.sub, tokenHash: tokenHash(token), revoked: false, expiresAt: { gt: new Date() } },
      data: { tokenHash: tokenHash(newRefreshToken), expiresAt: new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86400000) },
    });
    if (!rotated.count) {
      await prisma.refreshSession.updateMany({ where: { id: decoded.sid, userId: decoded.sub }, data: { revoked: true } });
      res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions);
      throw new AppError(401, 'SESSION_REVOKED', 'Sign in again to continue.');
    }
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

router.post('/forgot-password/code', forgotPasswordLimiter, async (req: Request, res: Response, next) => {
  try {
    const { email } = z.object({ email: z.string().trim().email() }).parse(req.body);
    const normalizedEmail = email.toLowerCase();
    const devConsoleHint =
      !process.env.SMTP_HOST && ['development', 'test'].includes(env.NODE_ENV);

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, email: true, passwordHash: true, isActive: true },
    });

    if (user && user.isActive) {
      const code = randomInt(1000000).toString().padStart(6, '0');
      const digest = resetCodeDigest(user, code);
      const inserted = await prisma.$executeRaw`
        INSERT INTO password_change_codes (user_id, digest, issued_at, expires_at)
        VALUES (${user.id}, ${digest}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + interval '10 minutes')
        ON CONFLICT (user_id) DO UPDATE SET digest = EXCLUDED.digest, issued_at = EXCLUDED.issued_at,
          expires_at = EXCLUDED.expires_at, attempts = 0
        WHERE password_change_codes.issued_at <= CURRENT_TIMESTAMP - interval '60 seconds'`;
      if (inserted) {
        try {
          await sendPasswordCode(user.email, code, 'reset');
        } catch (error) {
          await prisma.$executeRaw`DELETE FROM password_change_codes WHERE user_id = ${user.id} AND digest = ${digest}`;
          throw error;
        }
      }
    }

    sendSuccess(res, { requested: true, devConsoleHint });
  } catch (err) {
    next(err);
  }
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email().transform((v) => v.toLowerCase()),
  code: z.string().regex(/^\d{6}$/, 'Enter the six-digit verification code.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

router.post('/forgot-password/reset', forgotPasswordLimiter, async (req: Request, res: Response, next) => {
  try {
    const input = resetPasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email: input.email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        isActive: true,
        facultyProfile: { select: { departmentId: true } },
        studentProfile: { select: { departmentId: true } },
      },
    });

    if (!user || !user.isActive) {
      throw new AppError(400, 'INVALID_RESET_CODE', 'Invalid or expired verification code.');
    }

    const nextHash = await bcrypt.hash(input.newPassword, 12);
    const deptId = user.facultyProfile?.departmentId ?? user.studentProfile?.departmentId ?? null;

    const resetOk = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ digest: string }[]>`
        UPDATE password_change_codes SET attempts = attempts + 1 WHERE user_id = ${user.id}
        AND attempts < 5 AND expires_at > CURRENT_TIMESTAMP RETURNING digest`;
      if (
        !rows.length ||
        !timingSafeEqual(Buffer.from(rows[0].digest), Buffer.from(resetCodeDigest(user, input.code)))
      ) {
        return false;
      }
      const updated = await tx.user.updateMany({
        where: { id: user.id, email: user.email, passwordHash: user.passwordHash, isActive: true },
        data: { passwordHash: nextHash, tokenVersion: { increment: 1 } },
      });
      if (!updated.count) return false;
      await tx.$executeRaw`DELETE FROM password_change_codes WHERE user_id = ${user.id}`;
      await tx.refreshSession.updateMany({
        where: { userId: user.id, revoked: false },
        data: { revoked: true },
      });
      await auditLog({
        tx,
        actorId: user.id,
        action: 'RESET_PASSWORD',
        module: 'IDENTITY',
        auditScope: AuditScope.OWN,
        departmentId: deptId,
        entityType: 'User',
        entityId: user.id,
        req,
      });
      return true;
    });

    if (!resetOk) {
      throw new AppError(400, 'INVALID_RESET_CODE', 'Invalid or expired verification code.');
    }

    res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions);
    sendSuccess(res, { passwordReset: true });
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
          env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }
        ) as { sub: string };
        actorId = decoded.sub;
      } catch {
        // Ignore expired token during logout
      }
    }

    const refresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof refresh === 'string') {
      let session: jwt.JwtPayload | undefined;
      try { session = jwt.verify(refresh, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload; }
      catch { /* Expired cookies can still be cleared locally. */ }
      if (session?.type === 'refresh' && typeof session.sid === 'string' && session.sub)
        await prisma.refreshSession.updateMany({ where: { id: session.sid, userId: session.sub }, data: { revoked: true } });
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

    res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions);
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
