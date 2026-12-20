import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { QueryActivitiesDto } from './dto/query-activities.dto';
import { ActivityAction, Prisma } from 'generated/src/prisma/client';
import {
  STREAK_LOOKBACK_DAYS,
  dayKey,
  localMidnightUtc,
  streaks,
} from 'src/modules/users/member-performance.service';

export interface ActivityObjectMeta {
  id: string;
  name: string;
  [key: string]: unknown;
}

/** Minutes away after which coming back counts as a new visit. */
export const VISIT_GAP_MINUTES = 30;

@Injectable()
export class UserActivityService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Fire-and-forget activity logger.
   * Never throws — a failure to log must never break the primary operation.
   */
  async log(
    action: ActivityAction,
    module: string,
    userId?: string | null,
    objectMeta?: ActivityObjectMeta | null,
  ) {
    await this.prisma.userActivity
      .create({
        data: {
          action,
          module,
          objectId: objectMeta?.id ?? null,
          objectMeta: objectMeta ? (objectMeta as object) : undefined,
          userId: userId ?? null,
        },
      })
      .catch((err) =>
        console.error('[UserActivity] Failed to log activity:', err),
      );
  }

  /**
   * Records a visit ("Check In"). A visit is one stretch of work: the admin
   * calls this when the user arrives after at least VISIT_GAP_MINUTES away.
   * As a guard, a second call within that gap of the last check-in records
   * nothing. The streak counts days, so any number of visits in a day adds 1.
   */
  async checkIn(userId: string, tzOffset: number) {
    const now = new Date();
    const todayKey = dayKey(now, tzOffset);
    const dayStart = localMidnightUtc(todayKey, tzOffset);
    const last = await this.prisma.userActivity.findFirst({
      where: { userId, action: 'CHECK_IN' },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const sameVisit =
      !!last &&
      now.getTime() - last.createdAt.getTime() < VISIT_GAP_MINUTES * 60_000;
    const before = await this.prisma.userActivity.count({
      where: { userId, action: 'CHECK_IN', createdAt: { gte: dayStart } },
    });

    let checkedInAt = last?.createdAt ?? null;
    if (!sameVisit) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });
      const created = await this.prisma.userActivity.create({
        data: {
          action: 'CHECK_IN',
          module: 'check_in',
          objectId: userId,
          objectMeta: {
            id: userId,
            name: user?.name ?? 'Check in',
            day: todayKey,
            visitOfDay: before + 1,
          },
          userId,
        },
        select: { createdAt: true },
      });
      checkedInAt = created.createdAt;
    }
    const visitsToday = sameVisit ? before : before + 1;

    const since = localMidnightUtc(todayKey, tzOffset, -STREAK_LOOKBACK_DAYS);
    const rows = await this.prisma.$queryRaw<{ d: string }[]>(Prisma.sql`
      SELECT DISTINCT to_char("createdAt" + make_interval(mins => ${tzOffset}::int), 'YYYY-MM-DD') AS d
        FROM "UserActivity" WHERE "userId" = ${userId} AND "createdAt" >= ${since}
      UNION
      SELECT DISTINCT to_char("createdAt" + make_interval(mins => ${tzOffset}::int), 'YYYY-MM-DD') AS d
        FROM "LeadActivity" WHERE "userId" = ${userId} AND "createdAt" >= ${since}
    `);
    const { current, longest } = streaks(
      new Set(rows.map((r) => r.d)),
      todayKey,
    );
    return {
      checkedIn: true,
      recorded: !sameVisit,
      alreadyCheckedIn: sameVisit,
      firstVisitToday: !sameVisit && before === 0,
      visitsToday,
      day: todayKey,
      checkedInAt,
      currentStreak: current,
      longestStreak: longest,
    };
  }

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  async findMine(userId: string, query: QueryActivitiesDto) {
    return this.queryActivities({ userId }, query);
  }

  async findByUser(userId: string, query: QueryActivitiesDto) {
    return this.queryActivities({ userId }, query);
  }

  private async queryActivities(
    filter: { userId: string; module?: string },
    query: QueryActivitiesDto,
  ) {
    const { page, limit, module, action, from, to } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.UserActivityWhereInput = { userId: filter.userId };
    if (module) where.module = module;
    if (action) where.action = action as ActivityAction;
    if (from || to) {
      where.createdAt = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lt: new Date(to) } : {}),
      };
    }

    const [data, total] = await Promise.all([
      this.prisma.userActivity.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: { id: true, name: true, email: true, profileImgUrl: true },
          },
        },
      }),
      this.prisma.userActivity.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
