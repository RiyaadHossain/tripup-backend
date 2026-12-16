/**
 * Central registry for all application modules and permission actions.
 *
 * Usage:
 *   import { perm } from 'src/common/constants/permissions.constant';
 *   @Permission(perm('services', 'READ'))
 *
 * New modules/actions can be added here without any other architectural changes.
 */

export const APP_MODULES = [
  /** READ → the personal dashboard (own tasks, streak, contributions). */
  'dashboard',
  /**
   * READ → the company-wide dashboard: every lead, cost, task and team
   * figure. Sensitive, so only leadership roles get it.
   */
  'dashboard_overview',
  'leads',
  /** READ → the Lead Pipeline page (also needs leads.read). */
  'lead_pipeline',
  'services',
  'case_studies',
  'travel_insights',
  'guides',
  'video_sessions',
  'team_members',
  'analytics',
  'team_management',
  'settings',
  'expenses',
  'testimonials',
  'user_activity',
  'tasks',
  'milestones',
  'departments',
  'designs',
  'competition',
  /** Create / edit / delete competition badges (and award achievements by hand). */
  /** The Teams page (READ) and managing competition teams. */
  'teams',
  'competition_badges',
  /** Create / edit / delete organization milestones. */
  'competition_milestones',
  /** UPDATE → edit the scoring rules; CREATE → finalize monthly winners. */
  'competition_scoring',
  'notifications',
  /**
   * The daily content tracker. READ → view it (everyone); CREATE → log one's
   * own uploads; UPDATE → manage platforms and milestone content targets and
   * edit anyone's uploads; DELETE → remove anyone's uploads and platforms.
   */
  'content_tracker',
  /**
   * Whole-database administration. Actions map to:
   *   READ   → view the Data Management page and export the database
   *   CREATE → seed permissions and predefined roles
   *   DELETE → delete all data (keeps Super Admin accounts and permissions)
   *   UPDATE → unused
   */
  'data_management',
] as const;

export type AppModule = (typeof APP_MODULES)[number];

export const PERMISSION_ACTIONS = [
  'READ',
  'CREATE',
  'UPDATE',
  'DELETE',
] as const;

export type PermissionActionType = (typeof PERMISSION_ACTIONS)[number];

/**
 * Builds a typed permission string in the format `module.action_lowercase`.
 *
 * @example perm('services', 'READ') => 'services.read'
 */
export const perm = (module: string, action: string): string =>
  `${module}.${action.toLowerCase()}`;

/**
 * Every role always holds these: viewing (and marking read) one's own
 * notifications, viewing departments, and viewing tasks (which lets anyone
 * comment and move the tasks assigned to them). Role create/update add them back.
 */
export const BASELINE_PERMISSIONS: ReadonlyArray<
  readonly [AppModule, PermissionActionType]
> = [
  ['notifications', 'READ'],
  ['departments', 'READ'],
  ['tasks', 'READ'],
  ['content_tracker', 'READ'],
];

/** The name of the protected Super Admin role. Centralised to avoid typos. */
export const SUPER_ADMIN_ROLE = 'Super Admin';
