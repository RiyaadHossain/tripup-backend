import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'src/database/prisma/prisma.service';
import {
  BASELINE_PERMISSIONS,
  SUPER_ADMIN_ROLE,
} from 'src/common/constants/permissions.constant';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UserActivityService } from 'src/modules/user-activity/user-activity.service';
import { timeout } from 'rxjs';

/** Prisma include shape reused for every role query that needs permissions. */
const ROLE_WITH_PERMISSIONS = {
  permissions: {
    include: { permission: true },
  },
} as const;

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activityService: UserActivityService,
  ) {}

  // ---------------------------------------------------------------------------
  // Create
  // ---------------------------------------------------------------------------

  /** The given permission ids plus BASELINE_PERMISSIONS, deduplicated. */
  private async withBaseline(ids: string[]): Promise<string[]> {
    const baseline = await this.prisma.permission.findMany({
      where: {
        OR: BASELINE_PERMISSIONS.map(([module, action]) => ({
          module,
          action,
        })),
      },
      select: { id: true },
    });
    return [...new Set([...ids, ...baseline.map((p) => p.id)])];
  }

  async create(dto: CreateRoleDto, userId: string) {
    const existing = await this.prisma.role.findUnique({
      where: { name: dto.name },
    });

    if (existing) {
      throw new ConflictException(`Role "${dto.name}" already exists`);
    }

    const permissionIds = await this.withBaseline(dto.permissionIds ?? []);
    const role = await this.prisma.$transaction(
      async (tx) => {
        const created = await tx.role.create({
          data: {
            name: dto.name,
            description: dto.description,
            addedBy: userId ? { connect: { id: userId } } : undefined,
          },
        });
        if (permissionIds.length) {
          await tx.rolePermission.createMany({
            data: permissionIds.map((permissionId) => ({
              roleId: created.id,
              permissionId,
            })),
            skipDuplicates: true,
          });
        }
        return tx.role.findUniqueOrThrow({
          where: { id: created.id },
          include: ROLE_WITH_PERMISSIONS,
        });
      },
      { maxWait: 10_000, timeout: 30_000 },
    );

    this.activityService.log('CREATE', 'roles', userId, {
      id: role.id,
      name: role.name,
    });

    return role;
  }

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  async findAll() {
    return this.prisma.role.findMany({
      include: ROLE_WITH_PERMISSIONS,
      orderBy: { name: 'asc' },
    });
  }

  async findOne(id: string) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: ROLE_WITH_PERMISSIONS,
    });

    if (!role) {
      throw new NotFoundException('Role not found');
    }

    return role;
  }

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------

  /**
   * Updates name/description and, when permissionIds is provided, atomically
   * replaces all permission assignments using a Prisma transaction.
   */
  async update(id: string, dto: UpdateRoleDto, userId?: string) {
    const existing = await this.prisma.role.findUnique({ where: { id } });

    if (!existing) {
      throw new NotFoundException('Role not found');
    }

    // Prevent renaming the Super Admin role
    if (
      existing.name === SUPER_ADMIN_ROLE &&
      dto.name &&
      dto.name !== SUPER_ADMIN_ROLE
    ) {
      throw new BadRequestException(
        `The "${SUPER_ADMIN_ROLE}" role name cannot be changed`,
      );
    }

    // permissionIds, when sent, replaces the whole set. Links are written with
    // one statement each (not one insert per permission), so the transaction
    // stays short even when the server is far from the database.
    const permissionIds =
      dto.permissionIds !== undefined
        ? await this.withBaseline(dto.permissionIds)
        : null;
    const updated = await this.prisma.$transaction(
      async (tx) => {
        await tx.role.update({
          where: { id },
          data: { name: dto.name, description: dto.description },
        });
        if (permissionIds) {
          await tx.rolePermission.deleteMany({ where: { roleId: id } });
          if (permissionIds.length) {
            await tx.rolePermission.createMany({
              data: permissionIds.map((permissionId) => ({
                roleId: id,
                permissionId,
              })),
              skipDuplicates: true,
            });
          }
        }
        return tx.role.findUniqueOrThrow({
          where: { id },
          include: ROLE_WITH_PERMISSIONS,
        });
      },
      { maxWait: 10_000, timeout: 30_000 },
    );

    await this.activityService.log('UPDATE', 'roles', userId, {
      id: updated.id,
      name: updated.name,
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------

  async remove(id: string, userId?: string) {
    const role = await this.prisma.role.findUnique({ where: { id } });

    if (!role) {
      throw new NotFoundException('Role not found');
    }

    if (role.name === SUPER_ADMIN_ROLE) {
      throw new BadRequestException(
        `The "${SUPER_ADMIN_ROLE}" role cannot be deleted`,
      );
    }

    this.activityService.log('DELETE', 'roles', userId, {
      id: role.id,
      name: role.name,
    });

    return this.prisma.role.delete({ where: { id } });
  }
}
