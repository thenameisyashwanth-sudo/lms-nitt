import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { ensureRoles, ensureSettings } from './baseline.js';

const prisma = new PrismaClient();
try {
  const email = z.string().email().parse(process.env.BOOTSTRAP_ADMIN_EMAIL).trim().toLowerCase();
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(7419365)`;
    const { roleMap } = await ensureRoles(tx);
    let admin = await tx.user.findUnique({ where: { email }, include: { roleAssignments: true } });
    const roleId = roleMap.get('ADMIN')!;
    if (admin) {
      if (!admin.isActive || !admin.roleAssignments.some(a => a.roleId === roleId && a.scopeType === 'INSTITUTE' && a.isActive && !a.revokedAt))
        throw new Error('Existing account does not hold an active institute administrator appointment.');
    } else {
      const password = z.string().min(16).max(72).parse(process.env.BOOTSTRAP_ADMIN_PASSWORD);
      admin = await tx.user.create({ data: {
        email, fullName: 'Institute Administrator', passwordHash: await bcrypt.hash(password, 12),
        roleAssignments: { create: { roleId, scopeType: 'INSTITUTE' } },
      }, include: { roleAssignments: true } });
    }
    await ensureSettings(tx, admin.id);
  }, { timeout: 60000 });
} finally { await prisma.$disconnect(); }
