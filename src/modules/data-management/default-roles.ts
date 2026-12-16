import {
  APP_MODULES,
  BASELINE_PERMISSIONS,
  AppModule,
  PERMISSION_ACTIONS,
  PermissionActionType,
} from 'src/common/constants/permissions.constant';

export interface DefaultRole {
  name: string;
  description: string;
  permissions: Array<[AppModule, PermissionActionType]>;
}

const CRUD: PermissionActionType[] = ['READ', 'CREATE', 'UPDATE', 'DELETE'];

const grant = (
  modules: readonly AppModule[],
  actions: readonly PermissionActionType[],
): Array<[AppModule, PermissionActionType]> =>
  modules.flatMap((m) =>
    actions.map((a) => [m, a] as [AppModule, PermissionActionType]),
  );

const CONTENT_MODULES: AppModule[] = [
  'services',
  'case_studies',
  'travel_insights',
  'guides',
  'video_sessions',
  'team_members',
  'testimonials',
  'designs',
];

/** Modules a read-only Viewer should not see (sensitive or administrative). */
const VIEWER_EXCLUDED: AppModule[] = [
  'data_management',
  'settings',
  'team_management',
  'user_activity',
  'expenses',
];

/**
 * Predefined roles created by the "Seed permissions & roles" action.
 * Super Admin is handled separately (it always receives every permission).
 * Seeding only creates roles that do not exist yet; existing roles — including
 * ones with these names — are never modified.
 * Every role also gets BASELINE_PERMISSIONS (own notifications, departments).
 */
const ROLES: DefaultRole[] = [
  {
    name: 'Admin',
    description:
      'Full access to every module except whole-database data management.',
    permissions: grant(
      APP_MODULES.filter((m) => m !== 'data_management'),
      PERMISSION_ACTIONS,
    ),
  },
  {
    name: 'Manager',
    description:
      'Runs leads, tasks and the team competition; reads team activity and costs.',
    permissions: [
      ...grant(
        [
          'dashboard',
          'analytics',
          'team_management',
          'user_activity',
          'departments',
        ],
        ['READ'],
      ),
      ...grant(['leads', 'tasks', 'milestones'], CRUD),
      ...grant(['lead_pipeline'], ['READ']),
      ...grant(
        ['competition', 'teams', 'expenses'],
        ['READ', 'CREATE', 'UPDATE'],
      ),
      ...grant(['notifications'], ['READ', 'CREATE']),
    ],
  },
  {
    name: 'Head of Sales',
    // Leads the sales side: Sales Executives and Sales Associates report here.
    description:
      'Leads the sales team: full control of leads, tasks, milestones, departments and the team competition; sends announcements and reviews member activity.',
    permissions: [
      ...grant(['dashboard', 'dashboard_overview', 'lead_pipeline'], ['READ']),
      ...grant(['notifications'], ['READ', 'CREATE']),
      ...grant(
        [
          'leads',
          'tasks',
          'milestones',
          'competition',
          'teams',
          'competition_badges',
          'competition_milestones',
          'competition_scoring',
          'departments',
          'user_activity',
        ],
        CRUD,
      ),
      ...grant(CONTENT_MODULES, ['READ']),
    ],
  },
  {
    name: 'Sales Executive',
    // Moves tasks they created or are assigned to (no tasks.update needed:
    // that permission means editing everyone's tasks).
    description:
      'Owns the lead list: adds, edits and deletes any lead; updates own tasks.',
    permissions: [
      ...grant(
        ['dashboard', 'competition', 'teams', 'milestones', 'lead_pipeline'],
        ['READ'],
      ),
      ...grant(['leads'], CRUD),
      ...grant(['tasks'], ['READ']),
    ],
  },
  {
    name: 'Sales Associate',
    // Works under the Sales Executive. leads.create without update/delete lets
    // them edit and delete only the leads they added; tasks.read lets them
    // view and comment on tasks and move the ones they are assigned to.
    description:
      'Adds leads and edits or deletes only their own; works on assigned tasks. Reports to the Sales Executive.',
    permissions: [
      ...grant(
        [
          'dashboard',
          'notifications',
          'tasks',
          'milestones',
          'competition',
          'teams',
          'lead_pipeline',
        ],
        ['READ'],
      ),
      ...grant(['leads'], ['READ', 'CREATE']),
      ...grant(CONTENT_MODULES, ['READ']),
    ],
  },
  {
    name: 'Content Manager',
    description: 'Manages all marketing content on the website.',
    permissions: [
      ...grant(['dashboard', 'analytics', 'teams'], ['READ']),
      ...grant(CONTENT_MODULES, CRUD),
      ...grant(['content_tracker'], CRUD),
    ],
  },
  {
    name: 'Content Executive',
    // Works under the Content Manager. tasks.read is enough to view and
    // comment on tasks and to move the ones they are assigned to.
    description:
      'Creates and edits website content and works on assigned tasks; reports to the Content Manager.',
    permissions: [
      ...grant(
        [
          'dashboard',
          'notifications',
          'tasks',
          'competition',
          'teams',
          'departments',
        ],
        ['READ'],
      ),
      ...grant(CONTENT_MODULES, ['READ', 'CREATE', 'UPDATE']),
      ...grant(['content_tracker'], ['READ', 'CREATE']),
    ],
  },
  {
    name: 'Viewer',
    description: 'Read-only access for stakeholders and reviewers.',
    permissions: grant(
      APP_MODULES.filter((m) => !VIEWER_EXCLUDED.includes(m)),
      ['READ'],
    ),
  },
];

export const DEFAULT_ROLES: DefaultRole[] = ROLES.map((role) => ({
  ...role,
  permissions: [
    ...role.permissions,
    ...BASELINE_PERMISSIONS.map(
      ([m, a]) => [m, a] as [AppModule, PermissionActionType],
    ),
  ],
}));
