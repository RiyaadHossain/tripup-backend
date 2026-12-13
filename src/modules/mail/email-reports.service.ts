import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { MailService } from './mail.service';
import { CompetitionService } from 'src/modules/competition/services/competition.service';
import { MAIL_TIMEZONE } from './templates/emails';
import type { TaskLine } from './templates/layout';
import { adminUrl } from './templates/layout';

const DAY = 86_400_000;
/** Most tasks listed per section before "and N more…". */
const LIST_LIMIT = 6;

/** Wall-clock parts of a date in the team's timezone. */
function zoned(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: MAIL_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
  };
}

/** Whole days from today to the deadline in the team's timezone (0 = today). */
function daysUntil(deadline: Date, now: Date) {
  const a = zoned(deadline);
  const b = zoned(now);
  return Math.round(
    (Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / DAY,
  );
}

function dueNote(
  deadline: Date | null,
  now: Date,
): Pick<TaskLine, 'note' | 'noteTone'> {
  if (!deadline) return {};
  const days = daysUntil(deadline, now);
  if (days < -1) return { note: `${-days} days overdue`, noteTone: 'danger' };
  if (days === -1) return { note: 'Due yesterday', noteTone: 'danger' };
  if (days === 0) return { note: 'Due today', noteTone: 'warning' };
  if (days === 1) return { note: 'Due tomorrow', noteTone: 'warning' };
  if (days <= 6) return { note: `Due in ${days} days`, noteTone: 'warning' };
  return {
    note: deadline.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: MAIL_TIMEZONE,
    }),
  };
}

const shortDate = (d: Date) =>
  d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: MAIL_TIMEZONE,
  });

export interface ReportRunResult {
  sent: number;
  skipped: number;
}

/**
 * Scheduled report emails:
 *  - Weekly task report: Mondays 9:00 (team timezone) to everyone with tasks.
 *  - Monthly report: the 1st at 9:00 for the month that just ended.
 * Both can also be run by hand (see EmailReportsController).
 */
@Injectable()
export class EmailReportsService {
  private readonly logger = new Logger(EmailReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly competition: CompetitionService,
  ) {}

  private get enabled() {
    return process.env.MAIL_REPORTS_DISABLED !== 'true';
  }

  @Cron('0 9 * * 1', { name: 'weekly-task-report', timeZone: MAIL_TIMEZONE })
  async weeklyCron() {
    if (!this.enabled) return;
    const r = await this.sendWeeklyTaskReports();
    this.logger.log(
      `Weekly task reports: ${r.sent} sent, ${r.skipped} skipped`,
    );
  }

  @Cron('0 9 1 * *', { name: 'monthly-report', timeZone: MAIL_TIMEZONE })
  async monthlyCron() {
    if (!this.enabled) return;
    const r = await this.sendMonthlyReports();
    this.logger.log(`Monthly reports: ${r.sent} sent, ${r.skipped} skipped`);
  }

  // ---------------------------------------------------------------------------
  // Weekly
  // ---------------------------------------------------------------------------

  /** Sends the weekly report to everyone (or one user) with assigned tasks. */
  async sendWeeklyTaskReports(
    onlyUserId?: string,
    now = new Date(),
  ): Promise<ReportRunResult> {
    const users = await this.prisma.user.findMany({
      where: onlyUserId ? { id: onlyUserId } : {},
      select: { id: true, name: true, email: true },
    });
    const weekAgo = new Date(now.getTime() - 7 * DAY);
    const weekEnd = new Date(now.getTime() + 6 * DAY);
    const weekLabel = `${shortDate(now)} – ${shortDate(weekEnd)}`;

    let sent = 0;
    let skipped = 0;
    for (const user of users) {
      const [open, completedLastWeek] = await Promise.all([
        this.prisma.task.findMany({
          where: {
            status: { not: 'DONE' },
            assignees: { some: { userId: user.id } },
          },
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            deadline: true,
          },
          orderBy: [
            { deadline: { sort: 'asc', nulls: 'last' } },
            { number: 'asc' },
          ],
        }),
        this.prisma.task.count({
          where: {
            status: 'DONE',
            completedAt: { gte: weekAgo, lte: now },
            assignees: { some: { userId: user.id } },
          },
        }),
      ]);

      // Nothing to report: no open work and nothing finished.
      if (!open.length && !completedLastWeek) {
        skipped++;
        continue;
      }

      const line = (t: (typeof open)[number]): TaskLine => ({
        code: `TASK-${t.number}`,
        title: t.title,
        href: adminUrl(`/tasks?task=${t.id}`),
        ...dueNote(t.deadline, now),
      });
      const overdue = open.filter(
        (t) => t.deadline && daysUntil(t.deadline, now) < 0,
      );
      const dueSoon = open.filter(
        (t) =>
          t.deadline &&
          daysUntil(t.deadline, now) >= 0 &&
          daysUntil(t.deadline, now) <= 6,
      );
      const listed = new Set([...overdue, ...dueSoon].map((t) => t.id));
      const inProgress = open.filter(
        (t) =>
          !listed.has(t.id) &&
          (t.status === 'IN_PROGRESS' || t.status === 'IN_REVIEW'),
      );
      const cut = (list: typeof open) => list.slice(0, LIST_LIMIT).map(line);
      const more = (list: typeof open) => Math.max(0, list.length - LIST_LIMIT);

      const ok = await this.mail.sendWeeklyTaskReport(user.email, {
        name: user.name,
        weekLabel,
        completedLastWeek,
        openCount: open.length,
        overdue: cut(overdue),
        dueThisWeek: cut(dueSoon),
        inProgress: cut(inProgress),
        more: {
          overdue: more(overdue),
          dueThisWeek: more(dueSoon),
          inProgress: more(inProgress),
        },
      });
      if (ok) sent++;
      else skipped++;
    }
    return { sent, skipped };
  }

  // ---------------------------------------------------------------------------
  // Monthly
  // ---------------------------------------------------------------------------

  /**
   * Sends each member their report for a month ("YYYY-MM"); by default the
   * month that just ended.
   */
  async sendMonthlyReports(
    onlyUserId?: string,
    month?: string,
    now = new Date(),
  ): Promise<ReportRunResult> {
    const { y, m } = zoned(now);
    const [year, mon] = month
      ? month.split('-').map(Number)
      : m === 1
        ? [y - 1, 12]
        : [y, m - 1];
    const monthKey = `${year}-${String(mon).padStart(2, '0')}`;
    // Month boundaries in the team's timezone (Asia/Dhaka is UTC+6, no DST).
    const offsetMs = this.offsetMs(new Date(Date.UTC(year, mon - 1, 15)));
    const start = new Date(Date.UTC(year, mon - 1, 1) - offsetMs);
    const end = new Date(Date.UTC(year, mon, 1) - offsetMs);
    const monthLabel = new Date(Date.UTC(year, mon - 1, 15)).toLocaleDateString(
      'en-US',
      {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      },
    );

    const [users, teams, standing] = await Promise.all([
      this.prisma.user.findMany({
        where: onlyUserId ? { id: onlyUserId } : {},
        select: { id: true, name: true, email: true },
      }),
      this.prisma.competitionTeam.findMany({
        where: { active: true },
        select: { id: true, name: true, memberIds: true },
      }),
      this.teamStanding(monthKey),
    ]);

    let sent = 0;
    let skipped = 0;
    for (const user of users) {
      const mine = { OR: [{ addedById: user.id }, { assignedToId: user.id }] };
      const [leadsAdded, leadsConverted, tasksCompleted, tasksOverdue] =
        await Promise.all([
          this.prisma.lead.count({
            where: { addedById: user.id, createdAt: { gte: start, lt: end } },
          }),
          this.prisma.lead.count({
            where: {
              ...mine,
              status: 'CONVERTED',
              convertedAt: { gte: start, lt: end },
            },
          }),
          this.prisma.task.count({
            where: {
              status: 'DONE',
              completedAt: { gte: start, lt: end },
              assignees: { some: { userId: user.id } },
            },
          }),
          this.prisma.task.count({
            where: {
              status: { not: 'DONE' },
              deadline: { lt: now },
              assignees: { some: { userId: user.id } },
            },
          }),
        ]);
      const team = teams.find((t) => t.memberIds.includes(user.id));
      const rank = team ? standing.indexOf(team.id) + 1 : 0;

      const ok = await this.mail.sendMonthlyReport(user.email, {
        name: user.name,
        monthLabel,
        leadsAdded,
        leadsConverted,
        tasksCompleted,
        tasksOverdue,
        teamName: team?.name ?? null,
        teamRank: rank > 0 ? rank : null,
        teamCount: standing.length,
      });
      if (ok) sent++;
      else skipped++;
    }
    return { sent, skipped };
  }

  /** Team ids in leaderboard order (competition points) for a month. */
  private async teamStanding(month: string): Promise<string[]> {
    try {
      const rows = await this.competition.getTeamsLeaderboard(month);
      return rows.map((r) => r.teamId);
    } catch (err) {
      this.logger.warn(
        `Could not load the team leaderboard for ${month}: ${String(err)}`,
      );
      return [];
    }
  }

  /** The team timezone's UTC offset at a moment, in milliseconds. */
  private offsetMs(at: Date) {
    const local = new Date(
      at.toLocaleString('en-US', { timeZone: MAIL_TIMEZONE }),
    );
    const utc = new Date(at.toLocaleString('en-US', { timeZone: 'UTC' }));
    return local.getTime() - utc.getTime();
  }
}
