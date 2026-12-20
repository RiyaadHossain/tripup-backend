import { Injectable } from '@nestjs/common';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { ScoringRules } from '../interfaces/competition.interfaces';

/** The team's timezone; month and day boundaries follow it. */
export const COMPETITION_TZ =
  process.env.COMPETITION_TIMEZONE || process.env.MAIL_TIMEZONE || 'Asia/Dhaka';

const DAY = 86_400_000;

/** Raw activity of one person over a period. */
export interface PersonMetrics {
  employeeId: string;
  /** Leads they added. */
  leads: number;
  /** Leads converted in the period, credited to the assignee (else the adder). */
  converted: number;
  /** Sum of deal values of those conversions (BDT). */
  revenue: number;
  /** Tasks they were assigned that were completed in the period. */
  tasks: number;
  /** Longest run of consecutive days with a sign-in, in the period. */
  streak: number;
  /** % of days so far in the period with any work (lead, conversion, task). */
  consistency: number;
  /** % of their team's leads + conversions that were theirs (0 without a team). */
  contribution: number;
}

export interface Period {
  /** Inclusive start instant. */
  start: Date;
  /** Exclusive end instant. */
  end: Date;
}

/** UTC offset of the team timezone at a moment, in ms. */
function offsetMs(at: Date) {
  const local = new Date(
    at.toLocaleString('en-US', { timeZone: COMPETITION_TZ }),
  );
  const utc = new Date(at.toLocaleString('en-US', { timeZone: 'UTC' }));
  return local.getTime() - utc.getTime();
}

/** Local calendar day key (YYYY-MM-DD) of an instant in the team timezone. */
export function dayKey(d: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: COMPETITION_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Current month (YYYY-MM) in the team timezone. */
export function currentMonth(now = new Date()) {
  return dayKey(now).slice(0, 7);
}

/** Start of a local calendar day (YYYY-MM-DD) as an instant. */
export function startOfDay(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  return new Date(guess.getTime() - offsetMs(guess));
}

/** A calendar month (YYYY-MM) as a period. */
export function monthPeriod(month: string): Period {
  const [y, m] = month.split('-').map(Number);
  const next =
    m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { start: startOfDay(`${month}-01`), end: startOfDay(`${next}-01`) };
}

/** Inclusive local date range (YYYY-MM-DD … YYYY-MM-DD) as a period. */
export function datePeriod(start: string, end?: string | null): Period {
  const endDay = end && end >= start ? end : dayKey(new Date());
  const after = new Date(startOfDay(endDay).getTime() + DAY + 2 * 3_600_000);
  return { start: startOfDay(start), end: startOfDay(dayKey(after)) };
}

/** Months (YYYY-MM) a period touches. */
export function monthsIn(period: Period) {
  const months: string[] = [];
  let m = dayKey(period.start).slice(0, 7);
  const last = dayKey(new Date(period.end.getTime() - 1)).slice(0, 7);
  while (m <= last) {
    months.push(m);
    const [y, mm] = m.split('-').map(Number);
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
  }
  return months;
}

/**
 * Points for activity. The same formula everywhere (monthly standings,
 * challenges, winners): leads and conversions by count, consistency and
 * contribution as a share (0–100 % of the configured points), plus the
 * target bonus when every challenge target is reached and the win bonus for
 * the team that won a finished challenge.
 */
export function pointsFor(
  m: Pick<
    PersonMetrics,
    'leads' | 'converted' | 'consistency' | 'contribution'
  >,
  rules: ScoringRules,
  bonus: { targetReached?: boolean; won?: boolean } = {},
) {
  const points =
    m.leads * rules.lead +
    m.converted * rules.conversion +
    (m.consistency * rules.consistency) / 100 +
    (m.contribution * rules.contribution) / 100 +
    (bonus.targetReached ? rules.target : 0) +
    (bonus.won ? rules.win : 0);
  return Math.round(points * 100) / 100;
}

/** Longest run of consecutive day keys. */
function longestRun(days: Set<string>) {
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const d of sorted) {
    const t = Date.parse(`${d}T00:00:00Z`);
    run = prev !== null && t - prev === DAY ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}

@Injectable()
export class CompetitionMetricsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Activity of each person over a period, from real records only.
   * `teamOf` maps a person to their team's member ids (for contribution).
   */
  async compute(
    employeeIds: string[],
    period: Period,
    teamOf: Map<string, string[]> = new Map(),
    now = new Date(),
  ): Promise<Map<string, PersonMetrics>> {
    const ids = [...new Set(employeeIds)];
    // Contribution needs team-mates' numbers too.
    const everyone = [...new Set([...ids, ...[...teamOf.values()].flat()])];
    const range = { gte: period.start, lt: period.end };

    const [added, converted, tasks, logins] = await Promise.all([
      this.prisma.lead.findMany({
        where: { addedById: { in: everyone }, createdAt: range },
        select: { addedById: true, createdAt: true },
      }),
      this.prisma.lead.findMany({
        where: {
          status: 'CONVERTED',
          convertedAt: range,
          OR: [
            { assignedToId: { in: everyone } },
            { addedById: { in: everyone } },
          ],
        },
        select: {
          addedById: true,
          assignedToId: true,
          convertedAt: true,
          dealValue: true,
        },
      }),
      this.prisma.task.findMany({
        where: {
          status: 'DONE',
          completedAt: range,
          assignees: { some: { userId: { in: everyone } } },
        },
        select: { completedAt: true, assignees: { select: { userId: true } } },
      }),
      this.prisma.userActivity.findMany({
        where: {
          action: { in: ['LOGIN', 'CHECK_IN'] },
          userId: { in: ids },
          createdAt: range,
        },
        select: { userId: true, createdAt: true },
      }),
    ]);

    const blank = (): Omit<
      PersonMetrics,
      'employeeId' | 'consistency' | 'contribution' | 'streak'
    > & {
      workDays: Set<string>;
      loginDays: Set<string>;
    } => ({
      leads: 0,
      converted: 0,
      revenue: 0,
      tasks: 0,
      workDays: new Set(),
      loginDays: new Set(),
    });
    const acc = new Map(everyone.map((id) => [id, blank()]));

    for (const l of added) {
      const a = l.addedById && acc.get(l.addedById);
      if (!a) continue;
      a.leads++;
      a.workDays.add(dayKey(l.createdAt));
    }
    for (const l of converted) {
      // One person gets the credit: whoever was working the lead.
      const owner =
        l.assignedToId && acc.has(l.assignedToId)
          ? l.assignedToId
          : l.addedById;
      const a = owner && acc.get(owner);
      if (!a || !l.convertedAt) continue;
      a.converted++;
      a.revenue += l.dealValue ?? 0;
      a.workDays.add(dayKey(l.convertedAt));
    }
    for (const t of tasks) {
      for (const { userId } of t.assignees) {
        const a = acc.get(userId);
        if (!a || !t.completedAt) continue;
        a.tasks++;
        a.workDays.add(dayKey(t.completedAt));
      }
    }
    for (const l of logins) {
      const a = l.userId && acc.get(l.userId);
      if (a) a.loginDays.add(dayKey(l.createdAt));
    }

    // Days elapsed in the period so far (at least one).
    const elapsedEnd = Math.min(period.end.getTime(), now.getTime());
    const days = Math.max(
      1,
      Math.ceil((elapsedEnd - period.start.getTime()) / DAY),
    );

    const result = new Map<string, PersonMetrics>();
    for (const id of ids) {
      const a = acc.get(id) ?? blank();
      const mates = teamOf.get(id) ?? [];
      const teamOutput = mates.reduce((s, m) => {
        const x = acc.get(m);
        return s + (x ? x.leads + x.converted : 0);
      }, 0);
      result.set(id, {
        employeeId: id,
        leads: a.leads,
        converted: a.converted,
        revenue: Math.round(a.revenue * 100) / 100,
        tasks: a.tasks,
        streak: longestRun(a.loginDays),
        consistency: Math.round((Math.min(a.workDays.size, days) / days) * 100),
        contribution:
          mates.length > 0 && teamOutput > 0
            ? Math.round(((a.leads + a.converted) / teamOutput) * 100)
            : 0,
      });
    }
    return result;
  }
}
