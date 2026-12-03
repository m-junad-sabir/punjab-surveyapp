DO $$
BEGIN
  IF to_regclass('public.respondents') IS NULL
     OR to_regclass('public.form_assignments') IS NULL
     OR to_regclass('public.guest_invitations') IS NULL
     OR to_regclass('public.guest_devices') IS NULL
     OR to_regclass('public.guest_sessions') IS NULL
     OR to_regclass('public.organizations') IS NULL
     OR to_regclass('public.guest_submissions') IS NULL
     OR to_regclass('public.guest_answers') IS NULL
     OR to_regclass('public.guest_refresh_tokens') IS NULL
     OR to_regclass('public.audit_logs') IS NULL THEN
    RAISE EXCEPTION 'One or more guest-access tables from migrations 17-19 are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_attribute
     WHERE attrelid = 'public.audit_logs'::regclass
       AND attname = 'id'
       AND atttypid = 'uuid'::regtype
       AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_index index_info
     WHERE index_info.indrelid = 'public.audit_logs'::regclass
       AND index_info.indisprimary
       AND index_info.indkey[0] = (
         SELECT attnum FROM pg_attribute
          WHERE attrelid = 'public.audit_logs'::regclass
            AND attname = 'id'
            AND NOT attisdropped
       )
  ) THEN
    RAISE EXCEPTION 'audit_logs must use a UUID primary key';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.form_assignments'::regclass
       AND conname = 'form_assignments_form_respondent_unique'
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.guest_submissions'::regclass
       AND conname = 'guest_submissions_idempotency_key_key'
  ) OR to_regclass('public.idx_audit_logs_occurred_actor_action') IS NULL THEN
    RAISE EXCEPTION 'A required uniqueness constraint or audit index is missing';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.guest_sessions session
     WHERE session.revoked_at IS NULL
       AND NOT EXISTS (
       SELECT 1
         FROM public.guest_refresh_tokens token
        WHERE token.session_id = session.id
          AND token.token_hash = session.refresh_token_hash
          AND token.consumed_at IS NULL
     )
  ) THEN
    RAISE EXCEPTION 'A guest session is missing its active refresh-token history record';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_roles
     WHERE rolname = 'guest_audit_writer'
       AND NOT rolcanlogin
       AND NOT rolsuper
  ) THEN
    RAISE EXCEPTION 'guest_audit_writer is missing or is not a safe NOLOGIN role';
  END IF;

  IF NOT has_table_privilege('guest_audit_writer', 'public.audit_logs', 'SELECT')
     OR NOT has_table_privilege('guest_audit_writer', 'public.audit_logs', 'INSERT')
     OR has_table_privilege('guest_audit_writer', 'public.audit_logs', 'UPDATE')
     OR has_table_privilege('guest_audit_writer', 'public.audit_logs', 'DELETE')
     OR has_table_privilege('guest_audit_writer', 'public.audit_logs', 'TRUNCATE') THEN
    RAISE EXCEPTION 'guest_audit_writer does not have the required audit_logs privileges';
  END IF;

  IF NOT has_sequence_privilege(
    'guest_audit_writer',
    pg_get_serial_sequence('public.audit_logs', 'sequence_no'),
    'USAGE'
  ) OR has_sequence_privilege(
    'guest_audit_writer',
    pg_get_serial_sequence('public.audit_logs', 'sequence_no'),
    'UPDATE'
  ) THEN
    RAISE EXCEPTION 'guest_audit_writer has incorrect audit_logs ordering-sequence privileges';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_trigger
     WHERE tgrelid = 'public.audit_logs'::regclass
       AND tgname = 'trg_guest_audit_logs_serialize_inserts'
       AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_trigger
     WHERE tgrelid = 'public.audit_logs'::regclass
       AND tgname = 'trg_guest_audit_logs_hash_insert'
       AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_trigger
     WHERE tgrelid = 'public.audit_logs'::regclass
       AND tgname = 'trg_guest_audit_logs_no_update_delete'
       AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_trigger
     WHERE tgrelid = 'public.audit_logs'::regclass
       AND tgname = 'trg_guest_audit_logs_no_truncate'
       AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'One or more audit_logs integrity triggers are missing';
  END IF;
END
$$;

SELECT
  has_table_privilege('guest_audit_writer', 'public.audit_logs', 'SELECT') AS can_select,
  has_table_privilege('guest_audit_writer', 'public.audit_logs', 'INSERT') AS can_insert,
  has_table_privilege('guest_audit_writer', 'public.audit_logs', 'UPDATE') AS can_update,
  has_table_privilege('guest_audit_writer', 'public.audit_logs', 'DELETE') AS can_delete,
  has_table_privilege('guest_audit_writer', 'public.audit_logs', 'TRUNCATE') AS can_truncate,
  has_sequence_privilege(
    'guest_audit_writer',
    pg_get_serial_sequence('public.audit_logs', 'sequence_no'),
    'USAGE'
  ) AS sequence_usage,
  has_sequence_privilege(
    'guest_audit_writer',
    pg_get_serial_sequence('public.audit_logs', 'sequence_no'),
    'UPDATE'
  ) AS sequence_update;

BEGIN;

DO $$
DECLARE
  prior_hash bytea;
  first_id uuid;
  first_sequence_no bigint;
  first_hash bytea;
  first_prev_hash bytea;
  first_created_at timestamptz;
  second_sequence_no bigint;
  second_hash bytea;
  second_prev_hash bytea;
  expected_hash bytea;
BEGIN
  SELECT row_hash
    INTO prior_hash
    FROM public.audit_logs
   ORDER BY sequence_no DESC
   LIMIT 1;

  INSERT INTO public.audit_logs (event_code, outcome, event_data)
  VALUES ('SCHEMA_VERIFY_FIRST', 'SUCCESS', '{"check":"hash-chain"}'::jsonb)
  RETURNING id, sequence_no, prev_hash, row_hash, created_at
       INTO first_id, first_sequence_no, first_prev_hash, first_hash, first_created_at;

  IF first_prev_hash IS DISTINCT FROM prior_hash THEN
    RAISE EXCEPTION 'audit_logs did not link the prior row hash';
  END IF;

  expected_hash := public.digest(
    COALESCE(prior_hash, ''::bytea) ||
    convert_to(
      jsonb_build_object(
        'id', first_id,
        'sequence_no', first_sequence_no,
        'event_code', 'SCHEMA_VERIFY_FIRST',
        'action', 'SCHEMA_VERIFY_FIRST',
        'outcome', 'SUCCESS',
        'actor_type', 'ANONYMOUS',
        'actor_id', NULL,
        'respondent_id', NULL,
        'org_code', NULL,
        'device_id', NULL,
        'session_id', NULL,
        'actor_user_id', NULL,
        'target_type', NULL,
        'target_id', NULL,
        'request_id', NULL,
        'ip_address', NULL,
        'user_agent', NULL,
        'event_data', '{"check":"hash-chain"}'::jsonb,
        'created_at', first_created_at,
        'occurred_at', first_created_at
      )::text,
      'UTF8'
    ),
    'sha256'
  );
  IF first_hash IS DISTINCT FROM expected_hash THEN
    RAISE EXCEPTION 'audit_logs row hash does not match canonical row data';
  END IF;

  INSERT INTO public.audit_logs (event_code, outcome, event_data)
  VALUES ('SCHEMA_VERIFY_SECOND', 'DENIED', '{"check":"hash-chain"}'::jsonb)
  RETURNING sequence_no, prev_hash, row_hash
       INTO second_sequence_no, second_prev_hash, second_hash;

  IF second_sequence_no <= first_sequence_no
     OR second_prev_hash IS DISTINCT FROM first_hash
     OR octet_length(second_hash) <> 32 THEN
    RAISE EXCEPTION 'audit_logs hash chain did not advance correctly';
  END IF;

  BEGIN
    UPDATE public.audit_logs
       SET event_code = 'SCHEMA_VERIFY_MUTATED'
     WHERE id = first_id;
    RAISE EXCEPTION 'audit_logs unexpectedly allowed UPDATE';
  EXCEPTION WHEN SQLSTATE '55000' OR SQLSTATE '42501' THEN
    NULL;
  END;

  BEGIN
    DELETE FROM public.audit_logs WHERE id = first_id;
    RAISE EXCEPTION 'audit_logs unexpectedly allowed DELETE';
  EXCEPTION WHEN SQLSTATE '55000' OR SQLSTATE '42501' THEN
    NULL;
  END;

  BEGIN
    EXECUTE 'TRUNCATE TABLE public.audit_logs';
    RAISE EXCEPTION 'audit_logs unexpectedly allowed TRUNCATE';
  EXCEPTION WHEN SQLSTATE '55000' OR SQLSTATE '42501' THEN
    NULL;
  END;
END
$$;

ROLLBACK;
