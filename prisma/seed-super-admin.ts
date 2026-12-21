/**
 * Seed: the first Super Admin, on a new database.
 *
 * Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD, then run:
 *   npm run seed:super-admin
 *
 * Safe to re-run: does nothing once a Super Admin exists.
 */

import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from 'generated/src/prisma/client';
import { ensureSuperAdmin } from './ensure-super-admin';
import { SUPER_ADMIN_ROLE } from '../src/common/constants/permissions.constant';

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
  }),
});

async function main() {
  console.log('🌱  Starting Super Admin seed...\n');

  // 1. Ensure the Super Admin role exists
  const superAdminRole = await prisma.role.upsert({
    where: { name: SUPER_ADMIN_ROLE },
    update: {},
    create: {
      name: SUPER_ADMIN_ROLE,
      description: 'Unrestricted access to all features. Cannot be deleted.',
    },
  });
  console.log(`  ✔  Role "${SUPER_ADMIN_ROLE}" verified (id: ${superAdminRole.id})`);

  // 2. Create the first Super Admin, unless there is one
  await ensureSuperAdmin(prisma, superAdminRole.id);
  console.log('\n✅  Super Admin seed completed successfully.\n');
}

main()
  .catch((e) => {
    console.error('❌  Super Admin seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
