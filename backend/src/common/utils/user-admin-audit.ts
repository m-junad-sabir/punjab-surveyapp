import { EntityManager } from 'typeorm';

export interface UserAdminAuditEntry {
  actorUserId: string;
  targetUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  oldData?: unknown;
  newData?: unknown;
}

export async function writeUserAdminAudit(
  manager: Pick<EntityManager, 'query'>,
  entry: UserAdminAuditEntry,
): Promise<void> {
  await manager.query(
    `INSERT INTO user_admin_audit
       (actor_user_id, target_user_id, action, entity_type, entity_id, old_data, new_data)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
    [
      entry.actorUserId,
      entry.targetUserId ?? null,
      entry.action,
      entry.entityType,
      entry.entityId == null ? null : String(entry.entityId),
      entry.oldData == null ? null : JSON.stringify(entry.oldData),
      entry.newData == null ? null : JSON.stringify(entry.newData),
    ],
  );
}
