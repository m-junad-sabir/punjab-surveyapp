-- Guarded rollback for migration_20_self_registration.sql.
BEGIN;

LOCK TABLE
  public.respondents,
  public.guest_devices,
  public.guest_submissions,
  public.audit_logs
IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF to_regclass('public.registration_otps') IS NULL THEN
    RAISE EXCEPTION 'Migration 20 registration_otps table is missing';
  END IF;

  IF EXISTS (SELECT 1 FROM public.registration_otps) THEN
    RAISE EXCEPTION 'Cannot roll back while registration OTP rows exist';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.respondents
     WHERE email_normalized IS NOT NULL
        OR phone_e164 IS NOT NULL
        OR business_name IS NOT NULL
        OR membership_number IS NOT NULL
        OR membership_status <> 'unverified'
        OR email_verified_at IS NOT NULL
        OR organization_id IS NULL
        OR org_code IS NULL
        OR display_name IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot roll back while self-registration respondent data exists';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.guest_submissions WHERE assignment_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot roll back while assignment-free submissions exist';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.audit_logs
     WHERE actor_type = 'anonymous'
        OR action IN (
          'registration.requested',
          'respondent.created',
          'otp.sent',
          'otp.failed',
          'otp.verified',
          'device.registered',
          'survey.started',
          'answer.saved',
          'survey.submitted',
          'access.denied'
        )
  ) THEN
    RAISE EXCEPTION 'Cannot roll back while self-registration audit events exist';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.guest_devices
     WHERE public_jwk IS NULL OR key_thumbprint IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot restore device key requirements while keyless devices exist';
  END IF;
END
$$;

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_identity_check,
  DROP CONSTRAINT IF EXISTS audit_logs_actor_type_check;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_actor_type_check
    CHECK (actor_type IN ('GUEST', 'STAFF', 'SYSTEM', 'ANONYMOUS')),
  ADD CONSTRAINT audit_logs_actor_identity_check
    CHECK (
      (actor_type = 'GUEST' AND respondent_id IS NOT NULL AND actor_id = respondent_id)
      OR (actor_type = 'STAFF' AND actor_user_id IS NOT NULL AND actor_id = actor_user_id)
      OR (actor_type IN ('SYSTEM', 'ANONYMOUS') AND actor_id IS NULL)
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

DROP INDEX IF EXISTS public.uq_guest_submissions_form_respondent;
ALTER TABLE public.guest_submissions
  ALTER COLUMN assignment_id SET NOT NULL;

DROP INDEX IF EXISTS public.idx_guest_rate_limits_expiry;
DROP TABLE IF EXISTS public.guest_rate_limits;

DROP INDEX IF EXISTS public.idx_registration_otps_expiry;
DROP INDEX IF EXISTS public.idx_registration_otps_respondent_created;
DROP INDEX IF EXISTS public.uq_registration_otps_active_respondent;
DROP TABLE public.registration_otps;

ALTER TABLE public.guest_devices
  ALTER COLUMN public_jwk SET NOT NULL,
  ALTER COLUMN key_thumbprint SET NOT NULL,
  ALTER COLUMN platform DROP DEFAULT;

DROP INDEX IF EXISTS public.idx_respondents_phone_e164;
DROP INDEX IF EXISTS public.uq_respondents_email_normalized;

ALTER TABLE public.respondents
  DROP CONSTRAINT IF EXISTS respondents_email_normalized_check,
  DROP CONSTRAINT IF EXISTS respondents_phone_e164_check,
  DROP CONSTRAINT IF EXISTS respondents_membership_status_check,
  DROP COLUMN IF EXISTS email_normalized,
  DROP COLUMN IF EXISTS phone_e164,
  DROP COLUMN IF EXISTS business_name,
  DROP COLUMN IF EXISTS membership_number,
  DROP COLUMN IF EXISTS membership_status,
  DROP COLUMN IF EXISTS email_verified_at;

ALTER TABLE public.respondents
  ALTER COLUMN organization_id SET NOT NULL,
  ALTER COLUMN org_code SET NOT NULL,
  ALTER COLUMN display_name SET NOT NULL;

COMMIT;
