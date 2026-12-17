BEGIN;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_id smallint NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  effect varchar(5) NOT NULL CHECK (effect IN ('ALLOW', 'DENY')),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_admin_audit (
  id bigserial PRIMARY KEY,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action varchar(60) NOT NULL,
  entity_type varchar(40) NOT NULL,
  entity_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_admin_audit_actor_created
  ON user_admin_audit (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_admin_audit_target_created
  ON user_admin_audit (target_user_id, created_at DESC);

INSERT INTO permissions (code, description) VALUES
  ('page.dashboard.view', 'Open the dashboard overview.'),
  ('page.surveys.view', 'Open survey monitoring pages.'),
  ('page.industrial_units.view', 'Open industrial unit and GIS pages.'),
  ('page.assignments.view', 'Open district assignment pages.'),
  ('page.users.view', 'Open user management pages.'),
  ('page.roles.view', 'Open role and permission settings.'),
  ('page.reports.view', 'Open reporting and export pages.'),
  ('page.audit.view', 'Open audit history pages.'),
  ('page.help.view', 'Open help and support pages.'),
  ('page.settings.view', 'Open dashboard settings.'),
  ('widget.kpi_coverage.view', 'View survey coverage KPIs.'),
  ('widget.kpi_pending_reviews.view', 'View pending review KPIs.'),
  ('widget.kpi_surveyors.view', 'View surveyor deployment KPIs.'),
  ('users.view', 'List user accounts.'),
  ('users.create', 'Create user accounts.'),
  ('users.update', 'Update user account details.'),
  ('users.deactivate', 'Activate or deactivate user accounts.'),
  ('assignments.view', 'View district assignments and team progress.'),
  ('assignments.create', 'Create district assignments.'),
  ('assignments.update', 'Update district assignment leads.'),
  ('assignments.delete', 'Deactivate district assignments.'),
  ('surveys.view_own', 'View surveys submitted by the current user.'),
  ('surveys.view_team', 'View surveys in assigned districts.'),
  ('surveys.view_all', 'View surveys across all districts.'),
  ('surveys.create', 'Create a survey.'),
  ('surveys.edit_own', 'Edit the current user''s surveys.'),
  ('surveys.edit_team', 'Edit surveys in assigned districts.'),
  ('surveys.edit_all', 'Edit surveys across all districts.'),
  ('surveys.submit', 'Submit surveys for review.'),
  ('surveys.approve', 'Approve surveys.'),
  ('surveys.reject', 'Return or reject surveys.'),
  ('sync.run', 'Synchronize survey data.'),
  ('roles.view', 'View roles and permission assignments.'),
  ('roles.manage', 'Create or edit roles.'),
  ('permissions.manage', 'Manage role permissions and user exceptions.'),
  ('reference.manage', 'Manage survey reference data.'),
  ('reports.view', 'View survey reports.'),
  ('export.excel', 'Export survey data.'),
  ('audit.view', 'View audit and backup logs.')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO role_permissions (role_id, permission_id)
SELECT role.id, permission.id
  FROM roles role
  JOIN permissions permission
    ON permission.code = ANY(ARRAY[
      'page.dashboard.view', 'page.surveys.view', 'page.industrial_units.view',
      'page.assignments.view', 'page.users.view', 'page.roles.view',
      'page.reports.view', 'page.audit.view', 'page.help.view', 'page.settings.view',
      'widget.kpi_coverage.view', 'widget.kpi_pending_reviews.view',
      'widget.kpi_surveyors.view',
      'users.view', 'users.create', 'users.update', 'users.deactivate',
      'assignments.view', 'assignments.create', 'assignments.update', 'assignments.delete',
      'surveys.view_own', 'surveys.view_team', 'surveys.view_all', 'surveys.create',
      'surveys.edit_own', 'surveys.edit_team', 'surveys.edit_all', 'surveys.submit',
      'surveys.approve', 'surveys.reject', 'sync.run', 'roles.view', 'roles.manage',
      'permissions.manage', 'reference.manage', 'reports.view', 'export.excel', 'audit.view'
    ])
 WHERE role.code = 'ADMIN'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT role.id, permission.id
  FROM roles role
  JOIN permissions permission
    ON permission.code = ANY(ARRAY[
      'page.dashboard.view', 'page.surveys.view', 'page.industrial_units.view',
      'page.assignments.view', 'page.reports.view', 'page.help.view',
      'widget.kpi_coverage.view', 'widget.kpi_pending_reviews.view',
      'widget.kpi_surveyors.view',
      'assignments.view', 'assignments.create', 'assignments.update', 'assignments.delete',
      'surveys.view_own', 'surveys.view_team', 'surveys.create', 'surveys.edit_own',
      'surveys.submit', 'surveys.approve', 'surveys.reject', 'sync.run',
      'reports.view', 'export.excel'
    ])
 WHERE role.code = 'SUPERVISOR'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT role.id, permission.id
  FROM roles role
  JOIN permissions permission
    ON permission.code = ANY(ARRAY[
      'surveys.view_own', 'surveys.create', 'surveys.edit_own', 'surveys.submit', 'sync.run'
    ])
 WHERE role.code = 'SURVEYOR'
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
