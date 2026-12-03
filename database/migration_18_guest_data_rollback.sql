-- Roll back migration 18 only. Never remove populated submission/answer data.
BEGIN;

LOCK TABLE public.audit_logs IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  organizations_preexisting boolean;
  expected_organization_count bigint;
BEGIN
  IF to_regclass('public.guest_migration_state') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.guest_migration_state
        WHERE migration_name = 'migration_18_guest_data'
     ) THEN
    RAISE EXCEPTION 'Migration 18 state was not found';
  END IF;

  SELECT state.organizations_preexisting
    INTO organizations_preexisting
    FROM public.guest_migration_state state
   WHERE state.migration_name = 'migration_18_guest_data';

  IF EXISTS (SELECT 1 FROM public.guest_submissions)
     OR EXISTS (SELECT 1 FROM public.guest_answers) THEN
    RAISE EXCEPTION 'Cannot roll back migration 18 while guest submissions or answers exist; export/remove them intentionally first';
  END IF;

  IF NOT organizations_preexisting THEN
    SELECT count(DISTINCT org_code)
      INTO expected_organization_count
      FROM public.respondents;

    IF (SELECT count(*) FROM public.organizations) <> expected_organization_count
       OR EXISTS (
         SELECT 1
           FROM public.organizations
          WHERE name <> org_code OR NOT is_active
       )
       OR EXISTS (
         SELECT 1
           FROM public.respondents respondent
          WHERE NOT EXISTS (
            SELECT 1 FROM public.organizations organization
             WHERE organization.id = respondent.organization_id
               AND organization.org_code = respondent.org_code
          )
       ) THEN
      RAISE EXCEPTION 'Migration-created organizations now contain changed or additional data; preserve it before rollback';
    END IF;
  END IF;
END
$$;

DROP TRIGGER IF EXISTS trg_guest_answers_question_form ON guest_answers;
DROP FUNCTION IF EXISTS public.validate_guest_answer_question_form();

DROP TABLE guest_answers;
DROP TABLE guest_submissions;

DROP INDEX IF EXISTS public.idx_form_assignments_respondent_id;
DROP INDEX IF EXISTS public.idx_form_assignments_form_id;
ALTER TABLE public.form_assignments
  DROP CONSTRAINT IF EXISTS form_assignments_form_respondent_unique;
ALTER TABLE public.form_assignments
  DROP CONSTRAINT IF EXISTS form_assignments_id_respondent_form_unique;
ALTER TABLE public.form_assignments RENAME TO respondent_assignments;

CREATE UNIQUE INDEX IF NOT EXISTS uq_respondent_assignments_active
  ON public.respondent_assignments (respondent_id, form_id)
  WHERE status = 'ACTIVE';

DROP TRIGGER IF EXISTS trg_respondents_sync_org_code ON respondents;
DROP FUNCTION IF EXISTS public.sync_respondent_org_code();
DROP INDEX IF EXISTS public.idx_respondents_organization_id;
ALTER TABLE public.respondents
  DROP CONSTRAINT IF EXISTS respondents_organization_id_fk;
ALTER TABLE public.respondents
  DROP COLUMN organization_id;

DO $$
DECLARE
  organizations_preexisting boolean;
BEGIN
  SELECT state.organizations_preexisting
    INTO organizations_preexisting
    FROM public.guest_migration_state state
   WHERE state.migration_name = 'migration_18_guest_data';

  IF NOT organizations_preexisting THEN
    DROP INDEX IF EXISTS public.uq_organizations_org_code;
    DROP TABLE public.organizations;
  END IF;
END
$$;

DROP TRIGGER IF EXISTS trg_guest_audit_logs_hash_insert ON audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_no_update_delete ON audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_no_truncate ON audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_serialize_inserts ON audit_logs;

DROP FUNCTION IF EXISTS public.set_guest_audit_log_hashes();
DROP FUNCTION IF EXISTS public.guest_audit_log_canonical_data(public.audit_logs);
DROP FUNCTION IF EXISTS public.lock_guest_audit_log_inserts();

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_action_nonempty_check;
ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_action_event_check;
ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_occurred_created_check;
ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_type_check;
ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_identity_check;
DROP INDEX IF EXISTS public.idx_audit_logs_occurred_actor_action;

UPDATE public.audit_logs
   SET event_code = action,
       created_at = occurred_at;

ALTER TABLE public.audit_logs
  DROP COLUMN action,
  DROP COLUMN occurred_at,
  DROP COLUMN actor_type,
  DROP COLUMN actor_id;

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

DO $$
DECLARE
  audit_row public.audit_logs%ROWTYPE;
  previous_hash bytea;
  next_hash bytea;
BEGIN
  FOR audit_row IN
    SELECT * FROM public.audit_logs ORDER BY sequence_no
  LOOP
    next_hash := public.digest(
      COALESCE(previous_hash, ''::bytea) ||
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_object(
          'id', audit_row.sequence_no,
          'event_code', audit_row.event_code,
          'outcome', audit_row.outcome,
          'respondent_id', audit_row.respondent_id,
          'org_code', audit_row.org_code,
          'device_id', audit_row.device_id,
          'session_id', audit_row.session_id,
          'actor_user_id', audit_row.actor_user_id,
          'target_type', audit_row.target_type,
          'target_id', audit_row.target_id,
          'request_id', audit_row.request_id,
          'ip_address', audit_row.ip_address,
          'user_agent', audit_row.user_agent,
          'event_data', audit_row.event_data,
          'created_at', audit_row.created_at
        )::text,
        'UTF8'
      ),
      'sha256'
    );

    UPDATE public.audit_logs
       SET prev_hash = previous_hash,
           row_hash = next_hash
     WHERE id = audit_row.id;

    previous_hash := next_hash;
  END LOOP;
END
$$;

DROP INDEX IF EXISTS public.uq_audit_logs_sequence_no;
ALTER TABLE public.audit_logs DROP CONSTRAINT audit_logs_pkey;
ALTER TABLE public.audit_logs DROP COLUMN id;
ALTER TABLE public.audit_logs RENAME COLUMN sequence_no TO id;
ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);

DO $$
BEGIN
  IF to_regclass('public.audit_logs_sequence_no_seq') IS NOT NULL
     AND to_regclass('public.audit_logs_id_seq') IS NULL THEN
    ALTER SEQUENCE public.audit_logs_sequence_no_seq
      RENAME TO audit_logs_id_seq;
  END IF;
END
$$;

CREATE TRIGGER trg_guest_audit_logs_hash_insert
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_guest_audit_log_hashes();

CREATE TRIGGER trg_guest_audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_guest_audit_log_mutation();

CREATE TRIGGER trg_guest_audit_logs_no_truncate
  BEFORE TRUNCATE ON public.audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.reject_guest_audit_log_mutation();

DROP TABLE public.guest_migration_state;

COMMIT;
