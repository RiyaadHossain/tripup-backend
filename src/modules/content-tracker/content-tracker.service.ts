import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from 'generated/src/prisma/client';
import {
  perm,
  SUPER_ADMIN_ROLE,
} from 'src/common/constants/permissions.constant';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';
import { UserActivityService } from 'src/modules/user-activity/user-activity.service';
import {
  dayKey,
  shiftKey,
  streaks,
} from 'src/modules/users/member-performance.service';
import {
  CreateEntriesDto,
  CreateEntryDto,
  CreatePlatformDto,
  SetMilestoneTargetsDto,
  UpdateEntryDto,
  UpdatePlatformDto,
} from './dto/content-tracker.dto';

const MODULE = 'content_tracker';
/** Days of history the heatmap covers (a full year plus the partial first week). */
const HEATMAP_DAYS = 371;
const WINDOW_DAYS = 30;
const RECENT_ENTRIES = 25;
/** How far back someone without manage rights may log uploads. */
const SELF_BACKDATE_DAYS = 7;

const toKey = (d: Date) => d.toISOString().slice(0, 10);
const keyToDate = (key: string) => new Date(`${key}T00:00:00.000Z`);

function keysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let k = from; k <= to; k = shiftKey(k, 1)) out.push(k);
  return out;
}

const can = (user: JwtPayload, action: 'CREATE' | 'UPDATE' | 'DELETE') =>
  user.role === SUPER_ADMIN_ROLE ||
  (user.permissions ?? []).includes(perm(MODULE, action));

function cleanLinks(links?: string[]): string[] {
  const out = (links ?? []).map((l) => l.trim()).filter(Boolean);
  for (const link of out) {
    if (!/^https?:\/\/\S+$/i.test(link)) {
      throw new BadRequestException(
        `"${link.slice(0, 60)}" isn't a full link. Links must start with https://`,
      );
    }
  }
  return [...new Set(out)];
}

const userSelect = {
  id: true,
  name: true,
  profileImgUrl: true,
  role: { select: { name: true } },
} as const;

@Injectable()
export class ContentTrackerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: UserActivityService,
  ) {}

  /* ------------------------------ platforms ------------------------------ */

  listPlatforms() {
    return this.prisma.contentPlatform.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async createPlatform(dto: CreatePlatformDto, userId: string) {
    const last = await this.prisma.contentPlatform.aggregate({
      _max: { sortOrder: true },
    });
    const platform = await this.prisma.contentPlatform
      .create({
        data: {
          ...dto,
          name: dto.name.trim(),
          sortOrder: dto.sortOrder ?? (last._max.sortOrder ?? 0) + 1,
        },
      })
      .catch((e: { code?: string }) => this.duplicateName(e));
    void this.activity.log('CREATE', MODULE, userId, {
      id: platform.id,
      name: `Platform ${platform.name}`,
    });
    return platform;
  }

  async updatePlatform(id: string, dto: UpdatePlatformDto, userId: string) {
    await this.platformOrThrow(id);
    const platform = await this.prisma.contentPlatform
      .update({
        where: { id },
        data: { ...dto, ...(dto.name ? { name: dto.name.trim() } : {}) },
      })
      .catch((e: { code?: string }) => this.duplicateName(e));
    void this.activity.log('UPDATE', MODULE, userId, {
      id,
      name: `Platform ${platform.name}`,
    });
    return platform;
  }

  async removePlatform(id: string, userId: string) {
    const platform = await this.platformOrThrow(id);
    const used = await this.prisma.contentEntry.count({
      where: { platformId: id },
    });
    if (used > 0) {
      throw new BadRequestException(
        `${platform.name} has ${used} logged ${used === 1 ? 'upload' : 'uploads'}, so it can't be deleted. Turn it off instead to hide it.`,
      );
    }
    await this.prisma.contentPlatform.delete({ where: { id } });
    void this.activity.log('DELETE', MODULE, userId, {
      id,
      name: `Platform ${platform.name}`,
    });
    return { id };
  }

  private async platformOrThrow(id: string) {
    const platform = await this.prisma.contentPlatform.findUnique({
      where: { id },
    });
    if (!platform) throw new NotFoundException('Platform not found');
    return platform;
  }

  private duplicateName(e: { code?: string }): never {
    if (e?.code === 'P2002') {
      throw new BadRequestException('A platform with that name already exists');
    }
    throw e as Error;
  }

  /* ------------------------------- entries ------------------------------- */

  async createEntry(dto: CreateEntryDto, user: JwtPayload, tzOffset = 0) {
    const { platformId, quantity, links, ...rest } = dto;
    const [entry] = await this.createEntries(
      { ...rest, items: [{ platformId, quantity, links }] },
      user,
      tzOffset,
    );
    return entry;
  }

  /** Logs one or more platforms at once: all of them are saved, or none. */
  async createEntries(dto: CreateEntriesDto, user: JwtPayload, tzOffset = 0) {
    const manager = can(user, 'UPDATE');
    const ownerId = dto.userId ?? user.sub;
    if (ownerId !== user.sub && !manager) {
      throw new ForbiddenException(
        'Only the Content Manager can log uploads for someone else',
      );
    }
    this.checkDate(dto.date, manager, tzOffset);
    const platforms = await this.prisma.contentPlatform.findMany({
      where: { id: { in: dto.items.map((i) => i.platformId) } },
      select: { id: true, name: true, active: true },
    });
    if (platforms.length !== dto.items.length) {
      throw new NotFoundException('Platform not found');
    }
    const off = platforms.find((p) => !p.active);
    if (off) throw new BadRequestException(`${off.name} is turned off`);
    if (dto.milestoneId) await this.milestoneOrThrow(dto.milestoneId);
    if (ownerId !== user.sub) {
      const owner = await this.prisma.user.findUnique({
        where: { id: ownerId },
        select: { id: true },
      });
      if (!owner) throw new NotFoundException('Member not found');
    }

    const rows = dto.items.map((item) => ({
      date: keyToDate(dto.date),
      quantity: item.quantity,
      links: cleanLinks(item.links),
      note: dto.note?.trim() || null,
      platformId: item.platformId,
      userId: ownerId,
      milestoneId: dto.milestoneId || null,
    }));
    const entries = await this.prisma.$transaction(
      rows.map((data) =>
        this.prisma.contentEntry.create({ data, include: this.entryInclude }),
      ),
    );
    const total = entries.reduce((sum, e) => sum + e.quantity, 0);
    void this.activity.log('CREATE', MODULE, user.sub, {
      id: entries[0].id,
      name: `${entries.map((e) => `${e.quantity} ${e.platform.name}`).join(', ')} ${total === 1 ? 'upload' : 'uploads'}`,
    });
    return entries.map((entry) => this.presentEntry(entry, user));
  }

  async updateEntry(
    id: string,
    dto: UpdateEntryDto,
    user: JwtPayload,
    tzOffset = 0,
  ) {
    const existing = await this.entryOrThrow(id);
    const manager = can(user, 'UPDATE');
    if (existing.userId !== user.sub && !manager) {
      throw new ForbiddenException('You can only change your own uploads');
    }
    if (dto.date) this.checkDate(dto.date, manager, tzOffset);
    if (dto.platformId && dto.platformId !== existing.platformId) {
      const platform = await this.platformOrThrow(dto.platformId);
      if (!platform.active) {
        throw new BadRequestException(`${platform.name} is turned off`);
      }
    }
    if (dto.milestoneId) await this.milestoneOrThrow(dto.milestoneId);

    const entry = await this.prisma.contentEntry.update({
      where: { id },
      data: {
        ...(dto.date ? { date: keyToDate(dto.date) } : {}),
        ...(dto.platformId ? { platformId: dto.platformId } : {}),
        ...(dto.quantity ? { quantity: dto.quantity } : {}),
        ...(dto.links ? { links: cleanLinks(dto.links) } : {}),
        ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
        ...(dto.milestoneId !== undefined
          ? { milestoneId: dto.milestoneId || null }
          : {}),
      },
      include: this.entryInclude,
    });
    void this.activity.log('UPDATE', MODULE, user.sub, {
      id,
      name: `${entry.quantity} ${entry.platform.name} ${entry.quantity === 1 ? 'upload' : 'uploads'}`,
    });
    return this.presentEntry(entry, user);
  }

  async removeEntry(id: string, user: JwtPayload) {
    const existing = await this.entryOrThrow(id);
    if (existing.userId !== user.sub && !can(user, 'DELETE')) {
      throw new ForbiddenException('You can only remove your own uploads');
    }
    await this.prisma.contentEntry.delete({ where: { id } });
    void this.activity.log('DELETE', MODULE, user.sub, {
      id,
      name: `${existing.quantity} ${existing.platform.name} ${existing.quantity === 1 ? 'upload' : 'uploads'}`,
    });
    return { id };
  }

  private async entryOrThrow(id: string) {
    const entry = await this.prisma.contentEntry.findUnique({
      where: { id },
      include: { platform: { select: { name: true } } },
    });
    if (!entry) throw new NotFoundException('Upload not found');
    return entry;
  }

  private async milestoneOrThrow(id: string) {
    const milestone = await this.prisma.milestone.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!milestone) throw new NotFoundException('Milestone not found');
  }

  /** No future days; people without manage rights can go back a week. */
  private checkDate(date: string, manager: boolean, tzOffset: number) {
    const today = dayKey(new Date(), tzOffset);
    if (date > today) {
      throw new BadRequestException("You can't log uploads for a future day");
    }
    if (!manager && date < shiftKey(today, -SELF_BACKDATE_DAYS)) {
      throw new BadRequestException(
        `You can log uploads up to ${SELF_BACKDATE_DAYS} days back. Ask the Content Manager to add older ones.`,
      );
    }
  }

  private readonly entryInclude = {
    platform: { select: { id: true, name: true, icon: true, color: true } },
    user: { select: userSelect },
    milestone: { select: { id: true, number: true, name: true } },
  } satisfies Prisma.ContentEntryInclude;

  private presentEntry(
    entry: Prisma.ContentEntryGetPayload<{
      include: ContentTrackerService['entryInclude'];
    }>,
    viewer: JwtPayload,
  ) {
    return {
      id: entry.id,
      date: toKey(entry.date),
      quantity: entry.quantity,
      links: entry.links,
      note: entry.note,
      platform: entry.platform,
      milestone: entry.milestone
        ? {
            id: entry.milestone.id,
            name: entry.milestone.name,
            code: `MS-${entry.milestone.number}`,
          }
        : null,
      user: {
        id: entry.user.id,
        name: entry.user.name,
        profileImgUrl: entry.user.profileImgUrl,
        role: entry.user.role?.name ?? null,
      },
      createdAt: entry.createdAt,
      canEdit: entry.userId === viewer.sub || can(viewer, 'UPDATE'),
      canDelete: entry.userId === viewer.sub || can(viewer, 'DELETE'),
    };
  }

  /* ------------------------- milestone targets -------------------------- */

  async setMilestoneTargets(
    milestoneId: string,
    dto: SetMilestoneTargetsDto,
    userId: string,
  ) {
    const milestone = await this.prisma.milestone.findUnique({
      where: { id: milestoneId },
      select: { id: true, name: true },
    });
    if (!milestone) throw new NotFoundException('Milestone not found');
    const targets = dto.targets.filter((t) => t.target > 0);
    const known = await this.prisma.contentPlatform.count({
      where: { id: { in: targets.map((t) => t.platformId) } },
    });
    if (known !== new Set(targets.map((t) => t.platformId)).size) {
      throw new BadRequestException('Unknown platform in targets');
    }
    await this.prisma.$transaction([
      this.prisma.milestoneContentTarget.deleteMany({ where: { milestoneId } }),
      this.prisma.milestoneContentTarget.createMany({
        data: targets.map((t) => ({
          milestoneId,
          platformId: t.platformId,
          target: t.target,
        })),
        skipDuplicates: true,
      }),
    ]);
    void this.activity.log('UPDATE', MODULE, userId, {
      id: milestoneId,
      name: `Content targets for ${milestone.name}`,
    });
    return (await this.milestoneProgress([milestoneId]))[0] ?? null;
  }

  /**
   * Content progress for milestones: each platform's target and how many
   * uploads tagged with the milestone count towards it. With no ids, every
   * milestone that has targets or tagged uploads.
   */
  async milestoneProgress(ids?: string[]) {
    const [milestones, sums] = await Promise.all([
      this.prisma.milestone.findMany({
        where: ids
          ? { id: { in: ids } }
          : {
              OR: [
                { contentTargets: { some: {} } },
                { contentEntries: { some: {} } },
              ],
            },
        select: {
          id: true,
          number: true,
          name: true,
          dueDate: true,
          contentTargets: { select: { platformId: true, target: true } },
        },
        orderBy: [{ dueDate: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.contentEntry.groupBy({
        by: ['milestoneId', 'platformId'],
        where: ids
          ? { milestoneId: { in: ids } }
          : { milestoneId: { not: null } },
        _sum: { quantity: true },
      }),
    ]);
    return milestones.map((m) => {
      const done = new Map<string, number>();
      for (const s of sums) {
        if (s.milestoneId === m.id)
          done.set(s.platformId, s._sum.quantity ?? 0);
      }
      const platformIds = new Set([
        ...m.contentTargets.map((t) => t.platformId),
        ...done.keys(),
      ]);
      const targets = [...platformIds].map((platformId) => ({
        platformId,
        target:
          m.contentTargets.find((t) => t.platformId === platformId)?.target ??
          0,
        done: done.get(platformId) ?? 0,
      }));
      const target = targets.reduce((a, t) => a + t.target, 0);
      const doneTowardTarget = targets.reduce(
        (a, t) => a + (t.target ? Math.min(t.done, t.target) : 0),
        0,
      );
      return {
        id: m.id,
        code: `MS-${m.number}`,
        name: m.name,
        dueDate: m.dueDate,
        targets,
        totalTarget: target,
        totalDone: targets.reduce((a, t) => a + t.done, 0),
        percent: target ? Math.round((doneTowardTarget / target) * 100) : null,
      };
    });
  }

  /* ------------------------------- overview ------------------------------ */

  /** Everything the Content tracker page shows, in one request. */
  async overview(viewer: JwtPayload, tzOffset = 0) {
    const today = dayKey(new Date(), tzOffset);
    const heatFrom = shiftKey(today, -(HEATMAP_DAYS - 1));
    const winFrom = shiftKey(today, -(WINDOW_DAYS - 1));
    const prevFrom = shiftKey(winFrom, -WINDOW_DAYS);
    const weekFrom = shiftKey(today, -6);

    const [platforms, entries, contributors, recent, milestones, options] =
      await Promise.all([
        this.listPlatforms(),
        this.prisma.contentEntry.findMany({
          where: { date: { gte: keyToDate(heatFrom) } },
          select: {
            date: true,
            platformId: true,
            userId: true,
            quantity: true,
          },
        }),
        this.prisma.user.findMany({
          where: {
            role: {
              OR: [
                { name: SUPER_ADMIN_ROLE },
                {
                  permissions: {
                    some: {
                      permission: { module: MODULE, action: 'CREATE' },
                    },
                  },
                },
              ],
            },
          },
          select: userSelect,
        }),
        this.prisma.contentEntry.findMany({
          orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
          take: RECENT_ENTRIES,
          include: this.entryInclude,
        }),
        this.milestoneProgress(),
        this.prisma.milestone.findMany({
          select: { id: true, number: true, name: true, dueDate: true },
          orderBy: [{ dueDate: 'asc' }, { name: 'asc' }],
        }),
      ]);

    // Super Admins only count as content people once they log something.
    const superAdmins = new Set(
      contributors
        .filter((u) => u.role?.name === SUPER_ADMIN_ROLE)
        .map((u) => u.id),
    );

    type Day = { total: number; byPlatform: Record<string, number> };
    const days = new Map<string, Day>();
    const perUser = new Map<
      string,
      { days: Map<string, number>; byPlatform: Record<string, number> }
    >();
    for (const e of entries) {
      const key = toKey(e.date);
      const day = days.get(key) ?? { total: 0, byPlatform: {} };
      day.total += e.quantity;
      day.byPlatform[e.platformId] =
        (day.byPlatform[e.platformId] ?? 0) + e.quantity;
      days.set(key, day);

      const u = perUser.get(e.userId) ?? { days: new Map(), byPlatform: {} };
      u.days.set(key, (u.days.get(key) ?? 0) + e.quantity);
      if (key >= winFrom) {
        u.byPlatform[e.platformId] =
          (u.byPlatform[e.platformId] ?? 0) + e.quantity;
      }
      perUser.set(e.userId, u);
    }

    const sumRange = (from: string, to: string) =>
      keysBetween(from, to).reduce((a, k) => a + (days.get(k)?.total ?? 0), 0);
    const activeIn = (from: string, to: string, set: Map<string, unknown>) =>
      keysBetween(from, to).filter((k) => set.has(k)).length;

    const teamActive = new Set([...days.keys()]);
    const team = streaks(teamActive, today);
    const mineDays = perUser.get(viewer.sub)?.days ?? new Map<string, number>();
    const mine = streaks(new Set(mineDays.keys()), today);

    // Everyone who can log, plus anyone else who logged recently.
    const people = new Map(contributors.map((u) => [u.id, u]));
    const extraIds = [...perUser.keys()].filter((id) => !people.has(id));
    if (extraIds.length) {
      const extra = await this.prisma.user.findMany({
        where: { id: { in: extraIds } },
        select: userSelect,
      });
      for (const u of extra) people.set(u.id, u);
    }

    const members = [...people.values()]
      .filter((u) => !superAdmins.has(u.id) || perUser.has(u.id))
      .map((u) => {
        const stats = perUser.get(u.id);
        const userDays = stats?.days ?? new Map<string, number>();
        const s = streaks(new Set(userDays.keys()), today);
        const uploads30 = keysBetween(winFrom, today).reduce(
          (a, k) => a + (userDays.get(k) ?? 0),
          0,
        );
        const last = [...userDays.keys()].sort().at(-1) ?? null;
        return {
          id: u.id,
          name: u.name,
          profileImgUrl: u.profileImgUrl,
          role: u.role?.name ?? null,
          uploads30,
          activeDays30: activeIn(winFrom, today, userDays),
          currentStreak: s.current,
          longestStreak: s.longest,
          lastActive: last,
          postedToday: userDays.has(today),
          postedThisWeek: activeIn(weekFrom, today, userDays) > 0,
          byPlatform: stats?.byPlatform ?? {},
        };
      })
      .sort(
        (a, b) =>
          b.uploads30 - a.uploads30 ||
          b.currentStreak - a.currentStreak ||
          a.name.localeCompare(b.name),
      );

    const byPlatform30: Record<string, number> = {};
    for (const k of keysBetween(winFrom, today)) {
      for (const [pid, n] of Object.entries(days.get(k)?.byPlatform ?? {})) {
        byPlatform30[pid] = (byPlatform30[pid] ?? 0) + n;
      }
    }
    const mineToday: Record<string, number> = {};
    for (const e of entries) {
      if (e.userId === viewer.sub && toKey(e.date) === today) {
        mineToday[e.platformId] = (mineToday[e.platformId] ?? 0) + e.quantity;
      }
    }

    const uploads30 = sumRange(winFrom, today);
    const activeDays30 = activeIn(winFrom, today, days);
    return {
      today,
      viewer: {
        id: viewer.sub,
        canLog: can(viewer, 'CREATE'),
        canManage: can(viewer, 'UPDATE'),
        canDeleteAny: can(viewer, 'DELETE'),
        currentStreak: mine.current,
        longestStreak: mine.longest,
        postedToday: mineDays.has(today),
        uploads30: keysBetween(winFrom, today).reduce(
          (a, k) => a + (mineDays.get(k) ?? 0),
          0,
        ),
      },
      platforms,
      todayByPlatform: days.get(today)?.byPlatform ?? {},
      mineToday,
      totals: {
        uploads30,
        uploadsPrev30: sumRange(prevFrom, shiftKey(winFrom, -1)),
        activeDays30,
        avgPerActiveDay: activeDays30
          ? Math.round((uploads30 / activeDays30) * 10) / 10
          : 0,
        allTime: entries.reduce((a, e) => a + e.quantity, 0),
      },
      team: {
        currentStreak: team.current,
        longestStreak: team.longest,
        postedToday: days.has(today),
        contributors: members.length,
        postedTodayCount: members.filter((m) => m.postedToday).length,
        postedThisWeekCount: members.filter((m) => m.postedThisWeek).length,
      },
      heatmap: keysBetween(heatFrom, today).map((date) => ({
        date,
        total: days.get(date)?.total ?? 0,
        byPlatform: days.get(date)?.byPlatform ?? {},
      })),
      byPlatform30,
      members,
      milestones,
      milestoneOptions: options.map((m) => ({
        id: m.id,
        code: `MS-${m.number}`,
        name: m.name,
        dueDate: m.dueDate,
      })),
      recent: recent.map((e) => this.presentEntry(e, viewer)),
    };
  }
}
