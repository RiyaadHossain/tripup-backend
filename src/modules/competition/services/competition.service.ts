import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from 'src/database/prisma/prisma.service';
import {
  Cadence,
  ChallengeParameter,
  ChallengeType,
  MilestoneMetric,
  TargetMetric,
} from '../enums/competition.enums';
import {
  Achievement,
  Badge,
  Challenge,
  ChallengeTarget,
  Employee,
  Milestone,
  MonthlyWinners,
  PerformanceRecord,
  ScoringRules,
  Team,
  TeamDepartment,
  WinnerSnapshot,
  AuditInfo,
  CompetitionActivityKind,
} from '../interfaces/competition.interfaces';
import { CreateTeamDto } from '../dto/create-team.dto';
import { PatchTeamDto } from '../dto/patch-team.dto';
import { ScoringRulesDto } from '../dto/scoring-rules.dto';
import { CreateChallengeDto } from '../dto/create-challenge.dto';
import { PatchChallengeDto } from '../dto/patch-challenge.dto';
import { ArchiveChallengeDto } from '../dto/archive-challenge.dto';
import { UpsertPerformanceDto } from '../dto/upsert-performance.dto';
import { CreateBadgeDto } from '../dto/create-badge.dto';
import { PatchBadgeDto } from '../dto/patch-badge.dto';
import { CreateAchievementDto } from '../dto/create-achievement.dto';
import { CreateMilestoneDto } from '../dto/create-milestone.dto';
import { PatchMilestoneDto } from '../dto/patch-milestone.dto';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { MailService } from 'src/modules/mail/mail.service';
import { UserActivityService } from 'src/modules/user-activity/user-activity.service';
import {
  CompetitionMetricsService,
  currentMonth,
  datePeriod,
  dayKey,
  monthPeriod,
  monthsIn,
  Period,
  PersonMetrics,
  pointsFor,
} from './competition-metrics.service';

/** Teams always come back with their department's id and name. */
const TEAM_INCLUDE = {
  department: { select: { id: true, name: true, icon: true } },
} as const;

const DEFAULT_SCORING_RULES: ScoringRules = {
  lead: 10,
  conversion: 50,
  consistency: 20,
  contribution: 20,
  target: 100,
  win: 200,
};

@Injectable()
export class CompetitionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly mailService: MailService,
    private readonly activity: UserActivityService,
    private readonly metrics: CompetitionMetricsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Tracking: who created / changed competition items
  // ---------------------------------------------------------------------------

  /** Adds an entry to the activity log (module "competition"). */
  private track(
    action: 'CREATE' | 'UPDATE' | 'DELETE',
    kind: CompetitionActivityKind,
    actorId: string | null | undefined,
    item: { id: string; name: string },
    details?: string,
  ) {
    void this.activity.log(action, 'competition', actorId, {
      id: item.id,
      name: item.name,
      kind,
      ...(details ? { details } : {}),
    });
  }

  /** Names of users by id, for "created by / edited by". */
  private async userNames(ids: (string | null | undefined)[]) {
    const unique = [...new Set(ids.filter((id): id is string => !!id))];
    if (!unique.length) return new Map<string, string>();
    const users = await this.prisma.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, name: true },
    });
    return new Map(users.map((u) => [u.id, u.name]));
  }

  private auditOf(
    row: {
      createdById?: string | null;
      updatedById?: string | null;
      createdAt?: Date;
      updatedAt: Date;
    },
    names: Map<string, string>,
  ): AuditInfo {
    const person = (id?: string | null) =>
      id ? { id, name: names.get(id) ?? 'Former member' } : null;
    return {
      createdBy: person(row.createdById),
      createdAt: row.createdAt?.toISOString() ?? null,
      updatedBy: person(row.updatedById),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Recent competition changes, newest first. */
  async getActivity(limit = 50) {
    const rows = await this.prisma.userActivity.findMany({
      where: { module: 'competition' },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
      include: { user: { select: { id: true, name: true } } },
    });
    return rows.map((r) => {
      const meta = (r.objectMeta ?? {}) as {
        name?: string;
        kind?: string;
        details?: string;
      };
      return {
        id: r.id,
        action: r.action,
        kind: meta.kind ?? 'item',
        itemId: r.objectId,
        itemName: meta.name ?? '',
        details: meta.details ?? null,
        user: r.user ? { id: r.user.id, name: r.user.name } : null,
        at: r.createdAt.toISOString(),
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Helper: Get Current Month String (YYYY-MM)
  // ---------------------------------------------------------------------------
  private getCurrentMonth(): string {
    // In the team timezone, so the month turns over at local midnight.
    return currentMonth();
  }

  // ---------------------------------------------------------------------------
  // Employees Helper
  // ---------------------------------------------------------------------------
  async getEmployees(): Promise<Employee[]> {
    const users = await this.prisma.user.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        profileImgUrl: true,
        role: { select: { name: true } },
      },
    });

    return users.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role?.name ?? 'Member',
      avatar: u.profileImgUrl ?? null,
    }));
  }

  // ---------------------------------------------------------------------------
  // Overview (Bootstrap)
  // ---------------------------------------------------------------------------
  async getOverview(month?: string) {
    const selectedMonth = month || this.getCurrentMonth();

    const [
      teams,
      employees,
      records,
      challenges,
      achievements,
      rules,
      departments,
      badges,
      milestones,
      winningHistory,
    ] = await Promise.all([
      this.getTeams(),
      this.getEmployees(),
      this.getPerformance({ month: month ? selectedMonth : undefined }),
      this.getChallenges(),
      this.getAchievements(),
      this.getScoringRules(),
      this.getDepartments(),
      this.getBadges(),
      this.getMilestones(),
      this.getWinners(),
    ]);
    const rulesAudit = await this.getScoringRulesAudit();

    return {
      teams,
      employees,
      records,
      challenges,
      achievements,
      rules,
      departments,
      badges,
      milestones,
      winningHistory,
      rulesAudit,
    };
  }

  // ---------------------------------------------------------------------------
  // Departments (the same list tasks use; teams belong to one)
  // ---------------------------------------------------------------------------
  async getDepartments(): Promise<TeamDepartment[]> {
    return this.prisma.department.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, icon: true },
    });
  }

  private async assertDepartment(departmentId: string) {
    const dept = await this.prisma.department.findUnique({
      where: { id: departmentId },
      select: { id: true },
    });
    if (!dept) {
      throw new BadRequestException({
        message: 'Department does not exist',
        errors: [
          { field: 'departmentId', message: 'Department does not exist' },
        ],
      });
    }
  }

  private toTeam(t: {
    id: string;
    name: string;
    departmentId: string;
    department?: TeamDepartment | null;
    description: string | null;
    leaderId: string;
    memberIds: string[];
    icon: string;
    active: boolean;
    annualGoal: number | null;
    createdAt: Date;
  }): Team {
    return {
      id: t.id,
      name: t.name,
      departmentId: t.departmentId,
      department: t.department ?? null,
      description: t.description,
      leaderId: t.leaderId,
      memberIds: t.memberIds,
      icon: t.icon,
      active: t.active,
      annualGoal: t.annualGoal ?? undefined,
      createdAt: t.createdAt.toISOString(),
    };
  }

  // ---------------------------------------------------------------------------
  // Teams
  // ---------------------------------------------------------------------------
  async getTeams(active?: boolean, departmentId?: string): Promise<Team[]> {
    const where: any = {};
    if (active !== undefined) {
      where.active = active;
    }
    if (departmentId) {
      where.departmentId = departmentId;
    }

    const teams = await this.prisma.competitionTeam.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: TEAM_INCLUDE,
    });

    return teams.map((t) => this.toTeam(t));
  }

  async getTeam(id: string): Promise<Team> {
    const t = await this.prisma.competitionTeam.findUnique({
      where: { id },
      include: TEAM_INCLUDE,
    });
    if (!t) {
      throw new NotFoundException(`Team with ID "${id}" not found`);
    }
    return this.toTeam(t);
  }

  async createTeam(dto: CreateTeamDto, actorId?: string): Promise<Team> {
    const name = dto.name.trim();

    // 1. Name uniqueness
    const existingName = await this.prisma.competitionTeam.findUnique({
      where: { name },
    });
    if (existingName) {
      throw new ConflictException({
        message: 'Team name already exists',
        errors: [{ field: 'name', message: 'Team name already exists' }],
      });
    }

    // 2. Department must exist
    await this.assertDepartment(dto.departmentId);

    // 3. memberIds must contain leaderId
    if (!dto.memberIds.includes(dto.leaderId)) {
      throw new BadRequestException({
        message: 'leaderId must be included in memberIds',
        errors: [
          {
            field: 'leaderId',
            message: 'leaderId must be included in memberIds',
          },
        ],
      });
    }

    // 4. All memberIds must be existing users
    const users = await this.prisma.user.findMany({
      where: { id: { in: dto.memberIds } },
      select: { id: true },
    });
    const foundUserIds = new Set(users.map((u) => u.id));
    const missing = dto.memberIds.filter((id) => !foundUserIds.has(id));
    if (missing.length > 0) {
      throw new BadRequestException({
        message: `The following user IDs do not exist: ${missing.join(', ')}`,
        errors: [
          {
            field: 'memberIds',
            message: `Users not found: ${missing.join(', ')}`,
          },
        ],
      });
    }

    // 5. Active team rule: a user can belong to only one active team
    const isActive = dto.active !== false;
    if (isActive) {
      const activeTeamsWithMembers = await this.prisma.competitionTeam.findMany(
        {
          where: {
            active: true,
            memberIds: { hasSome: dto.memberIds },
          },
        },
      );

      if (activeTeamsWithMembers.length > 0) {
        const conflictingUsers = new Set<string>();
        for (const team of activeTeamsWithMembers) {
          for (const mId of dto.memberIds) {
            if (team.memberIds.includes(mId)) {
              conflictingUsers.add(mId);
            }
          }
        }
        throw new ConflictException({
          message: `User(s) already belong to an active team: ${Array.from(conflictingUsers).join(', ')}`,
          errors: [
            {
              field: 'memberIds',
              message: `User(s) already belong to an active team: ${Array.from(conflictingUsers).join(', ')}`,
            },
          ],
        });
      }
    }

    const team = await this.prisma.competitionTeam.create({
      data: {
        name,
        department: { connect: { id: dto.departmentId } },
        description: dto.description ?? null,
        leaderId: dto.leaderId,
        memberIds: dto.memberIds,
        icon: dto.icon,
        active: isActive,
        annualGoal: dto.annualGoal ?? null,
      },
      include: TEAM_INCLUDE,
    });

    this.track('CREATE', 'team', actorId, { id: team.id, name: team.name });
    return this.toTeam(team);
  }

  async patchTeam(
    id: string,
    dto: PatchTeamDto,
    actorId?: string,
  ): Promise<Team> {
    const existing = await this.prisma.competitionTeam.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Team with ID "${id}" not found`);
    }

    // 1. Name uniqueness if changed
    if (dto.name && dto.name.trim() !== existing.name) {
      const conflict = await this.prisma.competitionTeam.findUnique({
        where: { name: dto.name.trim() },
      });
      if (conflict && conflict.id !== id) {
        throw new ConflictException({
          message: 'Team name already exists',
          errors: [{ field: 'name', message: 'Team name already exists' }],
        });
      }
    }

    // 2. Department if changed
    if (dto.departmentId && dto.departmentId !== existing.departmentId) {
      await this.assertDepartment(dto.departmentId);
    }

    const mergedLeaderId = dto.leaderId ?? existing.leaderId;
    const mergedMemberIds = dto.memberIds ?? existing.memberIds;
    const willBeActive =
      dto.active !== undefined ? dto.active : existing.active;

    // 3. leaderId in memberIds
    if (!mergedMemberIds.includes(mergedLeaderId)) {
      throw new BadRequestException({
        message: 'leaderId must be included in memberIds',
        errors: [
          {
            field: 'leaderId',
            message: 'leaderId must be included in memberIds',
          },
        ],
      });
    }

    // 4. Validate member IDs if modified
    if (dto.memberIds) {
      const users = await this.prisma.user.findMany({
        where: { id: { in: dto.memberIds } },
        select: { id: true },
      });
      const foundUserIds = new Set(users.map((u) => u.id));
      const missing = dto.memberIds.filter((mId) => !foundUserIds.has(mId));
      if (missing.length > 0) {
        throw new BadRequestException({
          message: `The following user IDs do not exist: ${missing.join(', ')}`,
          errors: [
            {
              field: 'memberIds',
              message: `Users not found: ${missing.join(', ')}`,
            },
          ],
        });
      }
    }

    // 5. Active rule check
    if (willBeActive && (dto.memberIds || dto.active !== undefined)) {
      const conflictingTeams = await this.prisma.competitionTeam.findMany({
        where: {
          id: { not: id },
          active: true,
          memberIds: { hasSome: mergedMemberIds },
        },
      });

      if (conflictingTeams.length > 0) {
        const conflictingUsers = new Set<string>();
        for (const t of conflictingTeams) {
          for (const mId of mergedMemberIds) {
            if (t.memberIds.includes(mId)) {
              conflictingUsers.add(mId);
            }
          }
        }
        throw new ConflictException({
          message: `User(s) already belong to another active team: ${Array.from(conflictingUsers).join(', ')}`,
          errors: [
            {
              field: 'memberIds',
              message: `User(s) already belong to another active team: ${Array.from(conflictingUsers).join(', ')}`,
            },
          ],
        });
      }
    }

    const updated = await this.prisma.competitionTeam.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.departmentId
          ? { department: { connect: { id: dto.departmentId } } }
          : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
        ...(dto.leaderId ? { leaderId: dto.leaderId } : {}),
        ...(dto.memberIds ? { memberIds: dto.memberIds } : {}),
        ...(dto.icon ? { icon: dto.icon } : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
        ...(dto.annualGoal !== undefined ? { annualGoal: dto.annualGoal } : {}),
      },
      include: TEAM_INCLUDE,
    });

    this.track('UPDATE', 'team', actorId, { id, name: updated.name });
    return this.toTeam(updated);
  }

  async deleteTeam(id: string, actorId?: string): Promise<{ id: string }> {
    const existing = await this.prisma.competitionTeam.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Team with ID "${id}" not found`);
    }

    // Remove team from challenges.teamIds
    const challenges = await this.prisma.competitionChallenge.findMany({
      where: { teamIds: { has: id } },
    });

    for (const ch of challenges) {
      await this.prisma.competitionChallenge.update({
        where: { id: ch.id },
        data: {
          teamIds: ch.teamIds.filter((tId) => tId !== id),
        },
      });
    }

    await this.prisma.competitionTeam.delete({
      where: { id },
    });

    this.track('DELETE', 'team', actorId, { id, name: existing.name });
    return { id };
  }

  // ---------------------------------------------------------------------------
  // Scoring Rules (Global Defaults)
  // ---------------------------------------------------------------------------
  async getScoringRules(): Promise<ScoringRules> {
    const rules = await this.prisma.competitionScoringRules.findUnique({
      where: { id: 'global' },
    });

    if (!rules) {
      return DEFAULT_SCORING_RULES;
    }

    return {
      lead: rules.lead,
      conversion: rules.conversion,
      consistency: rules.consistency,
      contribution: rules.contribution,
      target: rules.target,
      win: rules.win,
    };
  }

  /** Who last changed the scoring rules, and when. */
  async getScoringRulesAudit(): Promise<{
    updatedBy: { id: string; name: string } | null;
    updatedAt: string;
  } | null> {
    const rules = await this.prisma.competitionScoringRules.findUnique({
      where: { id: 'global' },
      select: { updatedById: true, updatedAt: true },
    });
    if (!rules) return null;
    const names = await this.userNames([rules.updatedById]);
    const { updatedBy, updatedAt } = this.auditOf(rules, names);
    return { updatedBy, updatedAt };
  }

  async putScoringRules(
    dto: ScoringRulesDto,
    actorId?: string,
  ): Promise<ScoringRules> {
    const before = await this.getScoringRules();
    const updated = await this.prisma.competitionScoringRules.upsert({
      where: { id: 'global' },
      create: {
        id: 'global',
        lead: dto.lead,
        conversion: dto.conversion,
        consistency: dto.consistency,
        contribution: dto.contribution,
        target: dto.target,
        win: dto.win,
        updatedById: actorId ?? null,
      },
      update: {
        lead: dto.lead,
        conversion: dto.conversion,
        consistency: dto.consistency,
        contribution: dto.contribution,
        target: dto.target,
        win: dto.win,
        updatedById: actorId ?? null,
      },
    });

    const changed = (Object.keys(before) as (keyof ScoringRules)[])
      .filter((k) => before[k] !== updated[k])
      .map((k) => `${k} ${before[k]} → ${updated[k]}`)
      .join(', ');
    this.track(
      'UPDATE',
      'scoring',
      actorId,
      { id: 'global', name: 'Scoring rules' },
      changed || 'No values changed',
    );

    return {
      lead: updated.lead,
      conversion: updated.conversion,
      consistency: updated.consistency,
      contribution: updated.contribution,
      target: updated.target,
      win: updated.win,
    };
  }

  // ---------------------------------------------------------------------------
  // Challenges
  // ---------------------------------------------------------------------------
  async getChallenges(
    archived?: boolean,
    active?: boolean,
  ): Promise<Challenge[]> {
    const where: any = {};
    if (archived !== undefined) {
      where.archived = archived;
    }
    if (active !== undefined) {
      where.active = active;
    }

    const challenges = await this.prisma.competitionChallenge.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    const names = await this.userNames(
      challenges.flatMap((ch) => [ch.createdById, ch.updatedById]),
    );
    return challenges.map((ch) => ({
      id: ch.id,
      name: ch.name,
      description: ch.description,
      type: ch.type as ChallengeType,
      cadence: ch.cadence as Cadence,
      start: ch.start,
      end: ch.end,
      teamIds: ch.teamIds,
      targets: ch.targets as unknown as ChallengeTarget[],
      rules: ch.rules as unknown as ScoringRules,
      archived: ch.archived,
      active: ch.active,
      reward: ch.reward,
      createdAt: ch.createdAt.toISOString(),
      updatedAt: ch.updatedAt.toISOString(),
      winnerTeamId: ch.winnerTeamId,
      completedAt: ch.completedAt?.toISOString() ?? null,
      audit: this.auditOf(ch, names),
    }));
  }

  async getChallenge(id: string): Promise<Challenge> {
    const ch = await this.prisma.competitionChallenge.findUnique({
      where: { id },
    });
    if (!ch) {
      throw new NotFoundException(`Challenge with ID "${id}" not found`);
    }

    return {
      id: ch.id,
      name: ch.name,
      description: ch.description,
      type: ch.type as ChallengeType,
      cadence: ch.cadence as Cadence,
      start: ch.start,
      end: ch.end,
      teamIds: ch.teamIds,
      targets: ch.targets as unknown as ChallengeTarget[],
      rules: ch.rules as unknown as ScoringRules,
      archived: ch.archived,
      active: ch.active,
      reward: ch.reward,
      createdAt: ch.createdAt.toISOString(),
      updatedAt: ch.updatedAt.toISOString(),
    };
  }

  async createChallenge(
    dto: CreateChallengeDto,
    actorId?: string,
  ): Promise<Challenge> {
    if (dto.end < dto.start) {
      throw new BadRequestException({
        message: 'end date must be greater than or equal to start date',
        errors: [{ field: 'end', message: 'end date must be >= start date' }],
      });
    }

    // Validate unique target metrics
    const metricsSeen = new Set<string>();
    for (const t of dto.targets) {
      if (metricsSeen.has(t.metric)) {
        throw new BadRequestException({
          message: `Duplicate target metric: "${t.metric}". Each target must have a unique metric.`,
          errors: [
            {
              field: 'targets',
              message: `Duplicate target metric: "${t.metric}"`,
            },
          ],
        });
      }
      metricsSeen.add(t.metric);
    }

    const rules = dto.rules ?? (await this.getScoringRules());

    const ch = await this.prisma.competitionChallenge.create({
      data: {
        createdById: actorId ?? null,
        updatedById: actorId ?? null,
        name: dto.name,
        description: dto.description ?? null,
        type: dto.type,
        cadence: dto.cadence,
        start: dto.start,
        end: dto.end,
        teamIds: dto.teamIds,
        targets: dto.targets as any,
        rules: rules as any,
        active: dto.active !== undefined ? dto.active : true,
        reward: dto.reward ?? '',
      },
    });

    this.track('CREATE', 'challenge', actorId, { id: ch.id, name: ch.name });
    return {
      id: ch.id,
      name: ch.name,
      description: ch.description,
      type: ch.type as ChallengeType,
      cadence: ch.cadence as Cadence,
      start: ch.start,
      end: ch.end,
      teamIds: ch.teamIds,
      targets: ch.targets as unknown as ChallengeTarget[],
      rules: ch.rules as unknown as ScoringRules,
      archived: ch.archived,
      active: ch.active,
      reward: ch.reward,
      createdAt: ch.createdAt.toISOString(),
      updatedAt: ch.updatedAt.toISOString(),
    };
  }

  async patchChallenge(
    id: string,
    dto: PatchChallengeDto,
    actorId?: string,
  ): Promise<Challenge> {
    const existing = await this.prisma.competitionChallenge.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Challenge with ID "${id}" not found`);
    }

    const start = dto.start ?? existing.start;
    const end = dto.end ?? existing.end;
    if (end < start) {
      throw new BadRequestException({
        message: 'end date must be greater than or equal to start date',
        errors: [{ field: 'end', message: 'end date must be >= start date' }],
      });
    }

    if (dto.targets) {
      const metricsSeen = new Set<string>();
      for (const t of dto.targets) {
        if (metricsSeen.has(t.metric)) {
          throw new BadRequestException({
            message: `Duplicate target metric: "${t.metric}"`,
            errors: [
              {
                field: 'targets',
                message: `Duplicate target metric: "${t.metric}"`,
              },
            ],
          });
        }
        metricsSeen.add(t.metric);
      }
    }

    const updated = await this.prisma.competitionChallenge.update({
      where: { id },
      data: {
        updatedById: actorId ?? null,
        ...(dto.name ? { name: dto.name } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
        ...(dto.type ? { type: dto.type } : {}),
        ...(dto.cadence ? { cadence: dto.cadence } : {}),
        ...(dto.start ? { start: dto.start } : {}),
        ...(dto.end ? { end: dto.end } : {}),
        ...(dto.teamIds ? { teamIds: dto.teamIds } : {}),
        ...(dto.targets ? { targets: dto.targets as any } : {}),
        ...(dto.rules ? { rules: dto.rules as any } : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
        ...(dto.reward !== undefined ? { reward: dto.reward } : {}),
      },
    });

    this.track('UPDATE', 'challenge', actorId, { id, name: updated.name });
    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      type: updated.type as ChallengeType,
      cadence: updated.cadence as Cadence,
      start: updated.start,
      end: updated.end,
      teamIds: updated.teamIds,
      targets: updated.targets as unknown as ChallengeTarget[],
      rules: updated.rules as unknown as ScoringRules,
      archived: updated.archived,
      active: updated.active,
      reward: updated.reward,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async archiveChallenge(
    id: string,
    dto: ArchiveChallengeDto,
    actorId?: string,
  ): Promise<Challenge> {
    const existing = await this.prisma.competitionChallenge.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Challenge with ID "${id}" not found`);
    }

    const updated = await this.prisma.competitionChallenge.update({
      where: { id },
      data: { archived: dto.archived, updatedById: actorId ?? null },
    });

    this.track(
      'UPDATE',
      'challenge',
      actorId,
      { id, name: updated.name },
      dto.archived ? 'Archived' : 'Restored',
    );
    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      type: updated.type as ChallengeType,
      cadence: updated.cadence as Cadence,
      start: updated.start,
      end: updated.end,
      teamIds: updated.teamIds,
      targets: updated.targets as unknown as ChallengeTarget[],
      rules: updated.rules as unknown as ScoringRules,
      archived: updated.archived,
      active: updated.active,
      reward: updated.reward,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteChallenge(id: string, actorId?: string): Promise<{ id: string }> {
    const existing = await this.prisma.competitionChallenge.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Challenge with ID "${id}" not found`);
    }

    await this.prisma.competitionChallenge.delete({
      where: { id },
    });

    this.track('DELETE', 'challenge', actorId, { id, name: existing.name });
    return { id };
  }

  // ---------------------------------------------------------------------------
  // Performance Records
  // ---------------------------------------------------------------------------
  async getPerformance(query: {
    month?: string;
    from?: string;
    to?: string;
    employeeId?: string;
    teamId?: string;
  }): Promise<PerformanceRecord[]> {
    const { month, from, to, employeeId, teamId } = query;

    // Months to report
    let months: string[] = [];
    if (month) months = [month];
    else if (from && to)
      months = monthsIn({
        start: monthPeriod(from).start,
        end: monthPeriod(to).end,
      });
    else if (from) months = [from];
    else months = [this.getCurrentMonth()];

    // People to report on
    let ids: string[];
    if (employeeId) ids = [employeeId];
    else if (teamId) {
      const team = await this.prisma.competitionTeam.findUnique({
        where: { id: teamId },
      });
      ids = team ? team.memberIds : [];
    } else {
      const users = await this.prisma.user.findMany({ select: { id: true } });
      ids = users.map((u) => u.id);
    }

    const teamOf = await this.teamMembership();
    const records: PerformanceRecord[] = [];
    for (const m of months) {
      const [computed, manualRows] = await Promise.all([
        this.metrics.compute(ids, monthPeriod(m), teamOf),
        this.prisma.competitionPerformance.findMany({
          where: { month: m, employeeId: { in: ids }, isManual: true },
        }),
      ]);
      // A manual entry (Scoring & winners → performance) replaces the month.
      const manual = new Map(manualRows.map((r) => [r.employeeId, r]));
      for (const id of ids) {
        const r = manual.get(id) ?? computed.get(id);
        if (!r) continue;
        records.push({
          employeeId: id,
          month: m,
          leads: r.leads,
          converted: r.converted,
          consistency: r.consistency,
          contribution: r.contribution,
          streak: r.streak,
          revenue: r.revenue,
          tasks: r.tasks,
        });
      }
    }
    return records;
  }

  /** Each member's team-mates (active teams), for contribution. */
  private async teamMembership() {
    const teams = await this.prisma.competitionTeam.findMany({
      where: { active: true },
      select: { memberIds: true },
    });
    const map = new Map<string, string[]>();
    for (const t of teams)
      for (const id of t.memberIds) map.set(id, t.memberIds);
    return map;
  }

  /**
   * Team and individual standings over a period. Used for monthly
   * leaderboards, challenges and winners so every screen agrees.
   */
  async standings(opts: {
    period: Period;
    rules: ScoringRules;
    /** Only these teams (a challenge's teams); all active teams if empty. */
    teamIds?: string[];
    /** Team targets; the target bonus needs every one reached. */
    targets?: ChallengeTarget[];
    /** The period is over: the top team gets the win bonus. */
    ended?: boolean;
    /** Manual monthly entries to apply (monthly standings only). */
    month?: string;
  }) {
    const allTeams = await this.getTeams(true);
    const teams = opts.teamIds?.length
      ? allTeams.filter((t) => opts.teamIds!.includes(t.id))
      : allTeams;
    const teamOf = new Map<string, string[]>();
    for (const t of allTeams)
      for (const id of t.memberIds) teamOf.set(id, t.memberIds);
    const memberTeam = new Map<string, string>();
    for (const t of teams)
      for (const id of t.memberIds) memberTeam.set(id, t.id);

    const employees = await this.getEmployees();
    const people = opts.teamIds?.length
      ? employees.filter((e) => memberTeam.has(e.id))
      : employees;
    const metrics = await this.metrics.compute(
      people.map((e) => e.id),
      opts.period,
      teamOf,
    );
    if (opts.month) {
      const manual = await this.prisma.competitionPerformance.findMany({
        where: { month: opts.month, isManual: true },
      });
      for (const r of manual)
        if (metrics.has(r.employeeId)) metrics.set(r.employeeId, { ...r });
    }

    const zero: PersonMetrics = {
      employeeId: '',
      leads: 0,
      converted: 0,
      revenue: 0,
      tasks: 0,
      streak: 0,
      consistency: 0,
      contribution: 0,
    };
    const rate = (leads: number, converted: number) =>
      leads > 0 ? Math.round((converted / leads) * 10000) / 100 : 0;

    // Teams: totals; consistency is the members' average; contribution is
    // the share of members who brought in leads or conversions.
    const teamRows = teams.map((team) => {
      const ms = team.memberIds.map((id) => metrics.get(id) ?? zero);
      const n = Math.max(1, ms.length);
      const leads = ms.reduce((s, m) => s + m.leads, 0);
      const converted = ms.reduce((s, m) => s + m.converted, 0);
      const revenue = ms.reduce((s, m) => s + m.revenue, 0);
      const tasks = ms.reduce((s, m) => s + m.tasks, 0);
      const consistency = Math.round(
        ms.reduce((s, m) => s + m.consistency, 0) / n,
      );
      const contribution = Math.round(
        (ms.filter((m) => m.leads + m.converted > 0).length / n) * 100,
      );
      const totals = { leads, converted, revenue, tasks };
      const progress = (opts.targets ?? []).map((t) => ({
        metric: t.metric,
        target: t.target,
        value: totals[t.metric as keyof typeof totals] ?? 0,
        reached: (totals[t.metric as keyof typeof totals] ?? 0) >= t.target,
      }));
      const targetReached =
        progress.length > 0 && progress.every((p) => p.reached);
      return {
        teamId: team.id,
        name: team.name,
        icon: team.icon,
        departmentId: team.departmentId,
        department: team.department?.name ?? null,
        memberIds: team.memberIds,
        leads,
        converted,
        revenue,
        tasks,
        consistency,
        contribution,
        rate: rate(leads, converted),
        targetReached,
        progress,
        winner: false,
        points: pointsFor(
          { leads, converted, consistency, contribution },
          opts.rules,
          {
            targetReached,
          },
        ),
      };
    });
    const byScore = <
      T extends { points: number; converted: number; leads: number },
    >(
      a: T,
      b: T,
    ) => b.points - a.points || b.converted - a.converted || b.leads - a.leads;
    teamRows.sort(byScore);
    // The win bonus goes to the team on top once the period is over.
    if (opts.ended && teamRows[0] && teamRows[0].points > 0) {
      teamRows[0].winner = true;
      teamRows[0].points =
        Math.round((teamRows[0].points + opts.rules.win) * 100) / 100;
    }

    const people_ = people.map((emp) => {
      const m = metrics.get(emp.id) ?? { ...zero, employeeId: emp.id };
      return {
        employeeId: emp.id,
        name: emp.name,
        avatar: emp.avatar,
        teamId:
          memberTeam.get(emp.id) ??
          allTeams.find((t) => t.memberIds.includes(emp.id))?.id,
        leads: m.leads,
        converted: m.converted,
        revenue: m.revenue,
        tasks: m.tasks,
        streak: m.streak,
        consistency: m.consistency,
        contribution: m.contribution,
        rate: rate(m.leads, m.converted),
        points: pointsFor(m, opts.rules),
      };
    });
    people_.sort(byScore);

    return {
      teams: teamRows.map((t, i) => ({ rank: i + 1, ...t })),
      individuals: people_.map((p, i) => ({ rank: i + 1, ...p })),
    };
  }

  /** The period, rules and targets of a challenge (or the month's defaults). */
  private async standingsScope(month?: string, challengeId?: string) {
    const rules = await this.getScoringRules();
    if (challengeId) {
      const ch = await this.prisma.competitionChallenge.findUnique({
        where: { id: challengeId },
      });
      if (!ch)
        throw new NotFoundException(
          `Challenge with ID "${challengeId}" not found`,
        );
      const today = dayKey(new Date());
      return {
        period: datePeriod(ch.start, ch.end && ch.end < today ? ch.end : today),
        rules: { ...rules, ...(ch.rules as unknown as Partial<ScoringRules>) },
        teamIds: ch.teamIds,
        targets: ch.targets as unknown as ChallengeTarget[],
        ended: !!ch.end && ch.end < today,
      };
    }
    const m = month || this.getCurrentMonth();
    return {
      period: monthPeriod(m),
      rules,
      month: m,
      ended: m < this.getCurrentMonth(),
    };
  }

  async upsertPerformance(
    dto: UpsertPerformanceDto,
  ): Promise<PerformanceRecord> {
    const user = await this.prisma.user.findUnique({
      where: { id: dto.employeeId },
    });
    if (!user) {
      throw new NotFoundException(
        `Employee with ID "${dto.employeeId}" not found`,
      );
    }

    const leads = dto.leads ?? 0;
    const converted = dto.converted ?? 0;
    const consistency = dto.consistency ?? 0;
    const contribution = dto.contribution ?? 0;
    const streak = dto.streak ?? 0;
    const revenue = dto.revenue ?? 0;
    const tasks = dto.tasks ?? 0;

    const upserted = await this.prisma.competitionPerformance.upsert({
      where: {
        employeeId_month: {
          employeeId: dto.employeeId,
          month: dto.month,
        },
      },
      create: {
        employeeId: dto.employeeId,
        month: dto.month,
        leads,
        converted,
        consistency,
        contribution,
        streak,
        revenue,
        tasks,
        isManual: true,
      },
      update: {
        ...(dto.leads !== undefined ? { leads: dto.leads } : {}),
        ...(dto.converted !== undefined ? { converted: dto.converted } : {}),
        ...(dto.consistency !== undefined
          ? { consistency: dto.consistency }
          : {}),
        ...(dto.contribution !== undefined
          ? { contribution: dto.contribution }
          : {}),
        ...(dto.streak !== undefined ? { streak: dto.streak } : {}),
        ...(dto.revenue !== undefined ? { revenue: dto.revenue } : {}),
        ...(dto.tasks !== undefined ? { tasks: dto.tasks } : {}),
        isManual: true,
      },
    });

    return {
      employeeId: upserted.employeeId,
      month: upserted.month,
      leads: upserted.leads,
      converted: upserted.converted,
      consistency: upserted.consistency,
      contribution: upserted.contribution,
      streak: upserted.streak,
      revenue: upserted.revenue,
      tasks: upserted.tasks,
    };
  }

  // ---------------------------------------------------------------------------
  // Badges
  // ---------------------------------------------------------------------------
  async getBadges(): Promise<Badge[]> {
    const badges = await this.prisma.competitionBadge.findMany({
      orderBy: { createdAt: 'desc' },
    });

    const names = await this.userNames(
      badges.flatMap((b) => [b.createdById, b.updatedById]),
    );
    return badges.map((b) => ({
      id: b.id,
      title: b.title,
      description: b.description,
      icon: b.icon,
      metric: b.metric as TargetMetric,
      target: b.target,
      audit: this.auditOf(b, names),
    }));
  }

  async createBadge(dto: CreateBadgeDto, actorId?: string): Promise<Badge> {
    const b = await this.prisma.competitionBadge.create({
      data: {
        title: dto.title,
        description: dto.description ?? null,
        icon: dto.icon,
        metric: dto.metric,
        target: dto.target,
        createdById: actorId ?? null,
        updatedById: actorId ?? null,
      },
    });

    this.track('CREATE', 'badge', actorId, { id: b.id, name: b.title });
    return {
      id: b.id,
      title: b.title,
      description: b.description,
      icon: b.icon,
      metric: b.metric as TargetMetric,
      target: b.target,
    };
  }

  async patchBadge(
    id: string,
    dto: PatchBadgeDto,
    actorId?: string,
  ): Promise<Badge> {
    const existing = await this.prisma.competitionBadge.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Badge with ID "${id}" not found`);
    }

    const updated = await this.prisma.competitionBadge.update({
      where: { id },
      data: {
        updatedById: actorId ?? null,
        ...(dto.title ? { title: dto.title } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
        ...(dto.icon ? { icon: dto.icon } : {}),
        ...(dto.metric ? { metric: dto.metric } : {}),
        ...(dto.target !== undefined ? { target: dto.target } : {}),
      },
    });

    this.track('UPDATE', 'badge', actorId, { id, name: updated.title });
    return {
      id: updated.id,
      title: updated.title,
      description: updated.description,
      icon: updated.icon,
      metric: updated.metric as TargetMetric,
      target: updated.target,
    };
  }

  async deleteBadge(id: string, actorId?: string): Promise<{ id: string }> {
    const existing = await this.prisma.competitionBadge.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Badge with ID "${id}" not found`);
    }

    await this.prisma.competitionBadge.delete({
      where: { id },
    });

    this.track('DELETE', 'badge', actorId, { id, name: existing.title });
    return { id };
  }

  async getBadgeEarners(
    badgeId: string,
    month?: string,
  ): Promise<
    Array<{
      employeeId: string;
      name: string;
      avatar: string | null;
      value: number;
      earnedAt: string;
      period: string | null;
    }>
  > {
    const badge = await this.prisma.competitionBadge.findUnique({
      where: { id: badgeId },
    });
    if (!badge) {
      throw new NotFoundException(`Badge with ID "${badgeId}" not found`);
    }
    // Badges are awarded automatically (see CompetitionAwardsService) or by
    // hand, and kept: earning one is permanent, with its real time.
    const achievements = await this.prisma.competitionAchievement.findMany({
      where: { badgeId, ...(month ? { period: month } : {}) },
      orderBy: { createdAt: 'desc' },
    });
    const employees = await this.getEmployees();
    const empMap = new Map(employees.map((e) => [e.id, e]));
    return achievements.flatMap((a) => {
      const emp = empMap.get(a.recipientId);
      if (!emp) return [];
      const value = Number(
        /value=(\d+(?:\.\d+)?)/.exec(a.description ?? '')?.[1],
      );
      return [
        {
          employeeId: emp.id,
          name: emp.name,
          avatar: emp.avatar,
          value: Number.isFinite(value) ? value : badge.target,
          earnedAt: a.createdAt.toISOString(),
          period: a.period,
        },
      ];
    });
  }

  // ---------------------------------------------------------------------------
  // Achievements
  // ---------------------------------------------------------------------------
  async getAchievements(
    recipientId?: string,
    month?: string,
  ): Promise<Achievement[]> {
    const where: any = {};
    if (recipientId) {
      where.recipientId = recipientId;
    }
    if (month) {
      where.OR = [
        { period: month },
        { period: null, date: { startsWith: month } },
      ];
    }

    const achs = await this.prisma.competitionAchievement.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    return achs.map((a) => ({
      id: a.id,
      name: a.name,
      recipientId: a.recipientId,
      date: a.date,
      description:
        a.description?.replace(/\s*\[value=[^\]]*\]$/, '') ?? undefined,
      badgeId: a.badgeId ?? undefined,
      kind: a.kind,
      period: a.period ?? undefined,
      awardedAt: a.createdAt.toISOString(),
    }));
  }

  async createAchievement(
    dto: CreateAchievementDto,
    actorId?: string,
  ): Promise<Achievement> {
    const recipient = await this.prisma.user.findUnique({
      where: { id: dto.recipientId },
    });
    if (!recipient) {
      throw new BadRequestException({
        message: `Recipient user with ID "${dto.recipientId}" does not exist`,
        errors: [{ field: 'recipientId', message: 'Recipient not found' }],
      });
    }

    const ach = await this.prisma.competitionAchievement.create({
      data: {
        name: dto.name,
        recipientId: dto.recipientId,
        date: dto.date,
        description: dto.description ?? null,
        badgeId: dto.badgeId ?? null,
      },
    });

    this.track(
      'CREATE',
      'achievement',
      actorId,
      { id: ach.id, name: ach.name },
      `Awarded to ${recipient.name}`,
    );
    return {
      id: ach.id,
      name: ach.name,
      recipientId: ach.recipientId,
      date: ach.date,
      description: ach.description ?? undefined,
      badgeId: ach.badgeId ?? undefined,
    };
  }

  async deleteAchievement(
    id: string,
    actorId?: string,
  ): Promise<{ id: string }> {
    const existing = await this.prisma.competitionAchievement.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Achievement with ID "${id}" not found`);
    }

    await this.prisma.competitionAchievement.delete({
      where: { id },
    });

    this.track('DELETE', 'achievement', actorId, { id, name: existing.name });
    return { id };
  }

  // ---------------------------------------------------------------------------
  // Milestones
  // ---------------------------------------------------------------------------
  async getMilestones(active?: boolean): Promise<Milestone[]> {
    const where: any = {};
    if (active !== undefined) {
      where.active = active;
    }

    const list = await this.prisma.competitionMilestone.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    const names = await this.userNames(
      list.flatMap((m) => [m.createdById, m.updatedById]),
    );
    return list.map((m) => ({
      id: m.id,
      title: m.title,
      description: m.description,
      metric: m.metric as MilestoneMetric,
      target: m.target,
      start: m.start,
      end: m.end,
      active: m.active,
      completedAt: m.completedAt?.toISOString() ?? null,
      audit: this.auditOf(m, names),
    }));
  }

  async createMilestone(
    dto: CreateMilestoneDto,
    actorId?: string,
  ): Promise<Milestone> {
    const m = await this.prisma.competitionMilestone.create({
      data: {
        title: dto.title,
        description: dto.description ?? null,
        metric: dto.metric,
        target: dto.target,
        start: dto.start,
        end: dto.end,
        active: dto.active !== undefined ? dto.active : true,
        createdById: actorId ?? null,
        updatedById: actorId ?? null,
      },
    });

    this.track('CREATE', 'milestone', actorId, { id: m.id, name: m.title });
    return {
      id: m.id,
      title: m.title,
      description: m.description,
      metric: m.metric as MilestoneMetric,
      target: m.target,
      start: m.start,
      end: m.end,
      active: m.active,
    };
  }

  async patchMilestone(
    id: string,
    dto: PatchMilestoneDto,
    actorId?: string,
  ): Promise<Milestone> {
    const existing = await this.prisma.competitionMilestone.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Milestone with ID "${id}" not found`);
    }

    const updated = await this.prisma.competitionMilestone.update({
      where: { id },
      data: {
        updatedById: actorId ?? null,
        ...(dto.title ? { title: dto.title } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description }
          : {}),
        ...(dto.metric ? { metric: dto.metric } : {}),
        ...(dto.target !== undefined ? { target: dto.target } : {}),
        ...(dto.start ? { start: dto.start } : {}),
        ...(dto.end ? { end: dto.end } : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
      },
    });

    const onlyActive =
      Object.keys(dto).length === 1 && dto.active !== undefined;
    this.track(
      'UPDATE',
      'milestone',
      actorId,
      { id, name: updated.title },
      onlyActive ? (dto.active ? 'Turned on' : 'Turned off') : undefined,
    );
    return {
      id: updated.id,
      title: updated.title,
      description: updated.description,
      metric: updated.metric as MilestoneMetric,
      target: updated.target,
      start: updated.start,
      end: updated.end,
      active: updated.active,
    };
  }

  async deleteMilestone(id: string, actorId?: string): Promise<{ id: string }> {
    const existing = await this.prisma.competitionMilestone.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(`Milestone with ID "${id}" not found`);
    }

    await this.prisma.competitionMilestone.delete({
      where: { id },
    });

    this.track('DELETE', 'milestone', actorId, { id, name: existing.title });
    return { id };
  }

  async getMilestoneProgress(id: string) {
    const milestone = await this.prisma.competitionMilestone.findUnique({
      where: { id },
    });
    if (!milestone) {
      throw new NotFoundException(`Milestone with ID "${id}" not found`);
    }
    const period = datePeriod(milestone.start, milestone.end || null);
    const range = { gte: period.start, lt: period.end };
    const employees = await this.getEmployees();
    const empMap = new Map(employees.map((e) => [e.id, e]));
    const contributorMap = new Map<string, number>();
    const add = (userId: string | null | undefined, value: number) => {
      if (userId)
        contributorMap.set(userId, (contributorMap.get(userId) ?? 0) + value);
    };

    if (milestone.metric === MilestoneMetric.LEADS) {
      const leads = await this.prisma.lead.findMany({
        where: { createdAt: range, addedById: { not: null } },
        select: { addedById: true },
      });
      for (const l of leads) add(l.addedById, 1);
    } else if (
      milestone.metric === MilestoneMetric.CONVERTED ||
      milestone.metric === MilestoneMetric.REVENUE
    ) {
      const leads = await this.prisma.lead.findMany({
        where: { status: 'CONVERTED', convertedAt: range },
        select: { addedById: true, assignedToId: true, dealValue: true },
      });
      for (const l of leads)
        add(
          l.assignedToId || l.addedById,
          milestone.metric === MilestoneMetric.REVENUE ? (l.dealValue ?? 0) : 1,
        );
    } else if (milestone.metric === MilestoneMetric.TASKS) {
      const tasks = await this.prisma.task.findMany({
        where: { status: 'DONE', completedAt: range },
        select: { assignees: { select: { userId: true } } },
      });
      for (const t of tasks) for (const a of t.assignees) add(a.userId, 1);
    }

    let current = 0;
    const contributors: Array<{
      employeeId: string;
      name: string;
      avatar: string | null;
      value: number;
    }> = [];
    for (const [eId, val] of contributorMap.entries()) {
      current += val;
      const emp = empMap.get(eId);
      if (emp)
        contributors.push({
          employeeId: emp.id,
          name: emp.name,
          avatar: emp.avatar,
          value: val,
        });
    }
    contributors.sort((a, b) => b.value - a.value);
    const percent =
      milestone.target > 0
        ? Math.min(100, Math.round((current / milestone.target) * 100))
        : 0;

    return {
      milestoneId: milestone.id,
      current: Math.round(current * 100) / 100,
      target: milestone.target,
      percent,
      completedAt: milestone.completedAt?.toISOString() ?? null,
      contributors,
    };
  }

  // ---------------------------------------------------------------------------
  // Leaderboards
  // ---------------------------------------------------------------------------
  async getTeamsLeaderboard(month?: string, challengeId?: string) {
    const scope = await this.standingsScope(month, challengeId);
    // Monthly standings have no "win" bonus; that is for challenges.
    const { teams } = await this.standings({
      ...scope,
      ended: challengeId ? scope.ended : false,
    });
    return teams.map(({ memberIds: _m, ...t }) => t);
  }

  async getIndividualsLeaderboard(
    month?: string,
    teamId?: string,
    challengeId?: string,
  ) {
    const scope = await this.standingsScope(month, challengeId);
    const { individuals } = await this.standings({ ...scope, ended: false });
    const rows = teamId
      ? individuals.filter((p) => p.teamId === teamId)
      : individuals;
    return rows.map((p, i) => ({ ...p, rank: i + 1 }));
  }

  // ---------------------------------------------------------------------------
  // Winning History (Immutable)
  // ---------------------------------------------------------------------------
  async getWinners(year?: string, month?: string): Promise<MonthlyWinners[]> {
    const where: any = {};
    if (month) {
      where.month = month;
    } else if (year) {
      where.month = { startsWith: year };
    }

    const rows = await this.prisma.competitionMonthlyWinners.findMany({
      where,
      orderBy: { month: 'desc' },
    });

    return rows.map((r) => ({
      month: r.month,
      team: (r.team as unknown as WinnerSnapshot) ?? undefined,
      individual: (r.individual as unknown as WinnerSnapshot) ?? undefined,
    }));
  }

  /** Emails every member the month's winners; winners get a congratulation. */
  private async emailWinners(
    month: string,
    team?: WinnerSnapshot,
    individual?: WinnerSnapshot,
  ) {
    const [y, m] = month.split('-').map(Number);
    const monthLabel = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(
      'en-US',
      { month: 'long', year: 'numeric', timeZone: 'UTC' },
    );
    const winningTeam = team
      ? await this.prisma.competitionTeam.findUnique({
          where: { id: team.id },
          select: { memberIds: true },
        })
      : null;
    const users = await this.prisma.user.findMany({
      select: { id: true, name: true, email: true },
    });
    const pick = (w?: WinnerSnapshot) =>
      w
        ? {
            name: w.name,
            points: w.points,
            leads: w.leads,
            converted: w.converted,
          }
        : null;
    for (const u of users) {
      await this.mailService.sendCompetitionWinners(u.email, {
        name: u.name,
        monthLabel,
        teamWinner: pick(team),
        individualWinner: pick(individual),
        isWinner:
          individual?.id === u.id
            ? 'individual'
            : winningTeam?.memberIds.includes(u.id)
              ? 'team'
              : null,
      });
    }
  }

  async finalizeWinners(
    month: string,
    actorId?: string,
  ): Promise<MonthlyWinners> {
    const existing = await this.prisma.competitionMonthlyWinners.findUnique({
      where: { month },
    });
    if (existing) {
      throw new ConflictException({
        message: `Month "${month}" has already been finalized`,
      });
    }

    const currentMonth = this.getCurrentMonth();
    if (month >= currentMonth) {
      throw new ConflictException({
        message: `Cannot finalize month "${month}" because it has not ended yet (current month: ${currentMonth})`,
      });
    }

    const [teamsLb, indLb] = await Promise.all([
      this.getTeamsLeaderboard(month),
      this.getIndividualsLeaderboard(month),
    ]);

    const topTeam = teamsLb[0];
    const topInd = indLb[0];

    const teamSnapshot: WinnerSnapshot | undefined = topTeam
      ? {
          id: topTeam.teamId,
          name: topTeam.name,
          department: topTeam.department ?? undefined,
          team: topTeam.name,
          leads: topTeam.leads,
          converted: topTeam.converted,
          rate: topTeam.rate,
          contribution: topTeam.contribution,
          points: topTeam.points,
          achievements: [],
        }
      : undefined;

    let individualSnapshot: WinnerSnapshot | undefined = undefined;
    if (topInd) {
      const achs = await this.getAchievements(topInd.employeeId, month);
      individualSnapshot = {
        id: topInd.employeeId,
        name: topInd.name,
        team: teamsLb.find((t) => t.teamId === topInd.teamId)?.name,
        avatar: topInd.avatar ?? undefined,
        leads: topInd.leads,
        converted: topInd.converted,
        rate: topInd.rate,
        contribution: topInd.contribution,
        points: topInd.points,
        achievements: achs.map((a) => a.name),
      };
    }

    const created = await this.prisma.competitionMonthlyWinners.create({
      data: {
        month,
        team: teamSnapshot as any,
        individual: individualSnapshot as any,
      },
    });

    this.notificationsService
      .notifyMonthlyReport({
        month,
        reportTitle: `Monthly Competition Winners Finalized (${month})`,
      })
      .catch((err) =>
        console.error('[CompetitionService] Notification error:', err),
      );

    void this.emailWinners(month, teamSnapshot, individualSnapshot).catch(
      (err) => console.error('[CompetitionService] Winners email error:', err),
    );

    this.track(
      'CREATE',
      'winners',
      actorId,
      { id: created.id, name: `${month} winners` },
      [teamSnapshot?.name, individualSnapshot?.name]
        .filter(Boolean)
        .join(' · '),
    );
    return {
      month: created.month,
      team: (created.team as unknown as WinnerSnapshot) ?? undefined,
      individual:
        (created.individual as unknown as WinnerSnapshot) ?? undefined,
    };
  }
}
