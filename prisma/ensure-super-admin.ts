import * as bcrypt from 'bcrypt';
import type { PrismaClient } from 'generated/src/prisma/client';
import { SUPER_ADMIN_ROLE } from '../src/common/constants/permissions.constant';

const MIN_PASSWORD_LENGTH = 12;

/**
 * Creates the first Super Admin on a new database.
 *
 * Does nothing when anyone already has the role, whatever their email, so a
 * re-run can never add a second Super Admin or reset a password. The details
 * come from SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (and, optionally,
 * SUPER_ADMIN_NAME); there is no default password.
 */
export async function ensureSuperAdmin(
  prisma: Pick<PrismaClient, 'user'>,
  roleId: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<'exists' | 'created'> {
  const existing = await prisma.user.findFirst({
    where: { role: { name: SUPER_ADMIN_ROLE } },
    select: { id: true },
  });
  if (existing) {
    console.log('  ✔  A Super Admin already exists. Nothing changed.');
    return 'exists';
  }

  const email = env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.SUPER_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error(
      'There is no Super Admin yet. Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD, then run this again.',
    );
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `SUPER_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    );
  }

  // Never promote someone who already has an account.
  const taken = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  });
  if (taken) {
    throw new Error(
      'SUPER_ADMIN_EMAIL already belongs to a member. Use a different email.',
    );
  }

  await prisma.user.create({
    data: {
      name: env.SUPER_ADMIN_NAME?.trim() || 'Super Admin',
      email,
      passwordHash: await bcrypt.hash(password, 12),
      roleId,
      needPasswordChange: true,
    },
  });
  console.log(
    `  ✔  Created the Super Admin (${email}). They choose a new password when they first sign in.`,
  );
  return 'created';
}
