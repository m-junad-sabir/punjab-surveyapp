-- Passwordless chamber-member registration. Apply only after migrations 17-19.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.respondents') IS NULL
     OR to_regclass('public.guest_devices') IS NULL
     OR to_regclass('public.guest_sessions') IS NULL
     OR to_regclass('public.guest_refresh_tokens') IS NULL
     OR to_regclass('public.guest_submissions') IS NULL
     OR to_regclass('public.guest_answers') IS NULL
     OR to_regclass('public.audit_logs') IS NULL
     OR to_regclass('public.survey_forms') IS NULL
     OR to_regclass('public.survey_questions') IS NULL THEN
    RAISE EXCEPTION 'Apply guest migrations 17-19 before migration 20';
  END IF;
END
$$;

LOCK TABLE
  public.respondents,
  public.guest_devices,
  public.guest_submissions,
  public.audit_logs
IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.guest_submissions
     GROUP BY form_id, respondent_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Duplicate guest submissions found; reconcile duplicate form/respondent rows before retrying';
  END IF;
END
$$;

ALTER TABLE public.respondents
  ADD COLUMN IF NOT EXISTS email_normalized varchar(254),
  ADD COLUMN IF NOT EXISTS phone_e164 varchar(16),
  ADD COLUMN IF NOT EXISTS business_name varchar(160),
  ADD COLUMN IF NOT EXISTS membership_number varchar(80),
  ADD COLUMN IF NOT EXISTS membership_status varchar(20)
    NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

-- Self-registered respondents do not have an administrator-assigned organization
-- or display name at registration time.
ALTER TABLE public.respondents
  ALTER COLUMN organization_id DROP NOT NULL,
  ALTER COLUMN org_code DROP NOT NULL,
  ALTER COLUMN display_name DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.respondents'::regclass
       AND conname = 'respondents_email_normalized_check'
  ) THEN
    ALTER TABLE public.respondents
      ADD CONSTRAINT respondents_email_normalized_check
      CHECK (
        email_normalized IS NULL
        OR (
          email_normalized <> ''
          AND email_normalized = btrim(email_normalized)
          AND email_normalized = lower(email_normalized)
          AND email_normalized ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.respondents'::regclass
       AND conname = 'respondents_phone_e164_check'
  ) THEN
    ALTER TABLE public.respondents
      ADD CONSTRAINT respondents_phone_e164_check
      CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{1,14}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.respondents'::regclass
       AND conname = 'respondents_membership_status_check'
  ) THEN
    ALTER TABLE public.respondents
      ADD CONSTRAINT respondents_membership_status_check
      CHECK (membership_status IN ('unverified', 'verified'));
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_respondents_email_normalized
  ON public.respondents (email_normalized);

CREATE INDEX IF NOT EXISTS idx_respondents_phone_e164
  ON public.respondents (phone_e164)
  WHERE phone_e164 IS NOT NULL;

-- Browser-only respondents still get a server-owned device/session identity.
-- Existing public-key devices remain unchanged.
ALTER TABLE public.guest_devices
  ALTER COLUMN public_jwk DROP NOT NULL,
  ALTER COLUMN key_thumbprint DROP NOT NULL,
  ALTER COLUMN platform SET DEFAULT 'WEB';

CREATE TABLE IF NOT EXISTS public.registration_otps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  respondent_id uuid NOT NULL
    REFERENCES public.respondents(id) ON DELETE CASCADE,
  code_hash bytea NOT NULL
    CHECK (octet_length(code_hash) = 32),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0
    CHECK (attempts >= 0),
  consumed_at timestamptz,
  ip inet,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT registration_otps_expiry_check
    CHECK (expires_at > created_at),
  CONSTRAINT registration_otps_consumed_check
    CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_registration_otps_active_respondent
  ON public.registration_otps (respondent_id)
  WHERE consumed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_registration_otps_respondent_created
  ON public.registration_otps (respondent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_registration_otps_expiry
  ON public.registration_otps (expires_at)
  WHERE consumed_at IS NULL;

COMMENT ON TABLE public.registration_otps IS
  'Stores HMAC-SHA-256 OTP digests only; raw codes are never persisted.';

CREATE TABLE IF NOT EXISTS public.guest_rate_limits (
  scope varchar(40) NOT NULL,
  key_hash bytea NOT NULL CHECK (octet_length(key_hash) = 32),
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (scope, key_hash, window_start)
);

CREATE INDEX IF NOT EXISTS idx_guest_rate_limits_expiry
  ON public.guest_rate_limits (expires_at);

ALTER TABLE public.guest_submissions
  ALTER COLUMN assignment_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_guest_submissions_form_respondent
  ON public.guest_submissions (form_id, respondent_id);

-- Preserve the existing hash-chain algorithm while accepting the anonymous
-- actor spelling used by passwordless registration.
ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_type_check,
  DROP CONSTRAINT IF EXISTS audit_logs_actor_identity_check;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_actor_type_check
    CHECK (actor_type IN ('GUEST', 'STAFF', 'SYSTEM', 'ANONYMOUS', 'anonymous')),
  ADD CONSTRAINT audit_logs_actor_identity_check
    CHECK (
      (actor_type = 'GUEST' AND respondent_id IS NOT NULL AND actor_id = respondent_id)
      OR (actor_type = 'STAFF' AND actor_user_id IS NOT NULL AND actor_id = actor_user_id)
      OR (actor_type IN ('SYSTEM', 'ANONYMOUS', 'anonymous') AND actor_id IS NULL)
    );

CREATE OR REPLACE FUNCTION public.set_guest_audit_log_hashes()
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
    WHEN 'anonymous' THEN NEW.actor_id := NULL;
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

COMMIT;
