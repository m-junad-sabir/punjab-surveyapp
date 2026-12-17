export interface PermissionDefinition {
  code: string;
  description: string;
}

interface PermissionQueryExecutor {
  query<T = unknown>(query: string, parameters?: unknown[]): Promise<T>;
}

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  { code: 'page.dashboard.view', description: 'Open the dashboard overview.' },
  { code: 'page.surveys.view', description: 'Open survey monitoring pages.' },
  { code: 'page.industrial_units.view', description: 'Open industrial unit and GIS pages.' },
  { code: 'page.assignments.view', description: 'Open district assignment pages.' },
  { code: 'page.users.view', description: 'Open user management pages.' },
  { code: 'page.roles.view', description: 'Open role and permission settings.' },
  { code: 'page.reports.view', description: 'Open reporting and export pages.' },
  { code: 'page.audit.view', description: 'Open audit history pages.' },
  { code: 'page.help.view', description: 'Open help and support pages.' },
  { code: 'page.settings.view', description: 'Open dashboard settings.' },
  { code: 'widget.kpi_coverage.view', description: 'View survey coverage KPIs.' },
  { code: 'widget.kpi_pending_reviews.view', description: 'View pending review KPIs.' },
  { code: 'widget.kpi_surveyors.view', description: 'View surveyor deployment KPIs.' },
  { code: 'users.view', description: 'List user accounts.' },
  { code: 'users.create', description: 'Create user accounts.' },
  { code: 'users.update', description: 'Update user account details.' },
  { code: 'users.deactivate', description: 'Activate or deactivate user accounts.' },
  { code: 'assignments.view', description: 'View district assignments and team progress.' },
  { code: 'assignments.create', description: 'Create district assignments.' },
  { code: 'assignments.update', description: 'Update district assignment leads.' },
  { code: 'assignments.delete', description: 'Deactivate district assignments.' },
  { code: 'surveys.view_own', description: 'View surveys submitted by the current user.' },
  { code: 'surveys.view_team', description: 'View surveys in assigned districts.' },
  { code: 'surveys.view_all', description: 'View surveys across all districts.' },
  { code: 'surveys.create', description: 'Create a survey.' },
  { code: 'surveys.edit_own', description: "Edit the current user's surveys." },
  { code: 'surveys.edit_team', description: 'Edit surveys in assigned districts.' },
  { code: 'surveys.edit_all', description: 'Edit surveys across all districts.' },
  { code: 'surveys.submit', description: 'Submit surveys for review.' },
  { code: 'surveys.approve', description: 'Approve surveys.' },
  { code: 'surveys.reject', description: 'Return or reject surveys.' },
  { code: 'sync.run', description: 'Synchronize survey data.' },
  { code: 'roles.view', description: 'View roles and permission assignments.' },
  { code: 'roles.manage', description: 'Create or edit roles.' },
  { code: 'permissions.manage', description: 'Manage role permissions and user exceptions.' },
  { code: 'reference.manage', description: 'Manage survey reference data.' },
  { code: 'reports.view', description: 'View survey reports.' },
  { code: 'export.excel', description: 'Export survey data.' },
  { code: 'audit.view', description: 'View audit and backup logs.' },
  { code: 'page.complaints.view', description: 'Open the Complaint Center.' },
  { code: 'complaints.create', description: 'Report a complaint or field issue.' },
  { code: 'complaints.view', description: 'View complaints in scope.' },
  { code: 'complaints.manage', description: 'Change complaint status and comment on complaints.' },
];

export const MANAGED_PERMISSION_CODES = PERMISSION_DEFINITIONS.map(({ code }) => code);

export const LEGACY_PERMISSION_ALIASES: Record<string, string[]> = {
  USER_CREATE: ['users.create'],
  USER_REMOVE: ['users.deactivate'],
  USER_ASSIGN_DESIGNATION: ['users.update'],
  ROLE_MANAGE: ['roles.manage'],
  ROLE_PERMISSION_ASSIGN: ['permissions.manage'],
  REFERENCE_MANAGE: ['reference.manage'],
  SURVEY_CREATE: ['surveys.create'],
  SURVEY_EDIT_OWN: ['surveys.edit_own'],
  SURVEY_SUBMIT: ['surveys.submit'],
  SURVEY_VIEW_TEAM: ['surveys.view_team'],
  SURVEY_EDIT_TEAM: ['surveys.edit_team'],
  SURVEY_CONFIRM: ['surveys.approve', 'surveys.reject'],
  SURVEY_VIEW_ALL: ['surveys.view_all'],
  SURVEY_EDIT_ALL: ['surveys.edit_all'],
  SYNC_DATA: ['sync.run'],
  DASHBOARD_VIEW: ['page.dashboard.view'],
  AUDIT_VIEW: ['audit.view'],
};

const LEGACY_TO_CANONICAL = Object.entries(LEGACY_PERMISSION_ALIASES)
  .reduce<Record<string, string[]>>((aliases, [legacy, canonical]) => {
    aliases[legacy] = canonical;
    return aliases;
  }, {});

export function canonicalPermissionCodes(code: string): string[] {
  return LEGACY_TO_CANONICAL[code] ?? [code];
}

export function normalizeEffectivePermissions(
  rows: Array<{ code: string; effect: 'ALLOW' | 'DENY' }>,
): string[] {
  const allowed = new Set<string>();
  const denied = new Set<string>();
  for (const row of rows) {
    const target = row.effect === 'DENY' ? denied : allowed;
    for (const code of canonicalPermissionCodes(row.code)) target.add(code);
  }

  const effective = new Set([...allowed].filter((code) => !denied.has(code)));
  const expanded = new Set(effective);
  for (const [legacy, canonicalCodes] of Object.entries(LEGACY_PERMISSION_ALIASES)) {
    if (canonicalCodes.every((code) => effective.has(code))) expanded.add(legacy);
  }
  return [...expanded].sort();
}

export function persistedPermissionCodes(canonicalCodes: string[]): string[] {
  const selected = new Set(canonicalCodes);
  for (const [legacy, canonical] of Object.entries(LEGACY_PERMISSION_ALIASES)) {
    if (canonical.every((code) => selected.has(code))) selected.add(legacy);
  }
  return [...selected];
}

export function isManagedPermission(code: string): boolean {
  return MANAGED_PERMISSION_CODES.includes(code);
}

export async function loadEffectivePermissions(
  executor: PermissionQueryExecutor,
  userId: string,
): Promise<string[]> {
  const rows: Array<{ code: string; effect: 'ALLOW' | 'DENY' }> = await executor.query(
    `SELECT permission.code, 'ALLOW'::varchar AS effect
       FROM users account
       JOIN role_permissions role_permission ON role_permission.role_id = account.role_id
       JOIN permissions permission ON permission.id = role_permission.permission_id
      WHERE account.id = $1
     UNION ALL
     SELECT permission.code, user_permission.effect
       FROM user_permissions user_permission
       JOIN permissions permission ON permission.id = user_permission.permission_id
      WHERE user_permission.user_id = $1`,
    [userId],
  );
  return normalizeEffectivePermissions(rows);
}
