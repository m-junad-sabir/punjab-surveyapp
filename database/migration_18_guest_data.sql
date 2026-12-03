-- Organizations, guest assignments, submissions, answers, and audit indexing.
-- survey_forms and survey_questions are existing integer-keyed catalogs.
BEGIN;

LOCK TABLE public.audit_logs IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF to_regclass('public.respondents') IS NULL
     OR to_regclass('public.respondent_assignments') IS NULL
     OR to_regclass('public.guest_invitations') IS NULL
     OR to_regclass('public.guest_devices') IS NULL
     OR to_regclass('public.guest_sessions') IS NULL
     OR to_regclass('public.audit_logs') IS NULL THEN
    RAISE EXCEPTION 'Apply migration_17_guest_access.sql before migration 18';
  END IF;

  CREATE TABLE IF NOT EXISTS guest_migration_state (
    migration_name varchar(80) PRIMARY KEY,
    organizations_preexisting boolean NOT NULL
  );

  IF NOT EXISTS (
    SELECT 1
      FROM guest_migration_state
     WHERE migration_name = 'migration_18_guest_data'
  ) THEN
    INSERT INTO guest_migration_state (migration_name, organizations_preexisting)
    VALUES ('migration_18_guest_data', to_regclass('public.organizations') IS NOT NULL);
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_code varchar(80) NOT NULL,
  name varchar(160) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_attribute
     WHERE attrelid = 'public.organizations'::regclass
       AND attname = 'id'
       AND atttypid = 'uuid'::regtype
       AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_attribute
     WHERE attrelid = 'public.organizations'::regclass
       AND attname = 'org_code'
       AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_attribute
     WHERE attrelid = 'public.organizations'::regclass
       AND attname = 'name'
       AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_attribute
     WHERE attrelid = 'public.organizations'::regclass
       AND attname = 'is_active'
       AND atttypid = 'boolean'::regtype
       AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_attribute
     WHERE attrelid = 'public.organizations'::regclass
       AND attname = 'created_at'
       AND atttypid = 'timestamptz'::regtype
       AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1
      FROM pg_index index_info
     WHERE index_info.indrelid = 'public.organizations'::regclass
       AND index_info.indisprimary
       AND index_info.indkey[0] = (
         SELECT attnum FROM pg_attribute
          WHERE attrelid = 'public.organizations'::regclass
            AND attname = 'id'
            AND NOT attisdropped
       )
  ) THEN
    RAISE EXCEPTION 'Existing organizations table is incompatible; expected UUID primary key id, org_code, name, boolean is_active, and timestamptz created_at';
  END IF;
END
$$;

DO $$
DECLARE
  organizations_preexisting boolean;
BEGIN
  SELECT state.organizations_preexisting
    INTO organizations_preexisting
    FROM guest_migration_state state
   WHERE state.migration_name = 'migration_18_guest_data';

  IF organizations_preexisting THEN
    IF NOT EXISTS (
      SELECT 1
        FROM pg_index index_info
        JOIN pg_attribute attribute
          ON attribute.attrelid = index_info.indrelid
         AND attribute.attnum = index_info.indkey[0]
       WHERE index_info.indrelid = 'public.organizations'::regclass
         AND index_info.indisunique
         AND index_info.indnatts = 1
         AND attribute.attname = 'org_code'
    ) THEN
      RAISE EXCEPTION 'Existing organizations.org_code must have a unique constraint or index';
    END IF;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_organizations_org_code
      ON organizations (org_code);
  END IF;
END
$$;

DO $$
DECLARE
  organizations_preexisting boolean;
BEGIN
  SELECT state.organizations_preexisting
    INTO organizations_preexisting
    FROM guest_migration_state state
   WHERE state.migration_name = 'migration_18_guest_data';

  IF organizations_preexisting THEN
    IF EXISTS (
      SELECT 1
        FROM (SELECT DISTINCT org_code FROM respondents) respondent_orgs
       WHERE NOT EXISTS (
         SELECT 1
           FROM organizations org
          WHERE org.org_code = respondent_orgs.org_code
       )
    ) THEN
      RAISE EXCEPTION 'Add organizations matching existing respondents.org_code values before retrying migration 18';
    END IF;
  ELSE
    INSERT INTO organizations (org_code, name)
    SELECT DISTINCT org_code, org_code
      FROM respondents
    ON CONFLICT (org_code) DO NOTHING;
  END IF;
END
$$;

ALTER TABLE respondents
  ADD COLUMN IF NOT EXISTS organization_id uuid;

UPDATE respondents respondent
   SET organization_id = organization.id
  FROM organizations organization
 WHERE respondent.organization_id IS NULL
   AND organization.org_code = respondent.org_code;

ALTER TABLE respondents
  ALTER COLUMN organization_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.respondents'::regclass
       AND conname = 'respondents_organization_id_fk'
  ) THEN
    ALTER TABLE respondents
      ADD CONSTRAINT respondents_organization_id_fk
      FOREIGN KEY (organization_id)
      REFERENCES organizations(id)
      ON DELETE RESTRICT;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_respondents_organization_id
  ON respondents (organization_id);

CREATE OR REPLACE FUNCTION sync_respondent_org_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  SELECT organization.org_code
    INTO NEW.org_code
    FROM public.organizations organization
   WHERE organization.id = NEW.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Respondent organization does not exist'
      USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_respondents_sync_org_code ON respondents;
CREATE TRIGGER trg_respondents_sync_org_code
  BEFORE INSERT OR UPDATE OF organization_id, org_code ON respondents
  FOR EACH ROW
  EXECUTE FUNCTION sync_respondent_org_code();

DO $$
BEGIN
  IF to_regclass('public.respondent_assignments') IS NOT NULL
     AND to_regclass('public.form_assignments') IS NULL THEN
    ALTER TABLE respondent_assignments RENAME TO form_assignments;
  ELSIF to_regclass('public.form_assignments') IS NULL THEN
    RAISE EXCEPTION 'Expected respondent_assignments from migration 17';
  ELSIF to_regclass('public.respondent_assignments') IS NOT NULL THEN
    RAISE EXCEPTION 'Both respondent_assignments and form_assignments exist; resolve the duplicate before retrying';
  END IF;
END
$$;

DROP INDEX IF EXISTS public.uq_respondent_assignments_active;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM form_assignments
     GROUP BY form_id, respondent_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Resolve duplicate form/respondent assignments before migration 18';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.form_assignments'::regclass
       AND conname = 'form_assignments_form_respondent_unique'
  ) THEN
    ALTER TABLE form_assignments
      ADD CONSTRAINT form_assignments_form_respondent_unique
      UNIQUE (form_id, respondent_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.form_assignments'::regclass
       AND conname = 'form_assignments_id_respondent_form_unique'
  ) THEN
    ALTER TABLE form_assignments
      ADD CONSTRAINT form_assignments_id_respondent_form_unique
      UNIQUE (id, respondent_id, form_id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_form_assignments_respondent_id
  ON form_assignments (respondent_id);

CREATE INDEX IF NOT EXISTS idx_form_assignments_form_id
  ON form_assignments (form_id);

CREATE TABLE IF NOT EXISTS guest_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  respondent_id uuid NOT NULL REFERENCES respondents(id) ON DELETE RESTRICT,
  assignment_id uuid NOT NULL,
  form_id integer NOT NULL REFERENCES survey_forms(id) ON DELETE RESTRICT,
  session_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'SUBMITTED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  CONSTRAINT guest_submissions_assignment_scope_fk
    FOREIGN KEY (assignment_id, respondent_id, form_id)
    REFERENCES form_assignments (id, respondent_id, form_id)
    ON DELETE RESTRICT,
  CONSTRAINT guest_submissions_session_scope_fk
    FOREIGN KEY (session_id, respondent_id)
    REFERENCES guest_sessions (id, respondent_id)
    ON DELETE RESTRICT,
  CONSTRAINT guest_submissions_idempotency_key_key
    UNIQUE (idempotency_key),
  CONSTRAINT guest_submissions_status_timestamp_check
    CHECK (
      (status = 'DRAFT' AND submitted_at IS NULL)
      OR (status = 'SUBMITTED' AND submitted_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_guest_submissions_respondent_id
  ON guest_submissions (respondent_id);

CREATE INDEX IF NOT EXISTS idx_guest_submissions_assignment_id
  ON guest_submissions (assignment_id);

CREATE TABLE IF NOT EXISTS guest_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES guest_submissions(id) ON DELETE CASCADE,
  question_id integer NOT NULL REFERENCES survey_questions(id) ON DELETE RESTRICT,
  answer_value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guest_answers_submission_question_unique
    UNIQUE (submission_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_guest_answers_submission_id
  ON guest_answers (submission_id);

CREATE OR REPLACE FUNCTION validate_guest_answer_question_form()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  assigned_form_id integer;
BEGIN
  SELECT submission.form_id
    INTO assigned_form_id
    FROM public.guest_submissions submission
    JOIN public.survey_sections section
      ON section.form_id = submission.form_id
    JOIN public.survey_questions question
      ON question.section_id = section.id
   WHERE submission.id = NEW.submission_id
     AND question.id = NEW.question_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Question is not part of the submitted form'
      USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS trg_guest_answers_question_form ON guest_answers;
CREATE TRIGGER trg_guest_answers_question_form
  BEFORE INSERT OR UPDATE OF submission_id, question_id ON guest_answers
  FOR EACH ROW
  EXECUTE FUNCTION validate_guest_answer_question_form();

DROP TRIGGER IF EXISTS trg_guest_audit_logs_hash_insert ON audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_no_update_delete ON audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_no_truncate ON audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_serialize_inserts ON audit_logs;

DO $$
DECLARE
  id_type oid;
BEGIN
  SELECT atttypid
    INTO id_type
    FROM pg_attribute
   WHERE attrelid = 'public.audit_logs'::regclass
     AND attname = 'id'
     AND NOT attisdropped;

  IF id_type = 'bigint'::regtype THEN
    IF EXISTS (
      SELECT 1
        FROM pg_constraint
       WHERE confrelid = 'public.audit_logs'::regclass
    ) THEN
      RAISE EXCEPTION 'Cannot replace audit_logs primary key while another table references it';
    END IF;

    ALTER TABLE public.audit_logs RENAME COLUMN id TO sequence_no;
    ALTER TABLE public.audit_logs
      ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
    ALTER TABLE public.audit_logs DROP CONSTRAINT audit_logs_pkey;
    ALTER TABLE public.audit_logs
      ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);

    IF to_regclass('public.audit_logs_id_seq') IS NOT NULL
       AND to_regclass('public.audit_logs_sequence_no_seq') IS NULL THEN
      ALTER SEQUENCE public.audit_logs_id_seq
        RENAME TO audit_logs_sequence_no_seq;
    END IF;
  ELSIF id_type <> 'uuid'::regtype
     OR NOT EXISTS (
       SELECT 1
         FROM pg_attribute
        WHERE attrelid = 'public.audit_logs'::regclass
          AND attname = 'sequence_no'
          AND atttypid = 'bigint'::regtype
          AND NOT attisdropped
     ) THEN
    RAISE EXCEPTION 'audit_logs must have the migration 17 bigint id before migration 18';
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_audit_logs_sequence_no
  ON audit_logs (sequence_no);

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS action varchar(80);
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS occurred_at timestamptz;
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS actor_type varchar(12);
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS actor_id uuid;

UPDATE audit_logs
   SET action = COALESCE(action, event_code),
       event_code = COALESCE(action, event_code),
       occurred_at = COALESCE(occurred_at, created_at),
       created_at = COALESCE(occurred_at, created_at),
       actor_type = COALESCE(
         actor_type,
         CASE
           WHEN actor_user_id IS NOT NULL THEN 'STAFF'
           WHEN respondent_id IS NOT NULL THEN 'GUEST'
           ELSE 'ANONYMOUS'
         END
       ),
       actor_id = CASE COALESCE(
         actor_type,
         CASE
           WHEN actor_user_id IS NOT NULL THEN 'STAFF'
           WHEN respondent_id IS NOT NULL THEN 'GUEST'
           ELSE 'ANONYMOUS'
         END
       )
         WHEN 'STAFF' THEN actor_user_id
         WHEN 'GUEST' THEN respondent_id
         ELSE NULL
       END;

ALTER TABLE audit_logs
  ALTER COLUMN action SET NOT NULL;
ALTER TABLE audit_logs
  ALTER COLUMN occurred_at SET NOT NULL;
ALTER TABLE audit_logs
  ALTER COLUMN actor_type SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.audit_logs'::regclass
       AND conname = 'audit_logs_action_nonempty_check'
  ) THEN
    ALTER TABLE audit_logs
      ADD CONSTRAINT audit_logs_action_nonempty_check
      CHECK (btrim(action) <> '');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.audit_logs'::regclass
       AND conname = 'audit_logs_action_event_check'
  ) THEN
    ALTER TABLE audit_logs
      ADD CONSTRAINT audit_logs_action_event_check
      CHECK (action = event_code);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.audit_logs'::regclass
       AND conname = 'audit_logs_occurred_created_check'
  ) THEN
    ALTER TABLE audit_logs
      ADD CONSTRAINT audit_logs_occurred_created_check
      CHECK (occurred_at = created_at);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.audit_logs'::regclass
       AND conname = 'audit_logs_actor_type_check'
  ) THEN
    ALTER TABLE audit_logs
      ADD CONSTRAINT audit_logs_actor_type_check
      CHECK (actor_type IN ('GUEST', 'STAFF', 'SYSTEM', 'ANONYMOUS'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.audit_logs'::regclass
       AND conname = 'audit_logs_actor_identity_check'
  ) THEN
    ALTER TABLE audit_logs
      ADD CONSTRAINT audit_logs_actor_identity_check
      CHECK (
        (actor_type = 'GUEST' AND respondent_id IS NOT NULL AND actor_id = respondent_id)
        OR (actor_type = 'STAFF' AND actor_user_id IS NOT NULL AND actor_id = actor_user_id)
        OR (actor_type IN ('SYSTEM', 'ANONYMOUS') AND actor_id IS NULL)
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_audit_logs_occurred_actor_action
  ON audit_logs (occurred_at, actor_id, action);

CREATE OR REPLACE FUNCTION guest_audit_log_canonical_data(p_row public.audit_logs)
RETURNS bytea
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT pg_catalog.convert_to(
    pg_catalog.jsonb_build_object(
      'id', (p_row).id,
      'sequence_no', (p_row).sequence_no,
      'event_code', (p_row).event_code,
      'action', (p_row).action,
      'outcome', (p_row).outcome,
      'actor_type', (p_row).actor_type,
      'actor_id', (p_row).actor_id,
      'respondent_id', (p_row).respondent_id,
      'org_code', (p_row).org_code,
      'device_id', (p_row).device_id,
      'session_id', (p_row).session_id,
      'actor_user_id', (p_row).actor_user_id,
      'target_type', (p_row).target_type,
      'target_id', (p_row).target_id,
      'request_id', (p_row).request_id,
      'ip_address', (p_row).ip_address,
      'user_agent', (p_row).user_agent,
      'event_data', (p_row).event_data,
      'created_at', (p_row).created_at,
      'occurred_at', (p_row).occurred_at
    )::text,
    'UTF8'
  )
$$;

CREATE OR REPLACE FUNCTION set_guest_audit_log_hashes()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(1279874432, 17);

  NEW.action := COALESCE(NEW.action, NEW.event_code);
  NEW.event_code := NEW.action;
  NEW.occurred_at := COALESCE(NEW.occurred_at, NEW.created_at, pg_catalog.now());
  NEW.created_at := NEW.occurred_at;

  IF NEW.actor_type IS NULL THEN
    NEW.actor_type := CASE
      WHEN NEW.actor_user_id IS NOT NULL THEN 'STAFF'
      WHEN NEW.respondent_id IS NOT NULL THEN 'GUEST'
      ELSE 'ANONYMOUS'
    END;
  END IF;

  CASE NEW.actor_type
    WHEN 'STAFF' THEN NEW.actor_id := NEW.actor_user_id;
    WHEN 'GUEST' THEN NEW.actor_id := NEW.respondent_id;
    WHEN 'SYSTEM' THEN NEW.actor_id := NULL;
    WHEN 'ANONYMOUS' THEN NEW.actor_id := NULL;
    ELSE
      RAISE EXCEPTION 'Unsupported audit actor type'
        USING ERRCODE = '23514';
  END CASE;

  SELECT row_hash
    INTO NEW.prev_hash
    FROM public.audit_logs
   ORDER BY sequence_no DESC
   LIMIT 1;

  NEW.row_hash := public.digest(
    COALESCE(NEW.prev_hash, ''::bytea) ||
    public.guest_audit_log_canonical_data(NEW),
    'sha256'
  );
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION lock_guest_audit_log_inserts()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(1279874432, 17);
  RETURN NULL;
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
      public.guest_audit_log_canonical_data(audit_row),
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

DROP TRIGGER IF EXISTS trg_guest_audit_logs_serialize_inserts ON audit_logs;
CREATE TRIGGER trg_guest_audit_logs_serialize_inserts
  BEFORE INSERT ON audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION lock_guest_audit_log_inserts();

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

COMMIT;
