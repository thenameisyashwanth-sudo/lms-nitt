import { Prisma, RoleCode } from '@prisma/client';
import { PERMISSIONS, ROLE_METADATA, ROLE_PERMISSIONS_MAP } from '../src/rbac/permissions.js';

export async function ensureRoles(tx: Prisma.TransactionClient) {
  // 1. Seed Permissions
  const permissionMap = new Map<string, string>();
  for (const perm of PERMISSIONS) {
    const record = await tx.permission.upsert({
      where: { code: perm.code },
      create: {
        code: perm.code,
        module: perm.module,
        description: perm.description,
      },
      update: {
        module: perm.module,
        description: perm.description,
      },
    });
    permissionMap.set(record.code, record.id);
  }

  // 2. Seed Roles & RolePermissions
  const roleMap = new Map<RoleCode, string>();
  for (const roleCode of Object.values(RoleCode)) {
    const meta = ROLE_METADATA[roleCode];
    const role = await tx.role.upsert({
      where: { code: roleCode },
      create: {
        code: roleCode,
        name: meta.name,
        description: meta.description,
      },
      update: {
        name: meta.name,
        description: meta.description,
      },
    });
    roleMap.set(roleCode, role.id);

    const permCodes = ROLE_PERMISSIONS_MAP[roleCode];
    for (const permCode of permCodes) {
      const permId = permissionMap.get(permCode);
      if (!permId) continue;
      await tx.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId: permId,
          },
        },
        create: {
          roleId: role.id,
          permissionId: permId,
        },
        update: {},
      });
    }
  }

  return {roleMap, permissionMap};
}

export async function ensureSettings(tx: Prisma.TransactionClient, updatedById: string) {
  await tx.lmsSetting.upsert({
    where: { key: 'hod_timetable_proposal_enabled' },
    create: {
      key: 'hod_timetable_proposal_enabled',
      value: true,
      description: 'Allow Heads of Department to propose draft timetables for their department.',
      updatedById,
    },
    update: {},
  });

  await tx.lmsSetting.upsert({
    where: { key: 'max_material_upload_mb' },
    create: {
      key: 'max_material_upload_mb',
      value: 25,
      description: 'Maximum file upload size (in MB) for course learning materials.',
      updatedById,
    },
    update: {},
  });

  await tx.lmsSetting.upsert({
    where: { key: 'default_material_retention_days' },
    create: {
      key: 'default_material_retention_days',
      value: 365,
      description: 'Default retention period (in days) for archived course materials.',
      updatedById,
    },
    update: {},
  });

  await tx.lmsSetting.upsert({
    where: { key: 'academic_notice_banner' },
    create: {
      key: 'academic_notice_banner',
      value: '',
      description: 'Optional campus-wide notice banner shown at the top of the portal dashboard.',
      updatedById,
    },
    update: {},
  });

}
