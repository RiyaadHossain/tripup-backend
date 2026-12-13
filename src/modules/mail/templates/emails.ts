import {
  adminUrl,
  button,
  callout,
  details,
  esc,
  layout,
  paragraph,
  plainText,
  RenderedEmail,
  sectionTitle,
  stats,
  TaskLine,
  taskList,
} from './layout';

const firstName = (name?: string | null) =>
  (name || '').trim().split(/\s+/)[0] || 'there';

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------

export function welcomeEmail(p: {
  to: string;
  name: string;
  addedByName?: string | null;
  roleName?: string | null;
  temporaryPassword?: string;
}): RenderedEmail {
  const login = adminUrl('/login');
  const who = p.addedByName ? esc(p.addedByName) : 'An administrator';
  const role = p.roleName ? ` as <strong>${esc(p.roleName)}</strong>` : '';
  const body = [
    paragraph(`Hi ${esc(firstName(p.name))},`),
    paragraph(
      `${who} added you to <strong>TripUp Studio</strong>${role}. This is where the team tracks leads, tasks and the team competition.`,
    ),
    p.temporaryPassword
      ? details([
          ['Email', p.to],
          ['Temporary password', p.temporaryPassword, true],
        ])
      : '',
    p.temporaryPassword
      ? callout(
          '🔒 You\x27ll be asked to choose your own password the first time you sign in. Keep this email private.',
          'warning',
        )
      : '',
    button('Sign in to TripUp Studio', login),
    paragraph(
      `<span style="font-size:13px;color:#6B7080;">Button not working? Paste this link into your browser:<br><a href="${esc(login)}" style="color:#8BA02A;">${esc(login)}</a></span>`,
    ),
  ].join('');
  return {
    subject: '👋 Welcome to TripUp Studio!',
    html: layout({
      preheader: `${p.addedByName || 'Your team'} added you to TripUp Studio. Here's how to sign in.`,
      emoji: '👋',
      heading: `Welcome aboard, ${firstName(p.name)}!`,
      body,
      footnote: `You're receiving this because an account was created for ${esc(p.to)}.`,
    }),
    text: plainText([
      `Hi ${firstName(p.name)},`,
      '',
      `${p.addedByName || 'An administrator'} added you to TripUp Studio${p.roleName ? ` as ${p.roleName}` : ''}.`,
      p.temporaryPassword && '',
      p.temporaryPassword && `Email: ${p.to}`,
      p.temporaryPassword && `Temporary password: ${p.temporaryPassword}`,
      p.temporaryPassword &&
        "You'll be asked to choose your own password the first time you sign in.",
      '',
      `Sign in: ${login}`,
    ]),
  };
}

export function passwordResetEmail(p: {
  name?: string | null;
  resetLink: string;
  expiresInMinutes: number;
}): RenderedEmail {
  const body = [
    paragraph(`Hi ${esc(firstName(p.name))},`),
    paragraph(
      'We received a request to reset the password for your TripUp Studio account. Choose a new one with the button below.',
    ),
    button('Reset my password', p.resetLink),
    callout(
      `⏳ This link works once and expires in <strong>${p.expiresInMinutes} minutes</strong>.`,
      'info',
    ),
    paragraph(
      `<span style="font-size:13px;color:#6B7080;">Didn't ask for this? You can ignore this email — your password stays the same.<br>Button not working? Paste this link into your browser:<br><a href="${esc(p.resetLink)}" style="color:#8BA02A;word-break:break-all;">${esc(p.resetLink)}</a></span>`,
    ),
  ].join('');
  return {
    subject: '🔐 Reset your TripUp Studio password',
    html: layout({
      preheader: `Use this link within ${p.expiresInMinutes} minutes to choose a new password.`,
      emoji: '🔐',
      heading: 'Reset your password',
      body,
    }),
    text: plainText([
      `Hi ${firstName(p.name)},`,
      '',
      'We received a request to reset your TripUp Studio password.',
      `Reset it here (expires in ${p.expiresInMinutes} minutes): ${p.resetLink}`,
      '',
      "Didn't ask for this? Ignore this email — your password stays the same.",
    ]),
  };
}

export function passwordChangedEmail(p: {
  name?: string | null;
  when: Date;
}): RenderedEmail {
  const when = formatDateTime(p.when);
  const forgot = adminUrl('/forgot-password');
  const body = [
    paragraph(`Hi ${esc(firstName(p.name))},`),
    paragraph(
      `The password for your TripUp Studio account was changed on <strong>${esc(when)}</strong>.`,
    ),
    callout(
      `⚠️ Wasn't you? <a href="${esc(forgot)}" style="color:#D93636;font-weight:600;">Reset your password now</a> and let an administrator know.`,
      'danger',
    ),
  ].join('');
  return {
    subject: '✅ Your TripUp Studio password was changed',
    html: layout({
      preheader: `Your password was changed on ${when}.`,
      emoji: '✅',
      heading: 'Password changed',
      body,
      footnote:
        'This is a security notice we send whenever your password changes.',
    }),
    text: plainText([
      `Hi ${firstName(p.name)},`,
      '',
      `The password for your TripUp Studio account was changed on ${when}.`,
      `Wasn't you? Reset it now: ${forgot}`,
    ]),
  };
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export function taskAssignedEmail(p: {
  name?: string | null;
  assignerName: string;
  taskId: string;
  code?: string | null;
  title: string;
  priority?: string | null;
  deadline?: Date | string | null;
  milestone?: string | null;
}): RenderedEmail {
  const link = adminUrl(`/tasks?task=${encodeURIComponent(p.taskId)}`);
  const label = p.code ? `${p.code} · ${p.title}` : p.title;
  const rows: [string, string][] = [['Task', label]];
  if (p.priority) rows.push(['Priority', capitalise(p.priority)]);
  if (p.deadline) rows.push(['Due', formatDate(p.deadline)]);
  if (p.milestone) rows.push(['Milestone', p.milestone]);
  const body = [
    paragraph(`Hi ${esc(firstName(p.name))},`),
    paragraph(`<strong>${esc(p.assignerName)}</strong> assigned you a task.`),
    details(rows),
    button('Open task', link),
  ].join('');
  return {
    subject: `📌 New task for you: ${label}`,
    html: layout({
      preheader: `${p.assignerName} assigned you ${label}.`,
      emoji: '📌',
      heading: 'You have a new task',
      body,
      footnote: "You're receiving this because you were assigned to this task.",
    }),
    text: plainText([
      `Hi ${firstName(p.name)},`,
      '',
      `${p.assignerName} assigned you a task: ${label}`,
      p.priority && `Priority: ${capitalise(p.priority)}`,
      p.deadline && `Due: ${formatDate(p.deadline)}`,
      p.milestone && `Milestone: ${p.milestone}`,
      '',
      `Open it: ${link}`,
    ]),
  };
}

export interface WeeklyReportData {
  name: string;
  weekLabel: string; // "Dec 7 – Dec 13"
  completedLastWeek: number;
  openCount: number;
  overdue: TaskLine[];
  dueThisWeek: TaskLine[];
  inProgress: TaskLine[];
  /** How many more tasks each list had beyond the ones shown. */
  more: { overdue: number; dueThisWeek: number; inProgress: number };
}

export function weeklyTaskReportEmail(d: WeeklyReportData): RenderedEmail {
  const overdueCount = d.overdue.length + d.more.overdue;
  const dueCount = d.dueThisWeek.length + d.more.dueThisWeek;
  const nothing = !d.openCount;
  const body = [
    paragraph(
      `Hi ${esc(firstName(d.name))}, here's where your tasks stand this week.`,
    ),
    stats([
      { label: 'Done last week', value: d.completedLastWeek, tone: 'success' },
      { label: 'Open tasks', value: d.openCount },
      {
        label: 'Due this week',
        value: dueCount,
        tone: dueCount ? 'warning' : undefined,
      },
      {
        label: 'Overdue',
        value: overdueCount,
        tone: overdueCount ? 'danger' : undefined,
      },
    ]),
    nothing ? callout('🎉 You have no open tasks. Nice work!', 'success') : '',
    d.overdue.length
      ? sectionTitle('⚠️ Overdue') + taskList(d.overdue, d.more.overdue)
      : '',
    d.dueThisWeek.length
      ? sectionTitle('🗓️ Due this week') +
        taskList(d.dueThisWeek, d.more.dueThisWeek)
      : '',
    d.inProgress.length
      ? sectionTitle('🔄 In progress') +
        taskList(d.inProgress, d.more.inProgress)
      : '',
    button('Open my tasks', adminUrl('/tasks')),
  ].join('');
  const lines = (title: string, list: TaskLine[]) =>
    list.length
      ? [
          '',
          title,
          ...list.map(
            (t) =>
              `- ${t.code ? `${t.code} ` : ''}${t.title}${t.note ? ` (${t.note})` : ''}`,
          ),
        ]
      : [];
  return {
    subject: overdueCount
      ? `📋 Your weekly task report · ${overdueCount} overdue`
      : `📋 Your weekly task report · ${d.weekLabel}`,
    html: layout({
      preheader: `${d.completedLastWeek} done last week · ${dueCount} due this week · ${overdueCount} overdue`,
      emoji: '📋',
      heading: `Your week ahead · ${d.weekLabel}`,
      body,
      footnote:
        'Sent every Monday morning to people with tasks in TripUp Studio.',
    }),
    text: plainText([
      `Hi ${firstName(d.name)}, here's your weekly task report (${d.weekLabel}).`,
      '',
      `Done last week: ${d.completedLastWeek}`,
      `Open tasks: ${d.openCount}`,
      `Due this week: ${dueCount}`,
      `Overdue: ${overdueCount}`,
      ...lines('Overdue', d.overdue),
      ...lines('Due this week', d.dueThisWeek),
      ...lines('In progress', d.inProgress),
      '',
      `Open your tasks: ${adminUrl('/tasks')}`,
    ]),
  };
}

// ---------------------------------------------------------------------------
// Monthly
// ---------------------------------------------------------------------------

export interface MonthlyReportData {
  name: string;
  monthLabel: string; // "November 2026"
  leadsAdded: number;
  leadsConverted: number;
  tasksCompleted: number;
  tasksOverdue: number;
  teamName?: string | null;
  teamRank?: number | null;
  teamCount?: number;
}

export function monthlyReportEmail(d: MonthlyReportData): RenderedEmail {
  const rate = d.leadsAdded
    ? `${Math.round((d.leadsConverted / d.leadsAdded) * 100)}%`
    : '—';
  const team =
    d.teamName && d.teamRank
      ? callout(
          `🏁 Your team <strong>${esc(d.teamName)}</strong> finished <strong>#${d.teamRank}</strong>${d.teamCount ? ` of ${d.teamCount}` : ''} in the team competition.`,
          d.teamRank === 1 ? 'success' : 'info',
        )
      : '';
  const body = [
    paragraph(
      `Hi ${esc(firstName(d.name))}, here's how ${esc(d.monthLabel)} went for you.`,
    ),
    sectionTitle('Leads'),
    stats([
      { label: 'Leads added', value: d.leadsAdded },
      {
        label: 'Converted',
        value: d.leadsConverted,
        tone: d.leadsConverted ? 'success' : undefined,
      },
      { label: 'Conversion rate', value: rate },
    ]),
    sectionTitle('Tasks'),
    stats([
      {
        label: 'Completed',
        value: d.tasksCompleted,
        tone: d.tasksCompleted ? 'success' : undefined,
      },
      {
        label: 'Still overdue',
        value: d.tasksOverdue,
        tone: d.tasksOverdue ? 'danger' : undefined,
      },
    ]),
    team,
    button('Open the dashboard', adminUrl('/')),
  ].join('');
  return {
    subject: `📊 Your ${d.monthLabel} report`,
    html: layout({
      preheader: `${d.leadsAdded} leads, ${d.leadsConverted} converted, ${d.tasksCompleted} tasks done in ${d.monthLabel}.`,
      emoji: '📊',
      heading: `Your ${d.monthLabel} in review`,
      body,
      footnote: 'Sent on the 1st of every month to TripUp Studio members.',
    }),
    text: plainText([
      `Hi ${firstName(d.name)}, here's your ${d.monthLabel} report.`,
      '',
      `Leads added: ${d.leadsAdded}`,
      `Leads converted: ${d.leadsConverted} (${rate})`,
      `Tasks completed: ${d.tasksCompleted}`,
      `Tasks still overdue: ${d.tasksOverdue}`,
      d.teamName && d.teamRank
        ? `Team: ${d.teamName}, ranked #${d.teamRank}${d.teamCount ? ` of ${d.teamCount}` : ''}`
        : null,
      '',
      `Open the dashboard: ${adminUrl('/')}`,
    ]),
  };
}

export function competitionWinnersEmail(p: {
  name: string;
  monthLabel: string;
  teamWinner?: {
    name: string;
    points: number;
    leads: number;
    converted: number;
  } | null;
  individualWinner?: {
    name: string;
    points: number;
    leads: number;
    converted: number;
  } | null;
  isWinner?: 'team' | 'individual' | null;
}): RenderedEmail {
  const winnerRow = (
    label: string,
    w?: {
      name: string;
      points: number;
      leads: number;
      converted: number;
    } | null,
  ) =>
    w
      ? details([
          [label, w.name],
          ['Points', String(w.points)],
          ['Leads · Converted', `${w.leads} · ${w.converted}`],
        ])
      : '';
  const body = [
    paragraph(`Hi ${esc(firstName(p.name))},`),
    paragraph(
      `The team competition results for <strong>${esc(p.monthLabel)}</strong> are final.`,
    ),
    p.isWinner
      ? callout(
          p.isWinner === 'team'
            ? '🎉 Congratulations — your team won this month!'
            : '🎉 Congratulations — you\x27re this month\x27s top performer!',
          'success',
        )
      : '',
    sectionTitle('🏆 Team of the month'),
    winnerRow('Team', p.teamWinner) || paragraph('No team winner this month.'),
    sectionTitle('⭐ Top performer'),
    winnerRow('Member', p.individualWinner) ||
      paragraph('No individual winner this month.'),
    button('See the leaderboard', adminUrl('/team-competition/leaderboards')),
  ].join('');
  return {
    subject: `🏆 ${p.monthLabel} competition winners${p.teamWinner ? `: ${p.teamWinner.name}` : ''}`,
    html: layout({
      preheader: `Team of the month: ${p.teamWinner?.name ?? '—'} · Top performer: ${p.individualWinner?.name ?? '—'}`,
      emoji: '🏆',
      heading: `${p.monthLabel} winners`,
      body,
    }),
    text: plainText([
      `Hi ${firstName(p.name)},`,
      '',
      `The team competition results for ${p.monthLabel} are final.`,
      p.teamWinner &&
        `Team of the month: ${p.teamWinner.name} (${p.teamWinner.points} points)`,
      p.individualWinner &&
        `Top performer: ${p.individualWinner.name} (${p.individualWinner.points} points)`,
      '',
      `Leaderboard: ${adminUrl('/team-competition/leaderboards')}`,
    ]),
  };
}

// ---------------------------------------------------------------------------
// Formatting (Bangladesh time, where the team works)
// ---------------------------------------------------------------------------

export const MAIL_TIMEZONE = process.env.MAIL_TIMEZONE || 'Asia/Dhaka';

export function formatDate(d: Date | string): string {
  return new Date(d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: MAIL_TIMEZONE,
  });
}

export function formatDateTime(d: Date | string): string {
  return new Date(d).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: MAIL_TIMEZONE,
    timeZoneName: 'short',
  });
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}
