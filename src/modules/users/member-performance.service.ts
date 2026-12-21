import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from 'generated/src/prisma/client';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { perm, SUPER_ADMIN_ROLE } from 'src/common/constants/permissions.constant';
import { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { MemberPerformanceQueryDto } from './dto/member-performance-query.dto';

const DAY_MS = 24 * 60 * 60 * 1000;
export const STREAK_LOOKBACK_DAYS = 400;

/** Lead activity types that represent hands-on outreach by the member. */
const OUTREACH_TYPES = new Set([
  'EMAIL_SENT',
  'DM_SENT',
  'COLD_CALL',
  'FOLLOW_UP',
  'MEETING_SCHEDULED',
  'MEETING_COMPLETED',
]);

export interface DailyPoint {
  date: string;
  leadsAdded: number;
  outreach: number;
  leadUpdates: number;
  tasksCompleted: number;
  actions: number;
  checkedIn: boolean;
  active: boolean;
}

/**
 * Aggregates a single member's performance from data the platform already
 * records: leads they added or own, lead activities they performed, tasks
 * assigned to them (completion via Task.completedAt), and their audit log
 * (logins = check-ins; any recorded action = active day).
 */
/** Areas whose work is never shown to the whole team. */
const PRIVATE_MODULES = [
  'auth',
  'check_in',
  'data_management',
  'expenses',
  'roles',
  'settings',
  'user_activity',
  'users',
];

@Injectable()
export class MemberPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  assertCanView(viewer: JwtPayload, memberId: string) {
    if (viewer.sub === memberId) return;
    if (viewer.role === SUPER_ADMIN_ROLE) return;
    const perms = viewer.permissions ?? [];
    if (
      perms.includes(perm('team_management', 'READ')) ||
      perms.includes(perm('user_activity', 'READ'))
    ) {
      return;
    }
    throw new ForbiddenException(
      "You do not have permission to view this member's performance",
    );
  }

  /**
   * Daily activity counts for every member over the last `days` days, oldest
   * first and ending today. Lead changes are recorded in both logs, so only
   * the lead entries missing from the audit log (outreach, notes) are added.
   */
  async getActivityTrend(query: MemberPerformanceQueryDto) {
    const days = query.days ?? 30;
    const tz = query.tzOffset ?? 0;
    const todayKey = dayKey(new Date(), tz);
    const from = localMidnightUtc(todayKey, tz, -(days - 1));
    const rows = await this.prisma.$queryRaw<
      { userId: string; d: string; n: number }[]
    >(Prisma.sql`
      SELECT "userId", to_char("createdAt" + make_interval(mins => ${tz}::int), 'YYYY-MM-DD') AS d, COUNT(*)::int AS n
        FROM (
          SELECT "userId", "createdAt" FROM "UserActivity"
           WHERE "userId" IS NOT NULL AND "createdAt" >= ${from}
          UNION ALL
          SELECT "userId", "createdAt" FROM "LeadActivity"
           WHERE "userId" IS NOT NULL AND "createdAt" >= ${from}
             AND "type"::text NOT IN ('LEAD_CREATED', 'LEAD_ASSIGNED', 'STATUS_CHANGED', 'LEAD_UPDATED')
        ) a
       GROUP BY 1, 2
    `);
    const dates = Array.from({ length: days }, (_, i) =>
      shiftKey(todayKey, i - days + 1),
    );
    const index = new Map(dates.map((d, i) => [d, i]));
    const members: Record<string, number[]> = {};
    for (const r of rows) {
      const i = index.get(r.d);
      if (i === undefined) continue;
      (members[r.userId] ??= new Array<number>(days).fill(0))[i] = r.n;
    }
    return { days, from: dates[0], to: todayKey, members };
  }

  /**
   * What every member may see about the others: daily activity counts, when
   * they were last active, and the kind of work they last did.
   */
  async getTeamActivity(query: MemberPerformanceQueryDto) {
    const [users, trend, lastRows, workRows] = await Promise.all([
      this.prisma.user.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          profileImgUrl: true,
          lastLoginAt: true,
          role: { select: { name: true } },
        },
      }),
      this.getActivityTrend(query),
      this.prisma.$queryRaw<{ userId: string; at: Date }[]>(Prisma.sql`
        SELECT "userId", MAX("createdAt") AS at FROM (
          SELECT "userId", "createdAt" FROM "UserActivity" WHERE "userId" IS NOT NULL
          UNION ALL
          SELECT "userId", "createdAt" FROM "LeadActivity" WHERE "userId" IS NOT NULL
        ) a GROUP BY 1
      `),
      this.prisma.$queryRaw<
        { userId: string; action: string; module: string; at: Date }[]
      >(Prisma.sql`
        SELECT DISTINCT ON ("userId") "userId", action, module, "createdAt" AS at FROM (
          SELECT "userId", "action"::text AS action, "module" AS module, "createdAt" FROM "UserActivity"
           WHERE "userId" IS NOT NULL AND "action"::text IN ('CREATE', 'UPDATE', 'DELETE', 'ASSIGN')
             AND "module" NOT IN (${Prisma.join(PRIVATE_MODULES)})
          UNION ALL
          SELECT "userId", "type"::text AS action, 'leads' AS module, "createdAt" FROM "LeadActivity"
           WHERE "userId" IS NOT NULL
             AND "type"::text NOT IN ('LEAD_CREATED', 'LEAD_ASSIGNED', 'STATUS_CHANGED', 'LEAD_UPDATED')
        ) a ORDER BY "userId", "createdAt" DESC
      `),
    ]);
    const last = new Map(lastRows.map((r) => [r.userId, r.at]));
    const work = new Map(
      workRows.map(({ userId, ...rest }) => [userId, rest] as const),
    );
    return users.map((u) => ({
      id: u.id,
      name: u.name,
      profileImgUrl: u.profileImgUrl,
      role: u.role?.name ?? null,
      lastActiveAt: last.get(u.id) ?? u.lastLoginAt ?? null,
      activity: trend.members[u.id] ?? new Array<number>(trend.days).fill(0),
      latestWork: work.get(u.id) ?? null,
    }));
  }

  async getPerformance(memberId: string, query: MemberPerformanceQueryDto) {
    const days = query.days ?? 30;
    const tz = query.tzOffset ?? 0;
    const now = new Date();

    const user = await this.prisma.user.findUnique({
      where: { id: memberId },
      select: {
        id: true,
        name: true,
        email: true,
        profileImgUrl: true,
        lastLoginAt: true,
        createdAt: true,
        role: { select: { id: true, name: true } },
        addedBy: { select: { id: true, name: true } },
      },
    });
    if (!user) throw new NotFoundException('Member not found');

    // Window boundaries aligned to the viewer's local midnight.
    const todayKey = dayKey(now, tz);
    const from = localMidnightUtc(todayKey, tz, -(days - 1));
    const prevFrom = new Date(from.getTime() - days * DAY_MS);
    const streakFrom = localMidnightUtc(todayKey, tz, -STREAK_LOOKBACK_DAYS);
    const ownedLeadWhere: Prisma.LeadWhereInput = {
      OR: [{ addedById: memberId }, { assignedToId: memberId }],
    };
    const assignedTaskWhere: Prisma.TaskWhereInput = {
      assignees: { some: { userId: memberId } },
    };

    const [
      leadsAddedRows,
      leadActivityRows,
      tasksCompletedRows,
      userActivityRows,
      leadsAddedTotal,
      leadsAssignedTotal,
      leadStatusGroups,
      leadSourceGroups,
      convertedInRange,
      convertedPrev,
      taskStatusGroups,
      overdueTasks,
      activeDayRows,
      checkInDayRows,
      leadRankGroups,
      taskRankGroups,
      teamSize,
      recentLeads,
      recentTasks,
      upcomingTasks,
    ] = await Promise.all([
      this.prisma.lead.findMany({
        where: { addedById: memberId, createdAt: { gte: prevFrom } },
        select: { createdAt: true },
      }),
      this.prisma.leadActivity.findMany({
        where: { userId: memberId, createdAt: { gte: prevFrom } },
        select: { type: true, createdAt: true },
      }),
      this.prisma.task.findMany({
        where: { ...assignedTaskWhere, completedAt: { gte: prevFrom } },
        select: { completedAt: true, deadline: true },
      }),
      this.prisma.userActivity.findMany({
        where: { userId: memberId, createdAt: { gte: prevFrom } },
        select: { action: true, module: true, createdAt: true },
      }),
      this.prisma.lead.count({ where: { addedById: memberId } }),
      this.prisma.lead.count({ where: { assignedToId: memberId } }),
      this.prisma.lead.groupBy({
        by: ['status'],
        where: ownedLeadWhere,
        _count: { _all: true },
      }),
      this.prisma.lead.groupBy({
        by: ['source'],
        where: { addedById: memberId },
        _count: { _all: true },
      }),
      this.prisma.lead.count({
        where: { ...ownedLeadWhere, status: 'CONVERTED', convertedAt: { gte: from } },
      }),
      this.prisma.lead.count({
        where: {
          ...ownedLeadWhere,
          status: 'CONVERTED',
          convertedAt: { gte: prevFrom, lt: from },
        },
      }),
      this.prisma.task.groupBy({
        by: ['status'],
        where: assignedTaskWhere,
        _count: { _all: true },
      }),
      this.prisma.task.count({
        where: { ...assignedTaskWhere, status: { not: 'DONE' }, deadline: { lt: now } },
      }),
      this.prisma.$queryRaw<{ d: string }[]>(Prisma.sql`
        SELECT DISTINCT to_char("createdAt" + make_interval(mins => ${tz}::int), 'YYYY-MM-DD') AS d
          FROM "UserActivity" WHERE "userId" = ${memberId} AND "createdAt" >= ${streakFrom}
        UNION
        SELECT DISTINCT to_char("createdAt" + make_interval(mins => ${tz}::int), 'YYYY-MM-DD') AS d
          FROM "LeadActivity" WHERE "userId" = ${memberId} AND "createdAt" >= ${streakFrom}
      `),
      this.prisma.$queryRaw<{ d: string }[]>(Prisma.sql`
        SELECT DISTINCT to_char("createdAt" + make_interval(mins => ${tz}::int), 'YYYY-MM-DD') AS d
          FROM "UserActivity"
         WHERE "userId" = ${memberId} AND "action" IN ('LOGIN', 'CHECK_IN') AND "createdAt" >= ${streakFrom}
      `),
      this.prisma.lead.groupBy({
        by: ['addedById'],
        where: { createdAt: { gte: from }, addedById: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.taskAssignee.groupBy({
        by: ['userId'],
        where: { task: { completedAt: { gte: from } } },
        _count: { _all: true },
      }),
      this.prisma.user.count(),
      this.prisma.lead.findMany({
        where: ownedLeadWhere,
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: {
          id: true,
          businessName: true,
          status: true,
          source: true,
          createdAt: true,
          addedById: true,
          assignedToId: true,
        },
      }),
      this.prisma.task.findMany({
        where: { ...assignedTaskWhere, status: 'DONE' },
        orderBy: [{ completedAt: { sort: 'desc', nulls: 'last' } }],
        take: 6,
        select: { id: true, title: true, priority: true, completedAt: true, deadline: true },
      }),
      this.prisma.task.findMany({
        where: { ...assignedTaskWhere, status: { not: 'DONE' } },
        orderBy: [{ deadline: { sort: 'asc', nulls: 'last' } }],
        take: 6,
        select: { id: true, title: true, priority: true, status: true, deadline: true },
      }),
    ]);

    // ---- Daily series (current window) ------------------------------------
    const daily = new Map<string, DailyPoint>();
    for (let i = 0; i < days; i++) {
      const key = shiftKey(todayKey, -(days - 1) + i);
      daily.set(key, {
        date: key,
        leadsAdded: 0,
        outreach: 0,
        leadUpdates: 0,
        tasksCompleted: 0,
        actions: 0,
        checkedIn: false,
        active: false,
      });
    }

    const inCurrent = (d: Date) => d >= from;
    const cur = { leadsAdded: 0, outreach: 0, tasksCompleted: 0, actions: 0 };
    const prev = { leadsAdded: 0, outreach: 0, tasksCompleted: 0, actions: 0 };
    const heatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
    const moduleCounts = new Map<string, number>();
    const prevActiveDays = new Set<string>();

    const bump = (d: Date, field: keyof typeof cur) => {
      if (inCurrent(d)) {
        cur[field]++;
        const p = daily.get(dayKey(d, tz));
        if (p) {
          if (field === 'leadsAdded') p.leadsAdded++;
          else if (field === 'outreach') p.outreach++;
          else if (field === 'tasksCompleted') p.tasksCompleted++;
          else p.actions++;
        }
      } else {
        prev[field]++;
      }
    };
    const markActive = (d: Date) => {
      if (inCurrent(d)) {
        const local = new Date(d.getTime() + tz * 60000);
        heatmap[local.getUTCDay()][local.getUTCHours()]++;
        const p = daily.get(dayKey(d, tz));
        if (p) p.active = true;
      } else {
        prevActiveDays.add(dayKey(d, tz));
      }
    };

    for (const l of leadsAddedRows) bump(l.createdAt, 'leadsAdded');
    for (const a of leadActivityRows) {
      if (OUTREACH_TYPES.has(a.type)) bump(a.createdAt, 'outreach');
      else if (a.type !== 'LEAD_CREATED' && inCurrent(a.createdAt)) {
        const p = daily.get(dayKey(a.createdAt, tz));
        if (p) p.leadUpdates++;
      }
      markActive(a.createdAt);
    }
    let completedOnTime = 0;
    let completedWithDeadline = 0;
    for (const t of tasksCompletedRows) {
      if (!t.completedAt) continue;
      bump(t.completedAt, 'tasksCompleted');
      if (inCurrent(t.completedAt) && t.deadline) {
        completedWithDeadline++;
        if (t.completedAt <= t.deadline) completedOnTime++;
      }
    }
    const prevCheckIns = new Set<string>();
    for (const a of userActivityRows) {
      if (a.action === 'LOGIN' || a.action === 'CHECK_IN') {
        const key = dayKey(a.createdAt, tz);
        if (inCurrent(a.createdAt)) {
          const p = daily.get(key);
          if (p) p.checkedIn = true;
        } else {
          prevCheckIns.add(key);
        }
      } else {
        bump(a.createdAt, 'actions');
        if (inCurrent(a.createdAt)) {
          moduleCounts.set(a.module, (moduleCounts.get(a.module) ?? 0) + 1);
        }
      }
      markActive(a.createdAt);
    }
    // A check-in day is always an active day.
    for (const p of daily.values()) if (p.checkedIn) p.active = true;
    for (const k of prevCheckIns) prevActiveDays.add(k);

    const series = [...daily.values()];
    const activeDays = series.filter((p) => p.active).length;
    const checkInDays = series.filter((p) => p.checkedIn).length;

    // ---- Streaks -----------------------------------------------------------
    const activeSet = new Set(activeDayRows.map((r) => r.d));
    for (const r of checkInDayRows) activeSet.add(r.d);
    const { current: currentStreak, longest: longestStreak } = streaks(activeSet, todayKey);

    // ---- Tasks -------------------------------------------------------------
    const taskStatus: Record<string, number> = { TO_DO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    for (const g of taskStatusGroups) taskStatus[g.status] = g._count._all;
    const tasksTotal = Object.values(taskStatus).reduce((a, b) => a + b, 0);

    // ---- Leads -------------------------------------------------------------
    const leadStatus = leadStatusGroups
      .map((g) => ({ status: g.status, count: g._count._all }))
      .sort((a, b) => b.count - a.count);
    const ownedTotal = leadStatus.reduce((a, b) => a + b.count, 0);
    const statusCount = (s: string) => leadStatus.find((x) => x.status === s)?.count ?? 0;
    const converted = statusCount('CONVERTED');
    const responded = statusCount('RESPONDED') + converted;

    // ---- Team rank (current window) ----------------------------------------
    const rankOf = (groups: { key: string | null; count: number }[]) => {
      const mine = groups.find((g) => g.key === memberId)?.count ?? 0;
      if (mine === 0) return { rank: null, value: 0, of: teamSize };
      const better = groups.filter((g) => g.count > mine).length;
      return { rank: better + 1, value: mine, of: teamSize };
    };

    return {
      member: user,
      range: {
        days,
        from: from.toISOString(),
        to: now.toISOString(),
        tzOffset: tz,
      },
      summary: {
        leads: {
          addedTotal: leadsAddedTotal,
          assignedTotal: leadsAssignedTotal,
          ownedTotal,
          converted,
          responded,
          conversionRate: ratio(converted, ownedTotal),
          responseRate: ratio(responded, ownedTotal),
          addedInRange: cur.leadsAdded,
          addedPrevRange: prev.leadsAdded,
          outreachInRange: cur.outreach,
          outreachPrevRange: prev.outreach,
          convertedInRange,
          convertedPrevRange: convertedPrev,
        },
        tasks: {
          total: tasksTotal,
          byStatus: taskStatus,
          open: tasksTotal - taskStatus.DONE,
          overdue: overdueTasks,
          completionRate: ratio(taskStatus.DONE, tasksTotal),
          completedInRange: cur.tasksCompleted,
          completedPrevRange: prev.tasksCompleted,
          onTimeRate: completedWithDeadline ? ratio(completedOnTime, completedWithDeadline) : null,
        },
        engagement: {
          activeDays,
          activeDaysPrevRange: prevActiveDays.size,
          checkInDays,
          checkInDaysPrevRange: prevCheckIns.size,
          consistency: ratio(activeDays, days),
          currentStreak,
          longestStreak,
          actionsInRange: cur.actions,
          actionsPrevRange: prev.actions,
          lastActiveAt: latest([
            ...userActivityRows.map((a) => a.createdAt),
            ...leadActivityRows.map((a) => a.createdAt),
          ]),
        },
        rank: {
          leadsAdded: rankOf(
            leadRankGroups.map((g) => ({ key: g.addedById, count: g._count._all })),
          ),
          tasksCompleted: rankOf(
            taskRankGroups.map((g) => ({ key: g.userId, count: g._count._all })),
          ),
        },
      },
      daily: series,
      heatmap,
      leadStatus,
      leadSources: leadSourceGroups
        .map((g) => ({ source: g.source ?? 'UNKNOWN', count: g._count._all }))
        .sort((a, b) => b.count - a.count),
      modules: [...moduleCounts.entries()]
        .map(([module, count]) => ({ module, count }))
        .sort((a, b) => b.count - a.count),
      recentLeads: recentLeads.map((l) => ({
        id: l.id,
        businessName: l.businessName,
        status: l.status,
        source: l.source,
        createdAt: l.createdAt,
        relation: l.addedById === memberId ? 'ADDED' : 'ASSIGNED',
      })),
      recentTasks,
      upcomingTasks,
    };
  }
}

// ---------------------------------------------------------------------------
// Date helpers (all keys are YYYY-MM-DD in the viewer's local calendar)
// ---------------------------------------------------------------------------

export function dayKey(d: Date, tzOffsetMin: number): string {
  return new Date(d.getTime() + tzOffsetMin * 60000).toISOString().slice(0, 10);
}

export function shiftKey(key: string, deltaDays: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + deltaDays * DAY_MS).toISOString().slice(0, 10);
}

export function localMidnightUtc(key: string, tzOffsetMin: number, deltaDays = 0): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + deltaDays * DAY_MS - tzOffsetMin * 60000);
}

export function streaks(active: Set<string>, todayKey: string) {
  // Current streak may start today or yesterday (today isn't over yet).
  let current = 0;
  let cursor = active.has(todayKey) ? todayKey : shiftKey(todayKey, -1);
  while (active.has(cursor)) {
    current++;
    cursor = shiftKey(cursor, -1);
  }
  let longest = 0;
  for (const key of active) {
    if (active.has(shiftKey(key, -1))) continue; // not the start of a run
    let len = 1;
    let k = shiftKey(key, 1);
    while (active.has(k)) {
      len++;
      k = shiftKey(k, 1);
    }
    longest = Math.max(longest, len);
  }
  return { current, longest };
}

function ratio(a: number, b: number): number {
  return b > 0 ? Math.round((a / b) * 1000) / 10 : 0;
}

function latest(dates: Date[]): string | null {
  if (!dates.length) return null;
  return new Date(dates.reduce((m, d) => Math.max(m, d.getTime()), 0)).toISOString();
}
