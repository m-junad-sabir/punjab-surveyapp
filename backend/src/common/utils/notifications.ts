interface NotificationQueryExecutor {
  query<T = unknown>(query: string, parameters?: unknown[]): Promise<T>;
}

export type NotificationType =
  | 'SURVEY_SUBMITTED'
  | 'SURVEY_RESUBMITTED'
  | 'SURVEY_APPROVED'
  | 'SURVEY_REJECTED'
  | 'COMPLAINT_CREATED'
  | 'COMPLAINT_UPDATED'
  | 'ASSIGNMENT_CHANGED'
  | 'SYNC_FAILURES';

export interface NotificationInput {
  type: NotificationType;
  title: string;
  body?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
}

/** Inserts one notification per distinct recipient; null recipients are ignored. */
export async function notifyUsers(
  executor: NotificationQueryExecutor,
  userIds: Array<string | null | undefined>,
  notification: NotificationInput,
): Promise<void> {
  const recipients = [...new Set(userIds.filter((id): id is string => !!id))];
  if (!recipients.length) return;
  await executor.query(
    `INSERT INTO notifications (user_id, type, title, body, entity_type, entity_id)
     SELECT recipient, $2, $3, $4, $5, $6
       FROM unnest($1::uuid[]) AS recipient`,
    [
      recipients,
      notification.type,
      notification.title,
      notification.body ?? null,
      notification.entity_type ?? null,
      notification.entity_id ?? null,
    ],
  );
}

/** Active admins plus active supervisors assigned to the district. */
export async function districtLeadIds(
  executor: NotificationQueryExecutor,
  districtId: number | null,
): Promise<string[]> {
  const rows: Array<{ id: string }> = await executor.query(
    `SELECT account.id
       FROM users account
       JOIN roles role ON role.id = account.role_id
      WHERE account.is_active
        AND (
          role.code = 'ADMIN'
          OR ($1::int IS NOT NULL AND role.code = 'SUPERVISOR' AND EXISTS (
            SELECT 1 FROM user_district_assignments assignment
             WHERE assignment.user_id = account.id
               AND assignment.district_id = $1
               AND assignment.assignment_role = 'SUPERVISOR'
               AND assignment.is_active
          ))
        )`,
    [districtId],
  );
  return rows.map(({ id }) => id);
}
