import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/error.middleware.js';
import type { AuthContext } from '../types/express.js';
import { z } from 'zod';
export type Tx = Prisma.TransactionClient;
export const decision = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewNote: z.string().trim().max(500).default(''),
});
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export function deny(): never {
  throw new AppError(403, 'FORBIDDEN', 'This appointment cannot perform that action.');
}
export function conflict(reason: string): never {
  throw new AppError(409, 'CONFLICT', reason);
}
export function missing(): never {
  throw new AppError(404, 'NOT_FOUND', 'Record not found.');
}
export function active(auth: AuthContext) {
  const a =
    auth.activeAssignment ??
    auth.assignments.find((a) => a.roleCode === 'HOD') ??
    auth.assignments.find((a) => a.scopeType !== 'PHD_COMMITTEE');
  if (!a || ['PHD_COMMITTEE', 'PROJECT_PANEL'].includes(a.scopeType)) deny();
  return a;
}
export async function read<T>(tx: Tx, key: string, fallback: T[] = []): Promise<T[]> {
  const row = await tx.lmsSetting.findUnique({ where: { key } });
  return row ? (row.value as unknown as T[]) : [...fallback];
}
export async function save(tx: Tx, key: string, rows: unknown[], actorId: string) {
  const value = JSON.parse(JSON.stringify(rows));
  await tx.lmsSetting.upsert({
    where: { key },
    create: { key, value, updatedById: actorId },
    update: { value, updatedById: actorId },
  });
}
export function write<T>(fn: (tx: Tx) => Promise<T>) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRawUnsafe('SELECT 1 FROM pg_advisory_xact_lock(17201622)');
      return fn(tx);
    },
    { timeout: 15000 },
  );
}
export async function audit(
  tx: Tx,
  actorId: string,
  entityType: string,
  entityId: string,
  action: string,
  departmentId?: string | null,
) {
  await tx.auditLog.create({
    data: {
      actorId,
      action,
      entityId,
      entityType,
      departmentId,
      module:
        entityType === 'CalendarRequest'
          ? 'ACADEMIC_CALENDAR'
          : entityType === 'Attendance'
            ? 'ATTENDANCE'
            : 'TIMETABLE',
      auditScope: departmentId ? 'DEPARTMENT' : 'ACADEMIC_WORKFLOW',
    },
  });
}
export async function officers(tx: Tx, departmentId?: string) {
  const users = await tx.userRoleAssignment.findMany({
    where: {
      isActive: true,
      revokedAt: null,
      user: { isActive: true },
      scopeId: departmentId,
      scopeType: departmentId ? 'DEPARTMENT' : 'INSTITUTE',
      role: { code: departmentId ? 'HOD' : 'DEAN_ACADEMICS' },
    },
    select: { userId: true },
  });
  return users.map((u) => u.userId);
}
export async function notify(
  tx: Tx,
  ids: string[],
  entityType: string,
  entityId: string,
  title: string,
  message: string,
) {
  await tx.notification.createMany({
    data: [...new Set(ids)].map((userId) => ({
      userId,
      entityType,
      entityId,
      title,
      message,
      module: entityType === 'CalendarRequest' ? 'ACADEMIC_CALENDAR' : 'TIMETABLE',
    })),
  });
}
