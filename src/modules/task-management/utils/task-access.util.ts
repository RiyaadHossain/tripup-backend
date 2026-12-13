import {
  perm,
  SUPER_ADMIN_ROLE,
} from 'src/common/constants/permissions.constant';
import { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';

export const TASK_CODE_PREFIX = 'TASK';
export const MILESTONE_CODE_PREFIX = 'MS';

/** Human-readable task code, e.g. 42 → "TASK-42". */
export const taskCode = (n?: number | null) =>
  n ? `${TASK_CODE_PREFIX}-${n}` : null;

/** Human-readable milestone code, e.g. 7 → "MS-7". */
export const milestoneCode = (n?: number | null) =>
  n ? `${MILESTONE_CODE_PREFIX}-${n}` : null;

/**
 * Reads a code typed into a search box ("TASK-42", "task 42", "42") and
 * returns its number, or null when the text is not a code.
 */
export function parseCodeNumber(text: string, prefix: string): number | null {
  const m = text
    .trim()
    .match(new RegExp(`^(?:${prefix}[-\\s]?)?(\\d{1,9})$`, 'i'));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export type TaskActor = Pick<JwtPayload, 'sub' | 'role' | 'permissions'>;

export interface TaskAccess {
  /** Change title, description, assignees, dates and everything else. */
  canEdit: boolean;
  /** Move the task between statuses. */
  canChangeStatus: boolean;
  canDelete: boolean;
  /** Every signed-in member can comment on any task they can see. */
  canComment: boolean;
}

interface TaskOwnership {
  addedById?: string | null;
  assignees?: { user?: { id: string } | null; userId?: string }[];
}

/**
 * Who may do what with one task:
 *  - The creator may edit, change status and delete it.
 *  - Assignees may change its status only.
 *  - "tasks.update" / "tasks.delete" holders (and Super Admin) may edit or
 *    delete any task — the permission means "manage everyone's tasks".
 *  - Anyone may comment.
 */
export function taskAccess(
  task: TaskOwnership,
  actor?: TaskActor | null,
): TaskAccess {
  if (!actor) {
    return {
      canEdit: false,
      canChangeStatus: false,
      canDelete: false,
      canComment: false,
    };
  }
  const isSuper = actor.role === SUPER_ADMIN_ROLE;
  const has = (p: string) => isSuper || (actor.permissions ?? []).includes(p);
  const isCreator = !!task.addedById && task.addedById === actor.sub;
  const isAssignee = (task.assignees ?? []).some(
    (a) => (a.user?.id ?? a.userId) === actor.sub,
  );

  const canEdit = isCreator || has(perm('tasks', 'UPDATE'));
  return {
    canEdit,
    canChangeStatus: canEdit || isAssignee,
    canDelete: isCreator || has(perm('tasks', 'DELETE')),
    canComment: true,
  };
}
