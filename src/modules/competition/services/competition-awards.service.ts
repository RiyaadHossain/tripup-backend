import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { CompetitionService } from './competition.service';
import {
  COMPETITION_TZ,
  CompetitionMetricsService,
  currentMonth,
  dayKey,
  monthPeriod,
} from './competition-metrics.service';

const METRIC_LABEL: Record<string, string> = {
  leads: 'leads collected',
  converted: 'leads converted',
  revenue: 'BDT in conversions',
  tasks: 'tasks completed',
  streak: 'day sign-in streak',
};

const monthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

const previousMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

interface NewAward {
  awardKey: string;
  recipientId: string;
  name: string;
  description: string;
  kind: 'badge' | 'milestone' | 'challenge' | 'winner';
  period: string;
  badgeId?: string;
}

/**
 * Hands out competition awards automatically, from real activity:
 *  - badges, once per person per month when a badge's target is reached;
 *  - milestones, when the organization reaches the target (to contributors);
 *  - challenges, when one ends (win bonus + award to the winning team,
 *    award to every team that reached all targets);
 *  - monthly winners, finalized for the month that just ended.
 * Each award is stored once (awardKey) and the person is notified.
 * Runs every 15 minutes and when someone opens Team Competition.
 */
@Injectable()
export class CompetitionAwardsService {
  private readonly logger = new Logger(CompetitionAwardsService.name);
  private running: Promise<void> | null = null;
  private lastRun = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly competition: CompetitionService,
    private readonly metrics: CompetitionMetricsService,
    private readonly notifications: NotificationsService,
  ) {}

  private get enabled() {
    return process.env.COMPETITION_AUTOMATION_DISABLED !== 'true';
  }

  @Cron('*/15 * * * *', {
    name: 'competition-awards',
    timeZone: COMPETITION_TZ,
  })
  async scheduled() {
    if (this.enabled) await this.sync();
  }

  /** Runs the sync if it has not run in the last minute (page loads). */
  async syncIfStale() {
    if (!this.enabled || Date.now() - this.lastRun < 60_000) return;
    await this.sync();
  }

  /** One sync at a time; concurrent callers wait for the same run. */
  sync(): Promise<void> {
    if (!this.running) {
      this.running = this.runAll()
        .catch((err) => this.logger.error('Award sync failed', err as Error))
        .finally(() => {
          this.lastRun = Date.now();
          this.running = null;
        });
    }
    return this.running;
  }

  private async runAll() {
    const month = currentMonth();
    await this.syncBadges(month);
    // Activity late on the last day can land after the last run of a month.
    if (Number(dayKey(new Date()).slice(8)) <= 2)
      await this.syncBadges(previousMonth(month));
    await this.syncMilestones();
    await this.syncChallenges();
    await this.finalizeLastMonth(month);
  }

  // ---------------------------------------------------------------------------

  private async grant(awards: NewAward[]) {
    if (!awards.length) return 0;
    const existing = await this.prisma.competitionAchievement.findMany({
      where: { awardKey: { in: awards.map((a) => a.awardKey) } },
      select: { awardKey: true },
    });
    const have = new Set(existing.map((e) => e.awardKey));
    const fresh = awards.filter((a) => !have.has(a.awardKey));
    if (!fresh.length) return 0;
    await this.prisma.competitionAchievement.createMany({
      data: fresh.map((a) => ({ ...a, date: dayKey(new Date()) })),
      skipDuplicates: true,
    });
    await this.notifications
      .create(
        fresh.map((a) => ({
          userId: a.recipientId,
          title: `🏅 ${a.name}`,
          message: a.description.replace(/\s*\[value=[^\]]*\]$/, ''),
          type: 'ACHIEVEMENT_EARNED' as const,
          module: 'competition',
          metadata: { kind: a.kind, period: a.period, badgeId: a.badgeId },
        })),
      )
      .catch((err) =>
        this.logger.warn(`Award notifications failed: ${String(err)}`),
      );
    return fresh.length;
  }

  /** Badges: anyone who reached a badge's target this month earns it. */
  async syncBadges(month: string) {
    const badges = await this.prisma.competitionBadge.findMany();
    if (!badges.length) return 0;
    const users = await this.prisma.user.findMany({ select: { id: true } });
    const teams = await this.prisma.competitionTeam.findMany({
      where: { active: true },
      select: { memberIds: true },
    });
    const teamOf = new Map<string, string[]>();
    for (const t of teams)
      for (const id of t.memberIds) teamOf.set(id, t.memberIds);
    const stats = await this.metrics.compute(
      users.map((u) => u.id),
      monthPeriod(month),
      teamOf,
    );
    const awards: NewAward[] = [];
    for (const badge of badges) {
      for (const [userId, m] of stats) {
        const value = Number(m[badge.metric as keyof typeof m] ?? 0);
        if (badge.target > 0 && value >= badge.target) {
          awards.push({
            awardKey: `badge:${badge.id}:${userId}:${month}`,
            recipientId: userId,
            name: badge.title,
            description: `${value.toLocaleString('en-US')} ${METRIC_LABEL[badge.metric] ?? badge.metric} in ${monthLabel(month)} [value=${value}]`,
            kind: 'badge',
            period: month,
            badgeId: badge.id,
          });
        }
      }
    }
    return this.grant(awards);
  }

  /** Milestones: mark reached ones and award everyone who contributed. */
  async syncMilestones() {
    const open = await this.prisma.competitionMilestone.findMany({
      where: { active: true, completedAt: null },
    });
    let granted = 0;
    for (const ms of open) {
      const progress = await this.competition.getMilestoneProgress(ms.id);
      if (progress.current < ms.target || ms.target <= 0) continue;
      await this.prisma.competitionMilestone.update({
        where: { id: ms.id },
        data: { completedAt: new Date() },
      });
      granted += await this.grant(
        progress.contributors.map((c) => ({
          awardKey: `milestone:${ms.id}:${c.employeeId}`,
          recipientId: c.employeeId,
          name: `Milestone reached: ${ms.title}`,
          description: `You contributed ${c.value.toLocaleString('en-US')} to “${ms.title}”, which reached its target of ${ms.target.toLocaleString('en-US')}.`,
          kind: 'milestone',
          period: ms.id,
        })),
      );
      this.logger.log(`Milestone reached: ${ms.title}`);
    }
    return granted;
  }

  /** Challenges that have ended: record the winner and award teams. */
  async syncChallenges() {
    const today = dayKey(new Date());
    const ended = await this.prisma.competitionChallenge.findMany({
      where: {
        completedAt: null,
        archived: false,
        active: true,
        end: { lt: today, not: '' },
      },
    });
    let granted = 0;
    for (const ch of ended) {
      const standings = await this.competition.getTeamsLeaderboard(
        undefined,
        ch.id,
      );
      const winner = standings.find((t) => t.winner);
      const teams = await this.prisma.competitionTeam.findMany({
        where: { id: { in: standings.map((s) => s.teamId) } },
        select: { id: true, memberIds: true },
      });
      const members = new Map(teams.map((t) => [t.id, t.memberIds]));
      const awards: NewAward[] = [];
      for (const row of standings) {
        for (const userId of members.get(row.teamId) ?? []) {
          if (row.winner)
            awards.push({
              awardKey: `challenge:${ch.id}:${userId}`,
              recipientId: userId,
              name: `Challenge won: ${ch.name}`,
              description: `${row.name} won “${ch.name}” with ${row.points.toLocaleString('en-US')} points.${ch.reward ? ` Reward: ${ch.reward}.` : ''}`,
              kind: 'challenge',
              period: ch.id,
            });
          if (row.targetReached)
            awards.push({
              awardKey: `challenge-target:${ch.id}:${userId}`,
              recipientId: userId,
              name: `Targets reached: ${ch.name}`,
              description: `${row.name} reached every target in “${ch.name}”.`,
              kind: 'challenge',
              period: ch.id,
            });
        }
      }
      granted += await this.grant(awards);
      await this.prisma.competitionChallenge.update({
        where: { id: ch.id },
        data: { completedAt: new Date(), winnerTeamId: winner?.teamId ?? null },
      });
      this.logger.log(
        `Challenge ended: ${ch.name} → ${winner?.name ?? 'no winner'}`,
      );
    }
    return granted;
  }

  /** Locks in last month's winners once the month is over. */
  async finalizeLastMonth(month: string) {
    const last = previousMonth(month);
    const done = await this.prisma.competitionMonthlyWinners.findUnique({
      where: { month: last },
    });
    if (done) return;
    // Only when something happened that month.
    const [first] = await this.competition.getTeamsLeaderboard(last);
    const [mvp] = await this.competition.getIndividualsLeaderboard(last);
    if (!(first?.points > 0) && !(mvp?.points > 0)) return;
    try {
      const result = await this.competition.finalizeWinners(last);
      await this.awardMonthlyWinners(last, result.team, result.individual);
      this.logger.log(`Finalized winners for ${last}`);
    } catch (err) {
      this.logger.warn(`Auto-finalize ${last} skipped: ${String(err)}`);
    }
  }

  /** Awards for a finalized month (called by finalizeWinners). */
  async awardMonthlyWinners(
    month: string,
    team?: { id: string; name: string; points: number },
    individual?: { id: string; name: string; points: number },
  ) {
    const awards: NewAward[] = [];
    if (team) {
      const t = await this.prisma.competitionTeam.findUnique({
        where: { id: team.id },
        select: { memberIds: true },
      });
      for (const userId of t?.memberIds ?? [])
        awards.push({
          awardKey: `winner:team:${month}:${userId}`,
          recipientId: userId,
          name: `Team of the month · ${monthLabel(month)}`,
          description: `${team.name} finished first in ${monthLabel(month)} with ${team.points.toLocaleString('en-US')} points.`,
          kind: 'winner',
          period: month,
        });
    }
    if (individual)
      awards.push({
        awardKey: `winner:mvp:${month}:${individual.id}`,
        recipientId: individual.id,
        name: `Top performer · ${monthLabel(month)}`,
        description: `You were the top performer in ${monthLabel(month)} with ${individual.points.toLocaleString('en-US')} points.`,
        kind: 'winner',
        period: month,
      });
    return this.grant(awards);
  }
}
