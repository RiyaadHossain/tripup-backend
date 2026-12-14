import { ForbiddenException } from '@nestjs/common';
import {
  perm,
  SUPER_ADMIN_ROLE,
} from 'src/common/constants/permissions.constant';
import { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';

export type LeadActor = Pick<JwtPayload, 'sub' | 'role' | 'permissions'>;

/**
 * leads.update / leads.delete cover every lead. Without them, a member who can
 * create leads (leads.create) may still edit and delete the leads they added.
 */
export function leadAccess(
  lead: { addedById?: string | null },
  actor: LeadActor,
) {
  const isSuper = actor.role === SUPER_ADMIN_ROLE;
  const has = (p: string) => isSuper || (actor.permissions ?? []).includes(p);
  const own =
    !!lead.addedById &&
    lead.addedById === actor.sub &&
    has(perm('leads', 'CREATE'));
  return {
    canEdit: has(perm('leads', 'UPDATE')) || own,
    canDelete: has(perm('leads', 'DELETE')) || own,
  };
}

export function assertLeadAccess(
  lead: { addedById?: string | null },
  actor: LeadActor | undefined,
  need: 'canEdit' | 'canDelete',
) {
  if (!actor) return; // internal callers
  if (leadAccess(lead, actor)[need]) return;
  throw new ForbiddenException(
    need === 'canEdit'
      ? 'You can only edit leads you added'
      : 'You can only delete leads you added',
  );
}
