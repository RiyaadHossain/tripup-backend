import {
  APP_MODULES,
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
 */
export const DEFAULT_ROLES: DefaultRole[] = [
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
    name: 'Sales Executive',
    // Moves tasks they created or are assigned to (no tasks.update needed:
    // that permission means editing everyone's tasks).
    description: 'Collects and works leads, updates own tasks.',
    permissions: [
      ...grant(
        ['dashboard', 'competition', 'teams', 'milestones', 'lead_pipeline'],
        ['READ'],
      ),
      ...grant(['leads'], ['READ', 'CREATE', 'UPDATE']),
      ...grant(['tasks'], ['READ']),
    ],
  },
  {
    name: 'Content Manager',
    description: 'Manages all marketing content on the website.',
    permissions: [
      ...grant(['dashboard', 'analytics'], ['READ']),
      ...grant(CONTENT_MODULES, CRUD),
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
