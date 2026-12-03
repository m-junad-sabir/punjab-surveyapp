-- Guest respondent identity, device, session, and append-only audit foundation.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'guest_audit_writer') THEN
    CREATE ROLE guest_audit_writer NOLOGIN;
  ELSIF EXISTS (
    SELECT 1
      FROM pg_roles
     WHERE rolname = 'guest_audit_writer'
       AND (rolcanlogin OR rolsuper)
  ) THEN
    RAISE EXCEPTION 'guest_audit_writer must remain a non-login, non-superuser role';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS respondents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_code varchar(80) NOT NULL CHECK (btrim(org_code) <> ''),
  display_name varchar(120) NOT NULL CHECK (btrim(display_name) <> ''),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT respondents_active_revoked_check
    CHECK (is_active = (revoked_at IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_respondents_org_active
  ON respondents (org_code, is_active);

CREATE TABLE IF NOT EXISTS respondent_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  respondent_id uuid NOT NULL REFERENCES respondents(id) ON DELETE CASCADE,
  form_id integer NOT NULL REFERENCES survey_forms(id) ON DELETE RESTRICT,
  status varchar(10) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'REVOKED')),
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT respondent_assignments_status_revoked_check
    CHECK (
      (status = 'ACTIVE' AND revoked_at IS NULL)
      OR (status = 'REVOKED' AND revoked_at IS NOT NULL)
    ),
  CONSTRAINT respondent_assignments_id_respondent_unique
    UNIQUE (id, respondent_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_respondent_assignments_active
  ON respondent_assignments (respondent_id, form_id)
  WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_respondent_assignments_respondent_status
  ON respondent_assignments (respondent_id, status);

CREATE TABLE IF NOT EXISTS guest_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  respondent_id uuid NOT NULL REFERENCES respondents(id) ON DELETE CASCADE,
  public_jwk jsonb NOT NULL CHECK (jsonb_typeof(public_jwk) = 'object'),
  key_thumbprint bytea NOT NULL CHECK (octet_length(key_thumbprint) = 32),
  platform varchar(32) NOT NULL CHECK (btrim(platform) <> ''),
  app_version varchar(32),
  device_label varchar(100),
  is_active boolean NOT NULL DEFAULT true,
  registered_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT guest_devices_active_revoked_check
    CHECK (is_active = (revoked_at IS NULL)),
  CONSTRAINT guest_devices_respondent_thumbprint_unique
    UNIQUE (respondent_id, key_thumbprint),
  CONSTRAINT guest_devices_id_respondent_unique
    UNIQUE (id, respondent_id)
);

CREATE INDEX IF NOT EXISTS idx_guest_devices_respondent_active
  ON guest_devices (respondent_id, is_active);

CREATE TABLE IF NOT EXISTS guest_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL,
  respondent_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  consumed_device_id uuid,
  revoked_at timestamptz,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT guest_invitations_assignment_respondent_fk
    FOREIGN KEY (assignment_id, respondent_id)
    REFERENCES respondent_assignments(id, respondent_id)
    ON DELETE CASCADE,
  CONSTRAINT guest_invitations_device_respondent_fk
    FOREIGN KEY (consumed_device_id, respondent_id)
    REFERENCES guest_devices(id, respondent_id)
    ON DELETE RESTRICT,
  CONSTRAINT guest_invitations_expiry_check CHECK (expires_at > created_at),
  CONSTRAINT guest_invitations_single_use_check
    CHECK (NOT (consumed_at IS NOT NULL AND revoked_at IS NOT NULL)),
  CONSTRAINT guest_invitations_consumed_device_check
    CHECK ((consumed_at IS NULL) = (consumed_device_id IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_guest_invitations_assignment_expiry
  ON guest_invitations (assignment_id, expires_at);

CREATE TABLE IF NOT EXISTS guest_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  respondent_id uuid NOT NULL REFERENCES respondents(id) ON DELETE CASCADE,
  device_id uuid NOT NULL,
  refresh_token_hash bytea NOT NULL UNIQUE CHECK (octet_length(refresh_token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  refresh_expires_at timestamptz NOT NULL,
  last_refreshed_at timestamptz,
  revoked_at timestamptz,
  revoke_reason varchar(80),
  CONSTRAINT guest_sessions_expiry_check CHECK (refresh_expires_at > created_at),
  CONSTRAINT guest_sessions_revocation_check
    CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL)),
  CONSTRAINT guest_sessions_device_respondent_fk
    FOREIGN KEY (device_id, respondent_id)
    REFERENCES guest_devices (id, respondent_id)
    ON DELETE CASCADE,
  CONSTRAINT guest_sessions_id_respondent_unique
    UNIQUE (id, respondent_id)
);

CREATE INDEX IF NOT EXISTS idx_guest_sessions_respondent_active
  ON guest_sessions (respondent_id, refresh_expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_guest_sessions_device_active
  ON guest_sessions (device_id, refresh_expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_code varchar(80) NOT NULL CHECK (btrim(event_code) <> ''),
  outcome varchar(10) NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED')),
  respondent_id uuid REFERENCES respondents(id) ON DELETE RESTRICT,
  org_code varchar(80),
  device_id uuid,
  session_id uuid,
  actor_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  target_type varchar(60),
  target_id varchar(120),
  request_id varchar(100),
  ip_address inet,
  user_agent varchar(512),
  event_data jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(event_data) = 'object'),
  prev_hash bytea CHECK (prev_hash IS NULL OR octet_length(prev_hash) = 32),
  row_hash bytea NOT NULL CHECK (octet_length(row_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_logs_device_respondent_fk
    FOREIGN KEY (device_id, respondent_id)
    REFERENCES guest_devices (id, respondent_id)
    ON DELETE RESTRICT,
  CONSTRAINT audit_logs_session_respondent_fk
    FOREIGN KEY (session_id, respondent_id)
    REFERENCES guest_sessions (id, respondent_id)
    ON DELETE RESTRICT,
  CONSTRAINT audit_logs_device_respondent_required
    CHECK (device_id IS NULL OR respondent_id IS NOT NULL),
  CONSTRAINT audit_logs_session_respondent_required
    CHECK (session_id IS NULL OR respondent_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON audit_logs (created_at, id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_respondent_created
  ON audit_logs (respondent_id, created_at, id)
  WHERE respondent_id IS NOT NULL;

CREATE OR REPLACE FUNCTION set_guest_audit_log_hashes()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(1279874432, 17);

  SELECT row_hash
    INTO NEW.prev_hash
    FROM public.audit_logs
   ORDER BY id DESC
   LIMIT 1;

  NEW.row_hash := public.digest(
    COALESCE(NEW.prev_hash, ''::bytea) ||
    pg_catalog.convert_to(
      pg_catalog.jsonb_build_object(
        'id', NEW.id,
        'event_code', NEW.event_code,
        'outcome', NEW.outcome,
        'respondent_id', NEW.respondent_id,
        'org_code', NEW.org_code,
        'device_id', NEW.device_id,
        'session_id', NEW.session_id,
        'actor_user_id', NEW.actor_user_id,
        'target_type', NEW.target_type,
        'target_id', NEW.target_id,
        'request_id', NEW.request_id,
        'ip_address', NEW.ip_address,
        'user_agent', NEW.user_agent,
        'event_data', NEW.event_data,
        'created_at', NEW.created_at
      )::text,
      'UTF8'
    ),
    'sha256'
  );
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION reject_guest_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only'
    USING ERRCODE = '55000';
END
$$;

DROP TRIGGER IF EXISTS trg_guest_audit_logs_hash_insert ON audit_logs;
CREATE TRIGGER trg_guest_audit_logs_hash_insert
  BEFORE INSERT ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION set_guest_audit_log_hashes();

DROP TRIGGER IF EXISTS trg_guest_audit_logs_no_update_delete ON audit_logs;
CREATE TRIGGER trg_guest_audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION reject_guest_audit_log_mutation();

DROP TRIGGER IF EXISTS trg_guest_audit_logs_no_truncate ON audit_logs;
CREATE TRIGGER trg_guest_audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION reject_guest_audit_log_mutation();

REVOKE ALL ON TABLE audit_logs FROM PUBLIC;
REVOKE ALL ON TABLE audit_logs FROM guest_audit_writer;
REVOKE ALL ON SEQUENCE audit_logs_id_seq FROM PUBLIC;
REVOKE ALL ON SEQUENCE audit_logs_id_seq FROM guest_audit_writer;
GRANT USAGE ON SCHEMA public TO guest_audit_writer;
GRANT SELECT, INSERT ON TABLE audit_logs TO guest_audit_writer;
GRANT USAGE, SELECT ON SEQUENCE audit_logs_id_seq TO guest_audit_writer;

DO $$
BEGIN
  IF has_table_privilege('guest_audit_writer', 'public.audit_logs', 'UPDATE')
     OR has_table_privilege('guest_audit_writer', 'public.audit_logs', 'DELETE')
     OR has_table_privilege('guest_audit_writer', 'public.audit_logs', 'TRUNCATE')
     OR has_sequence_privilege('guest_audit_writer', 'public.audit_logs_id_seq', 'UPDATE') THEN
    RAISE EXCEPTION 'guest_audit_writer has privileges beyond audit append/read';
  END IF;
END
$$;

COMMIT;
