/**
 * Seed: Permissions + Super Admin Role + Super Admin User
 *
 * Generates all module × action permission combinations, creates the
 * Super Admin role, assigns all permissions to it, and creates the
 * first Super Admin user when there is none.
 *
 * Run:
 *   npm run seed:permissions
 *
 * Safe to re-run: upserts permissions, and never adds a second Super Admin.
 * On a new database, set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD first.
 */

import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from 'generated/src/prisma/client';
import { ensureSuperAdmin } from './ensure-super-admin';
import {
  APP_MODULES,
  PERMISSION_ACTIONS,
  SUPER_ADMIN_ROLE,
} from '../src/common/constants/permissions.constant';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  console.log('🌱  Starting permission seed...\n');

  // 1. Upsert all permissions (12 modules × 4 actions = 48 records)
  const permissionIds: string[] = [];

  for (const module of APP_MODULES) {
    for (const action of PERMISSION_ACTIONS) {
      const permission = await prisma.permission.upsert({
        where: { module_action: { module, action: action as any } },
        update: {},
        create: { module, action: action as any },
      });
      permissionIds.push(permission.id);
      console.log(`  ✔  ${module}.${action.toLowerCase()}`);
    }
  }

  console.log(`\n  Created / verified ${permissionIds.length} permissions.\n`);

  // 2. Upsert the Super Admin role
  const superAdminRole = await prisma.role.upsert({
    where: { name: SUPER_ADMIN_ROLE },
    update: {},
    create: {
      name: SUPER_ADMIN_ROLE,
      description: 'Unrestricted access to all features. Cannot be deleted.',
    },
  });

  console.log(`  ✔  Role: "${SUPER_ADMIN_ROLE}" (id: ${superAdminRole.id})\n`);

  // 3. Assign all permissions to Super Admin (idempotent — skip existing pairs)
  for (const permissionId of permissionIds) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: superAdminRole.id,
          permissionId,
        },
      },
      update: {},
      create: {
        roleId: superAdminRole.id,
        permissionId,
      },
    });
  }

  console.log(
    `  ✔  All ${permissionIds.length} permissions assigned to "${SUPER_ADMIN_ROLE}".\n`,
  );

  // 4. Create the first Super Admin, unless there is one
  await ensureSuperAdmin(prisma, superAdminRole.id);

  console.log('\n✅  Seed completed successfully.\n');
}

main()
  .catch((e) => {
    console.error('❌  Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
