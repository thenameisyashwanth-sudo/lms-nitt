import { AuditScope, Prisma } from '@prisma/client';
import { Request } from 'express';
import { prisma } from '../lib/prisma.js';

export interface AuditLogInput {
  actorId?: string | null;
  action: string;
  module: string;
  auditScope: AuditScope;
  departmentId?: string | null;
  entityType: string;
  entityId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  req?: Request;
  tx?: Prisma.TransactionClient;
}

function sanitizeAuditValue(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.JsonNull;

  const redact = (obj: unknown): unknown => {
    if (Array.isArray(obj)) {
      return obj.map(redact);
    }
    if (obj && typeof obj === 'object') {
      if (obj instanceof Date) {
        return obj.toISOString();
      }
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
        if (key === 'passwordHash' || key === 'password' || key === 'refreshToken') {
          out[key] = '[REDACTED]';
        } else {
          out[key] = redact(val);
        }
      }
      return out;
    }
    return obj;
  };

  return redact(value) as Prisma.InputJsonValue;
}

export function extractRequestMeta(req?: Request): {
  ipAddress: string | null;
  userAgent: string | null;
} {
  if (!req) {
    return { ipAddress: null, userAgent: null };
  }
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.ip || req.socket?.remoteAddress || null;
  const userAgent =
    typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;

  return { ipAddress: ip, userAgent };
}

export async function auditLog(input: AuditLogInput): Promise<void> {
  const client = input.tx ?? prisma;
  const reqMeta = extractRequestMeta(input.req);

  await client.auditLog.create({
    data: {
      actorId: input.actorId ?? input.req?.auth?.user.id ?? null,
      action: input.action,
      module: input.module,
      auditScope: input.auditScope,
      departmentId: input.departmentId ?? null,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      oldValue: sanitizeAuditValue(input.oldValue),
      newValue: sanitizeAuditValue(input.newValue),
      ipAddress: input.ipAddress ?? reqMeta.ipAddress,
      userAgent: input.userAgent ?? reqMeta.userAgent,
    },
  });
}
