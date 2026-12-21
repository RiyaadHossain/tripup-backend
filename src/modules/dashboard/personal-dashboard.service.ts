import { Injectable } from '@nestjs/common';
import { Prisma } from 'generated/src/prisma/client';
import { PrismaService } from 'src/database/prisma/prisma.service';
import {
  dayKey,
  localMidnightUtc,
  MemberPerformanceService,
  STREAK_LOOKBACK_DAYS,
  streaks,
} from 'src/modules/users/member-performance.service';

const WINDOW_DAYS = 30;
const LEADERBOARD_SIZE = 10;
const RECENT_ACTIVITY = 8;

export interface StreakEntry {
  rank: number;
  userId: string;
  name: string;
  profileImgUrl: string | null;
  role: string | null;
  currentStreak: number;
  longestStreak: number;
}

/**
 * The personal dashboard every member sees: their own tasks, streak,
 * contributions and activity, plus where they stand on the team streak
 * leaderboard. Only the member's own data is returned, apart from the
 * leaderboard (names, photos, streak lengths and daily activity counts).
 */
@Injectable()
export class PersonalDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly performance: MemberPerformanceService,
  ) {}

  async getMine(userId: string, tzOffset = 0) {
    const now = new Date();
    const todayKey = dayKey(now, tzOffset);
    const from = localMidnightUtc(todayKey, tzOffset, -(WINDOW_DAYS - 1));

    const [performance, leaderboard, contributionGroups, recentActivity] =
      await Promise.all([
        this.performance.getPerformance(userId, {
          days: WINDOW_DAYS,
          tzOffset,
        }),
        this.streakLeaderboard(todayKey, tzOffset),
        this.prisma.userActivity.groupBy({
          by: ['module', 'action'],
          where: {
            userId,
            createdAt: { gte: from },
            action: { in: ['CREATE', 'UPDATE', 'DELETE', 'ASSIGN'] },
          },
          _count: { _all: true },
        }),
        this.prisma.userActivity.findMany({
          where: { userId, action: { notIn: ['LOGIN', 'CHECK_IN'] } },
          orderBy: { createdAt: 'desc' },
          take: RECENT_ACTIVITY,
          select: {
            id: true,
            action: true,
            module: true,
            objectId: true,
            objectMeta: true,
            userId: true,
            createdAt: true,
            user: { select: { id: true, name: true } },
          },
        }),
      ]);

    // ---- Contributions by area (last 30 days) -----------------------------
    const byModule = new Map<
      string,
      { module: string; created: number; updated: number; other: number }
    >();
    for (const g of contributionGroups) {
      const row = byModule.get(g.module) ?? {
        module: g.module,
        created: 0,
        updated: 0,
        other: 0,
      };
      if (g.action === 'CREATE') row.created += g._count._all;
      else if (g.action === 'UPDATE') row.updated += g._count._all;
      else row.other += g._count._all;
      byModule.set(g.module, row);
    }
    const contributions = [...byModule.values()]
      .map((r) => ({ ...r, total: r.created + r.updated + r.other }))
      .sort((a, b) => b.total - a.total);

    const me = leaderboard.find((e) => e.userId === userId) ?? null;

    return {
      windowDays: WINDOW_DAYS,
      performance,
      contributions,
      recentActivity,
      streakLeaderboard: {
        top: leaderboard.slice(0, LEADERBOARD_SIZE),
        me,
        total: leaderboard.length,
      },
    };
  }

  /**
   * Everyone's place on the streak board, with how many actions they took on
   * each of the last 30 days (oldest first, ending today). Counts only: what
   * they did stays behind the activity log's own permission.
   */
  async getStreakLeaderboard(tzOffset = 0) {
    const [entries, trend] = await Promise.all([
      this.streakLeaderboard(dayKey(new Date(), tzOffset), tzOffset),
      this.performance.getActivityTrend({ days: WINDOW_DAYS, tzOffset }),
    ]);
    return entries.map((e) => ({
      ...e,
      activity:
        trend.members[e.userId] ?? new Array<number>(trend.days).fill(0),
    }));
  }

  /**
   * Current activity streak for every member (consecutive days with any
   * recorded action or sign-in, up to today or yesterday), ranked longest
   * first. Every row gets its own place (1, 2, 3…): ties go to the longer
   * best-ever streak, then to more active days overall, then by name.
   */
  private async streakLeaderboard(
    todayKey: string,
    tzOffset: number,
  ): Promise<StreakEntry[]> {
    const since = localMidnightUtc(todayKey, tzOffset, -STREAK_LOOKBACK_DAYS);

    const [users, dayRows] = await Promise.all([
      this.prisma.user.findMany({
        select: {
          id: true,
          name: true,
          profileImgUrl: true,
          role: { select: { name: true } },
        },
      }),
      this.prisma.$queryRaw<{ userId: string; d: string }[]>(Prisma.sql`
        SELECT DISTINCT "userId", to_char("createdAt" + make_interval(mins => ${tzOffset}::int), 'YYYY-MM-DD') AS d
          FROM "UserActivity" WHERE "userId" IS NOT NULL AND "createdAt" >= ${since}
        UNION
        SELECT DISTINCT "userId", to_char("createdAt" + make_interval(mins => ${tzOffset}::int), 'YYYY-MM-DD') AS d
          FROM "LeadActivity" WHERE "userId" IS NOT NULL AND "createdAt" >= ${since}
      `),
    ]);

    const daysByUser = new Map<string, Set<string>>();
    for (const r of dayRows) {
      const set = daysByUser.get(r.userId) ?? new Set<string>();
      set.add(r.d);
      daysByUser.set(r.userId, set);
    }

    const entries = users.map((u) => {
      const { current, longest } = streaks(
        daysByUser.get(u.id) ?? new Set(),
        todayKey,
      );
      return {
        userId: u.id,
        name: u.name,
        profileImgUrl: u.profileImgUrl,
        role: u.role?.name ?? null,
        currentStreak: current,
        longestStreak: longest,
        activeDays: daysByUser.get(u.id)?.size ?? 0,
      };
    });

    entries.sort(
      (a, b) =>
        b.currentStreak - a.currentStreak ||
        b.longestStreak - a.longestStreak ||
        b.activeDays - a.activeDays ||
        a.name.localeCompare(b.name),
    );

    return entries.map((e, i) => {
      const entry: Partial<typeof e> = { ...e };
      delete entry.activeDays;
      return { ...(entry as Omit<typeof e, 'activeDays'>), rank: i + 1 };
    });
  }
}
