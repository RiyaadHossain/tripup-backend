import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from 'generated/src/prisma/client';
import { PrismaService } from 'src/database/prisma/prisma.service';
import {
  APP_MODULES,
  PERMISSION_ACTIONS,
  SUPER_ADMIN_ROLE,
} from 'src/common/constants/permissions.constant';
import { UserActivityService } from '../user-activity/user-activity.service';
import { DEFAULT_ROLES } from './default-roles';
import { WebsiteContentSeeder } from './website-content.seeder';
import { WEBSITE_CONTENT } from './website-content.data';
import { TRAVEL_SERVICES } from './travel-services.data';
import { WebsiteDataset } from './website-content.types';

/** Exact phrase the caller must send to confirm a full data wipe. */
export const DELETE_ALL_CONFIRMATION = 'DELETE ALL DATA';

/** Tables the wipe never truncates. Users and roles are pruned row by row instead. */
const ACCESS_TABLES = ['User', 'Role', 'Permission', 'RolePermission'];
const SYSTEM_TABLES = ['_prisma_migrations'];

/** Columns never written to an export file. */
const SECRET_COLUMNS: Record<string, string[]> = {
  User: ['passwordHash', 'resetPasswordToken', 'resetPasswordExpires'],
};

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

export interface TableCount {
  table: string;
  rows: number;
  /** Rows of this table that survive "delete all" (only User/Role/Permission). */
  kept: 'all' | 'some' | 'none';
}

@Injectable()
export class DataManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: UserActivityService,
    private readonly websiteSeeder: WebsiteContentSeeder,
  ) {}

  /** Seeds the website's built-in content; existing items are left untouched. */
  async seedWebsiteContent(actorId: string, datasets?: WebsiteDataset[]) {
    const result = await this.websiteSeeder.seed(actorId, datasets);
    const created = Object.values(result)
      .filter(
        (r): r is { created: string[]; skipped: string[] } =>
          typeof r === 'object',
      )
      .reduce((n, r) => n + r.created.length, 0);
    await this.activity.log('CREATE', 'data_management', actorId, {
      id: 'seed-content',
      name: 'Seeded website content',
      created,
    });
    return result;
  }

  /** Every application table, discovered from the live schema so new models are covered. */
  private async listTables(
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const rows = await client.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
      ORDER BY table_name`;
    return rows
      .map((r) => r.table_name)
      .filter((t) => !SYSTEM_TABLES.includes(t));
  }

  /** Users and roles that survive a wipe: every Super Admin, plus the person running it. */
  private async keepSet(
    actorId: string,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const users = await client.user.findMany({
      where: { OR: [{ role: { name: SUPER_ADMIN_ROLE } }, { id: actorId }] },
      select: { id: true, roleId: true },
    });
    const superRole = await client.role.findUnique({
      where: { name: SUPER_ADMIN_ROLE },
      select: { id: true },
    });
    const roleIds = new Set<string>(
      users.map((u) => u.roleId).filter((id): id is string => !!id),
    );
    if (superRole) roleIds.add(superRole.id);
    return { userIds: users.map((u) => u.id), roleIds: [...roleIds] };
  }

  async summary(actorId: string) {
    const tables = await this.listTables();
    const counts: TableCount[] = [];
    for (const table of tables) {
      const [{ n }] = await this.prisma.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM ${quoteIdent(table)}`,
      );
      counts.push({
        table,
        rows: n,
        kept:
          table === 'Permission'
            ? 'all'
            : ACCESS_TABLES.includes(table)
              ? 'some'
              : 'none',
      });
    }
    const keep = await this.keepSet(actorId);
    const permissionCount = await this.prisma.permission.count();
    return {
      tables: counts,
      totalRows: counts.reduce((s, c) => s + c.rows, 0),
      keptUsers: keep.userIds.length,
      keptRoles: keep.roleIds.length,
      expectedPermissions: APP_MODULES.length * PERMISSION_ACTIONS.length,
      permissionCount,
      confirmationPhrase: DELETE_ALL_CONFIRMATION,
      websiteContent: {
        services: {
          builtIn: TRAVEL_SERVICES.length,
          stored: await this.prisma.travelService.count(),
        },
        designs: {
          builtIn: WEBSITE_CONTENT.designs.length,
          stored: await this.prisma.design.count(),
        },
        caseStudies: {
          builtIn: WEBSITE_CONTENT.caseStudies.length,
          stored: await this.prisma.caseStudy.count(),
        },
        playbooks: {
          builtIn: WEBSITE_CONTENT.playbooks.length,
          stored: await this.prisma.playbook.count(),
        },
        travelInsights: {
          builtIn: WEBSITE_CONTENT.travelInsights.length,
          stored: await this.prisma.travelInsight.count(),
        },
        teamMembers: {
          builtIn: WEBSITE_CONTENT.teamMembers.length,
          stored: await this.prisma.teamMember.count(),
        },
      },
    };
  }

  /** Full JSON snapshot of every table. Password hashes and reset tokens are left out. */
  async export(actorId: string) {
    const tables = await this.listTables();
    const data: Record<string, unknown[]> = {};
    for (const table of tables) {
      const secret = SECRET_COLUMNS[table] ?? [];
      const [{ rows }] = await this.prisma.$queryRawUnsafe<
        { rows: unknown[] }[]
      >(
        `SELECT coalesce(json_agg(to_jsonb(t) - $1::text[]), '[]'::json) AS rows FROM ${quoteIdent(table)} t`,
        secret,
      );
      data[table] = rows;
    }
    const counts = Object.fromEntries(
      Object.entries(data).map(([t, r]) => [t, r.length]),
    );

    await this.activity.log('CREATE', 'data_management', actorId, {
      id: 'export',
      name: 'Exported database',
      tables: tables.length,
    });

    return {
      format: 'tripup-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      exportedBy: actorId,
      omittedColumns: SECRET_COLUMNS,
      counts,
      tables: data,
    };
  }

  /**
   * Creates every module × action permission, gives Super Admin all of them,
   * and creates any predefined role that does not exist yet. Idempotent and
   * non-destructive: existing roles keep their permissions.
   */
  async seed(actorId: string) {
    return this.prisma
      .$transaction(
        async (tx) => {
          const before = await tx.permission.count();
          await tx.permission.createMany({
            data: APP_MODULES.flatMap((module) =>
              PERMISSION_ACTIONS.map((action) => ({
                module,
                action,
              })),
            ),
            skipDuplicates: true,
          });
          const all = await tx.permission.findMany({
            select: { id: true, module: true, action: true },
          });
          const idOf = new Map(
            all.map((p) => [`${p.module}.${p.action}`, p.id]),
          );

          let superRole = await tx.role.findUnique({
            where: { name: SUPER_ADMIN_ROLE },
          });
          const superCreated = !superRole;
          if (!superRole) {
            superRole = await tx.role.create({
              data: {
                name: SUPER_ADMIN_ROLE,
                description: 'Unrestricted access to every module.',
                addedById: actorId,
              },
            });
          }
          const superRoleId = superRole.id;
          await tx.rolePermission.createMany({
            data: all.map((p) => ({ roleId: superRoleId, permissionId: p.id })),
            skipDuplicates: true,
          });

          const created: string[] = [];
          const skipped: string[] = [];
          for (const role of DEFAULT_ROLES) {
            const exists = await tx.role.findUnique({
              where: { name: role.name },
              select: { id: true },
            });
            if (exists) {
              skipped.push(role.name);
              continue;
            }
            const permissionIds = role.permissions
              .map(([m, a]) => idOf.get(`${m}.${a}`))
              .filter((id): id is string => !!id);
            await tx.role.create({
              data: {
                name: role.name,
                description: role.description,
                addedById: actorId,
                permissions: {
                  create: [...new Set(permissionIds)].map((permissionId) => ({
                    permissionId,
                  })),
                },
              },
            });
            created.push(role.name);
          }

          return {
            permissionsCreated: all.length - before,
            permissionsTotal: all.length,
            superAdminRole: superCreated ? 'created' : 'updated',
            rolesCreated: created,
            rolesSkipped: skipped,
          };
        },
        { timeout: 30_000 },
      )
      .then(async (result) => {
        await this.activity.log('CREATE', 'data_management', actorId, {
          id: 'seed',
          name: 'Seeded permissions & roles',
          rolesCreated: result.rolesCreated,
        });
        return result;
      });
  }

  /**
   * Deletes every row in the database except: the permission list, Super Admin
   * users and role, and the user running the wipe (with their role). Runs in one
   * transaction, so it either fully succeeds or changes nothing.
   */
  async deleteAll(actorId: string, confirmation: string) {
    if (confirmation !== DELETE_ALL_CONFIRMATION) {
      throw new BadRequestException(
        `Type "${DELETE_ALL_CONFIRMATION}" to confirm.`,
      );
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const tables = await this.listTables(tx);
        const wipe = tables.filter((t) => !ACCESS_TABLES.includes(t));
        const { userIds, roleIds } = await this.keepSet(actorId, tx);
        if (!userIds.includes(actorId)) {
          throw new BadRequestException('Your account no longer exists.');
        }

        // No CASCADE: if a kept table ever gains a foreign key into a wiped
        // table, Postgres refuses instead of silently emptying users.
        if (wipe.length) {
          await tx.$executeRawUnsafe(
            `TRUNCATE TABLE ${wipe.map(quoteIdent).join(', ')}`,
          );
        }

        // Break references to users/roles that are about to go.
        await tx.$executeRaw`UPDATE "User" SET "addedById" = NULL WHERE "addedById" IS NOT NULL AND "addedById" <> ALL(${userIds})`;
        await tx.$executeRaw`UPDATE "Role" SET "addedById" = NULL WHERE "addedById" IS NOT NULL AND "addedById" <> ALL(${userIds})`;
        const usersDeleted =
          await tx.$executeRaw`DELETE FROM "User" WHERE id <> ALL(${userIds})`;
        const rolesDeleted =
          await tx.$executeRaw`DELETE FROM "Role" WHERE id <> ALL(${roleIds})`;

        return {
          tablesCleared: wipe.length,
          usersDeleted,
          rolesDeleted,
          usersKept: userIds.length,
          rolesKept: roleIds.length,
        };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    await this.activity.log('DELETE', 'data_management', actorId, {
      id: 'delete-all',
      name: 'Deleted all data',
      ...result,
    });
    return result;
  }
}
